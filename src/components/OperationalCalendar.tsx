"use client";
import { AdminNotice } from "./AdminNotice";
import { RecordDrawer, recordsCss } from "./AdminRecords";
import { FilterSelect } from "./FilterSelect";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  CalendarClock,
  CalendarRange,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Filter,
  LockOpen,
  Settings2,
  Trash2,
} from "lucide-react";
import { parseCalendarTimes } from "@/lib/platform/calendar-times";
import { listTourClosures } from "@/lib/platform/annual-closures";
import type { CatalogTour } from "@/lib/platform/model";
import { pragueLocal } from "@/lib/platform/time";
import {
  ClosureFormFields,
  createInitialClosureDraft,
  validateClosureDraft,
} from "./ClosureFormFields";
import closureCss from "./closure-form.module.css";
import { extractTourKnownTimes } from "./TourOperationsEditor";
import {
  inferredTourCode,
  tourCodeSort,
  tourFilterLabel,
} from "@/lib/tour-code";

const MONTH_NAMES = [
  "Gennaio",
  "Febbraio",
  "Marzo",
  "Aprile",
  "Maggio",
  "Giugno",
  "Luglio",
  "Agosto",
  "Settembre",
  "Ottobre",
  "Novembre",
  "Dicembre",
];
const MONTH_SHORT = [
  "Gen",
  "Feb",
  "Mar",
  "Apr",
  "Mag",
  "Giu",
  "Lug",
  "Ago",
  "Set",
  "Ott",
  "Nov",
  "Dic",
];

function monthBounds(month: string) {
  const [y, m] = month.split("-").map(Number);
  const from = `${y}-${String(m).padStart(2, "0")}-01`;
  const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return { from, to };
}
function shiftMonth(month: string, delta: number) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
}
function shiftDate(iso: string, days: number) {
  const cursor = new Date(`${iso}T12:00:00Z`);
  cursor.setUTCDate(cursor.getUTCDate() + days);
  return cursor.toISOString().slice(0, 10);
}
function datesInRange(fromDate: string, toDate: string) {
  const start = fromDate <= toDate ? fromDate : toDate;
  const end = fromDate <= toDate ? toDate : fromDate;
  const out: string[] = [];
  for (let cursor = start; cursor <= end; cursor = shiftDate(cursor, 1)) {
    out.push(cursor);
  }
  return out;
}
function weekday(iso: string) {
  return new Date(`${iso}T12:00:00Z`).getUTCDay();
}
function slotTone(slot: { closed?: boolean; capacity: number; reserved: number }) {
  if (slot.closed) return "cal-red";
  const left = Math.max(0, slot.capacity - slot.reserved);
  if (left <= 0) return "cal-red";
  if (slot.capacity > 0 && left / slot.capacity < 0.2) return "cal-amber";
  return "cal-green";
}

export function OperationalCalendar({
  tours,
  busy,
  save,
  saveClosure,
  fixedTourId,
  initialTourId,
  notices = [],
  refresh,
}: {
  tours: CatalogTour[];
  busy: boolean;
  fixedTourId?: string;
  /** Preseleziona il filtro tour (es. da scheda tour → Calendario). */
  initialTourId?: string;
  notices?: { id: string; text: string; at: string }[];
  refresh: (signal?: AbortSignal) => Promise<void>;
  save: (body: unknown) => Promise<unknown>;
  saveClosure?: (body: unknown) => Promise<unknown>;
  saveAnnual?: (body: unknown) => Promise<unknown>;
}) {
  useEffect(() => {
    if (busy) return;
    let pending: AbortController | undefined;
    const timer = window.setInterval(() => {
      if (pending || document.visibilityState !== "visible") return;
      pending = new AbortController();
      void refresh(pending.signal).catch(() => {}).finally(() => {
        pending = undefined;
      });
    }, 10000);
    return () => {
      window.clearInterval(timer);
      pending?.abort();
    };
  }, [busy, refresh]);
  useEffect(() => {
    const dismiss = (event: MouseEvent | KeyboardEvent) => {
      const escape = "key" in event && event.key === "Escape";
      if ("key" in event && !escape) return;
      for (const popover of document.querySelectorAll<HTMLDetailsElement>(
        ".calendar-tour-menu[open], .compact-popover[open]",
      )) {
        if (escape || !popover.contains(event.target as Node)) {
          popover.open = false;
          if (escape) popover.querySelector<HTMLElement>("summary")?.focus();
        }
      }
    };
    document.addEventListener("click", dismiss);
    document.addEventListener("keydown", dismiss);
    return () => {
      document.removeEventListener("click", dismiss);
      document.removeEventListener("keydown", dismiss);
    };
  }, []);

  const today = pragueLocal(new Date().toISOString()).slice(0, 10);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [calendarMv, setCalendarMv] = useState(false);
  const [monthSlot, setMonthSlot] = useState<HTMLElement | null>(null);
  const [ids, setIds] = useState<string[]>(() => {
    if (fixedTourId) return [fixedTourId];
    if (initialTourId && tours.some((tour) => tour.id === initialTourId)) {
      return [initialTourId];
    }
    return tours.map((t) => t.id);
  });
  const [message, setMessage] = useState("");
  const [modalDates, setModalDates] = useState<string[]>([]);
  const [action, setAction] = useState("close");
  const [times, setTimes] = useState("");
  const [capacity, setCapacity] = useState(25);
  const [picked, setPicked] = useState<string[]>([]);
  const [pickAnchor, setPickAnchor] = useState<string | null>(null);
  const [mark, setMark] = useState<{ from: string; to: string } | null>(null);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(monthBounds(today.slice(0, 7)).to);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkAction, setBulkAction] = useState<
    "close" | "capacity" | "reschedule" | "add"
  >("close");
  const [bulkCapacity, setBulkCapacity] = useState(25);
  const [bulkFromTime, setBulkFromTime] = useState("");
  const [bulkToTime, setBulkToTime] = useState("");
  const [bulkAddTimes, setBulkAddTimes] = useState("10:00");
  const [closureDraft, setClosureDraft] = useState(() =>
    createInitialClosureDraft(today),
  );
  const [closureError, setClosureError] = useState("");
  const [newTime, setNewTime] = useState("10:00");
  const [newTourId, setNewTourId] = useState("");
  const [slotCapacity, setSlotCapacity] = useState<Record<string, number>>({});
  const [slotTourFilter, setSlotTourFilter] = useState("");
  const [expandedSlotId, setExpandedSlotId] = useState<string | null>(null);
  const [yearDraft, setYearDraft] = useState<string | null>(null);
  const [historySlot, setHistorySlot] = useState<HTMLElement | null>(null);

  const [previousTours, setPreviousTours] = useState(tours);
  const [previousInitialTourId, setPreviousInitialTourId] = useState(initialTourId);
  if (previousTours !== tours || previousInitialTourId !== initialTourId) {
    setPreviousTours(tours);
    setPreviousInitialTourId(initialTourId);
    if (!fixedTourId && tours.length) {
      const valid = new Set(tours.map((tour) => tour.id));
      const kept = ids.filter((id) => valid.has(id));
      if (initialTourId && valid.has(initialTourId) &&
        (initialTourId !== previousInitialTourId || !kept.length)) {
        setIds([initialTourId]);
      } else {
        setIds(kept.length ? kept : [...valid]);
      }
    }
  }

  const orderedTours = [...tours].sort(tourCodeSort);
  const selected = orderedTours.filter((t) => ids.includes(t.id));
  const allSelected = tours.length > 0 && ids.length === tours.length;
  const viewRange = monthBounds(month);
  const viewStart = mark?.from ?? viewRange.from;
  const viewEnd = mark?.to ?? viewRange.to;
  const [year, mo] = month.split("-").map(Number);
  const monthValue = String(mo).padStart(2, "0");
  const monthOptions = useMemo(
    () =>
      (calendarMv ? MONTH_SHORT : MONTH_NAMES).map((label, index) => ({
        value: String(index + 1).padStart(2, "0"),
        label,
      })),
    [calendarMv],
  );
  useLayoutEffect(() => {
    const mq = window.matchMedia("(max-width: 700px)");
    const sync = () => {
      const mobile = mq.matches;
      setCalendarMv(mobile);
      setMonthSlot(
        mobile ? document.getElementById("calendar-mv-month-slot") : null,
      );
      setHistorySlot(
        mobile ? null : document.getElementById("calendar-dv-history-slot"),
      );
    };
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  const multipleMonths = viewStart.slice(0, 7) !== viewEnd.slice(0, 7);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const viewDays =
    Math.round((Date.parse(viewEnd) - Date.parse(viewStart)) / 86400000) + 1;
  const tourMenuLabel = (() => {
    if (allSelected) return "Tutti";
    if (!ids.length) return "Nessun tour";
    if (ids.length === 1) {
      const tour = tours.find((t) => t.id === ids[0]);
      return tour ? tourFilterLabel(tour) : "1 tour";
    }
    const words = [
      "",
      "",
      "Due",
      "Tre",
      "Quattro",
      "Cinque",
      "Sei",
      "Sette",
      "Otto",
      "Nove",
      "Dieci",
    ];
    return words[ids.length]
      ? `${words[ids.length]} tour`
      : `${ids.length} tour`;
  })();
  const single = ids.length === 1 ? tours.find((t) => t.id === ids[0]) : undefined;
  const knownTimes = (() => {
    const set = new Set<string>();
    for (const tour of selected) {
      for (const time of extractTourKnownTimes(tour)) set.add(time);
    }
    return [...set].sort();
  })();

  const activeClosuresGrouped = (() => {
    const groups = new Map<
      string,
      {
        key: string;
        periodLabel: string;
        timesLabel: string;
        repeatLabel: string;
        targets: {
          tourId: string;
          source: "closure" | "annual" | "rule";
          sourceId: string;
        }[];
      }
    >();
    for (const tour of selected) {
      for (const row of listTourClosures(tour)) {
        const timesLabel = row.times.length
          ? row.times.join(", ")
          : "Tutto il giorno";
        const groupKey = `${row.sortKey}|${row.periodLabel}|${timesLabel}|${row.repeatLabel}`;
        const existing = groups.get(groupKey);
        const target = {
          tourId: tour.id,
          source: row.source,
          sourceId: row.sourceId,
        };
        if (existing) existing.targets.push(target);
        else
          groups.set(groupKey, {
            key: groupKey,
            periodLabel: row.periodLabel,
            timesLabel,
            repeatLabel: row.repeatLabel,
            targets: [target],
          });
      }
    }
    return [...groups.values()];
  })();

  const slotsByDate = new Map<string, Array<CatalogTour["slots"][number] & {
    tourTitle: string;
    date: string;
    time: string;
    minParticipants?: number;
  }>>();
  for (const tour of selected) {
    for (const slot of tour.slots) {
      if (slot.removed && slot.reserved === 0) continue;
      const local = pragueLocal(slot.startsAt);
      const date = local.slice(0, 10);
      const slots = slotsByDate.get(date) ?? [];
      slots.push({
          ...slot,
          tourId: tour.id,
          closed: slot.closed,
          tourTitle: tour.title,
          date,
          time: local.slice(11, 16),
          minParticipants: tour.minParticipants,
      });
      slotsByDate.set(date, slots);
    }
  }
  function slotsOn(date: string) {
    return slotsByDate.get(date) ?? [];
  }
  const daySlots = modalDates.flatMap(slotsOn);
  const dayTourOptions = Array.from(
    new Map(
      daySlots.map((slot) => [slot.tourId, slot.tourTitle] as const),
    ).entries(),
  ).sort((a, b) => a[1].localeCompare(b[1], "it"));
  const filteredDaySlots = slotTourFilter
    ? daySlots.filter((slot) => slot.tourId === slotTourFilter)
    : daySlots;
  const daySlotsByTour = dayTourOptions
    .map(([tourId, tourTitle]) => ({
      tourId,
      tourTitle,
      slots: filteredDaySlots
        .filter((slot) => slot.tourId === tourId)
        .sort(
          (a, b) =>
            a.date.localeCompare(b.date) || a.time.localeCompare(b.time),
        ),
    }))
    .filter((group) => group.slots.length > 0);
  const [previousModalDates, setPreviousModalDates] = useState(modalDates);
  if (previousModalDates !== modalDates) {
    setPreviousModalDates(modalDates);
    setSlotTourFilter("");
    setExpandedSlotId(null);
    setNewTourId(ids.length === 1 ? ids[0] : "");
  }
  /** Tutti i tour del catalogo per aggiungere rapidamente nuove partenze dal calendario. */
  const addTourOptions = orderedTours.map((tour) => ({
    id: tour.id,
    title: tourFilterLabel(tour),
  }));
  const effectiveNewTourId =
    newTourId && addTourOptions.some((tour) => tour.id === newTourId)
      ? newTourId
      : addTourOptions.length === 1
        ? addTourOptions[0].id
        : slotTourFilter &&
            addTourOptions.some((tour) => tour.id === slotTourFilter)
          ? slotTourFilter
          : "";
  const lastEdit = selected
    .flatMap((tour) => [
      ...(tour.calendarLog ?? []),
      ...(tour.calendarRules ?? []).flatMap((rule) =>
        rule.at ? [{ at: rule.at, actor: rule.actor || "staff", from: rule.from, to: rule.to }] : [],
      ),
    ])
    .filter((entry) =>
      modalDates.some((date) => date >= entry.from && date <= entry.to),
    )
    .sort((a, b) => b.at.localeCompare(a.at))[0];

  async function run(body: Record<string, unknown>) {
    if (!ids.length) {
      setMessage("Seleziona almeno un tour.");
      return;
    }
    try {
      const result = (await save({ tourIds: ids, weekdays: [1, 2, 3, 4, 5, 6, 0], times: [], ...body })) as {
        warnings?: string[];
      } | null;
      setMessage(result?.warnings?.filter(Boolean).join(" ") || "Calendario aggiornato. Le prenotazioni esistenti sono conservate.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Modifica non salvata.");
    }
  }

  async function submitBulkAction() {
    if (!ids.length) {
      setClosureError("Seleziona almeno un tour.");
      return;
    }
    const draftForValidation =
      bulkAction === "reschedule" || bulkAction === "add"
        ? { ...closureDraft, timeScope: "all" as const, timesInput: "", repeat: "none" as const }
        : bulkAction === "capacity"
          ? { ...closureDraft, repeat: "none" as const }
          : closureDraft;
    const validated = validateClosureDraft(draftForValidation, picked);
    if (!validated.ok) {
      setClosureError(validated.error);
      return;
    }
    if (bulkAction === "capacity") {
      if (!Number.isFinite(bulkCapacity) || bulkCapacity < 1 || bulkCapacity > 10000) {
        setClosureError("Indica una capienza valida (da 1 a 10000).");
        return;
      }
      await run({
        tourIds: ids,
        from: validated.from,
        to: validated.to,
        ...(validated.dates ? { dates: validated.dates } : {}),
        weekdays: validated.weekdays,
        times: validated.times,
        action: "capacity",
        capacity: Math.round(bulkCapacity),
      });
      setClosureError("");
      setPicked([]);
      setBulkOpen(false);
      return;
    }
    if (bulkAction === "reschedule") {
      const fromParsed = parseCalendarTimes(bulkFromTime);
      if (!fromParsed.ok || fromParsed.times.length !== 1) {
        setClosureError("Indica un solo orario attuale valido (es. 10:00).");
        return;
      }
      const toParsed = parseCalendarTimes(bulkToTime);
      if (!toParsed.ok || toParsed.times.length !== 1) {
        setClosureError("Indica un solo nuovo orario valido (es. 10:30).");
        return;
      }
      if (fromParsed.times[0] === toParsed.times[0]) {
        setClosureError("Il nuovo orario deve essere diverso da quello attuale.");
        return;
      }
      await run({
        tourIds: ids,
        from: validated.from,
        to: validated.to,
        ...(validated.dates ? { dates: validated.dates } : {}),
        weekdays: validated.weekdays,
        times: [],
        action: "reschedule",
        fromTime: fromParsed.times[0],
        toTime: toParsed.times[0],
      });
      setClosureError("");
      setPicked([]);
      setBulkOpen(false);
      return;
    }
    if (bulkAction === "add") {
      const parsed = parseCalendarTimes(bulkAddTimes);
      if (!parsed.ok || !parsed.times.length) {
        setClosureError(
          parsed.ok ? "Indica almeno un orario valido (es. 10:00)." : parsed.error,
        );
        return;
      }
      if (!Number.isFinite(bulkCapacity) || bulkCapacity < 1 || bulkCapacity > 10000) {
        setClosureError("Indica una capienza valida (da 1 a 10000).");
        return;
      }
      await run({
        tourIds: ids,
        from: validated.from,
        to: validated.to,
        ...(validated.dates ? { dates: validated.dates } : {}),
        weekdays: validated.weekdays,
        times: parsed.times,
        action: "open",
        capacity: Math.round(bulkCapacity),
      });
      setClosureError("");
      setPicked([]);
      setBulkOpen(false);
      return;
    }
    if (!saveClosure) {
      await run({
        from: validated.from,
        to: validated.to,
        dates: validated.dates,
        weekdays: validated.weekdays,
        times: validated.times,
        action: "close",
      });
      setBulkOpen(false);
      return;
    }
    try {
      const result = (await saveClosure({
        action: "add",
        tourIds: ids,
        from: validated.from,
        to: validated.to,
        dates: validated.dates,
        weekdays: validated.weekdays,
        times: validated.times,
        repeat: validated.repeat,
        years: validated.years,
      })) as { warnings?: string[]; label?: string } | null;
      setMessage(
        [
          result?.label
            ? `Chiusura applicata: ${result.label}.`
            : "Chiusura salvata.",
          ...(result?.warnings ?? []),
        ]
          .filter(Boolean)
          .join(" "),
      );
      setClosureError("");
      setPicked([]);
      setBulkOpen(false);
    } catch (error) {
      setClosureError(
        error instanceof Error ? error.message : "Modifica non salvata.",
      );
    }
  }

  async function removeGroupedClosure(
    targets: {
      tourId: string;
      source: "closure" | "annual" | "rule";
      sourceId: string;
    }[],
  ) {
    if (!saveClosure || !targets.length) return;
    try {
      await saveClosure({ action: "remove", targets });
      setMessage("Chiusura rimossa.");
    } catch (error) {
      setClosureError(
        error instanceof Error
          ? error.message
          : "Impossibile rimuovere la chiusura.",
      );
    }
  }

  function goToday() {
    setMark(null);
    setMonth(today.slice(0, 7));
    setFrom(today);
    setTo(monthBounds(today.slice(0, 7)).to);
  }

  function applyRange(nextFrom: string, nextTo: string) {
    if (
      nextFrom &&
      nextTo &&
      nextFrom <= nextTo &&
      Date.parse(nextTo) - Date.parse(nextFrom) <= 366 * 86400000
    ) {
      setMonth(nextFrom.slice(0, 7));
      setMark({ from: nextFrom, to: nextTo });
      setMessage("");
      return;
    }
    if (nextFrom && nextTo) setMessage("Scegli un intervallo valido di massimo un anno.");
  }

  function pickDay(date: string, shiftKey: boolean) {
    if (shiftKey && pickAnchor) {
      const range = datesInRange(pickAnchor, date);
      setPicked((current) =>
        [...new Set([...current, ...range])].sort(),
      );
      return;
    }
    setPicked((current) =>
      current.includes(date)
        ? current.filter((item) => item !== date)
        : [...current, date],
    );
    setPickAnchor(date);
  }

  const settingsLink = single ? (
    <Link
      className="button-secondary calendar-icon-btn"
      href={`/admin/tour/${single.slug}`}
      aria-label="Modifica impostazioni tour"
      title="Modifica impostazioni tour"
    >
      <Settings2 size={calendarMv ? 16 : 14} className="calendar-mv-icon" />
      <span className="calendar-btn-label">Modifica impostazioni tour</span>
    </Link>
  ) : null;
  const monthNav = (
    <div className="calendar-month-nav">
      <button
        type="button"
        aria-label="Mese precedente"
        onClick={() => {
          setMark(null);
          setMonth((value) => shiftMonth(value, -1));
        }}
      >
        <ChevronLeft size={14} />
      </button>
      <div className="calendar-month-fields">
        <FilterSelect
          aria-label="Mese"
          className="calendar-month-select"
          triggerClassName="calendar-month-select-trigger"
          value={monthValue}
          options={monthOptions}
          onChange={(value) => {
            setMark(null);
            setMonth(`${year}-${value}`);
          }}
        />
        <input
          type="number"
          className="text-input calendar-year-input"
          aria-label="Anno"
          inputMode="numeric"
          min={2020}
          max={2099}
          value={yearDraft ?? String(year)}
          onChange={(event) => {
            const raw = event.target.value.replace(/\D/g, "").slice(0, 4);
            setYearDraft(raw);
            if (raw.length === 4) {
              const nextYear = Number(raw);
              if (nextYear >= 2020 && nextYear <= 2099) {
                setMark(null);
                setMonth(`${nextYear}-${monthValue}`);
                setYearDraft(null);
              }
            }
          }}
          onBlur={() => setYearDraft(null)}
        />
      </div>
      <button
        type="button"
        aria-label="Mese successivo"
        onClick={() => {
          setMark(null);
          setMonth((value) => shiftMonth(value, 1));
        }}
      >
        <ChevronRight size={14} />
      </button>
    </div>
  );
  return (
    <section className="card operational-calendar">
      {calendarMv && monthSlot && createPortal(monthNav, monthSlot)}
      {!calendarMv &&
        historySlot &&
        settingsLink &&
        createPortal(settingsLink, historySlot)}
      <div className="calendar-toolbar">
        {!calendarMv && (
          <h2 className="display-md calendar-op-title">Calendario operativo</h2>
        )}
        <div className="calendar-toolbar-row">
          {!calendarMv && monthNav}
          <div className="calendar-toolbar-tools">
            <button
              type="button"
              className="button-primary calendar-program-trigger calendar-icon-btn"
              aria-label={
                picked.length
                  ? `Programmazione · ${picked.length} giorni`
                  : "Programmazione"
              }
              title={
                picked.length
                  ? `Programmazione · ${picked.length}`
                  : "Programmazione"
              }
              onClick={() => {
                setClosureDraft(createInitialClosureDraft(today, picked));
                setBulkAction("close");
                setBulkFromTime(knownTimes[0] ?? "10:00");
                setBulkToTime("");
                setClosureError("");
                setBulkOpen(true);
              }}
            >
              <CalendarClock size={16} className="calendar-mv-icon" />
              <span className="calendar-btn-label">
                Programmazione{picked.length ? ` · ${picked.length}` : ""}
              </span>
              {picked.length > 0 && (
                <span className="calendar-mv-badge">{picked.length}</span>
              )}
            </button>
            {!fixedTourId && (
              <details className="calendar-tour-menu">
                <summary title={tourMenuLabel} aria-label={`Filtra tour: ${tourMenuLabel}`}>
                  <Filter size={16} className="calendar-mv-icon" />
                  <span className="table-cell-line calendar-btn-label">
                    {tourMenuLabel}
                  </span>
                </summary>
                <div
                  className="calendar-tour-menu-panel"
                  aria-label="Filtra tour"
                >
                  <label>
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={(e) =>
                        setIds(
                          e.target.checked
                            ? orderedTours.map((t) => t.id)
                            : [],
                        )
                      }
                    />
                    <span className="table-cell-line">Tutti i tour</span>
                  </label>
                  {orderedTours.map((tour) => (
                    <label key={tour.id}>
                      <input
                        type="checkbox"
                        checked={ids.includes(tour.id)}
                        onChange={(e) =>
                          setIds(
                            e.target.checked
                              ? [...ids, tour.id]
                              : ids.filter((id) => id !== tour.id),
                          )
                        }
                      />
                      <span className="table-cell-line" title={tour.title}>
                        {tourFilterLabel(tour)}
                      </span>
                    </label>
                  ))}
                </div>
              </details>
            )}
            {calendarMv && settingsLink}
            {calendarMv && (
              <button
                type="button"
                className="button-secondary calendar-icon-btn calendar-mv-dayfilter"
                aria-label="Oggi"
                title="Oggi"
                onClick={goToday}
              >
                <CalendarRange size={16} className="calendar-mv-icon" />
              </button>
            )}
          </div>
          <div className="calendar-nav-filters">
            <label>
              Dal
              <input
                className="text-input"
                type="date"
                aria-label="Dal"
                value={from}
                onChange={(event) => {
                  const next = event.target.value;
                  setFrom(next);
                  applyRange(next, to);
                }}
              />
            </label>
            <label>
              Al
              <input
                className="text-input"
                type="date"
                aria-label="Al"
                value={to}
                min={from}
                onChange={(event) => {
                  const next = event.target.value;
                  setTo(next);
                  applyRange(from, next);
                }}
              />
            </label>
            {!calendarMv && (
              <button
                type="button"
                className="button-secondary calendar-icon-btn"
                aria-label="Oggi"
                title="Oggi"
                onClick={goToday}
              >
                <CalendarRange size={16} className="calendar-mv-icon" />
                <span className="calendar-btn-label">Oggi</span>
              </button>
            )}
          </div>
        </div>
      </div>
      {/* foto1 — scorciatoie + intervallo nascosti (non eliminati)
      <div className="calendar-filters">
        {(
          [
            ["Oggi", today, today],
            ["Ieri", shiftDate(today, -1), shiftDate(today, -1)],
            ["Questo mese", monthBounds(today.slice(0, 7)).from, monthBounds(today.slice(0, 7)).to],
            ["Mese scorso", monthBounds(shiftMonth(today.slice(0, 7), -1)).from, monthBounds(shiftMonth(today.slice(0, 7), -1)).to],
            ["Prossimo mese", monthBounds(shiftMonth(today.slice(0, 7), 1)).from, monthBounds(shiftMonth(today.slice(0, 7), 1)).to],
          ] as const
        ).map(([label, start, end]) => (
          <button
            key={label}
            type="button"
            className="button-secondary"
            onClick={() => {
              setMonth(start.slice(0, 7));
              setMark({ from: start, to: end });
              setFrom(start);
              setTo(end);
            }}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          className="button-secondary"
          aria-pressed={multi}
          onClick={() => {
            setMulti((value) => !value);
            setPicked([]);
            setPickAnchor(null);
          }}
        >
          {multi ? `${picked.length} giorni` : "Più giorni"}
        </button>
        {multi && picked.length > 0 && (
          <button
            type="button"
            className="button-primary"
            onClick={() => setModalDates([...picked].sort())}
          >
            Gestisci
          </button>
        )}
        <label>
          Dal
          <input className="text-input" type="date" aria-label="Dal" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          Al
          <input className="text-input" type="date" aria-label="Al" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </label>
        <button
          type="button"
          className="button-secondary"
          onClick={() => {
            if (from && to && from <= to && Date.parse(to) - Date.parse(from) <= 366 * 86400000) {
              setMonth(from.slice(0, 7));
              setMark({ from, to });
              setMessage("");
            } else {
              setMessage("Scegli un intervallo valido di massimo un anno.");
            }
          }}
        >
          Intervallo
        </button>
        <p className="calendar-legend">
          <span className="cal-green">Aperto</span>
          <span className="cal-amber">Ultimi</span>
          <span className="cal-red">Chiuso</span>
        </p>
      </div>
      */}
      {message && !modalDates.length && <AdminNotice key={message} message={message} />}
      {notices.slice(0, 3).map((notice) => (
        <AdminNotice key={notice.id} message={notice.text} />
      ))}
      <div className="calendar-workspace">
        <div className="calendar-view">
          <div className="calendar-month-grid grid grid-cols-7 gap-1">
            {["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"].map((day) => (
              <strong key={day}>{day}</strong>
            ))}
            {(() => {
              const lead =
                (new Date(`${viewStart}T12:00:00Z`).getUTCDay() + 6) % 7;
              const trail = (7 - ((lead + viewDays) % 7)) % 7;
              const cells: { date: string; outside: boolean }[] = [
                ...Array.from({ length: lead }, (_, i) => ({
                  date: shiftDate(viewStart, i - lead),
                  outside: true,
                })),
                ...Array.from({ length: viewDays }, (_, i) => ({
                  date: iso(
                    new Date(
                      Date.parse(`${viewStart}T12:00:00Z`) + i * 86400000,
                    ),
                  ),
                  outside: false,
                })),
                ...Array.from({ length: trail }, (_, i) => ({
                  date: shiftDate(viewEnd, i + 1),
                  outside: true,
                })),
              ];
              return cells.map(({ date, outside }) => {
                const slots = slotsOn(date);
                const rows = slots
                  .slice()
                  .sort(
                    (a, b) =>
                      a.time.localeCompare(b.time) ||
                      a.tourTitle.localeCompare(b.tourTitle, "it"),
                  );
                const dayLabel = multipleMonths
                  ? date.slice(5).split("-").reverse().join("/")
                  : Number(date.slice(8));
                const pills =
                  rows.length > 0 ? (
                    <ul className="calendar-day-rows">
                      {rows.map((slot) => {
                        const code = inferredTourCode(
                          tours.find((tour) => tour.id === slot.tourId) || {
                            title: slot.tourTitle,
                          },
                        );
                        const codeLabel = code || "—";
                        const line = `${slot.time} ${codeLabel} ${slot.reserved}/${slot.capacity}`;
                        return (
                          <li
                            key={slot.id}
                            className={slotTone(slot)}
                            title={line}
                          >
                            <span className="calendar-day-row-when">
                              <span className="calendar-day-row-time">
                                {slot.time}
                              </span>
                              <span className="calendar-day-row-code">
                                {" "}
                                {codeLabel}
                              </span>
                            </span>
                            <span className="calendar-day-row-count">
                              {slot.reserved} / {slot.capacity}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  ) : null;
                if (outside) {
                  return (
                    <div
                      key={`out-${date}`}
                      className="calendar-day cal-outside"
                      aria-hidden="true"
                    >
                      <strong className="calendar-day-number">{dayLabel}</strong>
                      <div className="calendar-day-open">{pills}</div>
                    </div>
                  );
                }
                const marked = !!mark && date >= mark.from && date <= mark.to;
                const checked = picked.includes(date);
                return (
                  <div
                    key={date}
                    className={`calendar-day${checked ? " cal-picked" : ""}${marked ? " cal-marked" : ""}`}
                  >
                    <label className="calendar-day-check">
                      <input
                        type="checkbox"
                        checked={checked}
                        aria-label={`Seleziona ${date} per la programmazione. Maiusc+clic per selezionare un intervallo.`}
                        title="Clic: seleziona giorno · Maiusc+clic: seleziona intervallo"
                        onClick={(event) => {
                          if (!event.shiftKey) return;
                          event.preventDefault();
                          pickDay(date, true);
                        }}
                        onChange={(event) => {
                          if (
                            (
                              event.nativeEvent as MouseEvent | undefined
                            )?.shiftKey
                          ) {
                            return;
                          }
                          pickDay(date, false);
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      className="calendar-day-open"
                      aria-label={`Giorno ${date}`}
                      onClick={() => {
                        setModalDates([date]);
                        setAction("close");
                        setTimes("");
                        setMessage("");
                      }}
                    >
                      <strong className="calendar-day-number">{dayLabel}</strong>
                      {pills}
                    </button>
                  </div>
                );
              });
            })()}
          </div>
        </div>
      </div>
      {bulkOpen && (
        <RecordDrawer
          title="Programmazione"
          subtitle="Operazioni per i tour selezionati"
          close={() => {
            setBulkOpen(false);
            setClosureError("");
          }}
          locked={busy}
        >
          <form
            className="calendar-program-panel"
            onSubmit={(event) => {
              event.preventDefault();
              void submitBulkAction();
            }}
          >
            <fieldset className="calendar-program-tours">
              <legend>
                Tour ·{" "}
                {allSelected
                  ? "tutti"
                  : ids.length === 1
                    ? "1 selezionato"
                    : `${ids.length} selezionati`}
              </legend>
              {fixedTourId ? (
                <p className="calendar-program-hint">
                  {(() => {
                    const tour =
                      orderedTours.find((item) => item.id === fixedTourId) ||
                      selected[0];
                    return tour ? tourFilterLabel(tour) : "Tour corrente";
                  })()}
                </p>
              ) : (
                <div className="calendar-program-tour-list">
                  <label>
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={(e) =>
                        setIds(
                          e.target.checked
                            ? orderedTours.map((t) => t.id)
                            : [],
                        )
                      }
                    />
                    <span>Tutti i tour</span>
                  </label>
                  {orderedTours.map((tour) => (
                    <label key={tour.id}>
                      <input
                        type="checkbox"
                        checked={ids.includes(tour.id)}
                        onChange={(e) =>
                          setIds(
                            e.target.checked
                              ? [...ids, tour.id]
                              : ids.filter((id) => id !== tour.id),
                          )
                        }
                      />
                      <span title={tour.title}>{tourFilterLabel(tour)}</span>
                    </label>
                  ))}
                </div>
              )}
              {!ids.length && (
                <p className="calendar-program-hint">
                  Seleziona almeno un tour in alto.
                </p>
              )}
            </fieldset>

            <div className={closureCss.group}>
              <label className={closureCss.field}>
                Azione da eseguire
                <select
                  className="text-input"
                  aria-label="Azione da eseguire"
                  value={bulkAction}
                  onChange={(e) => {
                    setBulkAction(
                      e.target.value as "close" | "capacity" | "reschedule" | "add",
                    );
                    if (closureError) setClosureError("");
                  }}
                >
                  <option value="close">Chiusura / Cancellazione</option>
                  <option value="capacity">Modifica capienza</option>
                  <option value="reschedule">Cambio orario temporaneo</option>
                  <option value="add">Aggiungi nuova partenza</option>
                </select>
              </label>
            </div>

            <ClosureFormFields
              draft={closureDraft}
              onChange={(next) => {
                setClosureDraft(next);
                if (closureError) setClosureError("");
              }}
              knownTimes={knownTimes}
              pickedDates={picked}
              showTimes={bulkAction === "close" || bulkAction === "capacity"}
              timesLabel={
                bulkAction === "capacity"
                  ? "Orari da modificare"
                  : "Orari da chiudere"
              }
              showRepeat={bulkAction === "close"}
              error={bulkAction === "close" ? closureError : undefined}
            />

            {bulkAction === "capacity" && (
              <div className={closureCss.group}>
                <label className={closureCss.field}>
                  Nuovi posti disponibili
                  <input
                    className="text-input"
                    type="number"
                    min={1}
                    max={10000}
                    value={bulkCapacity}
                    onChange={(e) => setBulkCapacity(Number(e.target.value))}
                  />
                </label>
              </div>
            )}

            {bulkAction === "reschedule" && (
              <div className={closureCss.group}>
                {knownTimes.length > 0 && (
                  <div className={closureCss.timePills} aria-label="Orari esistenti">
                    {knownTimes.map((time) => (
                      <button
                        key={time}
                        type="button"
                        className={closureCss.timePill}
                        aria-pressed={bulkFromTime === time}
                        onClick={() => setBulkFromTime(time)}
                      >
                        {time}
                      </button>
                    ))}
                  </div>
                )}
                <div className={closureCss.twoCols}>
                  <label className={closureCss.field}>
                    Orario attuale
                    <input
                      className="text-input"
                      placeholder="Es. 10:00"
                      value={bulkFromTime}
                      onChange={(e) => setBulkFromTime(e.target.value)}
                    />
                  </label>
                  <label className={closureCss.field}>
                    Nuovo orario
                    <input
                      className="text-input"
                      placeholder="Es. 10:30"
                      value={bulkToTime}
                      onChange={(e) => setBulkToTime(e.target.value)}
                    />
                  </label>
                </div>
                <p className="calendar-program-hint">
                  Sovrascrive la partenza solo per le date selezionate, senza
                  modificare la programmazione di base né ripetersi negli anni.
                </p>
              </div>
            )}

            {bulkAction === "add" && (
              <div className={closureCss.group}>
                <div className={closureCss.twoCols}>
                  <label className={closureCss.field}>
                    Orari (es. 10:00, 14:30)
                    <input
                      className="text-input"
                      placeholder="Es. 10:00"
                      value={bulkAddTimes}
                      onChange={(e) => setBulkAddTimes(e.target.value)}
                    />
                  </label>
                  <label className={closureCss.field}>
                    Posti disponibili
                    <input
                      className="text-input"
                      type="number"
                      min={1}
                      max={10000}
                      value={bulkCapacity}
                      onChange={(e) => setBulkCapacity(Number(e.target.value))}
                    />
                  </label>
                </div>
              </div>
            )}

            {bulkAction !== "close" && closureError && (
              <p className={closureCss.error} role="alert">
                {closureError}
              </p>
            )}

            {bulkAction === "close" && activeClosuresGrouped.length > 0 && !!saveClosure && (
              <details className={closureCss.activeClosures}>
                <summary>
                  <span>
                    Chiusure attive ({activeClosuresGrouped.length})
                  </span>
                  <ChevronDown size={15} aria-hidden />
                </summary>
                <ul className={closureCss.activeList}>
                  {activeClosuresGrouped.map((group) => (
                    <li key={group.key} className={closureCss.activeItem}>
                      <div className={closureCss.activeMeta}>
                        <strong>{group.periodLabel}</strong>
                        <span>
                          {group.timesLabel} · {group.repeatLabel}
                          {selected.length > 1
                            ? ` · ${group.targets.length} tour`
                            : ""}
                        </span>
                      </div>
                      <button
                        type="button"
                        className={`${recordsCss.icon} ${recordsCss.danger}`}
                        disabled={busy}
                        aria-label={`Rimuovi chiusura ${group.periodLabel}`}
                        title={
                          selected.length > 1
                            ? "Rimuovi dai tour selezionati"
                            : "Rimuovi da questo tour"
                        }
                        onClick={() => void removeGroupedClosure(group.targets)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            )}

            <footer className={recordsCss.drawerFooter}>
              <div className="calendar-program-actions">
                <button
                  className="button-primary"
                  type="submit"
                  disabled={busy || !ids.length}
                >
                  {bulkAction === "close"
                    ? "Applica chiusura"
                    : bulkAction === "capacity"
                      ? "Applica capienza"
                      : bulkAction === "reschedule"
                        ? "Applica cambio orario"
                        : "Aggiungi partenze"}
                </button>
              </div>
            </footer>
          </form>
        </RecordDrawer>
      )}
      {!!modalDates.length && (
        <RecordDrawer
          title={
            modalDates.length === 1
              ? modalDates[0].split("-").reverse().join("/")
              : `${modalDates.length} giorni`
          }
          subtitle="Operazioni sul giorno"
          close={() => setModalDates([])}
          locked={busy}
        >
          <div className="calendar-day-panel">
            <div className="calendar-day-panel-body">
            {!ids.length && (
              <p className="calendar-program-hint">
                Seleziona almeno un tour dal menu in alto per applicare modifiche.
              </p>
            )}
            {message && (
              <p className="calendar-program-hint" role="status">
                {message}
              </p>
            )}

            <section className="calendar-day-section" id="calendar-day-partenze">
              <div className="calendar-day-section-head">
                <h4>
                  <span className="calendar-day-section-title-dv">
                    Partenze del giorno
                  </span>
                  <span className="calendar-day-section-title-mv">
                    {modalDates.length === 1
                      ? `Partenze del ${modalDates[0].split("-").reverse().join("/")}`
                      : `Partenze di ${modalDates.length} giorni`}
                  </span>
                </h4>
                {dayTourOptions.length > 1 && (
                  <label className="calendar-day-tour-filter">
                    <select
                      className="text-input"
                      aria-label="Filtra per tour"
                      value={slotTourFilter}
                      onChange={(event) => {
                        setSlotTourFilter(event.target.value);
                        setExpandedSlotId(null);
                      }}
                    >
                      <option value="">Tutti i tour</option>
                      {dayTourOptions.map(([tourId, tourTitle]) => (
                        <option key={tourId} value={tourId}>
                          {tourTitle}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              {daySlots.length === 0 ? (
                <p className="calendar-program-hint">Nessun orario su questo giorno.</p>
              ) : filteredDaySlots.length === 0 ? (
                <p className="calendar-program-hint">
                  Nessuna partenza per il tour selezionato.
                </p>
              ) : (
                <div className="calendar-day-slot-groups">
                  {daySlotsByTour.map((group) => (
                    <div key={group.tourId} className="calendar-day-slot-group">
                      {dayTourOptions.length > 1 && !slotTourFilter && (
                          <h5 className="calendar-day-slot-group-title">
                            <span
                              className="calendar-day-slot-group-name"
                              title={group.tourTitle}
                            >
                              {group.tourTitle}
                            </span>
                            <span className="calendar-day-slot-group-count">
                              {group.slots.length}{" "}
                              {group.slots.length === 1
                                ? "partenza"
                                : "partenze"}
                            </span>
                          </h5>
                        )}
                      <ul className="calendar-day-slots">
                        {group.slots.map((slot) => {
                          const free = slot.closed
                            ? 0
                            : Math.max(0, slot.capacity - slot.reserved);
                          const status = slot.removed
                            ? "rimosso"
                            : slot.closed
                              ? "chiuso"
                              : "aperto";
                          const open = expandedSlotId === slot.id;
                          const when =
                            (modalDates.length > 1
                              ? `${slot.date.slice(8)}/${slot.date.slice(5, 7)} · `
                              : "") + slot.time;
                          return (
                            <li
                              key={slot.id}
                              className={
                                open
                                  ? "calendar-day-slot is-open"
                                  : "calendar-day-slot"
                              }
                            >
                              <button
                                type="button"
                                className="calendar-day-slot-toggle"
                                aria-expanded={open}
                                onClick={() =>
                                  setExpandedSlotId(open ? null : slot.id)
                                }
                              >
                                <span className="calendar-day-slot-toggle-main">
                                  <strong>{when}</strong>
                                  <span className="calendar-day-slot-meta">
                                    {slot.reserved}/{slot.capacity} prenotati ·{" "}
                                    {free} liberi
                                    {slot.minParticipants &&
                                    slot.reserved < slot.minParticipants
                                      ? ` · minimo ${slot.minParticipants}`
                                      : ""}
                                  </span>
                                </span>
                                <span className="calendar-day-slot-toggle-side">
                                  <span
                                    className={`calendar-day-status cal-${status === "aperto" ? "green" : status === "chiuso" ? "red" : "amber"}`}
                                  >
                                    {status}
                                  </span>
                                  <ChevronDown
                                    size={16}
                                    className="calendar-day-slot-chevron"
                                    aria-hidden
                                  />
                                </span>
                              </button>
                              {open && (
                                <div className="calendar-day-slot-body">
                                  <div className="calendar-day-slot-capacity">
                                    <span className="calendar-day-slot-capacity-label">
                                      Posti
                                    </span>
                                    <div className="calendar-day-slot-capacity-row">
                                      <input
                                        className="text-input"
                                        type="number"
                                        min={1}
                                        max={10000}
                                        aria-label="Posti"
                                        value={
                                          slotCapacity[slot.id] ??
                                          slot.capacity
                                        }
                                        onChange={(event) =>
                                          setSlotCapacity((current) => ({
                                            ...current,
                                            [slot.id]: Number(
                                              event.target.value,
                                            ),
                                          }))
                                        }
                                      />
                                      <button
                                        type="button"
                                        className="button-primary"
                                        disabled={busy}
                                        onClick={() =>
                                          void run({
                                            tourIds: [slot.tourId],
                                            from: slot.date,
                                            to: slot.date,
                                            weekdays: [weekday(slot.date)],
                                            times: [slot.time],
                                            action: "capacity",
                                            capacity:
                                              slotCapacity[slot.id] ??
                                              slot.capacity,
                                          })
                                        }
                                      >
                                        Salva posti
                                      </button>
                                      <div className="calendar-day-slot-tools">
                                        {slot.closed && !slot.removed && (
                                          <button
                                            type="button"
                                            className="calendar-day-icon-btn calendar-day-icon-open"
                                            disabled={busy}
                                            aria-label="Riapri partenza"
                                            title="Riapri partenza"
                                            onClick={() =>
                                              void run({
                                                tourIds: [slot.tourId],
                                                from: slot.date,
                                                to: slot.date,
                                                weekdays: [
                                                  weekday(slot.date),
                                                ],
                                                times: [slot.time],
                                                action: "open",
                                                capacity: slot.capacity,
                                              })
                                            }
                                          >
                                            <LockOpen size={16} />
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          className="calendar-day-icon-btn calendar-day-icon-danger"
                                          disabled={busy}
                                          aria-label="Elimina orario"
                                          title="Elimina orario"
                                          onClick={() =>
                                            void run({
                                              tourIds: [slot.tourId],
                                              from: slot.date,
                                              to: slot.date,
                                              weekdays: [
                                                weekday(slot.date),
                                              ],
                                              times: [slot.time],
                                              action: "remove",
                                            })
                                          }
                                        >
                                          <Trash2 size={16} />
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <details
              className="calendar-day-section calendar-day-section-add"
              id="calendar-day-aggiungi"
            >
              <summary className="calendar-day-section-summary">
                <h4>Aggiungi un orario</h4>
                <ChevronDown size={16} aria-hidden />
              </summary>
              <div className="calendar-day-section-body">
                <p className="calendar-program-hint">
                  Crea una nuova partenza su{" "}
                  {modalDates.length === 1
                    ? "questo giorno"
                    : "i giorni selezionati"}
                  , per un solo tour.
                </p>
                <label>
                  Tour
                  <select
                    className="text-input"
                    value={effectiveNewTourId}
                    onChange={(e) => setNewTourId(e.target.value)}
                    required
                  >
                    {addTourOptions.length !== 1 && (
                      <option value="">Seleziona un tour</option>
                    )}
                    {addTourOptions.map((tour) => (
                      <option key={tour.id} value={tour.id}>
                        {tour.title}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="calendar-program-range">
                  <label>
                    Orario
                    <input
                      className="text-input"
                      value={newTime}
                      onChange={(e) => setNewTime(e.target.value)}
                    />
                  </label>
                  <label>
                    Posti disponibili
                    <input
                      className="text-input"
                      type="number"
                      min={1}
                      max={10000}
                      value={capacity}
                      onChange={(e) => setCapacity(Number(e.target.value))}
                    />
                  </label>
                </div>
                <button
                  type="button"
                  className="button-primary"
                  disabled={busy || !effectiveNewTourId}
                  onClick={() => {
                    if (!effectiveNewTourId) {
                      setMessage("Seleziona il tour per la nuova partenza.");
                      return;
                    }
                    const parsed = parseCalendarTimes(newTime);
                    if (!parsed.ok) {
                      setMessage(parsed.error);
                      return;
                    }
                    void run({
                      tourIds: [effectiveNewTourId],
                      dates: modalDates,
                      from: modalDates[0],
                      to: modalDates[modalDates.length - 1],
                      times: parsed.times,
                      action: "open",
                      capacity,
                    });
                  }}
                >
                  Aggiungi orario
                </button>
              </div>
            </details>

            <details
              className="calendar-day-section calendar-day-section-bulk"
              id="calendar-day-azione"
            >
              <summary className="calendar-day-section-summary">
                <h4>Azione su tutte le partenze</h4>
                <ChevronDown size={16} aria-hidden />
              </summary>
              <div className="calendar-day-section-body">
                <p className="calendar-program-hint">
                  Applica la stessa operazione a tutti gli orari del giorno (o
                  solo a quelli indicati).
                </p>
                <label>
                  Operazione
                  <select
                    className="text-input"
                    value={action}
                    onChange={(e) => setAction(e.target.value)}
                  >
                    <option value="close">Chiudi partenze</option>
                    <option value="open">Apri / aggiungi orari</option>
                    <option value="capacity">Modifica capienza</option>
                    <option value="restore">
                      Ripristina programmazione base
                    </option>
                  </select>
                </label>
                <label>
                  Orari coinvolti
                  <input
                    className="text-input"
                    value={times}
                    placeholder="Vuoto = tutti · oppure 10:00, 14:30"
                    onChange={(e) => setTimes(e.target.value)}
                  />
                </label>
                {action !== "close" && action !== "restore" && (
                  <label>
                    Posti per orario
                    <input
                      className="text-input"
                      type="number"
                      min={1}
                      max={10000}
                      value={capacity}
                      onChange={(e) => setCapacity(Number(e.target.value))}
                    />
                  </label>
                )}
                <button
                  type="button"
                  className="button-primary"
                  disabled={busy || !ids.length || !modalDates.length}
                  onClick={() => {
                    const parsed = parseCalendarTimes(times);
                    if (!parsed.ok) {
                      setMessage(parsed.error);
                      return;
                    }
                    if (action === "close" && saveClosure) {
                      void saveClosure({
                        action: "add",
                        tourIds: ids,
                        from: modalDates[0],
                        to: modalDates[modalDates.length - 1],
                        dates: modalDates,
                        times: parsed.times,
                        repeat: "none",
                      }).then(
                        () => setMessage("Chiusura salvata."),
                        (error: unknown) =>
                          setMessage(
                            error instanceof Error
                              ? error.message
                              : "Modifica non salvata.",
                          ),
                      );
                      return;
                    }
                    void run({
                      dates: modalDates,
                      from: modalDates[0],
                      to: modalDates[0],
                      times: parsed.times,
                      action,
                      capacity:
                        action === "close" || action === "restore"
                          ? undefined
                          : capacity,
                    });
                  }}
                >
                  Applica al giorno
                </button>
              </div>
            </details>

            <p className="calendar-program-hint">
              {lastEdit
                ? `Ultima modifica: ${lastEdit.actor || "staff"} il ${new Date(lastEdit.at!).toLocaleString("it-IT", { timeZone: "Europe/Prague", dateStyle: "short", timeStyle: "short" })}`
                : "Nessuna modifica registrata su questi giorni."}
            </p>
            </div>
            <nav className="calendar-day-jump" aria-label="Sezioni rapide">
              <button
                type="button"
                className="button-secondary"
                onClick={() => {
                  const el = document.getElementById(
                    "calendar-day-aggiungi",
                  ) as HTMLDetailsElement | null;
                  if (el) el.open = true;
                  el?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
              >
                Aggiungi un orario
              </button>
              <button
                type="button"
                className="button-secondary"
                onClick={() => {
                  const el = document.getElementById(
                    "calendar-day-azione",
                  ) as HTMLDetailsElement | null;
                  if (el) el.open = true;
                  el?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
              >
                Azione su tutte le partenze
              </button>
            </nav>
          </div>
        </RecordDrawer>
      )}
    </section>
  );
}
