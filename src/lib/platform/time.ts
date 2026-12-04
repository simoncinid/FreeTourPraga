export const weekdays = [
  { day: 1, short: "Lun", label: "Lunedì" },
  { day: 2, short: "Mar", label: "Martedì" },
  { day: 3, short: "Mer", label: "Mercoledì" },
  { day: 4, short: "Gio", label: "Giovedì" },
  { day: 5, short: "Ven", label: "Venerdì" },
  { day: 6, short: "Sab", label: "Sabato" },
  { day: 0, short: "Dom", label: "Domenica" },
] as const;

/** Giorni della settimana presenti nell'intervallo `from`..`to` (in ordine Lun..Dom). */
export function weekdaysInRange(from: string, to: string): number[] {
  if (!from || !to || from > to) return [];
  if (from === to) {
    return [new Date(`${from}T12:00:00Z`).getUTCDay()];
  }
  const found = new Set<number>();
  const cursor = new Date(`${from}T12:00:00Z`);
  for (let i = 0; i < 7; i++) {
    const iso = cursor.toISOString().slice(0, 10);
    if (iso > to) break;
    found.add(cursor.getUTCDay());
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return weekdays.map(({ day }) => day).filter((day) => found.has(day));
}

// Creating an Intl formatter loads timezone data. Reuse it across all slots.
const localFormatter = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Prague",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

// Store UTC instants; edit and display wall times in Europe/Prague.
export function pragueLocal(iso: string) {
  return localFormatter.format(new Date(iso))
    .replace(" ", "T");
}
export function bookingsReceivedOn<T extends { createdAt: string }>(
  bookings: T[],
  day: string,
) {
  return bookings.filter((booking) => pragueLocal(booking.createdAt).slice(0, 10) === day);
}
export function pragueInstant(local: string) {
  const desired = Date.parse(`${local}:00Z`);
  if (!Number.isFinite(desired)) throw new Error("Data non valida");
  let at = desired;
  for (let i = 0; i < 3; i++) {
    const shown = Date.parse(`${pragueLocal(new Date(at).toISOString())}:00Z`);
    if (shown === desired) return new Date(at).toISOString();
    at += desired - shown;
  }
  if (pragueLocal(new Date(at).toISOString()) !== local)
    throw new Error("Orario non valido per il cambio di ora legale");
  return new Date(at).toISOString();
}
