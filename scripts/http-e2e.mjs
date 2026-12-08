import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import sharp from "sharp";
import { rm } from "node:fs/promises";
const base = process.env.TEST_URL || "http://localhost:3101";
if (!/^http:\/\/(localhost|127\.0\.0\.1):3101$/.test(base))
  throw Error("Solo server QA locale isolato sulla porta 3101");
let cookie = "";
async function call(path, body, method = "POST", extra = {}) {
  console.log(`E2E ${method} ${path}`);
  const r = await fetch(base + path, {
    signal: AbortSignal.timeout(90000),
    method,
    headers: {
      "Content-Type": "application/json",
      Origin: base,
      ...(cookie ? { Cookie: cookie } : {}),
      ...extra,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const d = await r.json();
  assert.equal(r.ok, true, `${path}: ${JSON.stringify(d)}`);
  return d;
}
const login = await fetch(base + "/api/platform/login", {
  method: "POST",
  headers: { "Content-Type": "application/json", Origin: base },
  body: JSON.stringify({
    email: "admin@freetourpraga.local",
    password: "PragaLocale!2026",
  }),
});
assert.equal(login.status, 200);
cookie = login.headers.get("set-cookie").split(";")[0];
const state = await call("/api/platform/admin/state", undefined, "GET");
assert.equal(state.bookings.length, 0, "QA database must be fresh");
const workspaceResponse = await fetch(base + "/api/platform/admin/state?view=workspace", {
  headers: { Cookie: cookie, Accept: "application/gzip, application/json" },
});
assert.equal(workspaceResponse.status, 200);
assert.equal(workspaceResponse.headers.get("content-type"), "application/gzip");
assert.match(workspaceResponse.headers.get("cache-control"), /no-store/);
const workspace = JSON.parse(gunzipSync(Buffer.from(await workspaceResponse.arrayBuffer())));
assert.equal(workspace.staffUsers, undefined);
assert.deepEqual(workspace.bookings, state.bookings);
assert.ok((await call("/api/platform/admin/staff", undefined, "GET")).users.some((user) => user.isSelf));
await call(
  "/api/platform/admin/affiliate",
  {
    code: "QAHOTEL",
    name: "QA Hotel",
    email: "qa@example.com",
    type: "hotel",
    commissionPercent: 10,
    active: true,
  },
  "PUT",
);
const qr = await fetch(base + "/api/platform/admin/affiliate/qr?code=QAHOTEL", {
  headers: { Cookie: cookie },
});
assert.equal(qr.status, 200);
assert.match(await qr.text(), /<svg/);
const tours = (await call("/api/platform/catalog", undefined, "GET")).tours;
const input = {
  items: tours.slice(0, 2).map((t) => ({
    tourSlug: t.slug,
    slotId: t.slots.find(
      (s) => new Date(s.startsAt).getTime() > Date.now() + 48 * 3600000,
    ).id,
    adults: 1,
    children: 0,
    infants: 0,
  })),
  name: "QA Cliente",
  email: "qa@example.com",
  phone: "+393331234567",
  notes: "Test isolato",
  affiliateCode: "QAHOTEL",
  termsAccepted: true,
  whatsappConsent: true,
};
const selectedSlot = new URLSearchParams({
  tour: input.items[0].tourSlug,
  slot: input.items[0].slotId,
});
const scopedCatalog = await call(`/api/platform/catalog?${selectedSlot}`, undefined, "GET");
assert.deepEqual(scopedCatalog.tours[0].slots.map((slot) => slot.id), [input.items[0].slotId]);
const quote = await call("/api/platform/quote", {
  items: input.items,
  affiliateCode: "QAHOTEL",
});
assert.equal(
  quote.items.reduce((n, x) => n + x.totalCents, 0),
  6120,
);
await call(
  "/api/platform/admin/settings",
  {
    ...state.settings,
    multiTourPercent: 15,
    cancellationHours: 48,
    lateRefundPercent: 25,
  },
  "PUT",
);
const configured = await call("/api/platform/catalog", undefined, "GET");
assert.equal(configured.settings.multiTourPercent, 15);
assert.equal(configured.settings.cancellationHours, 48);
const changedQuote = await call("/api/platform/quote", {
  items: input.items,
  affiliateCode: "QAHOTEL",
});
assert.equal(
  changedQuote.items.reduce((n, x) => n + x.totalCents, 0),
  5780,
);
await call("/api/platform/admin/settings", state.settings, "PUT");
await call(
  "/api/platform/admin/tour",
  { ...state.tours[0], adultMinAge: 16, childMinAge: 6 },
  "PUT",
);
const ageTour = (
  await call("/api/platform/catalog", undefined, "GET")
).tours.find((t) => t.id === state.tours[0].id);
assert.equal(ageTour.adultMinAge, 16);
assert.equal(ageTour.childMinAge, 6);
assert.equal((await fetch(base + "/tour/" + ageTour.slug)).status, 200);
{
  const path = "/api/platform/admin/last-minute";
  const dateInPrague = (value) => new Date(value).toLocaleDateString("sv-SE", { timeZone: "Europe/Prague" });
  const today = dateInPrague(Date.now());
  const departure = dateInPrague(ageTour.slots.find(({ id }) => id === input.items[0].slotId).startsAt);
  const rule = {
    id: crypto.randomUUID(),
    name: "Black Friday",
    enabled: true,
    hours: 12,
    percent: 30,
    tourIds: [ageTour.id],
    dates: { bookings: { from: today, to: today }, departures: { from: departure, to: departure } },
  };
  const lastMinuteQuote = async () => (await call("/api/platform/quote", {
    items: input.items.slice(0, 1),
  })).items[0];
  const savedRules = async () => (await call("/api/platform/admin/state", undefined, "GET")).lastMinuteRules;
  const rejectedRule = async (overrides, message, status = 400) => {
    const response = await fetch(base + path, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Origin: base, Cookie: cookie },
      body: JSON.stringify({ ...rule, id: crypto.randomUUID(), ...overrides }),
    });
    assert.equal(response.status, status);
    assert.match((await response.json()).error, message);
  };
  await rejectedRule({ percent: 0 }, /sconto maggiore di zero/);
  await rejectedRule({ tourIds: ["inesistente"] }, /non esistono più/);
  await rejectedRule({ dates: undefined, hours: 2 }, /deve superare il termine di prenotazione/);
  await rejectedRule({
    dates: { ...rule.dates, bookings: { from: "2020-06-02", to: "2020-06-01" } },
  }, /data finale/);
  await rejectedRule({
    dates: { bookings: { from: departure, to: departure }, departures: { from: today, to: today } },
  }, /entro l’ultimo giorno delle partenze/);
  await call("/api/platform/admin/settings", {
    ...state.settings,
    lastMinuteEnabled: true,
    lastMinuteName: "Offerta precedente",
    lastMinuteHours: 168,
    lastMinuteDiscountPercent: 20,
  }, "PUT");
  assert.match((await lastMinuteQuote()).bookingNote, /^Offerta precedente/);
  await call(path, rule, "PUT");
  await call(path, rule, "PUT");
  await rejectedRule({ id: rule.id, percent: 35 }, /Esiste già una regola/, 409);
  assert.deepEqual((await savedRules()).map(({ id }) => id), [rule.id, "legacy"]);
  assert.match((await lastMinuteQuote()).bookingNote, /^Black Friday/);
  const tie = { ...rule, id: crypto.randomUUID(), name: "Black Friday bis" };
  await call(path, tie, "PUT");
  assert.match((await lastMinuteQuote()).bookingNote, /^Black Friday bis/);
  await call(path, { id: tie.id }, "DELETE");
  const expired = {
    ...rule, id: crypto.randomUUID(), name: "Promozione scaduta", percent: 99,
    dates: { ...rule.dates, bookings: { from: "2020-11-01", to: "2020-11-30" } },
  };
  await call(path, expired, "PUT");
  assert.match((await lastMinuteQuote()).bookingNote, /^Black Friday/);
  await call(path, { id: expired.id }, "DELETE");
  const otherTour = { ...rule, id: crypto.randomUUID(), percent: 99, tourIds: [tours[1].id] };
  await call(path, otherTour, "PUT");
  assert.match((await lastMinuteQuote()).bookingNote, /^Black Friday/);
  await call(path, { id: otherTour.id }, "DELETE");
  await call(path, { ...rule, percent: 10 }, "PATCH");
  assert.equal((await savedRules()).find(({ id }) => id === rule.id).percent, 10);
  assert.match((await lastMinuteQuote()).bookingNote, /^Offerta precedente/);
  await call(path, { id: "legacy" }, "DELETE");
  const tourSettings = (await call("/api/platform/admin/state", undefined, "GET")).tours
    .find(({ id }) => id === ageTour.id);
  await call("/api/platform/admin/tour", { ...tourSettings, onlineDiscounts: false }, "PUT");
  assert.equal((await lastMinuteQuote()).lastMinuteApplied, false);
  await rejectedRule({}, /offerte last-minute abilitate/);
  await call("/api/platform/admin/tour", tourSettings, "PUT");
  const discounted = await lastMinuteQuote();
  assert.match(discounted.bookingNote, /^Black Friday/);
  await call(path, { id: rule.id }, "DELETE");
  assert.deepEqual(await savedRules(), []);
  const regular = await lastMinuteQuote();
  assert.equal(regular.lastMinuteApplied, false);
  const catalogWithoutPromotions = await call("/api/platform/catalog", undefined, "GET");
  assert.equal(catalogWithoutPromotions.settings.lastMinuteEnabled, false);
  const changed = await fetch(base + "/api/platform/checkout", {
    method: "POST",
    headers: {
      "Content-Type": "application/json", Origin: base, "Idempotency-Key": crypto.randomUUID(),
    },
    body: JSON.stringify({
      ...input,
      items: input.items.slice(0, 1),
      quotedPrices: [{ totalCents: discounted.totalCents, currency: discounted.currency }],
    }),
  });
  assert.equal(changed.status, 409);
  const revised = await changed.json();
  assert.equal(revised.code, "price_changed");
  assert.equal(revised.items[0].totalCents, regular.totalCents);
  assert.equal((await call("/api/platform/admin/state", undefined, "GET")).bookings.length, 0);
  await call("/api/platform/admin/settings", state.settings, "PUT");
}

const adminCookie = cookie;
cookie = "";
const key = crypto.randomUUID();
const reviewedInput = {
  ...input,
  quotedPrices: quote.items.map(({ totalCents, currency }) => ({ totalCents, currency })),
};
const result = await call("/api/platform/checkout", reviewedInput, "POST", {
  "Idempotency-Key": key,
});
const duplicate = await call("/api/platform/checkout", reviewedInput, "POST", {
  "Idempotency-Key": key,
});
assert.equal(result.confirmationUrl, "/prenotazione/confermata");
assert.equal(result.receiptProof, duplicate.receiptProof);
assert.equal(result.manageUrl, undefined);
const token = result.receiptProof;
// No staff cookies are needed for an anonymous, read-only checkout receipt.
let receipt = await call("/api/platform/confirmation", { proof: token });
assert.equal(receipt.bookings.length, 2);
assert.equal(receipt.order.fingerprint, undefined);
assert.equal(receipt.bookings[0].tokenHash, undefined);
assert.equal(receipt.bookings[0].email, undefined);
assert.ok(
  receipt.bookings.every(
    ({ status, paymentStatus }) =>
      status === "pending" && paymentStatus === "pending",
  ),
);
assert.match(
  new URL(receipt.payment.card).searchParams.get("text"),
  /^Ciao sono \*QA Cliente\*,\n\nHo prenotato:\n\n[\s\S]+Richiedo un link di pagamento/,
);
const officeMessage = new URL(receipt.payment.office).searchParams.get("text");
const visits = receipt.bookings.map((item) => {
  const local = new Date(item.startsAt);
  const date = local.toLocaleDateString("it-IT", {
    timeZone: "Europe/Prague", day: "2-digit", month: "2-digit", year: "numeric",
  });
  const hour = local.toLocaleTimeString("it-IT", {
    timeZone: "Europe/Prague", hour: "2-digit", minute: "2-digit",
  });
  return `*${item.tourTitle}*\n- ${date} alle ore ${hour}\n- 1 Adulto\n- ${item.pnr}`;
});
assert.equal(
  officeMessage,
  `Ciao sono *QA Cliente*,\n\nHo prenotato:\n\n${visits.join("\n\n")}\n\nRichiedo un appuntamento presso il vostro ufficio per saldare il pagamento di 61,20 EUR`,
);
const b = receipt.bookings[0];
cookie = adminCookie;
const awaitingPayment = await call(
  "/api/platform/admin/state",
  undefined,
  "GET",
);
const customerReceipts = awaitingPayment.jobs.filter((job) =>
  receipt.order.pnrs.includes(job.bookingPnr) &&
  job.key.startsWith(`email:${job.bookingPnr}:Ricevuta:`),
);
assert.equal(customerReceipts.length, 2);
for (const job of customerReceipts) {
  assert.match(job.html, /email-logo\.png/);
  assert.match(job.html, /email-prague\.jpg/);
  assert.ok(job.html.includes(job.bookingPnr));
  assert.ok(job.html.includes(awaitingPayment.settings.emailFooter));
  assert.doesNotMatch(job.html, /QAHOTEL/);
}
const adminReceipts = (jobs) => jobs.filter((job) =>
  receipt.order.pnrs.includes(job.bookingPnr) &&
  job.key.startsWith(`email-admin:${job.bookingPnr}:Ricevuta:`),
);
assert.equal(adminReceipts(awaitingPayment.jobs).length, 2);
for (const job of adminReceipts(awaitingPayment.jobs)) {
  assert.equal(job.subject, "Reserva it.freetourpraga.com italiano");
  assert.match(job.text, /^Tour: /);
  assert.doesNotMatch(job.html, /email-logo\.png/);
}
if (process.env.HTTP_TEST_PRODUCTION === "1") {
  let jobs = adminReceipts(awaitingPayment.jobs);
  for (let attempt = 0; attempt < 20 && jobs.some((job) => job.status !== "sent"); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    jobs = adminReceipts((await call("/api/platform/admin/state", undefined, "GET")).jobs);
  }
  assert.deepEqual(jobs.map((job) => job.status), ["sent", "sent"]);
}
const other = receipt.bookings[1];
await call(
  "/api/platform/admin/booking",
  {
    pnr: other.pnr,
    action: "update",
    adults: 2,
    name: "QA Cliente aggiornato",
    notes: "Partecipanti aggiornati",
  },
  "PATCH",
);
const updated = (
  await call("/api/platform/admin/state", undefined, "GET")
).bookings.find((b) => b.pnr === other.pnr);
assert.equal(updated.totalGuests, 2);
assert.equal(updated.totalCents, 7410);

await call(
  "/api/platform/admin/booking",
  { pnr: b.pnr, action: "settle-order" },
  "PATCH",
);
const settled = await call("/api/platform/admin/state", undefined, "GET");
for (const booked of receipt.bookings) {
  const adminJobs = settled.jobs.filter((job) =>
    job.bookingPnr === booked.pnr && job.key.startsWith(`email-admin:${booked.pnr}:`),
  );
  assert.equal(adminJobs.length, 1);
  assert.match(adminJobs[0].key, /:Ricevuta:/);
  const confirmations = settled.jobs.filter(
    (job) => job.bookingPnr === booked.pnr && job.to === input.email && job.key.includes(":Confermata:"),
  );
  assert.equal(confirmations.length, 1);
  assert.ok(confirmations[0].text.includes(booked.meetingPoint));
  assert.match(confirmations[0].html, /Gestisci modifica o cancellazione/);
}
cookie = "";
receipt = await call("/api/platform/confirmation", { proof: token });
assert.equal(receipt.payment, null);
assert.ok(
  receipt.bookings.every(
    ({ status, paymentStatus }) =>
      status === "confirmed" && paymentStatus === "paid_link",
  ),
);

const originalSlot = input.items[0].slotId;
const target = tours[0].slots.find(
  (s) =>
    s.id !== originalSlot &&
    new Date(s.startsAt).getTime() > Date.now() + 48 * 3600000,
);
const ics = await fetch(base + `/api/calendar/booking/${b.pnr}?token=${token}`);
assert.equal(ics.status, 200);
assert.match(await ics.text(), /BEGIN:VCALENDAR/);
for (const path of [
  `/api/platform/customer/${token}`,
  `/api/platform/customer/${token}/cancel`,
  `/api/platform/customer/${token}/move`,
]) {
  console.log(`E2E retired endpoint ${path}`);
  const r = await fetch(base + path, {
    signal: AbortSignal.timeout(90000),
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      pnr: b.pnr,
      reason: "unauthorized",
      slotId: target.id,
    }),
  });
  assert.equal(r.status, 410);
}
assert.equal(
  (
    await fetch(base + "/api/platform/admin/booking", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pnr: b.pnr,
        action: "cancel",
        reason: "anonymous",
      }),
    })
  ).status,
  401,
);
cookie = adminCookie;
assert.equal(
  (await fetch(base + "/admin/sito", { headers: { Cookie: cookie } })).status,
  200,
);
const managementState = await call(
  "/api/platform/admin/state",
  undefined,
  "GET",
);
const email = managementState.jobs.find(
  (j) => j.type === "email" && j.bookingPnr === b.pnr,
);
const match = email.text.match(
  /\/gestisci-prenotazione\/(FTP-[^/\s]+)\/([A-Za-z0-9_-]{43})/,
);
assert.ok(match);
const managementProof = match[2];
const managementPage = await fetch(base + match[0]);
assert.equal(managementPage.status, 200);
assert.equal(managementPage.headers.get("referrer-policy"), "no-referrer");
cookie = "";
let managed = await call("/api/platform/manage/" + b.pnr, {
  proof: managementProof,
});
assert.equal(managed.pnr, b.pnr);
assert.equal(managed.canMove, true);
const denied = await fetch(
  base + "/api/platform/manage/" + receipt.bookings[1].pnr,
  {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ proof: managementProof }),
  },
);
assert.equal(denied.status, 404);
const retiredConsent = await fetch(base + "/api/platform/manage/" + b.pnr, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    proof: managementProof,
    action: "consent",
    consent: false,
  }),
});
assert.equal(retiredConsent.status, 400);

managed = await call("/api/platform/manage/" + b.pnr, {
  proof: managementProof,
  action: "move",
  slotId: target.id,
});
assert.equal(managed.slotId, target.id);
const managedIcs = await fetch(base + managed.calendarUrl);
assert.equal(managedIcs.status, 200);
assert.match(await managedIcs.text(), /BEGIN:VCALENDAR/);
managed = await call("/api/platform/manage/" + b.pnr, {
  proof: managementProof,
  action: "cancel",
  reason: "Cambio programma",
});
assert.equal(managed.status, "cancelled");
await call("/api/platform/manage/" + b.pnr, {
  proof: managementProof,
  action: "cancel",
  reason: "Ripetizione idempotente",
});
cookie = adminCookie;
const after = (await call("/api/platform/catalog", undefined, "GET")).tours;
assert.equal(after[0].slots.find((s) => s.id === originalSlot).reserved, 0);
assert.equal(after[0].slots.find((s) => s.id === target.id).reserved, 0);
await call(
  "/api/platform/admin/booking",
  {
    pnr: other.pnr,
    action: "update",
    status: "present",
    paymentStatus: "paid",
    notes: "Incasso test",
  },
  "PATCH",
);
await call("/api/platform/admin/commissions/pay", { code: "QAHOTEL" });
const final = await call("/api/platform/admin/state", undefined, "GET");
assert.equal(
  final.bookings.find((b) => b.pnr === other.pnr).commissionPaid,
  false, // A future departure cannot mature a commission, even if staff mark attendance early.
);
await call(
  "/api/platform/admin/page",
  {
    key: "contatti",
    page: {
      title: "Contatti QA verificati",
      subtitle: "QA",
      body: "Testo salvato sul server.",
      seoTitle: "SEO QA",
      seoDescription: "Descrizione SEO QA",
      published: true,
    },
  },
  "PUT",
);
const contact = await (await fetch(base + "/contatti")).text();
assert.match(contact, /Contatti QA verificati/);
assert.match(contact, /SEO QA/);
assert.match(contact, /Invia richiesta/);
{
  const image = await fetch(base + "/api/platform/admin/media", {
    method: "POST",
    headers: { Cookie: cookie, Origin: base, "Content-Type": "image/png" },
    body: await sharp({
      create: { width: 2, height: 2, channels: 3, background: "#1268d6" },
    })
      .png()
      .toBuffer(),
  });
  const media = await image.json();
  assert.equal(image.status, 200, JSON.stringify(media));
  assert.match(media.url, /^\/api\/media\/[-a-f0-9]{36}\.webp$/);
  const downloaded = await fetch(base + media.url);
  assert.equal(downloaded.status, 200);
  assert.equal(downloaded.headers.get("content-type"), "image/webp");
  assert.equal(downloaded.headers.get("x-robots-tag"), null);
  assert.match(
    downloaded.headers.get("cache-control") || "",
    /max-age=31536000/,
  );
  if (process.env.HTTP_TEST_PRODUCTION !== "1")
    await rm(`.data/media/${media.url.split("/").pop()}`);
}
const cms = (await call("/api/platform/admin/state", undefined, "GET"))
  .siteContent;
cms.globals.footerText = "Footer pubblicato dal gestionale QA";
cms.globals.email = "assistenza-qa@example.com";
cms.home.trustTitle = "Titolo fiducia modificato QA";
cms.faqs = [{ q: "Domanda QA pubblicata?", a: "Risposta QA dal backend." }];
cms.gallery[0].title = "Foto QA dal gestionale";
await call("/api/platform/admin/site-content", cms, "PUT");
const home = await (await fetch(base + "/")).text();
assert.match(home, /Footer pubblicato dal gestionale QA/);
assert.match(home, /Titolo fiducia modificato QA/);

assert.match(home, /Foto QA dal gestionale/);
assert.match(home, /assistenza-qa@example.com/);
const faq = await (await fetch(base + "/faq")).text();
assert.match(faq, /Domanda QA pubblicata/);
assert.match(faq, /Risposta QA dal backend/);
const ai = await (await fetch(base + "/ai-context.json")).json();
assert.equal(ai.faq[0].a, "Risposta QA dal backend.");
if (process.env.HTTP_TEST_PRODUCTION === "1") {
  assert.doesNotMatch(home, /fonts\.googleapis\.com/);
  const styles = [...home.matchAll(/href="([^" ]+\.css[^" ]*)"/g)].map(
    (m) => m[1],
  );
  assert.ok(styles.length);
  let fontFiles = [];
  for (const style of styles) {
    const r = await fetch(new URL(style, base));
    assert.equal(r.status, 200);
    const css = await r.text();
    fontFiles.push(
      ...[...css.matchAll(/url\(["']?([^"')]+\.woff2)["']?\)/g)].map((m) =>
        new URL(m[1], new URL(style, base)).toString(),
      ),
    );
  }
  assert.ok(fontFiles.length, "Bundled fonts must be present");
  for (const url of [...new Set(fontFiles)].slice(0, 2)) {
    const r = await fetch(url);
    assert.equal(r.status, 200);
    assert.ok((await r.arrayBuffer()).byteLength > 1000);
  }
}
const operatorLogin = await fetch(base + "/api/platform/login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    email: "operator@freetourpraga.local",
    password: "PragaLocale!2026",
  }),
});
assert.equal(operatorLogin.status, 200);
const operatorCookie = operatorLogin.headers.get("set-cookie").split(";")[0];
// Peer model: tutti gli account staff hanno gli stessi permessi.
const peerPublish = await fetch(base + "/api/platform/admin/site-content", {
  method: "PUT",
  headers: { "Content-Type": "application/json", Cookie: operatorCookie },
  body: JSON.stringify(cms),
});
assert.equal(peerPublish.status, 200);
const staffList = await fetch(base + "/api/platform/admin/staff", {
  headers: { Cookie: cookie },
});
assert.equal(staffList.status, 200);
const staffBody = await staffList.json();
assert.ok(Array.isArray(staffBody.users) && staffBody.users.length >= 2);
const created = await fetch(base + "/api/platform/admin/staff", {
  method: "POST",
  headers: { "Content-Type": "application/json", Cookie: cookie },
  body: JSON.stringify({
    email: "nuovo.staff@freetourpraga.local",
    password: "NuovaPass!2026",
    name: "Nuovo",
  }),
});
assert.equal(created.status, 200);
const createdUsers = (await created.json()).users;
const newbie = createdUsers.find(
  (u) => u.email === "nuovo.staff@freetourpraga.local",
);
assert.ok(newbie);
const paused = await fetch(base + "/api/platform/admin/staff", {
  method: "PATCH",
  headers: { "Content-Type": "application/json", Cookie: cookie },
  body: JSON.stringify({ id: newbie.id, paused: true }),
});
assert.equal(paused.status, 200);
const pausedLogin = await fetch(base + "/api/platform/login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    email: "nuovo.staff@freetourpraga.local",
    password: "NuovaPass!2026",
  }),
});
assert.equal(pausedLogin.status, 403);
const badContent = await fetch(base + "/api/platform/admin/site-content", {
  method: "PUT",
  headers: { "Content-Type": "application/json", Cookie: cookie },
  body: JSON.stringify({
    ...cms,
    globals: {
      ...cms.globals,
      socialLinks: [{ label: "Unsafe", url: "javascript:alert(1)" }],
    },
  }),
});
assert.equal(badContent.status, 400);
await call(
  "/api/platform/admin/booking",
  { pnr: other.pnr, action: "cancel", reason: "Rimborso contanti QA" },
  "PATCH",
);
await call(
  "/api/platform/admin/booking",
  { pnr: other.pnr, action: "refund-record", confirmRefund: true },
  "PATCH",
);
const refunded = (
  await call("/api/platform/admin/state", undefined, "GET")
).bookings.find((b) => b.pnr === other.pnr);
assert.equal(refunded.paymentStatus, "paid_link");
assert.equal(refunded.refundStatus, "succeeded");
const archiveId = "qa-archive-tour";
const archiveTour = await call("/api/platform/admin/tour", {
  ...state.tours[1], id: archiveId, slug: archiveId, canonicalPath: undefined,
  slots: [{ ...state.tours[1].slots[0], id: archiveId + "-slot", tourId: archiveId, reserved: 0 }],
}, "PUT");
const historical = await call("/api/platform/admin/manual", {
  ...input, affiliateCode: "", items: [{ tourSlug: archiveTour.slug, slotId: archiveTour.slots[0].id, adults: 1 }], paymentMethod: "cash",
});
await call(
  "/api/platform/admin/tour",
  { id: archiveTour.id, published: false },
  "PATCH",
);
assert.ok(
  !(await call("/api/platform/catalog", undefined, "GET")).tours.some(
    ({ id }) => id === archiveTour.id,
  ),
);
await call(
  "/api/platform/admin/tour",
  { id: archiveTour.id, published: true },
  "PATCH",
);
await call(
  "/api/platform/admin/tour",
  { id: archiveTour.id, archiveConfirmed: true },
  "DELETE",
);
const archivedState = await call("/api/platform/admin/state", undefined, "GET");
assert.ok(archivedState.bookings.some(({ pnr, tourSlug }) => pnr === historical.pnrs[0] && tourSlug === archiveId));
assert.ok(
  archivedState.tours.find(({ id }) => id === archiveTour.id).archivedAt,
);
assert.equal(
  archivedState.bookings.find(({ pnr }) => pnr === other.pnr).paymentStatus,
  "paid_link",
);

const csv = await fetch(base + "/api/platform/admin/export", {
  headers: { Cookie: cookie },
});
assert.equal(csv.status, 200);
const csvBody = await csv.text();
assert.match(csvBody, /QA Cliente/);
assert.match(csvBody, /"Prezzo manuale";"Totale";"Pagato"/);
assert.doesNotMatch(csvBody, /;"\d+[,.]\d{2}";/);
// An active staff peer can update category quantities, merchant totals and payments.
cookie = operatorCookie;
const manageState = await call("/api/platform/admin/state", undefined, "GET");
const manageTour = manageState.tours.find(({ id }) => id === tours[0].id);
const departure = manageTour.slots.find(({ id }) => id === originalSlot);
const updatedTour = {
  ...manageTour,
  bookingCode: "CV",
  priceCategories: [
    { id: "adults", label: "Adulti", priceCents: 3000 },
    { id: "children", label: "Bambini", priceCents: 1200 },
  ],
  refundBands: { fullHours: 48, halfHours: 12, zeroHours: 0 },
  slots: manageTour.slots.map((slot) => slot.id === departure.id ? { ...slot, capacity: 3 } : slot),
};
await call("/api/platform/admin/tour", updatedTour, "PUT");
const mailSettings = structuredClone(manageState.settings);
mailSettings.emailTemplates.confirmed.from = "conferme@example.com";
mailSettings.emailTemplates.confirmed.recipients = ["archivio@example.com"];
mailSettings.emailTemplates.inquiry.from = "richieste@example.com";
mailSettings.emailTemplates.inquiry.recipients = ["gruppi@example.com", "supporto@example.com"];
await call("/api/platform/admin/settings", mailSettings, "PUT");
const manualPayload = {
  ...input, affiliateCode: "", email: "personale-qa@example.com",
  items: [{
    tourSlug: manageTour.slug, slotId: departure.id, adults: 1,
    participants: [{ categoryId: "adults", quantity: 1 }, { categoryId: "children", quantity: 0 }],
  }],
  paymentMethod: "cash",
};
const firstManual = await call("/api/platform/admin/manual", manualPayload);
const secondManual = await call("/api/platform/admin/manual", manualPayload);
assert.match(firstManual.pnrs[0], /^FTP-CV-\d{7}$/);
assert.equal(Number(secondManual.pnrs[0].slice(-7)), Number(firstManual.pnrs[0].slice(-7)) + 1);
const change = (pnr) => fetch(base + "/api/platform/admin/booking", {
  method: "PATCH",
  headers: { "Content-Type": "application/json", Origin: base, Cookie: cookie },
  body: JSON.stringify({ pnr, action: "update", quantities: { children: 1 } }),
});
const attempts = await Promise.all([change(firstManual.pnrs[0]), change(secondManual.pnrs[0])]);
assert.deepEqual(attempts.map(({ status }) => status).sort(), [200, 409]);
const pnr = attempts[0].ok ? firstManual.pnrs[0] : secondManual.pnrs[0];
const modify = (rest) => call("/api/platform/admin/booking", { pnr, action: "update", ...rest }, "PATCH");
const paid = await modify({
  status: "confirmed", paymentStatus: "partially_paid", paidCents: 1500, manualTotalCents: 3900,
});
assert.equal(paid.subtotalCents, 4200);
assert.equal(paid.totalCents, 3900);
assert.equal(paid.paidCents, 1500);
assert.equal(paid.paymentStatus, "partially_paid");
const restored = await modify({ manualTotalCents: null, quantities: { children: 0 }, notify: true });
assert.equal(restored.totalCents, 3000);
assert.equal(restored.paidCents, 1500);
assert.equal((await modify({ paymentStatus: "paid_office" })).paidCents, 3000);
await call("/api/platform/inquiry", {
  name: "Ospite QA", email: "ospite@example.com", phone: "+393331234567",
  message: "Richiesta per un gruppo QA", type: "privato", privacy: true,
});
const delivery = (await call("/api/platform/admin/state", undefined, "GET")).jobs;
const receiptMail = delivery.find((job) => job.bookingPnr === pnr && job.key.includes(":Ricevuta:") && job.to === manualPayload.email);
assert.ok(receiptMail);
const confirmedMail = delivery.find((job) => job.bookingPnr === pnr && job.key.includes(":Confermata:") && job.to === manualPayload.email);
assert.equal(confirmedMail.from, "conferme@example.com");
assert.equal(confirmedMail.bcc, "archivio@example.com");
const changeMail = delivery.find((job) => job.bookingPnr === pnr && job.key.includes(":Aggiornata:"));
assert.match(changeMail.subject, /^Prenotazione aggiornata/);
const inquiryMail = delivery.find((job) => job.key.startsWith("inquiry:") && job.replyTo === "ospite@example.com");
assert.equal(inquiryMail.from, "richieste@example.com");
assert.equal(inquiryMail.to, "gruppi@example.com,supporto@example.com");
const imageImport = await call("/api/platform/admin/media", { source: "/images/reviews/pavel-reviewer.jpg" });
assert.match(imageImport.url, /\.webp$/);
assert.equal((await fetch(base + imageImport.url)).headers.get("content-type"), "image/webp");
if (process.env.HTTP_TEST_PRODUCTION !== "1")
  await rm(`.data/media/${imageImport.url.split("/").pop()}`);

// Long weekly schedules are saved as rules. Manual departures remain in the calendar.
const longScheduleId = "qa-long-weekly-schedule";
const extra = { ...departure, id: "extra:qa-long-weekly-schedule", tourId: longScheduleId };
const longSchedule = await call("/api/platform/admin/tour", {
  ...manageTour,
  id: longScheduleId,
  slug: longScheduleId,
  canonicalPath: undefined,
  published: false,
  calendarRules: [],
  closures: [],
  annualClosures: [],
  weeklySchedules: [{
    from: new Date().toISOString().slice(0, 10),
    to: new Date(Date.now() + 16 * 365 * 86400000).toISOString().slice(0, 10),
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    times: ["10:00"],
    capacity: 14,
  }],
  slots: [extra],
}, "PUT");
assert.ok(longSchedule.slots.length > 5000);
const savedLongSchedule = await call("/api/platform/admin/tour", {
  ...longSchedule,
  weeklySchedules: [{ ...longSchedule.weeklySchedules[0], capacity: 25 }],
  slots: undefined,
}, "PUT");
assert.equal(savedLongSchedule.slots.length, longSchedule.slots.length);
assert.ok(savedLongSchedule.slots.some((slot) => slot.id === extra.id && slot.capacity === extra.capacity));
assert.ok(savedLongSchedule.slots.some((slot) => slot.id.startsWith("schedule:") && slot.capacity === 25));

console.log(
  "PASS E2E: anonymous checkout, read-only receipt, no customer account, scoped booking self-service, staff operations, configurable pricing/policy/ages, affiliate/QR, calendar, commissions, CMS globals/home/FAQ/gallery/SEO, image upload, CSV. No external delivery performed.",
);
