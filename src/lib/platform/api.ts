import { meetingMap } from "../meeting-map";
import { publicTourOrder } from "../tour-order";
import { formatMoney } from "../format";
import { compressedJsonType } from "../platform-json";
import { applyVisualPatches, visualPatchSchema } from "./visual-content";
import { jsonEqual } from "../json-equal";
import {
  partnerSchema,
  partnerStats,
  partnerPeriodSchema,
  recordPartnerClick,
  csvCell,
} from "./partners";
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import {
  applyAnnualClosures,
  applyOneOffClosures,
  calendarOperation,
  removeTourClosures,
} from "./calendar-operations";
import { isValidMonthDay } from "./annual-closures";
import { getLastMinuteRules, lastMinutePeriodState, lastMinuteRuleIssue } from "./last-minute";
import { commissionMatured } from "./commissions";
import { couponUsage } from "./coupons";
import { calendarOperationSchema } from "./validation";
import { after, NextResponse } from "next/server";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { sanitizeRichText } from "../rich-text";
import { tourGalleryImages } from "../tour-gallery";
import { publicTourBySlug } from "./public";
import QRCode from "qrcode";
import { audit, checkStorage, localMode, readState, transaction } from "./store";
import type { PlatformState } from "./model";
import { inferredTourCode } from "../tour-code";
import {
  bearer,
  checkOrigin,
  HttpError,
  jsonBody,
  rateLimit,
  requireStaff,
  sessionToken,
} from "./security";
import {
  createStaffAccount,
  findStaffByEmail,
  listStaffAccounts,
  setStaffPassword,
  setStaffPaused,
  StaffError,
  toPublicStaff,
  verifyLoginPassword,
} from "./staff";
import {
  affiliateSchema,
  checkoutSchema,
  couponSchema,
  publicCheckoutSchema,
  pageSchema,
  lastMinuteRuleSchema,
  settingsSchema,
  tourWriteSchema,
  localDateSchema,
} from "./validation";
import { affiliatePublicLink } from "./affiliates-wp";
import {
  slotFor,
  cancelReservation,
  CheckoutPriceChanged,
  confirmOrder,
  createOrder,
  orderConfirmation,
  managedBooking,
  enqueue,
  moveReservation,
  editCustomerBooking,
  notification,
  quote,
  releaseExpired,
  restoreReservation,
} from "./booking";
import { runJobs, sendEmailTest } from "./providers";
import { emailProvider } from "./email-delivery";
import { maintainPrivacy } from "./maintenance";
import { listMedia, uploadMedia, uploadSupportFile } from "./media";
import { siteContent } from "./content";
import { siteContentSchema } from "./content-validation";
import { prepareArticles } from "../article-urls";
import wordpressRoutes from "@/content/wordpress-routes.json";
import { site } from "../site";
import {
  generateScheduledSlots,
  isTourClosed,
  reconcileRemovedClosures,
  baseScheduleCapacity,
  weeklySchedules,
  publicTour,
} from "./scheduling";
import { amountPaid, bookingLabels, bookingState, fullyPaid, paymentLabels, paymentState } from "./booking-states";
import { updateReservationPricing } from "./booking-pricing";
import { normalizeSettings, renderEmailTemplate } from "./email-templates";
import { pragueLocal } from "./time";

function departureLines(
  s: PlatformState,
  tourIds: string[],
  dates: string[],
) {
  const wanted = new Set(dates);
  const lines: string[] = [];
  for (const tour of s.tours.filter((item) => tourIds.includes(item.id))) {
    const code = inferredTourCode(tour) || "—";
    for (const slot of tour.slots) {
      if (slot.removed && slot.reserved === 0) continue;
      const local = pragueLocal(slot.startsAt);
      const date = local.slice(0, 10);
      if (!wanted.has(date)) continue;
      lines.push(
        `${date.slice(8)} ${local.slice(11, 16)} ${code} ${slot.reserved}/${slot.capacity}${slot.closed ? " chiuso" : ""}`,
      );
    }
  }
  return lines.sort().slice(0, 30).join(" | ");
}

function tourBrief(tour: PlatformState["tours"][number]) {
  return `${tour.published ? "pubblicato" : "bozza"} · ${tour.title} · sigla ${tour.code || inferredTourCode(tour) || "—"} · max ${tour.maxGuests} · guida ${tour.guide || "—"} · ${tour.isFreeTour ? "free" : "pagamento"}`;
}
const ok = (data: unknown) =>
  NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
const gzipJson = promisify(gzip);

async function largeJson(request: Request, data: unknown) {
  const headers = { "Cache-Control": "no-store", Vary: "Accept" };
  const formats = request.headers.get("accept")?.split(",").map((format) => format.trim());
  if (!formats?.includes(compressedJsonType)) return NextResponse.json(data, { headers });
  const json = Buffer.from(JSON.stringify(data));
  if (json.length < 1024) {
    return new NextResponse(json, { headers: { ...headers, "Content-Type": "application/json" } });
  }
  // Next's route response adapter strips Content-Encoding. Send an explicit
  // gzip representation only to clients that can decode it themselves.
  const compressed = await gzipJson(json, { level: 4 });
  return new NextResponse(new Uint8Array(compressed), {
    headers: { ...headers, "Content-Type": compressedJsonType },
  });
}

export async function platformApi(request: Request, path: string[]) {
  try {
    checkOrigin(request);
    const url = new URL(request.url);
    const route = path.join("/");
    const method = request.method;
    if (route === "health") {
      await checkStorage();
      return ok({
        status: "ok",
        storage: localMode() ? "local-preview" : "postgresql",
      });
    }
    if (route === "catalog" && method === "GET") {
      const slug = url.searchParams.get("tour");
      if (slug) {
        const tour = await publicTourBySlug(slug);
        if (!tour) throw new HttpError(404, "Tour non disponibile");
        const slot = url.searchParams.get("slot");
        return largeJson(request, {
          tours: [slot ? { ...tour, slots: tour.slots.filter(({ id }) => id === slot) } : tour],
        });
      }
      const s = await readState();
      const today = pragueLocal(new Date().toISOString()).slice(0, 10);
      // The legacy catalog fields summarize one current promotion. Quotes price every departure independently.
      const currentPromotion = getLastMinuteRules(s)
        .filter((rule) => lastMinutePeriodState(rule, today) === "active" && !lastMinuteRuleIssue(rule, s.tours))
        .sort((a, b) => b.percent - a.percent)[0];
      return largeJson(request, {
        tours: s.tours
          .filter((t) => t.published)
          .sort(publicTourOrder)
          .map((t) => ({
            ...publicTour(s, t),
            galleryImages: tourGalleryImages(t),
          })),
        settings: {
          multiTourPercent: s.settings.multiTourPercent,
          minimumTours: s.settings.minimumTours,
          cancellationHours: s.settings.cancellationHours,
          cancellationClause: s.settings.cancellationClause,
          lastMinuteEnabled: Boolean(currentPromotion),
          lastMinuteHours: currentPromotion?.hours ?? 12,
          lastMinuteDiscountPercent: currentPromotion?.percent ?? 0,
          lastMinuteTourIds: currentPromotion?.tourIds ?? [],
        },
        payments: { cash: true, stripe: false },
        features: { whatsapp: false },
      });
    }
    if (path[0] === "partner" && path.length === 2 && method === "GET") {
      const id = path[1];
      const visitorCookie = request.headers
        .get("cookie")
        ?.match(/(?:^|;\s*)ftp_partner_visitor=([a-f0-9-]{36})(?:;|$)/)?.[1];
      const statisticsAllowed = /(?:^|;\s*)ftp_consent=statistics(?:;|$)/.test(
        request.headers.get("cookie") || "",
      );
      const visitor = statisticsAllowed ? visitorCookie || randomUUID() : "";
      const destination = await transaction((s) => {
        const p = s.partners?.find(
          (p) => p.id === id && p.published && !p.deleted,
        );
        if (!p) throw new HttpError(404, "Partner non disponibile");
        const website = partnerSchema.shape.website.parse(p.website);
        if (
          !/bot|crawler|spider|preview/i.test(
            request.headers.get("user-agent") || "",
          ) &&
          request.headers.get("purpose") !== "prefetch"
        )
          recordPartnerClick(
            s,
            id,
            visitor ? createHash("sha256").update(visitor).digest("hex") : "",
          );
        return website;
      });
      const response = NextResponse.redirect(destination, 303);
      response.headers.set("Cache-Control", "no-store");
      if (statisticsAllowed)
        response.cookies.set("ftp_partner_visitor", visitor, {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          path: "/",
          maxAge: 86400,
        });
      return response;
    }
    if (route === "login" && method === "POST") {
      await rateLimit(request, "login", 5);
      const body = z
        .object({ email: z.string().email(), password: z.string().max(200) })
        .parse(await jsonBody(request));
      const user = await findStaffByEmail(body.email);
      const validPassword = await verifyLoginPassword(
        body.password,
        user?.passwordHash || `${"0".repeat(32)}:${"0".repeat(128)}`,
      );
      if (!user || !validPassword)
        throw new HttpError(401, "Email o password non validi");
      if (user.paused)
        throw new HttpError(403, "Account in pausa: accesso non consentito");
      const response = ok({ ok: true });
      response.cookies.set("ftp_session", sessionToken(user.email, "admin"), {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        maxAge: 28800,
        path: "/",
      });
      return response;
    }
    if (route === "logout" && method === "POST") {
      const response = ok({ ok: true });
      response.cookies.delete("ftp_session");
      return response;
    }
    if (route === "quote" && method === "POST") {
      await rateLimit(request, "quote", 60);
      const body = checkoutSchema
        .pick({ items: true, affiliateCode: true, couponCode: true })
        .parse(await jsonBody(request));
      const s = await readState();
      return ok({
        items: quote(s, body),
        discountRules: { minimumTours: s.settings.minimumTours, multiTourPercent: s.settings.multiTourPercent },
      });
    }
    if (route === "checkout" && method === "POST") {
      await rateLimit(request, "checkout", 15);
      const body = publicCheckoutSchema.parse(await jsonBody(request));
      const key = request.headers.get("idempotency-key");
      if (!key || key.length > 100)
        throw new HttpError(400, "Idempotency-Key richiesta");
      const order = await createOrder(body, key);
      after(async () => {
        await runJobs(order.pnrs);
      });
      return ok({
        order: { pnrs: order.pnrs, totalCents: order.totalCents },
        confirmationUrl: "/prenotazione/confermata",
        receiptProof: order.token,
      });
    }
    if (path[0] === "manage" && path.length === 2 && method === "POST") {
      await rateLimit(request, "manage-booking", 60);
      const body = z
        .object({
          proof: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
          action: z.enum(["view", "move", "edit", "cancel"]).default("view"),
          slotId: z.string().max(200).optional(),
          firstName: z.string().trim().min(1).max(80).optional(),
          lastName: z.string().trim().min(1).max(80).optional(),
          email: z.string().trim().email().max(254).optional(),
          phone: z.string().trim().max(40).regex(/^[+\d\s().-]*$/).optional(),
          reason: z.string().trim().min(2).max(1000).optional(),
        })
        .parse(await jsonBody(request));
      const pnr = decodeURIComponent(path[1]);
      if (body.action === "move") {
        if (!body.slotId) throw new HttpError(400, "Seleziona una partenza");
        await moveReservation(pnr, body.slotId, "customer-link", body.proof);
      }
      if (body.action === "edit") {
        if (!body.firstName || !body.lastName || !body.email || body.phone === undefined)
          throw new HttpError(400, "Completa nome, cognome, email e telefono");
        await editCustomerBooking(
          pnr,
          {
            firstName: body.firstName,
            lastName: body.lastName,
            email: body.email,
            phone: body.phone,
            slotId: body.slotId,
          },
          "customer-link",
          body.proof,
        );
      }
      if (body.action === "cancel") {
        if (!body.reason) throw new HttpError(400, "Indica il motivo");
        await cancelReservation(pnr, body.reason, "customer-link", body.proof);
      }
      return ok(await managedBooking(pnr, body.proof));
    }
    if (route === "lookup" || path[0] === "customer")
      throw new HttpError(410, "Area cliente non prevista");
    if (route === "confirmation" && method === "POST") {
      await rateLimit(request, "confirmation", 60);
      const { proof } = z
        .object({ proof: z.string().regex(/^[A-Za-z0-9_-]{43}$/) })
        .parse(await jsonBody(request));
      return ok(await orderConfirmation(proof));
    }
    if (route === "confirm" && method === "POST") {
      await rateLimit(request, "confirm", 30);
      const { proof, mode } = z
        .object({
          proof: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
          mode: z.enum(["link", "office", "free"]),
        })
        .parse(await jsonBody(request));
      const result = await confirmOrder(proof, mode);
      if (!result.alreadyConfirmed) {
        after(async () => {
          await runJobs(result.pnrs);
        });
      }
      return ok({
        alreadyConfirmed: result.alreadyConfirmed,
        confirmation: result.confirmation,
      });
    }
    if (route === "inquiry" && method === "POST") {
      await rateLimit(request, "inquiry", 5);
      const body = z
        .object({
          name: z.string().trim().min(2).max(120),
          email: z.string().email(),
          phone: z
            .string()
            .trim()
            .max(40)
            .regex(/^[+\d\s().-]*$/)
            .optional(),
          message: z.string().min(10).max(5000),
          type: z.string().max(80),
          privacy: z.literal(true),
          website: z.string().max(0).optional(),
        })
        .parse(await jsonBody(request));
      await transaction((s) => {
        const inquiry = {
          ...body,
          id: randomUUID(),
          createdAt: new Date().toISOString(),
          status: "new",
        };
        s.inquiries.push(inquiry);
        const template = s.settings.emailTemplates.inquiry;
        const vars = { nome: body.name, email: body.email, telefono: body.phone || "", messaggio: body.message, tipo: body.type };
        const htmlVars = Object.fromEntries(Object.entries(vars).map(([key, value]) => [key, value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("\n", "<br>")]));
        enqueue(s, {
          key: `inquiry:${inquiry.id}`,
          type: "email",
          to: template.recipients?.join(",") || process.env.ADMIN_EMAIL || siteContent(s.siteContent).globals.email,
          from: template.from,
          replyTo: body.email,
          subject: renderEmailTemplate(template.subject, vars),
          text: renderEmailTemplate(template.text, vars),
          html: renderEmailTemplate(template.html, htmlVars),
          runAt: new Date().toISOString(),
        });
      });
      return ok({ ok: true });
    }
    if (route === "cron" && (method === "POST" || method === "GET")) {
      bearer(request, "CRON_SECRET");
      const task = url.searchParams.get("task") || "jobs";
      if (task === "mailbox")
        throw new HttpError(410, "Canali OTA non attivi in Fase 1");
      if (task === "maintenance") return ok(await maintainPrivacy());
      return ok({ jobs: await runJobs() });
    }
    if (route === "ota/inbound" && method === "POST")
      throw new HttpError(410, "Canali OTA non attivi in Fase 1");
    if (path[0] === "admin") {
      const user = await requireStaff();
      const section = path[1];
      if (route === "admin/media" && method === "GET")
        return ok({ items: await listMedia(await readState()) });
      if (route === "admin/media" && method === "POST")
        return ok(
          request.headers.get("x-upload-kind") === "support"
            ? await uploadSupportFile(request)
            : await uploadMedia(request),
        );
      if (route === "admin/state" && method === "GET") {
        const workspace = url.searchParams.get("view") === "workspace";
        const [s, staff] = await Promise.all([
          readState(),
          workspace ? Promise.resolve(undefined) : listStaffAccounts(),
        ]);
        const snapshot = {
          ...s,
          couponUses: couponUsage(s.orders),
          rateLimits: undefined,
          events: undefined,
          orders: undefined,
          bookings: s.bookings.map(({ tokenHash, ...b }) => b),
          role: user.role,
          ...(staff ? { staffUsers: toPublicStaff(staff, user.email) } : {}),
          siteContent: siteContent(s.siteContent, s.pages),
          pages: s.pages,
          integrations: {
            database: !localMode(),
            stripe: false,
            smtp: emailProvider() === "smtp",
            emailProvider: emailProvider(),
            whatsapp: false,
            imap: false,
          },
        };
        return workspace ? largeJson(request, snapshot) : ok(snapshot);
      }
      if (route === "admin/coupons" && ["PUT", "PATCH", "DELETE"].includes(method)) {
        const payload = await jsonBody(request);
        const id = method === "PUT" ? randomUUID() : z.object({ id: z.uuid() }).parse(payload).id;
        const coupon = method === "DELETE" ? null : couponSchema.parse(payload);
        if (coupon?.startsOn && coupon.endsOn && coupon.startsOn > coupon.endsOn)
          throw new HttpError(400, "La data di fine deve essere uguale o successiva alla data di inizio.");
        await transaction((s) => {
          const coupons = s.coupons ?? [];
          const previous = coupons.find((item) => item.id === id);
          if (method !== "PUT" && !previous) throw new HttpError(404, "Coupon non trovato.");
          if (!coupon) {
            if (couponUsage(s.orders)[id]) throw new HttpError(409, "Il coupon è già stato utilizzato. Puoi disattivarlo.");
            s.coupons = coupons.filter((item) => item.id !== id);
            audit(s, user.email, "coupon.delete", previous!.code);
            return;
          }
          if (coupons.some((item) => item.id !== id && item.code === coupon.code))
            throw new HttpError(409, "Esiste già un coupon con questo codice.");
          const next = { ...coupon, id };
          s.coupons = previous
            ? coupons.map((item) => item.id === id ? next : item)
            : [...coupons, next];
          audit(s, user.email, previous ? "coupon.update" : "coupon.create", coupon.code);
        }, { generateSlots: false });
        return ok({ ok: true });
      }
      if (route === "admin/partners/stats" && method === "GET") {
        const period = partnerPeriodSchema.parse({
          from: url.searchParams.get("from"),
          to: url.searchParams.get("to"),
        });
        const rows = partnerStats(await readState(), period.from, period.to);
        if (url.searchParams.get("format") !== "csv") return ok({ rows });
        const data = [
          [
            "Partner",
            "Dal",
            "Al",
            "Click totali",
            "Visitatori unici per giorno",
          ],
          ...rows.map((r) => [
            r.name,
            period.from,
            period.to,
            r.clicks,
            r.uniqueVisitorDays,
          ]),
        ];
        return new NextResponse(
          "\uFEFF" + data.map((row) => row.map(csvCell).join(";")).join("\r\n"),
          {
            headers: {
              "Content-Type": "text/csv; charset=utf-8",
              "Content-Disposition": 'attachment; filename="partner-click.csv"',
              "Cache-Control": "no-store",
            },
          },
        );
      }
      if (route === "admin/export" && method === "GET") {
        const s = await readState();
        const cell = (v: unknown) =>
          `"${String(v ?? "")
            .replace(/^[=+@-]/, "'")
            .replaceAll('"', '""')}"`;
        const rows = [
          [
            "PNR",
            "Cliente",
            "Email",
            "Tour",
            "Partenza",
            "Partecipanti",
            "Costo",
            "Sconto",
            "Prezzo manuale",
            "Totale",
            "Pagato",
            "Valuta",
            "Stato",
            "Pagamento",
            "Canale",
            "Affiliato",
          ],
          ...s.bookings.map((b) => [
            b.pnr,
            b.name,
            b.email,
            b.tourSlug,
            b.slotId,
            b.totalGuests,
            Math.round(b.subtotalCents / 100),
            Math.round(b.discountCents / 100),
            b.manualTotalCents === undefined ? "" : Math.round(b.manualTotalCents / 100),
            Math.round(b.totalCents / 100),
            Math.round(amountPaid(b) / 100),
            b.currency ?? "EUR",
            bookingLabels[bookingState(b.status)],
            paymentLabels[paymentState(b)],
            b.source,
            b.affiliateCode,
          ]),
        ];
        return new NextResponse(
          "\uFEFF" + rows.map((r) => r.map(cell).join(";")).join("\r\n"),
          {
            headers: {
              "Content-Type": "text/csv; charset=utf-8",
              "Content-Disposition": 'attachment; filename="prenotazioni.csv"',
              "Cache-Control": "no-store",
            },
          },
        );
      }
      if (route === "admin/calendar/operation" && method === "POST") {
        const body = calendarOperationSchema.parse(await jsonBody(request));
        let warnings: string[] = [];
        const tours = await transaction((s) => {
          const dates = body.dates?.length
            ? [...new Set(body.dates)]
            : [];
          const span =
            dates.length && dates.length <= 14
              ? dates
              : dates.length
                ? [dates[0], dates[dates.length - 1]]
                : [body.from, body.to];
          const before = departureLines(s, body.tourIds, span);
          const ops = body.dates
            ? [...new Set(body.dates)].map((date) => ({
                ...body,
                from: date,
                to: date,
                weekdays: [new Date(`${date}T12:00:00Z`).getUTCDay()],
              }))
            : [body];
          warnings = ops.flatMap((op) => calendarOperation(s, op, user.email).warnings);
          const names = s.tours
            .filter((tour) => body.tourIds.includes(tour.id))
            .map((tour) => inferredTourCode(tour) || tour.title)
            .join(", ");
          audit(s, user.email, "calendar.operation", JSON.stringify(body), {
            before: before || "nessuna partenza nel periodo",
            after: `${body.action}${body.fromTime && body.toTime ? ` ${body.fromTime}→${body.toTime}` : body.times?.length ? ` ${body.times.join(", ")}` : ""}${body.capacity ? ` capienza ${body.capacity}` : ""} · ${departureLines(s, body.tourIds, span) || "aggiornato"}`,
            tour: names,
            when: body.dates?.length
              ? `${body.dates[0]} → ${body.dates[body.dates.length - 1]}`
              : `${body.from} → ${body.to}`,
          });
          return s.tours.filter((t) => body.tourIds.includes(t.id));
        });
        return ok({ ok: true, tours, warnings });
      }
      if (route === "admin/calendar/closure" && method === "POST") {
        const body = z
          .discriminatedUnion("action", [
            z.object({
              action: z.literal("add"),
              tourIds: z.array(z.string().min(1)).min(1).max(200),
              from: localDateSchema,
              to: localDateSchema,
              dates: z.array(localDateSchema).min(1).max(366).optional(),
              weekdays: z
                .array(z.number().int().min(0).max(6))
                .min(1)
                .max(7)
                .optional(),
              times: z
                .array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/))
                .max(20)
                .default([]),
              repeat: z.enum(["none", "forever", "years"]).default("none"),
              years: z.number().int().min(1).max(50).optional(),
            }),
            z.object({
              action: z.literal("remove"),
              targets: z
                .array(
                  z.object({
                    tourId: z.string().min(1),
                    source: z.enum(["closure", "annual", "rule"]),
                    sourceId: z.string().min(1),
                  }),
                )
                .min(1)
                .max(500),
            }),
          ])
          .parse(await jsonBody(request));

        if (body.action === "remove") {
          const tours = await transaction((s) => {
            removeTourClosures(s, body.targets, user.email);
            const ids = [...new Set(body.targets.map((t) => t.tourId))];
            audit(s, user.email, "calendar.closure_remove", `${body.targets.length} chiusure rimosse`);
            return s.tours.filter((t) => ids.includes(t.id));
          });
          return ok({ ok: true, tours });
        }

        if (body.from > body.to) {
          throw new HttpError(400, "La data finale deve seguire o coincidere con l’inizio");
        }
        const result = await transaction((s) => {
          let applied: { warnings: string[]; label: string };
          if (body.repeat === "none") {
            applied = applyOneOffClosures(
              s,
              {
                tourIds: body.tourIds,
                from: body.from,
                to: body.to,
                dates: body.dates,
                weekdays: body.weekdays,
                times: body.times,
              },
              user.email,
            );
          } else {
            const fromYear = Number(body.from.slice(0, 4));
            const month = Number(body.from.slice(5, 7));
            const day = Number(body.from.slice(8, 10));
            const toMonth = Number(body.to.slice(5, 7));
            const toDay = Number(body.to.slice(8, 10));
            applied = applyAnnualClosures(s, {
              tourIds: body.tourIds,
              month,
              day,
              ...(month !== toMonth || day !== toDay ? { toMonth, toDay } : {}),
              weekdays: body.weekdays,
              times: body.times,
              fromYear,
              untilYear:
                body.repeat === "forever"
                  ? null
                  : fromYear + Math.max(1, body.years ?? 5) - 1,
            });
          }
          const names = s.tours
            .filter((tour) => body.tourIds.includes(tour.id))
            .map((tour) => tour.title)
            .join(", ");
          audit(s, user.email, "calendar.closure_add", applied.label, {
            tour: names,
          });
          return {
            warnings: applied.warnings,
            label: applied.label,
            tours: s.tours.filter((t) => body.tourIds.includes(t.id)),
          };
        });
        return ok({ ok: true, ...result });
      }
      if (route === "admin/calendar/annual-closure" && method === "POST") {
        const body = z
          .object({
            tourIds: z.array(z.string().min(1)).min(1).max(200),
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
              .array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/))
              .max(20)
              .default([]),
            fromYear: z.number().int().min(2020).max(2100),
            untilYear: z
              .number()
              .int()
              .min(2020)
              .max(2100)
              .nullable()
              .optional(),
          })
          .refine(
            (v) => isValidMonthDay(v.month, v.day),
            "Giorno non valido per il mese",
          )
          .refine(
            (v) => v.untilYear == null || v.untilYear >= v.fromYear,
            "L’anno finale precede l’inizio",
          )
          .parse(await jsonBody(request));
        const result = await transaction((s) => {
          const applied = applyAnnualClosures(s, body);
          const names = s.tours
            .filter((tour) => body.tourIds.includes(tour.id))
            .map((tour) => tour.title)
            .join(", ");
          audit(
            s,
            user.email,
            "calendar.annual_close",
            applied.label,
            { tour: names },
          );
          return {
            warnings: applied.warnings,
            label: applied.label,
            tours: s.tours.filter((t) => body.tourIds.includes(t.id)),
          };
        });
        return ok({ ok: true, ...result });
      }
      if (route === "admin/manual" && method === "POST") {
        const input = checkoutSchema.parse(await jsonBody(request));
        const order = await createOrder(
          input,
          `manual:${request.headers.get("idempotency-key") || randomUUID()}`,
          `manual:${user.email}`,
        );
        after(async () => {
          await runJobs(order.pnrs);
        });
        return ok(order);
      }
      if (route === "admin/booking-read" && method === "PATCH") {
        const { pnr, read } = z.object({ pnr: z.string(), read: z.boolean() })
          .parse(await jsonBody(request));
        await transaction((s) => {
          const booking = s.bookings.find((row) => row.pnr === pnr);
          if (!booking) throw new HttpError(404, "Prenotazione non trovata");
          booking.staffRead = read;
        }, { generateSlots: false });
        return ok({ ok: true });
      }
      if (section === "booking" && method === "PATCH") {
        const body = z
          .object({
            pnr: z.string(),
            name: z.string().trim().min(2).max(120).optional(),
            email: z.string().email().max(254).optional(),
            phone: z
              .string()
              .regex(/^\+[1-9]\d{6,14}$/)
              .optional(),
            adults: z.number().int().min(0).max(10000).optional(),
            quantities: z.record(z.string(), z.number().int().min(0).max(10000)).optional(),
            manualTotalCents: z.number().int().min(0).max(100000000).nullable().optional(),
            paidCents: z.number().int().min(0).max(100000000).optional(),
            children: z.number().int().min(0).max(100).optional(),
            infants: z.number().int().min(0).max(100).optional(),
            action: z.enum([
              "cancel",
              "restore",
              "move",
              "update",
              "refund-record",
              "settle-order",
              "mark-all-paid",
              "awaiting-payment",
            ]),
            pnrs: z.array(z.string()).min(1).max(100).optional(),
            confirmRefund: z.boolean().optional(),
            reason: z.string().max(1000).optional(),
            slotId: z.string().optional(),
            notes: z.string().max(2000).optional(),
            notesHtml: z.string().max(16000).transform(sanitizeRichText).optional(),
            status: z
              .enum(["pending", "confirmed", "present", "no_show", "awaiting_payment"])
              .optional(),
            presence: z.enum(["present", "no_show"]).nullable().optional(),
            requestedPaymentMethod: z.enum(["office", "link"]).nullable().optional(),
            paymentStatus: z
              .enum(["paid", "pending", "contacted", "not_required", "paid_office", "paid_link", "partially_paid"])
              .optional(),
            notify: z.boolean().default(false),
          })
          .parse(await jsonBody(request));
        if (body.action === "awaiting-payment") {
          return ok(
            await transaction((s) => {
              const booking = s.bookings.find((b) => b.pnr === body.pnr);
              if (
                !booking ||
                booking.paymentMethod !== "whatsapp" ||
                booking.status !== "pending"
              )
                throw new HttpError(
                  409,
                  "Solo le prenotazioni WhatsApp nuove possono passare in attesa pagamento",
                );
              const held = s.bookings.filter(
                (b) =>
                  b.orderId === booking.orderId &&
                  b.status === "pending" &&
                  b.paymentMethod === "whatsapp",
              );
              for (const b of held) {
                b.status = "awaiting_payment";
                b.whatsappHold = false;
                audit(s, user.email, "booking.awaiting-payment", b.pnr);
              }
              return { ok: true };
            }),
          );
        }
        if (body.action === "mark-all-paid") {
          const targetMethod =
            body.paymentStatus === "paid_office" ? "paid_office" : "paid_link";
          const targetPnrs = body.pnrs?.length ? body.pnrs : [body.pnr];
          const updatedPnrs = await transaction((s) => {
            const changed: string[] = [];
            for (const pnr of targetPnrs) {
              const target = s.bookings.find((item) => item.pnr === pnr);
              if (!target || target.status === "cancelled" || target.totalCents <= 0)
                continue;
              if (fullyPaid(target)) continue;
              target.paymentStatus = targetMethod;
              target.paidVia = targetMethod;
              target.paidCents = target.totalCents;
              if (target.status === "pending" || target.status === "awaiting_payment") {
                target.status = "confirmed";
                target.whatsappHold = false;
              }
              notification(s, target, "Pagamento", { customerOnly: true });
              audit(s, user.email, "booking.bulk_paid", target.pnr, {
                after: `${paymentLabels[targetMethod]} · ${formatMoney(target.totalCents, target.currency)}`,
                booking: target.pnr,
              });
              changed.push(target.pnr);
            }
            return changed;
          });
          if (updatedPnrs.length) {
            after(async () => {
              await runJobs(updatedPnrs);
            });
          }
          return ok({ ok: true, count: updatedPnrs.length });
        }
        if (body.action === "settle-order") {
          return ok(await transaction((s) => {
            const booking = s.bookings.find((b) => b.pnr === body.pnr);
            if (
              booking?.paymentMethod !== "whatsapp" ||
              (!["pending", "awaiting_payment"].includes(booking.status) &&
                !fullyPaid(booking))
            )
              throw new HttpError(409, "Prenotazione non più in attesa di pagamento");
            const pending = s.bookings.filter((b) =>
              b.orderId === booking.orderId &&
              ["pending", "awaiting_payment"].includes(b.status) &&
              b.paymentMethod === "whatsapp",
            );
            for (const b of pending) {
              b.paymentStatus = "paid_link";
              b.paidVia = "paid_link";
              b.paidCents = b.totalCents;
              b.status = "confirmed";
              b.whatsappHold = false;
              notification(s, b, "Confermata");
              audit(s, user.email, "booking.payment-recorded", b.pnr);
            }
            return { ok: true };
          }));
        }
        if (body.action === "refund-record") {
          if (body.confirmRefund !== true)
            throw new HttpError(
              400,
              "Conferma il rimborso effettivamente eseguito",
            );
          await transaction((s) => {
            const b = s.bookings.find((b) => b.pnr === body.pnr);
            if (
              !b ||
              b.status !== "cancelled" ||
              b.paymentMethod === "stripe" ||
              !b.refundCents
            )
              throw new HttpError(409, "Nessun rimborso manuale da registrare");
            if (b.refundStatus === "succeeded") return;
            b.refundStatus = "succeeded";
            notification(s, b, "Rimborso effettuato");
            audit(s, user.email, "refund.manual-recorded", b.pnr);
          });
          return ok({ ok: true });
        }
        if (body.action === "cancel")
          return ok(
            await cancelReservation(
              body.pnr,
              body.reason || "Cancellazione staff",
              user.email,
            ),
          );
        if (body.action === "restore")
          return ok(await restoreReservation(body.pnr, user.email));
        if (body.action === "move")
          return ok(
            await moveReservation(body.pnr, body.slotId || "", user.email),
          );
        return ok(
          await transaction((s) => {
            const b = s.bookings.find((x) => x.pnr === body.pnr);
            if (!b) throw new HttpError(404, "Prenotazione non trovata");
            if (b.status === "cancelled")
              throw new HttpError(409, "Prenotazione cancellata");
            const before = `${bookingLabels[bookingState(b.status)]} / ${paymentLabels[paymentState(b)]} · ${b.totalGuests} partecipanti · ${formatMoney(b.totalCents, b.currency)}`;
            updateReservationPricing(s, b, body);
            const contactChanged =
              (body.email && body.email.toLowerCase() !== b.email) ||
              (body.name && body.name !== b.name);
            if (contactChanged)
              for (const job of s.jobs.filter(
                (j) =>
                  j.bookingPnr === b.pnr &&
                  j.type === "email" &&
                  j.key.startsWith(`email:${b.pnr}:`) &&
                  j.status === "queued",
              )) {
                job.status = "failed";
                job.error =
                  "Contatti corretti dallo staff; vecchio destinatario invalidato";
              }
            if (body.name) b.name = body.name;
            if (body.email) b.email = body.email.toLowerCase();
            if (body.phone) b.phone = body.phone;
            if (body.notes !== undefined) {
              if (body.notes !== b.notes && body.notesHtml === undefined) b.notesHtml = undefined;
              b.notes = body.notes;
            }
            if (body.notesHtml !== undefined) b.notesHtml = body.notesHtml;
            const previousStatus = bookingState(b.status);
            if (b.status === "present" || b.status === "no_show") {
              b.presence ??= b.status;
              b.status = "confirmed";
            }
            if (body.status === "present" || body.status === "no_show") {
              b.presence = body.status;
              b.status = "confirmed";
            } else if (body.status && body.status !== previousStatus) {
              b.status = body.status;
              delete b.presence;
            }
            if (body.presence !== undefined && b.status === "confirmed") b.presence = body.presence ?? undefined;
            if (body.requestedPaymentMethod !== undefined) {
              b.requestedPaymentMethod = body.requestedPaymentMethod ?? undefined;
            }
            if (b.status !== "pending" && b.paymentMethod === "whatsapp") b.whatsappHold = false;
            const previousPaymentStatus = paymentState(b);
            const previousPaidCents = amountPaid(b);
            let paymentRecordedEmailNeeded = false;
            if (body.paymentStatus) {
              const payment = body.paymentStatus === "paid" ? "paid_link" : body.paymentStatus;
              if (payment === "partially_paid" &&
                  (!body.paidCents || body.paidCents >= b.totalCents))
                throw new HttpError(400, "L’acconto deve essere maggiore di zero e inferiore al totale");
              b.paymentStatus = payment;
              if (payment === "paid_office" || payment === "paid_link") b.paidVia = payment;
              b.paidCents = payment === "partially_paid"
                ? body.paidCents
                : payment === "paid_office" || payment === "paid_link"
                  ? (body.paidCents ?? b.totalCents)
                  : 0;
              if (
                (payment === "paid_office" ||
                  payment === "paid_link" ||
                  payment === "partially_paid") &&
                (payment !== previousPaymentStatus ||
                  b.paidCents !== previousPaidCents)
              ) {
                paymentRecordedEmailNeeded = true;
              }
            } else if (
              body.paidCents !== undefined &&
              body.paidCents !== previousPaidCents
            ) {
              b.paidCents = body.paidCents;
              if (
                b.paymentStatus === "paid_office" ||
                b.paymentStatus === "paid_link" ||
                b.paymentStatus === "partially_paid"
              ) {
                paymentRecordedEmailNeeded = true;
              }
            }
            if (b.status === "confirmed" && previousStatus !== "confirmed")
              notification(s, b, "Confermata");
            else if (paymentRecordedEmailNeeded)
              notification(s, b, "Pagamento", { customerOnly: true });
            else if (body.notify || (contactChanged && b.status === "confirmed"))
              notification(s, b, "Aggiornata", { customerOnly: true });
            else if (contactChanged)
              notification(s, b, "Ricevuta", { customerOnly: true });
            const slot = s.tours
              .find((tour) => tour.slug === b.tourSlug)
              ?.slots.find((item) => item.id === b.slotId);
            audit(s, user.email, "booking.update", b.pnr, {
              before,
              after: `${bookingLabels[bookingState(b.status)]} / ${paymentLabels[paymentState(b)]} · ${b.totalGuests} partecipanti · ${formatMoney(b.totalCents, b.currency)}`,
              tour: b.tourSlug,
              booking: b.pnr,
              when: slot ? pragueLocal(slot.startsAt).slice(0, 16) : undefined,
            });
            return b;
          }),
        );
      }
      if (
        route === "admin/ota/close" ||
        route === "admin/ota" ||
        route === "admin/ota/approve"
      )
        throw new HttpError(410, "Canali OTA non attivi in Fase 1");
      if (route === "admin/jobs/retry" && method === "POST") {
        const { id } = z
          .object({ id: z.string() })
          .parse(await jsonBody(request));
        await transaction((s) => {
          const j = s.jobs.find((j) => j.id === id);
          if (j && (j.status === "failed" || j.status === "queued")) {
            j.status = "queued";
            j.attempts = 0;
            j.error = undefined;
            j.leaseUntil = undefined;
            j.runAt = new Date().toISOString();
            audit(s, user.email, "job.retry", id);
          }
        });
        return ok({ ok: true });
      }
      if (route === "admin/jobs/run" && method === "POST")
        return ok({ results: await runJobs() });
      if (["admin/smtp/test", "admin/email/test"].includes(route) && method === "POST") {
        if (user.role !== "admin") throw new HttpError(403, "Solo admin");
        let to = "simoncinidiego10@gmail.com";
        try {
          const body = z
            .object({ to: z.string().email().optional() })
            .parse(await jsonBody(request));
          if (body.to) to = body.to;
        } catch {
          /* body opzionale */
        }
        if (!emailProvider()) throw new HttpError(503, "Provider email non configurato");
        return ok(await sendEmailTest(to));
      }
      if (route === "admin/tickets" && method === "POST") {
        const body = z
          .object({
            title: z.string().trim().min(3).max(160),
            body: z.string().trim().min(3).max(5000),
            attachments: z
              .array(
                z.object({
                  name: z.string().trim().min(1).max(120),
                  url: z.string().refine((value) => {
                    if (
                      /^\/api\/media\/[-a-f0-9]{36}\.(webp|mp4|webm)$/.test(
                        value,
                      )
                    )
                      return true;
                    const base = process.env.MEDIA_PUBLIC_BASE?.replace(
                      /\/$/,
                      "",
                    );
                    if (!base) return false;
                    try {
                      const url = new URL(value);
                      return (
                        url.origin === new URL(base).origin &&
                        /\/[-a-f0-9]{36}\.(webp|mp4|webm)$/.test(url.pathname)
                      );
                    } catch {
                      return false;
                    }
                  }, "Allegato non valido"),
                  kind: z.enum(["image", "video"]),
                }),
              )
              .max(4)
              .optional(),
          })
          .parse(await jsonBody(request));
        await transaction((s) => {
          const now = new Date().toISOString();
          s.tickets ??= [];
          s.tickets.unshift({
            id: randomUUID(),
            title: body.title,
            body: body.body,
            status: "open",
            at: now,
            updatedAt: now,
            attachments: body.attachments ?? [],
          });
          audit(s, user.email, "ticket.open", body.title, {
            after: body.attachments?.length
              ? `${body.title} · allegati ${body.attachments.map((file) => file.name).join(", ")}`
              : body.title,
          });
        });
        return ok({ ok: true });
      }
      if (route === "admin/tickets" && method === "PATCH") {
        const body = z
          .object({
            id: z.string(),
            status: z.enum(["open", "working", "done"]),
          })
          .parse(await jsonBody(request));
        await transaction((s) => {
          const ticket = (s.tickets ?? []).find((item) => item.id === body.id);
          if (!ticket) throw new HttpError(404, "Ticket non trovato");
          ticket.status = body.status;
          ticket.updatedAt = new Date().toISOString();
          audit(s, user.email, "ticket.update", ticket.id);
        });
        return ok({ ok: true });
      }
      if (route === "admin/staff" && method === "GET") {
        const users = await listStaffAccounts();
        return ok({ users: toPublicStaff(users, user.email) });
      }
      if (route === "admin/staff" && method === "POST") {
        const body = z
          .object({
            email: z.string().email().max(200),
            password: z.string().min(8).max(200),
            name: z.string().trim().min(1).max(80).optional(),
          })
          .parse(await jsonBody(request));
        try {
          const created = await createStaffAccount(body);
          await transaction((s) => {
            audit(s, user.email, "staff.create", created.email);
          });
          const users = await listStaffAccounts();
          return ok({ users: toPublicStaff(users, user.email) });
        } catch (e) {
          if (e instanceof StaffError)
            throw new HttpError(e.status, e.message);
          throw e;
        }
      }
      if (route === "admin/staff" && method === "PATCH") {
        const body = z
          .object({
            id: z.string().min(1).max(80),
            paused: z.boolean().optional(),
            password: z.string().min(8).max(200).optional(),
          })
          .parse(await jsonBody(request));
        try {
          if (body.password !== undefined)
            await setStaffPassword(body.id, body.password, user.email);
          if (body.paused !== undefined)
            await setStaffPaused(body.id, body.paused, user.email);
          if (body.password === undefined && body.paused === undefined)
            throw new HttpError(400, "Nessuna modifica richiesta");
          await transaction((s) => {
            audit(
              s,
              user.email,
              body.password !== undefined ? "staff.password" : "staff.pause",
              body.id,
            );
          });
          const users = await listStaffAccounts();
          return ok({ users: toPublicStaff(users, user.email) });
        } catch (e) {
          if (e instanceof StaffError)
            throw new HttpError(e.status, e.message);
          throw e;
        }
      }
      if (route === "admin/inquiry" && method === "PATCH") {
        const { id, status } = z
          .object({ id: z.string(), status: z.enum(["new", "handled"]) })
          .parse(await jsonBody(request));
        await transaction((s) => {
          const inquiry = s.inquiries.find((row) => row.id === id);
          if (!inquiry) throw new HttpError(404, "Richiesta non trovata");
          if (inquiry.status === status) return;
          audit(s, user.email, "inquiry.status", id, { before: inquiry.status, after: status });
          inquiry.status = status;
        }, { generateSlots: false });
        return ok({ ok: true });
      }
      if (route === "admin/inquiry" && method === "DELETE") {
        const { id } = z.object({ id: z.string() }).parse(await jsonBody(request));
        await transaction((s) => {
          const index = s.inquiries.findIndex((row) => row.id === id);
          if (index === -1) return;
          s.inquiries.splice(index, 1);
          s.jobs = s.jobs.filter((job) => job.key !== `inquiry:${id}` || job.status !== "queued");
          audit(s, user.email, "inquiry.delete", id);
        }, { generateSlots: false });
        return ok({ ok: true });
      }
      if (section === "affiliate" && path[2] === "qr" && method === "GET") {
        const code = url.searchParams.get("code") || "";
        const s = await readState();
        if (!s.affiliates.some((a) => a.code === code))
          throw new HttpError(404, "Affiliato non trovato");
        const affiliate = s.affiliates.find((a) => a.code === code)!;
        return new NextResponse(
          await QRCode.toString(affiliatePublicLink(site.url, affiliate), {
            type: "svg",
            width: 400,
            margin: 2,
          }),
          {
            headers: {
              "Content-Type": "image/svg+xml",
              "Cache-Control": "private, no-store",
            },
          },
        );
      }
      // Commercial configuration and content publishing are restricted to administrators.
      await requireStaff(["admin"]);
      if (route === "admin/partner" && method === "PUT") {
        const partner = partnerSchema.parse(await jsonBody(request));
        await transaction((s) => {
          s.partners ??= [];
          const old = s.partners.findIndex((p) => p.id === partner.id);
          if (old < 0) s.partners.push(partner);
          else s.partners[old] = partner;
          audit(s, user.email, "partner.save", partner.id);
        });
        return ok({ ok: true });
      }
      if (route === "admin/partner" && method === "DELETE") {
        const { id } = z
          .object({ id: z.string() })
          .parse(await jsonBody(request));
        await transaction((s) => {
          const p = s.partners?.find((p) => p.id === id);
          if (p) {
            p.deleted = true;
            p.published = false;
          }
          audit(s, user.email, "partner.delete", id);
        });
        return ok({ ok: true });
      }
      if (route === "admin/visual-content" && method === "POST") {
        await requireStaff(["admin"]);
        const input = visualPatchSchema.parse(await jsonBody(request));
        const result = await transaction((s) => {
          const result = applyVisualPatches(s, input);
          audit(
            s,
            user.email,
            "content.visual.publish",
            JSON.stringify(result),
          );
          return result;
        });
        return ok({ ok: true, ...result });
      }
      if (route === "admin/site-content" && method === "PUT") {
        const content = siteContentSchema.parse(await jsonBody(request));
        await transaction((s) => {
          try {
            content.gallery = prepareArticles(
              siteContent(s.siteContent, s.pages).gallery,
              content.gallery,
            );
          } catch (error) {
            throw new HttpError(
              409,
              error instanceof Error
                ? error.message
                : "Indirizzi articolo non validi",
            );
          }
          const castle = s.tours.find(
            (t) => t.slug === "interni-castello-praga",
          );
          if (
            castle &&
            content.globals.castleMeetingAddress !==
              siteContent(s.siteContent, s.pages).globals.castleMeetingAddress
          ) {
            const address = content.globals.castleMeetingAddress?.trim() || "";
            castle.meetingAddress = address;
            Object.assign(castle, address ? meetingMap(address) : { mapUrl: "", mapEmbedUrl: "" });
            castle.operationalReviewRequired = !address;
          }
          s.siteContent = content;
          audit(s, user.email, "site-content.publish", "global");
        });
        return ok({ ok: true });
      }

      if (route === "admin/tour" && ["PATCH", "DELETE"].includes(method)) {
        const body = z.object({
          id: z.string(),
          published: z.boolean().optional(),
          category: z.string().trim().min(1).max(80).optional(),
          archiveConfirmed: z.literal(true).optional(),
        }).parse(await jsonBody(request));
        await transaction((s) => {
          const tour = s.tours.find(({ id }) => id === body.id);
          if (!tour || tour.archivedAt) throw new HttpError(404, "Tour non trovato");
          if (method === "DELETE") {
            if (!body.archiveConfirmed) throw new HttpError(400, "Conferma l’archiviazione");
            tour.archivedAt = new Date().toISOString();
            tour.published = false;
            audit(s, user.email, "tour.archive", tour.slug);
          } else {
            if (body.published === undefined && body.category === undefined)
              throw new HttpError(400, "Indica lo stato di pubblicazione o la categoria");
            if (body.published !== undefined) {
              tour.published = body.published;
              audit(s, user.email, tour.published ? "tour.publish" : "tour.hide", tour.slug);
            }
            if (body.category !== undefined) {
              tour.category = body.category;
              audit(s, user.email, "tour.category", `${tour.slug}:${body.category}`);
            }
          }
        });
        return ok({ ok: true });
      }
      if (section === "tour" && method === "PUT") {
        const payload = tourWriteSchema.parse(await jsonBody(request));
        if (
          payload.paymentMethods?.includes("bank_transfer") &&
          !payload.paymentInstructions?.trim()
        )
          throw new HttpError(
            400,
            "Inserisci beneficiario, IBAN e istruzioni per attivare il bonifico",
          );
        return ok(
          await transaction((s) => {
            const old = s.tours.find((tour) => tour.id === payload.id);
            const input = { ...payload, slots: payload.slots ?? structuredClone(old?.slots ?? []) };
            if (input.childMinAge >= input.adultMinAge)
              throw new HttpError(400, "Fasce di età non valide");
            if (s.tours.some((t) => t.id !== input.id && t.slug === input.slug))
              throw new HttpError(409, "Slug già in uso");
            if (old?.archivedAt) throw new HttpError(409, "Tour archiviato");
            if (
              old &&
              !jsonEqual(
                (old.calendarRules ?? []).filter((r) => r.action !== "close"),
                (input.calendarRules ?? []).filter((r) => r.action !== "close"),
              )
            )
              throw new HttpError(
                409,
                "Il calendario è cambiato: ricarica il tour prima di salvare per conservare le modifiche operative",
              );
            if (
              !old &&
              wordpressRoutes.paths.includes(`/tour/${input.slug}/`) &&
              input.canonicalPath !== `/tour/${input.slug}/`
            )
              throw new HttpError(
                409,
                "Indirizzo riservato a una pagina storica pubblicata",
              );
            if (old?.canonicalPath && old.canonicalPath !== input.canonicalPath)
              throw new HttpError(
                409,
                "Conserva l'indirizzo storico del tour pubblicato",
              );
            if (
              input.canonicalPath &&
              s.tours.some(
                (tour) =>
                  tour.id !== input.id &&
                  tour.canonicalPath === input.canonicalPath,
              )
            )
              throw new HttpError(
                409,
                "Indirizzo canonico già assegnato a un altro tour",
              );
            if (
              old &&
              (old.meetingAddress !== input.meetingAddress ||
                old.mapUrl !== input.mapUrl)
            )
              input.mapEmbedUrl = meetingMap(input.meetingAddress, input.mapUrl).mapEmbedUrl;
            if (
              old &&
              input.basePriceCents !== old.basePriceCents &&
              !input.isFreeTour
            )
              input.priceLabel = "";
            if (old && input.description !== old.description && input.descriptionHtml === old.descriptionHtml)
              input.descriptionHtml = undefined;
            if (old && input.formattedCopy) {
              const formatted = input.formattedCopy;
              // Drop stale HTML only when the plain sibling changed and HTML did not.
              // Never drop title / meeting* HTML solely because plain text matches.
              for (const field of ["shortDescription", "highlights", "inclusions", "exclusions", "safetyNotes"] as const) {
                if (
                  !jsonEqual(old[field], input[field]) &&
                  jsonEqual(old.formattedCopy?.[field], formatted[field])
                )
                  delete formatted[field];
              }
            }
            if (
              old &&
              old.slug !== input.slug &&
              (old.published || s.bookings.some((b) => b.tourSlug === old.slug))
            )
              throw new HttpError(
                409,
                "Conserva lo slug del tour pubblicato o con prenotazioni esistenti",
              );
            if (
              payload.slots && new Set(payload.slots.map((x) => x.id)).size !== payload.slots.length
            )
              throw new HttpError(400, "ID partenza duplicati");
            for (const slot of payload.slots ?? []) {
              if (
                s.tours.some(
                  (t) =>
                    t.id !== input.id && t.slots.some((x) => x.id === slot.id),
                )
              )
                throw new HttpError(409, "ID partenza già usato");
              const previous = old?.slots.find((x) => x.id === slot.id);
              slot.reserved = previous?.reserved || 0;
              if (slot.capacity < slot.reserved)
                throw new HttpError(
                  409,
                  "Capienza inferiore ai posti già prenotati",
                );
              if (new Date(slot.endsAt) <= new Date(slot.startsAt))
                throw new HttpError(400, "Fine partenza non valida");
              if (
                previous &&
                previous.reserved &&
                previous.startsAt !== slot.startsAt
              )
                throw new HttpError(
                  409,
                  "Crea una nuova partenza e sposta le prenotazioni prima di cambiare orario",
                );
            }
            if (
              payload.slots && old?.slots.some(
                (x) =>
                  s.bookings.some((b) => b.slotId === x.id) && !input.slots.some((n) => n.id === x.id),
              )
            )
              throw new HttpError(
                409,
                "Non puoi eliminare partenze con prenotazioni",
              );
            if (input.galleryImages === undefined && old?.galleryImages)
              input.galleryImages = old.galleryImages;
            if (
              input.highlightGalleries === undefined &&
              old?.highlightGalleries
            )
              input.highlightGalleries = old.highlightGalleries;
            const previousSchedules = old ? weeklySchedules(old) : [];
            const nextSchedules = weeklySchedules(input);
            const scheduleChanged = !jsonEqual(previousSchedules, nextSchedules);
            const at = new Date().toISOString();
            const calendarChanges: NonNullable<typeof input.calendarLog> = [];
            const oldClosures = new Map((old?.closures ?? []).map(({ date, times }) => [date, times]));
            const newClosures = new Map((input.closures ?? []).map(({ date, times }) => [date, times]));
            for (const date of new Set([...oldClosures.keys(), ...newClosures.keys()])) {
              if (!jsonEqual(oldClosures.get(date), newClosures.get(date)))
                calendarChanges.push({ at, actor: user.email, from: date, to: date });
            }
            if (scheduleChanged) {
              const schedules = [...previousSchedules, ...nextSchedules];
              const from = schedules.map((schedule) => schedule!.from).sort()[0];
              const to = schedules.map((schedule) => schedule!.to).sort().at(-1);
              if (from && to) calendarChanges.push({ at, actor: user.email, from, to });
            }
            input.calendarLog = calendarChanges.length
              ? [...calendarChanges, ...(old?.calendarLog ?? [])].slice(0, 40)
              : old?.calendarLog;
            if (scheduleChanged) {
              const now = Date.now();
              const bookedSlots = new Set(s.bookings.map((booking) => booking.slotId));
              input.slots = input.slots.filter((slot) => {
                if (slot.id.startsWith("extra:") || Date.parse(slot.startsAt) <= now) return true;
                const local = pragueLocal(slot.startsAt);
                const day = local.slice(0, 10), time = local.slice(11, 16);
                const capacity = baseScheduleCapacity(input, day, time);
                const wasRecurring = slot.id.startsWith("schedule:") || (old && baseScheduleCapacity(old, day, time) !== undefined);
                if (!wasRecurring && capacity === undefined) return true;
                if (capacity !== undefined) {
                  slot.capacity = Math.max(slot.reserved, capacity);
                  slot.closed = false;
                  delete slot.removed;
                  return true;
                }
                if (!bookedSlots.has(slot.id) && !slot.reserved) return false;
                slot.closed = true;
                return true;
              });
              reconcileRemovedClosures(old, input);
              generateScheduledSlots(input, now, bookedSlots);
            } else {
              reconcileRemovedClosures(old, input);
              generateScheduledSlots(input);
            }
            const index = s.tours.findIndex((t) => t.id === input.id);
            const previous = index < 0 ? undefined : s.tours[index];
            if (index < 0) s.tours.push(input);
            else s.tours[index] = input;
            audit(s, user.email, "tour.save", input.slug, {
              before: previous ? tourBrief(previous) : "nuovo tour",
              after: tourBrief(input),
              tour: inferredTourCode(input) || input.title,
            });
            return input;
          }),
        );
      }
      if (route === "admin/last-minute" && ["PUT", "PATCH", "DELETE"].includes(method)) {
        const payload = await jsonBody(request);
        const input = method === "DELETE" ? null : lastMinuteRuleSchema.parse(payload);
        const id = input?.id ?? lastMinuteRuleSchema.pick({ id: true }).parse(payload).id;
        await transaction((s) => {
          const rules = getLastMinuteRules(s);
          const previous = rules.find((rule) => rule.id === id);
          if (!input) {
            if (!previous) return;
            s.lastMinuteRules = rules.filter((rule) => rule.id !== id);
            audit(s, user.email, "last-minute.delete", previous.name);
            return;
          }
          if (method === "PUT" && previous) {
            if (!jsonEqual(previous, input))
              throw new HttpError(409, "Esiste già una regola con questo identificativo.");
            return;
          }
          if (method === "PATCH" && !previous) throw new HttpError(404, "Regola last-minute non trovata");
          const issue = lastMinuteRuleIssue(input, s.tours, true);
          if (issue) throw new HttpError(400, issue);
          if (method === "PATCH") {
            s.lastMinuteRules = rules.map((rule) => rule.id === id ? input : rule);
            audit(s, user.email, "last-minute.update", input.name);
          } else {
            if (id === "legacy") throw new HttpError(400, "Identificativo della regola non valido");
            s.lastMinuteRules = [input, ...rules];
            audit(s, user.email, "last-minute.create", input.name);
          }
        }, { generateSlots: false });
        return ok({ ok: true });
      }
      if (section === "settings" && method === "PUT") {
        const input = settingsSchema.parse(await jsonBody(request));
        await transaction((s) => {
          const settings = normalizeSettings({ ...input, emailTemplatesVersion: 1 });
          if (!s.lastMinuteRules) {
            const [rule] = getLastMinuteRules({ settings });
            const [previous] = getLastMinuteRules(s);
            if (rule && !jsonEqual(rule, previous)) {
              const issue = lastMinuteRuleIssue(rule, s.tours, true);
              if (issue) throw new HttpError(400, issue);
            }
          }
          s.settings = settings;
          audit(s, user.email, "settings.save", "commercial");
        });
        return ok({ ok: true });
      }
      if (section === "page" && method === "PUT") {
        const body = z
          .object({
            key: z
              .string()
              .regex(/^(?:[a-z0-9-]+|legacy:\/[a-zA-Z0-9/_-]*\/)$/),
            page: pageSchema,
          })
          .parse(await jsonBody(request));
        await transaction((s) => {
          if (["homepage", "blog", "faq"].includes(body.key)) {
            // These routes own structured content; this endpoint only edits their SEO.
            s.siteContent = siteContent(s.siteContent, s.pages);
            const previous = s.pages[body.key] || body.page;
            s.pages[body.key] = {
              ...previous,
              contentBlocks: body.page.contentBlocks,
              seoTitle: body.page.seoTitle,
              seoDescription: body.page.seoDescription,
              published: true,
            };
          } else {
            const previous = s.pages[body.key];
            if (
              previous?.canonicalPath &&
              previous.canonicalPath !== body.page.canonicalPath
            )
              throw new HttpError(
                409,
                "Conserva l'indirizzo storico della pagina pubblicata",
              );
            if (previous && previous.body !== body.page.body && body.page.bodyHtml === previous.bodyHtml)
              body.page.bodyHtml = undefined;
            s.pages[body.key] = body.page;
          }
          audit(s, user.email, "page.save", body.key);
        });
        return ok({ ok: true });
      }
      if (section === "affiliate" && method === "PUT") {
        const a = affiliateSchema.parse(await jsonBody(request));
        await transaction((s) => {
          s.affiliateTypes = [...new Set([
            ...(s.affiliateTypes ?? []),
            ...s.affiliates.map(({ type }) => type),
            a.type,
          ])];
          s.affiliates = s.affiliates.filter((x) => x.code !== a.code);
          s.affiliates.push(a);
          audit(s, user.email, "affiliate.save", a.code);
        });
        return ok({ ok: true });
      }
      if (route === "admin/commissions/pay" && method === "POST") {
        const { code } = z
          .object({ code: z.string() })
          .parse(await jsonBody(request));
        await transaction((s) => {
          for (const b of s.bookings.filter(
            (b) =>
              b.affiliateCode === code &&
              commissionMatured(s, b) &&
              !b.commissionPaid &&
              (fullyPaid(b) || b.paymentMethod === "cash"),
          ))
            b.commissionPaid = true;
          audit(s, user.email, "commissions.paid", code);
        });
        return ok({ ok: true });
      }
    }
    throw new HttpError(404, "Operazione non trovata");
  } catch (e) {
    if (e instanceof z.ZodError)
      return NextResponse.json(
        {
          error: e.issues
            .map((i) => `${i.path.join(".")}: ${i.message}`)
            .join("; "),
        },
        { status: 400 },
      );
    if (e instanceof CheckoutPriceChanged)
      return NextResponse.json(
        { error: e.message, code: "price_changed", items: e.items, discountRules: e.discountRules },
        { status: e.status, headers: { "Cache-Control": "no-store" } },
      );
    if (e instanceof HttpError || e instanceof StaffError)
      return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("Platform error", e instanceof Error ? e.name : "unknown");
    return NextResponse.json(
      { error: "Operazione non riuscita. Riprova o contatta lo staff." },
      { status: 500 },
    );
  }
}
