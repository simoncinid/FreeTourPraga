import { formatMoney } from "./format";
import type { Tour } from "./types";

export const FREE_GROUP_LIMIT = 6;
export const FREE_GROUP_PRICE_CENTS = 1200;

export function isFreeTour(tour: Pick<Tour, "basePriceCents" | "isFreeTour">) {
  return tour.isFreeTour ?? tour.basePriceCents === 0;
}
export function tourPrices(
  tour: Tour,
  guests: number,
  participants?: { categoryId: string; quantity: number }[],
) {
  const group = minimumContribution(tour, guests, participants) > 0;
  return {
    adult: isFreeTour(tour)
        ? 0
        : tour.basePriceCents,
    child: isFreeTour(tour)
        ? 0
        : tour.childPriceCents,
    infant: isFreeTour(tour)
        ? 0
        : tour.infantPriceCents,
    fixedGroup: group,
  };
}
/** Testo standard usato come default globale e fallback per i tour a pagamento. */
export const DEFAULT_CANCELLATION_CLAUSE =
  "Cancellazione gratuita fino a 24 ore prima della partenza, con rimborso integrale degli importi pagati. Dopo il termine o in caso di mancata presentazione, non è previsto alcun rimborso.";

/** Testo standard usato come default per i Free Tour. */
export const DEFAULT_FREE_TOUR_CANCELLATION_CLAUSE =
  "Cancellazione gratuita fino alla partenza: in caso di imprevisti, ti preghiamo di avvisarci il prima possibile per liberare il posto ad altri partecipanti.\nOfferta consigliata: 10–15 € a persona.";

type CancellationSource = {
  cancellationClause?: string | null;
  refundBands?: Tour["refundBands"];
  isFreeTour?: boolean;
  basePriceCents?: number;
};

/** Tour (se valorizzato) → globale (o default Free Tour) → testo standard. */
export function resolveCancellationClause(
  source?: CancellationSource | null,
  settings?: CancellationSource | null,
) {
  const free =
    source != null &&
    (source.isFreeTour === true ||
      (source.isFreeTour === undefined && source.basePriceCents === 0));
  if (free) {
    const tourText = source?.cancellationClause?.trim();
    if (tourText && tourText !== DEFAULT_CANCELLATION_CLAUSE) return tourText;
    return DEFAULT_FREE_TOUR_CANCELLATION_CLAUSE;
  }
  const bands = source?.refundBands;
  if (bands) {
    const full = `100% con almeno ${bands.fullHours} ore di anticipo`;
    const half = `50% da ${bands.halfHours} a meno di ${bands.fullHours} ore prima della partenza`;
    const zero = bands.zeroHours ? `0% da ${bands.zeroHours} a meno di ${bands.halfHours} ore prima` : `0% con meno di ${bands.halfHours} ore di anticipo`;
    const deadline = bands.zeroHours
      ? ` Per cancellare con meno di ${bands.zeroHours} ore di anticipo, contatta lo staff.`
      : "";
    return `Rimborso: ${full}, ${half}, ${zero}.${deadline}`;
  }
  const tourText = source?.cancellationClause?.trim();
  if (tourText) return tourText;
  const globalText = settings?.cancellationClause?.trim();
  if (globalText) return globalText;
  return DEFAULT_CANCELLATION_CLAUSE;
}

export function cancellationNote(
  source?: CancellationSource | null,
  settings?: CancellationSource | null,
) {
  return resolveCancellationClause(source, settings);
}

export function bookingLeadMs(tour: {
  bookingCutoffHours?: number;
  bookingCutoffMinutes?: number;
}) {
  return (
    (tour.bookingCutoffHours ?? 0) * 3600000 +
    (tour.bookingCutoffMinutes ?? 0) * 60000
  );
}
export function bookingDeadlineNote(tour: Tour) {
  const cutoff = tour.bookingCutoffHours;
  const minutes = tour.bookingCutoffMinutes ?? 0;
  if (cutoff === undefined && !minutes) return "";
  const hours = cutoff ?? 0;
  const label = minutes ? `${hours} ore e ${minutes} minuti` : `${hours} ore`;
  if (hours === 0 && minutes === 0)
    return "Puoi prenotare prima dell’inizio del tour, salvo disponibilità.";
  return `Prenotazioni online fino a ${label} prima della partenza, salvo disponibilità.`;
}

/** Partecipanti che contano per la soglia gruppi Free Tour (esclude «visualizza gratis»). */
export function groupThresholdGuests(
  tour: Pick<Tour, "priceCategories">,
  guests: number,
  participants?: { categoryId: string; quantity: number }[],
) {
  if (!participants?.length) return guests;
  const freeIds = new Set(
    (tour.priceCategories ?? [])
      .filter((category) => category.displayFree)
      .map((category) => category.id),
  );
  if (!freeIds.size) return guests;
  return participants.reduce(
    (total, entry) =>
      total + (freeIds.has(entry.categoryId) ? 0 : entry.quantity),
    0,
  );
}

export function minimumContribution(
  tour: Tour,
  guests: number,
  participants?: { categoryId: string; quantity: number }[],
) {
  const counted = groupThresholdGuests(tour, guests, participants);
  return isFreeTour(tour) && counted > (tour.freeGroupLimit ?? FREE_GROUP_LIMIT)
    ? tour.freeGroupPriceCents || FREE_GROUP_PRICE_CENTS
    : 0;
}

export function freeTourNote(tour: Tour) {
  return `Per i gruppi superiori a ${tour.freeGroupLimit ?? FREE_GROUP_LIMIT} persone vi consigliamo di contattarci per organizzare un tour privato`;
}

export function minimumContributionNote(cents: number) {
  return `Offerta minima di ${formatMoney(cents)} a persona, da lasciare alla guida al termine del tour.`;
}
