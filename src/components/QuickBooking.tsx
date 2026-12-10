"use client";

import { platformJsonHeaders, readPlatformJson } from "@/lib/platform-json";
import {
  categoriesFor,
  categoryTitle,
  estimatedEuroPrice,
  selectedPrices,
} from "@/lib/participant-pricing";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { addToCart } from "@/lib/cart";
import { formatMoney } from "@/lib/format";
import {
  bookingDeadlineNote,
  cancellationNote,
  freeTourNote,
  isFreeTour,
  minimumContribution,
  tourPrices,
} from "@/lib/tour-rules";
import type { Tour } from "@/lib/types";
import { FilterSelect } from "@/components/FilterSelect";
import { SlotDatePicker } from "@/components/SlotDatePicker";
import { Info } from "lucide-react";

const dayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Prague",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const dayKey = (value: string) => dayFormatter.format(new Date(value));

async function fetchTour(
  slug: string,
  { signal, slotId }: { signal?: AbortSignal; slotId?: string } = {},
): Promise<Tour> {
  const query = new URLSearchParams({ tour: slug });
  if (slotId) query.set("slot", slotId);
  const response = await fetch(`/api/platform/catalog?${query}`, {
    cache: "no-store",
    signal,
    headers: platformJsonHeaders(),
  });
  if (!response.ok) throw new Error("Non riusciamo a verificare i posti. Riprova tra poco.");
  const { tours } = await readPlatformJson(response) as { tours: Tour[] };
  const tour = tours[0];
  if (!tour) throw new Error("Tour non disponibile.");
  return tour;
}

export function QuickBooking({
  tour,
  onClose,
  inline = false,
  sheet = false,
  loadAvailability = false,
}: {
  tour: Tour;
  onClose: () => void;
  inline?: boolean;
  sheet?: boolean;
  loadAvailability?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const router = useRouter();
  const [currentTour, setCurrentTour] = useState(tour);
  const [day, setDay] = useState("");
  const [slotId, setSlotId] = useState("");
  const [adults, setAdults] = useState(1);
  const [children, setChildren] = useState(0);
  const [infants, setInfants] = useState(0);
  const [quantities, setQuantities] = useState<Record<string, number>>(() =>
    Object.fromEntries(
      categoriesFor(tour).map((c, i) => [c.id, i === 0 ? 1 : 0]),
    ),
  );
  const dynamic = !!currentTour.priceCategories?.length;
  const participants = categoriesFor(currentTour).map((c) => ({
    categoryId: c.id,
    quantity: quantities[c.id] ?? 0,
  }));
  const [error, setError] = useState("");
  const [availabilityStatus, setAvailabilityStatus] = useState<"loading" | "ready" | "error">(
    loadAvailability ? "loading" : "ready",
  );
  const [availabilityAttempt, setAvailabilityAttempt] = useState(0);
  useEffect(() => {
    if (!loadAvailability) return;
    const controller = new AbortController();
    fetchTour(tour.slug, { signal: controller.signal }).then((fresh) => {
      if (controller.signal.aborted) return;
      setCurrentTour(fresh);
      setAvailabilityStatus("ready");
    }).catch(() => {
      if (!controller.signal.aborted) setAvailabilityStatus("error");
    });
    return () => controller.abort();
  }, [tour.slug, loadAvailability, availabilityAttempt]);

  const [busy, setBusy] = useState(false);
  const [openedAt] = useState(() => Date.now());
  const slots = useMemo(
    () =>
      currentTour.operationalReviewRequired
        ? []
        : currentTour.slots
            .filter(
              (slot) =>
                Date.parse(slot.startsAt) > openedAt &&
                slot.capacity > slot.reserved,
            )
            .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)),
    [currentTour, openedAt],
  );
  const days = useMemo(
    () => [...new Set(slots.map((slot) => dayKey(slot.startsAt)))],
    [slots],
  );
  const selected = slots.find(
    (slot) => slot.id === slotId && dayKey(slot.startsAt) === day,
  );
  const guests = dynamic
    ? participants.reduce((n, p) => n + p.quantity, 0)
    : adults + children + infants;
  const [contributionConsent, setContributionConsent] = useState("");
  const contribution = minimumContribution(
    currentTour,
    guests,
    dynamic ? participants : undefined,
  );
  const consentKey = `${slotId}:${guests}:${contribution}`;
  const capacityValid = !!selected && guests > 0 && guests <= selected.capacity - selected.reserved && guests <= currentTour.maxGuests;
  const valid = capacityValid && (!contribution || contributionConsent === consentKey);
  const units = tourPrices(
    currentTour,
    guests,
    dynamic ? participants : undefined,
  );
  const free = isFreeTour(currentTour);
  const lastMinuteFactor = 1 - (selected?.lastMinutePercent ?? 0) / 100;
  const departurePrice = (cents: number) => Math.round(cents * lastMinuteFactor);
  const originalTotal = dynamic
    ? categoriesFor(currentTour).reduce((sum, c) => sum + (quantities[c.id] ?? 0) * c.priceCents, 0)
    : adults * units.adult + children * units.child + infants * units.infant;
  const paidInCzk =
    !free &&
    currentTour.currency === "CZK" &&
    categoriesFor(currentTour).some(
      (category) => category.estimatedEuroCents !== undefined,
    );
  const deadline = bookingDeadlineNote(currentTour);
  useEffect(() => {
    if (inline) return;
    const element = dialog.current;
    element?.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
      element?.close();
    };
  }, [inline]);

  async function submit(destination: string) {
    if (!valid || busy) return;
    setBusy(true);
    setError("");
    try {
      const fresh = await fetchTour(tour.slug, { slotId });
      const freshSlot = fresh.slots[0];
      setCurrentTour((current) => ({
        ...fresh,
        slots: current.slots.flatMap((slot) => slot.id === slotId ? fresh.slots : [slot]),
      }));
      if (
        fresh.operationalReviewRequired ||
        !freshSlot ||
        Date.parse(freshSlot.startsAt) <= openedAt ||
        guests > freshSlot.capacity - freshSlot.reserved ||
        guests > fresh.maxGuests
      ) {
        throw new Error(
          "Posti non più disponibili. Cambia data o partecipanti.",
        );
      }
      const freshContribution = minimumContribution(
        fresh,
        guests,
        dynamic ? participants : undefined,
      );
      if (freshContribution && freshContribution !== contribution)
        throw new Error("L’offerta minima è cambiata. Verifica l’importo e conferma di nuovo.");
      addToCart({
        acceptedMinimumContributionCents: freshContribution || undefined,
        tourSlug: fresh.slug,
        tourTitle: fresh.title,
        slotId,
        startsAt: freshSlot.startsAt,
        adults: dynamic ? guests : adults,
        children: dynamic ? 0 : children,
        infants: dynamic ? 0 : infants,
        participants: dynamic ? participants : undefined,
        categorySnapshot: dynamic
          ? selectedPrices(fresh, participants).snapshot
          : undefined,
        currency: fresh.currency ?? "EUR",
        eligibleForDiscounts: !isFreeTour(fresh),
        unitAdultCents: tourPrices(fresh, guests, dynamic ? participants : undefined).adult,
        unitChildCents: tourPrices(fresh, guests, dynamic ? participants : undefined).child,
        unitInfantCents: tourPrices(fresh, guests, dynamic ? participants : undefined).infant,
        imageUrl: fresh.imageUrl,
      });
      onClose();
      router.push(destination);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Impossibile aggiungere il tour. Riprova.",
      );
    } finally {
      setBusy(false);
    }
  }

  const content = (
    <>
      <header className="quick-booking-header">
        <div>
          <p className="quick-booking-eyebrow">Prenotazione rapida</p>
          <h2 id={titleId}>{tour.title}</h2>
        </div>
        {!inline && (
          <button
            type="button"
            aria-label="Chiudi prenotazione rapida"
            onClick={onClose}
            className="quick-booking-close"
          >
            ×
          </button>
        )}
      </header>
      {availabilityStatus === "loading" ? (
        <p className="quick-booking-empty" role="status">Caricamento disponibilità…</p>
      ) : availabilityStatus === "error" ? (
        <div className="quick-booking-empty">
          <p role="alert">Non riusciamo a verificare i posti.</p>
          <button type="button" className="button-secondary" onClick={() => {
            setAvailabilityStatus("loading");
            setAvailabilityAttempt((attempt) => attempt + 1);
          }}>Riprova</button>
        </div>
      ) : !slots.length ? (
        <div className="quick-booking-empty">
          <p>Al momento non ci sono partenze prenotabili per questo tour.</p>
          <Link href="/contatti" className="button-primary">
            Contattaci per informazioni
          </Link>
        </div>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit("/checkout");
          }}
        >
          <div className="quick-booking-dates">
            <label>
              Data del tour
              <SlotDatePicker
                days={days}
                discountedDays={slots.filter((slot) => slot.lastMinutePercent).map((slot) => ({ date: dayKey(slot.startsAt), name: slot.lastMinuteName || "Last minute", percent: slot.lastMinutePercent! }))}
                value={day}
                onChange={(next) => {
                  setDay(next);
                  setSlotId("");
                }}
              />
            </label>
            <label>
              Orario
              <FilterSelect
                aria-label="Orario"
                required
                disabled={!day}
                value={slotId}
                onChange={setSlotId}
                triggerClassName="filter-select-trigger text-input"
                options={[
                  { value: "", label: "Scegli un orario" },
                  ...slots
                    .filter((slot) => dayKey(slot.startsAt) === day)
                    .map((slot) => ({
                      value: slot.id,
                      label: new Date(slot.startsAt).toLocaleTimeString(
                        "it-IT",
                        {
                          timeZone: "Europe/Prague",
                          hour: "2-digit",
                          minute: "2-digit",
                        },
                      ) + (slot.lastMinutePercent ? ` · ${slot.lastMinuteName || "Last minute"} −${slot.lastMinutePercent}%` : ""),
                    })),
                ]}
              />
              <input type="hidden" name="slotId" value={slotId} required />
            </label>
          </div>
          <fieldset className="quick-booking-guests" aria-label="Partecipanti">
            {(dynamic
              ? categoriesFor(currentTour).map((c) => ({
                  label: categoryTitle(c.label, c.minAge, c.maxAge),
                  euro:
                    currentTour.currency === "CZK"
                      ? estimatedEuroPrice(c.estimatedEuroCents === undefined
                          ? undefined
                          : departurePrice(c.estimatedEuroCents))
                      : "",
                  value: quantities[c.id] ?? 0,
                  change: (value: number) =>
                    setQuantities((p) => ({ ...p, [c.id]: value })),
                  min: 0,
                  price: isFreeTour(currentTour) ? units.adult : c.priceCents,
                  displayFree: c.displayFree,
                }))
              : [
                  {
                    label: categoryTitle(
                      "Adulti",
                      tour.adultMinAge ?? 12,
                    ),
                    euro: "",
                    value: adults,
                    change: setAdults,
                    min: 1,
                    price: units.adult,
                  },
                  {
                    label: categoryTitle(
                      "Bambini",
                      tour.childMinAge ?? 4,
                      (tour.adultMinAge ?? 12) - 1,
                    ),
                    euro: "",
                    value: children,
                    change: setChildren,
                    min: 0,
                    price: units.child,
                  },
                  ...((tour.childMinAge ?? 4) > 0
                    ? [
                        {
                          label: categoryTitle(
                            "Infanti",
                            undefined,
                            (tour.childMinAge ?? 4) - 1,
                          ),
                          euro: "",
                          value: infants,
                          change: setInfants,
                          min: 0,
                          price: units.infant,
                        },
                      ]
                    : []),
                ]
            ).map((band) => (
              <div className="quick-booking-guest-row" key={band.label}>
                <span>
                  {band.label}
                  {!free && band.price > 0 && !!selected?.lastMinutePercent && (
                    <span className="quick-original-price"><span>−{selected.lastMinutePercent}%</span> <del>{formatMoney(band.price, currentTour.currency)}</del></span>
                  )}
                  <strong className="block text-sm">
                    {band.price === 0
                      ? isFreeTour(currentTour) && !("displayFree" in band && band.displayFree)
                        ? "Offerta libera"
                        : "Gratis"
                      : `${formatMoney(departurePrice(band.price), currentTour.currency)}${
                          band.euro ? ` - ${band.euro}` : ""
                        }`}
                  </strong>
                </span>
                <div className="quantity-control">
                  <button
                    type="button"
                    className="quantity-button"
                    aria-label={`Diminuisci ${band.label}`}
                    disabled={band.value <= band.min}
                    onClick={() => band.change(band.value - 1)}
                  >
                    −
                  </button>
                  <output
                    className="quantity-value"
                    aria-label={`Quantità ${band.label}`}
                  >
                    {band.value}
                  </output>
                  <button
                    type="button"
                    className="quantity-button"
                    aria-label={`Aumenta ${band.label}`}
                    disabled={guests >= tour.maxGuests}
                    onClick={() => band.change(band.value + 1)}
                  >
                    +
                  </button>
                </div>
              </div>
            ))}
          </fieldset>
          {!free && <p className="quick-booking-total">
            <span>
              {guests} {guests === 1 ? "persona" : "persone"} · Totale
            </span>
            <span className="quick-total-price">
            {!free && originalTotal > 0 && !!selected?.lastMinutePercent && (
              <span className="quick-original-price"><span>−{selected.lastMinutePercent}%</span> <del>{formatMoney(originalTotal, currentTour.currency)}</del></span>
            )}
            <strong>
              {formatMoney(
                dynamic
                  ? categoriesFor(currentTour).reduce(
                      (n, c) =>
                        n +
                        (quantities[c.id] ?? 0) *
                          departurePrice(c.priceCents),
                      0,
                    )
                  : adults * departurePrice(units.adult) +
                      children * departurePrice(units.child) +
                      infants * departurePrice(units.infant),
                currentTour.currency,
              )}
            </strong>
            </span>
          </p>}
          {contribution > 0 && (
            <label className="quick-contribution-consent">
              <input type="checkbox"
                checked={contributionConsent === consentKey}
                onChange={(event) => setContributionConsent(event.target.checked ? consentKey : "")} />
              <span>Accetto di lasciare alla guida un’offerta minima di <strong>{formatMoney(contribution)} a persona</strong> al termine del tour.</span>
            </label>
          )}
          {selected && !capacityValid && (
            <p role="alert" className="quick-booking-error">
              Posti insufficienti per le persone selezionate.
            </p>
          )}
          {error && (
            <p role="alert" className="quick-booking-error">
              {error}
            </p>
          )}
          <p className="quick-booking-note">
            I posti saranno confermati al completamento della prenotazione.
          </p>
          <div className="quick-booking-actions">
            <button
              type="button"
              disabled={!valid || busy}
              onClick={(event) => {
                if (event.currentTarget.form?.reportValidity())
                  void submit("/tour");
              }}
              className="button-primary"
            >
              Aggiungi al carrello
            </button>
            <button
              type="submit"
              disabled={!valid || busy}
              className="button-primary"
            >
              {busy ? "Verifica posti…" : "Prenota ora"}
            </button>
          </div>
        </form>
      )}
      <div className="quick-booking-policy">
        {free && currentTour.suggestedContribution && (
          <p className="quick-booking-note">
            <strong>
              Prenotazione online gratuita. Al termine della visita scegli tu
              quanto lasciare alla guida. Offerta consigliata {currentTour.suggestedContribution}.
            </strong>
          </p>
        )}
        {free && <p className="quick-booking-note">{freeTourNote(currentTour)}</p>}
        {currentTour.fareRequirements && (
          <p className="quick-booking-note">{currentTour.fareRequirements}</p>
        )}
        <details className="quick-booking-clauses">
          <summary>
            Clicca per le clausole
            <Info size={14} strokeWidth={2.25} aria-hidden />
          </summary>
          <div className="quick-booking-clauses-body">
            {paidInCzk && (
              <p className="quick-booking-note">
                Gli importi in euro sono indicativi per i pagamenti in contanti.
                Il cambio applicato ai pagamenti con carta può variare.
              </p>
            )}
            <p className="quick-booking-note whitespace-pre-wrap">
              {cancellationNote(currentTour)}
            </p>
            {deadline && <p className="quick-booking-note">{deadline}</p>}
          </div>
        </details>
      </div>
    </>
  );
  if (inline)
    return <div className="quick-booking quick-booking-inline">{content}</div>;
  return (
    <dialog
      ref={dialog}
      className={`quick-booking${sheet ? " quick-booking-sheet" : ""}`}
      aria-labelledby={titleId}
      onCancel={(event) => event.preventDefault()}
    >
      {content}
    </dialog>
  );
}
