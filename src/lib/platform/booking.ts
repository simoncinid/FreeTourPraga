import { meetingMap } from "../meeting-map";
import { customerEmailLayout, renderCustomerEmailBody, escapeEmailHtml as escapeHtml } from "./customer-email";
import { paymentMethodsFor } from "../tour-payments";
import { isCommissionPackage } from "./commissions";
import { selectedPrices } from "../participant-pricing";
import { commissionFor } from "./commissions";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { checkoutSchema, publicCheckoutSchema } from "./validation";
import { audit, readState, transaction } from "./store";
import {
  hash,
  HttpError,
  secretToken,
  bookingManagementProof,
  verifyBookingManagementProof,
} from "./security";
import type { EmailTemplates, Job, Order, PlatformState, Reservation } from "./model";
import { contentWhatsapp, siteContent } from "./content";
import { bookingTourCode } from "../tour-code";
import { amountPaid, fullyPaid } from "./booking-states";
import { bestLastMinuteRule, getLastMinuteRules, seasonalDiscountPercent } from "./last-minute";
import { multiTourDiscounts } from "./multi-tour-discount";
import { availableCoupon } from "./coupons";
import { formatMoney } from "../format";
import { site } from "../site";
import { reservationIcs } from "./calendar";
import { bookingAdminRecipients, resolveAffiliate } from "./affiliates-wp";
import { isTourClosed } from "./scheduling";
import { pragueLocal } from "./time";
import {
  bookingLeadMs,
  cancellationNote,
  freeTourNote,
  isFreeTour,
  minimumContribution,
  minimumContributionNote,
  tourPrices,
} from "../tour-rules";
import {
  customerTemplateForKind,
  normalizeSettings,
  renderEmailTemplate,
} from "./email-templates";
import { cf7MailForSlug } from "./cf7-mail-map";
export type CheckoutInput = z.infer<typeof checkoutSchema>;
export function enqueue(
  s: PlatformState,
  job: Omit<Job, "id" | "status" | "attempts">,
) {
  if (!s.jobs.some((j) => j.key === job.key))
    s.jobs.push({ ...job, id: randomUUID(), status: "queued", attempts: 0 });
}
export function noteLowSeats(s: PlatformState, lines: string[]) {
  const fresh = lines.filter(Boolean).slice(0, 20);
  if (!fresh.length) return;
  s.notices ??= [];
  const now = new Date().toISOString();
  for (const text of fresh) {
    if (s.notices.some((notice) => notice.text === text)) continue;
    s.notices.unshift({ id: randomUUID(), text, at: now });
  }
  s.notices = s.notices.slice(0, 80);
  const template = s.settings.emailTemplates.lowSeats;
  const to = template.recipients?.join(",") || bookingAdminRecipients();
  if (!to) return;
  enqueue(s, {
    key: `low-seats:${fresh[0]}`,
    type: "email",
    to,
    from: template.from,
    subject: template.subject,
    text: renderEmailTemplate(template.text, { dettagli: fresh.join("\n") }),
    html: renderEmailTemplate(template.html, { dettagli: fresh.map(escapeHtml).join("<br>") }),
    runAt: now,
  });
}
function lowSeatLine(
  title: string,
  slot: {
    capacity: number;
    reserved: number;
    closed?: boolean;
    startsAt: string;
  },
) {
  if (slot.closed) return "";
  const left = slot.capacity - slot.reserved;
  if (left <= 0 || left > Math.max(2, Math.ceil(slot.capacity * 0.25)))
    return "";
  return `${title}: restano ${left} posti su ${slot.capacity} il ${pragueLocal(slot.startsAt).replace("T", " ").slice(0, 16)}`;
}
export function getReservation(s: PlatformState, pnr: string, token: string) {
  const b = s.bookings.find((b) => b.pnr === pnr);
  if (
    !b ||
    !token ||
    b.tokenHash !== hash(token) ||
    new Date(b.expiresAt).getTime() < Date.now()
  )
    throw new HttpError(404, "Prenotazione non trovata o link scaduto");
  return b;
}
export function slotFor(
  s: PlatformState,
  b: Pick<Reservation, "tourSlug" | "slotId">,
) {
  const tour = s.tours.find((t) => t.slug === b.tourSlug);
  const slot = tour?.slots.find((x) => x.id === b.slotId);
  if (!tour || !slot) throw new HttpError(404, "Partenza non disponibile");
  return { tour, slot };
}
function pragueDateParts(iso: string) {
  const starts = new Date(iso);
  const fecha = new Intl.DateTimeFormat("it-IT", {
    timeZone: "Europe/Prague",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(starts);
  const hora = new Intl.DateTimeFormat("it-IT", {
    timeZone: "Europe/Prague",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(starts);
  return { fecha, hora, when: `${fecha} ${hora}` };
}
function formatTotalPagar(b: Reservation) {
  const currency = b.currency ?? "EUR";
  const formatted = String(Math.round(b.totalCents / 100));
  return `${formatted} ${currency}`;
}
/** Allinea CF7: Cantidad ≈ adulti/fasce paganti, Niños ≈ minori. */
function cantidadNinos(b: Reservation) {
  if (!b.categorySnapshot?.length) {
    return { cantidad: String(b.adults), ninos: String(b.children) };
  }
  let ninos = 0;
  let cantidad = 0;
  for (const c of b.categorySnapshot) {
    if (
      /minori|bambin|niñ|child|kid|infant|ninos/i.test(`${c.id} ${c.label}`)
    ) {
      ninos += c.quantity;
    } else {
      cantidad += c.quantity;
    }
  }
  return { cantidad: String(cantidad), ninos: String(ninos) };
}
export function notification(s: PlatformState, b: Reservation, kind: string) {
  const settings = normalizeSettings(s.settings);
  s.settings = settings;
  const { tour, slot } = slotFor(s, b);
  const contact = siteContent(s.siteContent).globals;
  const { fecha, hora, when } = pragueDateParts(slot.startsAt);
  const cf7 = cf7MailForSlug(tour.slug, tour.title);
  const manageUrl = `${site.url}/gestisci-prenotazione/${b.pnr}/${bookingManagementProof(b.id, b.pnr)}`;
  const order = s.orders.find((item) => item.id === b.orderId);
  const paymentUrl =
    order?.token &&
    b.status !== "cancelled" &&
    b.paymentMethod === "whatsapp" &&
    b.totalCents > amountPaid(b) &&
    Date.parse(order.expiresAt) > Date.now()
      ? `${site.url}/prenotazione/confermata?proof=${encodeURIComponent(order.token)}`
      : "";
  const whatsappText = `Ciao, vorrei modificare o annullare la prenotazione ${b.pnr} per ${tour.title} del ${fecha} alle ${hora}. Nome: ${b.name}.`;
  const whatsappModifica = contact.whatsappNumber
    ? `https://wa.me/${contact.whatsappNumber}?text=${encodeURIComponent(whatsappText)}`
    : "";
  const calendarUrl = `${site.url}/api/calendar/booking/${b.pnr}?manage=${bookingManagementProof(b.id, b.pnr)}`;
  const paymentLine =
    b.status === "cancelled"
      ? b.refundStatus === "succeeded" || b.paymentStatus === "refunded"
        ? "Rimborso effettuato."
        : b.refundCents
          ? "Prenotazione cancellata. Il team gestirà il rimborso previsto."
          : "Prenotazione cancellata: nessun pagamento da effettuare."
      : fullyPaid(b)
        ? "Pagamento ricevuto."
        : amountPaid(b) > 0
          ? `Acconto ricevuto: ${formatMoney(amountPaid(b), b.currency)}. Saldo: ${formatMoney(Math.max(0, b.totalCents - amountPaid(b)), b.currency)}.`
        : b.minimumContributionCents
          ? "Prenotazione senza pagamento online."
        : b.totalCents === 0
          ? "Nessun pagamento richiesto."
          : b.paymentMethod === "ota"
            ? "Pagamento gestito dal provider esterno."
            : b.paymentMethod === "bank_transfer"
              ? `Pagamento tramite bonifico. Causale: ${b.pnr}. ${b.paymentInstructions || ""}`
              : b.paymentMethod === "whatsapp"
                ? "Saldo da concordare su WhatsApp."
                : "Pagamento in contanti sul posto.";
  const affiliate = resolveAffiliate(s, b.affiliateCode, false);
  const afiliado =
    affiliate?.wpId != null
      ? String(affiliate.wpId)
      : affiliate?.code || b.affiliateCode || "";
  const pax = cantidadNinos(b);
  const vars: Record<string, string> = {
    kind,
    nome: b.name,
    pnr: b.pnr,
    tour: tour.title,
    uwtTour: cf7.uwtTourName,
    customerSubject: cf7.customerSubject,
    data: when,
    fecha,
    hora,
    persone: b.categorySnapshot
      ? b.categorySnapshot
          .filter((c) => c.quantity)
          .map((c) => `${c.quantity} ${c.label}`)
          .join("; ")
      : `${b.adults} adulti + ${b.children} minori (+ ${b.infants} infants)`,
    cantidad: pax.cantidad,
    ninos: pax.ninos,
    totale: `${Math.round(b.totalCents / 100)} ${b.currency ?? "EUR"}`,
    rimborso: formatMoney(b.refundCents ?? 0, b.currency ?? "EUR"),
    totalPagar: formatTotalPagar(b),
    incontro: tour.meetingPoint,
    indirizzo: tour.meetingAddress,
    mappa: tour.mapUrl,
    pagamento: paymentLine,
    nota: b.bookingNote ?? (isFreeTour(tour) ? freeTourNote(tour) : ""),
    note_tour: tour.tourNotes?.trim() || "",
    cancellazione: cancellationNote(b.policy ?? tour, settings),
    manageUrl,
    paymentUrl,
    whatsappModifica,
    calendarUrl,
    assistenza: `${contact.email} · ${contact.phone || ""}`.trim(),
    telefonoContatto: contact.phone || "",
    firma: settings.emailFooter,
    brand: contact.brandName || "freetourpraga.com",
    siteUrl: site.url,
    affiliate: affiliate
      ? `${affiliate.name} (${affiliate.code}${affiliate.wpId != null ? ` / wp#${affiliate.wpId}` : ""})`
      : b.affiliateCode || "—",
    afiliado,
    email: b.email,
    telefono: b.phone,
    note: [b.notes, b.minimumContributionCents ? minimumContributionNote(b.minimumContributionCents) : ""].filter(Boolean).join(" · "),
    adulti: pax.cantidad,
    minori: pax.ninos,
  };
  const htmlVars = Object.fromEntries(
    Object.entries(vars).map(([k, v]) => [
      k,
      ["manageUrl", "calendarUrl", "mappa", "siteUrl"].includes(k)
        ? escapeHtml(v)
        : escapeHtml(v),
    ]),
  );
  const template = customerTemplateForKind(settings.emailTemplates, kind);
  const customerVars = { ...vars, affiliate: "", afiliado: "" };
  let text = renderEmailTemplate(
    template.text.replaceAll("EUR {totale}", "{totale}"),
    customerVars,
  );
  let html = renderCustomerEmailBody(
    template.html.replaceAll("EUR {totale}", "{totale}"),
    customerVars,
  );
  if (!paymentUrl) {
    text = text
      .replace(/\n?Riapri la scelta del pagamento:\s*\n?/g, "\n")
      .replace(/\n{3,}/g, "\n\n");
    html = html.replace(/<p><a href="">Riapri la scelta del pagamento<\/a><\/p>/g, "");
  }
  if (paymentUrl && !text.includes(paymentUrl)) {
    text = `${text}\n\nRiapri la scelta del pagamento: ${paymentUrl}`;
    html = `${html}<p><a href="${escapeHtml(paymentUrl)}">Riapri la scelta del pagamento</a></p>`;
  }
  if (
    whatsappModifica &&
    /conferm|aggiorn|modific/i.test(kind) &&
    !text.includes("wa.me/") &&
    !html.includes("wa.me/")
  ) {
    text = `${text}\n\nRichiedi modifica o annullo su WhatsApp: ${whatsappModifica}`;
    html = `${html}<p><a href="${escapeHtml(whatsappModifica)}">Richiedi modifica o annullo su WhatsApp</a></p>`;
  }
  b.calendarSequence = (b.calendarSequence ?? -1) + 1;
  enqueue(s, {
    key: `email:${b.pnr}:${kind}:${randomUUID()}`,
    type: "email",
    bookingPnr: b.pnr,
    to: b.email,
    from: template.from,
    bcc: template.recipients?.filter((address) => address.toLowerCase() !== b.email.toLowerCase()).join(","),
    subject: renderEmailTemplate(template.subject, customerVars),
    replyTo: contact.email,
    text,
    html: customerEmailLayout(html, vars, contact.email),
    calendar: reservationIcs(s, b),
    runAt: new Date().toISOString(),
  });
  const adminTemplate = settings.emailTemplates.admin;
  const adminTo = adminTemplate.recipients?.join(",") || bookingAdminRecipients(process.env.UWT_BOOKING_EMAILS);
  const cancelAdminTo = settings.emailTemplates.adminCancelled.recipients?.join(",") || bookingAdminRecipients();
  if (adminTo &&
      (kind === "Ricevuta" || kind === "Confermata") &&
      !s.jobs.some((job) => job.bookingPnr === b.pnr && job.key.startsWith("email-admin:") && /:(Ricevuta|Confermata):/.test(job.key))) {
    enqueue(s, {
      key: `email-admin:${b.pnr}:${kind}:${randomUUID()}`,
      type: "email",
      bookingPnr: b.pnr,
      to: adminTo,
      ...renderUwtBookingEmail(adminTemplate, { ...vars, note: b.notes }),
      runAt: new Date().toISOString(),
    });
  } else if (
    cancelAdminTo &&
    (kind === "Cancellata" || kind === "Cancellata e rimborso richiesto")
  ) {
    const cancelAdminSubject = `Cancellazione freetourpraga.com italiano · ${b.pnr}`;
    const cancelAdminText = renderEmailTemplate(
      [
        `Cancellazione: ${kind}`,
        adminTemplate.text,
        `Nota: oggetto «${cancelAdminSubject}» (diverso da conferma UWT).`,
      ].join("\n\n"),
      vars,
    );
    const cancelTemplate = settings.emailTemplates.adminCancelled;
    enqueue(s, {
      key: `email-admin:${b.pnr}:${kind}:${randomUUID()}`,
      type: "email",
      bookingPnr: b.pnr,
      to: cancelAdminTo,
      from: cancelTemplate.from,
      subject: renderEmailTemplate(cancelTemplate.subject, vars),
      text: renderEmailTemplate(cancelTemplate.text, { ...vars, dettagli: cancelAdminText }),
      html: renderEmailTemplate(cancelTemplate.html, { ...htmlVars, dettagli: escapeHtml(cancelAdminText) }),
      runAt: new Date().toISOString(),
    });
  }
  for (const j of s.jobs) {
    if (
      j.bookingPnr === b.pnr &&
      j.status === "queued" &&
      (j.type === "whatsapp" || j.key.startsWith("reminder-email:"))
    ) {
      j.status = "failed";
      j.error = "Reminder disattivati in Fase 1";
    }
  }
}
export function renderUwtBookingEmail(template: EmailTemplates["admin"], vars: Record<string, string>) {
  const [fields, footer] = template.text.split("\n--\n");
  const values = { ...vars, afiliado: vars.afiliado || "[wp_affiliates]" };
  const htmlValues = Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, escapeHtml(value)]),
  );
  // Keep the address separate from "Teléfono" when UWT strips HTML tags.
  const htmlFields = fields
    .replace("{email}", "{email} ")
    .replace("{cantidad}", "{cantidad} ")
    .replace("{ninos}", "{ninos} ");
  const paragraphs = htmlFields.split("\n\n").map((paragraph) => {
    const body = renderEmailTemplate(paragraph, htmlValues).replace(/\n+$/, "").replaceAll("\n", "<br>\n");
    return `<p>${body}</p>`;
  });
  const displayName = `${vars.nome.replace(/\s+/g, " ").trim()}  ${vars.fecha}`.replace(/[\\"]/g, "\\$&");
  return {
    from: `"${displayName}" <${template.from}>`,
    subject: template.subject,
    text: renderEmailTemplate(template.text, {
      ...values,
      note: vars.note ? `${vars.note}\n` : "",
    }),
    html: `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${escapeHtml(template.subject)}</title></head><body><div>${paragraphs.join("")}<p>--<br>\n${escapeHtml(footer)}</p></div></body></html>`,
  };
}

export { releaseExpired } from "./payment-holds";
export function quote(
  s: PlatformState,
  input: Pick<CheckoutInput, "items" | "affiliateCode" | "couponCode">,
) {
  const settings = normalizeSettings(s.settings);
  if (
    new Set(
      input.items.map(
        (i) => s.tours.find((t) => t.slug === i.tourSlug)?.currency ?? "EUR",
      ),
    ).size > 1
  )
    throw new HttpError(400, "Prenota separatamente i tour con valute diverse");
  if (new Set(input.items.map((x) => x.slotId)).size !== input.items.length)
    throw new HttpError(
      400,
      "Unisci i partecipanti della stessa partenza in una sola voce",
    );
  const now = Date.now();
  const bookingDate = pragueLocal(new Date(now).toISOString()).slice(0, 10);
  const coupon = input.couponCode ? availableCoupon(s, input.couponCode, bookingDate) : undefined;
  const promotionRules = getLastMinuteRules({ settings, lastMinuteRules: s.lastMinuteRules });
  const prices = input.items.map((item) => {
    const { tour, slot } = slotFor(s, item);
    const startsAt = new Date(slot.startsAt).getTime();
    if (
      !tour.published ||
      tour.archivedAt ||
      slot.closed ||
      isTourClosed(tour, slot.startsAt) ||
      tour.operationalReviewRequired ||
      startsAt <= now ||
      startsAt < now + bookingLeadMs(tour)
    )
      throw new HttpError(409, "Partenza chiusa alle prenotazioni");
    if (!item.participants && tour.childMinAge === 0 && item.infants > 0)
      throw new HttpError(
        400,
        "Per questo tour i più piccoli rientrano nella fascia bambini",
      );
    let categoryPrices;
    try {
      categoryPrices = item.participants
        ? selectedPrices(tour, item.participants)
        : undefined;
    } catch (error) {
      throw new HttpError(
        400,
        error instanceof Error ? error.message : "Categorie non valide",
      );
    }
    if (tour.priceCategories?.length && !item.participants)
      throw new HttpError(400, "Seleziona le categorie del tour");
    const guests =
      categoryPrices?.totalGuests ?? item.adults + item.children + item.infants;
    const minimumContributionCents = minimumContribution(
      tour,
      guests,
      item.participants,
    );
    if (minimumContributionCents && item.acceptedMinimumContributionCents !== minimumContributionCents)
      throw new HttpError(400, `Accetta l’offerta minima aggiornata per ${tour.title}.`);
    if (guests < 1)
      throw new HttpError(400, "Seleziona almeno un partecipante");
    if (guests > tour.maxGuests)
      throw new HttpError(
        400,
        `Massimo ${tour.maxGuests} partecipanti per ${tour.title}`,
      );
    if (guests > slot.capacity - slot.reserved)
      throw new HttpError(409, `Posti insufficienti per ${tour.title}`);
    const units = tourPrices(tour, guests, item.participants);
    let unitAdult = units.adult;
    let unitChild = units.child;
    let unitInfant = units.infant;
    const date = pragueLocal(slot.startsAt).slice(0, 10);
    const seasonal = seasonalDiscountPercent(tour, date);
    const lastMinute = !units.fixedGroup
      ? bestLastMinuteRule(promotionRules, tour, bookingDate, date, startsAt - now)
      : undefined;
    const percent = Math.max(seasonal, lastMinute?.percent ?? 0);
    const lastMinuteApplied = !!lastMinute && lastMinute.percent >= seasonal;
    if (percent > 0 && !units.fixedGroup) {
      const factor = 1 - percent / 100;
      unitAdult = Math.round(unitAdult * factor);
      unitChild = Math.round(unitChild * factor);
      unitInfant = Math.round(unitInfant * factor);
    }
    if (categoryPrices && percent > 0 && !units.fixedGroup)
      for (const c of categoryPrices.snapshot)
        c.unitPriceCents = Math.round(c.unitPriceCents * (1 - percent / 100));
    const subtotalCents = categoryPrices
      ? categoryPrices.snapshot.reduce(
          (n, c) => n + c.quantity * c.unitPriceCents,
          0,
        )
      : item.adults * unitAdult +
        item.children * unitChild +
        item.infants * unitInfant;
    return {
      ...item,
      adults: categoryPrices ? guests : item.adults,
      children: categoryPrices ? 0 : item.children,
      infants: categoryPrices ? 0 : item.infants,
      currency: tour.currency ?? "EUR",
      categorySnapshot: categoryPrices?.snapshot,
      subtotalCents,
      coupon: coupon && percent === 0 && !isFreeTour(tour) && subtotalCents > 0 ? coupon : undefined,
      minimumContributionCents: minimumContributionCents || undefined,
      discountEligible: !isFreeTour(tour),
      paymentMethods: paymentMethodsFor(tour),
      paymentInstructions: paymentMethodsFor(tour).includes("bank_transfer")
        ? tour.paymentInstructions
        : undefined,
      totalGuests: guests,
      unitAdultCents: unitAdult,
      unitChildCents: unitChild,
      unitInfantCents: unitInfant,
      lastMinuteApplied,
      refundBands: tour.refundBands,
      cancellationHours: tour.refundBands?.fullHours ?? tour.cancellationHours ?? settings.cancellationHours,
      lateRefundPercent: tour.lateRefundPercent ?? settings.lateRefundPercent,
      cancellationClause: cancellationNote(tour, settings),
      bookingNote: isFreeTour(tour)
        ? minimumContributionCents ? minimumContributionNote(minimumContributionCents) : freeTourNote(tour)
        : lastMinuteApplied
          ? `${lastMinute.name} (−${lastMinute.percent}%)`
          : "",
    };
  });
  const packageDiscounts = multiTourDiscounts(prices, settings);
  const couponDiscounts = prices.map((item) =>
    item.coupon ? Math.round(item.subtotalCents * item.coupon.percent / 100) : 0,
  );
  if (coupon) {
    const couponTotal = couponDiscounts.reduce((sum, amount) => sum + amount, 0);
    if (!couponTotal) throw new HttpError(400, "Questo coupon vale sui tour a pagamento senza offerte attive.");
    if (couponTotal <= packageDiscounts.reduce((sum, amount) => sum + amount, 0)) {
      throw new HttpError(400, "Lo sconto pacchetto è più conveniente o equivalente. Rimuovi il coupon per proseguire.");
    }
  }
  const discounts = coupon ? couponDiscounts : packageDiscounts;
  return prices.map((item, index) => ({
    ...item,
    discountCents: discounts[index],
    totalCents: item.subtotalCents - discounts[index],
  }));
}

export class CheckoutPriceChanged extends HttpError {
  constructor(
    public items: ReturnType<typeof quote>,
    public discountRules: Pick<PlatformState["settings"], "minimumTours" | "multiTourPercent">,
  ) {
    super(409, "Il prezzo è cambiato. Controlla il totale aggiornato e conferma di nuovo.");
  }
}

function nextBookingCode(state: PlatformState, tour: PlatformState["tours"][number]) {
  const code = bookingTourCode(tour);
  const last = state.bookingSequence ?? state.bookings.reduce((max, booking) =>
    Math.max(max, Number(/^FTP-[A-Z]{2}-(\d+)$/.exec(booking.pnr)?.[1] ?? 0)), 0);
  state.bookingSequence = last + 1;
  return `FTP-${code}-${String(state.bookingSequence).padStart(7, "0")}`;
}
export async function createOrder(
  input: CheckoutInput | z.infer<typeof publicCheckoutSchema>,
  key: string,
  source = "site",
) {
  return transaction((s) => {
    const method = "paymentMethod" in input ? input.paymentMethod : undefined;
    const fingerprint = hash(JSON.stringify(input));
    const previous = s.orders.find((o) => o.key === key);
    if (previous) {
      if (previous.fingerprint !== fingerprint)
        throw new HttpError(409, "Chiave richiesta già utilizzata");
      return { ...previous };
    }
    const prices = quote(s, input);
    if (new Set(prices.map((p) => p.currency)).size > 1)
      throw new HttpError(
        400,
        "Prenota separatamente i tour con valute diverse",
      );
    if (
      "quotedPrices" in input &&
      input.quotedPrices?.some((shown, index) =>
        shown.totalCents !== prices[index]?.totalCents || shown.currency !== prices[index]?.currency,
      )
    ) {
      throw new CheckoutPriceChanged(prices, {
        minimumTours: s.settings.minimumTours,
        multiTourPercent: s.settings.multiTourPercent,
      });
    }
    for (const item of prices) {
      const { tour } = slotFor(s, item);
      if (method && !paymentMethodsFor(tour).includes(method) && !(method === "cash" && source.startsWith("manual:")))
        throw new HttpError(
          400,
          `Metodo di pagamento non disponibile per ${tour.title}. Prenota separatamente tour senza metodi in comune.`,
        );
    }
    const token = secretToken();
    const createdAt = Date.now();
    const now = new Date(createdAt).toISOString();
    const totalCents = prices.reduce((n, x) => n + x.totalCents, 0);
    const coupon = prices.find((item) => item.coupon)?.coupon;
    const whatsapp = method === undefined && totalCents > 0;
    const order: Order = {
      id: randomUUID(),
      currency: prices[0].currency,
      key,
      fingerprint,
      discountRules: coupon ? undefined : { minimumTours: s.settings.minimumTours, multiTourPercent: s.settings.multiTourPercent },
      coupon,
      pnrs: [],
      token,
      totalCents,
      createdAt: now,
      expiresAt: new Date(
        whatsapp
          ? s.settings.paymentHoldDisabled
            ? Math.max(
                createdAt + 365 * 86400000,
                ...prices.map((item) => Date.parse(slotFor(s, item).slot.startsAt)),
              )
            : Math.min(
                createdAt + s.settings.paymentHoldMinutes * 60000,
                ...prices
                  .filter((item) => item.totalCents > 0)
                  .map((item) => Date.parse(slotFor(s, item).slot.startsAt)),
              )
          : createdAt + 31 * 60000,
      ).toISOString(),
    };
    s.orders.push(order);
    const affiliate = resolveAffiliate(s, input.affiliateCode);
    for (const item of prices) {
      const { slot, tour } = slotFor(s, item);
      slot.reserved += item.totalGuests;
      noteLowSeats(s, [lowSeatLine(tour.title, slot)]);
      const pending = whatsapp && item.totalCents > 0;
      const b: Reservation = {
        ...item,
        id: randomUUID(),
        pnr: nextBookingCode(s, tour),
        orderId: order.id,
        name: input.name,
        email: input.email,
        phone: input.phone,
        notes: input.notes,
        notesHtml: "notesHtml" in input ? input.notesHtml : undefined,
        paymentMethod: pending ? "whatsapp" : (method ?? "cash"),
        whatsappHold: pending ? true : undefined,
        paymentInstructions:
          method === "bank_transfer" ? tour.paymentInstructions : undefined,
        paymentStatus: "pending",
        status: "pending",
        source,
        affiliateCode: affiliate?.code || "",
        ...commissionFor(
          tour,
          affiliate,
          item.totalCents,
          item.totalGuests,
          isCommissionPackage(tour, input.items),
        ),
        commissionPaid: false,
        tokenHash: hash(token),
        expiresAt: new Date(
          new Date(slot.startsAt).getTime() + 30 * 86400000,
        ).toISOString(),
        createdAt: now,
        whatsappConsent: false,
        consentAt: now,
        lastMinuteApplied: item.lastMinuteApplied,
        policy: {
          cancellationHours: item.cancellationHours,
          refundBands: item.refundBands,
          lateRefundPercent: item.lateRefundPercent,
          cancellationClause: item.cancellationClause,
        },
        termsVersion: `2026-11-06:${hash(JSON.stringify({ terms: s.pages.termini || null, cancellationHours: item.cancellationHours, lateRefundPercent: item.lateRefundPercent, cancellationClause: item.cancellationClause })).slice(0, 16)}`,
      };
      s.bookings.push(b);
      order.pnrs.push(b.pnr);
      if (!["civitatis", "getyourguide"].includes(source))
        notification(s, b, "Ricevuta");
    }
    audit(s, source, "booking.create", order.id);
    return { ...order };
  });
}
function refundAmount(booking: Reservation, startsAt: string, settings: PlatformState["settings"], now = Date.now()) {
  const hours = (Date.parse(startsAt) - now) / 3600000;
  const bands = booking.policy?.refundBands;
  const percent = hours >= (bands?.fullHours ?? booking.policy?.cancellationHours ?? settings.cancellationHours)
    ? 100
    : bands ? (hours >= bands.halfHours ? 50 : 0)
      : booking.policy?.lateRefundPercent ?? settings.lateRefundPercent;
  return Math.round(amountPaid(booking) * percent / 100);
}

function canCustomerMove(booking: Reservation) {
  return (
    !booking.presence &&
    ["confirmed", "pending", "awaiting_payment"].includes(booking.status)
  );
}

export async function cancelReservation(
  pnr: string,
  reason: string,
  actor: string,
  proof?: string,
) {
  return transaction((s) => {
    if (!actor) throw new HttpError(401, "Operatore autorizzato richiesto");
    const trimmed = reason.trim();
    if (trimmed.length < 2)
      throw new HttpError(400, "Indica un motivo di cancellazione");
    const b = s.bookings.find((x) => x.pnr === pnr);
    if (!b) throw new HttpError(404, "Prenotazione non trovata");
    if (proof !== undefined) requireBookingManagement(s, pnr, proof);
    if (b.status === "cancelled") return b;
    if (proof !== undefined && (b.presence || ["present", "no_show"].includes(b.status)))
      throw new HttpError(
        409,
        "La prenotazione è già stata registrata in presenza: contatta lo staff.",
      );
    const { slot } = slotFor(s, b);
    if (proof !== undefined) {
      const leadMs = Date.parse(slot.startsAt) - Date.now();
      if (leadMs <= 0) throw new HttpError(409, "Il tour è già iniziato: contatta lo staff.");
      if (leadMs < (b.policy?.refundBands?.zeroHours ?? 0) * 3600000)
        throw new HttpError(409, "Il termine per cancellare online è scaduto: contatta lo staff.");
    }
    if (
      proof !== undefined &&
      !["confirmed", "pending", "awaiting_payment"].includes(b.status)
    )
      throw new HttpError(409, "Questa prenotazione non è più cancellabile.");
    const settings = normalizeSettings(s.settings);
    b.refundCents = refundAmount(b, slot.startsAt, settings);
    slot.reserved = Math.max(0, slot.reserved - b.totalGuests);
    b.status = "cancelled";
    const order = s.orders.find((item) => item.id === b.orderId);
    if (order) order.totalCents = s.bookings.filter((item) => item.orderId === order.id && item.status !== "cancelled").reduce((sum, item) => sum + item.totalCents, 0);
    b.cancellationReason = trimmed.slice(0, 1000);
    b.commissionCents = 0;
    for (const j of s.jobs) {
      if (
        j.bookingPnr === b.pnr &&
        j.status === "queued" &&
        (j.type !== "email" ||
          j.key.startsWith("reminder-email:") ||
          j.key.startsWith("wa:") ||
          /^email(?:-admin)?:.*:(Ricevuta|Confermata|Aggiornata|Modificata):/.test(j.key))
      ) {
        j.status = "failed";
        j.error = "Prenotazione cancellata";
      }
    }
    if (b.refundCents) {
      b.refundStatus = "manual";
      const template = settings.emailTemplates.manualRefund;
      const vars = { pnr: b.pnr, rimborso: formatMoney(b.refundCents, b.currency), pagamento: b.paymentMethod };
      enqueue(s, {
        key: `manual-refund:${b.pnr}`,
        type: "email",
        to: template.recipients?.join(",") || process.env.ADMIN_EMAIL || siteContent(s.siteContent).globals.email,
        from: template.from,
        subject: renderEmailTemplate(template.subject, vars),
        text: renderEmailTemplate(template.text, vars),
        html: renderEmailTemplate(template.html, vars),
        runAt: new Date().toISOString(),
      });
    }
    notification(s, b, "Cancellata");
    audit(s, actor, "booking.cancel", b.pnr);
    return b;
  });
}
export async function moveReservation(
  pnr: string,
  slotId: string,
  actor: string,
  proof?: string,
) {
  return transaction((s) => {
    if (!actor) throw new HttpError(401, "Operatore autorizzato richiesto");
    if (!slotId?.trim()) throw new HttpError(400, "Seleziona una partenza");
    const b = s.bookings.find((x) => x.pnr === pnr);
    if (!b) throw new HttpError(404, "Prenotazione non trovata");
    if (proof !== undefined) requireBookingManagement(s, pnr, proof);
    if (b.status === "cancelled" || (proof !== undefined && !canCustomerMove(b)))
      throw new HttpError(409, "La prenotazione non è modificabile");
    const { tour, slot: old } = slotFor(s, b);
    const settings = normalizeSettings(s.settings);
    const hours = b.policy?.cancellationHours ?? settings.cancellationHours;
    if (new Date(old.startsAt).getTime() <= Date.now())
      throw new HttpError(409, "Il tour è già iniziato: contatta lo staff.");
    if (
      proof !== undefined &&
      (!tour.published ||
        tour.operationalReviewRequired ||
        new Date(old.startsAt).getTime() - Date.now() < hours * 3600000)
    )
      throw new HttpError(
        409,
        "Il termine per cambiare partenza è scaduto: contatta lo staff.",
      );
    const next = tour.slots.find((x) => x.id === slotId);
    if (
      !next ||
      next.closed ||
      isTourClosed(tour, next.startsAt) ||
      tour.operationalReviewRequired ||
      !tour.published ||
      new Date(next.startsAt).getTime() < Date.now() + bookingLeadMs(tour)
    )
      throw new HttpError(409, "Partenza non disponibile");
    if (next.id === old.id) return b;
    if (next.capacity - next.reserved < b.totalGuests)
      throw new HttpError(409, "Posti insufficienti");
    old.reserved = Math.max(0, old.reserved - b.totalGuests);
    next.reserved += b.totalGuests;
    noteLowSeats(s, [lowSeatLine(tour.title, next)]);
    b.slotId = next.id;
    b.expiresAt = new Date(
      new Date(next.startsAt).getTime() + 30 * 86400000,
    ).toISOString();
    notification(s, b, "Modificata");
    audit(s, actor, "booking.move", b.pnr);
    return b;
  });
}

export async function editCustomerBooking(
  pnr: string,
  input: { firstName: string; lastName: string; email: string; phone: string; slotId?: string },
  actor: string,
  proof: string,
) {
  return transaction((s) => {
    if (!actor) throw new HttpError(401, "Operatore autorizzato richiesto");
    const b = s.bookings.find((x) => x.pnr === pnr);
    if (!b) throw new HttpError(404, "Prenotazione non trovata");
    requireBookingManagement(s, pnr, proof);
    if (
      !["confirmed", "pending", "awaiting_payment"].includes(b.status) ||
      b.presence
    )
      throw new HttpError(409, "La prenotazione non è modificabile");
    const { tour, slot: old } = slotFor(s, b);
    if (Date.parse(old.startsAt) <= Date.now())
      throw new HttpError(409, "Il tour è già iniziato: contatta lo staff.");

    const nextSlotId = input.slotId?.trim() || old.id;
    if (nextSlotId !== old.id) {
      const settings = normalizeSettings(s.settings);
      const hours = b.policy?.cancellationHours ?? settings.cancellationHours;
      if (
        !canCustomerMove(b) ||
        !tour.published ||
        tour.operationalReviewRequired ||
        Date.parse(old.startsAt) - Date.now() < hours * 3600000
      )
        throw new HttpError(409, "Il termine per cambiare partenza è scaduto: contatta lo staff.");
      const next = tour.slots.find((x) => x.id === nextSlotId);
      if (
        !next ||
        next.closed ||
        isTourClosed(tour, next.startsAt) ||
        tour.operationalReviewRequired ||
        !tour.published ||
        Date.parse(next.startsAt) < Date.now() + bookingLeadMs(tour)
      )
        throw new HttpError(409, "Partenza non disponibile");
      if (next.capacity - next.reserved < b.totalGuests)
        throw new HttpError(409, "Posti insufficienti");
      old.reserved = Math.max(0, old.reserved - b.totalGuests);
      next.reserved += b.totalGuests;
      b.slotId = next.id;
      b.expiresAt = new Date(Date.parse(next.startsAt) + 30 * 86400000).toISOString();
      noteLowSeats(s, [lowSeatLine(tour.title, next)]);
    }
    b.name = `${input.firstName.trim()} ${input.lastName.trim()}`.trim();
    b.email = input.email.trim().toLowerCase();
    b.phone = input.phone.trim();
    notification(s, b, "Modificata");
    audit(s, actor, "booking.customer_edit", b.pnr);
    return b;
  });
}
function whatsappPayment(state: PlatformState, order: Order) {
  const bookings = state.bookings.filter(
    (booking) =>
      booking.orderId === order.id &&
      booking.status !== "cancelled" &&
      booking.paymentMethod === "whatsapp" && booking.totalCents > amountPaid(booking),
  );
  if (!bookings.length) return null;
  const visits = bookings.map((booking) => {
    const { tour, slot } = slotFor(state, booking);
    const { fecha, hora } = pragueDateParts(slot.startsAt);
    const people = booking.categorySnapshot
      ? booking.categorySnapshot
          .filter(({ quantity }) => quantity > 0)
          .map(({ quantity, label }) => `${quantity} ${label}`)
      : [
          [booking.adults, "Adulto", "Adulti"],
          [booking.children, "Bambino", "Bambini"],
          [booking.infants, "Infante", "Infanti"],
        ]
          .filter(([quantity]) => Number(quantity) > 0)
          .map(
            ([quantity, singular, plural]) =>
              `${quantity} ${quantity === 1 ? singular : plural}`,
          );
    return `*${tour.title}*\n- ${fecha} alle ore ${hora}\n- ${people.join(", ")}\n- ${booking.pnr}`;
  });
  const balance = bookings.reduce((sum, booking) => sum + booking.totalCents - amountPaid(booking), 0);
  const amount = formatMoney(balance, order.currency);
  const messageBalance = new Intl.NumberFormat("it-IT", {
    useGrouping: false,
    minimumFractionDigits: balance % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(balance / 100);
  const messageAmount = `${messageBalance} ${order.currency}`;
  const greeting = `Ciao sono *${bookings[0].name}*,\n\nHo prenotato:\n\n${visits.join("\n\n")}`;
  const content = siteContent(state.siteContent, state.pages);
  return {
    expiresAt: state.settings.paymentHoldDisabled ? null : order.expiresAt,
    amount,
    card: contentWhatsapp(
      content,
      `${greeting}\n\nRichiedo un link di pagamento online di ${messageAmount} per saldare ${visits.length === 1 ? "il tour" : "i tour"}.`,
    ),
    office: contentWhatsapp(
      content,
      `${greeting}\n\nRichiedo un appuntamento presso il vostro ufficio per saldare il pagamento di ${messageAmount}`,
    ),
  };
}

// Anonymous checkout receipt: read-only, proof stays in this browser tab.
// No customer account, recovery link or booking management endpoint.
export async function orderConfirmation(proof: string) {
  if (!proof || proof.length > 200)
    throw new HttpError(404, "Conferma non disponibile");
  const s = await readState();
  const o = s.orders.find((o) => o.token && hash(o.token) === hash(proof));
  if (!o || Date.now() - new Date(o.createdAt).getTime() > 24 * 3600000)
    throw new HttpError(404, "Consulta la conferma ricevuta via email");
  return {
    order: {
      id: o.id,
      pnrs: o.pnrs,
      totalCents: o.totalCents,
    },
    bookings: o.pnrs.map((p) => {
      const b = getReservation(s, p, proof);
      const { tour, slot } = slotFor(s, b);
      return {
        pnr: b.pnr,
        status: b.status,
        paymentStatus: b.paymentStatus,
        paidCents: amountPaid(b),
        minimumContributionCents: b.minimumContributionCents,
        paymentMethod: b.paymentMethod,
        paymentInstructions: b.paymentInstructions,
        adults: b.adults,
        children: b.children,
        infants: b.infants,
        totalCents: b.totalCents,
        currency: b.currency ?? "EUR",
        categorySnapshot: b.categorySnapshot,
        tourTitle: tour.title,
        startsAt: slot.startsAt,
        meetingPoint: tour.meetingPoint,
        meetingAddress: tour.meetingAddress,
        mapUrl: meetingMap(tour.meetingAddress, tour.mapUrl).mapUrl,
        bookingNote:
          b.bookingNote ?? (isFreeTour(tour) ? freeTourNote(tour) : ""),
        cancellationNote: cancellationNote(
          b.policy ?? tour,
          normalizeSettings(s.settings),
        ),
      };
    }),
    payment: whatsappPayment(s, o),
  };
}

export function requireBookingManagement(
  s: PlatformState,
  pnr: string,
  proof: string,
) {
  const b = s.bookings.find((b) => b.pnr === pnr);
  if (
    !b ||
    !verifyBookingManagementProof(proof, b.id, b.pnr) ||
    new Date(b.expiresAt).getTime() < Date.now()
  )
    throw new HttpError(404, "Link prenotazione non valido o scaduto");
  return b;
}
export async function managedBooking(pnr: string, proof: string) {
  const s = await readState();
  const b = requireBookingManagement(s, pnr, proof);
  const { tour, slot } = slotFor(s, b);
  const settings = normalizeSettings(s.settings);
  const hours = b.policy?.cancellationHours ?? settings.cancellationHours;
  const beforeStart = new Date(slot.startsAt).getTime() > Date.now();
  const free =
    new Date(slot.startsAt).getTime() - Date.now() >= hours * 3600000;
  const order = s.orders.find((o) => o.id === b.orderId);
  return {
    pnr: b.pnr,
    tourTitle: tour.title,
    name: b.name,
    email: b.email,
    phone: b.phone,
    startsAt: slot.startsAt,
    slotId: b.slotId,
    adults: b.adults,
    children: b.children,
    infants: b.infants,
    totalGuests: b.totalGuests,
    totalCents: b.totalCents,
    currency: b.currency ?? "EUR",
    categorySnapshot: b.categorySnapshot,
    status: b.status,
    paymentStatus: b.paymentStatus,
    paidCents: amountPaid(b),
    minimumContributionCents: b.minimumContributionCents,
    paymentMethod: b.paymentMethod,
    paymentInstructions: b.paymentInstructions,
    meetingPoint: tour.meetingPoint,
    meetingAddress: tour.meetingAddress,
    mapUrl: meetingMap(tour.meetingAddress, tour.mapUrl).mapUrl,
    canMove:
      canCustomerMove(b) &&
      free &&
      beforeStart &&
      tour.published &&
      !tour.operationalReviewRequired,
    canEditDetails:
      ["confirmed", "pending", "awaiting_payment"].includes(b.status) &&
      !b.presence && beforeStart,
    canCancel:
      ["confirmed", "pending", "awaiting_payment"].includes(b.status) &&
      !b.presence && beforeStart && Date.parse(slot.startsAt) - Date.now() >= (b.policy?.refundBands?.zeroHours ?? 0) * 3600000,
    cancellationHours: hours,
    refundPreviewCents: b.status === "cancelled" ? 0 : refundAmount(b, slot.startsAt, settings),
    refundCents: b.refundCents,
    refundStatus: b.refundStatus,
    cancellationReason: b.cancellationReason,
    calendarUrl: `/api/calendar/booking/${b.pnr}?manage=${encodeURIComponent(proof)}`,
    paymentAmountCents: order?.totalCents ?? b.totalCents,
    slots: tour.slots
      .filter(
        (x) =>
          x.id === b.slotId ||
          (!x.closed &&
            !isTourClosed(tour, x.startsAt) &&
            !tour.operationalReviewRequired &&
            tour.published &&
            new Date(x.startsAt).getTime() > Date.now() + bookingLeadMs(tour) &&
            x.capacity - x.reserved >= b.totalGuests),
      )
      .map((x) => ({
        id: x.id,
        startsAt: x.startsAt,
        available: Math.max(0, x.capacity - x.reserved),
      }))
      .sort((a, c) => a.startsAt.localeCompare(c.startsAt)),
  };
}
