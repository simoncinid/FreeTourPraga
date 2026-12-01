import { test } from "node:test";
import assert from "node:assert/strict";
import {
  listTourClosures,
  matchesAnnualClosure,
  matchesOneOffClosure,
} from "../src/lib/platform/annual-closures";
import type { AnnualClosure, TourClosure } from "../src/lib/types";

test("one-off closures match single dates, intervals, weekdays and specific times", () => {
  const interval: TourClosure = {
    id: "c1",
    date: "2026-12-10",
    toDate: "2026-12-20",
    weekdays: [1, 5], // Lun, Ven
    times: ["14:30"],
  };
  // 2026-12-11 is Friday (5)
  assert.equal(matchesOneOffClosure(interval, "2026-12-11", "14:30"), true);
  assert.equal(matchesOneOffClosure(interval, "2026-12-11", "10:00"), false);
  // 2026-12-12 is Saturday (6)
  assert.equal(matchesOneOffClosure(interval, "2026-12-12", "14:30"), false);
  assert.equal(matchesOneOffClosure(interval, "2026-12-25", "14:30"), false);
});

test("annual closures support single days, same-year intervals and cross-year intervals", () => {
  const christmasInterval: AnnualClosure = {
    id: "a1",
    month: 12,
    day: 24,
    toMonth: 1,
    toDay: 6,
    times: [],
    fromYear: 2026,
    untilYear: 2027,
  };
  // Before start year cycle (Jan 2026 belongs to 2025->2026 cycle)
  assert.equal(matchesAnnualClosure(christmasInterval, "2026-01-05", "10:00"), false);
  // Cycle 2026 (Dec 2026 -> Jan 2027)
  assert.equal(matchesAnnualClosure(christmasInterval, "2026-12-25", "10:00"), true);
  assert.equal(matchesAnnualClosure(christmasInterval, "2027-01-05", "10:00"), true);
  // Cycle 2027 (Dec 2027 -> Jan 2028)
  assert.equal(matchesAnnualClosure(christmasInterval, "2027-12-31", "14:00"), true);
  assert.equal(matchesAnnualClosure(christmasInterval, "2028-01-06", "14:00"), true);
  // Cycle 2028 (> untilYear 2027)
  assert.equal(matchesAnnualClosure(christmasInterval, "2028-12-25", "10:00"), false);
});

test("listTourClosures unifies one-off, annual and legacy close rules cleanly", () => {
  const rows = listTourClosures({
    closures: [{ id: "1", date: "2027-02-01", toDate: "2027-02-10", times: ["10:00"] }],
    annualClosures: [{ id: "2", month: 12, day: 25, times: [], fromYear: 2026, untilYear: null }],
    calendarRules: [
      { id: "3", from: "2026-12-01", to: "2026-12-31", weekdays: [0, 1, 2, 3, 4, 5, 6], times: [], action: "close" },
      { id: "4", from: "2026-12-03", to: "2026-12-03", weekdays: [4], times: [], action: "open", capacity: 25 },
    ],
  });
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => r.source).sort(), ["annual", "closure", "rule"]);
});
