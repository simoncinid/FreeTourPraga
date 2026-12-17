import type { SiteContent } from "./content";
import type { ContentSectionBlock, CommissionRule, Tour } from "../types";
export type CatalogTour = Tour & {
  published: boolean;
  archivedAt?: string;
  adultMinAge: number;
  childMinAge: number;
  bookingCutoffHours: number;
  guide: string;
  otaAliases?: string[];
};
export type Reservation = {
  staffRead?: boolean;
  currency?: "EUR" | "CZK";
  discountEligible?: boolean;
  coupon?: CouponRedemption;
  minimumContributionCents?: number;
  paidCents?: number;
  paidVia?: "paid_office" | "paid_link";
  requestedPaymentMethod?: "office" | "link";
  whatsappHold?: boolean;
  manualTotalCents?: number;
  presence?: "present" | "no_show";
  categorySnapshot?: {
    id: string;
    label: string;
    quantity: number;
    unitPriceCents: number;
  }[];
  commissionRuleSnapshot?: CommissionRule;
  id: string;
  pnr: string;
  orderId: string;
  tourSlug: string;
  slotId: string;
  name: string;
  email: string;
  phone: string;
  adults: number;
  children: number;
  infants: number;
  policy?: {
    cancellationHours: number;
    refundBands?: Tour["refundBands"];
    lateRefundPercent: number;
    cancellationClause: string;
  };
  bookingNote?: string;
  unitAdultCents?: number;
  unitChildCents?: number;
  unitInfantCents?: number;
  totalGuests: number;
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  paymentInstructions?: string;
  paymentMethod: "cash" | "bank_transfer" | "stripe" | "ota" | "whatsapp";
  paymentStatus:
    | "pending"
    | "contacted"
    | "paid"
    | "paid_office"
    | "paid_link"
    | "partially_paid"
    | "refunded"
    | "not_required"
    | "failed";
  status:
    | "confirmed"
    | "pending"
    | "awaiting_payment"
    | "cancelled"
    | "present"
    | "no_show";
  source: string;
  affiliateCode: string;
  commissionCents: number;
  commissionPaid: boolean;
  tokenHash: string;
  expiresAt: string;
  createdAt: string;
  notes: string;
  notesHtml?: string;
  cancellationReason?: string;
  refundCents?: number;
  refundStatus?: string;
  /** Legacy; i reminder WhatsApp non sono attivi in Fase 1. */
  whatsappConsent: boolean;
  consentAt: string;
  termsVersion: string;
  calendarSequence?: number;
  lastMinuteApplied?: boolean;
};
export type Order = {
  currency?: "EUR" | "CZK";
  id: string;
  key: string;
  fingerprint: string;
  discountRules?: { minimumTours: number; multiTourPercent: number };
  coupon?: CouponRedemption;
  pnrs: string[];
  token: string;
  totalCents: number;
  paymentUrl?: string;
  stripeSessionId?: string;
  paymentIntentId?: string;
  confirmedAt?: string;
  requestedPaymentMethod?: "office" | "link";
  expiresAt: string;
  createdAt: string;
};
export type Job = {
  id: string;
  key: string;
  type: "email" | "whatsapp" | "refund";
  bookingPnr?: string;
  to?: string;
  subject?: string;
  text?: string;
  html?: string;
  calendar?: string;
  bcc?: string;
  replyTo?: string;
  from?: string;
  orderId?: string;
  amount?: number;
  status: "queued" | "running" | "sent" | "failed";
  attempts: number;
  runAt: string;
  leaseUntil?: string;
  error?: string;
  providerId?: string;
};
export type EmailRouting = { from?: string; recipients?: string[] };
export type EmailKindTemplate = EmailRouting & {
  subject: string;
  text: string;
  html: string;
};
export type EmailTemplates = {
  received: EmailKindTemplate;
  confirmed: EmailKindTemplate;
  modified: EmailKindTemplate;
  cancelled: EmailKindTemplate;
  expired: EmailKindTemplate;
  refunded: EmailKindTemplate;
  admin: EmailRouting & { subject: string; text: string };
  adminCancelled: EmailKindTemplate;
  internal: EmailKindTemplate;
  inquiry: EmailKindTemplate;
  lowSeats: EmailKindTemplate;
  manualRefund: EmailKindTemplate;
};
export type Affiliate = {
  code: string;
  name: string;
  email: string;
  type: string;
  commissionPercent: number;
  active: boolean;
  /** ID numerico legacy WordPress Affiliates (`?affiliates=ID`). */
  wpId?: number;
};
export type ContentPage = {
  benefits?: { title: string; titleHtml?: string; text: string; html?: string }[];
  contentBlocks?: ContentSectionBlock[];
  canonicalPath?: string;
  bodyHtml?: string;
  titleHtml?: string;
  subtitleHtml?: string;
  updatedAt?: string;
  sourceUrl?: string;
  title: string;
  subtitle: string;
  body: string;
  seoTitle: string;
  seoDescription: string;
  published: boolean;
};
export type LastMinuteRule = {
  id: string;
  name: string;
  enabled: boolean;
  hours: number;
  percent: number;
  tourIds: string[];
  dates?: {
    departures: { from: string; to: string };
    bookings: { from: string; to: string };
  };
};
export type Coupon = {
  id: string;
  code: string;
  percent: number;
  active: boolean;
  startsOn?: string;
  endsOn?: string;
  maxUses?: number;
};
export type CouponRedemption = Pick<Coupon, "id" | "code" | "percent">;
export type Settings = {
  multiTourPercent: number;
  minimumTours: number;
  paymentHoldMinutes: number;
  /** Se true, disattiva la cancellazione automatica delle prenotazioni in stato «Prenotato». */
  paymentHoldDisabled?: boolean;
  cancellationHours: number;
  lateRefundPercent: number;
  /** Clausola di cancellazione mostrata su sito, checkout ed email. */
  cancellationClause: string;
  retentionDays: number;
  emailFooter: string;
  emailTemplates: EmailTemplates;
  emailTemplatesVersion?: 1;
  lastMinuteEnabled: boolean;
  lastMinuteName?: string;
  lastMinuteDates?: LastMinuteRule["dates"];
  /** Finestra (ore prima della partenza) in cui vale il listino last-minute. */
  lastMinuteHours: number;
  lastMinuteDiscountPercent: number;
  /** Tour a cui applicare lo sconto; vuoto = tutti i tour eleggibili. */
  lastMinuteTourIds: string[];
};
export type OtaMessage = {
  id: string;
  provider: "civitatis" | "getyourguide";
  reference: string;
  raw: string;
  status: "review" | "imported" | "rejected";
  error?: string;
  pnr?: string;
  createdAt: string;
};
export type EuropeanPartner = {
  formattedText?: Partial<Record<"name" | "description" | "email" | "phone", string>>;
  id: string;
  name: string;
  description: string;
  imageUrl: string;
  email: string;
  phone: string;
  website: string;
  published: boolean;
  deleted?: boolean;
};
export type PartnerClick = {
  partnerId: string;
  day: string;
  visitor: string;
  count: number;
};
export type PlatformState = {
  partners?: EuropeanPartner[];
  partnerClicks?: PartnerClick[];
  seoEditorialRevision?: string;
  version: number;
  siteContent?: SiteContent;
  tours: CatalogTour[];
  bookings: Reservation[];
  bookingSequence?: number;
  orders: Order[];
  jobs: Job[];
  affiliates: Affiliate[];
  affiliateTypes?: string[];
  pages: Record<string, ContentPage>;
  settings: Settings;
  lastMinuteRules?: LastMinuteRule[];
  coupons?: Coupon[];
  ota: OtaMessage[];
  inquiries: {
    id: string;
    name: string;
    email: string;
    phone?: string;
    message: string;
    type: string;
    createdAt: string;
    status: string;
  }[];
  audit: {
    id: string;
    actor: string;
    action: string;
    target: string;
    at: string;
    before?: string;
    after?: string;
    tour?: string;
    when?: string;
    booking?: string;
  }[];
  notices?: { id: string; text: string; at: string }[];
  tickets?: {
    id: string;
    title: string;
    body: string;
    status: "open" | "working" | "done";
    at: string;
    updatedAt: string;
    attachments?: {
      name: string;
      url: string;
      kind: "image" | "video";
    }[];
  }[];
  rateLimits: Record<string, { count: number; resetAt: number }>;
  events: string[];
};
