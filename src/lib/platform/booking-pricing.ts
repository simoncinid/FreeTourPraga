import {
  isFreeTour,
  minimumContribution,
  minimumContributionNote,
  freeTourNote,
  bookingLeadMs,
} from "../tour-rules";
import { amountPaid, fullyPaid, paymentState } from "./booking-states";
import { slotFor } from "./booking";
import type { PlatformState, Reservation } from "./model";
import { multiTourDiscounts } from "./multi-tour-discount";
import { isTourClosed } from "./scheduling";
import { HttpError } from "./security";

type PriceUpdate = {
  adults?: number;
  children?: number;
  infants?: number;
  quantities?: Record<string, number>;
  manualTotalCents?: number | null;
};

export function updateReservationPricing(
  state: PlatformState,
  booking: Reservation,
  body: PriceUpdate,
) {
  const categorySnapshot = booking.categorySnapshot;
  const counts = [
    body.adults ?? booking.adults,
    body.children ?? booking.children,
    body.infants ?? booking.infants,
  ];
  if (
    body.quantities &&
    (!categorySnapshot ||
      Object.keys(body.quantities).some(
        (id) => !categorySnapshot.some((category) => category.id === id),
      ))
  )
    throw new HttpError(400, "Categorie della prenotazione non valide");

  const categories = categorySnapshot?.map((category) => ({
    ...category,
    quantity:
      body.quantities && Object.hasOwn(body.quantities, category.id)
        ? body.quantities[category.id]
        : category.quantity,
  }));
  const changed = categories
    ? categories.some(
        (category, index) =>
          category.quantity !== categorySnapshot![index].quantity,
      )
    : counts.some(
        (count, index) =>
          count !== [booking.adults, booking.children, booking.infants][index],
      );
  const manualChanged =
    body.manualTotalCents !== undefined &&
    (body.manualTotalCents ?? undefined) !== booking.manualTotalCents;
  if (!changed && !manualChanged) return;
  const order = state.orders.find((item) => item.id === booking.orderId);
  const peers = order
    ? state.bookings.filter(
        (item) => item.orderId === order.id && item.status !== "cancelled",
      )
    : [booking];
  const paidBefore = peers.map(amountPaid);
  const methodsBefore = peers.map(paymentState);
  const guestsBefore = booking.totalGuests;
  const subtotalBefore = booking.subtotalCents;
  if (changed) {
    const { tour, slot } = slotFor(state, booking);
    const guests = categories
      ? categories.reduce((total, category) => total + category.quantity, 0)
      : counts.reduce((total, count) => total + count, 0);
    const delta = guests - booking.totalGuests;
    if (
      guests < 1 ||
      guests > tour.maxGuests ||
      (!categories && counts[2] > 0 && tour.childMinAge === 0)
    )
      throw new HttpError(400, "Numero partecipanti non valido per il tour");
    if (
      delta > 0 &&
      (slot.closed ||
        isTourClosed(tour, slot.startsAt) ||
        Date.parse(slot.startsAt) < Date.now() + bookingLeadMs(tour))
    )
      throw new HttpError(409, "Partenza chiusa alle aggiunte");
    if (delta > 0 && delta > slot.capacity - slot.reserved)
      throw new HttpError(
        409,
        `Posti insufficienti: ${Math.max(0, slot.capacity - slot.reserved)} ancora disponibili`,
      );

    const free =
      booking.minimumContributionCents !== undefined ||
      (isFreeTour(tour) && subtotalBefore === 0);
    if (categories) {
      booking.categorySnapshot = categories;
      booking.adults = guests;
      booking.children = 0;
      booking.infants = 0;
      booking.subtotalCents = categories.reduce(
        (total, category) =>
          total + category.quantity * category.unitPriceCents,
        0,
      );
    } else {
      [booking.adults, booking.children, booking.infants] = counts;
      booking.unitAdultCents ??= free ? 0 : tour.basePriceCents;
      booking.unitChildCents ??= free ? 0 : tour.childPriceCents;
      booking.unitInfantCents ??= free ? 0 : tour.infantPriceCents;
      booking.subtotalCents =
        booking.adults * booking.unitAdultCents +
        booking.children * booking.unitChildCents +
        booking.infants * booking.unitInfantCents;
    }
    if (free) {
      const contribution = minimumContribution(
        tour,
        guests,
        booking.categorySnapshot?.map((category) => ({
          categoryId: category.id,
          quantity: category.quantity,
        })),
      );
      booking.minimumContributionCents = contribution || undefined;
      booking.bookingNote = contribution
        ? minimumContributionNote(contribution)
        : freeTourNote(tour);
    }
    slot.reserved = Math.max(0, slot.reserved + delta);
    booking.totalGuests = guests;
  }
  if (manualChanged)
    booking.manualTotalCents = body.manualTotalCents ?? undefined;

  const discounts =
    changed && order?.discountRules
      ? multiTourDiscounts(peers, order.discountRules)
      : undefined;
  peers.forEach((item, index) => {
    if (item !== booking && !discounts) return;
    const oldTotal = item.totalCents;
    if (item.coupon)
      item.discountCents = Math.round(item.subtotalCents * item.coupon.percent / 100);
    else if (discounts) item.discountCents = discounts[index];
    else if (changed && subtotalBefore)
      item.discountCents = Math.round(
        (item.subtotalCents * item.discountCents) / subtotalBefore,
      );
    item.totalCents =
      item.manualTotalCents ?? item.subtotalCents - item.discountCents;
    const rule = item.commissionRuleSnapshot;
    if (!item.commissionPaid) {
      if (rule)
        item.commissionCents = Math.round(
          rule.mode === "fixed"
            ? rule.value * item.totalGuests
            : (rule.value * item.totalCents) / 100,
        );
      else if (oldTotal)
        item.commissionCents = Math.round(
          (item.commissionCents * item.totalCents) / oldTotal,
        );
      else if (item === booking && guestsBefore)
        item.commissionCents = Math.round(
          (item.commissionCents * item.totalGuests) / guestsBefore,
        );
    }
    if (fullyPaid(item) || item.paymentStatus === "partially_paid") {
      item.paidCents = paidBefore[index];
      const method = methodsBefore[index];
      if (method === "paid_office" || method === "paid_link")
        item.paidVia = method;
      if (item.paidCents < item.totalCents && item.paidCents > 0)
        item.paymentStatus = "partially_paid";
      else if (item.paidCents === 0 && item.totalCents > 0)
        item.paymentStatus = "pending";
      else if (item.paidCents > 0 && item.paymentStatus === "partially_paid")
        item.paymentStatus =
          item.paidVia ??
          (item.paymentMethod === "cash" ? "paid_office" : "paid_link");
    }
  });
  if (order)
    order.totalCents = peers.reduce(
      (total, item) => total + item.totalCents,
      0,
    );
}
