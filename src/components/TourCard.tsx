"use client";

import { tourHeadlinePrice } from "@/lib/participant-pricing";
import { TourFacts } from "./TourFacts";
import { tourPath } from "@/lib/public-paths";
import styles from "./public-ui.module.css";
import Image from "next/image";
import Link from "next/link";
import { useId, useState } from "react";
import dynamic from "next/dynamic";
import { ArrowUpRight, CalendarDays, Languages, Pointer, Timer, X } from "lucide-react";
import { Clock, Footprints, MapPin } from "@/components/FlatIcons";
import { RemovedTourText } from "./RemovedContentStyles";
import { TourEditableText } from "./TourEditableText";
import { RichContent } from "./RichContent";
import { RichInline } from "./RichInline";
import { richHasText, richOrPlain } from "@/lib/rich-text";
import { minutesToLabel } from "@/lib/format";
import type { Tour } from "@/lib/types";

const QuickBooking = dynamic(() => import("./QuickBooking").then((module) => module.QuickBooking));

export function TourCard({ tour, title, editable = false, loadAvailability = false, onBook, onRemovePhoto }: {
  tour: Tour; title?: string; editable?: boolean; loadAvailability?: boolean; onBook?: (tour: Tour) => void; onRemovePhoto?: () => void;
}) {
  const edit = (path: string, kind = "plain") => ({ "data-tour-field": path, "data-tour-kind": editable ? kind : undefined });
  const [booking, setBooking] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const descriptionId = useId();
  const preview = tour.cardPreview;
  const nameHtml = richOrPlain(
    preview?.title?.includes("<") ? preview.title : undefined,
    tour.formattedCopy?.title,
  );
  const name =
    (preview?.title && !preview.title.includes("<") ? preview.title : "") ||
    title ||
    tour.title;
  const intensity = Math.min(
    5,
    Math.max(1, Math.round(tour.walkingDifficulty || 1)),
  );
  const intensityLabel = [
    "Molto basso",
    "Basso",
    "Medio",
    "Alto",
    "Molto alto",
  ][intensity - 1];
  const href = tourPath(tour);
  const price = tourHeadlinePrice(tour);

  return (
    <>
      <article
        data-tour-id={tour.id}
        className={`${styles.tourCard} card flex h-full flex-col overflow-hidden transition duration-300 hover:-translate-y-1 hover:shadow-card`}
      >
        <RemovedTourText tour={tour} />
        <div className="relative">
        <Link
          href={href}
          className="relative aspect-[4/3] block overflow-hidden"
        >
          <Image
            {...edit("imageUrl", "image")}
            src={tour.imageUrl}
            unoptimized={editable}
            alt={name}
            fill
            sizes="(min-width: 1024px) 33vw, 100vw"
            className="object-cover"
          />
          {price.isFree && <span className={`${styles.freeTourStamp} ${styles.cardFreeTourStamp}`}>Offerta libera</span>}
          {tour.lastMinuteOffer && (
            <span className={`${styles.lastMinuteBadge} ${styles.cardLastMinuteBadge}`}>{tour.lastMinuteOffer.name} −{tour.lastMinuteOffer.percent}%</span>
          )}
        </Link>
        {onRemovePhoto && <button type="button" className="tour-photo-remove" aria-label="Rimuovi copertina" onClick={onRemovePhoto}><X size={15} /></button>}
        </div>
        <div className={styles.tourCardBody}>
          <Link href={href} className={`no-underline ${styles.tourCardTitle}`}>
            {richHasText(nameHtml) ? (
              <RichInline as="span" html={nameHtml} {...edit("cardPreview.title", "inline")} />
            ) : (
              <span {...edit("cardPreview.title", "inline")}>{name}</span>
            )}
          </Link>
          <div className={`${styles.tourCardDescription}${expanded ? ` ${styles.tourCardDescriptionExpanded}` : ""}`}>
            <div id={descriptionId} className={expanded || editable ? undefined : styles.tourCardDesc} {...edit("cardPreview.description", "html")}>
              {preview?.description || tour.formattedCopy?.shortDescription
                ? <RichContent html={(preview?.description || tour.formattedCopy?.shortDescription)!} />
                : <p>{tour.shortDescription}</p>}
              {expanded && !editable ? (
                <button type="button" className={styles.tourCardDescriptionToggle} aria-expanded={true} aria-controls={descriptionId}
                  aria-label="Riduci descrizione" onClick={() => setExpanded(false)}>
                  …meno
                </button>
              ) : null}
            </div>
            {!editable && !expanded ? (
              <button type="button" className={styles.tourCardDescriptionToggle} aria-expanded={false} aria-controls={descriptionId}
                aria-label="Espandi descrizione" onClick={() => setExpanded(true)}>
                …più
              </button>
            ) : null}
          </div>
          <ul className={styles.tourCardMeta}>
            {tour.operatingDays && <li><CalendarDays size={18} aria-hidden /><span>{tour.operatingDays}</span></li>}
            {tour.departureTime && (
              <li><Clock size={18} aria-hidden /><span>{tour.departureTime}
                {tour.arrivalMinutes ? ` · Presentarsi ${tour.arrivalMinutes} minuti prima` : ""}
              </span></li>
            )}
            <li><Timer size={18} aria-hidden /><TourEditableText tour={tour} path="durationLabel" text={tour.durationLabel || minutesToLabel(tour.durationMinutes)} editable={editable} /></li>
            <li>
              <Languages size={18} aria-hidden />
              <span>
                Include:{" "}
                {tour.includeLabel?.trim() ||
                  `guida in ${tour.language.toLocaleLowerCase("it")}`}
              </span>
            </li>
            <li>
              <Footprints size={18} aria-hidden /><span>Intensità · {intensityLabel}</span>
              <span className={styles.tourCardIntensityDots} aria-label={`${intensity} su 5`} role="img">
                {Array.from({ length: 5 }, (_, index) => (
                  <Footprints
                    key={index}
                    size={12}
                    aria-hidden
                    className={index < intensity ? styles.intensityActive : styles.intensityInactive}
                  />
                ))}
              </span>
            </li>
            <li><MapPin size={18} aria-hidden /><span>{tour.meetingPoint}</span></li>
          </ul>
          <details className={styles.tourCardPrices}>
            <summary><TourEditableText tour={tour} path="cardPreview.pricesLabel" text={preview?.pricesLabel || "Prezzi"} editable={editable} /></summary>
            <TourFacts tour={tour} section="prices" />
          </details>
          <div className={styles.tourCardFooter}>
            <div className="flex items-center justify-between gap-3">
              <span
                className={styles.tourCardPrice}
                aria-label="Prezzo per persona"
              >
                {price.showFrom ? "da " : ""}
                <strong>{price.text}</strong>
              </span>
              <button
                type="button"
                data-tour-hide-parent
                className={styles.tourCardCartCompact}
                onClick={() => onBook ? onBook(tour) : setBooking(true)}
              >
                <Pointer size={15} strokeWidth={2.25} aria-hidden />
                <TourEditableText tour={tour} path="cardPreview.bookLabel" text={preview?.bookLabel || "Prenota"} editable={editable} />
              </button>
            </div>
            <Link href={href} data-tour-hide-parent className={styles.tourCardCtaWide}>
              <TourEditableText tour={tour} path="cardPreview.detailsLabel" text={preview?.detailsLabel || "Scopri di più"} editable={editable} />
              <ArrowUpRight
                size={15}
                className={styles.tourCardCtaArrow}
                aria-hidden
              />
            </Link>
          </div>
        </div>
      </article>
      {booking && (
        <QuickBooking tour={tour} loadAvailability={loadAvailability} onClose={() => setBooking(false)} />
      )}
    </>
  );
}
