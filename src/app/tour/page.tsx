import { RichContent } from "@/components/RichContent";
import { InlineCopy } from "@/components/RichInline";
import { pageEdit } from "@/lib/visual-content";
import { SectionBlocks } from "@/components/SectionBlocks";
import { SpecialOffers } from "@/components/SpecialOffers";
import { tourPath } from "@/lib/public-paths";
import ui from "@/components/public-ui.module.css";
import { Suspense } from "react";
import { AddedToCartBanner } from "@/components/AddedToCartBanner";
import { JsonLd } from "@/components/JsonLd";
import { TourFilters } from "@/components/TourFilters";
import { dailyAvailability } from "@/lib/tour-availability";
import { catalog, publicPage } from "@/lib/platform/public";
export const dynamic = "force-dynamic";
import { absoluteUrl, site } from "@/lib/site";

const baseMetadata = {
  title: "Tour guidati in italiano a Praga",
  description:
    "Catalogo tour FreeTourPraga in italiano, con disponibilità, gruppi ristretti e assistenza tutti i giorni dalle 9 alle 19.",
  keywords: [
    ...site.keywords,
    "catalogo tour Praga",
    "prenotare tour Praga",
    "tour Praga famiglie",
    "tour Praga piccoli gruppi",
  ],
  alternates: {
    canonical: "/tour/",
  },
  openGraph: {
    title: "Tour guidati in italiano a Praga",
    description:
      "Catalogo tour in italiano a Praga con gruppi ristretti, disponibilita e assistenza WhatsApp.",
    url: absoluteUrl("/tour"),
    type: "website",
    locale: "it_IT",
  },
};

export default async function TourListingPage() {
  const [tours, content] = await Promise.all([catalog(), publicPage("catalogo")]);
  return (
    <section className={`${ui.page} ${ui.catalog} section`}>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "ItemList",
          name: "Tour guidati in italiano a Praga",
          itemListElement: tours.map((tour, index) => ({
            "@type": "ListItem",
            position: index + 1,
            url: absoluteUrl(tourPath(tour)),
            name: tour.title,
          })),
        }}
      />
      <div className="container-page">
        <Suspense fallback={null}>
          <AddedToCartBanner />
        </Suspense>
        <div className="mb-8">
          <p className="micro-label mb-2 text-muted">Catalogo tour</p>
          <h1 {...pageEdit("catalogo", "titleHtml", "inline")} className="display-xl mb-4">
            <InlineCopy html={content?.titleHtml}>{content?.title || "Tour guidati in italiano a Praga"}</InlineCopy>
          </h1>
          <div {...pageEdit("catalogo", "bodyHtml", "html")} className="body-md max-w-2xl">
            {content?.bodyHtml ? <RichContent html={content.bodyHtml} /> : content?.body ||
              "Filtra per esperienza, controlla i posti e prenota con conferma email automatica."}
          </div>
        </div>
        <TourFilters
          entries={tours.map((tour) => ({
            tour: { ...tour, slots: [] },
            availability: dailyAvailability(tour),
          }))}
        />
        <SectionBlocks
          binding={{ scope: "page", key: "catalogo", path: ["contentBlocks"] }}
          blocks={content?.contentBlocks}
        />
      </div>
      <SpecialOffers />
    </section>
  );
}

export async function generateMetadata() {
  const p = await publicPage("catalogo");
  return {
    ...baseMetadata,
    ...(p?.seoTitle ? { title: p.seoTitle } : {}),
    ...(p?.seoDescription ? { description: p.seoDescription } : {}),
  };
}
