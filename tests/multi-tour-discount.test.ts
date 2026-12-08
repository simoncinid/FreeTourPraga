import test from "node:test";
import assert from "node:assert/strict";
import { multiTourDiscounts } from "../src/lib/platform/multi-tour-discount";
import { quote } from "../src/lib/platform/booking";
import { initialState } from "../src/lib/platform/store";

function adults(tourSlug: string, quantity: number, unitPriceCents = 1000) {
  return {
    tourSlug,
    adults: quantity,
    children: 0,
    infants: 0,
    unitAdultCents: unitPriceCents,
    subtotalCents: quantity * unitPriceCents,
  };
}

const rules = { minimumTours: 2, multiTourPercent: 10 };

test("a last-minute price does not count towards the package or receive its discount", () => {
  const lastMinute = { ...adults("A", 2, 800), lastMinuteApplied: true };
  assert.deepEqual(multiTourDiscounts([lastMinute, adults("B", 2)], rules), [0, 0]);
  assert.deepEqual(multiTourDiscounts([lastMinute, adults("B", 2), adults("C", 2)], rules), [0, 200, 200]);
});

test("2+1 gives the discount to one adult per tour, and 3+1+2 shares two adult places", () => {
  assert.deepEqual(
    multiTourDiscounts([adults("A", 2), adults("B", 1)], rules),
    [100, 100],
  );
  assert.deepEqual(
    multiTourDiscounts([adults("A", 3), adults("B", 1), adults("C", 2)], rules),
    [200, 100, 200],
  );
});

test("participant ranks qualify only when enough distinct tours have the rank", () => {
  const names = ["A", "B", "C", "D"];
  for (const a of [0, 1, 2, 3, 5]) {
    for (const b of [0, 1, 2, 3, 5]) {
      for (const c of [0, 1, 2, 3, 5]) {
        for (const d of [0, 1, 2, 3, 5]) {
          const counts = [a, b, c, d];
          const items = counts.map((count, index) =>
            adults(names[index], count),
          );
          for (const minimumTours of [2, 3, 4, 5]) {
            const expected = counts.map((count) => {
              let eligible = 0;
              for (let rank = 1; rank <= count; rank++) {
                if (
                  counts.filter((quantity) => quantity >= rank).length >=
                  minimumTours
                )
                  eligible++;
              }
              return eligible * 100;
            });
            assert.deepEqual(
              multiTourDiscounts(items, { ...rules, minimumTours }),
              expected,
            );
          }
        }
      }
    }
  }
});

test("several departures of one tour share the qualifying allowance and cannot unlock a discount alone", () => {
  const items = [
    adults("A", 1, 3000),
    adults("A", 2, 1000),
    adults("B", 1, 4000),
  ];
  assert.deepEqual(multiTourDiscounts(items.slice(0, 2), rules), [0, 0]);
  assert.deepEqual(multiTourDiscounts(items, rules), [0, 100, 400]);
});

test("free places, different categories and excluded tours never unlock each other's discount", () => {
  const free = adults("B", 99, 0);
  const excluded = { ...adults("D", 99), discountEligible: false };
  const children = {
    ...adults("C", 4),
    categorySnapshot: [
      { id: "children", quantity: 4, unitPriceCents: 1000 },
      { id: "adults", quantity: 1, unitPriceCents: 0 },
    ],
  };
  assert.deepEqual(
    multiTourDiscounts([adults("A", 4), free, excluded, children], rules),
    [0, 0, 0, 0],
  );
  const mixed = {
    ...adults("E", 2),
    subtotalCents: 3500,
    children: 3,
    unitChildCents: 500,
  };
  assert.deepEqual(
    multiTourDiscounts([adults("A", 4), mixed, children], rules),
    [200, 350, 300],
  );
});

test("custom adult category IDs cross-match standard adult places by label", () => {
  const custom = {
    ...adults("A", 3),
    categorySnapshot: [
      {
        id: "custom-id",
        label: "Adulti (18+)",
        quantity: 3,
        unitPriceCents: 1000,
      },
    ],
  };
  assert.deepEqual(
    multiTourDiscounts([custom, adults("B", 1)], rules),
    [100, 100],
  );
});

test("quote matches categories and rounds discounts even when last-minute offers are disabled", () => {
  const state = initialState();
  state.settings.multiTourPercent = 15;
  const future = new Date(Date.now() + 8 * 86400000).toISOString();
  const [a, b, c] = state.tours;
  const prices = [999, 2501, 1300];
  const counts = [3, 1, 2];
  const items = [a, b, c].map((tour, index) => {
    const slot = tour.slots[0];
    slot.startsAt = future;
    slot.capacity = 30;
    tour.isFreeTour = false;
    tour.onlineDiscounts = false;
    tour.currency = "CZK";
    tour.priceCategories = [
      { id: "adults", label: "Adulti", priceCents: prices[index] },
    ];
    return {
      tourSlug: tour.slug,
      slotId: slot.id,
      adults: 9999,
      children: 0,
      infants: 0,
      participants: [{ categoryId: "adults", quantity: counts[index] }],
    };
  });
  const results = quote(state, { items, affiliateCode: "" });
  assert.deepEqual(
    results.map((item) => item.totalGuests),
    counts,
  );
  assert.deepEqual(
    results.map((item) => item.subtotalCents),
    [2997, 2501, 2600],
  );
  assert.deepEqual(
    results.map((item) => item.discountCents),
    [300, 375, 390],
  );
  assert.deepEqual(
    results.map((item) => item.totalCents),
    [2697, 2126, 2210],
  );
  state.settings.minimumTours = 3;
  assert.deepEqual(
    quote(state, { items, affiliateCode: "" }).map(
      (item) => item.discountCents,
    ),
    [150, 375, 195],
  );
});
