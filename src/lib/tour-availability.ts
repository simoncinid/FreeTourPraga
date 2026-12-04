import type { Tour } from "./types";

export type AvailabilityRange = [firstDay: string, lastDay: string, remaining: number];

const dayMs = 24 * 60 * 60 * 1000;

export function dailyAvailability(tour: Pick<Tour, "slots">): AvailabilityRange[] {
  const capacityByDay = new Map<string, number>();
  for (const slot of tour.slots) {
    const day = slot.startsAt.slice(0, 10);
    const remaining = slot.capacity - slot.reserved;
    capacityByDay.set(day, Math.max(capacityByDay.get(day) ?? 0, remaining));
  }

  const ranges: AvailabilityRange[] = [];
  let previousDate = NaN;
  for (const [day, remaining] of [...capacityByDay].sort(([a], [b]) => a.localeCompare(b))) {
    const date = Date.parse(day);
    const last = ranges.at(-1);
    if (last && last[2] === remaining && date === previousDate + dayMs) last[1] = day;
    else ranges.push([day, day, remaining]);
    previousDate = date;
  }
  return ranges;
}

export function availabilityDays(ranges: AvailabilityRange[]) {
  const days = new Set<string>();
  for (const [first, last] of ranges) {
    const lastDate = Date.parse(last);
    for (let date = Date.parse(first); date <= lastDate; date += dayMs) {
      days.add(new Date(date).toISOString().slice(0, 10));
    }
  }
  return [...days].sort();
}
