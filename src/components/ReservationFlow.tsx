"use client";
import ui from "./public-ui.module.css";
import { ChevronUp, Compass, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useBrowserStorage, useHydrated } from "@/lib/browser-storage";
import { useRouter } from "next/navigation";
import {
  removeFromCart,
  clearCart,
  cartItemTotal,
  type CartItem,
} from "@/lib/cart";
import { minimumContributionNote } from "@/lib/tour-rules";
import { formatMoney } from "@/lib/format";
import { AFFILIATE_STORAGE_KEY } from "@/lib/platform/affiliates-wp";

const couponStorageKey = "ftp-coupon";

function storeCoupon(code: string) {
  if (code) localStorage.setItem(couponStorageKey, code);
  else localStorage.removeItem(couponStorageKey);
  window.dispatchEvent(new Event("ftp-storage"));
}

export function ReservationFlow({ mode }: { mode: "cart" | "checkout" }) {
  const router = useRouter();
  const storedCart = useBrowserStorage("ftp-cart");
  const items = useMemo<CartItem[]>(() => {
    try {
      const parsed = JSON.parse(storedCart || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }, [storedCart]);
  const ready = useHydrated();
  const [error, setError] = useState("");
  const [quoteError, setQuoteError] = useState<{ key: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const affiliateCode = useBrowserStorage(AFFILIATE_STORAGE_KEY) || "";
  const couponCode = useBrowserStorage(couponStorageKey) || undefined;
  const [quoteResult, setQuote] = useState<{
    key: string;
    discountRules: { minimumTours: number; multiTourPercent: number };
    items: {
      currency?: "EUR" | "CZK";
      subtotalCents: number;
      discountCents: number;
      totalCents: number;
      minimumContributionCents?: number;
      cancellationHours: number;
      lateRefundPercent: number;
      cancellationClause: string;
      bookingNote: string;
      lastMinuteApplied?: boolean;
      coupon?: { code: string };
    }[];
  } | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      return JSON.parse(sessionStorage.getItem("ftp-quote-cache") || "null");
    } catch {
      return null;
    }
  });
  const key = useRef("");
  const payloadItems = items.map((i) => ({
    tourSlug: i.tourSlug,
    slotId: i.slotId,
    adults: i.adults,
    children: i.children,
    infants: i.infants || 0,
    participants: i.participants,
    acceptedMinimumContributionCents: i.acceptedMinimumContributionCents,
  }));
  const quoteKey = JSON.stringify({ items: payloadItems, affiliateCode, couponCode });
  const currentQuote = quoteResult?.key === quoteKey ? quoteResult : null;
  const quote = currentQuote?.items;
  const rules = currentQuote?.discountRules;
  const appliedCoupon = quote?.find((item) => item.coupon)?.coupon;
  const currentQuoteError = quoteError?.key === quoteKey ? quoteError.message : "";
  useEffect(() => {
    if (!JSON.parse(quoteKey).items.length) return;
    const abort = new AbortController();
    fetch("/api/platform/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: quoteKey,
      signal: abort.signal,
    })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw Error(d.error);
        if (abort.signal.aborted) return;
        const nextQuote = { key: quoteKey, items: d.items, discountRules: d.discountRules };
        setQuote(nextQuote);
        try {
          sessionStorage.setItem("ftp-quote-cache", JSON.stringify(nextQuote));
        } catch {
          // Ignore storage quota errors.
        }
        setQuoteError(null);
      })
      .catch((e) => {
        if (!abort.signal.aborted) setQuoteError({ key: quoteKey, message: e.message });
      });
    return () => abort.abort();
  }, [quoteKey]);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!quote || busy) return;
    setBusy(true);
    setError("");
    const f = new FormData(e.currentTarget);
    try {
      key.current =
        sessionStorage.getItem("ftp-checkout-key") || crypto.randomUUID();
      sessionStorage.setItem("ftp-checkout-key", key.current);
      const input = {
        items: payloadItems,
        quotedPrices: quote.map(({ totalCents, currency }) => ({ totalCents, currency: currency ?? "EUR" })),
        affiliateCode,
        couponCode,
        name: f.get("name"),
        email: f.get("email"),
        phone: String(f.get("phone")).replace(/[\s()-]/g, ""),
        notes: f.get("notes"),
        termsAccepted: f.get("terms") === "on",
        whatsappConsent: false,
      };
      const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(JSON.stringify(input)),
      );
      const fingerprint = Array.from(new Uint8Array(digest))
        .map((x) => x.toString(16).padStart(2, "0"))
        .join("");
      if (sessionStorage.getItem("ftp-checkout-fingerprint") !== fingerprint) {
        key.current = crypto.randomUUID();
        sessionStorage.setItem("ftp-checkout-key", key.current);
        sessionStorage.setItem("ftp-checkout-fingerprint", fingerprint);
      }
      const r = await fetch("/api/platform/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": key.current,
        },
        body: JSON.stringify(input),
      });
      const d = await r.json();
      if (!r.ok) {
        if (d.code === "price_changed")
          setQuote({ key: quoteKey, items: d.items, discountRules: d.discountRules });
        throw Error(d.error);
      }
      sessionStorage.setItem(
        "ftp-checkout-receipt",
        JSON.stringify({ proof: d.receiptProof }),
      );
      clearCart();
      storeCoupon("");
      sessionStorage.removeItem("ftp-checkout-key");
      sessionStorage.removeItem("ftp-checkout-fingerprint");
      router.push(d.confirmationUrl);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Errore di connessione");
      setBusy(false);
    }
  }
  if (!ready) return <p role="status">Caricamento…</p>;
  if (!items.length)
    return (
      <div
        className={`${ui.emptyState} card mx-auto max-w-xl p-10 text-center`}
      >
        <Compass size={34} className="mx-auto mb-5 text-primary" aria-hidden />
        <h1 className="display-lg mb-5">Il tuo viaggio comincia qui.</h1>
        <p className="mb-6">Scegli un tour e aggiungilo al carrello.</p>
        <Link className="button-primary" href="/tour">
          Scopri le esperienze
        </Link>
      </div>
    );
  const currency = quote?.[0]?.currency ?? items[0]?.currency ?? "EUR";
  const subtotal =
    quote?.reduce((s, i) => s + i.subtotalCents, 0) ??
    items.reduce((s, i) => s + cartItemTotal(i), 0);
  const discount = quote?.reduce((s, i) => s + i.discountCents, 0) || 0;
  const discountLabel = appliedCoupon ? `Coupon ${appliedCoupon.code}` : `Sconto multi-tour ${rules?.multiTourPercent}%`;
  const showTotal = subtotal > 0 || quote?.some(({ lastMinuteApplied }) => lastMinuteApplied);
  const contributionAt = (item: CartItem, index: number) => quote ? quote[index]?.minimumContributionCents : item.acceptedMinimumContributionCents;
  return (
    <>
      <div className="mb-8">
        <p className="micro-label text-primary">
          Il tuo viaggio ·{" "}
          {mode === "cart" ? "1. Esperienze" : "2. Contatti e conferma"}
        </p>
        <h1 className="display-xl mt-3">
          {mode === "cart" ? (
            <>
              La tua Praga,
              <br />
              in programma.
            </>
          ) : (
            "Manca solo un passo."
          )}
        </h1>
      </div>
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="grid gap-5">
          {items.map((i) => (
            <article key={i.id} className={`card p-5 ${ui.reservationItem}`}>
              <div className={ui.reservationItemHeader}>
                <h2 className="display-md">{i.tourTitle}</h2>
                <button
                  aria-label={`Rimuovi ${i.tourTitle}`}
                  className={`text-sm underline ${ui.reservationRemove}`}
                  onClick={() => {
                    removeFromCart(i.id);
                  }}
                >
                  <Trash2 size={14} aria-hidden />
                  <span className={ui.reservationRemoveLabel}>Rimuovi</span>
                </button>
              </div>
              <p className="my-2">
                {new Date(i.startsAt).toLocaleString("it-IT", {
                  timeZone: "Europe/Prague",
                  dateStyle: "long",
                  timeStyle: "short",
                })}{" "}
                · ora di Praga
              </p>
              <p className="text-sm">
                {i.categorySnapshot
                  ? i.categorySnapshot
                      .filter((c) => c.quantity)
                      .map((c) => `${c.quantity} ${c.label}`)
                      .join(" · ")
                  : `${i.adults} adulti · ${i.children} bambini · ${i.infants || 0} infanti`}
              </p>
              {contributionAt(i, items.indexOf(i))
                ? !quote && <p>{minimumContributionNote(i.acceptedMinimumContributionCents!)}</p>
                : <strong>{formatMoney(quote?.[items.indexOf(i)]?.totalCents ?? cartItemTotal(i), i.currency)}</strong>}
              {quote?.[items.indexOf(i)] && (
                <div className="mt-3 grid gap-2 text-sm">
                  <p>{quote[items.indexOf(i)].bookingNote}</p>
                  <p className="whitespace-pre-wrap">
                    {quote[items.indexOf(i)].cancellationClause}
                  </p>
                </div>
              )}
            </article>
          ))}
          {(subtotal > 0 || couponCode) && (
            <form className="card grid gap-3 p-5" onSubmit={(event) => {
              event.preventDefault();
              const code = String(new FormData(event.currentTarget).get("coupon") ?? "").trim().toUpperCase();
              if (!code) return;
              setError("");
              storeCoupon(code);
            }}>
              <h2 className="title-md">Coupon sconto</h2>
              {couponCode ? (
                <div className="flex flex-wrap items-center gap-3">
                  <p>{appliedCoupon ? "Applicato" : "Codice inserito"} <strong>{couponCode}</strong></p>
                  <button type="button" className="button-secondary" disabled={busy} onClick={() => { setError(""); storeCoupon(""); }}>
                    Rimuovi coupon
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-end gap-3">
                  <label>
                    Codice coupon
                    <input name="coupon" className="text-input" required minLength={3} maxLength={32}
                      autoCapitalize="characters" autoComplete="off" />
                  </label>
                  <button type="submit" className="button-secondary" disabled={busy}>Applica coupon</button>
                </div>
              )}
              {couponCode && currentQuoteError && <p role="alert" className="text-red-700">{currentQuoteError}</p>}
            </form>
          )}
          {mode === "checkout" && (
            <form
              id="reservation"
              className="card grid gap-5 p-7"
              onSubmit={submit}
            >
              <h2 className="display-md">I tuoi contatti</h2>
              <label>
                Nome e cognome
                <input
                  name="name"
                  autoComplete="name"
                  minLength={2}
                  maxLength={120}
                  required
                  className="text-input"
                />
              </label>
              <label>
                Email
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  className="text-input"
                />
              </label>
              <label>
                Telefono con prefisso internazionale
                <input
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  placeholder="+393331234567"
                  required
                  className="text-input"
                />
              </label>
              <label>
                Note
                <textarea
                  name="notes"
                  maxLength={2000}
                  className="text-input"
                />
              </label>
              <label className="flex items-start gap-3 text-sm">
                <input name="terms" type="checkbox" required />
                <span>
                  Ho letto{" "}
                  <Link href="/privacy" className="underline">
                    l’informativa sul trattamento dei dati
                  </Link>{" "}
                  e accetto i{" "}
                  <Link href="/termini" className="underline">
                    termini di prenotazione
                  </Link>
                  .
                </span>
              </label>
              <button
                type="submit"
                disabled={busy || !quote}
                className={`button-primary ${ui.reservationFormSubmit}`}
              >
                {busy ? "Prenotazione in corso…" : "Conferma prenotazione"}
              </button>
            </form>
          )}
        </div>
        <aside
          className={`reservation-summary card sticky top-24 grid gap-5 p-7 ${ui.reservationSummary} ${
            summaryOpen ? ui.reservationSummaryOpen : ""
          }`}
        >
          <button
            type="button"
            className={ui.reservationSummaryHandle}
            aria-expanded={summaryOpen}
            aria-controls="reservation-summary-details"
            onClick={() => setSummaryOpen((open) => !open)}
          >
            <span className={ui.reservationSummaryGrip} aria-hidden />
            <span className={ui.reservationSummaryBar}>
              <span>
                <strong>
                  {showTotal ? `Totale ${formatMoney(subtotal - discount, currency)}` : "Riepilogo prenotazione"}
                </strong>
                {discount > 0 && (
                  <span className="block text-sm text-success">
                    {discountLabel} · −{formatMoney(discount, currency)}
                  </span>
                )}
              </span>
              <ChevronUp
                size={18}
                aria-hidden
                className={
                  summaryOpen ? undefined : ui.reservationSummaryChevron
                }
              />
            </span>
          </button>
          <div
            id="reservation-summary-details"
            className={ui.reservationSummaryDetails}
          >
            <h2 className="display-md">Il tuo riepilogo</h2>
            <ul className={ui.reservationSummaryTours}>
              {items.map((item, index) => {
                const contribution = contributionAt(item, index);
                return (
                  <li
                    key={item.id}
                    className={contribution ? ui.reservationSummaryTourFree : undefined}
                  >
                    <span>{item.tourTitle}</span>
                    {contribution ? (
                      <span className={ui.reservationSummaryContribution}>
                        Offerta minima {formatMoney(contribution)} a persona alla guida
                      </span>
                    ) : (
                      <strong>
                        {formatMoney(
                          quote?.[index]?.totalCents ?? cartItemTotal(item),
                          item.currency,
                        )}
                      </strong>
                    )}
                  </li>
                );
              })}
            </ul>
            {!appliedCoupon && rules && rules.multiTourPercent > 0 && subtotal > 0 && (
              <p className="text-sm">
                Sconto del {rules.multiTourPercent}% per chi partecipa ad almeno {rules.minimumTours} tour a pagamento diversi.
              </p>
            )}
            {discount > 0 && (
              <p className="flex justify-between text-success">
                <span>{discountLabel}</span>
                <strong>−{formatMoney(discount, currency)}</strong>
              </p>
            )}
            {showTotal && <div className="flex justify-between border-t pt-5 text-xl">
              <strong>Totale</strong>
              <strong>{formatMoney(subtotal - discount, currency)}</strong>
            </div>}
          </div>
          {(error || (!couponCode && currentQuoteError)) && (
            <p role="alert" className="text-red-700">
              {error || currentQuoteError}
            </p>
          )}
          {mode === "cart" ? (
            <Link className="button-primary" href="/checkout">
              Continua la prenotazione
            </Link>
          ) : (
            <button
              type="submit"
              form="reservation"
              disabled={busy || !quote}
              className="button-primary"
            >
              {busy ? "Prenotazione in corso…" : "Conferma prenotazione"}
            </button>
          )}
          <Link
            href="/tour"
            className={`text-center text-sm underline ${ui.reservationSummaryExtra}`}
          >
            Aggiungi un’altra esperienza
          </Link>
        </aside>
      </div>
    </>
  );
}
