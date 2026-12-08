type PriceLine = {
  id: string;
  label?: string;
  quantity: number;
  unitPriceCents: number;
};

type DiscountItem = {
  tourSlug: string;
  subtotalCents: number;
  categorySnapshot?: PriceLine[];
  adults: number;
  children: number;
  infants: number;
  unitAdultCents?: number;
  unitChildCents?: number;
  unitInfantCents?: number;
  discountEligible?: boolean;
  lastMinuteApplied?: boolean;
};

function categoryKey(line: PriceLine) {
  if (["adults", "children", "infants"].includes(line.id)) return line.id;
  const label = line.label
    ?.normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
  if (/^(adulti?|adulte?|adults?)( |\(|$)/.test(label ?? "")) return "adults";
  if (/^(bambin[ioe]|children|child)( |\(|$)/.test(label ?? ""))
    return "children";
  if (/^(infant[ei]?|infants|neonat[io])( |\(|$)/.test(label ?? ""))
    return "infants";
  return label || line.id;
}

/** Each participant rank must appear in the same category on enough distinct tours. */
export function multiTourDiscounts(
  items: readonly DiscountItem[],
  {
    minimumTours,
    multiTourPercent,
  }: { minimumTours: number; multiTourPercent: number },
) {
  const groups = new Map<
    string,
    Map<string, (PriceLine & { index: number })[]>
  >();
  items.forEach((item, index) => {
    if (item.lastMinuteApplied || item.discountEligible === false || item.subtotalCents <= 0) return;
    const lines = item.categorySnapshot ?? [
      {
        id: "adults",
        quantity: item.adults,
        unitPriceCents: item.unitAdultCents ?? 0,
      },
      {
        id: "children",
        quantity: item.children,
        unitPriceCents: item.unitChildCents ?? 0,
      },
      {
        id: "infants",
        quantity: item.infants,
        unitPriceCents: item.unitInfantCents ?? 0,
      },
    ];
    for (const line of lines) {
      if (!line.quantity || !line.unitPriceCents) continue;
      const key = categoryKey(line);
      const tours = groups.get(key) ?? new Map();
      const entries = tours.get(item.tourSlug) ?? [];
      entries.push({ ...line, index });
      tours.set(item.tourSlug, entries);
      groups.set(key, tours);
    }
  });

  const qualifying = items.map(() => 0);
  for (const tours of groups.values()) {
    const counts = [...tours.values()].map((entries) =>
      entries.reduce((n, line) => n + line.quantity, 0),
    );
    const shared = counts.sort((a, b) => b - a)[minimumTours - 1] ?? 0;
    for (const entries of tours.values()) {
      let remaining = shared;
      for (const line of entries.sort(
        (a, b) => a.unitPriceCents - b.unitPriceCents || a.index - b.index,
      )) {
        const quantity = Math.min(remaining, line.quantity);
        qualifying[line.index] += quantity * line.unitPriceCents;
        remaining -= quantity;
      }
    }
  }
  return qualifying.map((base) => Math.round((base * multiTourPercent) / 100));
}
