"use client";
import { useMemo, useState } from "react";
import { Plus, Trash2, Pencil } from "lucide-react";
import type { CatalogTour } from "@/lib/platform/model";
import type { AnnualClosure, TourClosure } from "@/lib/types";
import {
  isValidMonthDay,
  listTourClosures,
} from "@/lib/platform/annual-closures";
import { pragueLocal, weekdays, weekdaysInRange } from "@/lib/platform/time";
import {
  RecordDrawer,
  RecordPager,
  useRecordPagination,
  recordsCss as records,
} from "./AdminRecords";
import {
  ClosureFormFields,
  createInitialClosureDraft,
  validateClosureDraft,
} from "./ClosureFormFields";
import css from "./tour-edit-panels.module.css";
import { CountInput } from "./CountInput";

const CLOSURE_LIMIT = 500;

export function extractTourKnownTimes(tour: CatalogTour) {
  const set = new Set<string>();
  for (const s of tour.weeklySchedules ?? []) {
    for (const time of s.times) if (time) set.add(time);
  }
  if (tour.schedule?.enabled) {
    for (const time of tour.schedule.times) if (time) set.add(time);
  }
  for (const slot of tour.slots) {
    if (!slot.removed) set.add(pragueLocal(slot.startsAt).slice(11, 16));
  }
  return [...set].sort();
}

export function TourOperationsEditor({
  tour: t,
  change,
}: {
  tour: CatalogTour;
  change: (key: keyof CatalogTour, value: unknown) => void;
}) {
  const today = pragueLocal(new Date().toISOString()).slice(0, 10);
  const [tab, setTab] = useState("schedule");
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState(() => createInitialClosureDraft(today));
  const [formError, setFormError] = useState("");

  type Schedule = NonNullable<CatalogTour["weeklySchedules"]>[number];
  const schedules =
    t.weeklySchedules ??
    (t.schedule?.enabled
      ? [
          {
            from: t.schedule.from,
            to: t.schedule.to,
            weekdays: t.schedule.weekdays,
            times: t.schedule.times,
            capacity: t.schedule.capacity,
          },
        ]
      : []);

  const emptySchedule = (): Schedule => ({
    from: "",
    to: "",
    weekdays: [1, 2, 3, 4, 5, 6, 0],
    times: [""],
    capacity: 0,
  });
  const [schedule, setSchedule] = useState(emptySchedule);
  const [editingSchedule, setEditingSchedule] = useState<number | null>(null);
  const update = (patch: Partial<Schedule>) =>
    setSchedule((current) => ({ ...current, ...patch }));
  const periodValid =
    !!schedule.from && !!schedule.to && schedule.from <= schedule.to;
  const availableScheduleDays = periodValid
    ? weekdaysInRange(schedule.from, schedule.to)
    : weekdays.map(({ day }) => day);
  const visibleScheduleWeekdays = weekdays.filter(({ day }) =>
    availableScheduleDays.includes(day),
  );
  const selectedScheduleDays =
    availableScheduleDays.length <= 1
      ? availableScheduleDays
      : availableScheduleDays.filter((day) => schedule.weekdays.includes(day));
  const capacityValid = schedule.capacity >= 1 && schedule.capacity <= 10000;
  const timesValid =
    schedule.times.every((time) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time)) &&
    new Set(schedule.times).size === schedule.times.length;
  const resetSchedule = () => {
    setSchedule(emptySchedule());
    setEditingSchedule(null);
  };

  const knownTimes = useMemo(() => extractTourKnownTimes(t), [t]);
  const closures = useMemo(() => listTourClosures(t), [t]);
  const { area: pagingArea, ...paging } = useRecordPagination(closures.length);

  function removeClosureRow(source: "closure" | "annual" | "rule", sourceId: string) {
    if (source === "annual") {
      change(
        "annualClosures",
        (t.annualClosures ?? []).filter((row) => row.id !== sourceId),
      );
      return;
    }
    if (source === "rule") {
      change(
        "calendarRules",
        (t.calendarRules ?? []).filter(
          (rule) => !(rule.id === sourceId && rule.action === "close"),
        ),
      );
      return;
    }
    change(
      "closures",
      (t.closures ?? []).filter((row, idx) =>
        row.id ? row.id !== sourceId : String(idx) !== sourceId,
      ),
    );
  }

  function handleAddClosure() {
    const validated = validateClosureDraft(draft);
    if (!validated.ok) {
      setFormError(validated.error);
      return;
    }
    const { from, to, weekdays: days, times, repeat, years } = validated;

    if (repeat === "none") {
      const existing = t.closures ?? [];
      if (existing.length >= CLOSURE_LIMIT) {
        setFormError(`Limite massimo di ${CLOSURE_LIMIT} chiusure raggiunto.`);
        return;
      }
      const nextItem: TourClosure = {
        id: crypto.randomUUID(),
        date: from,
        ...(to !== from ? { toDate: to } : {}),
        ...(to !== from && days.length < 7 ? { weekdays: days } : {}),
        times,
      };
      change("closures", [...existing, nextItem]);
    } else {
      const fromYear = Number(from.slice(0, 4));
      const month = Number(from.slice(5, 7));
      const day = Number(from.slice(8, 10));
      const toMonth = Number(to.slice(5, 7));
      const toDay = Number(to.slice(8, 10));
      if (!isValidMonthDay(month, day) || !isValidMonthDay(toMonth, toDay)) {
        setFormError("Data non valida.");
        return;
      }
      const nextAnnual: AnnualClosure = {
        id: crypto.randomUUID(),
        month,
        day,
        ...(month !== toMonth || day !== toDay ? { toMonth, toDay } : {}),
        ...(to !== from && days.length < 7 ? { weekdays: days } : {}),
        times,
        fromYear,
        untilYear: repeat === "forever" ? null : fromYear + years - 1,
      };
      change("annualClosures", [...(t.annualClosures ?? []), nextAnnual]);
    }

    setAdding(false);
    setFormError("");
    setDraft(createInitialClosureDraft(today));
  }

  return (
    <div
      className={`${css.workspace} ${css.workspaceFill}`}
      onInvalidCapture={(event) => {
        const input = event.target as HTMLInputElement;
        if (tab !== "schedule" && input.closest("[data-tour-schedule]")) {
          event.preventDefault();
          setTab("schedule");
          requestAnimationFrame(() => input.reportValidity());
        }
      }}
    >
      <nav className={css.subnav} aria-label="Opzioni degli orari">
        {[
          ["schedule", "Programmazione"],
          ["closures", `Chiusure (${closures.length})`],
          ["summary", "Sigla e riepilogo"],
        ].map(([key, label]) => (
          <button
            type="button"
            key={key}
            aria-pressed={tab === key}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </nav>

      <section
        data-tour-schedule
        hidden={tab !== "schedule"}
        className={css.card}
      >
        <header className={css.sectionHead}>
          <div>
            <h2>Programmazione settimanale</h2>
            <p>Imposta periodo, capienza, giorni e orari di partenza.</p>
          </div>
        </header>
        <div className={css.three}>
          <label>
            Dal
            <input
              className="text-input"
              type="date"
              value={schedule.from}
              onChange={(event) => update({ from: event.target.value })}
            />
          </label>
          <label>
            Al
            <input
              className="text-input"
              type="date"
              value={schedule.to}
              onChange={(event) => update({ to: event.target.value })}
            />
          </label>
          <label>
            Posti per partenza
            <CountInput
              value={schedule.capacity || undefined}
              min={1}
              max={10000}
              disabled={!periodValid}
              placeholder="Es. 25"
              onChange={(capacity) => update({ capacity: capacity ?? 0 })}
            />
          </label>
        </div>
        {schedule.from && schedule.to && !periodValid && (
          <p role="alert">Scegli un periodo in ordine cronologico (Dal ≤ Al).</p>
        )}
        {visibleScheduleWeekdays.length > 1 && (
          <fieldset
            className={css.weekdays}
            disabled={!periodValid || !capacityValid}
          >
            <legend>Giorni della settimana</legend>
            {visibleScheduleWeekdays.map(({ day, short }) => (
              <label key={day}>
                <input
                  type="checkbox"
                  checked={schedule.weekdays.includes(day)}
                  onChange={(event) =>
                    update({
                      weekdays: event.target.checked
                        ? [...schedule.weekdays, day]
                        : schedule.weekdays.filter((entry) => entry !== day),
                    })
                  }
                />
                {short}
              </label>
            ))}
          </fieldset>
        )}
        <fieldset
          className={css.timeField}
          disabled={!periodValid || !capacityValid}
        >
          <legend>Orari di partenza</legend>
          <div className={css.timeGrid}>
            {schedule.times.map((time, index) => (
              <div key={index}>
                <input
                  className="text-input"
                  aria-label={`Orario ${index + 1}`}
                  type="time"
                  value={time}
                  onChange={(event) =>
                    update({
                      times: schedule.times.map((value, i) =>
                        i === index ? event.target.value : value,
                      ),
                    })
                  }
                />
                <button
                  type="button"
                  className={records.icon}
                  aria-label={`Rimuovi orario ${index + 1}`}
                  disabled={schedule.times.length === 1}
                  onClick={() =>
                    update({
                      times: schedule.times.filter((_, i) => i !== index),
                    })
                  }
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
            <button
              type="button"
              className="button-secondary"
              disabled={schedule.times.length >= 10}
              onClick={() => update({ times: [...schedule.times, ""] })}
            >
              <Plus size={14} /> Orario
            </button>
          </div>
        </fieldset>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="button-primary"
            disabled={
              !periodValid ||
              !capacityValid ||
              !timesValid ||
              !selectedScheduleDays.length ||
              (editingSchedule === null && schedules.length >= 100)
            }
            onClick={() => {
              const next = [...schedules];
              next[editingSchedule ?? next.length] = {
                ...schedule,
                weekdays: selectedScheduleDays,
                times: [...schedule.times].sort(),
              };
              change("weeklySchedules", next);
              resetSchedule();
            }}
          >
            {editingSchedule === null ? "Aggiungi orari" : "Aggiorna orari"}
          </button>
          {editingSchedule !== null && (
            <button
              type="button"
              className="button-secondary"
              onClick={resetSchedule}
            >
              Annulla
            </button>
          )}
        </div>
        {!!schedules.length && (
          <ol className={css.scheduleRules}>
            {schedules.map((item, index) => (
              <li key={index}>
                <div>
                  <strong>
                    {item.from.split("-").reverse().join("/")} –{" "}
                    {item.to.split("-").reverse().join("/")}
                  </strong>
                  <p>
                    {weekdays
                      .filter(({ day }) => item.weekdays.includes(day))
                      .map(({ short }) => short)
                      .join(", ")}{" "}
                    · {item.times.join(", ")} · {item.capacity} posti
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className={records.icon}
                    aria-label={`Modifica orari ${index + 1}`}
                    onClick={() => {
                      setSchedule(item);
                      setEditingSchedule(index);
                    }}
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    type="button"
                    className={`${records.icon} ${records.danger}`}
                    aria-label={`Rimuovi orari ${index + 1}`}
                    onClick={() => {
                      change(
                        "weeklySchedules",
                        schedules.filter((_, i) => i !== index),
                      );
                      resetSchedule();
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section hidden={tab !== "closures"} className={records.center}>
        <div className={records.toolbar}>
          <p className={records.caption}>
            Chiusure attive su questo tour. Eliminando una chiusura qui la
            rimuovi solo da questo tour.
          </p>
          <button
            type="button"
            className="button-primary"
            onClick={() => {
              setDraft(createInitialClosureDraft(today));
              setFormError("");
              setAdding(true);
            }}
          >
            <Plus size={14} />
            Nuova chiusura
          </button>
        </div>
        <div ref={pagingArea} className={records.tableArea}>
          <table className={records.table}>
            <thead>
              <tr>
                <th>Periodo / Data</th>
                <th>Orari</th>
                <th>Ripetizione</th>
                <th className={records.actions}>Elimina</th>
              </tr>
            </thead>
            <tbody>
              {closures
                .slice(paging.start, paging.start + paging.size)
                .map((row) => (
                  <tr key={row.key}>
                    <td>
                      <strong>{row.periodLabel}</strong>
                    </td>
                    <td>
                      {row.times.length
                        ? row.times.join(", ")
                        : "Tutto il giorno"}
                    </td>
                    <td>
                      <span className={records.badge}>{row.repeatLabel}</span>
                    </td>
                    <td className={records.actions}>
                      <button
                        type="button"
                        className={`${records.icon} ${records.danger}`}
                        aria-label={`Rimuovi chiusura ${row.periodLabel}`}
                        onClick={() => removeClosureRow(row.source, row.sourceId)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
          {!closures.length && (
            <p className={records.empty}>Nessuna chiusura per questo tour.</p>
          )}
        </div>
        <RecordPager
          page={paging.page}
          pages={paging.pages}
          total={closures.length}
          onChange={paging.setPage}
        />
      </section>

      <section hidden={tab !== "summary"} className={css.card}>
        <header className={css.sectionHead}>
          <h2>Sigla e riepilogo pubblico</h2>
        </header>
        {(() => {
          const hasDepartures =
            !!schedules.length ||
            !!t.calendarRules?.length ||
            !!t.slots.length;
          return (
            <>
              <div className={css.three}>
                <label data-tour-setting="code">
                  Sigla calendario
                  <input
                    className="text-input"
                    value={String(t.code ?? "")}
                    maxLength={6}
                    placeholder="FT, CM, PRIV…"
                    onChange={(e) =>
                      change(
                        "code",
                        e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""),
                      )
                    }
                  />
                </label>
                {!hasDepartures && (
                  <>
                    <label>
                      Giorni operativi
                      <input
                        className="text-input"
                        value={t.operatingDays || ""}
                        onChange={(e) => change("operatingDays", e.target.value)}
                      />
                    </label>
                    <label>
                      Orario mostrato
                      <input
                        className="text-input"
                        value={t.departureTime || ""}
                        onChange={(e) => change("departureTime", e.target.value)}
                      />
                    </label>
                  </>
                )}
              </div>
              {hasDepartures ? (
                <p className={css.hint}>
                  Giorni operativi e orario sul sito vengono calcolati in
                  automatico dalle partenze aperte.
                </p>
              ) : (
                <p className={css.hint}>
                  Questo tour non ha partenze a calendario: puoi indicare
                  manualmente giorni e orario mostrati sul sito.
                </p>
              )}
            </>
          );
        })()}
      </section>

      {adding && (
        <RecordDrawer
          title="Nuova chiusura"
          subtitle={t.title}
          close={() => {
            setAdding(false);
            setFormError("");
          }}
        >
          <div
            className={records.form}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.preventDefault();
            }}
          >
            <ClosureFormFields
              draft={draft}
              onChange={(next) => {
                setDraft(next);
                if (formError) setFormError("");
              }}
              knownTimes={knownTimes}
              error={formError}
            />
            <footer className={records.drawerFooter}>
              <button
                type="button"
                className="button-secondary"
                onClick={() => {
                  setAdding(false);
                  setFormError("");
                }}
              >
                Annulla
              </button>
              <button
                type="button"
                className="button-primary"
                onClick={handleAddClosure}
              >
                Aggiungi chiusura
              </button>
            </footer>
          </div>
        </RecordDrawer>
      )}
    </div>
  );
}
