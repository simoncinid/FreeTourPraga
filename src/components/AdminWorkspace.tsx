"use client";
import { CouponsSection } from "./CouponsSection";
import { platformJsonHeaders, readPlatformJson } from "@/lib/platform-json";
import { AdminOverview } from "./AdminOverview";
import { InquiriesManager } from "./InquiriesManager";
import { AdminNotice } from "./AdminNotice";
import { RichTextEditor } from "./RichTextEditor";
// import { TourCardEditor } from "./TourCardEditor";
import { sampleParagraph, samplePhotos } from "@/lib/content-placeholders";
import { SlotDatePicker } from "./SlotDatePicker";
import { Pencil } from "lucide-react";
import { jsonEqual } from "@/lib/json-equal";
import { categoriesFor } from "@/lib/participant-pricing";
import Link from "next/link";
import dynamic from "next/dynamic";
// import { TourGalleryEditor } from "./TourGalleryEditor";
import { tourGalleryImages } from "@/lib/tour-gallery";
import { FormatToolProvider } from "./FormatTool";
import type { SiteContent } from "@/lib/platform/content";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  LayoutDashboard,
  CalendarDays,
  Map as MapIcon,
  Ticket,
  TicketPercent,
  Users,
  Mail,
  Settings2,
  FileText,
  LifeBuoy,
  RefreshCw,
  LogOut,
  Plus,
  UserCog,
  Menu,
  X,
  Download,
  ChevronDown,
  ChevronLeft,
  CalendarClock,
  Trash2,
  Newspaper,
  Save,
  History,
} from "lucide-react";
import type {
  Affiliate,
  CatalogTour,
  Coupon,
  LastMinuteRule,
  PlatformState,
  Reservation,
  Settings,
} from "@/lib/platform/model";
import type { StaffPublic } from "@/lib/platform/staff";
import { bookingLeadMs, isFreeTour, minimumContribution, minimumContributionNote } from "@/lib/tour-rules";
import { tourCodeSort, tourFilterLabel } from "@/lib/tour-code";
import { getLastMinuteRules, lastMinutePeriodState, lastMinuteRuleIssue, lastMinuteTourIssue } from "@/lib/platform/last-minute";
import { pragueLocal } from "@/lib/platform/time";
import { PriceInput } from "./PriceInput";
import {
  amountPaid,
  bookingLabels,
  bookingState,
  paymentLabels,
  paymentState,
  requestedPaymentMethodLabels,
} from "@/lib/platform/booking-states";
import { formatMoney } from "@/lib/format";
import { blockEnterSubmit } from "@/lib/form-guards";
const loadingSection = () => <p role="status" className="p-4">Caricamento sezione…</p>;

const TourSettingsEditor = dynamic(
  () => import("./TourSettingsEditor").then((module) => module.TourSettingsEditor),
  { loading: loadingSection },
);
const TourVisualEditor = dynamic(
  () => import("./TourVisualEditor").then((module) => module.TourVisualEditor),
  { loading: loadingSection },
);
const AdminEmailCenter = dynamic(
  () => import("./AdminEmailCenter").then((module) => module.AdminEmailCenter),
  { loading: loadingSection },
);
const AdminTourList = dynamic(
  () => import("./AdminTourList").then((module) => module.AdminTourList),
  { loading: loadingSection },
);
const OperationalCalendar = dynamic(
  () => import("./OperationalCalendar").then((module) => module.OperationalCalendar),
  { loading: loadingSection },
);
const ChangeHistory = dynamic(
  () => import("./ChangeHistory").then((module) => module.ChangeHistory),
  { loading: loadingSection },
);
const SupportTickets = dynamic(
  () => import("./SupportTickets").then((module) => module.SupportTickets),
  { loading: loadingSection },
);
const StaffAccounts = dynamic(
  () => import("./StaffAccounts").then((module) => module.StaffAccounts),
  { loading: loadingSection },
);
const AffiliatesSection = dynamic(
  () => import("./AffiliatesSection").then((module) => module.AffiliatesSection),
  { loading: loadingSection },
);
const PartnersManager = dynamic(
  () => import("./PartnersManager").then((module) => module.PartnersManager),
  { loading: loadingSection },
);
const TourCommercialEditor = dynamic(
  () => import("./TourCommercialEditor").then((module) => module.TourCommercialEditor),
  { loading: loadingSection },
);
const TourOperationsEditor = dynamic(
  () => import("./TourOperationsEditor").then((module) => module.TourOperationsEditor),
  { loading: loadingSection },
);
const ContentWorkspace = dynamic(
  () => import("./ContentWorkspace").then((module) => module.ContentWorkspace),
  { loading: loadingSection },
);

type Data = Omit<PlatformState, "orders" | "rateLimits" | "events"> & {
  couponUses?: Record<string, number>;
  role: string;
  siteContent: SiteContent;
  integrations: Record<string, boolean>;
};
const navigation = [
  ["", "Panoramica", LayoutDashboard],
  ["prenotazioni", "Prenotazioni", Ticket],
  ["coupon", "Coupon sconto", TicketPercent],
  ["tour", "Tour e orari", MapIcon],
  ["calendario", "Calendario", CalendarDays],
  ["utenti", "Account staff", UserCog],
  ["supporto", "Supporto", LifeBuoy],
  ["partner-europa", "Partner Europa", Users],
  ["affiliati", "Affiliati", Users],
  ["pre-tour", "Email", Mail],
  ["last-minute", "Last minute", Settings2],
  ["contenuti", "Contenuti", FileText],
  ["articoli", "Articoli", Newspaper],
  ["richieste", "Richieste", Users],
  ["impostazioni", "Regole e tariffe", Settings2],
] as const;

function navHref(slug: string) {
  if (slug === "articoli") return "/admin/contenuti/articoli";
  return `/admin${slug ? `/${slug}` : ""}`;
}

function navActive(slug: string, section: string, detail?: string) {
  if (slug === "articoli") return section === "contenuti" && detail === "articoli";
  if (slug === "contenuti") return section === "contenuti" && detail !== "articoli";
  return section === slug;
}

/** Fuori perimetro Fase 1: OTA, Ads, audit. */
const PHASE2_OR_EXTRA_SECTIONS = new Set<string>(["canali", "report", "audit"]);
const desktopEditorSections = new Set<string>(["tour", "contenuti", "articoli"]);

const phase1Navigation = navigation.filter(
  ([slug]) => !PHASE2_OR_EXTRA_SECTIONS.has(slug),
);
const labels: Record<string, string> = {
  ...bookingLabels,
  present: "Presente",
  no_show: "Assente",
  paid: "Pagato",
  paid_office: paymentLabels.paid_office,
  paid_link: paymentLabels.paid_link,
  partially_paid: paymentLabels.partially_paid,
  refunded: "Rimborsato",
  failed: "Da verificare",
  queued: "In coda",
  running: "In corso",
  sent: "Inviato",
  review: "Da verificare",
  imported: "Importato",
  rejected: "Escluso",
};
function Field({
  label,
  value,
  onChange,
  type = "text",
  min,
  max,
  step,
  required = false,
  disabled = false,
}: {
  label: string;
  value: string | number;
  onChange: (v: string) => void;
  type?: string;
  min?: number | string;
  max?: number;
  step?: string;
  required?: boolean;
  disabled?: boolean;
}) {
  return (
    <label className="grid gap-1 text-sm">
      {label}
      <input
        className="text-input"
        type={type}
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        disabled={disabled}
        readOnly={disabled}
      />
    </label>
  );
}
function Text({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="grid gap-1 text-sm">
      {label}
      <textarea
        className="text-input min-h-28"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
function Chip({ value, label }: { value: string; label?: string }) {
  const text = label || labels[value] || value;
  return (
    <span
      className={`status-chip ${["paid", "paid_office", "paid_link", "confirmed", "present", "sent", "imported"].includes(value) ? "status-success" : ""}`}
      title={text}
    >
      {text}
    </span>
  );
}
function statusChipClass(value: string) {
  return `status-chip ${["paid", "paid_office", "paid_link", "confirmed", "present", "sent", "imported"].includes(value) ? "status-success" : ""}`;
}
function StatusMenu({
  value,
  disabled,
  busy,
  onChange,
}: {
  value: keyof typeof bookingLabels;
  disabled?: boolean;
  busy?: boolean;
  onChange: (status: keyof typeof bookingLabels) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const options = Object.keys(bookingLabels) as (keyof typeof bookingLabels)[];
  const locked = disabled || busy || value === "cancelled";
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const place = () => {
      const r = triggerRef.current!.getBoundingClientRect();
      const width = 168;
      const left = Math.min(
        Math.max(8, r.right - width),
        window.innerWidth - width - 8,
      );
      setPos({ top: r.bottom + 6, left });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      const t = e.target as Node;
      if (rootRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <div className={`status-menu${open ? " is-open" : ""}`} ref={rootRef}>
      <button
        type="button"
        ref={triggerRef}
        className={`${statusChipClass(value)} status-menu-trigger`}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={locked}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!locked) setOpen((v) => !v);
        }}
      >
        <span>{labels[value] || value}</span>
        {!locked && <ChevronDown size={12} className="status-menu-caret" />}
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            ref={panelRef}
            className="status-menu-panel"
            role="listbox"
            style={{ top: pos.top, left: pos.left }}
          >
            {options.map((opt) => (
              <button
                type="button"
                key={opt}
                role="option"
                aria-selected={opt === value}
                className={opt === value ? "is-active" : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setOpen(false);
                  if (opt !== value) onChange(opt);
                }}
              >
                {labels[opt]}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
function PaymentMenu({
  value,
  currency,
  totalCents,
  paidCents,
  disabled,
  busy,
  onChange,
}: {
  value: keyof typeof paymentLabels;
  currency?: string;
  totalCents: number;
  paidCents: number;
  disabled?: boolean;
  busy?: boolean;
  onChange: (paymentStatus: keyof typeof paymentLabels, paidCents?: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const options = Object.keys(paymentLabels) as (keyof typeof paymentLabels)[];
  const locked = Boolean(disabled || busy);
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const place = () => {
      const r = triggerRef.current!.getBoundingClientRect();
      const width = 196;
      const left = Math.min(
        Math.max(8, r.right - width),
        window.innerWidth - width - 8,
      );
      setPos({ top: r.bottom + 6, left });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      const t = e.target as Node;
      if (rootRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <div className={`status-menu${open ? " is-open" : ""}`} ref={rootRef}>
      <button
        type="button"
        ref={triggerRef}
        className={`${statusChipClass(value)} status-menu-trigger`}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={locked}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!locked) setOpen((v) => !v);
        }}
      >
        <span>{paymentLabels[value]}</span>
        {!locked && <ChevronDown size={12} className="status-menu-caret" />}
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            ref={panelRef}
            className="status-menu-panel"
            role="listbox"
            style={{ top: pos.top, left: pos.left }}
          >
            {options.map((opt) => (
              <button
                type="button"
                key={opt}
                role="option"
                aria-selected={opt === value}
                className={opt === value ? "is-active" : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setOpen(false);
                  if (opt === value) return;
                  if (opt === "partially_paid") {
                    const unit = (currency || "EUR").toUpperCase();
                    const suggested = paidCents > 0 && paidCents < totalCents
                      ? (paidCents / 100).toFixed(2)
                      : "";
                    const raw = window.prompt(
                      `Somma già pagata (${unit}), inferiore a ${(totalCents / 100).toFixed(2)}`,
                      suggested,
                    );
                    if (raw == null) return;
                    const amount = Number(raw.replace(",", ".").trim());
                    if (!Number.isFinite(amount) || amount <= 0 || amount * 100 >= totalCents) {
                      window.alert("Inserisci un acconto maggiore di zero e inferiore al totale.");
                      return;
                    }
                    onChange(opt, Math.round(amount * 100));
                    return;
                  }
                  onChange(opt);
                }}
              >
                {paymentLabels[opt]}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
const adminTimeFormatter = new Intl.DateTimeFormat("it-IT", {
  timeZone: "Europe/Prague",
  dateStyle: "short",
  timeStyle: "short",
});
const bookingDayFormatter = new Intl.DateTimeFormat("it-IT", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
function time(value: string) {
  return adminTimeFormatter.format(new Date(value));
}
function formatBookingDay(date: string) {
  if (!date) return "Senza data";
  const label = bookingDayFormatter.format(new Date(`${date}T12:00:00Z`));
  return label.charAt(0).toUpperCase() + label.slice(1);
}
function slugifyTourTitle(title: string) {
  const base = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return base || "nuovo-tour";
}
function uniqueTourSlug(base: string, tours: CatalogTour[]) {
  let slug = base,
    n = 2;
  while (tours.some((t) => t.slug === slug)) slug = `${base}-${n++}`;
  return slug;
}
function blankTour(
  title: string,
  category: string,
  slug: string,
): CatalogTour {
  const name = title.trim() || "Nuovo tour";
  const cat = category.trim() || "Nuovi";
  const short = sampleParagraph;
  const long = `${sampleParagraph} Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.`;
  const highlights = [
    "Lorem ipsum dolor sit amet, consectetur adipiscing elit.",
    "Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.",
    "Ut enim ad minim veniam, quis nostrud exercitation ullamco.",
    "Duis aute irure dolor in reprehenderit in voluptate velit esse.",
  ];
  const inclusions = [highlights[0], highlights[1]];
  const exclusions = [highlights[2]];
  const safetyNotes = [highlights[3]];
  return {
    id: crypto.randomUUID(),
    slug,
    title: name,
    category: cat,
    shortDescription: short,
    description: long,
    descriptionHtml: `<p>${long}</p><p>${short}</p>`,
    highlights,
    inclusions,
    exclusions,
    safetyNotes,
    itineraryGroups: [
      { title: "Inizio percorso (lorem)", start: 0 },
      { title: "Tappa centrale (ipsum)", start: 2 },
    ],
    imageUrl: samplePhotos[0].url,
    galleryImages: samplePhotos.slice(1),
    highlightGalleries: highlights.map((_, index) => [samplePhotos[index].url]),
    contentBlocks: [
      { type: "text", heading: "Lorem ipsum", text: long, html: `<p>${long}</p>` },
      {
        type: "split", heading: "Dolor sit amet", text: short, html: `<p>${short}</p>`,
        imageUrl: samplePhotos[1].url, alt: samplePhotos[1].alt,
        caption: "Lorem ipsum dolor sit amet", imagePosition: "right",
      },
    ],
    currency: "EUR",
    basePriceCents: 2500,
    childPriceCents: 1500,
    infantPriceCents: 0,
    adultMinAge: 12,
    childMinAge: 4,
    isFreeTour: false,
    paymentMethods: ["cash"],
    maxGuests: 20,
    minParticipants: 1,
    durationMinutes: 120,
    walkingDifficulty: 2,
    bookingCutoffHours: 2,
    arrivalMinutes: 15,
    cancellationHours: 24,
    refundBands: { fullHours: 24, halfHours: 1, zeroHours: 0 },
    lateRefundPercent: 0,
    reminderHours: 24,
    operatingDays: "Sabato e domenica",
    departureTime: "10:00",
    mapUrl: "https://www.google.com/maps?q=50.087,14.421",
    mapEmbedUrl: "https://www.google.com/maps?q=50.087,14.421&output=embed",
    latitude: 50.087,
    longitude: 14.421,
    slots: [],
    calendarRules: [],
    calendarLog: [],
    closures: [],
    annualClosures: [],
    seasonalOffers: [],
    commissionRules: [],
    commissionPackageWith: [],
    published: false,
    archivedAt: undefined,
    canonicalPath: undefined,
    sourceUrl: undefined,
    sourceUpdatedAt: undefined,
    importedFromWordpress: false,
    operationalReviewRequired: false,
    schedule: undefined,
    meetingPoint: "Punto d’incontro lorem ipsum",
    meetingAddress: "Via Lorem Ipsum 1, 110 00 Praha 1",
    meetingInstructions:
      "La guida indossa un ombrello arancione. Lorem ipsum dolor sit amet, consectetur adipiscing elit.",
    durationLabel: "circa 2 ore (lorem)",
    walkingLabel: "Passo tranquillo",
    fareRequirements:
      "Documento d’identità richiesto per eventuali riduzioni (lorem ipsum).",
    cancellationClause: "",
    guide: "Lorem ipsum",
    language: "Italiano",
    includeLabel: "guida in italiano",
    tourNotes: "",
    showTourNotes: false,
    cardPreview: {
      title: name,
      description: short,
      itinerary: `<ul>${highlights.map((highlight) => `<li>${highlight}</li>`).join("")}</ul>`,
      facts: [
        "Durata esempio: 2 ore",
        "Lingua: Italiano",
        `Categoria: ${cat}`,
      ],
      itineraryLabel: "Itinerario",
      pricesLabel: "Prezzi",
      bookLabel: "Prenota",
      detailsLabel: "Dettagli",
    },
    formattedCopy: {
      shortDescription: `<p>${short}</p>`,
      highlights: highlights.map((item) => `<p>${item}</p>`),
      inclusions: inclusions.map((item) => `<p>${item}</p>`),
      exclusions: exclusions.map((item) => `<p>${item}</p>`),
      safetyNotes: safetyNotes.map((item) => `<p>${item}</p>`),
    },
    seoTitle: `${name} | Free Tour Praga`,
    seoDescription: short.slice(0, 160),
    seoKeywords: [cat, "Praga", "tour", "lorem", "ipsum"],
    rating: 0,
    reviewCount: 0,
  };
}
export function AdminWorkspace() {
  const router = useRouter();
  const path = usePathname().split("/").filter(Boolean);
  const raw = path[1] || "";
  const section = ["prezzi", "sconti"].includes(raw)
    ? "impostazioni"
    : raw === "email"
      ? "pre-tour"
      : raw;
  const detail = path[2];
  const searchParams = useSearchParams();
  const [couponEditor, setCouponEditor] = useState<Coupon | "new" | null>(null);
  const [data, setData] = useState<Data | null>(null),
    [message, setMessage] = useState(""),
    [staffUsers, setStaffUsers] = useState<StaffPublic[] | null>(null),
    [busy, setBusy] = useState(false),
    [search, setSearch] = useState(""),
    [affiliateModal, setAffiliateModal] = useState<"new" | Affiliate | null>(
      null,
    ),
    [contentChrome, setContentChrome] = useState<{
      dirty: number;
      canSave: boolean;
      busy: boolean;
      href: string;
      save: () => void;
      discard: () => void;
    } | null>(null),
    [partnerFrom, setPartnerFrom] = useState(
      () => new Date().toISOString().slice(0, 7) + "-01",
    ),
    [partnerTo, setPartnerTo] = useState(() =>
      new Date().toISOString().slice(0, 10),
    ),
    [partnerDraftId, setPartnerDraftId] = useState(""),
    [overviewFilterSlot, setOverviewFilterSlot] = useState<HTMLDivElement | null>(null),
    [articlesCreateKey, setArticlesCreateKey] = useState(0),
    [mobileMenuOpen, setMobileMenuOpen] = useState(false),
    [adminMobile, setAdminMobile] = useState(false),
    [bookingsFiltersOpen, setBookingsFiltersOpen] = useState(false),
    [expandedBookingSlots, setExpandedBookingSlots] = useState<
      Record<string, boolean>
    >({}),
    [tourCreateOpen, setTourCreateOpen] = useState(false),
    [newTourTitle, setNewTourTitle] = useState(""),
    [newTourBookingCode, setNewTourBookingCode] = useState(""),
    [newTourCategory, setNewTourCategory] = useState(""),
    [newTourCategoryNew, setNewTourCategoryNew] = useState(false),
    [staffComposeOpen, setStaffComposeOpen] = useState(false),
    [supportComposeOpen, setSupportComposeOpen] = useState(false),
    [calendarHistoryOpen, setCalendarHistoryOpen] = useState(false);
  const tourCreateDialog = useRef<HTMLDialogElement>(null);
  const desktopEditorBlocked = adminMobile && desktopEditorSections.has(section);
  const tourFilter = searchParams.get("tour") || "";
  const requestedPeriod = searchParams.get("period") || "";
  const period = ["1", "7", "10", "30", "custom", "all"].includes(requestedPeriod)
    ? requestedPeriod
    : searchParams.has("from") || searchParams.has("to") ? "custom" : "10";
  const today = pragueLocal(new Date().toISOString()).slice(0, 10);
  const rangeEnd = new Date(`${today}T12:00:00Z`);
  rangeEnd.setUTCDate(rangeEnd.getUTCDate() + (Number(period) || 1) - 1);
  const fromDate = period === "custom" ? searchParams.get("from") || "" : period === "all" ? "" : today;
  const toDate = period === "custom"
    ? searchParams.get("to") || ""
    : period === "all" ? "" : rangeEnd.toISOString().slice(0, 10);
  const paymentFilter = searchParams.get("payment") || "";
  const statusFilter = searchParams.get("status") || "";
  const affiliateFilter = searchParams.get("affiliate") || "";

  function setBookingFilters(changes: Record<string, string>) {
    const url = new URL(window.location.href);
    for (const [key, value] of Object.entries(changes)) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    window.history.replaceState(null, "", url);
    setExpandedBookingSlots({});
  }

  useEffect(() => {
    if (section !== "contenuti" || detail === "articoli") setContentChrome(null);
  }, [section, detail]);
  useEffect(() => {
    setMobileMenuOpen(false);
    setExpandedBookingSlots({});
    if (section !== "prenotazioni") setSearch("");
    setBookingsFiltersOpen(section === "prenotazioni" && Boolean(window.location.search));
    setTourCreateOpen(false);
  }, [section, detail]);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 700px)");
    const sync = () => setAdminMobile(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  useEffect(() => {
    const el = tourCreateDialog.current;
    if (!el) return;
    if (desktopEditorBlocked && tourCreateOpen) setTourCreateOpen(false);
    const shouldOpen = tourCreateOpen && !desktopEditorBlocked;
    if (shouldOpen && !el.open) el.showModal();
    if (!shouldOpen && el.open) el.close();
  }, [tourCreateOpen, desktopEditorBlocked]);
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.body.classList.add("admin-mobile-menu-open");
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.classList.remove("admin-mobile-menu-open");
    };
  }, [mobileMenuOpen]);
  const slotsByTour = useMemo(
    () =>
      new Map(
        (data?.tours ?? []).map((tour) => [
          tour.slug,
          new Map(tour.slots.map((slot) => [slot.id, slot])),
        ]),
      ),
    [data],
  );
  const load = useCallback(
    async (signal?: AbortSignal) => {
      const r = await fetch("/api/platform/admin/state?view=workspace", {
        credentials: "same-origin",
        cache: "no-store",
        signal,
        headers: platformJsonHeaders(),
      });
      if (r.status === 401) {
        router.replace("/accesso");
        return;
      }
      const d = await readPlatformJson(r);
      if (!r.ok) throw Error(d.error);
      setData(d);
    },
    [router],
  );
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).catch((e) => {
      if (!controller.signal.aborted) setMessage(e.message);
    });
    return () => controller.abort();
  }, [load]);
  // Aggiorna in background al ritorno sul tab, senza svuotare la UI.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      load().catch(() => {});
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);
  useEffect(() => {
    if (section !== "utenti") return;
    const controller = new AbortController();
    fetch("/api/platform/admin/staff", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (response.status === 401) {
          router.replace("/accesso");
          return;
        }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Caricamento account non riuscito.");
        if (!controller.signal.aborted) setStaffUsers(result.users);
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted) setMessage(error.message);
      });
    return () => controller.abort();
  }, [router, section]);

  async function mutate(route: string, body: unknown, method = "POST") {
    setBusy(true);
    setMessage("");
    try {
      const r = await fetch(`/api/platform/admin/${route}`, {
        method,
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify(body),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok)
        throw Error(
          typeof d.error === "string" && d.error
            ? d.error
            : `Salvataggio non riuscito (${r.status})`,
        );
      if (route === "staff") setStaffUsers(d.users);
      else await load();
      setMessage("Operazione completata.");
      return d;
    } catch (e) {
      const msg =
        e instanceof Error ? e.message : "Connessione non disponibile";
      setMessage(msg);
      return null;
    } finally {
      setBusy(false);
    }
  }
  const booking = section === "prenotazioni" && detail
    ? data?.bookings.find((row) => row.pnr === detail)
    : undefined;
  const bookingPnr = booking?.pnr;
  const bookingRead = booking?.staffRead;
  const readRequests = useRef(new Set<string>());
  const setBookingRead = useCallback(async (pnr: string, read: boolean) => {
    if (readRequests.current.has(pnr)) return;
    readRequests.current.add(pnr);
    try {
      const response = await fetch("/api/platform/admin/booking-read", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pnr, read }),
      });
      if (!response.ok) throw new Error("Impossibile aggiornare lo stato di lettura.");
      setData((current) => current && ({
        ...current,
        bookings: current.bookings.map((item) =>
          item.pnr === pnr ? { ...item, staffRead: read } : item,
        ),
      }));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Impossibile aggiornare lo stato di lettura.");
    } finally {
      readRequests.current.delete(pnr);
    }
  }, []);
  useEffect(() => {
    if (bookingPnr && !bookingRead) void setBookingRead(bookingPnr, true);
  }, [bookingPnr, bookingRead, setBookingRead]);

  const updateInquiry = (id: string, status: string) => mutate("inquiry", { id, status }, "PATCH");
  const removeInquiry = (id: string) => mutate("inquiry", { id }, "DELETE");
  if (!data)
    return (
      <section className="section container-page">
        <p role="status">{message || "Caricamento spazio di gestione…"}</p>
        <Link href="/accesso">Accedi</Link>
      </section>
    );
  const slot = (b: Reservation) => slotsByTour.get(b.tourSlug)?.get(b.slotId);
  const showBookingList = section === "prenotazioni" && !booking && detail !== "nuova";
  const filtered = showBookingList ? data.bookings.filter((b) => {
    const date = fromDate || toDate ? pragueLocal(slot(b)?.startsAt || b.createdAt).slice(0, 10) : "";
    const paymentMatches = paymentFilter === "collected" ? amountPaid(b) > 0
      : paymentFilter === "outstanding" ? b.totalCents > amountPaid(b)
      : !paymentFilter || paymentState(b) === paymentFilter;
    return (!tourFilter || b.tourSlug === tourFilter) &&
      (!fromDate || date >= fromDate) &&
      (!toDate || date <= toDate) &&
      (!statusFilter || (statusFilter === "active" ? b.status !== "cancelled" : bookingState(b.status) === statusFilter)) &&
      paymentMatches &&
      (!affiliateFilter || b.affiliateCode === affiliateFilter) &&
      (!search || [b.name, b.pnr, b.email, b.phone, b.source, b.affiliateCode, b.coupon?.code]
        .join(" ").toLowerCase().includes(search.toLowerCase()));
  }) : [];
  const bookingsSorted = filtered.sort((a, b) => {
    const aStart = slot(a)?.startsAt ?? "";
    const bStart = slot(b)?.startsAt ?? "";
    if (!aStart && !bStart) return 0;
    if (!aStart) return 1;
    if (!bStart) return -1;
    return aStart.localeCompare(bStart);
  });
  const bookingsByDay = (() => {
    const days: {
      date: string;
      services: {
        key: string;
        timeLabel: string;
        tourTitle: string;
        bookings: Reservation[];
        guests: number;
      }[];
    }[] = [];
    const dayIndex = new Map<string, (typeof days)[number]>();
    for (const booking of bookingsSorted) {
      const departure = slot(booking);
      const local = departure ? pragueLocal(departure.startsAt) : "";
      const date = local ? local.slice(0, 10) : "";
      const timeLabel = local ? local.slice(11, 16) : "—";
      const tourTitle =
        data.tours.find((t) => t.slug === booking.tourSlug)?.title ??
        booking.tourSlug;
      const serviceKey = departure?.id
        ? departure.id
        : `${booking.tourSlug}|${timeLabel}`;
      let day = dayIndex.get(date);
      if (!day) {
        day = { date, services: [] };
        dayIndex.set(date, day);
        days.push(day);
      }
      let service = day.services.find((entry) => entry.key === serviceKey);
      if (!service) {
        service = {
          key: serviceKey,
          timeLabel,
          tourTitle,
          bookings: [],
          guests: 0,
        };
        day.services.push(service);
      }
      service.bookings.push(booking);
      service.guests += booking.totalGuests;
    }
    return days;
  })();
  const active = data.bookings.filter(
    (booking) => booking.status !== "cancelled",
  );
  const updateBookingStatus = (
    b: Reservation,
    status: keyof typeof bookingLabels,
  ) => {
    if (status === "cancelled") {
      if (
        !window.confirm(
          `Cancellare la prenotazione ${b.pnr}? I posti verranno liberati.`,
        )
      )
        return;
      void mutate(
        "booking",
        {
          pnr: b.pnr,
          action: "cancel",
          reason: "Cancellazione da elenco prenotazioni",
        },
        "PATCH",
      );
      return;
    }
    void mutate(
      "booking",
      { pnr: b.pnr, action: "update", status },
      "PATCH",
    );
  };
  const updateBookingPayment = (
    b: Reservation,
    paymentStatus: keyof typeof paymentLabels,
    nextPaidCents?: number,
  ) => {
    void mutate(
      "booking",
      {
        pnr: b.pnr,
        action: "update",
        paymentStatus,
        ...(paymentStatus === "partially_paid"
          ? { paidCents: nextPaidCents }
          : {}),
      },
      "PATCH",
    );
  };
  const table = () => (
    <div className="bookings-groups">
      {!bookingsByDay.length && (
        <p className="bookings-groups-empty">Nessuna prenotazione presente.</p>
      )}
      {bookingsByDay.map((day) => {
        const dayKey = day.date || "__none";
        return (
          <section className="bookings-day is-open" key={dayKey}>
            <div className="bookings-day-heading">
              <CalendarDays size={18} aria-hidden />
              <span>{formatBookingDay(day.date)}</span>
            </div>
            <div className="bookings-day-body">
              <table className="bookings-hierarchy-table">
                <thead>
                  <tr>
                    <th className="bookings-col-time">Orario</th>
                    <th>Servizio</th>
                    <th className="bookings-col-meta">Dettaglio</th>
                  </tr>
                </thead>
                <tbody>
                  {day.services.map((service) => {
                    const slotKey = `${dayKey}|${service.key}`;
                    const slotOpen = !!expandedBookingSlots[slotKey];
                    return (
                      <Fragment key={slotKey}>
                        <tr
                          className={`bookings-service-row${slotOpen ? " is-open" : ""}`}
                        >
                          <td className="bookings-col-time">
                            <button
                              type="button"
                              className="bookings-service-toggle"
                              aria-expanded={slotOpen}
                              onClick={() =>
                                setExpandedBookingSlots((prev) => ({
                                  ...prev,
                                  [slotKey]: !prev[slotKey],
                                }))
                              }
                            >
                              <ChevronDown size={16} />
                              <strong>{service.timeLabel}</strong>
                            </button>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="bookings-service-toggle bookings-service-name"
                              aria-expanded={slotOpen}
                              onClick={() =>
                                setExpandedBookingSlots((prev) => ({
                                  ...prev,
                                  [slotKey]: !prev[slotKey],
                                }))
                              }
                            >
                              <span title={service.tourTitle}>
                                {service.tourTitle}
                              </span>
                            </button>
                          </td>
                          <td className="bookings-col-meta">
                            {service.bookings.length} pren. · {service.guests}{" "}
                            part.
                          </td>
                        </tr>
                        {slotOpen && (
                          <tr className="bookings-nested-row">
                            <td colSpan={3}>
                              <div className="bookings-nested">
                                <div className="bookings-mobile-list">
                                  {service.bookings.map((b) => (
                                    <article
                                      className="bookings-mobile-item is-open"
                                      key={b.id}
                                    >
                                      <div className="bookings-mobile-item-head">
                                        <Link
                                          className="bookings-mobile-item-toggle"
                                          href={`/admin/prenotazioni/${b.pnr}`}
                                        >
                                          <span className="bookings-mobile-item-name">
                                            {b.name}
                                          </span>
                                        </Link>
                                        <StatusMenu
                                          value={bookingState(b.status)}
                                          busy={busy}
                                          onChange={(status) =>
                                            updateBookingStatus(b, status)
                                          }
                                        />
                                      </div>
                                      <Link
                                        className="bookings-mobile-item-body"
                                        href={`/admin/prenotazioni/${b.pnr}`}
                                      >
                                        <strong>{b.pnr}</strong>
                                        <p className="text-sm">
                                          {b.totalGuests} partecipanti ·{" "}
                                          {b.source}
                                        </p>
                                        <div className="flex justify-between gap-3">
                                          <strong>
                                            {formatMoney(
                                              b.totalCents,
                                              b.currency,
                                            )}
                                          </strong>
                                          <PaymentMenu
                                            value={paymentState(b)}
                                            currency={b.currency}
                                            totalCents={b.totalCents}
                                            paidCents={amountPaid(b)}
                                            busy={busy}
                                            disabled={b.status === "cancelled"}
                                            onChange={(
                                              paymentStatus,
                                              nextPaidCents,
                                            ) =>
                                              updateBookingPayment(
                                                b,
                                                paymentStatus,
                                                nextPaidCents,
                                              )
                                            }
                                          />
                                        </div>
                                      </Link>
                                    </article>
                                  ))}
                                </div>
                                <div className="table-wrap bookings-desktop-table">
                                  <table className="data-table bookings-table bookings-nested-table">
                                    <thead>
                                      <tr>
                                        <th>Id</th>
                                        <th>Nome</th>
                                        <th>Partecipanti</th>
                                        <th>Canale</th>
                                        <th>Stato</th>
                                        <th>Pagamento</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {service.bookings.map((b) => (
                                        <tr key={b.id}>
                                          <td>
                                            <Link
                                              className="font-bold underline table-cell-line"
                                              href={`/admin/prenotazioni/${b.pnr}`}
                                              title={b.pnr}
                                            >
                                              {b.pnr}
                                            </Link>
                                          </td>
                                          <td>
                                            <span
                                              className="table-cell-line"
                                              title={b.name}
                                            >
                                              {b.name}
                                            </span>
                                            <small
                                              className="table-cell-line"
                                              title={b.email}
                                            >
                                              {b.email}
                                            </small>
                                          </td>
                                          <td>{b.totalGuests}</td>
                                          <td>
                                            <span
                                              className="table-cell-line"
                                              title={b.source}
                                            >
                                              {b.source}
                                            </span>
                                          </td>
                                          <td>
                                            <StatusMenu
                                              value={bookingState(b.status)}
                                              busy={busy}
                                              onChange={(status) =>
                                                updateBookingStatus(b, status)
                                              }
                                            />
                                          </td>
                                          <td>
                                            <PaymentMenu
                                              value={paymentState(b)}
                                              currency={b.currency}
                                              totalCents={b.totalCents}
                                              paidCents={amountPaid(b)}
                                              busy={busy}
                                              disabled={
                                                b.status === "cancelled"
                                              }
                                              onChange={(
                                                paymentStatus,
                                                nextPaidCents,
                                              ) =>
                                                updateBookingPayment(
                                                  b,
                                                  paymentStatus,
                                                  nextPaidCents,
                                                )
                                              }
                                            />
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
  const logout = async () => {
    await fetch("/api/platform/logout", { method: "POST" });
    router.replace("/accesso");
  };
  return (
    <FormatToolProvider>
    <div className="admin-shell">
      <header
        className={`admin-mobile-header${mobileMenuOpen ? " is-open" : ""}`}
      >
        <div className="admin-mobile-header-bar">
          <Link
            href="/admin"
            className="admin-brand"
            onClick={() => setMobileMenuOpen(false)}
          >
            FreeTour<span className="site-brand-accent">Praga</span>
          </Link>
          <button
            type="button"
            className="admin-mobile-menu-toggle"
            aria-label={mobileMenuOpen ? "Chiudi menu" : "Apri menu"}
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((open) => !open)}
          >
            {mobileMenuOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
        {mobileMenuOpen && (
          <div className="admin-mobile-panel">
            <nav className="admin-mobile-nav">
              {phase1Navigation
                .filter(([slug]) => !desktopEditorSections.has(slug))
                .map(([slug, label, Icon]) => (
                  <Link
                    key={slug}
                    href={navHref(slug)}
                    className={navActive(slug, section, detail) ? "active" : ""}
                    aria-current={navActive(slug, section, detail) ? "page" : undefined}
                    onClick={() => setMobileMenuOpen(false)}
                  >
                    <Icon size={18} />
                    {label}
                  </Link>
                ))}
            </nav>
            <div className="admin-mobile-panel-footer">
              <button
                type="button"
                className="admin-sidebar-logout"
                onClick={logout}
              >
                <LogOut size={16} />
                Esci
              </button>
              <button
                type="button"
                className="admin-sidebar-history"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setCalendarHistoryOpen(true);
                }}
              >
                <History size={16} />
                Storico
              </button>
            </div>
          </div>
        )}
      </header>
      <aside className="admin-sidebar">
        <Link href="/admin" className="admin-brand">
          FreeTour<span className="site-brand-accent">Praga</span>
          <small className="mt-2 block text-xs">Spazio di gestione</small>
        </Link>
        <nav className="admin-nav admin-desktop-nav">
          {phase1Navigation.map(([slug, label, Icon]) => (
            <Link
              key={slug}
              href={navHref(slug)}
              className={navActive(slug, section, detail) ? "active" : ""}
              aria-current={navActive(slug, section, detail) ? "page" : undefined}
            >
              <Icon size={18} />
              {label}
            </Link>
          ))}
        </nav>
        <div className="admin-sidebar-footer">
          <Link href="/" className="button-secondary admin-sidebar-site">
            Vai al sito
          </Link>
          <button
            type="button"
            className="admin-sidebar-logout"
            onClick={logout}
          >
            <LogOut size={16} />
            Esci
          </button>
          <button
            type="button"
            className="admin-sidebar-history"
            onClick={() => setCalendarHistoryOpen(true)}
          >
            <History size={16} />
            Storico
          </button>
        </div>
      </aside>
      <div
        className={`admin-main min-w-0${["", "prenotazioni", "coupon", "tour", "calendario", "affiliati", "contenuti", "pre-tour", "richieste", "partner-europa", "utenti", "supporto"].includes(section) ? " admin-compact" : ""}${section === "" ? " admin-overview-page" : ""}${section === "calendario" ? " admin-calendar-page" : ""}${section === "affiliati" ? " admin-affiliates-page" : ""}${section === "prenotazioni" && !detail ? " admin-bookings-page" : ""}${section === "tour" && !detail ? " admin-tours-page" : ""}${section === "contenuti" && detail === "articoli" ? " admin-articles-page" : section === "contenuti" ? " admin-contents-page" : ""}${section === "partner-europa" ? " admin-partners-page" : ""}${section === "pre-tour" ? " admin-email-page" : ""}${section === "richieste" ? " admin-inquiries-page" : ""}${section === "last-minute" ? " admin-last-minute-page" : ""}${section === "coupon" ? " admin-coupons-page" : ""}${section === "impostazioni" ? " admin-settings-page" : ""}${section === "utenti" ? " admin-staff-page" : ""}${section === "supporto" ? " admin-support-page" : ""}`}
      >
        <header
          className={`mb-7 flex items-center justify-between gap-4${adminMobile ? " admin-header-mobile" : " flex-wrap"}${section === "" ? " admin-header-overview" : ""}`}
        >
          <div className="min-w-0">
            <h1 className="display-lg">
              {section === "prenotazioni" && detail && detail !== "nuova" ? (
                <>
                  <Link
                    href="/admin/prenotazioni"
                    className="booking-page-back-title"
                  >
                    <ChevronLeft size={22} />
                    Prenotazioni
                  </Link>
                  <span className="booking-page-title-desktop">
                    Prenotazioni
                  </span>
                </>
              ) : section === "tour" && detail ? (
                <>
                  <Link href="/admin/tour" className="tour-page-back-title">
                    <ChevronLeft size={22} />
                    Tour e orari
                  </Link>
                  <span className="tour-page-title-desktop">Tour e orari</span>
                </>
              ) : section === "contenuti" && detail === "articoli" ? (
                "Articoli"
              ) : (
                navigation.find((n) => n[0] === section)?.[1] || "Gestione"
              )}
            </h1>
          </div>
          <div className="admin-header-actions">
            {!desktopEditorBlocked && section === "contenuti" && detail === "articoli" && (
              <>
                <button
                  type="button"
                  className="articles-header-icon articles-header-save"
                  aria-label="Pubblica articoli"
                  disabled={busy}
                  onClick={() =>
                    (
                      document.getElementById(
                        "articles-editor-form",
                      ) as HTMLFormElement | null
                    )?.requestSubmit()
                  }
                >
                  <Save size={18} />
                </button>
                <button
                  type="button"
                  className="articles-header-icon articles-header-add"
                  aria-label="Nuovo articolo"
                  onClick={() => setArticlesCreateKey((n) => n + 1)}
                >
                  <Plus size={18} />
                </button>
              </>
            )}
            {section === "" && (
              <div
                id="overview-kpi-filters"
                className="overview-kpi-filters"
                ref={setOverviewFilterSlot}
              />
            )}
            {section === "partner-europa" && (
              <>
                <a
                  href={`/api/platform/admin/partners/stats?from=${partnerFrom}&to=${partnerTo}&format=csv`}
                  className="partners-header-icon partners-header-download"
                  aria-label="Esporta CSV"
                >
                  <Download size={18} />
                </a>
                <button
                  type="button"
                  className="partners-header-icon partners-header-add"
                  aria-label="Nuovo partner"
                  onClick={() => setPartnerDraftId(crypto.randomUUID())}
                >
                  <Plus size={18} />
                </button>
              </>
            )}
            {section === "affiliati" && (
              <button
                type="button"
                className="affiliates-header-add"
                aria-label="Nuovo affiliato"
                onClick={() => setAffiliateModal("new")}
              >
                <Plus size={adminMobile ? 20 : 18} />
              </button>
            )}
            {section === "utenti" && adminMobile && (
              <button
                type="button"
                className="staff-header-add"
                aria-label="Crea account"
                onClick={() => setStaffComposeOpen(true)}
              >
                <Plus size={20} />
              </button>
            )}
            {section === "supporto" &&
              (adminMobile ? (
                <button
                  type="button"
                  className="support-header-add"
                  aria-label="Apri ticket"
                  onClick={() => setSupportComposeOpen(true)}
                >
                  <Plus size={20} />
                </button>
              ) : (
                <button
                  type="button"
                  className="button-primary"
                  onClick={() => setSupportComposeOpen(true)}
                >
                  <Plus size={16} />
                  Apri ticket
                </button>
              ))}
            {section === "prenotazioni" && !detail && (
              <>
                <Link
                  href="/admin/prenotazioni/nuova"
                  className="bookings-header-icon bookings-header-add"
                  aria-label="Nuova prenotazione"
                >
                  <Plus size={20} />
                </Link>
                <a
                  href="/api/platform/admin/export"
                  download
                  className="bookings-header-icon bookings-header-download"
                  aria-label="Esporta CSV"
                >
                  <Download size={20} />
                </a>
              </>
            )}
            {!desktopEditorBlocked && section === "tour" && (
              <button
                type="button"
                className="button-primary"
                onClick={() => {
                  setNewTourTitle("Lorem ipsum");
                  {
                    const cats = [
                      ...new Set(
                        data.tours
                          .map((t) => t.category.trim())
                          .filter(Boolean),
                      ),
                    ].sort((a, b) => a.localeCompare(b, "it"));
                    setNewTourCategoryNew(!cats.length);
                    setNewTourCategory(cats[0] || "Nuovi");
                  }
                  setTourCreateOpen(true);
                }}
              >
                <Plus size={16} />
                Crea un tour
              </button>
            )}
            {section === "coupon" && (
              <button type="button" className="button-primary inline-flex items-center gap-2 whitespace-nowrap"
                aria-label="Nuovo coupon" disabled={busy} onClick={() => setCouponEditor("new")}>
                <Plus size={16} aria-hidden /> {adminMobile ? "Nuovo" : "Nuovo coupon"}
              </button>
            )}
            {section === "calendario" && adminMobile && (
              <div
                id="calendar-mv-month-slot"
                className="calendar-mv-month-slot"
              />
            )}
            {section === "calendario" && !adminMobile ? (
              <div className="calendar-dv-header-tools">
                <div
                  id="calendar-dv-history-slot"
                  className="calendar-dv-history-slot"
                />
                <button
                  type="button"
                  onClick={() => load().catch((e) => setMessage(e.message))}
                  className="button-secondary calendar-dv-refresh"
                >
                  <RefreshCw size={16} />
                  Aggiorna
                </button>
              </div>
            ) : (
              section !== "contenuti" &&
              section !== "partner-europa" &&
              section !== "pre-tour" &&
              section !== "richieste" &&
              section !== "utenti" &&
              section !== "supporto" &&
              !adminMobile && (
                <button
                  type="button"
                  onClick={() => load().catch((e) => setMessage(e.message))}
                  className="button-secondary"
                >
                  <RefreshCw size={16} />
                  Aggiorna
                </button>
              )
            )}
            {!desktopEditorBlocked && section === "contenuti" && detail !== "articoli" && contentChrome && (
              <>
                {contentChrome.dirty > 0 && (
                  <button
                    type="button"
                    className="button-secondary"
                    disabled={contentChrome.busy}
                    onClick={() => contentChrome.discard()}
                  >
                    Annulla bozza
                  </button>
                )}
                <button
                  type="button"
                  className="button-primary"
                  disabled={!contentChrome.canSave}
                  onClick={() => contentChrome.save()}
                >
                  {contentChrome.busy
                    ? "Salvataggio…"
                    : `Salva${contentChrome.dirty ? ` (${contentChrome.dirty})` : ""}`}
                </button>
                <a
                  className="button-secondary"
                  href={contentChrome.href}
                  target="_blank"
                  rel="noreferrer"
                >
                  Apri ↗
                </a>
              </>
            )}
          </div>
        </header>
        {message && <AdminNotice key={message} message={message} />}
        <div className="admin-stage">
          {desktopEditorBlocked ? (
            <div className="card p-6">
              <p className="body-md mb-4">
                La modifica di tour, articoli e sito è disponibile solo da desktop.
              </p>
              <Link href="/admin" className="button-secondary">
                Torna alla panoramica
              </Link>
            </div>
          ) : PHASE2_OR_EXTRA_SECTIONS.has(section) ? (
            <div className="card p-6">
              <h2 className="display-md mb-3">Disponibile dalla Fase 2</h2>
              <p className="body-md">
                Questa area non rientra nel perimetro della Fase 1 (Sito Base
                Indipendente). Il codice resta nel sistema e potrà essere
                riattivato con la Fase 2 opzionale.
              </p>
              <Link href="/admin" className="button-secondary mt-6">
                Torna alla panoramica
              </Link>
            </div>
          ) : (
            <>
              {section === "" && (
                <AdminOverview
                  data={data}
                  busy={busy}
                  filterSlot={overviewFilterSlot}
                  updateInquiry={updateInquiry}
                  removeInquiry={removeInquiry}
                  markBookingUnread={(pnr) => setBookingRead(pnr, false)}
                  updateBookingStatus={(pnr, status) =>
                    mutate("booking", { pnr, action: "update", status }, "PATCH")
                  }
                />
              )}
              {section === "prenotazioni" &&
                (detail === "nuova" ? (
                  <ManualBooking
                    tours={data.tours.filter((t) => t.published && !t.archivedAt)}
                    busy={busy}
                    save={(input) => mutate("manual", input)}
                  />
                ) : booking ? (
                  <BookingDetail
                    key={booking.pnr}
                    booking={booking}
                    customerBookings={data.bookings.flatMap((entry) => {
                      const departure = slot(entry);
                      const sameEmail = entry.email.trim() && entry.email.trim().toLowerCase() === booking.email.trim().toLowerCase();
                      const samePhone = entry.phone.trim() && entry.phone.replace(/[^+\d]/g, "") === booking.phone.replace(/[^+\d]/g, "");
                      if (!departure || entry.pnr === booking.pnr || (!sameEmail && !samePhone)) return [];
                      return [{ pnr: entry.pnr, title: data.tours.find((tour) => tour.slug === entry.tourSlug)?.title ?? entry.tourSlug, startsAt: departure.startsAt, status: entry.status, booking: entry }];
                    })}
                    tour={data.tours.find((t) => t.slug === booking.tourSlug)!}
                    busy={busy}
                    history={data.audit.filter(
                      (entry) =>
                        entry.booking === booking.pnr ||
                        entry.target === booking.pnr,
                    )}
                    save={(body) => mutate("booking", body, "PATCH")}
                  />
                ) : (
                  <div className="bookings-workspace">
                    <details
                      className="bookings-filters card mb-3"
                      open={!adminMobile || bookingsFiltersOpen}
                      onToggle={(e) => {
                        if (adminMobile)
                          setBookingsFiltersOpen(e.currentTarget.open);
                      }}
                    >
                      <summary className="bookings-filters-summary">
                        <span>
                          {bookingsFiltersOpen ? "Chiudi filtri" : "Apri filtri"}
                        </span>
                        <ChevronDown size={16} />
                      </summary>
                      <div className="bookings-filters-body grid gap-2 px-3 pt-3 md:grid-cols-2 xl:grid-cols-5">
                        <Field
                          label="Cerca nome, PNR, email"
                          value={search}
                          onChange={setSearch}
                        />
                        <label>
                          Tour
                          <select
                            className="text-input"
                            value={tourFilter}
                            onChange={(e) => setBookingFilters({ tour: e.target.value })}
                          >
                            <option value="">Tutti i tour</option>
                            {data.tours.map((t) => (
                              <option key={t.id} value={t.slug}>
                                {t.title}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Affiliato
                          <select
                            className="text-input"
                            value={affiliateFilter}
                            onChange={(e) => setBookingFilters({ affiliate: e.target.value })}
                          >
                            <option value="">Tutti gli affiliati</option>
                            {data.affiliates.map((a) => (
                              <option key={a.code} value={a.code}>
                                {a.name} ({a.code})
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Stato prenotazione
                          <select className="text-input" value={statusFilter} onChange={(event) => {
                            setBookingFilters({ status: event.target.value });
                          }}>
                            <option value="">Tutti gli stati</option>
                            <option value="active">Attive</option>
                            {Object.entries(bookingLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                          </select>
                        </label>
                        <label>
                          Stato pagamento
                          <select className="text-input" value={paymentFilter} onChange={(event) => {
                            setBookingFilters({ payment: event.target.value });
                          }}>
                            <option value="">Tutti gli stati</option>
                            <option value="collected">Incassato (anche parziale)</option>
                            <option value="outstanding">Da incassare</option>
                            {Object.entries(paymentLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                          </select>
                        </label>
                      </div>
                      <div className="bookings-date-range flex flex-wrap items-end gap-2 px-3 pt-2 pb-3">
                        <label className="grid gap-1 text-sm">
                          Periodo delle partenze
                          <select
                            className="text-input"
                            value={period}
                            onChange={(event) => setBookingFilters({ period: event.target.value, from: "", to: "" })}
                          >
                            <option value="10">Prossimi 10 giorni</option>
                            <option value="1">Oggi</option>
                            <option value="7">Prossimi 7 giorni</option>
                            <option value="30">Prossimi 30 giorni</option>
                            <option value="custom">Intervallo di date</option>
                            <option value="all">Tutte le date</option>
                          </select>
                        </label>
                        {period === "custom" && <>
                          <Field label="Dal" type="date" value={fromDate} onChange={(from) => setBookingFilters({ period, from })} />
                          <Field label="Al" type="date" value={toDate} onChange={(to) => setBookingFilters({ period, to })} />
                        </>}
                        <div className="bookings-date-range-actions">
                          <Link
                            className="button-primary"
                            href="/admin/prenotazioni/nuova"
                          >
                            <Plus size={16} />
                            Nuova prenotazione
                          </Link>
                          <a
                            className="button-secondary"
                            href="/api/platform/admin/export"
                            download
                          >
                            Esporta CSV
                          </a>
                        </div>
                      </div>
                    </details>
                    {table()}
                    <BookingSales bookings={filtered} />
                  </div>
                ))}
              {section === "tour" &&
                (detail ? (
                  <TourEditor
                    key={detail}
                    tour={
                      data.tours.find((t) => t.slug === detail) ||
                      blankTour(
                        "Nuovo tour",
                        "Nuovi",
                        uniqueTourSlug("nuovo-tour", data.tours),
                      )
                    }
                    availableTours={data.tours.filter((t) => !t.archivedAt)}
                    defaults={data.settings}
                    categories={[
                      ...new Set(
                        data.tours
                          .map((t) => t.category.trim())
                          .filter(Boolean),
                      ),
                    ].sort((a, b) => a.localeCompare(b, "it"))}
                    busy={busy}
                    save={async (t) => {
                      const result = await mutate("tour", { ...t, slots: undefined }, "PUT");
                      if (
                        result &&
                        !data.tours.some((existing) => existing.id === t.id)
                      )
                        router.push(`/admin/tour/${t.slug}`);
                      return result;
                    }}
                  />
                ) : (
                  <AdminTourList tours={data.tours} busy={busy} update={(body, method) => mutate("tour", body, method)} />
                ))}
              {section === "calendario" && (
                <OperationalCalendar
                  key={searchParams.get("tour") || "all"}
                  refresh={load}
                  tours={data.tours.filter((t) => !t.archivedAt)}
                  notices={data.notices}
                  initialTourId={
                    (() => {
                      const q = searchParams.get("tour");
                      if (!q) return undefined;
                      return data.tours.find(
                        (t) => t.slug === q || t.id === q,
                      )?.id;
                    })()
                  }
                  busy={busy}
                  save={async (body) => {
                    const result = await mutate("calendar/operation", body);
                    if (!result)
                      throw Error(
                        "Modifica non salvata: controlla il messaggio del gestionale",
                      );
                    return result;
                  }}
                  saveClosure={async (body) => {
                    const result = await mutate("calendar/closure", body);
                    if (!result)
                      throw Error(
                        "Modifica non salvata: controlla il messaggio del gestionale",
                      );
                    return result;
                  }}
                  saveAnnual={async (body) => {
                    const result = await mutate(
                      "calendar/annual-closure",
                      body,
                    );
                    if (!result)
                      throw Error(
                        "Modifica non salvata: controlla il messaggio del gestionale",
                      );
                    return result;
                  }}
                />
              )}
              {section === "partner-europa" && (
                <PartnersManager
                  data={data}
                  busy={busy}
                  mutate={mutate}
                  from={partnerFrom}
                  to={partnerTo}
                  onFromChange={setPartnerFrom}
                  onToChange={setPartnerTo}
                  newDraftId={partnerDraftId}
                  onDraftClosed={(id) =>
                    setPartnerDraftId((current) => current === id ? "" : current)
                  }
                />
              )}

              {section === "impostazioni" && (
                <SettingsEditor
                  key={JSON.stringify(data.settings)}
                  settings={data.settings}
                  busy={busy}
                  save={(s) => mutate("settings", s, "PUT")}
                />
              )}
              {section === "last-minute" && (
                <LastMinutePromotions
                  rules={getLastMinuteRules(data)}
                  tours={data.tours}
                  busy={busy}
                  save={(rule, editing) => mutate("last-minute", rule, editing ? "PATCH" : "PUT")}
                  remove={(id) => mutate("last-minute", { id }, "DELETE")}
                />
              )}
              {section === "coupon" && (
                <CouponsSection
                  editor={couponEditor}
                  onEditorChange={setCouponEditor}
                  coupons={data.coupons ?? []}
                  uses={data.couponUses ?? {}}
                  busy={busy}
                  save={(coupon, editing) => mutate("coupons", coupon, editing ? "PATCH" : "PUT")}
                  remove={(id) => mutate("coupons", { id }, "DELETE")}
                />
              )}
              {section === "affiliati" && (
                <AffiliatesSection
                  busy={busy}
                  tours={data.tours}
                  affiliates={data.affiliates}
                  affiliateTypes={data.affiliateTypes}
                  bookings={data.bookings}
                  modal={affiliateModal}
                  onModalChange={setAffiliateModal}
                  save={(a) => mutate("affiliate", a, "PUT")}
                  pay={(code) => mutate("commissions/pay", { code })}
                  toggleActive={(a) =>
                    mutate("affiliate", { ...a, active: !a.active }, "PUT")
                  }
                />
              )}
              {section === "canali" && (
                <>
                  <OtaImport busy={busy} save={(b) => mutate("ota", b)} />
                  <div className="mt-7 grid gap-5">
                    {data.ota
                      .slice()
                      .reverse()
                      .map((m) => (
                        <article className="card p-6" key={m.id}>
                          <div className="flex flex-wrap justify-between">
                            <h2 className="font-bold">
                              {m.provider} · {m.reference}
                            </h2>
                            <Chip value={m.status} />
                          </div>
                          <p className="mt-3 text-sm">{m.error}</p>
                          <details className="my-4">
                            <summary>Email originale</summary>
                            <pre className="mt-3 whitespace-pre-wrap break-words text-xs">
                              {m.raw}
                            </pre>
                          </details>
                          {m.status === "review" && !m.pnr && (
                            <ManualBooking
                              tours={data.tours.filter((t) => t.published && !t.archivedAt)}
                              busy={busy}
                              save={(booking) =>
                                mutate("ota/approve", { id: m.id, booking })
                              }
                            />
                          )}
                          {m.status === "review" && (
                            <button
                              className="button-secondary"
                              disabled={busy}
                              onClick={() => mutate("ota/close", { id: m.id })}
                            >
                              Chiudi revisione
                            </button>
                          )}
                          {m.pnr && (
                            <Link
                              className="underline"
                              href={`/admin/prenotazioni/${m.pnr}`}
                            >
                              {m.pnr}
                            </Link>
                          )}
                        </article>
                      ))}
                  </div>
                </>
              )}
              {section === "pre-tour" && (
                <AdminEmailCenter
                  settings={data.settings}
                  jobs={data.jobs}
                  busy={busy}
                  save={(settings) => mutate("settings", settings, "PUT")}
                  runQueue={() => mutate("jobs/run", {})}
                  retry={(id) => mutate("jobs/retry", { id })}
                />
              )}
              {section === "contenuti" && (
                <ContentWorkspace
                  partners={data.partners}
                  saveVisual={async (body) => {
                    const result = await mutate("visual-content", body);
                    if (!result) {
                      throw new Error(
                        "Salvataggio non riuscito. La bozza è conservata.",
                      );
                    }
                    return result;
                  }}
                  content={data.siteContent}
                  tours={data.tours.filter((t) => t.published)}
                  pages={data.pages}
                  detail={detail}
                  busy={busy}
                  saveSite={(content) => mutate("site-content", content, "PUT")}
                  savePage={(body) => mutate("page", body, "PUT")}
                  onChromeChange={setContentChrome}
                  articlesCreateSignal={articlesCreateKey}
                  onArticleCreated={() => setArticlesCreateKey(0)}
                />
              )}
              {section === "utenti" && (staffUsers ? (
                <StaffAccounts
                  users={staffUsers}
                  busy={busy}
                  save={(body, method) => mutate("staff", body, method)}
                  composeOpen={staffComposeOpen}
                  onComposeChange={setStaffComposeOpen}
                />
              ) : <p role="status">Caricamento account staff…</p>)}
              {section === "supporto" && (
                <SupportTickets
                  tickets={data.tickets ?? []}
                  busy={busy}
                  save={(body, method) => mutate("tickets", body, method)}
                  composeOpen={supportComposeOpen}
                  onComposeChange={setSupportComposeOpen}
                />
              )}
              {section === "richieste" && (
                <InquiriesManager
                  inquiries={data.inquiries}
                  busy={busy}
                  update={updateInquiry}
                  remove={removeInquiry}
                />
              )}
              {section === "report" && (
                <>
                  <div className="grid gap-5 md:grid-cols-2">
                    {["site", "civitatis", "getyourguide", "manual"].map(
                      (source) => {
                        const rows = active.filter((b) =>
                          b.source.startsWith(source),
                        );
                        return (
                          <div className="card p-6" key={source}>
                            <h2 className="display-md">{source}</h2>
                            <p className="my-3">
                              {rows.length} prenotazioni ·{" "}
                              {formatMoney(
                                rows.reduce((s, b) => s + b.totalCents, 0),
                              )}
                            </p>
                            <p className="text-sm">
                              Partecipanti:{" "}
                              {rows.reduce((s, b) => s + b.totalGuests, 0)}
                            </p>
                          </div>
                        );
                      },
                    )}
                    <div className="card p-6">
                      <h2 className="display-md">Qualità operativa</h2>
                      <p className="mt-4">
                        Cancellazioni:{" "}
                        {
                          data.bookings.filter((b) => b.status === "cancelled")
                            .length
                        }
                      </p>
                      <p>
                        Assenti:{" "}
                        {
                          data.bookings.filter((b) => b.status === "no_show")
                            .length
                        }
                      </p>
                      <p>
                        Commissioni non liquidate:{" "}
                        {formatMoney(
                          active
                            .filter((b) => !b.commissionPaid)
                            .reduce((s, b) => s + b.commissionCents, 0),
                        )}
                      </p>
                    </div>
                  </div>
                  <a
                    className="button-secondary mt-6"
                    href="/api/platform/admin/export"
                    download
                  >
                    Scarica dati prenotazioni
                  </a>
                </>
              )}
              {section === "audit" && (
                <div className="card p-6">
                  <h2 className="display-md mb-5">Storico delle operazioni</h2>
                  {data.audit.map((a) => (
                    <p className="border-b py-3 text-sm" key={a.id}>
                      {time(a.at)} · {a.actor} · {a.action} · {a.target}
                    </p>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
      <dialog
        ref={tourCreateDialog}
        className="tour-create-modal"
        onClose={() => setTourCreateOpen(false)}
        onCancel={(e) => {
          e.preventDefault();
          setTourCreateOpen(false);
        }}
      >
        <form
          className="tour-create-modal-form"
          onSubmit={async (e) => {
            e.preventDefault();
            const title = newTourTitle.trim();
            if (!title) return;
            const slug = uniqueTourSlug(
              slugifyTourTitle(title),
              data.tours,
            );
            const tour = blankTour(
              title,
              newTourCategory || "Nuovi",
              slug,
            );
            tour.bookingCode = newTourBookingCode;
            const result = await mutate("tour", tour, "PUT");
            if (result) {
              setTourCreateOpen(false);
              setNewTourTitle("");
              setNewTourBookingCode("");
              setNewTourCategory("");
              setNewTourCategoryNew(false);
              router.push(`/admin/tour/${tour.slug}`);
            }
          }}
        >
          <div className="tour-create-modal-head">
            <h2>Nuovo tour</h2>
            <button
              type="button"
              className="admin-modal-close"
              disabled={busy}
              aria-label="Chiudi"
              onClick={() => setTourCreateOpen(false)}
            >
              <X size={18} />
            </button>
          </div>
          <label>
            Titolo
            <input
              className="text-input"
              value={newTourTitle}
              onChange={(e) => setNewTourTitle(e.target.value)}
              placeholder="Es. Tour del Castello"
              required
              autoFocus
            />
          </label>
          <label>
            Sigla prenotazioni (due lettere)
            <input className="text-input" value={newTourBookingCode} maxLength={2} pattern="[A-Z]{2}" placeholder="Es. FT" required
              onChange={(event) => setNewTourBookingCode(event.target.value.toUpperCase().replace(/[^A-Z]/g, ""))} />
          </label>
          <label>
            Categoria
            <select
              className="text-input"
              value={newTourCategoryNew ? "__new__" : newTourCategory}
              onChange={(e) => {
                if (e.target.value === "__new__") {
                  setNewTourCategoryNew(true);
                  setNewTourCategory("");
                  return;
                }
                setNewTourCategoryNew(false);
                setNewTourCategory(e.target.value);
              }}
              required
            >
              {[
                ...new Set(
                  data.tours.map((t) => t.category.trim()).filter(Boolean),
                ),
              ]
                .sort((a, b) => a.localeCompare(b, "it"))
                .map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              <option value="__new__">+ Nuova categoria…</option>
            </select>
          </label>
          {newTourCategoryNew && (
            <label className="tour-create-category-new">
              Nome nuova categoria
              <input
                className="text-input"
                value={newTourCategory}
                onChange={(e) => setNewTourCategory(e.target.value)}
                placeholder="Es. Gli essenziali"
                required
              />
            </label>
          )}
          <button
            type="submit"
            className="button-primary tour-create-submit"
            disabled={
              busy || !newTourTitle.trim() || !newTourCategory.trim()
            }
          >
            Crea bozza
          </button>
        </form>
      </dialog>
      <ChangeHistory
        entries={data.audit}
        open={calendarHistoryOpen}
        onClose={() => setCalendarHistoryOpen(false)}
        title="Storico modifiche"
      />
    </div>
    </FormatToolProvider>
  );
}
function ManualBooking({
  tours,
  busy,
  save,
}: {
  tours: CatalogTour[];
  busy: boolean;
  save: (v: unknown) => Promise<unknown>;
}) {
  const [tour, setTour] = useState(tours[0]?.slug || "");
  const [now] = useState(() => Date.now());
  const [message, setMessage] = useState("");
  const [notes, setNotes] = useState({ html: "", text: "" });
  const [termsAccepted, setTermsAccepted] = useState(false);
  const selected = tours.find((t) => t.slug === tour);
  return (
    <form
      className="card manual-booking grid gap-4 p-6"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!termsAccepted) return;
        const f = new FormData(e.currentTarget);
        const participants = selected?.priceCategories?.length
          ? categoriesFor(selected).map((category) => ({ categoryId: category.id, quantity: Number(f.get(`category:${category.id}`)) }))
          : undefined;
        const guests = participants?.reduce((total, entry) => total + entry.quantity, 0) ??
          Number(f.get("adults")) + Number(f.get("children")) + Number(f.get("infants"));
        const contribution = selected
          ? minimumContribution(selected, guests, participants)
          : 0;
        if (contribution && !f.get("minimumContribution")) {
          setMessage(`Conferma che il cliente ha accettato l’offerta di ${formatMoney(contribution)} a persona.`);
          return;
        }
        const r = await save({
          name: f.get("name"),
          email: f.get("email"),
          phone: f.get("phone"),
          items: [
            {
              tourSlug: tour,
              slotId: f.get("slotId"),
              participants,
              acceptedMinimumContributionCents: contribution || undefined,
              adults: Number(f.get("adults")),
              children: Number(f.get("children")),
              infants: Number(f.get("infants")),
            },
          ],
          paymentMethod: "cash",
          notes: notes.text,
          notesHtml: notes.html || undefined,
          affiliateCode: "",
          termsAccepted: true,
          whatsappConsent: false,
        });
        if (r) {
          setMessage("Prenotazione registrata.");
          setTermsAccepted(false);
        }
      }}
    >
      <h2 className="display-md">Inserimento prenotazione</h2>
      <div className="form-grid manual-booking-grid">
        <label>
          Tour
          <select
            className="text-input"
            value={tour}
            onChange={(e) => setTour(e.target.value)}
          >
            {tours.map((t) => (
              <option key={t.id} value={t.slug}>
                {t.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          Partenza
          <select name="slotId" required className="text-input">
            {selected?.slots
              .filter((s) => new Date(s.startsAt).getTime() > now)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {time(s.startsAt)} · {s.capacity - s.reserved} posti
                </option>
              ))}
          </select>
        </label>
      </div>
      <div className="form-grid manual-contact-grid">
        {[
          ["Nome cliente", "name", "text"],
          ["Email", "email", "email"],
          ["Telefono internazionale", "phone", "tel"],
          ["Adulti", "adults", "number"],
          ["Bambini", "children", "number"],
          ["Infanti", "infants", "number"],
        ]
          .filter(
            ([, name]) =>
              !selected?.priceCategories?.length ||
              !["adults", "children", "infants"].includes(name),
          )
          .map(([label, name, type]) => (
            <label key={name}>
              {label}
              <input
                name={name}
                type={type}
                required
                className="text-input"
                min={name === "adults" ? 1 : 0}
                defaultValue={
                  type === "number" ? (name === "adults" ? 1 : 0) : undefined
                }
              />
            </label>
          ))}
      </div>
      {selected?.priceCategories?.length && (
        <div className="form-grid">
          {categoriesFor(selected).map((c, i) => (
            <label key={`${selected.id}:${c.id}`}>
              {c.label} · {formatMoney(c.priceCents, selected.currency)}
              <input
                type="number"
                name={`category:${c.id}`}
                min={0}
                max={selected.maxGuests}
                required
                defaultValue={i === 0 ? 1 : 0}
                className="text-input"
              />
            </label>
          ))}
        </div>
      )}
      <RichTextEditor
        label="Note"
        html={notes.html}
        text={notes.text}
        onChange={(html, text) => setNotes({ html, text })}
      />
      <button
        disabled={busy || !termsAccepted}
        className="button-primary manual-booking-submit"
      >
        Registra e invia conferma
      </button>
      <div className="manual-booking-flags">
        {selected && isFreeTour(selected) && (
          <label>
            <input key={selected.id} type="checkbox" name="minimumContribution" />
            <span>
              Il cliente ha accettato l’offerta minima per i gruppi sopra soglia ({formatMoney(selected.freeGroupPriceCents || 1200)} a persona)
            </span>
          </label>
        )}
        <label>
          <input
            type="checkbox"
            checked={termsAccepted}
            onChange={(event) => setTermsAccepted(event.target.checked)}
          />
          <span>Confermo che il cliente ha accettato le condizioni di prenotazione.</span>
        </label>
      </div>
      {message && <AdminNotice key={message} message={message} />}
    </form>
  );
}
/** Cambio indicativo allineato agli equivalenti euro del catalogo (es. 400 CZK → 16 €). */
const CZK_PER_EUR = 25;

function toEurCents(booking: Reservation, cents: number) {
  return (booking.currency ?? "EUR") === "CZK"
    ? Math.round(cents / CZK_PER_EUR)
    : cents;
}

function BookingSales({ bookings }: { bookings: Reservation[] }) {
  const sales = bookings.filter((booking) => booking.status !== "cancelled");
  const vendite = sales.reduce((total, booking) => total + toEurCents(booking, booking.totalCents), 0);
  const incassato = sales.reduce((total, booking) => total + toEurCents(booking, amountPaid(booking)), 0);
  const daIncassare = sales.reduce(
    (total, booking) =>
      total + Math.max(0, toEurCents(booking, booking.totalCents) - toEurCents(booking, amountPaid(booking))),
    0,
  );
  return (
    <details className="booking-sales card">
      <summary>Indicatori di vendita · {bookings.length} prenotazioni filtrate</summary>
      <div className="booking-sales-metrics">
        <p><strong>{sales.length}</strong> attive · <strong>{sales.reduce((sum, booking) => sum + booking.totalGuests, 0)}</strong> partecipanti · <strong>{bookings.length - sales.length}</strong> cancellate</p>
        <dl>
          <div><dt>Vendite (EUR)</dt><dd>{formatMoney(vendite, "EUR")}</dd></div>
          <div><dt>Incassato</dt><dd>{formatMoney(incassato, "EUR")}</dd></div>
          <div><dt>Da incassare</dt><dd>{formatMoney(daIncassare, "EUR")}</dd></div>
        </dl>
      </div>
    </details>
  );
}

type CustomerBooking = {
  pnr: string;
  title: string;
  startsAt: string;
  status: Reservation["status"];
  booking: Reservation;
};

function CustomerBookingRowEditor({
  entry,
  busy,
  save,
  onOpenFull,
}: {
  entry: CustomerBooking;
  busy: boolean;
  save: (b: unknown) => Promise<unknown>;
  onOpenFull: (pnr: string) => void;
}) {
  const r = entry.booking;
  const [status, setStatus] = useState(bookingState(r.status));
  const [requestedMethod, setRequestedMethod] = useState<
    Reservation["requestedPaymentMethod"]
  >(r.requestedPaymentMethod);
  const [payment, setPayment] = useState(paymentState(r));
  const [paidCents, setPaidCents] = useState(amountPaid(r));
  const [manualTotal, setManualTotal] = useState(r.manualTotalCents);

  return (
    <details className="rounded-xl border border-slate-200 bg-white">
      <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm font-medium">
        <div className="grid gap-0.5">
          <strong>{entry.title}</strong>
          <span className="text-xs font-normal text-slate-600">
            {time(entry.startsAt)} · {r.pnr} · {r.totalGuests} partecipanti ·{" "}
            {formatMoney(r.totalCents, r.currency)}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Chip value={bookingState(r.status)} />
          <Chip value={paymentState(r)} label={paymentLabels[paymentState(r)]} />
          <ChevronDown size={15} aria-hidden />
        </div>
      </summary>
      <div className="grid gap-4 border-t border-slate-100 p-4">
        <dl className="booking-price-breakdown">
          <div><dt>Totale da pagare</dt><dd>{formatMoney(r.totalCents, r.currency)}</dd></div>
          <div><dt>Già pagato</dt><dd>{formatMoney(amountPaid(r), r.currency)}</dd></div>
          <div><dt>Residuo</dt><dd>{formatMoney(Math.max(0, r.totalCents - amountPaid(r)), r.currency)}</dd></div>
        </dl>
        {r.status === "cancelled" ? (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className="button-primary"
              disabled={busy}
              onClick={() => void save({ pnr: r.pnr, action: "restore" })}
            >
              Ripristina prenotazione
            </button>
            <button
              type="button"
              className="button-secondary"
              onClick={() => onOpenFull(r.pnr)}
            >
              Apri scheda completa
            </button>
          </div>
        ) : (
          <>
            <div className="form-grid booking-status-row">
              <label>
                Stato prenotazione
                <select
                  className="text-input"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as typeof status)}
                >
                  {Object.entries(bookingLabels)
                    .filter(([k]) => k !== "cancelled")
                    .map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Metodo pagamento richiesto
                <select
                  className="text-input"
                  value={requestedMethod ?? ""}
                  onChange={(e) =>
                    setRequestedMethod(
                      (e.target.value as Reservation["requestedPaymentMethod"]) ||
                        undefined,
                    )
                  }
                >
                  <option value="">Non specificato</option>
                  <option value="office">Richiesta pagamento in ufficio</option>
                  <option value="link">Richiesta pagamento con link</option>
                </select>
              </label>
              <label>
                Stato pagamento
                <select
                  className="text-input"
                  value={payment}
                  onChange={(e) => {
                    const next = e.target.value as typeof payment;
                    setPayment(next);
                    if (next === "pending") setPaidCents(0);
                    else if (
                      (next === "paid_office" || next === "paid_link") &&
                      paidCents === 0
                    ) {
                      setPaidCents(manualTotal ?? r.totalCents);
                    }
                  }}
                >
                  {Object.entries(paymentLabels).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              {payment !== "pending" && (
                <label>
                  Già pagato ({r.currency ?? "EUR"})
                  <PriceInput
                    cents={paidCents}
                    onChange={(v) => setPaidCents(v ?? 0)}
                  />
                </label>
              )}
              <label>
                Prezzo concordato ({r.currency ?? "EUR"})
                <PriceInput
                  optional
                  cents={manualTotal}
                  placeholder={`Auto: ${formatMoney(r.subtotalCents - r.discountCents, r.currency)}`}
                  onChange={setManualTotal}
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                className="button-primary"
                disabled={busy}
                onClick={async () => {
                  const updated = (await save({
                    pnr: r.pnr,
                    action: "update",
                    status,
                    requestedPaymentMethod: requestedMethod ?? null,
                    manualTotalCents: manualTotal ?? null,
                    ...(payment !== paymentState(r) || paidCents !== amountPaid(r)
                      ? { paymentStatus: payment, paidCents }
                      : {}),
                  })) as Reservation | null;
                  if (updated) {
                    setStatus(bookingState(updated.status));
                    setRequestedMethod(updated.requestedPaymentMethod);
                    setPayment(paymentState(updated));
                    setPaidCents(amountPaid(updated));
                    setManualTotal(updated.manualTotalCents);
                  }
                }}
              >
                Salva modifiche
              </button>
              <button
                type="button"
                className="button-secondary"
                onClick={() => onOpenFull(r.pnr)}
              >
                Apri scheda completa
              </button>
            </div>
          </>
        )}
      </div>
    </details>
  );
}

function BookingDetail({
  booking: b,
  customerBookings,
  tour,
  busy,
  save,
  history = [],
}: {
  booking: Reservation;
  customerBookings: CustomerBooking[];
  tour: CatalogTour;
  busy: boolean;
  history?: {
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
  save: (b: unknown) => Promise<unknown>;
}) {
  const router = useRouter();
  const editorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    editorRef.current?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  }, [b.pnr]);
  const [editCustomer, setEditCustomer] = useState(false);
  const [notes, setNotes] = useState(b.notes);
  const [notesHtml, setNotesHtml] = useState(b.notesHtml);
  const [name, setName] = useState(b.name),
    [email, setEmail] = useState(b.email),
    [phone, setPhone] = useState(b.phone);
  const [adults, setAdults] = useState(b.adults),
    [children, setChildren] = useState(b.children),
    [infants, setInfants] = useState(b.infants);
  const [status, setStatus] = useState(bookingState(b.status));
  const [requestedPaymentMethod, setRequestedPaymentMethod] = useState<
    Reservation["requestedPaymentMethod"]
  >(b.requestedPaymentMethod);
  const [payment, setPayment] = useState(paymentState(b));
  const [paidCents, setPaidCents] = useState(amountPaid(b));
  const [manualTotal, setManualTotal] = useState(b.manualTotalCents);
  const [quantities, setQuantities] = useState(() => Object.fromEntries(b.categorySnapshot?.map((category) => [category.id, category.quantity]) ?? []));
  const [bulkPayMethod, setBulkPayMethod] = useState<"paid_office" | "paid_link">("paid_link");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [notify, setNotify] = useState(false);
  const [slotId, setSlot] = useState(b.slotId);
  const [now] = useState(() => Date.now());
  const availableSlots = tour.slots.filter(
    (s) =>
      !s.closed &&
      new Date(s.startsAt).getTime() > now &&
      s.capacity - s.reserved + (s.id === b.slotId ? b.totalGuests : 0) >=
        b.totalGuests,
  );
  const [moveDay, setMoveDay] = useState(() =>
    pragueLocal(
      tour.slots.find((s) => s.id === b.slotId)?.startsAt ||
        new Date().toISOString(),
    ).slice(0, 10),
  );
  const days = [
    ...new Set(availableSlots.map((s) => pragueLocal(s.startsAt).slice(0, 10))),
  ];
  const daySlots = availableSlots.filter(
    (s) => pragueLocal(s.startsAt).slice(0, 10) === moveDay,
  );
  const [reason, setReason] = useState("");
  const [confirmRefund, setConfirmRefund] = useState(false);
  const [actionModal, setActionModal] = useState<"move" | "cancel" | null>(
    null,
  );
  const pnrRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const el = pnrRef.current;
    if (!el) return;
    const fit = () => {
      let size = 18;
      el.style.fontSize = `${size}px`;
      while (size > 11 && el.scrollWidth > el.clientWidth) {
        size -= 0.5;
        el.style.fontSize = `${size}px`;
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [b.pnr]);
  useEffect(() => {
    if (!actionModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setActionModal(null);
    };
    document.addEventListener("keydown", onKey);
    document.body.classList.add("booking-action-modal-open");
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.classList.remove("booking-action-modal-open");
    };
  }, [actionModal]);
  const moveFields = (
    <div className="booking-move-fields">
      <div>
        <span className="admin-field-label">Data</span>
        <SlotDatePicker
          days={days}
          value={days.includes(moveDay) ? moveDay : ""}
          onChange={(day) => {
            setMoveDay(day);
            setSlot(
              availableSlots.find(
                (s) => pragueLocal(s.startsAt).slice(0, 10) === day,
              )?.id || "",
            );
          }}
          triggerClassName="text-input admin-date-trigger"
        />
      </div>
      <label>
        Partenza
        <select
          className="text-input"
          value={daySlots.some((s) => s.id === slotId) ? slotId : ""}
          onChange={(e) => setSlot(e.target.value)}
        >
          <option value="" disabled>
            Scegli orario
          </option>
          {daySlots.map((s) => (
            <option key={s.id} value={s.id}>
              {pragueLocal(s.startsAt).slice(11, 16)} · {s.capacity - s.reserved}{" "}
              posti
            </option>
          ))}
        </select>
      </label>
    </div>
  );
  const cancelFields = (
    <div className="grid gap-4">
      <Text label="Motivo" value={reason} onChange={setReason} />
      <p className="text-sm">
        Si applica la policy di rimborso configurata; i posti vengono liberati.
      </p>
    </div>
  );
  return (
    <div ref={editorRef} className="booking-editor">
      <Link
        href="/admin/prenotazioni"
        className="underline booking-back-desktop"
      >
        ← Prenotazioni
      </Link>
      <div className="card booking-record grid gap-5 p-6">
        <div className="booking-summary">
          <div className="booking-summary-top">
            <div className="booking-summary-titles">
              <div className="booking-summary-name-row">
                <h2 className="display-md booking-customer-name">{b.name}</h2>
                <div className="booking-detail-actions">
                  <button
                    type="button"
                    className="booking-detail-icon"
                    aria-label={
                      editCustomer
                        ? "Chiudi modifica cliente"
                        : "Modifica dati cliente"
                    }
                    aria-expanded={editCustomer}
                    onClick={() => setEditCustomer(!editCustomer)}
                  >
                    <Pencil size={17} />
                  </button>
                  <button
                    type="button"
                    className="booking-detail-icon"
                    aria-label="Storico modifiche"
                    title="Storico modifiche"
                    onClick={() => setHistoryOpen(true)}
                  >
                    <History size={17} />
                  </button>
                  <button
                    type="button"
                    className="booking-detail-icon"
                    aria-label="Sposta orario"
                    disabled={b.status === "cancelled"}
                    onClick={() => setActionModal("move")}
                  >
                    <CalendarClock size={17} />
                  </button>
                  <button
                    type="button"
                    className="booking-detail-icon booking-detail-icon-danger"
                    aria-label="Cancellazione"
                    disabled={b.status === "cancelled"}
                    onClick={() => setActionModal("cancel")}
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
              </div>
              <p className="booking-detail-pnr" ref={pnrRef}>
                {b.pnr}
              </p>
              <h2 className="display-md booking-summary-desktop-title">
                {b.pnr} · {b.name}
              </h2>
            </div>
            <div className="booking-summary-actions">
              <button
                type="button"
                className="button-secondary booking-edit-desktop"
                aria-label={
                  editCustomer
                    ? "Chiudi modifica cliente"
                    : "Modifica dati cliente"
                }
                aria-expanded={editCustomer}
                onClick={() => setEditCustomer(!editCustomer)}
              >
                <Pencil size={15} />
                <span>Modifica</span>
              </button>
              <button
                type="button"
                className="button-secondary booking-history-desktop"
                aria-label="Storico modifiche"
                title="Storico modifiche"
                onClick={() => setHistoryOpen(true)}
              >
                <History size={15} />
              </button>
            </div>
          </div>
          <p>
            {b.email} · {b.phone}
          </p>
          <p>{tour.title} · {b.totalGuests} partecipanti · {b.source}</p>
          {b.minimumContributionCents ? <p>{minimumContributionNote(b.minimumContributionCents)}</p> : null}
          <dl className="booking-price-breakdown">
            <div><dt>Costo</dt><dd>{formatMoney(b.subtotalCents, b.currency)}</dd></div>
            {b.coupon && <div><dt>Coupon</dt><dd>{b.coupon.code} · −{b.coupon.percent}%</dd></div>}
            {b.discountCents > 0 && <div><dt>Costo con sconto (−{formatMoney(b.discountCents, b.currency)})</dt><dd>{formatMoney(b.subtotalCents - b.discountCents, b.currency)}</dd></div>}
            {b.manualTotalCents !== undefined && <div><dt>Prezzo concordato</dt><dd>{formatMoney(b.manualTotalCents, b.currency)}</dd></div>}
            <div><dt>Totale da pagare</dt><dd>{formatMoney(b.totalCents, b.currency)}</dd></div>
            <div><dt>Già pagato</dt><dd>{formatMoney(amountPaid(b), b.currency)}</dd></div>
            <div><dt>{amountPaid(b) > b.totalCents ? "Eccedenza incassata" : "Residuo da pagare"}</dt><dd>{formatMoney(Math.abs(b.totalCents - amountPaid(b)), b.currency)}</dd></div>
          </dl>
          <div className="flex flex-wrap gap-3">
            <Chip value={bookingState(b.status)} />
            <Chip value={paymentState(b)} label={paymentLabels[paymentState(b)]} />
            {b.requestedPaymentMethod && (
              <Chip
                value="pending"
                label={requestedPaymentMethodLabels[b.requestedPaymentMethod]}
              />
            )}
          </div>
          {b.status === "cancelled" && (
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                className="button-primary"
                disabled={busy}
                onClick={async () => {
                  const restored = (await save({
                    pnr: b.pnr,
                    action: "restore",
                  })) as Reservation | null;
                  if (restored) {
                    setStatus(bookingState(restored.status));
                  }
                }}
              >
                Ripristina prenotazione
              </button>
              <span className="text-sm">
                Ripristina manualmente questa prenotazione se è stata cancellata per errore.
              </span>
            </div>
          )}
        </div>
        {editCustomer && (
          <div className="form-grid">
            <Field label="Nome cliente" value={name} onChange={setName} />
            <Field
              label="Email cliente"
              type="email"
              value={email}
              onChange={setEmail}
            />
            <Field
              label="Telefono internazionale"
              value={phone}
              onChange={setPhone}
            />
          </div>
        )}
        <fieldset className="grid gap-3" disabled={b.status === "cancelled"}>
          <legend>Partecipanti</legend>
          <div className="form-grid booking-participants-grid">
            {b.categorySnapshot ? b.categorySnapshot.map((category) => (
              <Field key={category.id} label={category.label} type="number" min={0} max={tour.maxGuests}
                value={quantities[category.id] ?? 0}
                onChange={(value) => setQuantities((current) => ({ ...current, [category.id]: Number(value) }))} />
            )) : (
              <>
                <Field label="Adulti" type="number" min={0} max={tour.maxGuests} value={adults} onChange={(value) => setAdults(Number(value))} />
                <Field label="Bambini" type="number" min={0} max={tour.maxGuests} value={children} onChange={(value) => setChildren(Number(value))} />
                <Field label="Infanti" type="number" min={0} max={tour.maxGuests} value={infants} onChange={(value) => setInfants(Number(value))} />
              </>
            )}
          </div>
          <p className="text-sm">Posti aggiungibili a questa partenza: {Math.max(0, Math.min(tour.maxGuests - b.totalGuests, (tour.slots.find((departure) => departure.id === b.slotId)?.capacity ?? 0) - (tour.slots.find((departure) => departure.id === b.slotId)?.reserved ?? 0)))}</p>
        </fieldset>
        <details className="booking-notes booking-notes-desktop">
          <summary>Note operative{notes ? " · presenti" : ""}</summary>
          <RichTextEditor
            label=""
            text={notes}
            html={notesHtml}
            onChange={(html, plain) => {
              setNotes(plain);
              setNotesHtml(html);
            }}
          />
        </details>
        <label className="booking-notes-mobile grid gap-1 text-sm">
          Note operative
          <textarea
            className="text-input min-h-28"
            value={notes}
            onChange={(e) => {
              setNotes(e.target.value);
              setNotesHtml("");
            }}
          />
        </label>
        <fieldset className="form-grid booking-status-row" disabled={b.status === "cancelled"}>
          <label>
            Stato prenotazione
            <select
              className="text-input"
              value={status}
              onChange={(event) => {
                const next = event.target.value as typeof status;
                if (next === "cancelled") {
                  setActionModal("cancel");
                  return;
                }
                setStatus(next);
              }}
            >
              {Object.entries(bookingLabels).map(([key, label]) => (
                <option key={key} value={key}>{label}</option>
              ))}
            </select>
          </label>
          <label>
            Metodo pagamento richiesto
            <select
              className="text-input"
              aria-label="Metodo pagamento richiesto"
              value={requestedPaymentMethod ?? ""}
              onChange={(event) =>
                setRequestedPaymentMethod(
                  (event.target.value as Reservation["requestedPaymentMethod"]) ||
                    undefined,
                )
              }
            >
              <option value="">Non specificato</option>
              <option value="office">Richiesta pagamento in ufficio</option>
              <option value="link">Richiesta pagamento con link</option>
            </select>
          </label>
          <label>
            Stato pagamento
            <select
              className="text-input"
              value={payment}
              onChange={(event) => {
                const next = event.target.value as typeof payment;
                setPayment(next);
                if (next === "pending") {
                  setPaidCents(0);
                } else if (
                  (next === "paid_office" || next === "paid_link") &&
                  paidCents === 0
                ) {
                  setPaidCents(manualTotal ?? b.totalCents);
                }
              }}
            >
              {Object.entries(paymentLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          {payment !== "pending" && <label>Già pagato ({b.currency ?? "EUR"})
            <PriceInput cents={paidCents} onChange={(value) => setPaidCents(value ?? 0)} />
          </label>}
          <label>Prezzo concordato / Totale ({b.currency ?? "EUR"})
            <PriceInput optional cents={manualTotal} placeholder={`Auto: ${formatMoney(b.subtotalCents - b.discountCents, b.currency)}`} onChange={setManualTotal} />
          </label>
        </fieldset>
        <ChangeHistory
          entries={history}
          open={historyOpen}
          onClose={() => setHistoryOpen(false)}
          title={`Storico · ${b.pnr}`}
        />
        <div className="booking-save-row">
          <button
            className="button-primary booking-save"
            disabled={busy || b.status === "cancelled"}
            onClick={async () => {
              const result = await save({
                pnr: b.pnr, action: "update", notes, notesHtml, status, notify,
                ...(name !== b.name ? { name } : {}),
                ...(email !== b.email ? { email } : {}),
                ...(phone !== b.phone ? { phone } : {}),
                requestedPaymentMethod: requestedPaymentMethod ?? null,
                ...(b.categorySnapshot ? { quantities } : { adults, children, infants }),
                manualTotalCents: manualTotal ?? null,
                ...(payment !== paymentState(b) || paidCents !== amountPaid(b)
                  ? { paymentStatus: payment, paidCents } : {}),
              }) as Reservation | null;
              if (result) {
                setStatus(bookingState(result.status));
                setRequestedPaymentMethod(result.requestedPaymentMethod);
                setPayment(paymentState(result));
                setPaidCents(amountPaid(result));
                setManualTotal(result.manualTotalCents);
                setNotify(false);
              }
            }}
          >
            Salva aggiornamenti
          </button>
          <label className="booking-notify-save flex gap-3">
            <input type="checkbox" checked={notify} onChange={(event) => setNotify(event.target.checked)} />
            <span>Invia l’email «Modifica cliente» al salvataggio</span>
          </label>
        </div>
      </div>
      <aside className="booking-side">
        {b.status === "cancelled" && b.refundStatus === "manual" && (
          <div className="card grid gap-4 p-6">
            <h2 className="display-md">Rimborso da completare</h2>
            <p>
              Importo: {formatMoney(b.refundCents || 0, b.currency)}. Esegui il
              rimborso in contanti o sul portale OTA, poi registralo.
            </p>
            <label className="flex gap-3">
              <input
                type="checkbox"
                checked={confirmRefund}
                onChange={(e) => setConfirmRefund(e.target.checked)}
              />
              Confermo che il rimborso è stato effettivamente eseguito.
            </label>
            <button
              className="button-secondary"
              disabled={busy || !confirmRefund}
              onClick={() =>
                save({
                  pnr: b.pnr,
                  action: "refund-record",
                  confirmRefund: true,
                })
              }
            >
              Registra rimborso effettuato
            </button>
          </div>
        )}
        <div className="card grid gap-4 p-6 booking-side-move">
          <h2 className="display-md">Sposta su un’altra partenza</h2>
          {moveFields}
          <button
            className="button-secondary"
            disabled={
              busy ||
              b.status === "cancelled" ||
              !daySlots.some((s) => s.id === slotId)
            }
            onClick={() => save({ pnr: b.pnr, action: "move", slotId })}
          >
            Sposta e notifica
          </button>
        </div>
        <details className="card p-6 booking-side-cancel">
          <summary>Cancellazione prenotazione</summary>
          <div className="mt-4 grid gap-4">
            {cancelFields}
            <button
              disabled={busy || reason.length < 2 || b.status === "cancelled"}
              className="button-secondary"
              onClick={() => save({ pnr: b.pnr, action: "cancel", reason })}
            >
              Cancella e notifica
            </button>
          </div>
        </details>
      </aside>
      {(() => {
        const allCustomerActiveUnpaid = [
          ...(b.status !== "cancelled" && b.totalCents > 0 && !["paid", "paid_office", "paid_link"].includes(b.paymentStatus) ? [b] : []),
          ...customerBookings
            .map((e) => e.booking)
            .filter((r) => r.status !== "cancelled" && r.totalCents > 0 && !["paid", "paid_office", "paid_link"].includes(r.paymentStatus)),
        ];
        const futureHistory = customerBookings
          .filter((entry) => Date.parse(entry.startsAt) >= now)
          .sort((a, c) => a.startsAt.localeCompare(c.startsAt));
        const pastHistory = customerBookings
          .filter((entry) => Date.parse(entry.startsAt) < now)
          .sort((a, c) => c.startsAt.localeCompare(a.startsAt));
        const openFull = (pnr: string) => {
          router.push(`/admin/prenotazioni/${encodeURIComponent(pnr)}`);
          editorRef.current?.scrollTo({ top: 0, behavior: "smooth" });
          window.scrollTo({ top: 0, behavior: "smooth" });
        };
        return (
          <section
            className="card grid gap-5 p-6"
            style={{ gridColumn: "1 / -1" }}
            aria-label={`Storico prenotazioni di ${b.name}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="display-md">
                Storico prenotazioni di {b.name} ({customerBookings.length})
              </h2>
            </div>
            {(
              [
                ["Future", futureHistory],
                ["Passate", pastHistory],
              ] as const
            ).map(([groupLabel, rows]) => (
              <div key={groupLabel} className="grid gap-2.5">
                <h3 className="text-sm font-bold uppercase tracking-wide text-slate-500">
                  {groupLabel} ({rows.length})
                </h3>
                {rows.length ? (
                  <div className="grid gap-3">
                    {rows.map((entry) => (
                      <CustomerBookingRowEditor
                        key={entry.pnr}
                        entry={entry}
                        busy={busy}
                        save={save}
                        onOpenFull={openFull}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-slate-500">
                    Nessuna prenotazione {groupLabel.toLowerCase()}.
                  </p>
                )}
              </div>
            ))}
            {allCustomerActiveUnpaid.length > 0 && (
              <div className="flex flex-wrap items-end justify-between gap-3 border-t border-slate-200 pt-4">
                <label className="grid gap-1 text-sm">
                  Metodo per pagamento multiplo
                  <select
                    className="text-input"
                    value={bulkPayMethod}
                    onChange={(e) =>
                      setBulkPayMethod(
                        e.target.value as "paid_office" | "paid_link",
                      )
                    }
                  >
                    <option value="paid_link">Pagato con link</option>
                    <option value="paid_office">Pagato in ufficio</option>
                  </select>
                </label>
                <button
                  type="button"
                  className="button-primary"
                  disabled={busy}
                  onClick={() =>
                    void save({
                      pnr: b.pnr,
                      action: "mark-all-paid",
                      pnrs: allCustomerActiveUnpaid.map((r) => r.pnr),
                      paymentStatus: bulkPayMethod,
                    })
                  }
                >
                  Segna tutti i tour come pagati ({allCustomerActiveUnpaid.length})
                </button>
              </div>
            )}
          </section>
        );
      })()}
      {actionModal && (
        <div
          className="booking-action-modal"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActionModal(null);
          }}
        >
          <div
            className="booking-action-modal-panel"
            role="dialog"
            aria-modal="true"
            aria-label={
              actionModal === "move"
                ? "Sposta su un’altra partenza"
                : "Cancellazione prenotazione"
            }
          >
            <div className="booking-action-modal-head">
              <h2 className="display-md">
                {actionModal === "move"
                  ? "Sposta su un’altra partenza"
                  : "Cancellazione prenotazione"}
              </h2>
              <button
                type="button"
                className="admin-modal-close"
                aria-label="Chiudi"
                onClick={() => setActionModal(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="booking-action-modal-body">
              {actionModal === "move" ? moveFields : cancelFields}
            </div>
            <div className="booking-action-modal-foot">
              {actionModal === "move" ? (
                <button
                  className="button-primary booking-action-modal-submit"
                  disabled={
                    busy ||
                    b.status === "cancelled" ||
                    !daySlots.some((s) => s.id === slotId)
                  }
                  onClick={async () => {
                    if (await save({ pnr: b.pnr, action: "move", slotId })) setActionModal(null);
                  }}
                >
                  Sposta e notifica
                </button>
              ) : (
                <button
                  disabled={
                    busy || reason.length < 2 || b.status === "cancelled"
                  }
                  className="button-primary booking-action-modal-submit"
                  onClick={async () => {
                    if (await save({ pnr: b.pnr, action: "cancel", reason })) setActionModal(null);
                  }}
                >
                  Cancella e notifica
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* Conversione usata dal precedente editor della card.
function htmlToPlain(html: string) {
  const parsed = new DOMParser().parseFromString(html || "", "text/html");
  return parsed.body.textContent?.replace(/\s+/g, " ").trim() || "";
}
function htmlToLines(html: string) {
  const parsed = new DOMParser().parseFromString(html || "", "text/html");
  const nodes = [
    ...parsed.body.querySelectorAll("p, li, h1, h2, h3, h4, div"),
  ];
  const lines = (nodes.length ? nodes : [])
    .map((node) => ({
      plain: (node.textContent || "").replace(/\s+/g, " ").trim(),
      html: (node as HTMLElement).outerHTML,
    }))
    .filter((line) => line.plain);
  if (lines.length) return lines;
  const plain = htmlToPlain(html);
  const rich = (html || "").trim();
  return plain
    ? [{ plain, html: rich.includes("<") ? rich : `<p>${plain}</p>` }]
    : [];
}
*/
function TourEditor({
  tour,
  availableTours,
  categories,
  defaults,
  busy,
  save,
}: {
  tour: CatalogTour;
  availableTours: CatalogTour[];
  defaults: Settings;
  categories: string[];
  busy: boolean;
  save: (t: CatalogTour) => Promise<unknown>;
}) {
  const router = useRouter();
  const [tab, setTab] = useState("content");
  const [t, setT] = useState(() => ({
    ...tour,
    cancellationClause: tour.cancellationClause ?? "",
    cancellationHours: tour.cancellationHours ?? defaults.cancellationHours,
    lateRefundPercent: tour.lateRefundPercent ?? defaults.lateRefundPercent,
    galleryImages: tourGalleryImages(tour),
  }));
  // const [galleryUploading, setGalleryUploading] = useState(false);
  const [coverUploading, setCoverUploading] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const persistTour = () => {
    if (busy || coverUploading) return;
    const invalid = formRef.current?.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      "input:invalid, select:invalid, textarea:invalid",
    );
    if (invalid) {
      invalid.reportValidity();
      return;
    }
    const nonCloseRulesChanged = !jsonEqual(
      (t.calendarRules ?? []).filter((r) => r.action !== "close"),
      (tour.calendarRules ?? []).filter((r) => r.action !== "close"),
    );
    void save({
      ...t,
      calendarRules: nonCloseRulesChanged
        ? [
            ...(tour.calendarRules ?? []).filter((r) => r.action !== "close"),
            ...(t.calendarRules ?? []).filter((r) => r.action === "close"),
          ]
        : t.calendarRules,
      closures: t.closures,
      slots: (nonCloseRulesChanged ? tour.slots : t.slots).map((s) => ({
        ...s,
        startsAt: new Date(s.startsAt).toISOString(),
        endsAt: new Date(s.endsAt).toISOString(),
      })),
    });
  };
  const set = (
    key: keyof CatalogTour,
    value:
      | unknown
      | ((prev: CatalogTour[keyof CatalogTour]) => unknown),
  ) =>
    setT((p) => {
      const resolved =
        typeof value === "function"
          ? (value as (prev: CatalogTour[keyof CatalogTour]) => unknown)(
              p[key],
            )
          : value;
      if (
        key === "formattedCopy" &&
        resolved &&
        typeof resolved === "object" &&
        !Array.isArray(resolved)
      ) {
        return {
          ...p,
          formattedCopy: {
            ...(p.formattedCopy || {}),
            ...(resolved as CatalogTour["formattedCopy"]),
          },
        };
      }
      return { ...p, [key]: resolved };
    });
  const tourSettings = {
    tour: t,
    change: set,
    categories,
    busy: busy || coverUploading,
    onUploading: setCoverUploading,
  };
  const hasSavedCalendar = availableTours.some(({ id }) => id === tour.id);
  return (
    <div className="tour-admin-screen">
      <nav className="tour-admin-tabs" aria-label="Sezioni del tour">
        {[
          ["details", "Dati tour"],
          ["content", "Editor visuale"],
          ["card", "Card visuale"],
          ["categories", "Prezzi"],
          ["rules", "Prenotabilità"],
          ["operations", "Orari"],
          ["commissions", "Commissioni"],
          ["settings", "SEO"],
          // ["gallery", "Galleria"],
          ["calendar", "Calendario"],
        ].map(([key, label]) => (
          <button
            type="button"
            key={key}
            aria-pressed={tab === key}
            disabled={coverUploading || (key === "calendar" && !hasSavedCalendar)}
            title={key === "calendar" && !hasSavedCalendar ? "Salva il tour per aprire il calendario" : undefined}
            onClick={() => {
              if (key === "calendar") {
                router.push(
                  `/admin/calendario?tour=${encodeURIComponent(tour.slug)}`,
                );
                return;
              }
              setTab(key);
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      <form
        ref={formRef}
        className="tour-admin-form"
        hidden={false}
        onKeyDown={blockEnterSubmit}
        onInvalidCapture={(event) => {
          const input = event.target as HTMLInputElement;
          const panel =
            input.closest<HTMLElement>("[data-tour-panel]")?.dataset.tourPanel;
          if (panel && panel !== tab) {
            event.preventDefault();
            setTab(panel);
            requestAnimationFrame(() => input.reportValidity());
          }
        }}
        onSubmit={(e) => {
          // Solo il click su «Salva tour e programmazione» persiste: Invio o
          // submit implicito non devono mai scrivere sul database.
          e.preventDefault();
        }}
      >
        <div className="tour-admin-panels">
          <div className="tour-admin-pane" data-tour-panel="card" hidden={tab !== "card"}>
            {/* <TourCardEditor
              tour={t}
              onChange={(preview) =>
                setT((current) => {
                  const next = {
                    ...current,
                    cardPreview: preview,
                  };
                  if (preview.title?.trim()) {
                    const titlePlain = htmlToPlain(preview.title);
                    next.title = titlePlain || preview.title.trim();
                    next.formattedCopy = {
                      ...current.formattedCopy,
                      ...next.formattedCopy,
                      title: preview.title.includes("<")
                        ? preview.title
                        : undefined,
                    };
                  }
                  if (preview.description != null) {
                    const plain = htmlToPlain(preview.description);
                    if (plain) {
                      next.shortDescription = plain;
                      next.description = plain;
                      next.descriptionHtml = preview.description;
                      next.formattedCopy = {
                        ...current.formattedCopy,
                        ...next.formattedCopy,
                        shortDescription: preview.description,
                      };
                      next.seoDescription = plain.slice(0, 160);
                    } else {
                      next.shortDescription = "";
                      next.description = "";
                      next.descriptionHtml = undefined;
                      next.formattedCopy = {
                        ...current.formattedCopy,
                        ...next.formattedCopy,
                        shortDescription: undefined,
                      };
                    }
                  }
                  if (preview.itinerary != null) {
                    const lines = htmlToLines(preview.itinerary);
                    if (lines.length) {
                      next.highlights = lines.map((line) => line.plain);
                      next.formattedCopy = {
                        ...current.formattedCopy,
                        ...next.formattedCopy,
                        highlights: lines.map((line) => line.html),
                      };
                      next.highlightGalleries = lines.map(
                        (_, index) =>
                          current.highlightGalleries?.[index] ?? [],
                      );
                      if (!current.itineraryGroups?.length) {
                        next.itineraryGroups = [
                          { title: "Itinerario", start: 0 },
                        ];
                      }
                    } else {
                      next.highlights = [];
                      next.formattedCopy = {
                        ...current.formattedCopy,
                        ...next.formattedCopy,
                        highlights: [],
                      };
                    }
                  }
                  return next;
                })
              }
            /> */}
            {tab === "card" && <TourVisualEditor
              tour={t} previewTour={tour} variant="card"
              isNew={!availableTours.some((item) => item.id === tour.id)}
              change={set} onUploading={setCoverUploading}
            />}
          </div>
          <div className="tour-admin-pane" data-tour-panel="details" hidden={tab !== "details"}>
            <TourSettingsEditor {...tourSettings} section="details" />
          </div>
          <div className="tour-admin-pane" data-tour-panel="content" hidden={tab !== "content"}>
            <TourSettingsEditor
              {...tourSettings}
              section="content"
              panels={{
                visual: (
                  <TourVisualEditor
                    tour={t}
                    previewTour={tour}
                    isNew={!availableTours.some((item) => item.id === tour.id)}
                    change={set}
                    onUploading={setCoverUploading}
                  />
                ),
              }}
            />
          </div>
          <div className="tour-admin-pane" data-tour-panel="settings" hidden={tab !== "settings"}>
            <TourSettingsEditor {...tourSettings} section="seo" />
          </div>
          <div
            className="tour-admin-pane tour-commercial"
            hidden={!["categories", "rules", "commissions"].includes(tab)}
          >
            <TourCommercialEditor
              tour={t}
              section={
                tab === "rules"
                  ? "rules"
                  : tab === "commissions"
                    ? "commissions"
                    : "categories"
              }
              availableTours={availableTours}
              change={set}
            />
          </div>
          <div
            className="tour-admin-pane"
            data-tour-panel="operations"
            hidden={tab !== "operations"}
          >
            <TourOperationsEditor tour={t} change={set} />
          </div>
          {/* <div
            className="tour-admin-pane"
            data-tour-panel="gallery"
            hidden={tab !== "gallery"}
          >
            <TourSettingsEditor
              {...tourSettings}
              section="media"
              panels={{
                gallery: (
                  <TourGalleryEditor
                    photos={t.galleryImages}
                    disabled={busy || coverUploading}
                    onChange={(photos) => set("galleryImages", photos)}
                    onUploading={setGalleryUploading}
                  />
                ),
              }}
            />
          </div> */}
        </div>
        <div className="tour-admin-save">
          <button
            type="button"
            className="button-primary"
            disabled={
              busy ||
              coverUploading
            }
            onClick={persistTour}
          >
            Salva tour e programmazione
          </button>
        </div>
      </form>
    </div>
  );
}
function SettingsEditor({
  settings,
  busy,
  save,
}: {
  settings: Settings;
  busy: boolean;
  save: (s: Settings) => Promise<unknown>;
}) {
  const [s, setS] = useState(settings);
  const [holdHours, setHoldHours] = useState(() =>
    String(
      Math.max(
        0.5,
        Math.round(((settings.paymentHoldMinutes || 120) / 60) * 10) / 10,
      ),
    ),
  );
  const field = (
    key:
      | "multiTourPercent"
      | "minimumTours"
      | "cancellationHours"
      | "lateRefundPercent"
      | "retentionDays",
    label: string,
  ) => (
    <Field
      key={key}
      label={label}
      type="number"
      value={s[key]}
      onChange={(v) => setS((p) => ({ ...p, [key]: Number(v) }))}
    />
  );
  return (
    <form
      className="card grid gap-6 p-6 settings-rules-form"
      onKeyDown={blockEnterSubmit}
      onSubmit={(e) => {
        e.preventDefault();
        const parsedHours = Number(holdHours);
        const minutes = Number.isFinite(parsedHours)
          ? Math.min(43200, Math.max(5, Math.round(parsedHours * 60)))
          : s.paymentHoldMinutes || 120;
        save({
          ...s,
          paymentHoldMinutes: minutes,
          paymentHoldDisabled: Boolean(s.paymentHoldDisabled),
        });
      }}
    >
      <h2 className="display-md">Regole commerciali</h2>
      <div className="form-grid">
        {field("multiTourPercent", "Sconto multi-tour (%)")}
        {field("minimumTours", "Numero minimo di tour a pagamento diversi")}
        {field("retentionDays", "Conservazione dati (giorni)")}
      </div>
      <div className="form-grid items-end">
        <label className="grid gap-2">
          <span>Ore prima della cancellazione automatica</span>
          <input
            className="text-input"
            type="number"
            step="0.5"
            min={0.5}
            max={720}
            required={!s.paymentHoldDisabled}
            disabled={Boolean(s.paymentHoldDisabled)}
            value={holdHours}
            onChange={(e) => {
              const raw = e.target.value;
              setHoldHours(raw);
              const hours = Number(raw);
              if (Number.isFinite(hours) && hours > 0) {
                setS((p) => ({
                  ...p,
                  paymentHoldMinutes: Math.min(
                    43200,
                    Math.max(5, Math.round(hours * 60)),
                  ),
                }));
              }
            }}
          />
        </label>
        <label className="flex items-center gap-3 text-sm py-2">
          <input
            type="checkbox"
            checked={Boolean(s.paymentHoldDisabled)}
            onChange={(e) =>
              setS((p) => ({ ...p, paymentHoldDisabled: e.target.checked }))
            }
          />
          <span>Disattiva cancellazione automatica</span>
        </label>
      </div>
      <label className="grid gap-2">
        <span>Clausola di cancellazione (globale)</span>
        <textarea
          className="text-input"
          rows={5}
          maxLength={4000}
          required
          value={s.cancellationClause}
          onChange={(e) =>
            setS((p) => ({ ...p, cancellationClause: e.target.value }))
          }
        />
        <span className="text-sm">
          Testo mostrato su schede tour, checkout ed email quando il singolo tour
          non ha una clausola propria.
        </span>
      </label>
      <div className="form-grid">
        {field(
          "cancellationHours",
          "Rimborso integrale (ore di anticipo)",
        )}
        {field(
          "lateRefundPercent",
          "Rimborso dopo il termine (%)",
        )}
      </div>
      <p className="text-sm settings-help-desktop">
        Le ore e la percentuale restano usate solo per calcolo rimborso e
        spostamento. La scadenza WhatsApp vale solo per le prenotazioni ancora
        «Prenotato»: se entro quel tempo non vengono gestite, i
        posti si liberano e parte l’email di prenotazione scaduta. Listino
        last-minute in <Link href="/admin/last-minute">Last minute</Link>. Testi
        email in <Link href="/admin/pre-tour">Email</Link>.
      </p>
      <p className="text-sm settings-help-mobile">
        Ore e percentuale per calcolare il rimborso. WhatsApp sulle prenotazioni nuove: se scadono,
        posti liberi + email. Listino in{" "}
        <Link href="/admin/last-minute">Last minute</Link>, testi in{" "}
        <Link href="/admin/pre-tour">Email</Link>.
      </p>
      <button type="submit" className="button-primary" disabled={busy}>
        Salva regole
      </button>
    </form>
  );
}
const emptyLastMinuteRule: LastMinuteRule = {
  id: "",
  name: "",
  enabled: true,
  hours: 12,
  percent: 0,
  tourIds: [],
};

function lastMinuteStatus(rule: LastMinuteRule, today: string, issue: string) {
  const phase = lastMinutePeriodState(rule, today);
  if (phase === "ended") return { label: "Finita", style: "status-muted" };
  if (phase === "disabled") return { label: "Disattivata", style: "status-muted" };
  if (issue) return { label: "Non applicabile", style: "status-warning" };
  if (phase === "scheduled") return { label: "Programmata", style: "status-warning" };
  return { label: "In corso", style: "status-success" };
}

function LastMinutePromotions({
  rules,
  tours,
  busy,
  save,
  remove,
}: {
  rules: LastMinuteRule[];
  tours: CatalogTour[];
  busy: boolean;
  save: (rule: LastMinuteRule, editing: boolean) => Promise<unknown>;
  remove: (id: string) => Promise<unknown>;
}) {
  const [editingId, setEditingId] = useState("");
  const heading = useRef<HTMLDivElement>(null);
  const editing = rules.find((rule) => rule.id === editingId);
  const today = pragueLocal(new Date().toISOString()).slice(0, 10);
  const tourNames = new Map(tours.map((tour) => [tour.id, tour.title]));
  const formatRange = ({ from, to }: { from: string; to: string }) =>
    `${from.split("-").reverse().join("/")} – ${to.split("-").reverse().join("/")}`;

  return (
    <div className="grid gap-6" ref={heading}>
      <LastMinuteEditor
        key={editing?.id ?? "new"}
        initial={editing}
        tours={tours}
        busy={busy}
        save={async (rule) => {
          const result = await save(rule, Boolean(editing));
          if (result) setEditingId("");
          return result;
        }}
        cancel={() => setEditingId("")}
      />
      <section className="grid gap-3" aria-labelledby="last-minute-rules">
        <h2 className="display-md" id="last-minute-rules">Regole salvate</h2>
        {!rules.length && <p className="text-sm">Nessuna regola last-minute salvata.</p>}
        {rules.map((rule) => {
          const issue = lastMinuteRuleIssue(rule, tours);
          const status = lastMinuteStatus(rule, today, issue);
          return (
            <article key={rule.id} className="card grid gap-3 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold [overflow-wrap:anywhere]">{rule.name}</h3>
                  <span className={`status-chip ${status.style}`}>{status.label}</span>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    className="button-secondary !p-2"
                    aria-label={`Modifica ${rule.name}`}
                    title="Modifica regola"
                    disabled={busy}
                    onClick={() => {
                      setEditingId(rule.id);
                      heading.current?.scrollIntoView({ block: "start" });
                    }}
                  >
                    <Pencil size={16} aria-hidden />
                  </button>
                  <button
                    type="button"
                    className="button-secondary button-danger !p-2"
                    aria-label={`Elimina ${rule.name}`}
                    title="Elimina regola"
                    disabled={busy}
                    onClick={async () => {
                      const result = await remove(rule.id);
                      if (result) setEditingId((current) => current === rule.id ? "" : current);
                    }}
                  >
                    <Trash2 size={16} aria-hidden />
                  </button>
                </div>
              </div>
              <p className="text-sm">
                Sconto del {rule.percent}% · {rule.tourIds.length
                  ? rule.tourIds.map((id) => tourNames.get(id) ?? id).join(", ")
                  : "Tutti i tour"}
              </p>
              {status.label === "Non applicabile" && <p className="text-sm">{issue}</p>}
              {rule.dates ? (
                <div className="grid gap-1 text-sm">
                  <p>Prenotazioni · {formatRange(rule.dates.bookings)}</p>
                  <p>Partenze · {formatRange(rule.dates.departures)}</p>
                </div>
              ) : (
                <p className="text-sm">Entro {rule.hours} ore dalla partenza</p>
              )}
            </article>
          );
        })}
      </section>
    </div>
  );
}

function LastMinuteEditor({
  initial,
  tours,
  busy,
  save,
  cancel,
}: {
  initial?: LastMinuteRule;
  tours: CatalogTour[];
  busy: boolean;
  save: (rule: LastMinuteRule) => Promise<unknown>;
  cancel: () => void;
}) {
  const [draft, setDraft] = useState(initial ?? emptyLastMinuteRule);
  const [allSelected, setAllSelected] = useState(!initial?.tourIds.length);
  const [validationMessage, setValidationMessage] = useState("");
  const listedTours = useMemo(() => tours.slice().sort(tourCodeSort), [tours]);
  const scopeTourIds = listedTours.filter((tour) => !tour.archivedAt && !isFreeTour(tour)).map(({ id }) => id);
  const tourOptions = listedTours
    .filter((tour) => scopeTourIds.includes(tour.id) || draft.tourIds.includes(tour.id))
    .map((tour) => ({
      id: tour.id,
      label: tourFilterLabel(tour),
      title: tour.title,
      issue: lastMinuteTourIssue(tour) || (
        !draft.dates && draft.hours * 3600000 <= bookingLeadMs(tour) ? "Chiusura prenotazioni incompatibile" : ""
      ),
    }));
  for (const id of draft.tourIds.filter((id) => !listedTours.some((tour) => tour.id === id)))
    tourOptions.push({ id, label: id, title: id, issue: "Tour non trovato" });
  const dates = draft.dates;
  const selectedCount = draft.tourIds.length;
  return (
    <form
      className="card grid gap-6 p-6"
      onKeyDown={blockEnterSubmit}
      onChange={() => setValidationMessage("")}
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy || (!allSelected && selectedCount === 0)) return;
        const id = draft.id || crypto.randomUUID();
        const rule = { ...draft, id, tourIds: allSelected ? [] : draft.tourIds };
        const issue = lastMinuteRuleIssue(rule, tours, true);
        if (issue) {
          setValidationMessage(issue);
          return;
        }
        setDraft((current) => ({ ...current, id }));
        const result = await save(rule);
        if (result && !initial) {
          setDraft(emptyLastMinuteRule);
          setAllSelected(true);
        }
      }}
    >
      <h2 className="display-md">{initial ? "Modifica regola last-minute" : "Nuova regola last-minute"}</h2>
      <p className="text-sm">
        Scegli una finestra in ore prima della partenza oppure due intervalli di date.
        La promozione si applica ai tour con offerte last-minute abilitate in Prezzi.
        Se più regole sono valide per la stessa partenza, il checkout applica la percentuale più alta.
      </p>
      <label className="flex items-center gap-3 text-sm">
        <input
          type="checkbox"
          checked={draft.enabled}
          onChange={(e) =>
            setDraft((p) => ({ ...p, enabled: e.target.checked }))
          }
        />
        Attiva tariffa last-minute
      </label>
      <div className="form-grid">
        <Field label="Nome della promozione" value={draft.name}
          onChange={(name) => setDraft((p) => ({ ...p, name }))} />
        <div className="grid gap-1 text-sm">
          <label htmlFor="last-minute-mode">Modalità</label>
          <select id="last-minute-mode" className="text-input" value={dates ? "dates" : "hours"}
            onChange={(e) => {
              const useDates = e.target.value === "dates";
              setDraft((p) => ({
                ...p,
                dates: useDates ? { bookings: { from: "", to: "" }, departures: { from: "", to: "" } } : undefined,
              }));
            }}>
            <option value="hours">Ore prima della partenza</option>
            <option value="dates">Intervalli di date</option>
          </select>
        </div>
      </div>
      {dates && ([
        ["bookings", "Quando si può prenotare con lo sconto"],
        ["departures", "Partenze a cui si applica lo sconto"],
      ] as const).map(([key, label]) => (
        <fieldset key={key} className="form-grid">
          <legend>{label}</legend>
          {(["from", "to"] as const).map((bound) => (
            <Field key={bound} type="date" label={bound === "from" ? "Dal" : "Al"} required
              value={dates[key][bound]}
              min={bound === "to" ? dates[key].from : undefined}
              onChange={(value) => setDraft((p) => ({
                ...p,
                dates: { ...dates, [key]: { ...dates[key], [bound]: value } },
              }))} />
          ))}
        </fieldset>
      ))}
      <fieldset className="calendar-program-tours">
        <legend>
          Tour coinvolti ·{" "}
          {allSelected
            ? "tutti"
            : selectedCount === 1
              ? "1 selezionato"
              : `${selectedCount} selezionati`}
        </legend>
        <div className="calendar-program-tour-list">
          <label>
            <input
              type="checkbox"
              checked={allSelected}
              onChange={(e) => {
                setAllSelected(e.target.checked);
                setDraft((p) => ({ ...p, tourIds: [] }));
              }}
            />
            <span>Tutti i tour</span>
          </label>
          {tourOptions.map((tour) => {
            const checked = allSelected || draft.tourIds.includes(tour.id);
            return (
              <label key={tour.id}>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => {
                    const isChecked = e.target.checked;
                    setAllSelected(false);
                    setDraft((p) => {
                      const current = allSelected ? scopeTourIds : p.tourIds;
                      return {
                        ...p,
                        tourIds: isChecked ? [...current, tour.id] : current.filter((id) => id !== tour.id),
                      };
                    });
                  }}
                />
                <span title={tour.title}>
                  {tour.label}{tour.issue && ` · ${tour.issue}`}
                </span>
              </label>
            );
          })}
        </div>
        {!allSelected && selectedCount === 0 && (
          <p className="calendar-program-hint">
            Seleziona almeno un tour oppure “Tutti i tour”.
          </p>
        )}
      </fieldset>
      <div className="form-grid">
        {!dates && <Field
          label="Finestra last-minute (ore prima della partenza)"
          type="number"
          min={1}
          max={168}
          value={draft.hours}
          onChange={(v) => setDraft((p) => ({ ...p, hours: Number(v) }))}
        />}
        <Field
          label="Sconto last-minute (%)"
          type="number"
          min={0}
          max={100}
          value={draft.percent}
          onChange={(v) => setDraft((p) => ({ ...p, percent: Number(v) }))}
        />
      </div>
      {validationMessage && <p role="alert" className="text-sm text-red-700">{validationMessage}</p>}
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          className="button-primary"
          disabled={busy || (!allSelected && selectedCount === 0)}
        >
          Salva regola
        </button>
        {initial && (
          <button type="button" className="button-secondary" disabled={busy} onClick={cancel}>
            Annulla
          </button>
        )}
      </div>
    </form>
  );
}
function OtaImport({
  busy,
  save,
}: {
  busy: boolean;
  save: (b: unknown) => Promise<unknown>;
}) {
  return (
    <form
      className="card grid gap-5 p-6"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        save(Object.fromEntries(f));
      }}
    >
      <h2 className="display-md">Importa email OTA</h2>
      <p className="text-sm">
        Le email della casella collegata arrivano automaticamente. Puoi anche
        incollare un messaggio: i formati non riconosciuti restano da verificare
        e non occupano posti.
      </p>
      <label>
        Provider
        <select name="provider" className="text-input">
          <option value="civitatis">Civitatis</option>
          <option value="getyourguide">GetYourGuide</option>
        </select>
      </label>
      <label>
        Riferimento prenotazione provider
        <input className="text-input" name="reference" required minLength={2} />
      </label>
      <label>
        Corpo email
        <textarea
          className="text-input min-h-40"
          name="raw"
          required
          minLength={10}
        />
      </label>
      <button type="submit" className="button-primary" disabled={busy}>
        Analizza e importa
      </button>
    </form>
  );
}
