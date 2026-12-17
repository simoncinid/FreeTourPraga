import { randomUUID } from "node:crypto";
import type { AnnualClosure, CalendarRule, TourClosure } from "../types";
import type { CatalogTour, PlatformState } from "./model";
import {
  describeAnnualClosure,
  describeOneOffClosure,
  isValidMonthDay,
  matchesAnnualClosure,
  matchesOneOffClosure,
} from "./annual-closures";
import {
  generateScheduledSlots,
  reconcileRemovedClosures,
  weeklySchedules,
  baseScheduleCapacity,
} from "./scheduling";
import { pragueInstant, pragueLocal } from "./time";
import { HttpError } from "./security";
import { applyCalendarRule } from "./calendar-rules";
import { noteLowSeats } from "./booking";
import { isFreeTour } from "../tour-rules";

type Operation = {
  tourIds: string[];
  from: string;
  to: string;
  weekdays: number[];
  times: string[];
  action: "open" | "close" | "capacity" | "restore" | "remove" | "reschedule";
  capacity?: number;
  ruleId?: string;
  fromTime?: string;
  toTime?: string;
};

function shiftDate(iso: string, days: number) {
  const cursor = new Date(`${iso}T12:00:00Z`);
  cursor.setUTCDate(cursor.getUTCDate() + days);
  return cursor.toISOString().slice(0, 10);
}

function knownTimes(tour: CatalogTour) {
  const times = new Set(weeklySchedules(tour).flatMap((rule) => rule.times));
  for (const slot of tour.slots)
    times.add(pragueLocal(slot.startsAt).slice(11, 16));
  for (const rule of tour.calendarRules ?? [])
    for (const time of rule.times) times.add(time);
  return [...times];
}

function hits(
  op: Pick<Operation, "from" | "to" | "weekdays" | "times">,
  date: string,
  time: string,
) {
  return (
    date >= op.from &&
    date <= op.to &&
    op.weekdays.includes(new Date(`${date}T12:00:00Z`).getUTCDay()) &&
    (!op.times.length || op.times.includes(time))
  );
}

/** Toglie dal periodo scelto la parte di regola che si sovrappone, e conserva il resto. */
function subtractRule(
  tour: CatalogTour,
  rule: CalendarRule,
  op: Operation,
): CalendarRule[] {
  if (rule.to < op.from || rule.from > op.to) return [rule];
  const weekHit = rule.weekdays.filter((day) => op.weekdays.includes(day));
  if (!weekHit.length) return [rule];
  const universe = rule.times.length ? rule.times : knownTimes(tour);
  const opTimes = op.times.length ? op.times : universe;
  if (!universe.some((time) => opTimes.includes(time))) return [rule];
  const pieces: CalendarRule[] = [];
  const push = (partial: Partial<CalendarRule>) =>
    pieces.push({ ...rule, ...partial, id: randomUUID() });
  const beforeTo = shiftDate(op.from, -1);
  if (rule.from <= beforeTo) push({ to: beforeTo });
  const afterFrom = shiftDate(op.to, 1);
  if (afterFrom <= rule.to) push({ from: afterFrom });
  const midFrom = rule.from > op.from ? rule.from : op.from;
  const midTo = rule.to < op.to ? rule.to : op.to;
  if (midFrom <= midTo) {
    const keepDays = rule.weekdays.filter((day) => !op.weekdays.includes(day));
    if (keepDays.length)
      push({ from: midFrom, to: midTo, weekdays: keepDays });
    const keepTimes = universe.filter((time) => !opTimes.includes(time));
    if (keepTimes.length)
      push({
        from: midFrom,
        to: midTo,
        weekdays: weekHit,
        times: keepTimes,
      });
  }
  return pieces;
}

export function calendarOperation(
  s: PlatformState,
  op: Operation,
  actor = "staff",
) {
  const targets = op.tourIds.map((id) => s.tours.find((t) => t.id === id));
  if (targets.some((t) => !t)) throw new HttpError(404, "Tour non trovato");
  const warnings: string[] = [];
  const low: string[] = [];
  const bookedSlots = new Set(s.bookings.map((booking) => booking.slotId));
  for (const tour of targets as CatalogTour[]) {
    if (op.action === "reschedule") {
      if (!op.fromTime || !op.toTime || op.fromTime === op.toTime) {
        throw new HttpError(
          400,
          "Indica l’orario attuale e il nuovo orario (diversi tra loro)",
        );
      }
      generateScheduledSlots(tour);
      let matchedAny = false;
      const cursor = new Date(`${op.from}T12:00:00Z`);
      while (cursor.toISOString().slice(0, 10) <= op.to) {
        const date = cursor.toISOString().slice(0, 10);
        const day = cursor.getUTCDay();
        if (op.weekdays.includes(day)) {
          const oldSlot = tour.slots.find((slot) => {
            if (slot.removed && slot.reserved === 0) return false;
            const local = pragueLocal(slot.startsAt);
            return local.slice(0, 10) === date && local.slice(11, 16) === op.fromTime;
          });
          if (oldSlot) {
            matchedAny = true;
            const newStartsAt = pragueInstant(`${date}T${op.toTime}`);
            const newEndsAt = new Date(
              Date.parse(newStartsAt) + tour.durationMinutes * 60000,
            ).toISOString();
            const targetCapacity = op.capacity ?? oldSlot.capacity;
            let newSlot = tour.slots.find((slot) => slot.startsAt === newStartsAt);
            if (newSlot) {
              newSlot.closed = false;
              delete newSlot.removed;
              newSlot.capacity = Math.max(
                newSlot.reserved + oldSlot.reserved,
                targetCapacity,
              );
            } else {
              newSlot = {
                id: `extra:${tour.id}:${date}:${op.toTime}`,
                tourId: tour.id,
                startsAt: newStartsAt,
                endsAt: newEndsAt,
                capacity: Math.max(oldSlot.reserved, targetCapacity),
                reserved: 0,
              };
              tour.slots.push(newSlot);
            }
            const activeBookings = s.bookings.filter(
              (b) =>
                b.tourSlug === tour.slug &&
                b.slotId === oldSlot.id &&
                b.status !== "cancelled",
            );
            if (activeBookings.length > 0) {
              for (const b of activeBookings) {
                b.slotId = newSlot.id;
                b.expiresAt = new Date(
                  Date.parse(newSlot.startsAt) + 30 * 86400000,
                ).toISOString();
                newSlot.reserved += b.totalGuests;
                oldSlot.reserved = Math.max(0, oldSlot.reserved - b.totalGuests);
              }
              newSlot.capacity = Math.max(newSlot.capacity, newSlot.reserved);
              warnings.push(
                `${tour.title} ${date}: ${activeBookings.length} prenotazion${activeBookings.length === 1 ? "e spostata" : "i spostate"} dalle ${op.fromTime} alle ${op.toTime} (nessuna email automatica inviata).`,
              );
            }
            const stillReferenced = s.bookings.some((b) => b.slotId === oldSlot.id);
            if (!stillReferenced && oldSlot.reserved === 0 && !oldSlot.id.startsWith("schedule:")) {
              tour.slots = tour.slots.filter((slot) => slot.id !== oldSlot.id);
            } else {
              oldSlot.closed = true;
              oldSlot.removed = true;
            }
            // Regole puntuali sul solo giorno modificato (mai ricorrenti né di base).
            const removeRule: CalendarRule = {
              id: randomUUID(),
              from: date,
              to: date,
              weekdays: [day],
              times: [op.fromTime],
              action: "remove",
              actor,
              at: new Date().toISOString(),
            };
            const openRule: CalendarRule = {
              id: randomUUID(),
              from: date,
              to: date,
              weekdays: [day],
              times: [op.toTime],
              action: "open",
              capacity: newSlot.capacity,
              actor,
              at: new Date().toISOString(),
            };
            tour.calendarRules = [
              ...(tour.calendarRules ?? []).flatMap((rule) =>
                subtractRule(tour, rule, {
                  ...op,
                  from: date,
                  to: date,
                  weekdays: [day],
                  times: [op.fromTime!, op.toTime!],
                }),
              ),
              removeRule,
              openRule,
            ];
          }
        }
        cursor.setUTCDate(cursor.getUTCDate() + 1);
      }
      if (!matchedAny) {
        warnings.push(
          `${tour.title}: nessuna partenza trovata alle ${op.fromTime} nel periodo selezionato.`,
        );
      }
      generateScheduledSlots(tour);
      tour.calendarLog = [
        {
          at: new Date().toISOString(),
          actor,
          from: op.from,
          to: op.to,
        },
        ...(tour.calendarLog ?? []),
      ].slice(0, 40);
      continue;
    }
    const previous = op.ruleId
      ? tour.calendarRules?.find((rule) => rule.id === op.ruleId)
      : undefined;
    if (op.ruleId && !previous) throw new HttpError(404, "Regola non trovata");
    const reset = op.action === "restore" ? op : previous;
    if (reset) {
      tour.calendarRules = previous
        ? (tour.calendarRules ?? []).filter((rule) => rule.id !== previous.id)
        : (tour.calendarRules ?? []).flatMap((rule) => subtractRule(tour, rule, op));
      tour.slots = tour.slots.flatMap((slot) => {
        const local = pragueLocal(slot.startsAt);
        const date = local.slice(0, 10);
        const time = local.slice(11, 16);
        if (!hits(reset, date, time)) return [slot];
        const baseCapacity = baseScheduleCapacity(tour, date, time);
        if (baseCapacity === undefined) {
          if (!slot.id.startsWith("extra:") && !slot.id.startsWith("schedule:")) {
            slot.capacity = Math.max(slot.reserved, slot.calendarBase?.capacity ?? slot.capacity);
            slot.closed = slot.calendarBase?.closed ?? false;
            delete slot.removed;
            delete slot.calendarBase;
            return [slot];
          }
          if (tour.calendarRules?.some((rule) =>
            rule.action === "open" && rule.times.length > 0 && hits(rule, date, time),
          )) return [slot];
          if (op.action === "open" && op.times.length > 0 && hits(op, date, time))
            return [slot];
          if (slot.reserved > 0 || bookedSlots.has(slot.id)) {
            slot.closed = true;
            slot.removed = true;
            if (slot.reserved > 0)
              warnings.push(
                `${tour.title} ${date} ${time}: orario fuori programmazione con ${slot.reserved} posti prenotati. Le nuove prenotazioni sono bloccate.`,
              );
            return [slot];
          }
          return [];
        }
        slot.capacity = Math.max(slot.reserved, baseCapacity);
        slot.closed = false;
        delete slot.removed;
        delete slot.calendarBase;
        return [slot];
      });
    }
    if (op.action !== "restore") {
      if ((tour.calendarRules?.length ?? 0) >= 1000)
        throw new HttpError(409, "Limite regole calendario raggiunto");
      const rule: CalendarRule = {
        id: previous?.id ?? randomUUID(),
        from: op.from,
        to: op.to,
        weekdays: op.weekdays,
        times: op.times,
        action: op.action,
        capacity: op.capacity,
        actor,
        at: new Date().toISOString(),
      };
      tour.calendarRules = [...(tour.calendarRules ?? []), rule];
      // The imported Prague Castle free tour had a legacy review hold that
      // hid every date from the public catalog even after staff opened dates.
      // Opening availability is the operational confirmation for this
      // no-fixed-price tour once its meeting point is configured.
      if (
        op.action === "open" &&
        tour.slug === "free-tour-castello-praga" &&
        isFreeTour(tour) &&
        tour.meetingAddress.trim()
      )
        tour.operationalReviewRequired = false;
      if (op.action === "open" && op.times.length) {
        const cursor = new Date(`${op.from}T12:00:00Z`);
        while (cursor.toISOString().slice(0, 10) <= op.to) {
          const date = cursor.toISOString().slice(0, 10);
          if (op.weekdays.includes(cursor.getUTCDay()))
            for (const time of op.times) {
              const startsAt = pragueInstant(`${date}T${time}`);
              if (!tour.slots.some((slot) => slot.startsAt === startsAt))
                tour.slots.push({
                  id: `extra:${tour.id}:${date}:${time}`,
                  tourId: tour.id,
                  startsAt,
                  endsAt: new Date(
                    Date.parse(startsAt) + tour.durationMinutes * 60000,
                  ).toISOString(),
                  capacity: op.capacity!,
                  reserved: 0,
                });
            }
          cursor.setUTCDate(cursor.getUTCDate() + 1);
        }
      }
    }
    generateScheduledSlots(tour);
    tour.calendarLog = [
      {
        at: new Date().toISOString(),
        actor,
        from: op.from,
        to: op.to,
      },
      ...(previous && (previous.from !== op.from || previous.to !== op.to)
        ? [{ at: new Date().toISOString(), actor, from: previous.from, to: previous.to }]
        : []),
      ...(tour.calendarLog ?? []),
    ].slice(0, 40);
    for (const slot of tour.slots) {
      const local = pragueLocal(slot.startsAt);
      const date = local.slice(0, 10);
      const time = local.slice(11, 16);
      if (!hits(op, date, time)) continue;
      const left = slot.capacity - slot.reserved;
      if (op.capacity !== undefined && slot.reserved > op.capacity && left <= 0)
        warnings.push(
          `${tour.title} ${date} ${time}: ${slot.reserved} posti prenotati restano confermati. Le nuove prenotazioni sono bloccate.`,
        );
      if (slot.closed && slot.reserved > 0 && (op.action === "close" || op.action === "remove"))
        warnings.push(
          `${tour.title} ${date} ${time}: chiusura con ${slot.reserved} posti prenotati, che restano invariati.`,
        );
      if (slot.closed) continue;
      if (left > 0 && left <= Math.max(2, Math.ceil(slot.capacity * 0.25)))
        low.push(
          `${tour.title}: restano ${left} posti su ${slot.capacity} il ${local.replace("T", " ").slice(0, 16)}`,
        );
    }
  }
  noteLowSeats(s, low.slice(0, 20));
  return { warnings };
}

export function applyAnnualClosures(
  s: PlatformState,
  op: {
    tourIds: string[];
    month: number;
    day: number;
    toMonth?: number;
    toDay?: number;
    weekdays?: number[];
    times: string[];
    fromYear: number;
    untilYear?: number | null;
  },
) {
  if (!isValidMonthDay(op.month, op.day))
    throw new HttpError(400, "Giorno non valido per il mese");
  if (
    (op.toMonth !== undefined || op.toDay !== undefined) &&
    (!op.toMonth || !op.toDay || !isValidMonthDay(op.toMonth, op.toDay))
  )
    throw new HttpError(400, "Giorno finale non valido");
  if (op.untilYear != null && op.untilYear < op.fromYear)
    throw new HttpError(400, "L’anno finale precede l’inizio");
  if (!op.tourIds.length) throw new HttpError(400, "Seleziona almeno un tour");
  const targets = op.tourIds.map((id) => s.tours.find((t) => t.id === id));
  if (targets.some((t) => !t)) throw new HttpError(404, "Tour non trovato");
  const warnings: string[] = [];
  const sample: AnnualClosure = {
    id: randomUUID(),
    month: op.month,
    day: op.day,
    ...(op.toMonth !== undefined &&
    op.toDay !== undefined &&
    (op.toMonth !== op.month || op.toDay !== op.day)
      ? { toMonth: op.toMonth, toDay: op.toDay }
      : {}),
    ...(op.weekdays && op.weekdays.length < 7
      ? { weekdays: [...new Set(op.weekdays)] }
      : {}),
    times: op.times,
    fromYear: op.fromYear,
    untilYear: op.untilYear ?? null,
  };
  for (const tour of targets as CatalogTour[]) {
    const existing = tour.annualClosures ?? [];
    if (existing.length >= 200)
      throw new HttpError(409, "Limite chiusure annuali raggiunto");
    const closure: AnnualClosure = { ...sample, id: randomUUID() };
    const duplicate = existing.find(
      (row) =>
        row.month === closure.month &&
        row.day === closure.day &&
        (row.toMonth ?? row.month) === (closure.toMonth ?? closure.month) &&
        (row.toDay ?? row.day) === (closure.toDay ?? closure.day) &&
        (row.weekdays ?? []).join(",") === (closure.weekdays ?? []).join(",") &&
        row.fromYear === closure.fromYear &&
        (row.untilYear ?? null) === (closure.untilYear ?? null) &&
        row.times.join(",") === closure.times.join(","),
    );
    if (duplicate) {
      warnings.push(
        `${tour.title}: chiusura ${describeAnnualClosure(closure)} già presente`,
      );
      continue;
    }
    tour.calendarRules = (tour.calendarRules ?? []).filter((rule) => {
      if (rule.action !== "open" || rule.from !== rule.to) return true;
      return !matchesAnnualClosure(
        closure,
        rule.from,
        rule.times.length === 1 ? rule.times[0] : undefined,
      );
    });
    tour.annualClosures = [...existing, closure];
    generateScheduledSlots(tour);
    for (const slot of tour.slots) {
      const local = pragueLocal(slot.startsAt);
      const date = local.slice(0, 10);
      const time = local.slice(11, 16);
      if (!matchesAnnualClosure(closure, date, time)) continue;
      if (slot.closed && slot.reserved > 0)
        warnings.push(
          `${tour.title} ${date} ${time}: chiusura con ${slot.reserved} posti prenotati, che restano invariati.`,
        );
    }
  }
  return {
    warnings,
    label: describeAnnualClosure(sample),
  };
}

export function applyOneOffClosures(
  s: PlatformState,
  op: {
    tourIds: string[];
    from: string;
    to: string;
    dates?: string[];
    weekdays?: number[];
    times: string[];
  },
  actor = "staff",
) {
  if (!op.tourIds.length) throw new HttpError(400, "Seleziona almeno un tour");
  const targets = op.tourIds.map((id) => s.tours.find((t) => t.id === id));
  if (targets.some((t) => !t)) throw new HttpError(404, "Tour non trovato");
  const warnings: string[] = [];
  const entries: Omit<TourClosure, "id">[] = op.dates?.length
    ? [...new Set(op.dates)].sort().map((date) => ({
        date,
        times: op.times,
      }))
    : [
        {
          date: op.from,
          ...(op.to !== op.from ? { toDate: op.to } : {}),
          ...(op.weekdays && op.weekdays.length < 7 && op.to !== op.from
            ? { weekdays: [...new Set(op.weekdays)] }
            : {}),
          times: op.times,
        },
      ];

  for (const tour of targets as CatalogTour[]) {
    const existing = tour.closures ?? [];
    if (existing.length + entries.length > 500)
      throw new HttpError(409, "Limite chiusure raggiunto");
    const added: TourClosure[] = [];
    for (const entry of entries) {
      const closure: TourClosure = { ...entry, id: randomUUID() };
      const duplicate = existing.some(
        (row) =>
          row.date === closure.date &&
          (row.toDate ?? row.date) === (closure.toDate ?? closure.date) &&
          (row.weekdays ?? []).join(",") === (closure.weekdays ?? []).join(",") &&
          row.times.join(",") === closure.times.join(","),
      );
      if (!duplicate) added.push(closure);
      tour.calendarRules = (tour.calendarRules ?? []).flatMap((rule) =>
        rule.action === "open"
          ? subtractRule(tour, rule, {
              tourIds: [tour.id],
              from: closure.date,
              to: closure.toDate ?? closure.date,
              weekdays: closure.weekdays ?? [0, 1, 2, 3, 4, 5, 6],
              times: closure.times,
              action: "close",
            })
          : [rule],
      );
    }
    if (!added.length) continue;
    tour.closures = [...existing, ...added];
    generateScheduledSlots(tour);
    tour.calendarLog = [
      {
        at: new Date().toISOString(),
        actor,
        from: entries[0]!.date,
        to: entries[entries.length - 1]!.toDate ?? entries[entries.length - 1]!.date,
      },
      ...(tour.calendarLog ?? []),
    ].slice(0, 40);
    for (const slot of tour.slots) {
      const local = pragueLocal(slot.startsAt);
      const date = local.slice(0, 10);
      const time = local.slice(11, 16);
      if (!added.some((c) => matchesOneOffClosure(c, date, time))) continue;
      if (slot.closed && slot.reserved > 0)
        warnings.push(
          `${tour.title} ${date} ${time}: chiusura con ${slot.reserved} posti prenotati, che restano invariati.`,
        );
    }
  }
  return {
    warnings,
    label:
      entries.length === 1
        ? describeOneOffClosure(entries[0]!)
        : `${entries.length} date chiuse`,
  };
}

export function removeTourClosures(
  s: PlatformState,
  targets: {
    tourId: string;
    source: "closure" | "annual" | "rule";
    sourceId: string;
  }[],
  actor = "staff",
) {
  for (const item of targets) {
    const tour = s.tours.find((t) => t.id === item.tourId);
    if (!tour) continue;
    const before = structuredClone(tour);
    if (item.source === "annual") {
      tour.annualClosures = (tour.annualClosures ?? []).filter(
        (c) => c.id !== item.sourceId,
      );
    } else if (item.source === "rule") {
      tour.calendarRules = (tour.calendarRules ?? []).filter(
        (r) => !(r.id === item.sourceId && r.action === "close"),
      );
    } else {
      tour.closures = (tour.closures ?? []).filter((c, index) =>
        c.id ? c.id !== item.sourceId : String(index) !== item.sourceId,
      );
    }
    reconcileRemovedClosures(before, tour);
    generateScheduledSlots(tour);
    const today = pragueLocal(new Date().toISOString()).slice(0, 10);
    tour.calendarLog = [
      { at: new Date().toISOString(), actor, from: today, to: today },
      ...(tour.calendarLog ?? []),
    ].slice(0, 40);
  }
}
