"use client";
import { useState } from "react";
import { Plus, Trash2, Info, Pencil } from "lucide-react";
import type { CatalogTour } from "@/lib/platform/model";
import { pragueLocal, weekdays } from "@/lib/platform/time";
import {
  RecordDrawer,
  RecordPager,
  useRecordPagination,
  recordsCss as records,
} from "./AdminRecords";
import css from "./tour-edit-panels.module.css";
import { CountInput } from "./CountInput";
export function TourOperationsEditor({
  tour: t,
  change,
  closedDates = [],
}: {
  tour: CatalogTour;
  change: (key: keyof CatalogTour, value: unknown) => void;
  closedDates?: string[];
}) {
  const today = pragueLocal(new Date().toISOString()).slice(0, 10);
  const [tab, setTab] = useState("schedule"),
    [adding, setAdding] = useState(false),
    [help, setHelp] = useState(false),
    [date, setDate] = useState(today),
    [times, setTimes] = useState("");
  type Schedule = NonNullable<CatalogTour["weeklySchedules"]>[number];
  const schedules = t.weeklySchedules ?? (t.schedule?.enabled ? [{
    from: t.schedule.from, to: t.schedule.to, weekdays: t.schedule.weekdays,
    times: t.schedule.times, capacity: t.schedule.capacity,
  }] : []);
  const emptySchedule = (): Schedule => ({ from: "", to: "", weekdays: [1, 2, 3, 4, 5, 6, 0], times: [""], capacity: 0 });
  const [schedule, setSchedule] = useState(emptySchedule);
  const [editingSchedule, setEditingSchedule] = useState<number | null>(null);
  const update = (patch: Partial<Schedule>) => setSchedule((current) => ({ ...current, ...patch }));
  const periodValid = !!schedule.from && !!schedule.to && schedule.from <= schedule.to &&
    (Date.parse(schedule.to) - Date.parse(schedule.from)) / 86400000 <= 366;
  const capacityValid = schedule.capacity >= 1 && schedule.capacity <= 10000;
  const timesValid = schedule.times.every((time) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time)) &&
    new Set(schedule.times).size === schedule.times.length;
  const resetSchedule = () => {
    setSchedule(emptySchedule());
    setEditingSchedule(null);
  };
  const closures = [
    ...closedDates.map((day) => ({
      date: day,
      times: [] as string[],
      global: true,
      index: -1,
    })),
    ...(t.closures || []).map((closure, index) => ({
      ...closure,
      global: false,
      index,
    })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const { area: pagingArea, ...paging } = useRecordPagination(closures.length);
  return (
    <div
      className={css.workspace}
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
      <section data-tour-schedule hidden={tab !== "schedule"} className={css.card}>
        <header className={css.sectionHead}>
          <div>
            <h2>Programmazione settimanale</h2>
            <p>
              Orari locali di Praga · le prenotazioni esistenti restano
              conservate.
            </p>
          </div>
          <button
            type="button"
            className={records.icon}
            aria-label="Informazioni sulla programmazione"
            onClick={() => setHelp(true)}
          >
            <Info size={16} />
          </button>
        </header>
        <div className={css.three}>
          <label>Dal
            <input className="text-input" type="date" value={schedule.from} onChange={(event) => update({ from: event.target.value })} />
          </label>
          <label>Al
            <input className="text-input" type="date" value={schedule.to} onChange={(event) => update({ to: event.target.value })} />
          </label>
          <label>Posti per partenza
            <CountInput value={schedule.capacity || undefined} min={1} max={10000} disabled={!periodValid}
              placeholder="Es. 25" onChange={(capacity) => update({ capacity: capacity ?? 0 })} />
          </label>
        </div>
        {schedule.from && schedule.to && !periodValid && <p role="alert">Scegli un periodo in ordine cronologico di massimo un anno.</p>}
        <fieldset className={css.weekdays} disabled={!periodValid || !capacityValid}>
          <legend>Giorni della settimana</legend>
          {weekdays.map(({ day, short }) => (
            <label key={day}>
              <input type="checkbox" checked={schedule.weekdays.includes(day)}
                onChange={(event) => update({ weekdays: event.target.checked ? [...schedule.weekdays, day] : schedule.weekdays.filter((entry) => entry !== day) })} />
              {short}
            </label>
          ))}
        </fieldset>
        <fieldset className={css.timeField} disabled={!periodValid || !capacityValid}>
          <legend>Orari di partenza</legend>
          <div className={css.timeGrid}>
            {schedule.times.map((time, index) => (
              <div key={index}>
                <input className="text-input" aria-label={`Orario ${index + 1}`} type="time" value={time}
                  onChange={(event) => update({ times: schedule.times.map((value, i) => i === index ? event.target.value : value) })} />
                <button type="button" className={records.icon} aria-label={`Rimuovi orario ${index + 1}`} disabled={schedule.times.length === 1}
                  onClick={() => update({ times: schedule.times.filter((_, i) => i !== index) })}><Trash2 size={13} /></button>
              </div>
            ))}
            <button type="button" className="button-secondary" disabled={schedule.times.length >= 10} onClick={() => update({ times: [...schedule.times, ""] })}>
              <Plus size={14} /> Orario
            </button>
          </div>
        </fieldset>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="button-primary"
            disabled={!periodValid || !capacityValid || !timesValid || !schedule.weekdays.length || (editingSchedule === null && schedules.length >= 100)}
            onClick={() => {
              const next = [...schedules];
              next[editingSchedule ?? next.length] = { ...schedule, weekdays: weekdays.map(({ day }) => day).filter((day) => schedule.weekdays.includes(day)), times: [...schedule.times].sort() };
              change("weeklySchedules", next);
              resetSchedule();
            }}>
            {editingSchedule === null ? "Aggiungi regola" : "Salva regola"}
          </button>
          {editingSchedule !== null && <button type="button" className="button-secondary" onClick={resetSchedule}>Annulla modifica</button>}
        </div>
        <p className={css.hint}>Salva il tour per applicare le regole. Quando due regole coprono lo stesso orario, vale la capienza dell’ultima in elenco.</p>
        {!!schedules.length && <ol className={css.scheduleRules}>{schedules.map((rule, index) => (
          <li key={index}>
            <div><strong>{rule.from.split("-").reverse().join("/")} – {rule.to.split("-").reverse().join("/")}</strong>
              <p>{weekdays.filter(({ day }) => rule.weekdays.includes(day)).map(({ short }) => short).join(", ")} · {rule.times.join(", ")} · {rule.capacity} posti</p>
            </div>
            <div className="flex gap-2">
              <button type="button" className={records.icon} aria-label={`Modifica regola ${index + 1}`}
                onClick={() => { setSchedule(rule); setEditingSchedule(index); }}><Pencil size={14} /></button>
              <button type="button" className={`${records.icon} ${records.danger}`} aria-label={`Rimuovi regola ${index + 1}`}
                onClick={() => { change("weeklySchedules", schedules.filter((_, i) => i !== index)); resetSchedule(); }}><Trash2 size={14} /></button>
            </div>
          </li>
        ))}</ol>}
      </section>
      <section hidden={tab !== "closures"} className={records.center}>
        <div className={records.toolbar}>
          <p className={records.caption}>
            Le chiusure generali sono in sola lettura. Per cambiare una chiusura
            del tour, rimuovila e aggiungila di nuovo.
          </p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => setAdding(true)}
          >
            <Plus size={14} />
            Chiusura
          </button>
        </div>
        <div ref={pagingArea} className={records.tableArea}>
          <table className={records.table}>
            <thead>
              <tr>
                <th>Data</th>
                <th>Orari</th>
                <th>Ambito</th>
                <th className={records.actions}>Azioni</th>
              </tr>
            </thead>
            <tbody>
              {closures
                .slice(paging.start, paging.start + paging.size)
                .map((row) => (
                  <tr key={`${row.global}-${row.date}-${row.index}`}>
                    <td>
                      {new Date(row.date + "T12:00:00Z").toLocaleDateString(
                        "it-IT",
                        { dateStyle: "medium", timeZone: "Europe/Prague" },
                      )}
                    </td>
                    <td>
                      {row.times.length
                        ? row.times.join(", ")
                        : "Tutto il giorno"}
                    </td>
                    <td>
                      <span className={records.badge}>
                        {row.global ? "Generale" : "Solo questo tour"}
                      </span>
                    </td>
                    <td className={records.actions}>
                      {!row.global && (
                        <button
                          type="button"
                          className={`${records.icon} ${records.danger}`}
                          aria-label={`Rimuovi chiusura ${row.date}`}
                          onClick={() =>
                            change(
                              "closures",
                              t.closures!.filter(
                                (_, index) => index !== row.index,
                              ),
                            )
                          }
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
          {!closures.length && (
            <p className={records.empty}>Nessuna chiusura configurata.</p>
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
        <div className={css.three}>
          <label data-tour-setting="code">
            Sigla calendario
            <input
              className="text-input"
              value={String(t.code ?? "")}
              maxLength={6}
              placeholder="FT, CM, PRIV…"
              onChange={(e) =>
                change("code", e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))
              }
            />
          </label>
          <label>
            Giorni operativi
            <input
              className="text-input"
              value={t.operatingDays || ""}
              disabled={
                !!schedules.length ||
                !!t.calendarRules?.length ||
                !!t.slots.length
              }
              onChange={(e) => change("operatingDays", e.target.value)}
            />
          </label>
          <label>
            Orario mostrato
            <input
              className="text-input"
              value={t.departureTime || ""}
              disabled={
                !!schedules.length ||
                !!t.calendarRules?.length ||
                !!t.slots.length
              }
              onChange={(e) => change("departureTime", e.target.value)}
            />
          </label>
        </div>
        <p className={css.hint}>
          Giorni e orario sono modificabili qui solo per tour senza partenze;
          negli altri casi derivano dalla programmazione.
        </p>
      </section>
      {adding && (
        <RecordDrawer
          title="Nuova chiusura"
          subtitle="Programmazione del tour"
          close={() => setAdding(false)}
        >
          <div
            className={records.form}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.preventDefault();
            }}
          >
            <div className={records.formGrid}>
              <label>
                Giorno *
                <input
                  className="text-input"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
              <label>
                Orari
                <input
                  className="text-input"
                  placeholder="14:00, 16:00"
                  value={times}
                  onChange={(e) => setTimes(e.target.value)}
                />
              </label>
            </div>
            <p className={records.caption}>
              Lascia gli orari vuoti per chiudere l’intera giornata. Salva il
              tour per applicare le modifiche.
            </p>
            <footer className={records.drawerFooter}>
              <button
                type="button"
                className="button-secondary"
                onClick={() => {
                  setAdding(false);
                  setTimes("");
                  setDate(today);
                }}
              >
                Annulla
              </button>
              <button
                type="button"
                className="button-primary"
                disabled={!date}
                onClick={() => {
                  change("closures", [
                    ...(t.closures || []),
                    { date, times: times.split(/[,;\s]+/).filter(Boolean) },
                  ]);
                  setTimes("");
                  setAdding(false);
                }}
              >
                Aggiungi alla bozza
              </button>
            </footer>
          </div>
        </RecordDrawer>
      )}
      {help && (
        <RecordDrawer
          title="Come funziona la programmazione"
          subtitle="Informazioni operative"
          close={() => setHelp(false)}
        >
          <p className={records.caption}>
            Scegli giorni e orari di Praga. Le partenze del periodo, fino a un
            anno, vengono aggiornate automaticamente. Le chiusure del calendario
            generale valgono per tutti i tour; le prenotazioni esistenti restano
            conservate. Salva il tour per applicare le modifiche.
          </p>
        </RecordDrawer>
      )}
    </div>
  );
}
