import assert from "node:assert/strict";
import test from "node:test";
import { availabilityDays, dailyAvailability } from "../src/lib/tour-availability";
import type { TourSlot } from "../src/lib/types";

function slot(day: string, time: string, remaining: number): TourSlot {
  const startsAt = `${day}T${time}:00.000Z`;
  return { id: startsAt, tourId: "tour", startsAt, endsAt: startsAt, capacity: remaining, reserved: 0 };
}

test("catalog availability joins adjacent equal days and preserves gaps and maximum capacity", () => {
  const ranges = dailyAvailability({
    slots: [
      slot("2026-12-05", "10:00", 2),
      slot("2026-12-02", "15:00", 2),
      slot("2026-12-02", "10:00", 0),
      slot("2026-12-01", "10:00", 2),
      slot("2026-12-06", "10:00", 0),
    ],
  });
  assert.deepEqual(ranges, [
    ["2026-12-01", "2026-12-02", 2],
    ["2026-12-05", "2026-12-05", 2],
    ["2026-12-06", "2026-12-06", 0],
  ]);
  assert.deepEqual(availabilityDays(ranges), ["2026-12-01", "2026-12-02", "2026-12-05", "2026-12-06"]);
});
