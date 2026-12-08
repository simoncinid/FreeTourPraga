import { bookingLeadMs, isFreeTour } from "../tour-rules";
import { pragueInstant } from "./time";
import type { CatalogTour, LastMinuteRule, PlatformState } from "./model";

export function seasonalDiscountPercent(tour: CatalogTour, date: string) {
  return (tour.seasonalOffers ?? []).reduce(
    (best, offer) => date >= offer.from && date <= offer.to ? Math.max(best, offer.percent) : best,
    0,
  );
}

export function getLastMinuteRules({ settings, lastMinuteRules }: Pick<PlatformState, "settings" | "lastMinuteRules">): LastMinuteRule[] {
  if (lastMinuteRules) return lastMinuteRules;
  if (
    !settings.lastMinuteEnabled &&
    !settings.lastMinuteDiscountPercent &&
    settings.lastMinuteHours === 12 &&
    !settings.lastMinuteName &&
    !settings.lastMinuteDates &&
    !settings.lastMinuteTourIds.length
  ) return [];
  return [{
    id: "legacy",
    name: settings.lastMinuteName || "Tariffa last-minute",
    enabled: settings.lastMinuteEnabled,
    percent: settings.lastMinuteDiscountPercent,
    hours: settings.lastMinuteHours,
    tourIds: settings.lastMinuteTourIds,
    dates: settings.lastMinuteDates,
  }];
}

export function lastMinuteTourIssue(tour: CatalogTour) {
  if (tour.archivedAt) return "Tour archiviato";
  if (isFreeTour(tour)) return "Tour gratuito";
  if (!tour.published) return "Tour non pubblicato";
  if (tour.operationalReviewRequired) return "Tour da verificare";
  if (tour.onlineDiscounts === false) return "Offerte last-minute disabilitate";
  return "";
}

export function lastMinuteDateIssue(dates: LastMinuteRule["dates"]) {
  return dates && dates.bookings.from > dates.departures.to
    ? "Le prenotazioni con lo sconto devono aprire entro l’ultimo giorno delle partenze in promozione."
    : "";
}

export function lastMinuteRuleIssue(
  rule: LastMinuteRule,
  tours: readonly CatalogTour[],
  requireKnownTours = false,
) {
  if (!rule.enabled) return "";
  if (rule.percent <= 0) return "Inserisci uno sconto maggiore di zero oppure disattiva la regola.";
  const dateIssue = lastMinuteDateIssue(rule.dates);
  if (dateIssue) return dateIssue;

  const tourIds = new Set(rule.tourIds);
  const scope = tourIds.size ? tours.filter(({ id }) => tourIds.has(id)) : tours;
  if (requireKnownTours && tourIds.size && scope.length !== tourIds.size)
    return "Uno o più tour selezionati non esistono più. Rimuovi i tour mancanti dalla regola.";
  const bookable = scope.filter((tour) => !lastMinuteTourIssue(tour));
  if (!bookable.length)
    return "Seleziona almeno un tour a pagamento, pubblicato, prenotabile e con le offerte last-minute abilitate in Prezzi.";

  // Consider the whole configured period. A promotion can be planned before its slots are published.
  let availableWindowMs = rule.hours * 3600000;
  if (rule.dates) {
    try {
      const firstBooking = Date.parse(pragueInstant(`${rule.dates.bookings.from}T00:00`));
      const endOfDepartures = Date.parse(pragueInstant(`${rule.dates.departures.to}T23:59`)) + 60000;
      availableWindowMs = endOfDepartures - firstBooking;
    } catch {
      return "Verifica le date della promozione.";
    }
  }
  if (bookable.every((tour) => bookingLeadMs(tour) >= availableWindowMs))
    return rule.dates
      ? "Il termine di prenotazione dei tour selezionati precede l’apertura della promozione. Anticipa l’inizio delle prenotazioni con lo sconto."
      : "La finestra della promozione deve superare il termine di prenotazione di almeno un tour selezionato.";
  return "";
}

export function lastMinutePeriodState(rule: LastMinuteRule, today: string) {
  const { dates } = rule;
  if (dates && (dates.bookings.to < today || dates.departures.to < today)) return "ended";
  if (!rule.enabled || rule.percent <= 0) return "disabled";
  if (dates && dates.bookings.from > today) return "scheduled";
  return "active";
}

function includesDate(range: { from: string; to: string }, day: string) {
  return day >= range.from && day <= range.to;
}

export function bestLastMinuteRule(
  rules: readonly LastMinuteRule[],
  tour: CatalogTour,
  bookingDate: string,
  departureDate: string,
  msToDeparture: number,
) {
  if (lastMinuteTourIssue(tour)) return undefined;
  const cutoff = bookingLeadMs(tour);
  let best: LastMinuteRule | undefined;
  for (const rule of rules) {
    if (!rule.enabled || rule.percent <= (best?.percent ?? 0)) continue;
    if (rule.tourIds.length && !rule.tourIds.includes(tour.id)) continue;
    const valid = rule.dates
      ? includesDate(rule.dates.bookings, bookingDate) && includesDate(rule.dates.departures, departureDate)
      : rule.hours * 3600000 > cutoff && msToDeparture <= rule.hours * 3600000;
    if (valid) best = rule;
  }
  return best;
}
