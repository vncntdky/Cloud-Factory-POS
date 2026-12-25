// Reserved pieces in the register's cart. One sale can take several reservations of one customer: the cart remembers which
// ones Sell was tapped on, and public.sell_reservations closes them with the sale (it checks every rule again).
import { buyerKey } from "@/lib/format";

/** An active reservation: pieces held for a customer. */
export type Hold = { id: string; productId: string; qty: number; customerName: string };

type Line = { id: string; qty: number };

/** Pieces of a product these reservations hold. */
export function heldPieces(holds: Hold[], productId: string) {
  return holds.reduce((n, h) => n + (h.productId === productId ? h.qty : 0), 0);
}

/**
 * Every reservation of the customer being sold to: the ones Sell was tapped on first, then their others, oldest first.
 * Empty when no tapped reservation has its product in the cart, so the sale isn't for a reservation.
 */
export function customerHolds(holds: Hold[], tapped: string[], lines: Line[]): Hold[] {
  const inCart = (h: Hold) => lines.some((l) => l.id === h.productId);
  const start = holds.find((h) => tapped.includes(h.id) && inCart(h));
  if (!start) return [];
  const rank = (h: Hold) => (tapped.includes(h.id) ? tapped.indexOf(h.id) : tapped.length);
  return holds
    .filter((h) => buyerKey(h.customerName) === buyerKey(start.customerName))
    .sort((a, b) => rank(a) - rank(b));
}

/** The cart without the pieces these reservations hold; pieces added on top of them stay. */
export function withoutHeld(lines: Line[], holds: Hold[]): Line[] {
  return lines.map((l) => ({ ...l, qty: l.qty - heldPieces(holds, l.id) })).filter((l) => l.qty > 0);
}

/**
 * Sell tapped on a reservation: its pieces join the cart, on top of the same customer's already there. One customer a sale:
 * another customer's reserved pieces go out of the cart (they stay reserved) and `putBack` is that customer's name.
 */
export function sellHold(holds: Hold[], hold: Hold, lines: Line[], tapped: string[]) {
  const before = customerHolds(holds, tapped, lines);
  const same = before.length > 0 && buyerKey(before[0].customerName) === buyerKey(hold.customerName);
  const cart = same ? lines : withoutHeld(lines, before);
  const ids = same ? tapped : [];
  const again = ids.includes(hold.id);

  const inCart = cart.find((l) => l.id === hold.productId)?.qty ?? 0;
  // Pieces there for their other reservations of this product; the rest, added by hand, count towards this one.
  const others = again ? 0 : Math.min(inCart, heldPieces(holds.filter((h) => ids.includes(h.id)), hold.productId));
  const qty = Math.max(inCart, others + hold.qty);
  return {
    lines: inCart > 0 ? cart.map((l) => (l.id === hold.productId ? { ...l, qty } : l)) : [...cart, { id: hold.productId, qty }],
    tapped: again ? ids : [...ids, hold.id],
    putBack: same || before.length === 0 ? null : before[0].customerName,
  };
}
