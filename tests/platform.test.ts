import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import {
  transaction,
  readState,
  initialState,
  database,
} from "../src/lib/platform/store";
import {
  createOrder,
  confirmOrder,
  cancelReservation,
  restoreReservation,
  moveReservation,
  orderConfirmation,
  quote,
  releaseExpired,
} from "../src/lib/platform/booking";
import { checkoutSchema, publicCheckoutSchema, tourSchema } from "../src/lib/platform/validation";
import { calendarOperation } from "../src/lib/platform/calendar-operations";
import { lastMinuteRuleIssue } from "../src/lib/platform/last-minute";
import { bookingsReceivedOn } from "../src/lib/platform/time";
import { generateScheduledSlots, publicTour } from "../src/lib/platform/scheduling";
import { couponUsage } from "../src/lib/platform/coupons";
let temp: string;
before(async () => {
  if (process.env.TEST_POSTGRES === "1") {
    assert.match(process.env.DATABASE_URL || "", /\/ftp_test_[a-z0-9_]+/);
    process.env.PLATFORM_STORAGE = "postgres";
  } else {
    temp = await mkdtemp(join(tmpdir(), "ftp-test-"));
    process.env.PLATFORM_STORAGE = "local";
    process.env.PLATFORM_DATA_FILE = join(temp, "state.json");
  }
  await transaction((s) => {
    Object.assign(s, initialState());
    for (const t of s.tours)
      for (const slot of t.slots) {
        slot.startsAt = new Date(Date.now() + 7 * 86400000).toISOString();
        slot.endsAt = new Date(
          Date.now() + 7 * 86400000 + 7200000,
        ).toISOString();
        slot.reserved = 0;
      }
  });
});
after(async () => {
  if (temp) await rm(temp, { recursive: true, force: true });
  else await database().$disconnect();
});
function input(slotId = "old-town-1", tourSlug = "citta-vecchia-ponte-carlo") {
  return checkoutSchema.parse({
    items: [{ tourSlug, slotId, adults: 1 }],
    name: "Test Cliente",
    email: "cliente@example.com",
    phone: "+393331234567",
    paymentMethod: "cash",
    termsAccepted: true,
    whatsappConsent: true,
  });
}
test("validation rejects negative or fractional participants and missing consent", () => {
  assert.throws(() =>
    checkoutSchema.parse({
      ...input(),
      items: [{ ...input().items[0], adults: -1 }],
    }),
  );
  assert.throws(() =>
    checkoutSchema.parse({
      ...input(),
      items: [{ ...input().items[0], adults: 1.5 }],
    }),
  );
  assert.throws(() =>
    checkoutSchema.parse({ ...input(), termsAccepted: false }),
  );
});
test("server recalculates multi-tour discount; client amounts cannot change it", async () => {
  const s = await readState();
  const i = {
    ...input(),
    items: [
      input().items[0],
      input("castle-1", "castello-praga-mala-strana").items[0],
    ],
  };
  const q = quote(s, i);
  assert.equal(
    q.reduce((n, x) => n + x.totalCents, 0),
    6120,
  );
});
test("coupon quotes preserve the better package price and checkout consumes the last use once", async () => {
  const promo = { id: randomUUID(), code: "PRAGA20", percent: 20, active: true, maxUses: 1 };
  const slotId = "coupon-test-slot";
  await transaction((s) => {
    s.coupons = [promo];
    s.tours[0].slots.push({ ...s.tours[0].slots[1], id: slotId });
  });
  const checkout = publicCheckoutSchema.parse({ ...input(slotId), couponCode: " praga20 " });
  const state = await readState();
  const [quoted] = quote(state, checkout);
  assert.equal(quoted.discountCents, 580);
  assert.equal(quoted.totalCents, 2320);
  assert.equal(quoted.coupon?.code, "PRAGA20");
  assert.equal(couponUsage(state.orders)[promo.id], undefined);
  const limited = { ...checkout, items: [...checkout.items, ...input("castle-1", "castello-praga-mala-strana").items] };
  assert.throws(() => quote({ ...state, coupons: [{ ...promo, percent: 5 }] }, limited), /pacchetto è più conveniente/);
  assert.throws(() => quote({ ...state, coupons: [{ ...promo, startsOn: "2099-01-01" }] }, checkout), /validità/);
  const discountedTour = {
    ...state.tours[0],
    seasonalOffers: [{ id: "season", from: "2000-01-01", to: "2099-12-31", percent: 15 }],
  };
  assert.throws(() => quote({ ...state, tours: [discountedTour, ...state.tours.slice(1)] }, checkout), /senza offerte/);
  const keys = [randomUUID(), randomUUID()];
  const attempts = await Promise.allSettled(keys.map((key) => createOrder(checkout, key)));
  assert.equal(attempts.filter(({ status }) => status === "fulfilled").length, 1);
  const rejected = attempts.find((attempt) => attempt.status === "rejected");
  assert.match(rejected?.reason.message ?? "", /limite di utilizzi/);
  const again = await createOrder(checkout, keys[attempts.findIndex(({ status }) => status === "fulfilled")]);
  assert.equal(again.coupon?.id, promo.id);
  assert.equal(couponUsage((await readState()).orders)[promo.id], 1);
});
test("opening dates restores bookability for the configured Prague Castle free tour", () => {
  const state = initialState();
  const tour = structuredClone(state.tours[0]);
  tour.id = "free-tour-castello-praga-test";
  tour.slug = "free-tour-castello-praga";
  delete tour.isFreeTour;
  tour.basePriceCents = 0;
  tour.operationalReviewRequired = true;
  tour.meetingAddress = "Hradčanské náměstí, Praha";
  tour.weeklySchedules = [];
  state.tours.push(tour);
  calendarOperation(state, {
    tourIds: [tour.id],
    from: "2099-01-02",
    to: "2099-01-02",
    weekdays: [5],
    times: ["10:30"],
    action: "open",
    capacity: 25,
  });
  assert.equal(tour.operationalReviewRequired, false);
  assert.equal(tour.slots.some((slot) => slot.startsAt.startsWith("2099-01-02")), true);
});
test("existing opened Castle free-tour dates clear the legacy review hold on state hydration", () => {
  const tour = structuredClone(initialState().tours[0]);
  tour.slug = "free-tour-castello-praga";
  delete tour.isFreeTour;
  tour.basePriceCents = 0;
  tour.published = true;
  tour.operationalReviewRequired = true;
  tour.meetingAddress = "Hradčanské náměstí, Praha";
  tour.weeklySchedules = [{
    from: "2027-02-14",
    to: "2027-02-14",
    weekdays: [0],
    times: ["10:30"],
    capacity: 25,
  }];
  generateScheduledSlots(tour, Date.parse("2026-12-02T12:00:00Z"));
  const catalogTour = publicTour(initialState(), tour);
  assert.equal(catalogTour.operationalReviewRequired, false);
  assert.ok(catalogTour.slots.some((slot) => slot.startsAt.startsWith("2027-02-14")));
});
test("today's overview uses booking receipt date, includes expired rows and ignores departure date", () => {
  const rows = [
    { createdAt: "2026-12-02T00:30:00Z", startsAt: "2027-02-13T09:00:00Z", status: "cancelled" },
    { createdAt: "2026-12-02T01:30:00Z", startsAt: "2027-03-13T09:00:00Z", status: "pending" },
    { createdAt: "2026-12-01T22:30:00Z", startsAt: "2027-02-13T09:00:00Z", status: "pending" },
  ];
  assert.deepEqual(bookingsReceivedOn(rows, "2026-12-02"), rows.slice(0, 2));
});
test("concurrent requests cannot oversell inventory", async () => {
  await transaction((s) => {
    s.tours[0].slots[0].capacity = 5;
  });
  const results = await Promise.allSettled(
    Array.from({ length: 12 }, () => createOrder(input(), randomUUID())),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 5);
  const s = await readState();
  assert.equal(s.tours[0].slots[0].reserved, 5);
  assert.equal(s.bookings.filter((b) => b.slotId === "old-town-1").length, 5);
});
test("idempotency prevents duplicate bookings and rejects changed payload", async () => {
  const key = randomUUID();
  const one = await createOrder(input("old-town-2"), key);
  const two = await createOrder(input("old-town-2"), key);
  assert.equal(one.id, two.id);
  await assert.rejects(() =>
    createOrder({ ...input("old-town-2"), name: "Altra Persona" }, key),
  );
});
test("cancellation requires authorization and releases seats once", async () => {
  const o = await createOrder(input("old-town-2"), randomUUID());
  const before = (await readState()).tours[0].slots[1].reserved;
  await assert.rejects(() => cancelReservation(o.pnrs[0], "Test", ""));
  await cancelReservation(o.pnrs[0], "Cambio programma", "qa-staff");
  await cancelReservation(o.pnrs[0], "Di nuovo", "qa-staff");
  assert.equal((await readState()).tours[0].slots[1].reserved, before - 1);
});
test("move is atomic and handles full target without releasing original", async () => {
  const o = await createOrder(input("old-town-2"), randomUUID());
  await assert.rejects(() =>
    moveReservation(o.pnrs[0], "old-town-1", "qa-staff"),
  );
  assert.equal(
    (await readState()).bookings.find((b) => b.orderId === o.id)!.slotId,
    "old-town-2",
  );
  await moveReservation(o.pnrs[0], "old-town-3", "qa-staff");
  assert.equal(
    (await readState()).bookings.find((b) => b.orderId === o.id)!.slotId,
    "old-town-3",
  );
});
test("dated last-minute rules reject a booking cutoff that covers the entire day", async () => {
  const { tours } = await readState();
  const day = { from: "2026-12-15", to: "2026-12-15" };
  const rule = {
    id: "legacy", name: "Promo di un giorno", percent: 20, enabled: true, hours: 12,
    tourIds: [tours[0].id], dates: { bookings: day, departures: day },
  };
  assert.match(lastMinuteRuleIssue(rule, [{ ...tours[0], bookingCutoffHours: 24 }]), /precede l’apertura/);
  assert.equal(lastMinuteRuleIssue(rule, [{ ...tours[0], bookingCutoffHours: 23 }]), "");
});
test("last-minute discount applies inside the commercial window", async () => {
  await transaction((s) => {
    s.settings.lastMinuteEnabled = true;
    s.settings.lastMinuteHours = 48;
    s.settings.lastMinuteDiscountPercent = 20;
    s.settings.lastMinuteTourIds = [];
    const slot = s.tours[0].slots.find((x) => x.id === "old-town-4")!;
    slot.startsAt = new Date(Date.now() + 24 * 3600000).toISOString();
    slot.endsAt = new Date(Date.now() + 26 * 3600000).toISOString();
    slot.reserved = 0;
    s.tours[0].bookingCutoffHours = 2;
  });
  const s = await readState();
  const q = quote(s, input("old-town-4"));
  assert.equal(q[0].lastMinuteApplied, true);
  assert.equal(q[0].totalCents, Math.round(2900 * 0.8));
  const listed = publicTour(s, s.tours[0]);
  const slot = listed.slots.find(({ id }) => id === "old-town-4")!;
  assert.equal(slot.lastMinutePercent, 20);
  assert.deepEqual(listed.lastMinuteOffer, { startsAt: slot.startsAt, percent: 20, name: s.settings.lastMinuteName || "Tariffa last-minute" });
  const soldOut = { ...s.tours[0], slots: [{ ...slot, lastMinutePercent: undefined, reserved: slot.capacity }] };
  assert.equal(publicTour(s, soldOut).lastMinuteOffer, undefined);
  const regular = input("castle-1", "castello-praga-mala-strana");
  assert.deepEqual(
    quote(s, { ...regular, items: [...regular.items, ...input("old-town-4").items] })
      .map(({ discountCents }) => discountCents),
    [0, 0],
  );
  assert.equal(
    quote({ ...s, settings: { ...s.settings, lastMinuteHours: 12 } }, input("old-town-4"))[0].lastMinuteApplied,
    false,
  );
  await transaction((s) => {
    s.settings.lastMinuteTourIds = ["other-tour"];
  });
  assert.equal(
    quote(await readState(), input("old-town-4"))[0].lastMinuteApplied,
    false,
  );
  await transaction((s) => {
    s.settings.lastMinuteTourIds = [s.tours[0].id];
  });
  assert.equal(
    quote(await readState(), input("old-town-4"))[0].lastMinuteApplied,
    true,
  );
  await transaction((s) => {
    s.settings.lastMinuteEnabled = false;
    s.settings.lastMinuteDiscountPercent = 0;
    s.settings.lastMinuteTourIds = [];
    const slot = s.tours[0].slots.find((x) => x.id === "old-town-4")!;
    slot.startsAt = new Date(Date.now() + 12 * 86400000).toISOString();
    slot.endsAt = new Date(Date.now() + 12 * 86400000 + 7200000).toISOString();
  });
});
test("commission recorded server side and removed on cancellation", async () => {
  await transaction((s) =>
    s.affiliates.push({
      code: "HOTELTEST",
      name: "Hotel Test",
      email: "hotel@example.com",
      type: "hotel",
      commissionPercent: 10,
      active: true,
    }),
  );
  const o = await createOrder(
    { ...input("old-town-4"), affiliateCode: "HOTELTEST" },
    randomUUID(),
  );
  const b = (await readState()).bookings.find((b) => b.orderId === o.id)!;
  assert.equal(b.commissionCents, 290);
  await cancelReservation(b.pnr, "Test", "qa-staff");
  assert.equal(
    (await readState()).bookings.find((b) => b.orderId === o.id)!
      .commissionCents,
    0,
  );
});
test("unpaid hold expiry releases inventory and emails the guest", async () => {
  await transaction((s) => {
    const b = s.bookings.find((booking) => booking.slotId === "old-town-1" && booking.status !== "cancelled")!;
    const o = s.orders.find((order) => order.id === b.orderId)!;
    b.status = "pending";
    b.paymentMethod = "whatsapp";
    b.paymentStatus = "pending";
    o.expiresAt = new Date(0).toISOString();
    const before = s.tours[0].slots[0].reserved;
    releaseExpired(s);
    assert.equal(s.tours[0].slots[0].reserved, before - 1);
    assert.equal(b.status, "cancelled");
    const mail = s.jobs.find(
      (job) =>
        job.bookingPnr === b.pnr &&
        job.to === b.email &&
        job.key.includes(":Scaduta:"),
    );
    assert.ok(mail);
    assert.match(mail!.subject!, /scaduta/i);
    assert.match(mail!.text!, /posti riservati sono stati liberati/i);
  });
});
test("awaiting_payment holds do not expire automatically", async () => {
  const order = await createOrder(
    publicCheckoutSchema.parse(input("old-town-4")),
    randomUUID(),
  );
  await transaction((s) => {
    const b = s.bookings.find((booking) => booking.orderId === order.id)!;
    const o = s.orders.find((row) => row.id === order.id)!;
    b.status = "awaiting_payment";
    b.paymentMethod = "whatsapp";
    b.paymentStatus = "pending";
    o.expiresAt = new Date(0).toISOString();
    const slot = s.tours[0].slots.find(({ id }) => id === b.slotId)!;
    const before = slot.reserved;
    releaseExpired(s);
    assert.equal(b.status, "awaiting_payment");
    assert.equal(slot.reserved, before);
    // Cleanup so later fixtures keep predictable inventory.
    slot.reserved = Math.max(0, slot.reserved - b.totalGuests);
    b.status = "cancelled";
    b.paymentStatus = "failed";
  });
});
test("mixed checkout acknowledges all items and only expires held seats awaiting WhatsApp payment", async () => {
  const freeTour = "free-checkout-fixture";
  const freeSlot = "free-checkout-fixture-1";
  await transaction((s) => {
    s.settings.paymentHoldMinutes = 90;
    const [source] = s.tours;
    s.tours.push({
      ...source,
      id: freeTour,
      slug: freeTour,
      basePriceCents: 0,
      isFreeTour: true,
      slots: [{ ...source.slots[2], id: freeSlot, tourId: freeTour, reserved: 0 }],
    });
  });
  const freeInput = input(freeSlot, freeTour);
  const freeOrder = await createOrder(publicCheckoutSchema.parse(freeInput), randomUUID());
  assert.equal(freeOrder.totalCents, 0);
  assert.equal((await orderConfirmation(freeOrder.token)).payment, null);
  const normal = input("old-town-4");
  const order = await createOrder(publicCheckoutSchema.parse({
    ...normal,
    items: [...normal.items, input(freeSlot, freeTour).items[0]],
  }), randomUUID());
  const receipt = await orderConfirmation(order.token);
  assert.equal(order.totalCents, 2900);
  assert.equal(Date.parse(order.expiresAt) - Date.parse(order.createdAt), 90 * 60000);
  assert.equal(receipt.payment?.expiresAt, order.expiresAt);
  await transaction((s) => { s.settings.paymentHoldDisabled = true; });
  const disabled = await orderConfirmation(order.token);
  assert.equal(disabled.payment?.expiresAt, null);
  assert.equal(disabled.payment?.card, receipt.payment?.card);
  await transaction((s) => { s.settings.paymentHoldDisabled = false; });
  assert.deepEqual(receipt.bookings.map((booking) => booking.status), ["pending", "pending"]);
  const state = await readState();
  const freeBooking = state.bookings.find((booking) => booking.pnr === order.pnrs[1])!;
  const cumulative = state.jobs.filter((job) => job.orderId === order.id && job.key.startsWith("email-order-received:"));
  assert.equal(cumulative.length, 1);
  assert.match(cumulative[0].text!, /Abbiamo ricevuto/);
  assert.match(cumulative[0].text!, /NON sono ancora confermati/);
  // Nessuna email ad admin UWT né interna finché lo stato è Prenotato (§ 2.1).
  for (const pnr of order.pnrs) {
    assert.equal(state.jobs.filter((job) => job.key.startsWith(`email-admin:${pnr}:`)).length, 0);
  }
  // Al click di conferma del cliente: partono email separate al cliente, UWT e interna, con anti-duplicazione (§ 2.2 & § 2.3).
  const confirmed = await confirmOrder(order.token, "link");
  assert.equal(confirmed.alreadyConfirmed, false);
  const duplicate = await confirmOrder(order.token, "office");
  assert.equal(duplicate.alreadyConfirmed, true);
  const afterConfirm = await readState();
  for (const [index, pnr] of order.pnrs.entries()) {
    const b = afterConfirm.bookings.find((item) => item.pnr === pnr)!;
    assert.equal(b.status, "confirmed");
    assert.equal(b.requestedPaymentMethod, "link");
    const uwtJobs = afterConfirm.jobs.filter((job) => job.key.startsWith(`email-admin:${pnr}:Confermata:`));
    assert.equal(uwtJobs.length, 1);
    assert.match(uwtJobs[0].from!, /^".+  \d{2}\/\d{2}\/\d{4}" <info@it\.freetourpraga\.com>$/);
    assert.equal(uwtJobs[0].subject, "Reserva it.freetourpraga.com italiano");
    const expectedTotal = ["29 EUR", "0 EUR"][index];
    assert.ok(uwtJobs[0].text!.includes(`\nTotal a pagar: ${expectedTotal}\n`));
    assert.ok(uwtJobs[0].html!.includes(`<p>Total a pagar: ${expectedTotal}</p>`));
    assert.match(uwtJobs[0].text!, /\n\nAfiliado: \[wp_affiliates\]\n\nPacchetto: Si\n\nMensaje:\n/);
    const internalJobs = afterConfirm.jobs.filter((job) => job.key.startsWith(`email-internal:${pnr}:Confermata:`));
    assert.equal(internalJobs.length, 1);
  }
  // Ripristino manuale dopo cancellazione (§ 2.4): cancellazione mai inviata a UWT, ripristino rialloca i posti.
  await cancelReservation(order.pnrs[0], "Errore cliente", "admin@test.it");
  const afterCancel = await readState();
  const cancelJobs = afterCancel.jobs.filter((job) => job.bookingPnr === order.pnrs[0] && job.key.startsWith("email-internal-cancel:"));
  assert.equal(cancelJobs.length, 1);
  assert.doesNotMatch(cancelJobs[0].to!, /admin@unitedworldtours?\.eu/i);
  await restoreReservation(order.pnrs[0], "admin@test.it");
  const afterRestore = await readState();
  assert.equal(afterRestore.bookings.find((b) => b.pnr === order.pnrs[0])!.status, "confirmed");
  assert.equal(freeBooking.status, "pending");
  // Test hold expiry on a fresh unconfirmed order
  const expiringOrder = await createOrder(publicCheckoutSchema.parse(input("old-town-4")), randomUUID());
  const stateBeforeExpire = await readState();
  releaseExpired(stateBeforeExpire, Date.parse(expiringOrder.expiresAt) + 1);
  assert.equal(stateBeforeExpire.bookings.find((b) => b.orderId === expiringOrder.id)!.status, "cancelled");
});

test("catalog validation preserves required operational fields", async () => {
  const s = await readState();
  assert.equal(tourSchema.parse(s.tours[0]).slug, s.tours[0].slug);
  assert.throws(() =>
    tourSchema.parse({ ...s.tours[0], imageUrl: "https://evil.example/a.jpg" }),
  );
});

test("stripe payment method is rejected by checkout schema", () => {
  assert.throws(() =>
    checkoutSchema.parse({ ...input(), paymentMethod: "stripe" }),
  );
});
test("cash cancellation does not queue Stripe refunds", async () => {
  const o = await createOrder(
    input("beer-1", "birra-ceca-storie-locali"),
    randomUUID(),
  );
  const b = (await readState()).bookings.find((x) => x.orderId === o.id)!;
  await cancelReservation(b.pnr, "Rimborso test", "qa-staff");
  const latest = await readState();
  const cancelled = latest.bookings.find((x) => x.pnr === b.pnr)!;
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.refundCents || 0, 0);
  assert.equal(
    latest.jobs.filter((j) => j.type === "refund").length,
    0,
  );
});
test("Prague wall times roundtrip across winter and summer; DST gap rejected", async () => {
  const { pragueInstant, pragueLocal } =
    await import("../src/lib/platform/time");
  assert.equal(pragueInstant("2026-12-01T10:00"), "2026-12-01T09:00:00.000Z");
  assert.equal(pragueInstant("2026-07-01T10:00"), "2026-07-01T08:00:00.000Z");
  assert.equal(pragueLocal("2026-12-01T09:00:00.000Z"), "2026-12-01T10:00");
  assert.throws(() => pragueInstant("2026-03-29T02:30"));
});

test("missing providers keep jobs retryable, never report a simulated delivery", async () => {
  delete process.env.SMTP_HOST;
  delete process.env.TWILIO_ACCOUNT_SID;
  delete process.env.STRIPE_SECRET_KEY;
  const { runJobs } = await import("../src/lib/platform/providers");
  await runJobs();
  const s = await readState();
  assert.ok(
    s.jobs.some(
      (j) => j.type === "email" && j.attempts > 0 && j.status === "queued",
    ),
  );
  assert.equal(
    s.jobs.filter((j) => j.type === "email" && j.status === "sent").length,
    0,
  );
});
test("personal data retention removes tokens and queued customer content", async () => {
  const { maintainPrivacy } = await import("../src/lib/platform/maintenance");
  await transaction((s) => {
    const b = s.bookings[0];
    const t = s.tours.find((t) => t.slug === b.tourSlug)!;
    const slot = t.slots.find((x) => x.id === b.slotId)!;
    slot.startsAt = new Date(Date.now() - 800 * 86400000).toISOString();
  });
  const result = await maintainPrivacy();
  assert.ok(result.cleaned > 0);
  const s = await readState();
  assert.equal(s.bookings[0].name, "Dati rimossi");
  assert.equal(s.bookings[0].tokenHash, "");
});

test("commercial rules are read from persisted backend settings and frozen on bookings", async () => {
  await transaction((s) => {
    s.settings.multiTourPercent = 15;
    s.settings.cancellationHours = 48;
    s.settings.lateRefundPercent = 25;
    const slot = s.tours
      .find((t) => t.id === "beer")!
      .slots.find((x) => x.id === "beer-2")!;
    slot.startsAt = new Date(Date.now() + 36 * 3600000).toISOString();
    slot.endsAt = new Date(Date.now() + 38 * 3600000).toISOString();
  });
  const s = await readState();
  const items = [
    input("castle-2", "castello-praga-mala-strana").items[0],
    input("beer-2", "birra-ceca-storie-locali").items[0],
  ];
  assert.equal(
    quote(s, { items, affiliateCode: "" }).reduce(
      (n, x) => n + x.totalCents,
      0,
    ),
    6205,
  );
  const o = await createOrder(
    input("beer-2", "birra-ceca-storie-locali"),
    randomUUID(),
  );
  await transaction((s) => {
    const b = s.bookings.find((b) => b.orderId === o.id)!;
    b.paymentStatus = "paid";
    s.settings.cancellationHours = 0;
    s.settings.lateRefundPercent = 100;
  });
  await cancelReservation(o.pnrs[0], "Policy test", "qa-staff");
  const b = (await readState()).bookings.find((b) => b.orderId === o.id)!;
  assert.equal(b.refundCents, 850);
  assert.equal(b.refundStatus, "manual");
  assert.equal(b.policy!.cancellationHours, 48);
});
test("cart persists in localStorage of the same browser and is isolated from another browser", async () => {
  const { addToCart, getCartItems, clearCart } =
    await import("../src/lib/cart");
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  const browser = () => {
    const data = new Map<string, string>();
    return {
      localStorage: {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => data.set(k, v),
      },
      dispatchEvent: () => true,
    };
  };
  const first = browser(),
    second = browser();
  const select = (value: unknown) =>
    Object.defineProperty(globalThis, "window", { configurable: true, value });
  try {
    select(first);
    addToCart({
      tourSlug: "example",
      tourTitle: "Tour",
      slotId: "slot",
      startsAt: new Date().toISOString(),
      adults: 1,
      children: 0,
      unitAdultCents: 2900,
      unitChildCents: 1600,
    });
    assert.equal(getCartItems().length, 1);
    select(second);
    assert.deepEqual(getCartItems(), []);
    select(first);
    assert.equal(getCartItems()[0].slotId, "slot");
    clearCart();
    assert.deepEqual(getCartItems(), []);
  } finally {
    if (original) Object.defineProperty(globalThis, "window", original);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("email management proof is restricted to one booking and protects inventory mutations", async () => {
  const { bookingManagementProof } =
    await import("../src/lib/platform/security");
  const { managedBooking } = await import("../src/lib/platform/booking");
  await transaction((s) => {
    s.settings.cancellationHours = 24;
  });
  const o = await createOrder(
    {
      ...input("castle-3", "castello-praga-mala-strana"),
      items: [
        input("castle-3", "castello-praga-mala-strana").items[0],
        input("beer-3", "birra-ceca-storie-locali").items[0],
      ],
    },
    randomUUID(),
  );
  const s = await readState();
  const first = s.bookings.find((b) => b.pnr === o.pnrs[0])!,
    second = s.bookings.find((b) => b.pnr === o.pnrs[1])!;
  const proof = bookingManagementProof(first.id, first.pnr);
  assert.equal((await managedBooking(first.pnr, proof)).pnr, first.pnr);
  await assert.rejects(() => managedBooking(second.pnr, proof));
  await assert.rejects(() =>
    cancelReservation(second.pnr, "Test", "customer-link", proof),
  );
  await moveReservation(first.pnr, "castle-2", "customer-link", proof);
  assert.equal((await managedBooking(first.pnr, proof)).slotId, "castle-2");
  await cancelReservation(
    first.pnr,
    "Cambio programma",
    "customer-link",
    proof,
  );
  assert.equal((await managedBooking(first.pnr, proof)).status, "cancelled");
});
test("self-service move deadline is enforced inside the booking transaction", async () => {
  const { bookingManagementProof } =
    await import("../src/lib/platform/security");
  const { managedBooking } = await import("../src/lib/platform/booking");
  const o = await createOrder(input("old-town-4"), randomUUID());
  await transaction((s) => {
    const b = s.bookings.find((b) => b.orderId === o.id)!;
    b.policy = {
      cancellationHours: 48,
      lateRefundPercent: 0,
      cancellationClause:
        "Cancellazione gratuita fino a 48 ore prima della partenza.",
    };
    const { slot } = s.tours
      .flatMap((t) => t.slots.map((slot) => ({ slot })))
      .find((x) => x.slot.id === b.slotId)!;
    slot.startsAt = new Date(Date.now() + 12 * 3600000).toISOString();
  });
  const b = (await readState()).bookings.find((b) => b.orderId === o.id)!;
  const proof = bookingManagementProof(b.id, b.pnr);
  assert.equal((await managedBooking(b.pnr, proof)).canMove, false);
  await assert.rejects(() =>
    moveReservation(b.pnr, "old-town-2", "customer-link", proof),
  );
});
test("public content schema rejects unsafe links and retains editable marketing fields", async () => {
  const { defaultSiteContent } = await import("../src/lib/platform/content");
  const { siteContentSchema } =
    await import("../src/lib/platform/content-validation");
  const c = defaultSiteContent();
  c.home.trustTitle = "Testo aggiornato";
  assert.equal(siteContentSchema.parse(c).home.trustTitle, "Testo aggiornato");
  assert.throws(() =>
    siteContentSchema.parse({
      ...c,
      globals: {
        ...c.globals,
        socialLinks: [{ label: "Unsafe", url: "javascript:alert(1)" }],
      },
    }),
  );
});

test("cash refunds are handed to staff rather than sent to Stripe", async () => {
  const o = await createOrder(input("old-town-3"), randomUUID());
  await transaction((s) => {
    const b = s.bookings.find((b) => b.orderId === o.id)!;
    b.paymentStatus = "paid";
    b.policy = {
      cancellationHours: 0,
      lateRefundPercent: 100,
      cancellationClause:
        "Puoi cancellare o modificare gratuitamente prima dell’inizio del tour.",
    };
  });
  await cancelReservation(o.pnrs[0], "Rimborso contanti", "qa-staff");
  const s = await readState();
  const b = s.bookings.find((b) => b.orderId === o.id)!;
  assert.equal(b.refundStatus, "manual");
  assert.equal(
    s.jobs.filter((j) => j.type === "refund" && j.bookingPnr === b.pnr).length,
    0,
  );
});

test("the snapped three-band policy refunds the amount received, including a partial payment", async () => {
  for (const [hoursBefore, expected] of [[72, 1500], [24, 750], [4, 0]]) {
    await transaction((state) => {
      const tour = state.tours.find(({ id }) => id === "old-town")!;
      const slot = tour.slots.find(({ id }) => id === "old-town-2")!;
      slot.startsAt = new Date(Date.now() + hoursBefore * 3600000).toISOString();
      slot.endsAt = new Date(Date.parse(slot.startsAt) + 7200000).toISOString();
      tour.refundBands = { fullHours: 48, halfHours: 12, zeroHours: 0 };
    });
    const order = await createOrder(input("old-town-2"), randomUUID());
    await transaction((state) => {
      const booking = state.bookings.find(({ pnr }) => pnr === order.pnrs[0])!;
      booking.paymentStatus = "partially_paid";
      booking.paidCents = 1500;
      state.tours.find(({ id }) => id === "old-town")!.refundBands = { fullHours: 2, halfHours: 1, zeroHours: 0 };
    });
    const cancelled = await cancelReservation(order.pnrs[0], "Collaudo della policy", "qa-staff");
    assert.equal(cancelled.refundCents, expected);
    assert.equal(cancelled.refundStatus, expected ? "manual" : undefined);
  }
});
