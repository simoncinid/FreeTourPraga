import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import {
  initialState,
  transaction,
  readState,
} from "../src/lib/platform/store";
import {
  generateScheduledSlots,
  isTourClosed,
  publicTour,
} from "../src/lib/platform/scheduling";
import {
  quote,
  createOrder,
  notification,
  cancelReservation,
  moveReservation,
} from "../src/lib/platform/booking";
import {
  checkoutSchema,
  tourSchema,
  localDateSchema,
} from "../src/lib/platform/validation";
import { pragueLocal } from "../src/lib/platform/time";

let dir: string;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ftp-meet-"));
  process.env.PLATFORM_STORAGE = "local";
  process.env.PLATFORM_DATA_FILE = join(dir, "state.json");
});
after(async () => {
  await rm(dir, { recursive: true, force: true });
});
function fixture() {
  const state = initialState();
  const tour = state.tours[0];
  tour.maxGuests = 25;
  tour.slots.forEach((slot, index) => {
    slot.startsAt = new Date(Date.now() + (7 + index) * 86400000).toISOString();
    slot.endsAt = new Date(Date.parse(slot.startsAt) + 7200000).toISOString();
    slot.capacity = 25;
    slot.reserved = 0;
  });
  return state;
}
function input(state: ReturnType<typeof fixture>, adults = 1) {
  return checkoutSchema.parse({
    items: [
      {
        tourSlug: state.tours[0].slug,
        slotId: state.tours[0].slots[0].id,
        adults,
      },
    ],
    name: "Ospite",
    email: "guest@example.com",
    phone: "+393331234567",
    paymentMethod: "cash",
    termsAccepted: true,
  });
}
test("weekly schedules use Prague wall time through DST, deduplicate reads and respect weekdays", () => {
  const tour = fixture().tours[0];
  tour.slots = [];
  tour.schedule = {
    enabled: true,
    from: "2027-03-27",
    to: "2027-03-29",
    weekdays: [6, 0],
    times: ["10:00", "14:00"],
    capacity: 25,
  };
  generateScheduledSlots(tour, Date.parse("2027-03-26T00:00:00Z"));
  assert.equal(tour.slots.length, 4);
  assert.equal(tour.slots[0].startsAt, "2027-03-27T09:00:00.000Z");
  assert.equal(tour.slots[2].startsAt, "2027-03-28T08:00:00.000Z");
  tour.slots[0].reserved = 3;
  generateScheduledSlots(tour, Date.parse("2027-03-26T00:00:00Z"));
  assert.equal(tour.slots.length, 4);
  assert.equal(tour.slots[0].reserved, 3);
});
test("tour closures based on Prague dates block public inventory, checkout and moves", async () => {
  const state = fixture();
  const tour = state.tours[0];
  const bookingInput = input(state);
  const closedDay = pragueLocal(tour.slots[0].startsAt).slice(0, 10);
  tour.closures = [{ date: closedDay, times: [] }];
  assert.ok(isTourClosed(tour, tour.slots[0].startsAt));
  assert.ok(
    !publicTour(state, tour).slots.some((s) => s.id === tour.slots[0].id),
  );
  assert.throws(() => quote(state, bookingInput), /chiusa/);
  tour.closures = [];
  await transaction((s) => Object.assign(s, state));
  const order = await createOrder(bookingInput, randomUUID());
  await transaction((s) => {
    const current = s.tours.find((row) => row.id === tour.id)!;
    current.closures = [
      { date: pragueLocal(tour.slots[1].startsAt).slice(0, 10), times: [] },
    ];
  });
  await assert.rejects(
    () => moveReservation(order.pnrs[0], tour.slots[1].id, "staff"),
    /non disponibile/,
  );
  assert.equal((await readState()).bookings[0].slotId, tour.slots[0].id);
});
test("Free Tour groups accept a per-person contribution with no online charge or multi-tour discount", () => {
  const state = fixture();
  const tour = state.tours[0];
  tour.isFreeTour = true;
  assert.equal(quote(state, input(state, 6))[0].totalCents, 0);
  const seven = input(state, 7);
  seven.items.push({
    ...seven.items[0],
    tourSlug: state.tours[1].slug,
    slotId: state.tours[1].slots[0].id,
    adults: 1,
  });
  state.tours[1].slots[0].startsAt = tour.slots[0].startsAt;
  assert.throws(() => quote(state, seven), /Accetta l’offerta minima/);
  seven.items[0].acceptedMinimumContributionCents = 1200;
  const q = quote(state, seven)[0];
  assert.equal(q.totalCents, 0);
  assert.equal(q.discountCents, 0);
  assert.equal(q.unitChildCents, 0);
  assert.equal(q.minimumContributionCents, 1200);
  assert.match(q.bookingNote, /12.*€ a persona/);
});
test("server enforces configured departure capacity and per-tour booking limit", () => {
  const state = fixture();
  const tour = state.tours[0];
  tour.slots[0].capacity = 100;
  assert.throws(() => quote(state, input(state, 26)), /Massimo/);
  tour.slots[0].capacity = 25;
  tour.slots[0].reserved = 24;
  assert.throws(() => quote(state, input(state, 2)), /Posti insufficienti/);
  tour.slots[0].reserved = 0;
  tour.maxGuests = 4;
  assert.throws(() => quote(state, input(state, 5)), /Massimo 4/);
});
test("per-tour policies are frozen and confirmation uses editable templates then cancel", async () => {
  const state = fixture();
  const tour = state.tours[0];
  tour.cancellationHours = 48;
  tour.lateRefundPercent = 35;
  state.settings.emailTemplates.confirmed.text =
    "TEST_TEMPLATE {nome} {tour} {pnr} {mappa}";
  await transaction((s) => Object.assign(s, state));
  const order = await createOrder(input(state), randomUUID());
  await transaction((s) => {
    const booking = s.bookings.find(({ pnr }) => pnr === order.pnrs[0])!;
    booking.status = "confirmed";
    notification(s, booking, "Confermata");
  });
  let saved = await readState();
  const b = saved.bookings[0];
  assert.equal(b.policy!.cancellationHours, 48);
  assert.equal(b.policy!.lateRefundPercent, 35);
  assert.ok(b.policy!.cancellationClause.trim().length > 0);
  const mail = saved.jobs.find(
    (j) => j.type === "email" && j.bookingPnr === b.pnr && j.to === b.email && j.key.includes(":Confermata:"),
  )!;
  assert.match(mail.text!, /TEST_TEMPLATE/);
  assert.ok(mail.text!.includes(b.name));
  assert.ok(mail.text!.includes(tour.mapUrl));
  assert.equal(
    saved.jobs.filter((j) => j.key.startsWith("reminder-email:")).length,
    0,
  );
  await transaction((s) => {
    s.tours[0].cancellationHours = 1;
  });
  assert.equal((await readState()).bookings[0].policy!.cancellationHours, 48);
  await cancelReservation(order.pnrs[0], "Non posso partecipare", "staff");
  saved = await readState();
  assert.equal(saved.bookings[0].status, "cancelled");
});
test("admin validates calendar dates, capacity, scheduling and per-tour policies", () => {
  assert.equal(localDateSchema.safeParse("2026-02-30").success, false);
  const tour = fixture().tours[0];
  assert.equal(tourSchema.safeParse({ ...tour, maxGuests: 26 }).success, true);
  assert.equal(tourSchema.safeParse({ ...tour, maxGuests: 0 }).success, false);
  assert.equal(
    tourSchema.safeParse({ ...tour, lateRefundPercent: 101 }).success,
    false,
  );
  assert.equal(
    tourSchema.safeParse({
      ...tour,
      schedule: {
        enabled: true,
        from: "2027-01-02",
        to: "2027-01-01",
        weekdays: [1],
        times: ["10:00"],
        capacity: 25,
      },
    }).success,
    false,
  );
});

test("weekly rules compose daily and weekend departures and only override capacity at shared times", () => {
  const state = fixture();
  const tour = state.tours[0];
  tour.slots = [];
  const now = Date.parse("2027-03-22T00:00:00Z");
  tour.weeklySchedules = [
    { from: "2027-03-22", to: "2027-03-29", weekdays: [1, 2, 3, 4, 5, 6, 0], capacity: 20, times: ["10:00"] },
    { from: "2027-03-22", to: "2027-03-29", weekdays: [5, 6, 0], capacity: 12, times: ["10:00", "14:30"] },
  ];
  generateScheduledSlots(tour, now);
  assert.equal(tour.slots.length, 11);
  const monday = tour.slots.find(({ id }) => id.endsWith("2027-03-22:10:00"))!;
  const sunday = tour.slots.find(({ id }) => id.endsWith("2027-03-28:10:00"))!;
  assert.equal(monday.capacity, 20);
  assert.equal(sunday.capacity, 12);
  assert.equal(sunday.startsAt, "2027-03-28T08:00:00.000Z");
  sunday.reserved = 13;
  generateScheduledSlots(tour, now);
  assert.equal(tour.slots.length, 11);
  assert.equal(sunday.capacity, 13);
});
