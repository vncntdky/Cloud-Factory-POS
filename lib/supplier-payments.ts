// Payments to suppliers for a batch: whose money paid. The company fund is what sales brought in, paid from a place
// (Cash, GCash, Maya or Bank: lib/wallets.ts). Owner's money is to be paid back to the owner unless the owner marks it
// kept in the shop (then it is owner capital); an investment is always kept in.
export type PaymentSource = "company" | "owner" | "investment";

export const PAYMENT_SOURCES: { id: PaymentSource; label: string }[] = [
  { id: "company", label: "Company fund" },
  { id: "owner", label: "Owner's money" },
  { id: "investment", label: "Investment" },
];

export function sourceLabel(s: PaymentSource) {
  return PAYMENT_SOURCES.find((x) => x.id === s)?.label ?? s;
}

/** How an owner or investment payment stands: "To be paid back", "Kept in" or "Investment · kept in"; null for the fund. */
export function ownerMoneyChip(source: PaymentSource | string, payBack: boolean | null | undefined): string | null {
  if (source === "investment") return "Investment · kept in";
  if (source !== "owner") return null;
  return payBack ? "To be paid back" : "Kept in";
}
