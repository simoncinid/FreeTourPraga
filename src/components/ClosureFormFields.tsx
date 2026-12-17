"use client";
import {
  parseCalendarTimes,
  sanitizeClosureTimes,
} from "@/lib/platform/calendar-times";
import { formatItShortDate } from "@/lib/platform/annual-closures";
import { weekdays, weekdaysInRange } from "@/lib/platform/time";
import css from "./closure-form.module.css";

export type ClosureDraft = {
  mode: "single" | "range" | "picked";
  date: string;
  from: string;
  to: string;
  weekdays: number[];
  timeScope: "all" | "custom";
  timesInput: string;
  repeat: "none" | "forever" | "years";
  years: number;
};

export function createInitialClosureDraft(
  today: string,
  pickedDates?: string[],
): ClosureDraft {
  const sorted = pickedDates?.length ? [...new Set(pickedDates)].sort() : [];
  if (sorted.length === 1) {
    return {
      mode: "single",
      date: sorted[0]!,
      from: sorted[0]!,
      to: sorted[0]!,
      weekdays: [1, 2, 3, 4, 5, 6, 0],
      timeScope: "all",
      timesInput: "",
      repeat: "none",
      years: 5,
    };
  }
  if (sorted.length > 1) {
    const first = sorted[0]!;
    const last = sorted[sorted.length - 1]!;
    const spanDays =
      Math.round((Date.parse(last) - Date.parse(first)) / 86400000) + 1;
    const isContiguous = spanDays === sorted.length;
    return {
      mode: isContiguous ? "range" : "picked",
      date: first,
      from: first,
      to: last,
      weekdays: [1, 2, 3, 4, 5, 6, 0],
      timeScope: "all",
      timesInput: "",
      repeat: "none",
      years: 5,
    };
  }
  return {
    mode: "single",
    date: today,
    from: today,
    to: today,
    weekdays: [1, 2, 3, 4, 5, 6, 0],
    timeScope: "all",
    timesInput: "",
    repeat: "none",
    years: 5,
  };
}

function availableClosureWeekdays(
  from: string,
  to: string,
  repeat: ClosureDraft["repeat"],
): number[] {
  if (!from || !to || from > to) return [];
  if (from !== to && repeat !== "none") {
    return weekdays.map(({ day }) => day);
  }
  return weekdaysInRange(from, to);
}

export function validateClosureDraft(
  draft: ClosureDraft,
  pickedDates?: string[],
):
  | {
      ok: true;
      from: string;
      to: string;
      dates?: string[];
      weekdays: number[];
      times: string[];
      repeat: "none" | "forever" | "years";
      years: number;
    }
  | { ok: false; error: string } {
  let times: string[] = [];
  if (draft.timeScope === "custom") {
    if (!draft.timesInput.trim()) {
      return {
        ok: false,
        error: "Seleziona o scrivi almeno un orario da chiudere.",
      };
    }
    const parsed = parseCalendarTimes(draft.timesInput);
    if (!parsed.ok) return parsed;
    times = sanitizeClosureTimes(parsed.times);
    if (!times.length) {
      return {
        ok: false,
        error: "Indica almeno un orario valido (es. 10:00, 14:30).",
      };
    }
  }

  if (draft.mode === "picked") {
    const dates = [...new Set(pickedDates ?? [])].sort();
    if (!dates.length) {
      return { ok: false, error: "Nessun giorno selezionato nel calendario." };
    }
    return {
      ok: true,
      from: dates[0]!,
      to: dates[dates.length - 1]!,
      dates,
      weekdays: [1, 2, 3, 4, 5, 6, 0],
      times,
      repeat: "none",
      years: draft.years,
    };
  }

  if (draft.mode === "single") {
    if (!draft.date) return { ok: false, error: "Scegli la data da chiudere." };
    return {
      ok: true,
      from: draft.date,
      to: draft.date,
      weekdays: [1, 2, 3, 4, 5, 6, 0],
      times,
      repeat: draft.repeat,
      years: draft.years,
    };
  }

  if (!draft.from || !draft.to) {
    return { ok: false, error: "Imposta sia Dal che Al." };
  }
  if (draft.from > draft.to) {
    return { ok: false, error: "La data iniziale deve precedere la data finale." };
  }
  const availableDays = availableClosureWeekdays(draft.from, draft.to, draft.repeat);
  const selectedInRange =
    availableDays.length <= 1
      ? availableDays
      : availableDays.filter((day) => draft.weekdays.includes(day));
  if (!selectedInRange.length) {
    return { ok: false, error: "Seleziona almeno un giorno della settimana." };
  }
  const allPossibleSelected = selectedInRange.length === availableDays.length;
  const orderedDays = allPossibleSelected
    ? weekdays.map(({ day }) => day)
    : selectedInRange;
  return {
    ok: true,
    from: draft.from,
    to: draft.to,
    weekdays: orderedDays,
    times,
    repeat: draft.repeat,
    years: draft.years,
  };
}

export function ClosureFormFields({
  draft,
  onChange,
  knownTimes = [],
  pickedDates,
  error,
  showTimes = true,
  timesLabel = "Orari da chiudere",
  showRepeat = true,
}: {
  draft: ClosureDraft;
  onChange: (next: ClosureDraft) => void;
  knownTimes?: string[];
  pickedDates?: string[];
  error?: string;
  showTimes?: boolean;
  timesLabel?: string;
  showRepeat?: boolean;
}) {
  const update = (patch: Partial<ClosureDraft>) =>
    onChange({ ...draft, ...patch });

  const parsedTimes = parseCalendarTimes(draft.timesInput);
  const activeTimes = parsedTimes.ok
    ? sanitizeClosureTimes(parsedTimes.times)
    : [];

  function toggleKnownTime(time: string) {
    const next = activeTimes.includes(time)
      ? activeTimes.filter((t) => t !== time)
      : [...activeTimes, time].sort();
    update({ timesInput: next.join(", ") });
  }

  const hasPicked = (pickedDates?.length ?? 0) > 1;
  const availableRangeDays =
    draft.mode === "range"
      ? availableClosureWeekdays(draft.from, draft.to, draft.repeat)
      : [];
  const visibleWeekdays = weekdays.filter(({ day }) =>
    availableRangeDays.includes(day),
  );

  return (
    <div className={css.form}>
      <div className={css.group}>
        <span className={css.groupLabel}>Periodo</span>
        <div className={css.segmented} role="group" aria-label="Tipo di periodo">
          <button
            type="button"
            aria-pressed={draft.mode === "single"}
            onClick={() => update({ mode: "single" })}
          >
            Data singola
          </button>
          <button
            type="button"
            aria-pressed={draft.mode === "range"}
            onClick={() =>
              update({
                mode: "range",
                from: draft.from || draft.date,
                to:
                  draft.to && draft.to >= (draft.from || draft.date)
                    ? draft.to
                    : draft.from || draft.date,
              })
            }
          >
            Intervallo (Dal – Al)
          </button>
          {hasPicked && (
            <button
              type="button"
              aria-pressed={draft.mode === "picked"}
              onClick={() => update({ mode: "picked", repeat: "none" })}
            >
              Selezionati ({pickedDates!.length})
            </button>
          )}
        </div>

        {draft.mode === "single" && (
          <label className={css.field}>
            Data
            <input
              className="text-input"
              type="date"
              value={draft.date}
              onChange={(e) =>
                update({
                  date: e.target.value,
                  from: e.target.value,
                  to: draft.to < e.target.value ? e.target.value : draft.to,
                })
              }
            />
          </label>
        )}

        {draft.mode === "range" && (
          <>
            <div className={css.twoCols}>
              <label className={css.field}>
                Dal
                <input
                  className="text-input"
                  type="date"
                  value={draft.from}
                  onChange={(e) =>
                    update({
                      from: e.target.value,
                      to: draft.to < e.target.value ? e.target.value : draft.to,
                    })
                  }
                />
              </label>
              <label className={css.field}>
                Al
                <input
                  className="text-input"
                  type="date"
                  value={draft.to}
                  min={draft.from}
                  onChange={(e) => update({ to: e.target.value })}
                />
              </label>
            </div>
            {visibleWeekdays.length > 1 && (
              <div className={css.group}>
                <span className={css.groupLabel}>Giorni inclusi</span>
                <div className={css.weekdays}>
                  {visibleWeekdays.map(({ day, short }) => (
                    <label key={day} className={css.dayChip}>
                      <input
                        type="checkbox"
                        checked={draft.weekdays.includes(day)}
                        onChange={(e) =>
                          update({
                            weekdays: e.target.checked
                              ? [...draft.weekdays, day]
                              : draft.weekdays.filter((d) => d !== day),
                          })
                        }
                      />
                      {short}
                    </label>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {draft.mode === "picked" && pickedDates && (
          <p className={css.pickedSummary}>
            {pickedDates
              .slice(0, 8)
              .map(formatItShortDate)
              .join(", ")}
            {pickedDates.length > 8 ? ` (+${pickedDates.length - 8} altri)` : ""}
          </p>
        )}
      </div>

      {showTimes && (
      <div className={css.group}>
        <span className={css.groupLabel}>{timesLabel}</span>
        <div className={css.segmented} role="group" aria-label={timesLabel}>
          <button
            type="button"
            aria-pressed={draft.timeScope === "all"}
            onClick={() => update({ timeScope: "all", timesInput: "" })}
          >
            Tutto il giorno
          </button>
          <button
            type="button"
            aria-pressed={draft.timeScope === "custom"}
            onClick={() => update({ timeScope: "custom" })}
          >
            Solo alcuni orari
          </button>
        </div>

        {draft.timeScope === "custom" && (
          <>
            {knownTimes.length > 0 && (
              <div className={css.timePills} aria-label="Orari del tour">
                {knownTimes.map((time) => (
                  <button
                    key={time}
                    type="button"
                    className={css.timePill}
                    aria-pressed={activeTimes.includes(time)}
                    onClick={() => toggleKnownTime(time)}
                  >
                    {time}
                  </button>
                ))}
              </div>
            )}
            <label className={css.field}>
              Orari (separati da virgola)
              <input
                className="text-input"
                placeholder="Es. 10:00, 14:30"
                value={draft.timesInput}
                onChange={(e) => update({ timesInput: e.target.value })}
              />
            </label>
          </>
        )}
      </div>
      )}

      {showRepeat && draft.mode !== "picked" && (
        <div className={css.group}>
          <div className={draft.repeat === "years" ? css.repeatRow : undefined}>
            <label className={css.field}>
              Ripetizione annuale
              <select
                className="text-input"
                value={draft.repeat}
                onChange={(e) =>
                  update({
                    repeat: e.target.value as "none" | "forever" | "years",
                  })
                }
              >
                <option value="none">Non ripetere (solo queste date)</option>
                <option value="forever">Ogni anno (per sempre)</option>
                <option value="years">Ogni anno (per N anni)</option>
              </select>
            </label>
            {draft.repeat === "years" && (
              <label className={`${css.field} ${css.yearsField}`}>
                Anni
                <input
                  className="text-input"
                  type="number"
                  min={1}
                  max={50}
                  value={draft.years}
                  onChange={(e) =>
                    update({
                      years: Math.min(
                        50,
                        Math.max(1, Number(e.target.value) || 1),
                      ),
                    })
                  }
                />
              </label>
            )}
          </div>
        </div>
      )}

      {error && (
        <p className={css.error} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
