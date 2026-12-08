import type { Order, PlatformState } from "./model";
import { HttpError } from "./security";

export function couponUsage(orders: readonly Order[]) {
  const counts: Record<string, number> = {};
  for (const { coupon } of orders) {
    if (coupon) counts[coupon.id] = (counts[coupon.id] ?? 0) + 1;
  }
  return counts;
}

export function availableCoupon(state: PlatformState, code: string, today: string) {
  const coupon = state.coupons?.find((item) => item.code === code);
  if (!coupon?.active || (coupon.startsOn && today < coupon.startsOn) || (coupon.endsOn && today > coupon.endsOn)) {
    throw new HttpError(400, "Coupon non valido o fuori dal periodo di validità.");
  }
  if (coupon.maxUses !== undefined && (couponUsage(state.orders)[coupon.id] ?? 0) >= coupon.maxUses) {
    throw new HttpError(409, "Il coupon ha raggiunto il limite di utilizzi.");
  }
  const { id, percent } = coupon;
  return { id, code, percent };
}
