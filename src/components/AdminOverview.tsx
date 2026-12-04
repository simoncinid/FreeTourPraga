"use client";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  Ticket,
  Wallet,
  CircleCheck,
  Clock3,
  ArrowUpRight,
  Inbox,
  CalendarDays,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import type { PlatformState, Reservation } from "@/lib/platform/model";
import { amountPaid, bookingLabels, bookingState } from "@/lib/platform/booking-states";
import { formatMoney } from "@/lib/format";
import { bookingsReceivedOn, pragueLocal } from "@/lib/platform/time";
import { RecordDrawer, recordsCss } from "./AdminRecords";
import { InquiryDrawer } from "./InquiriesManager";
import css from "./admin-overview.module.css";

const REQUESTS_PER_PAGE = 4;

type RangeMode = "oggi" | "ieri" | "domani" | "range";

const date = (value: string) =>
  new Date(value).toLocaleString("it-IT", {
    timeZone: "Europe/Prague",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

function money(rows: Reservation[], amount = (row: Reservation) => row.totalCents) {
  const sums = new Map<string, number>();
  for (const row of rows) {
    const currency = row.currency || "EUR";
    sums.set(currency, (sums.get(currency) || 0) + amount(row));
  }
  return sums.size
    ? [...sums].map(([currency, cents]) => ({
        currency,
        text: formatMoney(cents, currency),
      }))
    : [{ currency: "EUR", text: formatMoney(0) }];
}

function pragueToday() {
  return pragueLocal(new Date().toISOString()).slice(0, 10);
}

function shiftDay(day: string, delta: number) {
  const base = new Date(`${day}T12:00:00Z`);
  base.setUTCDate(base.getUTCDate() + delta);
  return base.toISOString().slice(0, 10);
}

export function AdminOverview({
  data,
  busy,
  filterSlot,
  updateInquiry,
  removeInquiry,
  markBookingUnread,
  updateBookingStatus,
}: {
  data: Pick<PlatformState, "bookings" | "inquiries" | "tours">;
  busy: boolean;
  filterSlot: HTMLDivElement | null;
  updateInquiry: (id: string, status: string) => Promise<unknown>;
  removeInquiry: (id: string) => Promise<unknown>;
  markBookingUnread: (pnr: string) => Promise<void>;
  updateBookingStatus?: (
    pnr: string,
    status: "confirmed" | "pending",
  ) => Promise<unknown>;
}) {
  const initialToday = pragueToday();
  const [now, setNow] = useState(() => Date.now()),
    [page, setPage] = useState(0),
    [selected, setSelected] = useState<string | null>(null),
    [recentOpen, setRecentOpen] = useState(false),
    [recentFilter, setRecentFilter] = useState<"unconfirmed" | "all" | "confirmed">("unconfirmed"),
    [mode, setMode] = useState<RangeMode>("oggi"),
    [from, setFrom] = useState(initialToday),
    [to, setTo] = useState(initialToday);
  const today = pragueLocal(new Date(now).toISOString()).slice(0, 10);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  const range = useMemo(() => {
    if (mode === "oggi") return { from: today, to: today };
    if (mode === "ieri") {
      const day = shiftDay(today, -1);
      return { from: day, to: day };
    }
    if (mode === "domani") {
      const day = shiftDay(today, 1);
      return { from: day, to: day };
    }
    const start = from <= to ? from : to;
    const end = from <= to ? to : from;
    return { from: start, to: end };
  }, [mode, from, to, today]);

  const toursBySlug = useMemo(() => new Map(data.tours.map((tour) => [tour.slug, tour])), [data.tours]);
  const slotsByTour = useMemo(() => new Map(
    data.tours.map((tour) => [tour.slug, new Map(tour.slots.map((slot) => [slot.id, slot]))]),
  ), [data.tours]);
  const scoped = useMemo(() => data.bookings.filter((row) => {
    if (row.status === "cancelled") return false;
    const day = pragueLocal(slotsByTour.get(row.tourSlug)?.get(row.slotId)?.startsAt || row.createdAt).slice(0, 10);
    return day >= range.from && day <= range.to;
  }), [data.bookings, slotsByTour, range.from, range.to]);

  const collected = scoped.filter((row) => amountPaid(row) > 0),
    outstanding = scoped.filter((row) => row.totalCents > amountPaid(row));
  const todayArrivals = bookingsReceivedOn(data.bookings, today).length;
  const sortedRecent = useMemo(
    () =>
      data.bookings
        .slice()
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .slice(0, 50),
    [data.bookings],
  );
  const recent = useMemo(() => sortedRecent.slice(0, 10), [sortedRecent]);
  const unconfirmedRecent = useMemo(
    () =>
      sortedRecent.filter((b) => {
        const st = bookingState(b.status);
        return st === "pending" || st === "awaiting_payment";
      }),
    [sortedRecent],
  );
  const confirmedRecent = useMemo(
    () => sortedRecent.filter((b) => bookingState(b.status) === "confirmed"),
    [sortedRecent],
  );
  const drawerBookings =
    recentFilter === "unconfirmed"
      ? unconfirmedRecent
      : recentFilter === "confirmed"
        ? confirmedRecent
        : sortedRecent;
  const bookingLink = (payment?: string) => {
    const query = new URLSearchParams({ status: "active", from: range.from, to: range.to });
    if (payment) query.set("payment", payment);
    return `/admin/prenotazioni?${query}`;
  };
  const rows = data.inquiries
      .slice()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    pending = rows.filter((row) => row.status === "new").length;
  const pages = Math.max(1, Math.ceil(rows.length / REQUESTS_PER_PAGE)),
    current = Math.min(page, pages - 1),
    inquiry = rows.find((row) => row.id === selected);
  const departures = data.tours
    .filter((tour) => tour.published)
    .flatMap((tour) =>
      tour.slots
        .filter(
          (slot) => !slot.closed && new Date(slot.startsAt).getTime() >= now,
        )
        .map((slot) => ({ tour, slot })),
    )
    .sort((a, b) => a.slot.startsAt.localeCompare(b.slot.startsAt))
    .slice(0, 3);
  const metrics = [
    {
      label: "Prenotazioni attive",
      icon: Ticket,
      tone: css.blue,
      values: [{ currency: "", text: String(scoped.length) }],
      note: "Escluse le cancellazioni",
      href: bookingLink(),
    },
    {
      label: "Vendite",
      icon: Wallet,
      tone: css.orange,
      values: money(scoped),
      note: "Totale nel periodo filtrato",
      href: bookingLink(),
    },
    {
      label: "Incassato",
      icon: CircleCheck,
      tone: css.green,
      values: money(collected, amountPaid),
      note: `${collected.length} prenotazioni con incassi`,
      href: bookingLink("collected"),
    },
    {
      label: "Da incassare",
      icon: Clock3,
      tone: css.amber,
      values: money(outstanding, (row) => row.totalCents - amountPaid(row)),
      note: `${outstanding.length} prenotazioni da saldare`,
      href: bookingLink("outstanding"),
    },
  ];

  const filters = (
    <div className={css.filters} role="group" aria-label="Periodo KPI">
      <div className={css.filterPresets}>
        {(
          [
            ["oggi", "Oggi"],
            ["ieri", "Ieri"],
            ["domani", "Domani"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={mode === value ? css.filterActive : css.filterBtn}
            aria-pressed={mode === value}
            onClick={() => setMode(value)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className={css.filterRange}>
        <label>
          <span>Dal</span>
          <input
            type="date"
            className={css.filterDate}
            value={range.from}
            onChange={(e) => {
              if (!e.target.value) return;
              setFrom(e.target.value);
              setTo(e.target.value > range.to ? e.target.value : range.to);
              setMode("range");
            }}
          />
        </label>
        <label>
          <span>Al</span>
          <input
            type="date"
            className={css.filterDate}
            value={range.to}
            min={mode === "range" ? from : range.from}
            onChange={(e) => {
              if (!e.target.value) return;
              setFrom(e.target.value < range.from ? e.target.value : range.from);
              setTo(e.target.value);
              setMode("range");
            }}
          />
        </label>
      </div>
    </div>
  );

  return (
    <div className={css.overview}>
      {filterSlot ? createPortal(filters, filterSlot) : null}
      <section
        className={css.metrics}
        aria-label="Riepilogo prenotazioni e incassi"
      >
        {metrics.map((metric) => (
          <Link className={css.metric} href={metric.href} key={metric.label}>
            <div className={css.metricHeader}>
              <span className={`${css.metricIcon} ${metric.tone}`}>
                <metric.icon size={17} />
              </span>
              <span>{metric.label}</span>
              <ArrowUpRight size={14} className={css.metricArrow} />
            </div>
            <div className={css.values}>
              {metric.values.map((value) => (
                <strong key={value.currency}>{value.text}</strong>
              ))}
            </div>
            <p>{metric.note}</p>
          </Link>
        ))}
      </section>
      <div className={css.panels}>
        <aside className={css.side}>
          <section className={`${css.card} ${css.newBookings}`}>
            <header className={css.cardHeader}>
              <div className={css.cardTitle}>
                <span className={`${css.metricIcon} ${css.blue}`}>
                  <Ticket size={17} />
                </span>
                <h2>Ultime prenotazioni</h2>
              </div>
              <button
                type="button"
                className={css.openPanelBtn}
                onClick={() => setRecentOpen(true)}
              >
                Pannello <ArrowUpRight size={14} />
              </button>
            </header>
            <p className={css.newBookingsCount}>
              {todayArrivals} prenotazioni inserite oggi
              {unconfirmedRecent.length > 0
                ? ` · ${unconfirmedRecent.length} da confermare`
                : ""}
            </p>
            {recent.length ? (
              <ul className={css.newBookingsList}>
                {recent.map((booking) => {
                  const tour = toursBySlug.get(booking.tourSlug);
                  const departure = slotsByTour.get(booking.tourSlug)?.get(booking.slotId);
                  const state = bookingState(booking.status);
                  return (
                    <li key={booking.id} className={booking.staffRead ? undefined : css.unreadBooking}>
                      <Link href={`/admin/prenotazioni/${booking.pnr}`} prefetch={false}>
                        <span className={css.bookingName}>
                          {booking.name}
                          {!booking.staffRead && <span className="sr-only"> (non letta)</span>}
                        </span>
                        <span>{tour?.title || booking.tourSlug} · {booking.pnr}</span>
                        <small>
                          Inserita {date(booking.createdAt)}
                          {departure ? ` · tour ${date(departure.startsAt)}` : ""}
                          {state === "cancelled"
                            ? " · annullata/scaduta"
                            : ` · ${bookingLabels[state]}`}
                        </small>
                      </Link>
                      {state !== "cancelled" && updateBookingStatus && (
                        state === "confirmed" ? (
                          <span className={css.quickConfirmedPill}>Confermato</span>
                        ) : (
                          <button
                            type="button"
                            className={css.quickConfirmBtn}
                            disabled={busy}
                            aria-label={`Conferma prenotazione ${booking.pnr}`}
                            onClick={() => void updateBookingStatus(booking.pnr, "confirmed")}
                          >
                            Conferma
                          </button>
                        )
                      )}
                      {booking.staffRead && (
                        <button
                          type="button"
                          className={css.markUnread}
                          disabled={busy}
                          aria-label={`Non letto: prenotazione ${booking.pnr}`}
                          onClick={() => void markBookingUnread(booking.pnr)}
                        >
                          Non letto
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className={css.empty}>Nessuna prenotazione ricevuta</p>
            )}
          </section>
          <section className={`${css.card} ${css.departures}`}>
            <header className={css.cardHeader}>
              <div className={css.cardTitle}>
                <span className={`${css.metricIcon} ${css.orange}`}>
                  <CalendarDays size={17} />
                </span>
                <h2>Prossime partenze</h2>
              </div>
              <Link href="/admin/calendario" aria-label="Apri calendario">
                <ArrowUpRight size={16} />
              </Link>
            </header>
            <div className={css.departureList}>
              {departures.length ? (
                departures.map(({ tour, slot }) => (
                  <Link
                    href="/admin/calendario"
                    key={slot.id}
                    className={css.departure}
                  >
                    <div className={css.dateBox}>
                      <strong>
                        {new Date(slot.startsAt).toLocaleTimeString("it-IT", {
                          timeZone: "Europe/Prague",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </strong>
                      <span>
                        {new Date(slot.startsAt).toLocaleDateString("it-IT", {
                          timeZone: "Europe/Prague",
                          day: "2-digit",
                          month: "short",
                        })}
                      </span>
                    </div>
                    <div className={css.departureInfo}>
                      <strong>{tour.title}</strong>
                      <span>
                        {slot.reserved} prenotati ·{" "}
                        {Math.max(0, slot.capacity - slot.reserved)} posti
                        disponibili
                      </span>
                    </div>
                    <ArrowRight size={14} />
                  </Link>
                ))
              ) : (
                <div className={css.empty}>
                  <CalendarDays size={24} />
                  <p>Nessuna partenza in programma</p>
                </div>
              )}
            </div>
          </section>
        </aside>
        <section className={`${css.card} ${css.requests}`}>
          <header className={css.cardHeader}>
            <div className={css.cardTitle}>
              <span className={`${css.metricIcon} ${css.blue}`}>
                <Inbox size={17} />
              </span>
              <div>
                <h2>Richieste dal sito</h2>
                <p>
                  {pending} da gestire · {rows.length} totali
                </p>
              </div>
            </div>
            <Link href="/admin/richieste">
              Vedi tutte <ArrowUpRight size={14} />
            </Link>
          </header>
          <div className={css.requestList}>
            {rows.length ? (
              rows.slice(current * REQUESTS_PER_PAGE, (current + 1) * REQUESTS_PER_PAGE).map((row) => (
                <button
                  type="button"
                  key={row.id}
                  className={css.requestRow}
                  onClick={() => setSelected(row.id)}
                >
                  <div>
                    <strong>{row.name}</strong>
                    <span
                      className={`${css.badge} ${row.status === "new" ? css.waiting : css.handled}`}
                    >
                      {row.status === "new" ? "Da gestire" : "Gestita"}
                    </span>
                  </div>
                  <p>{row.message}</p>
                  <small>
                    {row.type} · {date(row.createdAt)}
                  </small>
                </button>
              ))
            ) : (
              <div className={css.empty}>
                <Inbox size={27} />
                <p>Nessuna richiesta ricevuta</p>
                <span>I nuovi messaggi compariranno qui.</span>
              </div>
            )}
          </div>
          <footer className={css.cardFooter}>
            <span>
              {rows.length
                ? `${current * REQUESTS_PER_PAGE + 1}–${Math.min((current + 1) * REQUESTS_PER_PAGE, rows.length)} di ${rows.length} richieste`
                : "Tutto aggiornato"}
            </span>
            <div>
              <button
                type="button"
                className={css.pageButton}
                aria-label="Richieste precedenti"
                disabled={!current}
                onClick={() => setPage(current - 1)}
              >
                <ChevronLeft size={15} />
              </button>
              <button
                type="button"
                className={css.pageButton}
                aria-label="Richieste successive"
                disabled={current >= pages - 1}
                onClick={() => setPage(current + 1)}
              >
                <ChevronRight size={15} />
              </button>
            </div>
          </footer>
        </section>
      </div>
      {recentOpen && (
        <RecordDrawer
          title="Ultime prenotazioni"
          subtitle="Conferma o lascia da confermare senza aprire ogni scheda"
          close={() => setRecentOpen(false)}
          locked={busy}
        >
          <div className={css.drawerTabs} role="group" aria-label="Filtra ultime prenotazioni">
            <button
              type="button"
              className={css.drawerTab}
              aria-pressed={recentFilter === "unconfirmed"}
              onClick={() => setRecentFilter("unconfirmed")}
            >
              Da confermare ({unconfirmedRecent.length})
            </button>
            <button
              type="button"
              className={css.drawerTab}
              aria-pressed={recentFilter === "all"}
              onClick={() => setRecentFilter("all")}
            >
              Tutte recenti ({sortedRecent.length})
            </button>
            <button
              type="button"
              className={css.drawerTab}
              aria-pressed={recentFilter === "confirmed"}
              onClick={() => setRecentFilter("confirmed")}
            >
              Confermate ({confirmedRecent.length})
            </button>
          </div>

          <ul className={css.drawerBookingList}>
            {drawerBookings.length ? (
              drawerBookings.map((booking) => {
                const tour = toursBySlug.get(booking.tourSlug);
                const departure = slotsByTour
                  .get(booking.tourSlug)
                  ?.get(booking.slotId);
                const state = bookingState(booking.status);
                const isConfirmed = state === "confirmed";
                return (
                  <li key={booking.id} className={css.drawerBookingRow}>
                    <Link
                      href={`/admin/prenotazioni/${booking.pnr}`}
                      prefetch={false}
                      className={css.drawerBookingInfo}
                    >
                      <div className={css.drawerBookingTop}>
                        <strong>{booking.name}</strong>
                        <span
                          className={`${css.badge} ${
                            isConfirmed ? css.handled : css.waiting
                          }`}
                        >
                          {bookingLabels[state]}
                        </span>
                      </div>
                      <span>
                        {tour?.title || booking.tourSlug} · {booking.pnr} ·{" "}
                        {booking.totalGuests}{" "}
                        {booking.totalGuests === 1 ? "persona" : "persone"}
                        {booking.totalCents > 0
                          ? ` · ${formatMoney(booking.totalCents, booking.currency)}`
                          : ""}
                      </span>
                      <small>
                        Inserita {date(booking.createdAt)}
                        {departure ? ` · partenza ${date(departure.startsAt)}` : ""}
                      </small>
                    </Link>

                    {state !== "cancelled" && updateBookingStatus && (
                      <div
                        className={css.statusToggle}
                        role="group"
                        aria-label={`Stato prenotazione ${booking.pnr}`}
                      >
                        <button
                          type="button"
                          className={css.toggleConfirm}
                          aria-pressed={isConfirmed}
                          disabled={busy || isConfirmed}
                          onClick={() =>
                            void updateBookingStatus(booking.pnr, "confirmed")
                          }
                        >
                          Confermato
                        </button>
                        <button
                          type="button"
                          className={css.toggleUnconfirmed}
                          aria-pressed={!isConfirmed}
                          disabled={busy || !isConfirmed}
                          onClick={() =>
                            void updateBookingStatus(booking.pnr, "pending")
                          }
                        >
                          Non confermato
                        </button>
                      </div>
                    )}
                  </li>
                );
              })
            ) : (
              <li className={css.empty}>
                <p>Nessuna prenotazione in questa vista.</p>
              </li>
            )}
          </ul>

          <footer className={recordsCss.drawerFooter}>
            <Link href="/admin/prenotazioni" className="button-secondary">
              Tutte le prenotazioni
            </Link>
            <button
              type="button"
              className="button-primary"
              onClick={() => setRecentOpen(false)}
            >
              Chiudi
            </button>
          </footer>
        </RecordDrawer>
      )}
      {inquiry && (
        <InquiryDrawer
          item={inquiry}
          busy={busy}
          close={() => setSelected(null)}
          update={updateInquiry}
          remove={removeInquiry}
        />
      )}
    </div>
  );
}
