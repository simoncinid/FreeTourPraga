import { z } from "zod";
import { sanitizeRichText } from "../rich-text";
import { lastMinuteDateIssue } from "./last-minute";
import { sanitizeClosureTimes } from "./calendar-times";
const canonicalPathSchema = z
  .string()
  .max(500)
  .regex(/^\/(?!\/)[a-zA-Z0-9/_-]*$/);
export const localDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => {
    const date = new Date(`${v}T12:00:00Z`);
    return (
      Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === v
    );
  }, "Data non valida");
const text = (max = 200) => z.string().trim().min(1).max(max);
export const couponCodeSchema = z.string().trim().toUpperCase().regex(
  /^[A-Z0-9][A-Z0-9_-]{2,31}$/,
  "Usa da 3 a 32 caratteri: lettere, numeri, trattini o underscore",
);
export const couponSchema = z.object({
  code: couponCodeSchema,
  percent: z.number().int().min(1).max(100),
  active: z.boolean(),
  startsOn: localDateSchema.optional(),
  endsOn: localDateSchema.optional(),
  maxUses: z.number().int().min(1).max(1000000).optional(),
});
export const contentSectionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("text"),
    heading: z.string().max(250),
    headingHtml: z.string().max(6000).transform(sanitizeRichText).optional(),
    text: z.string().max(20000),
    html: z.string().max(100000).transform(sanitizeRichText).optional(),
  }),
  z.object({
    type: z.literal("image"),
    imageUrl: z.lazy(() => tourImageUrlSchema),
    alt: z.string().max(250),
    caption: z.string().max(1000),
    captionHtml: z.string().max(12000).transform(sanitizeRichText).optional(),
  }),
  z.object({
    type: z.literal("split"),
    heading: z.string().max(250),
    headingHtml: z.string().max(6000).transform(sanitizeRichText).optional(),
    text: z.string().max(20000),
    html: z.string().max(100000).transform(sanitizeRichText).optional(),
    imageUrl: z.lazy(() => tourImageUrlSchema),
    alt: z.string().max(250),
    caption: z.string().max(1000),
    captionHtml: z.string().max(12000).transform(sanitizeRichText).optional(),
    imagePosition: z.enum(["left", "right"]),
  }),
]);
export const commissionRuleSchema = z
  .object({
    affiliateType: z.string().trim().min(1).max(80),
    affiliateCode: z.string().max(40).optional(),
    product: z.enum(["free", "paid", "package"]),
    mode: z.enum(["fixed", "percent"]),
    value: z.number().min(0).max(10000000),
  })
  .refine(
    (v) => v.mode !== "percent" || v.value <= 100,
    "Percentuale massima 100",
  );
export const calendarOperationSchema = z
  .object({
    tourIds: z.array(z.string().max(200)).min(1).max(200),
    dates: z.array(localDateSchema).min(1).max(366).optional(),
    ruleId: z.string().uuid().optional(),
    from: localDateSchema,
    to: localDateSchema,
    weekdays: z
      .array(z.number().int().min(0).max(6))
      .min(1)
      .max(7)
      .default([1, 2, 3, 4, 5, 6, 0]),
    times: z
      .array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/))
      .max(20)
      .default([]),
    action: z.enum(["open", "close", "capacity", "restore", "remove", "reschedule"]),
    capacity: z.number().int().min(1).max(10000).optional(),
    fromTime: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .optional(),
    toTime: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .optional(),
  })
  .refine(
    (v) => !v.ruleId || (v.tourIds.length === 1 && !v.dates && v.action !== "restore" && v.action !== "reschedule"),
    "Seleziona un solo tour per modificare una regola",
  )
  .refine(
    (v) =>
      v.from <= v.to && Date.parse(v.to) - Date.parse(v.from) <= 366 * 86400000,
    "Intervallo massimo un anno",
  )
  .refine(
    (v) =>
      v.action === "close" ||
      v.action === "restore" ||
      v.action === "remove" ||
      v.action === "reschedule" ||
      v.capacity !== undefined,
    "Indica la capienza",
  )
  .refine(
    (v) =>
      v.action !== "reschedule" ||
      (Boolean(v.fromTime) && Boolean(v.toTime) && v.fromTime !== v.toTime),
    "Indica l’orario attuale e il nuovo orario (diversi tra loro)",
  );
export const itemSchema = z.object({
  tourSlug: text(),
  slotId: text(),
  acceptedMinimumContributionCents: z.number().int().positive().max(10000000).optional(),
  adults: z.number().int().min(0).max(10000),
  participants: z
    .array(
      z.object({
        categoryId: z.string().max(80),
        quantity: z.number().int().min(0).max(10000),
      }),
    )
    .max(30)
    .optional(),
  children: z.number().int().min(0).max(100).default(0),
  infants: z.number().int().min(0).max(100).default(0),
});
export const checkoutSchema = z.object({
  items: z.array(itemSchema).min(1).max(10),
  name: text(120),
  email: z
    .string()
    .trim()
    .email()
    .max(254)
    .transform((v) => v.toLowerCase()),
  phone: z
    .string()
    .regex(
      /^\+[1-9]\d{6,14}$/,
      "Usa il formato internazionale, es. +393331234567",
    ),
  notes: z.string().max(2000).default(""),
  notesHtml: z.string().max(16000).transform(sanitizeRichText).optional(),
  paymentMethod: z.enum(["cash", "bank_transfer"]),
  affiliateCode: z.string().max(40).default(""),
  couponCode: couponCodeSchema.optional(),
  termsAccepted: z.literal(true),
  whatsappConsent: z.boolean().default(false),
});
export const publicCheckoutSchema = checkoutSchema
  .omit({ paymentMethod: true, notesHtml: true })
  .extend({
    quotedPrices: z.array(z.object({
      totalCents: z.number().int().nonnegative(),
      currency: z.enum(["EUR", "CZK"]),
    })).min(1).max(10).optional(),
  })
  .refine(({ quotedPrices, items }) => !quotedPrices || quotedPrices.length === items.length, {
    path: ["quotedPrices"],
    message: "Il riepilogo prezzi non corrisponde ai tour selezionati",
  });
const emailRoutingFields = {
  from: z.string().email().optional(),
  recipients: z.array(z.string().email()).max(50).optional(),
};
const emailKindTemplateSchema = z.object({
  ...emailRoutingFields,
  subject: text(200),
  text: z.string().trim().min(1).max(20000),
  html: z.string().trim().min(1).max(50000),
});
export const affiliateSchema = z.object({
  code: z.string().regex(/^[A-Z0-9_-]{3,40}$/),
  name: text(120),
  email: z.string().email(),
  type: z.string().trim().min(1).max(80),
  commissionPercent: z.number().min(0).max(100),
  active: z.boolean(),
  wpId: z.number().int().positive().optional(),
});
const promotionDates = z.object({
  from: z.iso.date(),
  to: z.iso.date(),
}).refine(({ from, to }) => from <= to, "La data finale deve essere uguale o successiva a quella iniziale");

const lastMinuteDates = z.object({ departures: promotionDates, bookings: promotionDates })
  .superRefine((dates, ctx) => {
    const message = lastMinuteDateIssue(dates);
    if (message) ctx.addIssue({ code: "custom", message });
  });

export const lastMinuteRuleSchema = z.object({
  id: z.union([z.uuid(), z.literal("legacy")]),
  name: z.string().trim().max(120).transform((name) => name || "Tariffa last-minute"),
  enabled: z.boolean(),
  hours: z.number().min(1).max(168),
  percent: z.number().min(0).max(100),
  tourIds: z.array(z.string().min(1).max(200)).max(200)
    .transform((ids) => [...new Set(ids)]),
  dates: lastMinuteDates.optional(),
});

export const settingsSchema = z.object({
  multiTourPercent: z.number().min(0).max(100),
  minimumTours: z.number().int().min(2).max(10),
  paymentHoldMinutes: z.number().int().min(5).max(43200).default(120),
  paymentHoldDisabled: z.boolean().default(false),
  cancellationHours: z.number().min(0).max(720),
  lateRefundPercent: z.number().min(0).max(100),
  cancellationClause: z.string().trim().min(1).max(4000),
  retentionDays: z.number().int().min(30).max(3650),
  emailFooter: text(1000),
  emailTemplates: z.object({
    received: emailKindTemplateSchema.optional(),
    internal: emailKindTemplateSchema.optional(),
    confirmed: emailKindTemplateSchema,
    adminCancelled: emailKindTemplateSchema.optional(),
    inquiry: emailKindTemplateSchema.optional(),
    lowSeats: emailKindTemplateSchema.optional(),
    manualRefund: emailKindTemplateSchema.optional(),
    modified: emailKindTemplateSchema,
    cancelled: emailKindTemplateSchema,
    expired: emailKindTemplateSchema.optional(),
    refunded: emailKindTemplateSchema.optional(),
    admin: z.object({
      ...emailRoutingFields,
      subject: text(200),
      text: z.string().trim().min(1).max(20000),
    }),
  }),
  lastMinuteEnabled: z.boolean(),
  lastMinuteName: z.string().trim().max(120).optional(),
  lastMinuteDates: lastMinuteDates.optional(),
  lastMinuteHours: z.number().min(1).max(168),
  lastMinuteDiscountPercent: z.number().min(0).max(100),
  lastMinuteTourIds: z.array(z.string().min(1).max(200)).max(200).default([]),
});
export const tourImageUrlSchema = z.string().refine((v) => {
  if (/^\/api\/media\/[-a-f0-9]{36}\.webp$/.test(v)) return true;
  if (
    /^\/images\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(?:png|webp|jpe?g|avif)$/.test(
      v,
    )
  )
    return true;
  if (
    v.startsWith("/wp-content/uploads/") &&
    !/[\\?#\u0000]/.test(v) &&
    !v.includes("..")
  )
    return true;
  try {
    const u = new URL(v);
    return (
      u.protocol === "https:" &&
      (u.hostname === "images.unsplash.com" ||
        (!!process.env.MEDIA_PUBLIC_BASE &&
          u.origin === new URL(process.env.MEDIA_PUBLIC_BASE).origin))
    );
  } catch {
    return false;
  }
}, "Usa una foto caricata o un URL immagini autorizzato");
const tourFieldsSchema = z.object({
  currency: z.enum(["EUR", "CZK"]).optional(),
  priceCategories: z
    .array(
      z
        .object({
          id: z
            .string()
            .regex(/^[a-zA-Z0-9_-]+$/)
            .max(80),
          label: text(150),
          priceCents: z.number().int().min(0).max(10000000),
          displayFree: z.boolean().optional(),
          estimatedEuroCents: z.number().int().min(0).max(10000000).optional(),
          minAge: z.number().int().min(0).max(120).optional(),
          maxAge: z.number().int().min(0).max(120).optional(),
          description: z.string().max(500).optional(),
        })
        .refine((v) => !v.displayFree || v.priceCents === 0, "Gratis è riservato ai prezzi pari a zero")
        .refine(
          (v) =>
            v.minAge === undefined ||
            v.maxAge === undefined ||
            v.minAge <= v.maxAge,
          "Età non valide",
        ),
    )
    .min(1)
    .max(30)
    .refine(
      (v) => new Set(v.map((c) => c.id)).size === v.length,
      "ID categoria duplicati",
    )
    .optional(),
  contentBlocks: z.array(contentSectionSchema).max(60).optional(),
  paymentMethods: z
    .array(z.enum(["cash", "bank_transfer"]))
    .min(1)
    .max(2)
    .optional(),
  paymentInstructions: z.string().max(5000).optional(),
  commissionPackageWith: z.array(z.string().max(200)).max(200).optional(),
  commissionRules: z.array(commissionRuleSchema).max(100).optional(),
  calendarRules: z
    .array(
      z.object({
        id: z.string(),
        from: localDateSchema,
        to: localDateSchema,
        weekdays: z.array(z.number().int().min(0).max(6)),
        times: z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)),
        action: z.enum(["open", "close", "capacity", "remove"]),
        capacity: z.number().int().min(1).max(10000).optional(),
        actor: z.string().max(200).optional(),
        at: z.string().datetime().optional(),
      }),
    )
    .max(1000)
    .optional(),
  calendarLog: z
    .array(
      z.object({
        at: z.string().datetime(),
        actor: z.string().max(200),
        from: localDateSchema,
        to: localDateSchema,
      }),
    )
    .max(40)
    .optional(),
  freeGroupLimit: z.number().int().min(0).max(10000).optional(),
  freeGroupMode: z.enum(["fixed", "contact", "none"]).optional(),
  freeGroupPriceCents: z.number().int().min(0).max(10000000).optional(),
  arrivalMinutes: z.number().int().min(0).max(240).optional(),
  operatingDays: z.string().max(250).optional(),
  departureTime: z.string().max(50).optional(),
  onlineDiscounts: z.boolean().optional(),
  seasonalOffers: z
    .array(
      z
        .object({
          id: z.string().max(80),
          from: localDateSchema,
          to: localDateSchema,
          percent: z.number().min(1).max(100),
        })
        .refine((v) => v.from <= v.to, "La fine precede l’inizio"),
    )
    .max(30)
    .optional(),
  bookingCutoffMinutes: z.number().int().min(0).max(59).optional(),
  minParticipants: z.number().int().min(1).max(10000).optional(),
  petsAllowed: z.boolean().optional(),
  architecturalBarriers: z.boolean().optional(),
  cardPreview: z.object({
    title: z.string().max(2000).transform(sanitizeRichText).optional(),
    description: z.string().max(12000).transform(sanitizeRichText).optional(),
    itinerary: z.string().max(30000).transform(sanitizeRichText).optional(),
    facts: z.array(z.string().max(3000).transform(sanitizeRichText)).max(30).optional(),
    itineraryLabel: z.string().max(80).optional(),
    pricesLabel: z.string().max(80).optional(),
    bookLabel: z.string().max(80).optional(),
    detailsLabel: z.string().max(80).optional(),
  }).optional(),
  hiddenText: z.array(z.string().max(300).regex(/^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/)).max(500).optional(),
  formattedCopy: z.object({
    labels: z.record(
      z.string().regex(/^(?:detailCopy-[a-zA-Z]+|cardPreview-(?:itineraryLabel|pricesLabel|bookLabel|detailsLabel)|durationLabel|guide)$/),
      z.string().max(12000).transform(sanitizeRichText),
    ).optional(),
    title: z.string().max(6000).transform(sanitizeRichText).optional(),
    shortDescription: z.string().max(12000).transform(sanitizeRichText).optional(),
    meetingPoint: z.string().max(6000).transform(sanitizeRichText).optional(),
    meetingAddress: z.string().max(6000).transform(sanitizeRichText).optional(),
    meetingInstructions: z.string().max(12000).transform(sanitizeRichText).optional(),
    fareRequirements: z.string().max(6000).transform(sanitizeRichText).optional(),
    cancellationClause: z.string().max(12000).transform(sanitizeRichText).optional(),
    highlights: z.array(z.string().max(6000).transform(sanitizeRichText).nullable()).max(80).optional(),
    inclusions: z.array(z.string().max(6000).transform(sanitizeRichText).nullable()).max(80).optional(),
    exclusions: z.array(z.string().max(6000).transform(sanitizeRichText).nullable()).max(80).optional(),
    safetyNotes: z.array(z.string().max(6000).transform(sanitizeRichText).nullable()).max(80).optional(),
  }).optional(),
  detailCopy: z
    .object({
      priceLabel: z.string().max(120).optional(),
      pricePersonLabel: z.string().max(80).optional(),
      guidePrefix: z.string().max(80).optional(),
      navDescrizione: z.string().max(80).optional(),
      navItinerario: z.string().max(80).optional(),
      navInfo: z.string().max(80).optional(),
      navCancellazione: z.string().max(80).optional(),
      navIncontro: z.string().max(80).optional(),
      navRecensioni: z.string().max(80).optional(),
      headingDescrizione: z.string().max(120).optional(),
      headingItinerario: z.string().max(120).optional(),
      headingInfo: z.string().max(120).optional(),
      headingIncluso: z.string().max(120).optional(),
      headingEscluso: z.string().max(120).optional(),
      headingPratiche: z.string().max(120).optional(),
      headingCancellazione: z.string().max(120).optional(),
      headingRecensioni: z.string().max(120).optional(),
      whatsappTitle: z.string().max(250).optional(),
      whatsappBody: z.string().max(1000).optional(),
      whatsappCta: z.string().max(120).optional(),
    })
    .optional(),
  id: text(),
  slug: z.string().regex(/^[a-z0-9-]+$/),
  code: z
    .string()
    .trim()
    .max(6)
    .transform((value) => value.toUpperCase())
    .refine(
      (value) => value === "" || /^[A-Z0-9]{2,6}$/.test(value),
      "Sigla di 2-6 caratteri",
    )
    .optional(),
  bookingCode: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, "Usa due lettere per la sigla prenotazioni").optional(),
  title: text(),
  category: text(),
  publicPriority: z.number().int().min(1).max(9999).optional(),
  shortDescription: z.string().trim().max(1000),
  description: z.string().trim().max(20000),
  descriptionHtml: z
    .string()
    .max(100000)
    .transform(sanitizeRichText)
    .optional(),
  canonicalPath: canonicalPathSchema.optional(),
  sourceUrl: z.string().url().optional(),
  sourceUpdatedAt: z.string().datetime().optional(),
  priceLabel: z.string().max(250).optional(),
  importedFromWordpress: z.boolean().optional(),
  operationalReviewRequired: z.boolean().optional(),
  imageUrl: tourImageUrlSchema,
  galleryImages: z
    .array(
      z.object({
        url: tourImageUrlSchema,
        alt: z.string().trim().max(250).default(""),
      }),
    )
    .max(20)
    .optional(),
  meetingPoint: text(),
  meetingAddress: text(),
  meetingInstructions: z.string().max(500).optional(),
  mapUrl: z
    .string()
    .url()
    .refine((v) => {
      const u = new URL(v);
      return (
        u.protocol === "https:" &&
        [
          "www.google.com",
          "google.com",
          "maps.google.com",
          "maps.app.goo.gl",
          "goo.gl",
        ].includes(u.hostname)
      );
    }, "Usa un link Google Maps"),
  mapEmbedUrl: z
    .string()
    .url()
    .refine((v) => new URL(v).hostname === "www.google.com"),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  durationMinutes: z.number().int().min(15).max(1440),
  durationLabel: z.string().max(80).optional(),
  basePriceCents: z.number().int().min(0).max(10000000),
  childPriceCents: z.number().int().min(0).max(10000000),
  infantPriceCents: z.number().int().min(0).max(10000000),
  maxGuests: z.number().int().min(1).max(10000),
  isFreeTour: z.boolean().optional(),
  closures: z
    .array(
      z
        .object({
          id: z.string().min(1).max(80).optional(),
          date: localDateSchema,
          toDate: localDateSchema.optional(),
          weekdays: z
            .array(z.number().int().min(0).max(6))
            .min(1)
            .max(7)
            .optional(),
          times: z
            .array(z.string().max(20))
            .max(20)
            .transform((values) => sanitizeClosureTimes(values)),
        })
        .refine(
          (v) => !v.toDate || v.date <= v.toDate,
          "La fine precede l’inizio",
        ),
    )
    .max(500)
    .optional(),
  annualClosures: z
    .array(
      z
        .object({
          id: z.string().min(1).max(80),
          month: z.number().int().min(1).max(12),
          day: z.number().int().min(1).max(31),
          toMonth: z.number().int().min(1).max(12).optional(),
          toDay: z.number().int().min(1).max(31).optional(),
          weekdays: z
            .array(z.number().int().min(0).max(6))
            .min(1)
            .max(7)
            .optional(),
          times: z
            .array(z.string().max(20))
            .max(20)
            .transform((values) => sanitizeClosureTimes(values)),
          fromYear: z.number().int().min(2020).max(2100),
          untilYear: z.number().int().min(2020).max(2100).nullable().optional(),
        })
        .refine(
          (v) => v.untilYear == null || v.untilYear >= v.fromYear,
          "L’anno finale precede l’inizio",
        )
        .refine((v) => {
          const days = [0, 31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
          const startOk = v.day <= (days[v.month] ?? 0);
          const endOk =
            v.toMonth === undefined ||
            v.toDay === undefined ||
            v.toDay <= (days[v.toMonth] ?? 0);
          return startOk && endOk && (v.toMonth === undefined) === (v.toDay === undefined);
        }, "Giorno non valido per il mese"),
    )
    .max(200)
    .optional(),
  walkingLabel: z.string().trim().min(1).max(80).optional(),
  refundBands: z.object({ fullHours: z.number().int().min(0).max(8760), halfHours: z.number().int().min(0).max(8760), zeroHours: z.number().int().min(0).max(8760) }).refine(({ fullHours, halfHours, zeroHours }) => fullHours > halfHours && halfHours > zeroHours, "Le soglie devono essere in ordine decrescente").optional(),
  cancellationHours: z.number().min(0).max(720).optional(),
  cancellationClause: z.string().max(4000).optional(),
  advanceBookingHours: z.number().min(0).max(168).optional(),
  fareRequirements: z.string().max(1000).optional(),
  suggestedContribution: z.string().max(160).optional(),
  lateRefundPercent: z.number().min(0).max(100).optional(),
  reminderHours: z.number().min(1).max(168).optional(),
  reminderTemplate: z.string().max(10000).optional(),
  weeklySchedules: z.array(z.object({
    from: localDateSchema,
    to: localDateSchema,
    weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7).refine((days) => new Set(days).size === days.length),
    times: z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)).min(1).max(10).refine((times) => new Set(times).size === times.length),
    capacity: z.number().int().min(1).max(10000),
  }).refine(({ from, to }) => from <= to, "La fine precede l’inizio")).max(100).optional(),
  schedule: z
    .object({
      enabled: z.boolean(),
      from: localDateSchema,
      to: localDateSchema,
      weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
      times: z
        .array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/))
        .min(1)
        .max(10)
        .refine((v) => new Set(v).size === v.length, "Orari duplicati"),
      capacity: z.number().int().min(1).max(10000),
    })
    .refine((v) => v.from <= v.to, "La fine precede l’inizio")
    .optional(),
  walkingDifficulty: z.number().min(1).max(5),
  rating: z.number().min(0).max(5),
  reviewCount: z.number().int().min(0),
  language: text(),
  includeLabel: z.string().max(160).optional(),
  tourNotes: z.string().max(4000).optional(),
  showTourNotes: z.boolean().optional(),
  seoTitle: z.string().max(200).optional(),
  seoDescription: z.string().max(500).optional(),
  seoKeywords: z.array(z.string()).optional(),
  highlights: z.array(text(1000)).max(30),
  itineraryGroups: z
    .array(
      z.object({ title: text(160), titleHtml: z.string().max(6000).transform(sanitizeRichText).optional(), start: z.number().int().min(0).max(29) }),
    )
    .max(10)
    .refine(
      (groups) =>
        groups.every((group, index) =>
          index === 0
            ? group.start === 0
            : group.start > groups[index - 1].start,
        ),
      "Indica in ordine l’inizio di ogni percorso",
    )
    .optional(),
  highlightGalleries: z
    .array(z.array(tourImageUrlSchema).max(4))
    .max(30)
    .optional(),
  inclusions: z.array(text(1000)).max(30),
  exclusions: z.array(text(1000)).max(30).optional(),
  safetyNotes: z.array(text(1000)).max(30),
  published: z.boolean(),
  adultMinAge: z.number().int().min(1).max(99),
  childMinAge: z.number().int().min(0).max(99),
  bookingCutoffHours: z.number().min(0).max(168),
  guide: z.string().max(120),
  otaAliases: z.array(z.string().max(300)).max(30).optional(),
  slots: z
    .array(
      z.object({
        id: text(),
        tourId: text(),
        startsAt: z.string().datetime(),
        endsAt: z.string().datetime(),
        capacity: z.number().int().min(1).max(10000),
        reserved: z.number().int().min(0),
        closed: z.boolean().optional(),
        removed: z.boolean().optional(),
        calendarBase: z.object({
          capacity: z.number().int().min(1).max(10000),
          closed: z.boolean().optional(),
        }).optional(),
      }),
    )
    .max(5000),
});
function requireTourDescriptions(
  v: Pick<z.infer<typeof tourFieldsSchema>, "published" | "shortDescription" | "description">,
  ctx: z.RefinementCtx,
) {
  if (!v.published) return;
  if (!v.shortDescription.trim()) {
    ctx.addIssue({
      code: "custom",
      path: ["shortDescription"],
      message: "Completa la descrizione breve prima di pubblicare",
    });
  }
  if (!v.description.trim()) {
    ctx.addIssue({
      code: "custom",
      path: ["description"],
      message: "Completa la descrizione prima di pubblicare",
    });
  }
}
export const tourSchema = tourFieldsSchema.superRefine(requireTourDescriptions);
// The tour editor saves weekly rules while the calendar owns individual departures.
export const tourWriteSchema = tourFieldsSchema.extend({
  slots: tourFieldsSchema.shape.slots.optional(),
}).superRefine(requireTourDescriptions);
export const pageSchema = z.object({
  benefits: z
    .array(z.object({
      title: z.string().max(250),
      titleHtml: z.string().max(6000).transform(sanitizeRichText).optional(),
      text: z.string().max(5000),
      html: z.string().max(30000).transform(sanitizeRichText).optional(),
    }))
    .max(30)
    .optional(),
  contentBlocks: z.array(contentSectionSchema).max(60).optional(),
  canonicalPath: canonicalPathSchema.optional(),
  bodyHtml: z.string().max(100000).transform(sanitizeRichText).optional(),
  titleHtml: z.string().max(6000).transform(sanitizeRichText).optional(),
  subtitleHtml: z.string().max(12000).transform(sanitizeRichText).optional(),
  updatedAt: z.string().datetime().optional(),
  sourceUrl: z.string().url().optional(),
  title: text(250),
  subtitle: z.string().max(1000),
  body: z.string().max(30000),
  seoTitle: z.string().max(200),
  seoDescription: z.string().max(500),
  published: z.boolean(),
});
