import { tourGalleryImages } from "../tour-gallery";
import { cache } from "react";
import { readPublicEditorial, readState } from "./store";
import { mergeContentPages, siteContent, type SiteContent } from "./content";
import { guidePath } from "../public-paths";
import type { Tour } from "../types";
import { generateScheduledSlots, publicTour } from "./scheduling";
const editorial = cache(async () => {
  const snapshot = await readPublicEditorial();
  const content = siteContent(snapshot.siteContent, snapshot.pages);
  return { content, tours: snapshot.tours, pages: mergeContentPages(snapshot.pages, content) };
});

export const navigationTours = cache(async () => (await editorial()).tours);
export const publicSiteContent = cache(async () => {
  const { content } = await editorial();
  return {
    ...content,
    globals: {
      ...content.globals,
      // Also suppress saved CMS links while the private-tour page is hidden.
      navigation: content.globals.navigation.map((link) => ({ ...link, href: link.href === "/#informazioni-utili" ? "/informazioni-utili" : link.href })).filter(
        (link) =>
          link.href.split(/[?#]/)[0].replace(/\/$/, "") !== "/tour-privati",
      ),
    },
  };
});
const catalogState = cache(() => readState({ generateSlots: false }));

function withAvailability(
  state: Awaited<ReturnType<typeof catalogState>>,
  tour: Awaited<ReturnType<typeof catalogState>>["tours"][number],
  bookedSlots: ReadonlySet<string>,
) {
  const scheduled = { ...tour, slots: tour.slots.map((slot) => ({ ...slot })) };
  generateScheduledSlots(scheduled, undefined, bookedSlots);
  return { ...publicTour(state, scheduled), galleryImages: tourGalleryImages(tour) };
}

export const catalog = cache(async () => {
  const state = await catalogState();
  const bookedSlots = new Set(state.bookings.map(({ slotId }) => slotId));
  return state.tours.filter((tour) => tour.published)
    .map((tour) => withAvailability(state, tour, bookedSlots));
});

export function dailyAvailability(tour: Pick<Tour, "slots">) {
  const capacityByDay = new Map<string, number>();
  for (const slot of tour.slots) {
    const day = slot.startsAt.slice(0, 10);
    const remaining = slot.capacity - slot.reserved;
    capacityByDay.set(day, Math.max(capacityByDay.get(day) ?? 0, remaining));
  }
  return [...capacityByDay];
}

export const publicTourBySlug = cache(async (slug: string) => {
  const state = await catalogState();
  const tour = state.tours.find((tour) =>
    tour.published && (tour.slug === slug || tour.canonicalPath === `/tour/${slug}/`),
  );
  return tour ? withAvailability(state, tour, new Set(state.bookings.map(({ slotId }) => slotId))) : undefined;
});

export const publicPage = cache(async (key: string) => {
  const { pages } = await editorial();
  return pages[key]?.published ? pages[key] : null;
});

export const publicLegacyPages = cache(async () => {
  const { pages } = await editorial();
  return Object.entries(pages).filter(([key, page]) => key.startsWith("legacy:") && page.published && page.canonicalPath).map(([, page]) => page);
});

export function publicGuideCards(items: SiteContent["gallery"], channel: "useful" | "blog") {
  const cards = new Map<string, {
    href: string; title: string; caption: string; intro?: string; imageUrl: string; imageAlt?: string;
  }>();
  for (const item of items) {
    if ((item.channel ?? "blog") !== channel) continue;
    const href = guidePath(item);
    const { title, caption, intro, imageUrl, imageAlt } = item;
    if (!cards.has(href)) cards.set(href, { href, title, caption, intro, imageUrl, imageAlt });
  }
  return [...cards.values()];
}
