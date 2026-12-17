import type { Reservation } from "./model";

export const bookingLabels = {
  pending: "Prenotato",
  confirmed: "Confermato",
  cancelled: "Cancellato",
} as const;

export const requestedPaymentMethodLabels = {
  office: "Richiesta pagamento in ufficio",
  link: "Richiesta pagamento con link",
} as const;

export const paymentLabels = {
  pending: "Non pagato",
  paid_office: "Pagato in ufficio",
  paid_link: "Pagato con link",
  partially_paid: "Pagato parzialmente",
} as const;

export function bookingState(
  status: Reservation["status"],
): keyof typeof bookingLabels {
  if (status === "present" || status === "no_show") return "confirmed";
  if (status === "awaiting_payment") return "pending";
  return status;
}

export function paymentState(booking: Reservation): keyof typeof paymentLabels {
  switch (booking.paymentStatus) {
    case "paid":
      return booking.paymentMethod === "cash" ? "paid_office" : "paid_link";
    case "paid_office":
    case "paid_link":
    case "partially_paid":
      return booking.paymentStatus;
    default:
      return "pending";
  }
}

export function amountPaid(booking: Reservation) {
  if (booking.paymentStatus === "refunded") return 0;
  const status = paymentState(booking);
  return (
    booking.paidCents ??
    (status === "paid_office" || status === "paid_link"
      ? booking.totalCents
      : 0)
  );
}

export function fullyPaid(booking: Reservation) {
  return ["paid", "paid_office", "paid_link"].includes(booking.paymentStatus);
}
