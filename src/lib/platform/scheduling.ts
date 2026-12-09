import { bookingLeadMs, resolveCancellationClause } from "../tour-rules";
import { paymentMethodsFor } from "../tour-payments";
import { tourHeadlinePrice } from "../participant-pricing";
import { annualClosureHitsDate, matchesOneOffClosure } from "./annual-closures";
import { applyCalendarRule, orderedCalendarRules } from "./calendar-rules";
import { bestLastMinuteRule, getLastMinuteRules, lastMinutePeriodState, lastMinuteTourIssue, seasonalDiscountPercent } from "./last-minute";
import type { CatalogTour, PlatformState } from "./model";
import { pragueInstant, pragueLocal, weekdays } from "./time";

export function weeklySchedules(tour: Pick<CatalogTour, "weeklySchedules" | "schedule">) {
  return tour.weeklySchedules ?? (tour.schedule?.enabled ? [tour.schedule] : []);
}

/** Recover the imported free Castle tour when staff has configured public dates. */
export function reconcileFreeCastleAvailability(tour: CatalogTour, today: string) {
  if (
    tour.slug === "free-tour-castello-praga" &&
    tourHeadlinePrice(tour).isFree &&
    tour.published &&
    tour.meetingAddress.trim() &&
    weeklySchedules(tour).some(
      (schedule) => schedule.to >= today && schedule.times.length > 0 && schedule.capacity > 0,
    )
  )
    tour.operationalReviewRequired = false;
}

export function baseScheduleCapacity(tour: CatalogTour, date: string, time: string) {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return weeklySchedules(tour).findLast((rule) =>
    date >= rule.from && date <= rule.to && rule.weekdays.includes(day) && rule.times.includes(time)
  )?.capacity;
}

export function onBaseSchedule(tour: CatalogTour, date: string, time: string) {
  return baseScheduleCapacity(tour, date, time) !== undefined;
}
function isLegacyTourClosed(tour: CatalogTour, local: string) {
  const date = local.slice(0, 10);
  const time = local.slice(11, 16);
  if (
    (tour.closures ?? []).some((closure) =>
      matchesOneOffClosure(closure, date, time),
    )
  )
    return true;
  return annualClosureHitsDate(tour, date, time);
}

/** Riapre gli slot che erano chiusi da una chiusura/regola ora rimossa sul tour. */
export function reconcileRemovedClosures(
  previousTour: CatalogTour | undefined,
  nextTour: CatalogTour,
) {
  if (!previousTour) return;
  for (const slot of nextTour.slots) {
    if (slot.removed) continue;
    if (isTourClosed(previousTour, slot.startsAt) && !isTourClosed(nextTour, slot.startsAt)) {
      slot.closed = false;
    }
  }
}
function hasLegacyClosures(tour: CatalogTour) {
  return Boolean(tour.closures?.length || tour.annualClosures?.length);
}

export function isTourClosed(tour: CatalogTour, startsAt: string) {
  return isTourClosedAt(tour, startsAt, orderedCalendarRules(tour.calendarRules));
}

function isTourClosedAt(
  tour: CatalogTour,
  startsAt: string,
  rules: ReturnType<typeof orderedCalendarRules>,
) {
  const legacy = hasLegacyClosures(tour);
  if (!legacy && !rules.length) return false;
  const local = pragueLocal(startsAt);
  let closed = legacy && isLegacyTourClosed(tour, local);
  const date = local.slice(0, 10), time = local.slice(11, 16);
  for (const rule of rules) {
    if (
      date >= rule.from &&
      date <= rule.to &&
      rule.weekdays.includes(new Date(`${date}T12:00:00Z`).getUTCDay()) &&
      (!rule.times.length || rule.times.includes(time))
    ) {
      if (rule.action === "open") closed = false;
      if (rule.action === "close" || rule.action === "remove") closed = true;
    }
  }
  return closed;
}
function applyTourCalendarRules(tour: CatalogTour) {
  const localStarts = new Map<string, string>();
  for (const rule of orderedCalendarRules(tour.calendarRules)) {
    applyCalendarRule(tour, rule, (startsAt) => {
      const known = localStarts.get(startsAt);
      if (known) return known;
      const local = pragueLocal(startsAt);
      localStarts.set(startsAt, local);
      return local;
    });
  }
}

/** Deterministic IDs keep reservations stable across reads and schedule refreshes. */
export function generateScheduledSlots(
  tour: CatalogTour,
  now = Date.now(),
  bookedSlots?: ReadonlySet<string>,
) {
  if (hasLegacyClosures(tour)) {
    for (const slot of tour.slots)
      if (isLegacyTourClosed(tour, pragueLocal(slot.startsAt))) slot.closed = true;
  }
  const schedules = weeklySchedules(tour);
  if (!schedules.length) {
    applyTourCalendarRules(tour);
    return;
  }
  const today = pragueLocal(new Date(now).toISOString()).slice(0, 10);
  const byId = new Map(tour.slots.map((slot) => [slot.id, slot]));
  const byStart = new Map(tour.slots.map((slot) => [slot.startsAt, slot]));
  for (const schedule of schedules) {
    const start = schedule.from > today ? schedule.from : today;
    if (start > schedule.to) continue;
    const cursor = new Date(`${start}T12:00:00Z`);
    for (
      let date = cursor.toISOString().slice(0, 10);
      date <= schedule.to;
      cursor.setUTCDate(cursor.getUTCDate() + 1),
      date = cursor.toISOString().slice(0, 10)
    ) {
      if (!schedule.weekdays.includes(cursor.getUTCDay())) continue;
      for (const time of schedule.times) {
        const id = `schedule:${tour.id}:${date}:${time}`;
        let startsAt: string;
        try {
          startsAt = pragueInstant(`${date}T${time}`);
        } catch {
          continue;
        }
        const durationEnd = new Date(Date.parse(startsAt) + tour.durationMinutes * 60000).toISOString();
        const previous = byId.get(id) ?? byStart.get(startsAt);
        if (previous) {
          const capacity = tour.weeklySchedules && previous.id.startsWith("schedule:")
            ? schedule.capacity
            : previous.capacity;
          previous.capacity = Math.max(previous.reserved, capacity);
          if (!previous.reserved && !bookedSlots?.has(previous.id)) previous.endsAt = durationEnd;
          continue;
        }
        const slot = { id, tourId: tour.id, startsAt, endsAt: durationEnd, capacity: schedule.capacity, reserved: 0 };
        tour.slots.push(slot);
        byId.set(id, slot);
        byStart.set(startsAt, slot);
      }
    }
  }
  applyTourCalendarRules(tour);
  tour.slots.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}
export function publicTour(state: PlatformState, tour: CatalogTour) {
  const now = Date.now();
  const today = pragueLocal(new Date(now).toISOString()).slice(0, 10);
  // The persisted flag can predate the opening of dates in the admin calendar.
  // Reconcile at the public boundary too, so catalog reads cannot hide valid dates.
  reconcileFreeCastleAvailability(
    tour,
    today,
  );
  const price = tourHeadlinePrice(tour);
  const visible = { ...tour };
  delete visible.commissionRules;
  delete visible.commissionPackageWith;
  delete visible.paymentInstructions;
  delete visible.calendarLog;
  delete visible.calendarRules;
  delete visible.annualClosures;
  delete visible.bookingCode;
  const future = futureSlots(tour, now + bookingLeadMs(tour));
  const promotionRules = lastMinuteTourIssue(tour) ? [] : getLastMinuteRules(state).filter((rule) =>
    lastMinutePeriodState(rule, today) === "active" && (!rule.tourIds.length || rule.tourIds.includes(tour.id)),
  );
  let lastMinuteOffer: CatalogTour["lastMinuteOffer"];
  const slots = tour.operationalReviewRequired ? [] : future.map(({ calendarBase, ...slot }) => {
    if (!promotionRules.length || slot.reserved >= slot.capacity) return slot;
    const departureDate = pragueLocal(slot.startsAt).slice(0, 10);
    const rule = bestLastMinuteRule(promotionRules, tour, today, departureDate, Date.parse(slot.startsAt) - now);
    if (!rule || rule.percent < seasonalDiscountPercent(tour, departureDate)) return slot;
    if (!lastMinuteOffer || slot.startsAt < lastMinuteOffer.startsAt)
      lastMinuteOffer = { startsAt: slot.startsAt, percent: rule.percent, name: rule.name };
    return { ...slot, lastMinutePercent: rule.percent, lastMinuteName: rule.name };
  });
  return {
    ...visible,
    paymentMethods: paymentMethodsFor(tour),
    ...(paymentMethodsFor(tour).includes("bank_transfer")
      ? { paymentInstructions: tour.paymentInstructions }
      : {}),
    ...summarizeSchedule(tour, future),
    basePriceCents: price.priceCents,
    isFreeTour: price.isFree,
    priceLabel: price.showFrom ? "" : price.text,
    cancellationHours:
      tour.refundBands?.fullHours ?? tour.cancellationHours ?? state.settings.cancellationHours,
    lateRefundPercent:
      tour.lateRefundPercent ?? state.settings.lateRefundPercent,
    cancellationClause: resolveCancellationClause(tour, state.settings),
    lastMinuteOffer,
    slots,
  };
}

/** Derive public schedule copy from bookable departures, including seasonal overrides. */
export function scheduleSummary(tour: CatalogTour, now = Date.now()) {
  return summarizeSchedule(tour, futureSlots(tour, now));
}

function futureSlots(tour: CatalogTour, now: number) {
  const rules = orderedCalendarRules(tour.calendarRules);
  return tour.slots.filter(
    (slot) => !slot.closed && Date.parse(slot.startsAt) > now &&
      !isTourClosedAt(tour, slot.startsAt, rules),
  );
}

function summarizeSchedule(tour: CatalogTour, future: CatalogTour["slots"]) {
  if (
    !tour.slots.length &&
    !weeklySchedules(tour).length &&
    !tour.calendarRules?.length
  )
    return {};
  const localStarts = future.map((slot) => pragueLocal(slot.startsAt));
  const days = [
    ...new Set(
      localStarts.map((start) =>
        new Date(
          `${start.slice(0, 10)}T12:00:00Z`,
        ).getUTCDay(),
      ),
    ),
  ];
  return {
    operatingDays:
      days.length === 7
        ? "Tutti i giorni"
        : days.length
          ? weekdays
              .filter(({ day }) => days.includes(day))
              .map(({ label }) => label)
              .join(", ")
          : "Nessuna partenza disponibile",
    departureTime: [
      ...new Set(localStarts.map((start) => start.slice(11, 16))),
    ]
      .sort()
      .join(", "),
  };
}
