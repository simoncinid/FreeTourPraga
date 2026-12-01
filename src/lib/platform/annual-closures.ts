import type { AnnualClosure, CalendarRule, TourClosure } from "../types";
import type { CatalogTour } from "./model";
import { weekdays } from "./time";

const DAYS_IN_MONTH = [0, 31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function isValidMonthDay(month: number, day: number) {
  return (
    Number.isInteger(month) &&
    Number.isInteger(day) &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= (DAYS_IN_MONTH[month] ?? 0)
  );
}

export function formatMonthDay(month: number, day: number) {
  return `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}`;
}

export function formatItShortDate(iso: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

export function formatWeekdaySubset(days?: number[]) {
  if (!days?.length || days.length >= 7) return "";
  return weekdays
    .filter(({ day }) => days.includes(day))
    .map(({ short }) => short)
    .join(", ");
}

export function matchesOneOffClosure(
  closure: TourClosure,
  date: string,
  time?: string,
) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const end = closure.toDate ?? closure.date;
  if (date < closure.date || date > end) return false;
  if (closure.weekdays?.length && closure.weekdays.length < 7) {
    const wd = new Date(`${date}T12:00:00Z`).getUTCDay();
    if (!closure.weekdays.includes(wd)) return false;
  }
  if (time && closure.times.length > 0 && !closure.times.includes(time)) {
    return false;
  }
  return true;
}

export function matchesAnnualClosure(
  closure: AnnualClosure,
  date: string,
  time?: string,
) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  const endMonth = closure.toMonth ?? closure.month;
  const endDay = closure.toDay ?? closure.day;
  const isSingleDay = closure.month === endMonth && closure.day === endDay;

  let cycleYear: number;
  if (isSingleDay) {
    if (month !== closure.month || day !== closure.day) return false;
    if (month === 2 && day === 29) {
      const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
      if (!leap) return false;
    }
    cycleYear = year;
  } else {
    const sameYearSpan =
      closure.month < endMonth ||
      (closure.month === endMonth && closure.day <= endDay);
    const afterStart =
      month > closure.month ||
      (month === closure.month && day >= closure.day);
    const beforeEnd =
      month < endMonth || (month === endMonth && day <= endDay);

    if (sameYearSpan) {
      if (!afterStart || !beforeEnd) return false;
      cycleYear = year;
    } else {
      // Intervallo a cavallo d'anno (es. 24/12 – 06/01)
      if (afterStart) cycleYear = year;
      else if (beforeEnd) cycleYear = year - 1;
      else return false;
    }
  }

  if (cycleYear < closure.fromYear) return false;
  if (closure.untilYear != null && cycleYear > closure.untilYear) return false;

  if (closure.weekdays?.length && closure.weekdays.length < 7) {
    const wd = new Date(`${date}T12:00:00Z`).getUTCDay();
    if (!closure.weekdays.includes(wd)) return false;
  }
  if (time && closure.times.length > 0 && !closure.times.includes(time)) {
    return false;
  }
  return true;
}

export function annualClosureHitsDate(
  tour: CatalogTour,
  date: string,
  time?: string,
) {
  return (tour.annualClosures ?? []).some((closure) =>
    matchesAnnualClosure(closure, date, time),
  );
}

export function describeOneOffClosure(closure: TourClosure) {
  const end = closure.toDate ?? closure.date;
  const period =
    end === closure.date
      ? formatItShortDate(closure.date)
      : `${formatItShortDate(closure.date)} – ${formatItShortDate(end)}`;
  const days = end !== closure.date ? formatWeekdaySubset(closure.weekdays) : "";
  return days ? `${period} · ${days}` : period;
}

export function describeAnnualClosure(closure: AnnualClosure) {
  const start = formatMonthDay(closure.month, closure.day);
  const endMonth = closure.toMonth ?? closure.month;
  const endDay = closure.toDay ?? closure.day;
  const period =
    endMonth === closure.month && endDay === closure.day
      ? start
      : `${start} – ${formatMonthDay(endMonth, endDay)}`;
  const days =
    endMonth !== closure.month || endDay !== closure.day
      ? formatWeekdaySubset(closure.weekdays)
      : "";
  const base = days ? `${period} (${days})` : period;
  if (closure.untilYear == null) return `${base} · ogni anno`;
  if (closure.untilYear === closure.fromYear)
    return `${base} · ${closure.fromYear}`;
  return `${base} · ${closure.fromYear}–${closure.untilYear}`;
}

export type UnifiedClosureView = {
  key: string;
  source: "closure" | "annual" | "rule";
  sourceId: string;
  sortKey: string;
  periodLabel: string;
  times: string[];
  repeatLabel: string;
};

export function listTourClosures(tour: Pick<CatalogTour, "closures" | "annualClosures" | "calendarRules">): UnifiedClosureView[] {
  const out: UnifiedClosureView[] = [];

  (tour.closures ?? []).forEach((closure, index) => {
    const end = closure.toDate ?? closure.date;
    out.push({
      key: `closure-${closure.id ?? `${closure.date}-${end}-${index}`}`,
      source: "closure",
      sourceId: closure.id ?? String(index),
      sortKey: `1-${closure.date}-${end}`,
      periodLabel: describeOneOffClosure(closure),
      times: closure.times,
      repeatLabel: end === closure.date ? "Data singola" : "Intervallo",
    });
  });

  (tour.calendarRules ?? []).forEach((rule: CalendarRule) => {
    if (rule.action !== "close") return;
    const days = rule.from !== rule.to ? formatWeekdaySubset(rule.weekdays) : "";
    const base =
      rule.from === rule.to
        ? formatItShortDate(rule.from)
        : `${formatItShortDate(rule.from)} – ${formatItShortDate(rule.to)}`;
    out.push({
      key: `rule-${rule.id}`,
      source: "rule",
      sourceId: rule.id,
      sortKey: `1-${rule.from}-${rule.to}`,
      periodLabel: days ? `${base} · ${days}` : base,
      times: rule.times,
      repeatLabel: rule.from === rule.to ? "Data singola" : "Intervallo",
    });
  });

  (tour.annualClosures ?? []).forEach((closure) => {
    const start = formatMonthDay(closure.month, closure.day);
    const endMonth = closure.toMonth ?? closure.month;
    const endDay = closure.toDay ?? closure.day;
    const base =
      endMonth === closure.month && endDay === closure.day
        ? start
        : `${start} – ${formatMonthDay(endMonth, endDay)}`;
    const days =
      endMonth !== closure.month || endDay !== closure.day
        ? formatWeekdaySubset(closure.weekdays)
        : "";
    const repeatLabel =
      closure.untilYear == null
        ? "Ogni anno"
        : closure.untilYear === closure.fromYear
          ? `Anno ${closure.fromYear}`
          : `Ogni anno (${closure.fromYear}–${closure.untilYear})`;
    out.push({
      key: `annual-${closure.id}`,
      source: "annual",
      sourceId: closure.id,
      sortKey: `0-${String(closure.month).padStart(2, "0")}-${String(closure.day).padStart(2, "0")}`,
      periodLabel: days ? `${base} · ${days}` : base,
      times: closure.times,
      repeatLabel,
    });
  });

  return out.sort((a, b) => a.sortKey.localeCompare(b.sortKey, "it"));
}
