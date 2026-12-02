"use client";
import ui from "./public-ui.module.css";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { managedBooking } from "@/lib/platform/booking";
import { bookingLabels, bookingState } from "@/lib/platform/booking-states";
import { minimumContributionNote } from "@/lib/tour-rules";
import { formatMoney } from "@/lib/format";
import { SlotDatePicker } from "./SlotDatePicker";
type Booking = Awaited<ReturnType<typeof managedBooking>>;
const date = (value: string) =>
  new Date(value).toLocaleString("it-IT", {
    timeZone: "Europe/Prague",
    dateStyle: "full",
    timeStyle: "short",
  });
const pragueDay = (value: string) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Prague" }).format(new Date(value));
export function ManageBooking({ pnr, proof }: { pnr: string; proof: string }) {
  const [booking, setBooking] = useState<Booking | null>(null),
    [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [slot, setSlot] = useState(""),
    [firstName, setFirstName] = useState(""),
    [lastName, setLastName] = useState(""),
    [email, setEmail] = useState(""),
    [phone, setPhone] = useState("");
  const feedbackRef = useRef<HTMLParagraphElement>(null);
  const selectedDay = booking?.slots.find((item) => item.id === slot)
    ? pragueDay(booking.slots.find((item) => item.id === slot)!.startsAt)
    : "";
  const availableDays = booking
    ? [...new Set(booking.slots.map((item) => pragueDay(item.startsAt)))].sort()
    : [];
  const timesForDay = booking?.slots.filter((item) => pragueDay(item.startsAt) === selectedDay) ?? [];
  useEffect(() => {
    if (!message) return;
    feedbackRef.current?.focus();
    feedbackRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [message]);
  function applyBooking(data: Booking) {
    setBooking(data);
    setSlot(data.slotId);
    const names = data.name.trim().split(/\s+/);
    setFirstName(names.shift() || "");
    setLastName(names.join(" "));
    setEmail(data.email);
    setPhone(data.phone);
  }
  async function send(action = "view", fields: Record<string, unknown> = {}) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const r = await fetch(`/api/platform/manage/${encodeURIComponent(pnr)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proof, action, ...fields }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || "Operazione non riuscita");
      applyBooking(d);
      if (action !== "view")
        setMessage(
          action === "cancel"
            ? "Prenotazione cancellata. Riceverai la comunicazione aggiornata via email."
            : action === "edit"
              ? "Dati aggiornati. Riceverai la conferma aggiornata via email."
              : "Partenza aggiornata. Riceverai la nuova conferma via email.",
        );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Connessione non disponibile.");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/platform/manage/${encodeURIComponent(pnr)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ proof, action: "view" }),
      signal: controller.signal,
    })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw Error(data.error || "Link non valido");
        applyBooking(data);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [pnr, proof]);
  const savedNames = booking?.name.trim().split(/\s+/) ?? [];
  const unchangedDetails = booking &&
    firstName === (savedNames[0] || "") &&
    lastName === savedNames.slice(1).join(" ") &&
    email === booking.email && phone === booking.phone;
  return (
    <section className={`${ui.page} ${ui.management} section`}>
      <div className="container-page max-w-3xl">
        <p className="micro-label text-primary">La tua prenotazione · {pnr}</p>
        <h1 className="display-xl my-5">Organizza la tua visita.</h1>
        <p className="mb-6">
          Da questo link puoi gestire esclusivamente questa prenotazione, senza
          registrazione.
        </p>
        {error && (
          <p role="alert" className="card mb-5 p-5 text-red-700">
            {error}
          </p>
        )}
        {message && (
          <p ref={feedbackRef} tabIndex={-1} role="status" className="card mb-5 p-5">
            {message}
          </p>
        )}
        {!booking && !error && <p role="status">Caricamento…</p>}
        {booking && (
          <>
            <article className="card mb-6 grid gap-4 p-6">
              <span
                className={`status-chip ${booking.status === "confirmed" ? "status-success" : booking.status === "pending" || booking.status === "awaiting_payment" ? "status-warning" : "status-muted"}`}
              >
                {bookingLabels[bookingState(booking.status)]}
              </span>
              <h2 className="display-md">{booking.tourTitle}</h2>
              <p>{date(booking.startsAt)} · ora di Praga</p>
              <p>{booking.totalGuests} partecipanti</p>
              {Boolean(booking.minimumContributionCents) && <p>{minimumContributionNote(booking.minimumContributionCents!)}</p>}
              {booking.totalCents > 0 && <p>
                {formatMoney(booking.totalCents, booking.currency)} ·{" "}
                {booking.refundStatus === "succeeded" || booking.paymentStatus === "refunded"
                  ? "Rimborsato"
                  : booking.paidCents >= booking.totalCents
                    ? "Pagato"
                    : booking.paidCents > 0
                      ? `Acconto ricevuto: ${formatMoney(booking.paidCents, booking.currency)}. Saldo: ${formatMoney(booking.totalCents - booking.paidCents, booking.currency)}.`
                      : booking.paymentMethod === "bank_transfer" ? "Bonifico in attesa"
                        : booking.paymentMethod === "whatsapp" ? "Saldo da concordare su WhatsApp" : "Contanti sul posto"}
              </p>}
              {booking.paymentMethod === "bank_transfer" && (
                <p className="whitespace-pre-wrap">
                  Causale: {booking.pnr}. {booking.paymentInstructions}
                </p>
              )}
              {booking.categorySnapshot && (
                <p>
                  {booking.categorySnapshot
                    .filter((c) => c.quantity)
                    .map((c) => `${c.quantity} ${c.label}`)
                    .join(" · ")}
                </p>
              )}
              <p>
                {booking.meetingPoint}
                <br />
                {booking.meetingAddress}
              </p>
              <div className="flex flex-wrap gap-3">
                <a
                  className="button-secondary"
                  href={booking.mapUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  Apri la mappa
                </a>
                <a className="button-secondary" href={booking.calendarUrl}>
                  Aggiungi al calendario
                </a>
              </div>
              {booking.status === "cancelled" && (
                <p>
                  {booking.cancellationReason}
                  {booking.refundCents
                    ? ` · Rimborso previsto: ${formatMoney(booking.refundCents, booking.currency)} · stato: ${booking.refundStatus === "succeeded" ? "completato" : booking.refundStatus === "manual" ? "in gestione allo staff" : "in elaborazione"}`
                    : ""}
                </p>
              )}
              {!booking.canMove &&
                !booking.canCancel &&
                booking.status !== "cancelled" && (
                  <p className="text-sm">
                    Non puoi più modificare o cancellare online questa
                    prenotazione. Contatta il team per assistenza.
                  </p>
                )}
            </article>
            {booking.canEditDetails && (
              <form
                className="card mb-6 grid gap-4 p-6"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (busy) return;
                  send("edit", {
                    firstName,
                    lastName,
                    email,
                    phone,
                    ...(booking.canMove ? { slotId: slot } : {}),
                  });
                }}
              >
                <h2 className="display-md">Modifica i tuoi dati</h2>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label>Nome<input className="text-input mt-2" autoComplete="given-name" required maxLength={80} value={firstName} onChange={(e) => setFirstName(e.target.value)} disabled={busy} /></label>
                  <label>Cognome<input className="text-input mt-2" autoComplete="family-name" required maxLength={80} value={lastName} onChange={(e) => setLastName(e.target.value)} disabled={busy} /></label>
                  <label>Email<input className="text-input mt-2" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} disabled={busy} /></label>
                  <label>Telefono<input className="text-input mt-2" type="tel" autoComplete="tel" maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} disabled={busy} /></label>
                </div>
                {booking.canMove && (
                  <>
                    <h3 className="font-bold">Cambia data o orario</h3>
                    <p className="text-sm">Puoi cambiare partenza su questo tour fino a {booking.cancellationHours} ore prima, a parità di partecipanti e in base alla disponibilità.</p>
                    <SlotDatePicker
                      days={availableDays}
                      value={selectedDay}
                      onChange={(day) => {
                        const next = booking.slots.find((item) => pragueDay(item.startsAt) === day);
                        if (next) setSlot(next.id);
                      }}
                      placeholder="Scegli una nuova data"
                    />
                    {timesForDay.length > 0 && (
                      <label>Orario
                        <select className="text-input mt-2" value={slot} onChange={(e) => setSlot(e.target.value)} disabled={busy}>
                          {timesForDay.map((item) => (
                            <option key={item.id} value={item.id}>
                              {new Date(item.startsAt).toLocaleTimeString("it-IT", { timeZone: "Europe/Prague", hour: "2-digit", minute: "2-digit" })}
                              {item.id === booking.slotId ? " · partenza attuale" : ` · ${item.available} posti disponibili`}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </>
                )}
                <button
                  disabled={busy || !firstName.trim() || !lastName.trim() || !email.trim() || Boolean(unchangedDetails && (!booking.canMove || slot === booking.slotId))}
                  className="button-secondary"
                >
                  Salva le modifiche
                </button>
              </form>
            )}
            {booking.canCancel && (
              <details className="card mb-6 p-6">
                <summary className="cursor-pointer font-bold">
                  Cancella questa prenotazione
                </summary>
                <form
                  className="mt-5 grid gap-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (busy) return;
                    send("cancel", {
                      reason: new FormData(e.currentTarget).get("reason"),
                    });
                  }}
                >
                  <p>
                    {booking.paidCents >= booking.totalCents && booking.totalCents > 0
                      ? `Rimborso previsto secondo le condizioni accettate: ${formatMoney(booking.refundPreviewCents, booking.currency)}.`
                      : "Non ci sono pagamenti registrati da rimborsare."}{" "}
                    I posti saranno liberati dopo la conferma.
                  </p>
                  <label>
                    Motivo della cancellazione
                    <textarea
                      className="text-input"
                      name="reason"
                      minLength={2}
                      maxLength={1000}
                      required
                      disabled={busy}
                    />
                  </label>
                  <label className="flex items-start gap-3 text-sm">
                    <input type="checkbox" required disabled={busy} />
                    Confermo di voler cancellare questa prenotazione.
                  </label>
                  <button disabled={busy} className="button-secondary button-danger">
                    Conferma cancellazione
                  </button>
                </form>
              </details>
            )}
          </>
        )}
        <Link href="/contatti" className="button-secondary">
          Contatta il team
        </Link>
      </div>
    </section>
  );
}
