"use client";
import ui from "./public-ui.module.css";
import { CheckCircle2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { bookingLabels, bookingState } from "@/lib/platform/booking-states";
import { formatMoney } from "@/lib/format";
import type { orderConfirmation } from "@/lib/platform/booking";
type Receipt = Awaited<ReturnType<typeof orderConfirmation>>;
const paidUnconfirmedNote =
  "I tour non sono ancora confermati: la conferma avviene solo cliccando uno dei pulsanti qui sotto e inviando il messaggio WhatsApp.";
const freeUnconfirmedNote =
  "Il Free Tour non è ancora confermato: la conferma avviene solo cliccando il pulsante «Conferma» qui sotto.";
const alreadyConfirmedNotice =
  "I tour sono già confermati. In caso di necessità puoi solo contattarci per richiedere il pagamento o informazioni.";

export function BookingConfirmation({
  initialProof = "",
  initialConfirm = "",
}: {
  initialProof?: string;
  initialConfirm?: "" | "link" | "office" | "free";
}) {
  const [receipt, setReceipt] = useState<Receipt | null>(null),
    [proof, setProof] = useState(""),
    [message, setMessage] = useState(""),
    [confirming, setConfirming] = useState(false),
    [duplicateNotice, setDuplicateNotice] = useState(false),
    [confirmedNow, setConfirmedNow] = useState(false),
    [pendingWaUrl, setPendingWaUrl] = useState("");
  const autoConfirmDone = useRef(false);

  async function runConfirm(
    targetProof: string,
    mode: "link" | "office" | "free",
    openWhatsapp: boolean,
  ) {
    if (confirming) return;
    setConfirming(true);
    setMessage("");
    try {
      const r = await fetch("/api/platform/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proof: targetProof, mode }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || "Conferma non riuscita");
      setReceipt(d.confirmation);
      if (d.alreadyConfirmed) {
        setDuplicateNotice(true);
        setConfirmedNow(false);
        return;
      }
      setConfirmedNow(true);
      setDuplicateNotice(false);
      if (mode === "link" || mode === "office") {
        const waUrl =
          mode === "link"
            ? d.confirmation?.payment?.card
            : d.confirmation?.payment?.office;
        if (waUrl) {
          setPendingWaUrl(waUrl);
          if (openWhatsapp) {
            window.open(waUrl, "_blank", "noopener,noreferrer");
          }
        }
      }
    } catch (e) {
      setMessage(
        e instanceof Error
          ? e.message
          : "Impossibile completare la conferma. Riprova.",
      );
    } finally {
      setConfirming(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const saved = JSON.parse(sessionStorage.getItem("ftp-checkout-receipt") || "null");
        const receiptProof = initialProof || saved?.proof || "";
        if (!receiptProof) {
          setMessage(
            "Trovi il riepilogo e l’esito della prenotazione nella conferma inviata via email.",
          );
          return;
        }
        const r = await fetch("/api/platform/confirmation", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ proof: receiptProof }),
        });
        const d = await r.json();
        if (!r.ok) throw Error(d.error);
        if (cancelled) return;
        setReceipt(d);
        setProof(receiptProof);
        if (initialConfirm && !autoConfirmDone.current) {
          autoConfirmDone.current = true;
          if (d.alreadyConfirmed) {
            setDuplicateNotice(true);
          } else if (d.hasPending) {
            await runConfirm(receiptProof, initialConfirm, false);
          }
        }
      } catch (e) {
        if (!cancelled)
          setMessage(
            e instanceof Error
              ? e.message
              : "Connessione non disponibile. Consulta la conferma email.",
          );
      }
    }
    load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialProof, initialConfirm]);

  const payment = receipt?.payment;
  const hasPending = Boolean(receipt?.hasPending);
  const alreadyConfirmed = Boolean(receipt?.alreadyConfirmed);
  const hasPaid = Boolean(receipt?.hasPaid);
  const paymentDialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (receipt && hasPending && !paymentDialog.current?.open) {
      paymentDialog.current?.showModal();
    }
  }, [receipt, hasPending]);

  const cancelled = receipt?.bookings.every((b) => b.status === "cancelled");
  return (
    <section
      className={`${ui.page} ${ui.confirmation} section`}
      data-page="confirmation"
    >
      <div className={`container-page ${ui.confirmationGrid}`}>
        <div className={ui.confirmationIntro}>
          <p className="micro-label text-primary">Il tuo viaggio a Praga</p>
          {receipt &&
            receipt.bookings.length > 0 &&
            alreadyConfirmed &&
            !cancelled && (
              <CheckCircle2
                size={34}
                className={`${ui.confirmationCheck} mt-5 text-success`}
                aria-hidden
              />
            )}
          <h1 className="display-xl my-5">
            {!receipt
              ? "La tua prenotazione."
              : cancelled
                ? "Prenotazione non attiva."
                : hasPending
                  ? "Prenotazione da confermare"
                  : "Prenotazione confermata."}
          </h1>

          {duplicateNotice && (
            <p
              role="status"
              className="card mb-5 p-4 text-sm font-medium"
              data-testid="already-confirmed-notice"
            >
              {alreadyConfirmedNotice}
            </p>
          )}

          {confirmedNow && !duplicateNotice && (
            <p
              role="status"
              className="card mb-5 p-4 text-sm font-medium"
              data-testid="confirmed-success-notice"
            >
              Conferma registrata! Ti abbiamo inviato le email di conferma per
              ogni singolo tour.
            </p>
          )}

          {hasPending && !cancelled ? (
            <>
              <p className="mb-5 font-medium">
                {hasPaid ? paidUnconfirmedNote : freeUnconfirmedNote}
              </p>
              <button
                type="button"
                className="button-primary"
                onClick={() => paymentDialog.current?.showModal()}
              >
                {hasPaid ? "Conferma e scegli il pagamento" : "Conferma il tour"}
              </button>
              <dialog
                ref={paymentDialog}
                aria-labelledby="payment-title"
                className={`${ui.paymentDialog} card m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-auto backdrop:bg-black/50`}
              >
                <button
                  type="button"
                  className={ui.paymentDialogClose}
                  aria-label="Chiudi"
                  onClick={() => paymentDialog.current?.close()}
                >
                  <X size={22} strokeWidth={2.25} aria-hidden />
                </button>
                <div className={ui.paymentDialogBody}>
                  <h2 className="display-md" id="payment-title">
                    {hasPaid
                      ? "Conferma i tour e scegli il pagamento"
                      : "Conferma il tuo Free Tour"}
                  </h2>
                  {hasPaid && payment && (
                    <p>
                      Totale da saldare <strong>{payment.amount}</strong>.
                    </p>
                  )}
                  <p className="text-sm font-medium">
                    {hasPaid ? paidUnconfirmedNote : freeUnconfirmedNote}
                  </p>
                  {hasPaid ? (
                    <>
                      <button
                        type="button"
                        className="button-primary"
                        disabled={confirming}
                        onClick={() => void runConfirm(proof, "link", true)}
                      >
                        {confirming
                          ? "Conferma in corso…"
                          : "Conferma il/i tour e richiedi link di pagamento su WhatsApp"}
                      </button>
                      <button
                        type="button"
                        className="button-secondary"
                        disabled={confirming}
                        onClick={() => void runConfirm(proof, "office", true)}
                      >
                        {confirming
                          ? "Conferma in corso…"
                          : "Conferma il/i tour e richiedi appuntamento in ufficio per il saldo."}
                      </button>
                      <p className="text-sm">
                        Per pagare in ufficio, scrivici su WhatsApp almeno 24 ore
                        prima per concordare l’orario di arrivo.
                      </p>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="button-primary"
                      disabled={confirming}
                      onClick={() => void runConfirm(proof, "free", false)}
                    >
                      {confirming ? "Conferma in corso…" : "Conferma"}
                    </button>
                  )}
                </div>
              </dialog>
            </>
          ) : (
            receipt &&
            !cancelled && (
              <div className="mb-5 grid gap-3">
                <p>
                  Riceverai un’email di conferma separata per ciascun tour con
                  tutti i dettagli operativi.
                </p>
                {pendingWaUrl && (
                  <a
                    className="button-primary"
                    href={pendingWaUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Apri WhatsApp per inviare il messaggio
                  </a>
                )}
                {!pendingWaUrl && receipt.contactWhatsapp && (
                  <a
                    className="button-secondary"
                    href={receipt.contactWhatsapp}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Contattaci su WhatsApp per pagamento o informazioni
                  </a>
                )}
              </div>
            )
          )}
        </div>
        <div className={ui.confirmationReceipt}>
          {message && (
            <p role="status" className="card p-5">
              {message}
            </p>
          )}
          {!receipt && !message && (
            <p role="status">Caricamento del riepilogo…</p>
          )}
          {receipt &&
            receipt.bookings.map((b) => (
              <article
                key={b.pnr}
                data-status={b.status}
                className="card mb-5 grid gap-4 p-6"
              >
                <div className="flex flex-wrap justify-between gap-3">
                  <strong>{b.pnr}</strong>
                  <span
                    className={`status-chip ${b.status === "confirmed" ? "status-success" : b.status === "pending" || b.status === "awaiting_payment" ? "status-warning" : "status-muted"}`}
                  >
                    {bookingLabels[bookingState(b.status)]}
                  </span>
                </div>
                <h2 className="display-md">{b.tourTitle}</h2>
                {b.status !== "cancelled" && b.totalCents > 0 && (
                  <p className="whitespace-pre-wrap">
                    {b.paidCents >= b.totalCents && b.totalCents > 0
                      ? "Pagamento registrato."
                      : b.paidCents > 0
                        ? `Acconto ricevuto: ${formatMoney(b.paidCents, b.currency)}. Saldo: ${formatMoney(b.totalCents - b.paidCents, b.currency)}.`
                      : b.paymentMethod === "whatsapp"
                        ? "Saldo da concordare su WhatsApp."
                        : b.paymentMethod === "bank_transfer"
                          ? `Bonifico · Causale: ${b.pnr}. ${b.paymentInstructions || ""}`
                          : "Pagamento in contanti sul posto."}
                  </p>
                )}
                <p>
                  {new Date(b.startsAt).toLocaleString("it-IT", {
                    timeZone: "Europe/Prague",
                    dateStyle: "full",
                    timeStyle: "short",
                  })}
                </p>
                <p>
                  {b.categorySnapshot
                    ? b.categorySnapshot
                        .filter((c) => c.quantity)
                        .map((c) => `${c.quantity} ${c.label}`)
                        .join(" · ")
                    : `${b.adults} adulti · ${b.children} bambini · ${b.infants} infanti`}
                  {!b.minimumContributionCents && <> · {formatMoney(b.totalCents, b.currency)}</>}
                </p>
                <p>
                  {b.meetingPoint}
                  <br />
                  {b.meetingAddress}
                </p>
                <p className="text-sm">{b.bookingNote}</p>
                <p className="text-sm whitespace-pre-wrap">{b.cancellationNote}</p>
                <div className={ui.confirmationPair}>
                  <a
                    href={b.mapUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="button-secondary"
                  >
                    Apri le indicazioni
                  </a>
                  {b.status === "confirmed" && (
                    <a
                      href={`/api/calendar/booking/${b.pnr}?token=${proof}`}
                      className="button-secondary"
                    >
                      Aggiungi al calendario
                    </a>
                  )}
                </div>
              </article>
            ))}
        </div>
        <div className={ui.confirmationActions}>
          <Link href="/tour" className="button-primary">
            Scopri altre esperienze
          </Link>
          <Link href="/contatti" className="button-secondary">
            Contatta il team
          </Link>
        </div>
      </div>
    </section>
  );
}
