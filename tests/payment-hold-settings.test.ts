import { test } from "node:test";
import assert from "node:assert/strict";
import { initialState } from "../src/lib/platform/store";
import { releaseExpired } from "../src/lib/platform/payment-holds";
import { normalizeSettings } from "../src/lib/platform/email-templates";
import { settingsSchema } from "../src/lib/platform/validation";

test("paymentHoldDisabled prevents releaseExpired from cancelling pending WhatsApp bookings", () => {
  const s = initialState();
  const tour = s.tours[0]!;
  const slot = tour.slots[0]!;
  slot.reserved = 2;

  s.settings.paymentHoldDisabled = true;
  s.orders.push({
    id: "ord-1",
    key: "k1",
    fingerprint: "fp1",
    pnrs: ["PNR1"],
    token: "tok1",
    totalCents: 5000,
    createdAt: "2026-12-01T10:00:00.000Z",
    expiresAt: "2026-12-01T12:00:00.000Z",
  });
  s.bookings.push({
    id: "b1",
    pnr: "PNR1",
    orderId: "ord-1",
    tourSlug: tour.slug,
    slotId: slot.id,
    name: "Mario Rossi",
    email: "mario@example.com",
    phone: "+393331234567",
    adults: 2,
    children: 0,
    infants: 0,
    totalGuests: 2,
    subtotalCents: 5000,
    discountCents: 0,
    totalCents: 5000,
    paymentMethod: "whatsapp",
    paymentStatus: "pending",
    status: "pending",
    source: "site",
    affiliateCode: "",
    commissionCents: 0,
    commissionPaid: false,
    tokenHash: "hash",
    expiresAt: "2026-12-01T12:00:00.000Z",
    createdAt: "2026-12-01T10:00:00.000Z",
    notes: "",
    whatsappConsent: false,
    consentAt: "2026-12-01T10:00:00.000Z",
    termsVersion: "1",
    whatsappHold: true,
  });

  releaseExpired(s, Date.parse("2026-12-01T18:00:00.000Z"));
  assert.equal(s.bookings[0]!.status, "pending");
  assert.equal(slot.reserved, 2);

  s.settings.paymentHoldDisabled = false;
  releaseExpired(s, Date.parse("2026-12-01T18:00:00.000Z"));
  assert.equal(s.bookings[0]!.status, "cancelled");
  assert.equal(slot.reserved, 0);
});

test("normalizeSettings and settingsSchema support multi-day hold hours and disable flag", () => {
  const normalized = normalizeSettings({
    paymentHoldMinutes: 2880, // 48 hours
    paymentHoldDisabled: true,
  });
  assert.equal(normalized.paymentHoldMinutes, 2880);
  assert.equal(normalized.paymentHoldDisabled, true);

  const parsed = settingsSchema.parse({
    ...normalized,
  });
  assert.equal(parsed.paymentHoldMinutes, 2880);
  assert.equal(parsed.paymentHoldDisabled, true);
});
