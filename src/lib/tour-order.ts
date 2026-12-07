import type { Tour } from "./types";

export type TourOrderFields = Pick<Tour, "slug" | "title" | "category" | "publicPriority">;

export function tourPriority(tour: TourOrderFields) {
  if (tour.publicPriority != null) return tour.publicPriority;
  switch (tour.slug) {
    case "free-tour-praga":
    case "citta-vecchia-ponte-carlo": return 10;
    case "castello-praga-mala-strana": return 20;
    case "citta-nuova-di-praga": return 30;
    default: return tour.category?.toLocaleLowerCase("it") === "gli essenziali" ? 40 : 100;
  }
}

export function publicTourOrder(a: TourOrderFields, b: TourOrderFields) {
  return tourPriority(a) - tourPriority(b)
    || a.title.localeCompare(b.title, "it")
    || a.slug.localeCompare(b.slug);
}
