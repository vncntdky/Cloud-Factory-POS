"use client";

// The register: tap or scan products into the cart (tapping a product already in the cart takes it
// out; quantities change with − / + in the cart; each scan adds one), then Charge opens the checkout sheet
// (buyer, discount, payment or "Not paid yet", age check). Products that can be sold come first; the sold-out ones
// wait under a closed fold. Prices shown here are for the cashier; the database prices the sale again when it's
// completed. Owners and managers can tick Reseller price and type each price, paid at checkout (no "Not paid yet");
// the database checks them.
// Sell on a reservation puts its pieces in the cart; one sale can take several of the same customer (lib/holds.ts), and
// the database closes each one with the sale. Pieces reserved for anyone else stay on the shelf: the database refuses the
// sale. Owners and managers can Sell anyway, after seeing whose reservation gives up how many.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDeferredValue, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { completeSale } from "@/app/(staff)/sell-actions";
import { EmptyState } from "@/components/EmptyState";
import { Icon } from "@/components/Icon";
import { Money } from "@/components/Money";
import { Fold } from "@/components/reports/Fold";
import { toast } from "@/components/Toaster";
import {
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHODS,
  SALE_METHODS,
  buyerKey,
  centsToInput,
  pesos,
  pesos2,
  productLabel,
  toCents,
  type SaleMethod,
} from "@/lib/format";
import { customerHolds, giveUp, heldPieces, sellHold, withoutHeld, type Hold } from "@/lib/holds";
import { photoThumb } from "@/lib/photos";

export type RegisterProduct = {
  id: string;
  brand: string | null;
  name: string;
  variant: string | null;
  barcode: string | null;
  price_cents: number;
  on_hand: number;
  category_id: string | null;
  photo_path: string | null;
  /** Pieces held for customers (reservations); only an owner or manager can sell them to anyone else. */
  reserved: number;
};

export type RegisterProps = {
  products: RegisterProduct[];
  categories: { id: string; name: string }[];
  minAge: number;
  /** null: no limit (owners and managers). */
  discountLimitCents: number | null;
  allowNegative: boolean;
  canEditProducts: boolean;
  /** Owners and managers: the Reseller price switch at checkout. */
  canResell: boolean;
  /** Owners and managers: Sell anyway, for pieces reserved for someone else. */
  canSellReserved: boolean;
  /** Buyers who still owe, suggested in the buyer field. */
  buyerNames: string[];
  /** Every active reservation, oldest first. */
  holds: Hold[];
  /** Sell tapped on a reservation (/sell?reservation=…): its pieces go in the cart and are free to sell. */
  reservationId?: string | null;
};

type Line = { id: string; qty: number };
type Done = {
  id: string;
  saleNumber: number;
  totalCents: number;
  changeCents: number | null;
  method: SaleMethod;
  buyer: string;
  reseller: boolean;
};

const CART_KEY = "vp-cart";

function newRef() {
  return crypto.randomUUID();
}

/** Next round amounts a customer is likely to hand over for this total. */
function cashSuggestions(total: number) {
  const out = new Set<number>([total]);
  for (const step of [10000, 50000, 100000]) {
    const up = Math.ceil(total / step) * step;
    if (up > total) out.add(up);
  }
  return [...out].sort((a, b) => a - b).slice(0, 4);
}

export function Register({
  products,
  categories,
  minAge,
  discountLimitCents,
  allowNegative,
  canEditProducts,
  canResell,
  canSellReserved,
  buyerNames,
  holds,
  reservationId = null,
}: RegisterProps) {
  const router = useRouter();
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const byBarcode = useMemo(
    () => new Map(products.filter((p) => p.barcode).map((p) => [p.barcode!.toLowerCase(), p])),
    [products],
  );

  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [category, setCategory] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  /** The reservations Sell was tapped on, saved with the cart. */
  const [holdIds, setHoldIds] = useState<string[]>([]);
  /** The customer whose reserved pieces left the cart when Sell was tapped for another one. */
  const [putBack, setPutBack] = useState<string | null>(null);
  const [clientRef, setClientRef] = useState<string>("");

  /** null: nothing typed, so a reservation's customer shows (see `buyer`). */
  const [typedBuyer, setBuyer] = useState<string | null>(null);
  const [discount, setDiscount] = useState("");
  const [method, setMethod] = useState<SaleMethod>("cash");
  const [tendered, setTendered] = useState("");
  const [reference, setReference] = useState("");
  const [ageOk, setAgeOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  // Reseller price: the switch and each product's typed price. Not saved with the cart (a reload drops them).
  const [reseller, setReseller] = useState(false);
  const [prices, setPrices] = useState<Record<string, string>>({});
  /** Products whose price was typed in its own field; the others follow the first price typed. */
  const [touched, setTouched] = useState<Record<string, boolean>>({});

  const searchRef = useRef<HTMLInputElement>(null);
  const sheetRef = useRef<HTMLDialogElement>(null);
  const doneRef = useRef<HTMLDialogElement>(null);

  // The cart survives a reload (per device), and so do the reservations being sold from it, so Sell on a second one for
  // the same customer adds to the first. Lines for products that are gone are dropped; reservations closed since (on
  // another phone) no longer count, and their pieces stay in the cart as ordinary ones.
  useEffect(() => {
    let cart: Line[] = [];
    let ids: string[] = [];
    let ref = "";
    try {
      const saved = JSON.parse(localStorage.getItem(CART_KEY) ?? "null") as { ref?: string; lines?: Line[]; holds?: string[] } | null;
      cart = (saved?.lines ?? []).filter((l) => byId.has(l.id) && l.qty > 0);
      ids = saved?.holds ?? [];
      ref = saved?.ref ?? "";
    } catch {
      /* nothing usable saved: start with an empty cart */
    }
    // Sell was tapped on a reservation: its pieces go in the cart; the customer's name follows (`buyer`).
    const hold = holds.find((h) => h.id === reservationId && byId.has(h.productId));
    if (hold) {
      const next = sellHold(holds, hold, cart, ids);
      cart = next.lines;
      ids = next.tapped;
      setPutBack(next.putBack);
      // Drop ?reservation= so a reload keeps the cart as it is.
      router.replace("/sell", { scroll: false });
    }
    setLines(cart);
    setHoldIds(ids);
    setClientRef(ref || newRef());
    // Only on first load: later product changes are reconciled at checkout by the database.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!clientRef) return;
    try {
      localStorage.setItem(CART_KEY, JSON.stringify({ ref: clientRef, lines, holds: holdIds }));
    } catch {
      /* storage blocked: the cart still works for this page */
    }
  }, [clientRef, lines, holdIds]);

  const qtyOf = (id: string) => lines.find((l) => l.id === id)?.qty ?? 0;

  /** Selling a reservation: everything reserved for that customer (else empty). All of it is free for this sale, not only
   *  the last one tapped, and the ones whose product is in the cart (`selling`) close with it. */
  const theirs = customerHolds(holds, holdIds, lines);
  const selling = theirs.filter((h) => qtyOf(h.productId) > 0);
  const heldFor = selling[0]?.customerName ?? null;
  const buyer = typedBuyer ?? heldFor ?? "";
  /** Reserved pieces of a product that are for other customers. */
  const heldForOthers = (p: RegisterProduct) => p.reserved - heldPieces(theirs, p.id);
  /** Pieces that can go in this sale: on the shelf, minus what's held for other customers. The database checks it again. */
  const free = (p: RegisterProduct) => p.on_hand - heldForOthers(p);
  /** Selling past the count (Settings) skips the count, never what is reserved for someone else. */
  const limited = (p: RegisterProduct) => !allowNegative || heldForOthers(p) > 0;
  /** The cart holds more than can go in this sale: another phone sold or reserved pieces since, or they were added anyway. */
  const tooMany = (p: RegisterProduct) => limited(p) && qtyOf(p.id) > free(p);
  /** Sell anyway can cover this many: the pieces short are on the shelf, reserved for someone else. */
  const canTake = (p: RegisterProduct, qty: number) =>
    canSellReserved && heldForOthers(p) > 0 && (allowNegative || qty <= p.on_hand);
  /** What is left for this sale, as the database says it: "Only 1 of … free to sell (3 reserved)". Without a name on the
   *  product's own cart line. */
  function leftToSell(p: RegisterProduct, name = "") {
    const others = heldForOthers(p);
    if (free(p) <= 0 && others <= 0) return name ? `${name} is out of stock` : "Out of stock";
    return `${free(p) > 0 ? `Only ${free(p)}` : "None"}${name && ` of ${name}`} free to sell${others > 0 ? ` (${others} reserved)` : ""}`;
  }
  /** Fewer pieces in the cart than the customer reserved: these stay reserved after the sale. The database takes only the
   *  pieces sold off the reservation, because the rest is still promised (maybe paid for); ✕ on the product cancels it. */
  const staysReserved = (id: string) => Math.max(0, heldPieces(selling, id) - qtyOf(id));
  /** "Not now": their reserved pieces go out of the cart and stay reserved. */
  function stopSelling() {
    setLines(withoutHeld(lines, selling));
    setHoldIds([]);
  }

  function add(p: RegisterProduct, n = 1, anyway = false) {
    const next = qtyOf(p.id) + n;
    if (!anyway && limited(p) && next > free(p)) {
      toast({
        text: leftToSell(p, productLabel(p)),
        icon: "alert",
        // Checkout then says whose reservation gives up the piece, and asks again.
        ...(canTake(p, next) ? { actionLabel: "Add anyway", onAction: () => add(p, n, true) } : {}),
      });
      return false;
    }
    setLines((ls) =>
      ls.some((l) => l.id === p.id) ? ls.map((l) => (l.id === p.id ? { ...l, qty: l.qty + n } : l)) : [...ls, { id: p.id, qty: n }],
    );
    setError(null);
    return true;
  }

  /** Takes a product out. If it was reserved, this sale no longer sells that reservation, even if the product is
   *  added again (it may be for someone else); the customer's others in the cart are still being sold. */
  function remove(id: string) {
    setLines((ls) => ls.filter((l) => l.id !== id));
    setHoldIds(selling.filter((h) => h.productId !== id).map((h) => h.id));
    setError(null);
  }

  function setQty(id: string, qty: number) {
    if (qty <= 0) {
      remove(id);
      return;
    }
    const p = byId.get(id);
    // One less always works: with 4 in the cart and 1 free, the way down is through 3. One more of a reserved piece works
    // for who can sell it anyway: the line and Checkout say so.
    if (p && limited(p) && qty > qtyOf(id) && qty > free(p) && !canTake(p, qty)) {
      toast({ text: leftToSell(p, productLabel(p)), icon: "alert" });
      return;
    }
    setLines((ls) => ls.map((l) => (l.id === id ? { ...l, qty } : l)));
    setError(null);
  }

  /** Tapping a tile: not in the cart → add 1; already in the cart → take it out (Undo puts it back). */
  function toggle(p: RegisterProduct) {
    const q = qtyOf(p.id);
    if (q === 0) {
      add(p);
      return;
    }
    const before = holdIds;
    remove(p.id);
    toast({
      text: `Removed ${productLabel(p)}`,
      icon: "trash",
      duration: 3000,
      actionLabel: "Undo",
      onAction: () => {
        setLines((ls) => (ls.some((l) => l.id === p.id) ? ls : [...ls, { id: p.id, qty: q }]));
        setHoldIds(before);
      },
    });
  }

  function clearCart() {
    setLines([]);
    setHoldIds([]);
    setBuyer(null);
    setDiscount("");
    setTendered("");
    setReference("");
    setAgeOk(false);
    setMethod("cash");
    setReseller(false);
    setPrices({});
    setTouched({});
    setError(null);
    setClientRef(newRef());
  }

  /** Reseller price: the first price typed among lines with the same regular price fills the others; each stays
   *  editable. Once another line of that price is typed in, no line copies any more, so a later edit never changes
   *  a price already showing. */
  function typePrice(p: RegisterProduct, value: string) {
    const group = cart.filter((l) => l.id !== p.id && l.product.price_cents === p.price_cents);
    const follow = group.every((l) => !touched[l.id]) ? group : [];
    setPrices((ps) => ({ ...ps, ...Object.fromEntries(follow.map((l) => [l.id, value])), [p.id]: value }));
    setTouched((t) => ({ ...t, [p.id]: true }));
    setError(null);
  }

  /** Enter in the search box: an exact barcode, or the only match, goes into the cart. */
  function onSearchSubmit(e: FormEvent) {
    e.preventDefault();
    const q = query.trim().toLowerCase();
    if (!q) return;
    const hit = byBarcode.get(q) ?? (filtered.length === 1 ? filtered[0] : undefined);
    if (hit) {
      if (add(hit)) toast({ text: `Added ${productLabel(hit)}`, icon: "plus", duration: 1800 });
      setQuery("");
    } else if (filtered.length === 0) {
      toast({ text: `No product matches "${query.trim()}"`, icon: "alert" });
    }
  }

  // A barcode scanner types fast and ends with Enter. When focus isn't in a field, catch that
  // burst anywhere on the page so scanning works without tapping the search box first.
  useEffect(() => {
    let buf = "";
    let last = 0;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (document.querySelector("dialog[open]")) return;
      const now = Date.now();
      if (now - last > 60) buf = "";
      last = now;
      if (e.key === "Enter") {
        if (buf.length >= 4) {
          const hit = byBarcode.get(buf.toLowerCase());
          if (hit) {
            if (add(hit)) toast({ text: `Added ${productLabel(hit)}`, icon: "plus", duration: 1800 });
          } else {
            toast({ text: `No product has barcode ${buf}`, icon: "alert" });
          }
          e.preventDefault();
        }
        buf = "";
      } else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
        buf += e.key;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const searching = deferredQuery.trim() !== "";
  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (category && p.category_id !== category) return false;
      if (!q) return true;
      return productLabel(p).toLowerCase().includes(q) || (p.barcode ?? "").toLowerCase().includes(q);
    });
  }, [products, deferredQuery, category]);
  // What is on the shelf comes first; the sold-out ones wait under a fold, but never one that is in the cart. Pieces all
  // reserved are not sold out: their tile stays and says Reserved. A search shows every match, what can be sold first, with
  // no fold.
  const canSell = (p: RegisterProduct) => !limited(p) || free(p) > 0;
  const isSoldOut = (p: RegisterProduct) => limited(p) && p.on_hand <= 0 && qtyOf(p.id) === 0;
  const grid = searching
    ? [...filtered.filter(canSell), ...filtered.filter((p) => !canSell(p))]
    : filtered.filter((p) => !isSoldOut(p));
  const folded = searching ? [] : filtered.filter(isSoldOut);

  const cart = lines
    .map((l) => ({ ...l, product: byId.get(l.id) }))
    .filter((l): l is Line & { product: RegisterProduct } => !!l.product);
  const pieces = cart.reduce((n, l) => n + l.qty, 0);
  const resell = canResell && reseller;
  /** The reseller price typed for a product, in centavos: null while it's empty or not usable. */
  const typedCents = (p: RegisterProduct) => {
    const c = toCents(prices[p.id] ?? "");
    return c !== null && c >= 100 && c <= p.price_cents ? c : null;
  };
  /** Why a typed reseller price can't be used (null when it's empty or fine). */
  const priceError = (p: RegisterProduct) => {
    const text = (prices[p.id] ?? "").trim();
    if (text === "") return null;
    const c = toCents(text);
    if (c === null) return "Enter an amount like 280 or 279.50";
    if (c < 100) return "At least ₱1";
    if (c > p.price_cents) return `Up to the regular price, ${pesos(p.price_cents)}`;
    return null;
  };
  const priceOf = (p: RegisterProduct) => (resell ? (typedCents(p) ?? p.price_cents) : p.price_cents);
  const subtotal = cart.reduce((n, l) => n + l.qty * priceOf(l.product), 0);
  const regularTotal = cart.reduce((n, l) => n + l.qty * l.product.price_cents, 0);
  const pricesMissing = resell && cart.some((l) => typedCents(l.product) === null);
  const discountCents = resell ? 0 : (toCents(discount) ?? 0);
  const discountBad = !resell && discount.trim() !== "" && (toCents(discount) === null || discountCents < 0);
  const discountTooBig = discountCents > subtotal;
  const overLimit = discountLimitCents !== null && discountCents > discountLimitCents;
  const total = Math.max(0, subtotal - discountCents);
  const tenderedCents = method === "cash" ? (tendered.trim() === "" ? total : toCents(tendered)) : null;
  const cashShort = method === "cash" && (tenderedCents === null || tenderedCents < total);
  const change = method === "cash" && tenderedCents !== null ? tenderedCents - total : null;
  // A reseller pays at checkout. "Not paid yet" picked before ticking Reseller price leaves nothing picked (never a
  // quiet change to Cash), and it is still picked if the switch goes off again.
  const pickPayment = resell && method === "unpaid";
  const unpaid = method === "unpaid" && !resell;
  const buyerName = buyer.trim().replace(/\s+/g, " ");
  // Reserved pieces are sold in their customer's name (or with no name): the database refuses another one.
  const wrongBuyer = heldFor !== null && buyerName !== "" && buyerKey(buyerName) !== buyerKey(heldFor);
  /** Sell anyway: the pieces this sale takes from other customers' reservations, and whose. Empty when it can't or needn't. */
  const over = cart.filter((l) => tooMany(l.product));
  const takes = over.every((l) => canTake(l.product, l.qty))
    ? over.flatMap((l) =>
        giveUp(holds.filter((h) => h.productId === l.id && !theirs.includes(h)), l.qty - free(l.product)).map((t) => ({ ...t, product: l.product })),
      )
    : [];
  // Tiles get a photo area once any product has a photo, so the grid stays even.
  const showPhotos = useMemo(() => products.some((p) => p.photo_path), [products]);

  const blockedReason =
    cart.length === 0
      ? "Add an item first"
      : pricesMissing
        ? cart.some((l) => priceError(l.product) !== null) ? "Fix the reseller price" : "Type the reseller price for each item"
        : resell && !buyerName
          ? "Add the reseller's name"
          : pickPayment
            ? "Pick how the reseller paid"
            : discountBad || discountTooBig // never while Reseller price is on: no discount then
              ? "Fix the discount"
              : overLimit
                ? `Discounts over ${pesos(discountLimitCents)} need an owner or manager`
                : cashShort
                  ? "Cash received is less than the total"
                  : unpaid && !buyerName
                    ? "Add the buyer's name for a sale that isn't paid yet"
                    : wrongBuyer
                      ? `These pieces are reserved for ${heldFor}. Put that name back, or take them out of the cart`
                      : !ageOk
                        ? `Confirm the customer is ${minAge}+`
                        : null;

  function openCheckout() {
    if (cart.length === 0) return;
    setError(null);
    sheetRef.current?.showModal();
  }

  /** anyway: Sell anyway, with the reserved pieces `takes` shows. Charge never takes any. */
  async function charge(anyway = false) {
    if (blockedReason || busy) return;
    setBusy(true);
    setError(null);
    const res = await completeSale({
      clientRef,
      items: cart.map((l) => ({
        productId: l.id,
        quantity: l.qty,
        ...(resell ? { priceCents: typedCents(l.product) ?? 0 } : {}),
      })),
      ...(resell ? { reseller: true } : {}),
      discountCents,
      method,
      tenderedCents: method === "cash" ? tenderedCents : null,
      reference,
      ageVerified: ageOk,
      customerName: buyerName,
      reservationIds: selling.map((h) => h.id),
      ...(anyway ? { takeReserved: takes.map((t) => ({ reservationId: t.hold.id, pieces: t.pieces })) } : {}),
    }).catch(() => ({ ok: false as const, error: "Couldn't reach the server. Check your connection and try again." }));
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    sheetRef.current?.close();
    setDone({
      id: res.id,
      saleNumber: res.saleNumber,
      totalCents: res.totalCents,
      changeCents: res.changeCents,
      method: res.method,
      buyer: buyerName,
      reseller: res.reseller,
    });
    clearCart();
    router.refresh();
  }

  useEffect(() => {
    if (done) doneRef.current?.showModal();
  }, [done]);

  const tile = (p: RegisterProduct) => {
    const q = qtyOf(p.id);
    const avail = free(p);
    const out = avail <= 0;
    const low = !out && avail <= 3;
    // A tile in the cart stays tappable (to take it out); change its quantity in the cart.
    const soldOut = limited(p) && q === 0 && out;
    return (
      <button
        key={p.id}
        type="button"
        className="product-tile"
        data-qty={q || undefined}
        aria-pressed={q > 0}
        aria-disabled={soldOut || undefined}
        aria-label={`${productLabel(p)}, ${pesos(p.price_cents)}, ${out ? "none free to sell" : `${avail} free to sell`}${heldForOthers(p) > 0 ? `, ${heldForOthers(p)} reserved` : ""}${q ? `, ${q} in cart, tap to remove` : ""}`}
        onClick={() => toggle(p)}
      >
        {showPhotos && (
          <span className="product-tile__media" aria-hidden="true">
            {p.photo_path ? (
              <img src={photoThumb(p.photo_path, 384)!} alt="" loading="lazy" decoding="async" />
            ) : (
              <Icon name="image" />
            )}
          </span>
        )}
        <span className="product-tile__text">
          {p.brand && <span className="product-tile__brand">{p.brand}</span>}
          <span className="item-name">{p.name}</span>
          {p.variant && <span className="product-tile__variant">{p.variant}</span>}
        </span>
        <span className="product-tile__foot">
          <span className="product-tile__price">
            <Money cents={p.price_cents} />
          </span>
          <span className={`product-tile__stock${out ? " is-out" : low ? " is-low" : ""}`}>
            {out ? (heldForOthers(p) > 0 && p.on_hand > 0 ? "Reserved" : "Out") : `${avail} left`}
          </span>
        </span>
        <span className="product-tile__qty" aria-hidden="true">
          {q}
        </span>
      </button>
    );
  };

  const cartList = (
    <ul className="cart-lines" role="list">
      {cart.map((l) => (
        <li key={l.id} className={`cart-line${showPhotos ? " cart-line--photo" : ""}`}>
          {showPhotos && (
            <span className="thumb cart-line__thumb" aria-hidden="true">
              {l.product.photo_path ? (
                <img src={photoThumb(l.product.photo_path, 128)!} alt="" decoding="async" />
              ) : (
                <Icon name="image" />
              )}
            </span>
          )}
          <div className="cart-line__main">
            <span className="cart-line__name">{productLabel(l.product)}</span>
            <span className="t-sm muted">
              <Money cents={priceOf(l.product)} /> each
              {resell && typedCents(l.product) !== null && " · reseller"}
              {!allowNegative && l.qty === l.product.on_hand
                ? " · last in stock"
                : limited(l.product) && l.qty === free(l.product) && ` · no more free to sell (${heldForOthers(l.product)} reserved)`}
              {staysReserved(l.id) > 0 && ` · ${staysReserved(l.id)} more stay${staysReserved(l.id) === 1 ? "s" : ""} reserved`}
            </span>
            {tooMany(l.product) && (
              <span className="field__error">
                <Icon name="alert" />
                {leftToSell(l.product)}
              </span>
            )}
          </div>
          <div className="qty" role="group" aria-label={`Quantity of ${productLabel(l.product)}`}>
            <button
              type="button"
              className="qty__btn"
              aria-label={l.qty === 1 ? "Remove" : "One less"}
              onClick={() => setQty(l.id, l.qty - 1)}
            >
              <Icon name={l.qty === 1 ? "trash" : "minus"} />
            </button>
            <span className="qty__value" aria-live="polite">
              {l.qty}
            </span>
            <button type="button" className="qty__btn" aria-label="One more" onClick={() => setQty(l.id, l.qty + 1)}>
              <Icon name="plus" />
            </button>
          </div>
          <span className="cart-line__total">
            <Money cents={l.qty * priceOf(l.product)} />
          </span>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="register">
      <div className="register__shop stack">
        {heldFor !== null && (
          <div className="notice notice--info" role="status">
            <Icon name="bag" />
            <div>
              <p className="notice__title">
                Selling {heldFor}&apos;s reservation{selling.length > 1 ? "s" : ""}
              </p>
              {cart
                .filter((l) => heldPieces(selling, l.id) > 0)
                .map((l) => (
                  <p key={l.id}>
                    {productLabel(l.product)} ×&nbsp;{Math.min(l.qty, heldPieces(selling, l.id))}
                    {staysReserved(l.id) > 0 && ` of ${heldPieces(selling, l.id)}`}
                  </p>
                ))}
              <p>
                {cart.some((l) => staysReserved(l.id) > 0)
                  ? "The rest stays reserved."
                  : selling.length > 1
                    ? "They close when you charge."
                    : "It closes when you charge."}
              </p>
              {putBack && <p>{putBack}&apos;s pieces are out of the cart. They stay reserved.</p>}
            </div>
            <div className="notice__actions">
              <button type="button" className="text-btn" onClick={stopSelling}>
                Not now
              </button>
            </div>
          </div>
        )}
        <form className="search search--lg" role="search" onSubmit={onSearchSubmit}>
          <Icon name="search" className="search__icon" />
          <input
            ref={searchRef}
            className="input"
            type="search"
            placeholder="Scan or search products"
            aria-label="Scan or search products"
            autoComplete="off"
            enterKeyHint="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button className="search__clear" type="button" aria-label="Clear search" onClick={() => setQuery("")}>
              <Icon name="x" />
            </button>
          )}
          <kbd>/</kbd>
        </form>

        {categories.length > 0 && (
          <div className="filter-row" role="toolbar" aria-label="Category">
            <button type="button" className="filter-chip" aria-pressed={category === null} onClick={() => setCategory(null)}>
              All
            </button>
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                className="filter-chip"
                aria-pressed={category === c.id}
                onClick={() => setCategory(category === c.id ? null : c.id)}
              >
                {c.name}
              </button>
            ))}
          </div>
        )}

        {products.length === 0 ? (
          <EmptyState
            title="No products yet."
            text={
              canEditProducts
                ? "Add what you sell, with prices and opening stock."
                : "Ask the owner or a manager to add products."
            }
            action={
              canEditProducts ? (
                <Link className="btn btn--money" href="/inventory/new">
                  <Icon name="plus" />
                  Add product
                </Link>
              ) : undefined
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            compact
            title="No matches."
            action={
              <button
                type="button"
                className="text-btn"
                onClick={() => {
                  setQuery("");
                  setCategory(null);
                }}
              >
                Show all products
              </button>
            }
          />
        ) : (
          <>
            {grid.length > 0 ? (
              <div className="product-grid">{grid.map(tile)}</div>
            ) : (
              <p className="t-sm muted">Nothing in stock here.</p>
            )}
            {folded.length > 0 && (
              <Fold title={`Sold out (${folded.length})`}>
                <div className="product-grid">{folded.map(tile)}</div>
              </Fold>
            )}
          </>
        )}
      </div>

      {/* Desktop: the cart sits beside the products. */}
      <aside className="register__cart card" aria-label="Cart">
        <div className="card__head">
          <h2 className="card__title">Cart</h2>
          {cart.length > 0 && (
            <button type="button" className="text-btn text-btn--danger" onClick={clearCart}>
              Clear
            </button>
          )}
        </div>
        <div className="card__body">
          {cart.length === 0 ? (
            <p className="t-sm muted">Tap or scan a product to start a sale. Tap it again to take it out.</p>
          ) : (
            cartList
          )}
        </div>
        <div className="card__foot stack stack-3">
          <dl className="dl">
            <dt>
              {pieces} {pieces === 1 ? "piece" : "pieces"}
            </dt>
            <dd>
              <Money cents={subtotal} decimals={2} />
            </dd>
          </dl>
          <button type="button" className="btn btn--money btn--lg btn--block" disabled={cart.length === 0} onClick={openCheckout}>
            Charge {pesos2(subtotal)}
          </button>
        </div>
      </aside>

      {/* Phone and tablet: total + Charge in the thumb zone. */}
      {cart.length > 0 && (
        <div className="actionbar register__bar">
          <div className="actionbar__inner">
            <div className="actionbar__total">
              <span className="eyebrow">
                {pieces} {pieces === 1 ? "piece" : "pieces"}
                {resell && " · Reseller"}
              </span>
              <span className="num-hero">
                <Money cents={subtotal} decimals={2} />
              </span>
            </div>
            <div className="actionbar__actions">
              <button type="button" className="btn btn--money btn--lg" onClick={openCheckout}>
                Charge
              </button>
            </div>
          </div>
        </div>
      )}

      <dialog
        ref={sheetRef}
        className="sheet sheet--wide"
        aria-labelledby="checkout-title"
        onClick={(e) => {
          if (e.target === e.currentTarget && !busy) e.currentTarget.close();
        }}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <div className="sheet__handle" aria-hidden="true" />
        <header className="sheet__head">
          <h2 className="sheet__title" id="checkout-title">
            Checkout
          </h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="Back to products"
            disabled={busy}
            onClick={() => sheetRef.current?.close()}
          >
            <Icon name="x" />
          </button>
        </header>
        <div className="sheet__body stack stack-6">
          {cart.length === 0 ? <p className="muted">The cart is empty.</p> : cartList}

          {canResell && (
            <label className="check-row">
              <input
                id="co-reseller"
                type="checkbox"
                className="check"
                checked={reseller}
                onChange={(e) => {
                  setReseller(e.target.checked);
                  if (e.target.checked) setDiscount("");
                  setError(null);
                }}
              />
              <span className="grow">
                <span className="check-row__title">Reseller price</span>
                <span className="t-sm muted">
                  Type the price you agreed for each item. No discount on top, and they pay now.
                </span>
              </span>
            </label>
          )}

          {resell && cart.length > 0 && (
            <>
              <fieldset className="fieldset">
                <legend className="eyebrow">Reseller price each</legend>
                <div className="stack">
                  {cart.map((l) => {
                    const p = l.product;
                    const err = priceError(p);
                    const cents = typedCents(p);
                    const left = free(p) - l.qty;
                    return (
                      <div className="field" key={l.id}>
                        <label className="field__label" htmlFor={`co-rp-${l.id}`}>
                          {productLabel(p)} × {l.qty}
                        </label>
                        <div className="input-affix">
                          <span className="input-affix__prefix">₱</span>
                          <input
                            id={`co-rp-${l.id}`}
                            className="input input--num"
                            inputMode="decimal"
                            enterKeyHint="done"
                            autoComplete="off"
                            placeholder={centsToInput(p.price_cents)}
                            value={prices[l.id] ?? ""}
                            onChange={(e) => typePrice(p, e.target.value)}
                            aria-invalid={!!err || undefined}
                            aria-describedby={`co-rp-${l.id}-hint`}
                          />
                        </div>
                        {err ? (
                          <p className="field__error" id={`co-rp-${l.id}-hint`}>
                            <Icon name="alert" />
                            {err}
                          </p>
                        ) : (
                          <p className="field__hint" id={`co-rp-${l.id}-hint`}>
                            {`Regular ${pesos(p.price_cents)}`}
                            {cents !== null && ` · ${pesos(p.price_cents - cents)} off each`}
                            {` · leaves ${left > 0 ? left : "none"} on the shelf`}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </fieldset>
              <div className="notice notice--info">
                <Icon name="box" />
                <div>
                  <p>
                    These pieces leave the shelf your own buyers use. For a big order, order the reseller&apos;s pieces
                    on top of the next batch instead, and sell them when it arrives (SOP 20).
                  </p>
                </div>
              </div>
            </>
          )}

          <div className="field">
            <label className="field__label" htmlFor="co-buyer">
              {resell ? "Reseller" : "Buyer"} {!unpaid && !resell && <span className="optional">(optional)</span>}
            </label>
            <input
              id="co-buyer"
              className="input"
              autoComplete="off"
              autoCapitalize="words"
              enterKeyHint="done"
              maxLength={80}
              placeholder="Name"
              list={buyerNames.length > 0 ? "co-buyer-names" : undefined}
              value={buyer}
              onChange={(e) => setBuyer(e.target.value)}
              aria-invalid={wrongBuyer || ((unpaid || resell) && !buyerName && buyer !== "") || undefined}
              aria-describedby="co-buyer-hint"
            />
            {buyerNames.length > 0 && (
              <datalist id="co-buyer-names">
                {buyerNames.map((n) => (
                  <option key={n} value={n} />
                ))}
              </datalist>
            )}
            <p className="field__hint" id="co-buyer-hint">
              {resell
                ? "Needed for a reseller sale. Shows on the receipt and in Sales."
                : unpaid
                  ? "Needed so you know who to collect from."
                  : "Shows on the receipt and in Sales."}
            </p>
          </div>

          {!resell && (
            <div className="field">
              <label className="field__label" htmlFor="co-discount">
                Discount <span className="optional">(optional)</span>
              </label>
              <div className="input-affix">
                <span className="input-affix__prefix">₱</span>
                <input
                  id="co-discount"
                  className="input input--num"
                  inputMode="decimal"
                  enterKeyHint="done"
                  placeholder="0"
                  value={discount}
                  onChange={(e) => setDiscount(e.target.value)}
                  aria-invalid={discountBad || discountTooBig || overLimit || undefined}
                  aria-describedby="co-discount-hint"
                />
              </div>
              {discountBad || discountTooBig || overLimit ? (
                <p className="field__error" id="co-discount-hint">
                  <Icon name="alert" />
                  {discountBad
                    ? "Enter an amount like 50 or 49.50"
                    : discountTooBig
                      ? "The discount can't be more than the subtotal"
                      : `Up to ${pesos(discountLimitCents)} without an owner or manager`}
                </p>
              ) : (
                <p className="field__hint" id="co-discount-hint">
                  {discountLimitCents !== null ? `Up to ${pesos(discountLimitCents)}.` : "Pesos off the whole sale."}
                </p>
              )}
            </div>
          )}

          <fieldset className="fieldset">
            <legend className="eyebrow">Payment</legend>
            <div
              className="choice-group"
              role="radiogroup"
              aria-label="Payment method"
              aria-describedby={resell ? "co-pay-hint" : undefined}
            >
              {(resell ? PAYMENT_METHODS : SALE_METHODS).map((m) => (
                <button
                  key={m}
                  type="button"
                  className="choice"
                  role="radio"
                  aria-checked={method === m}
                  onClick={() => setMethod(m)}
                >
                  {PAYMENT_METHOD_LABELS[m]}
                </button>
              ))}
            </div>
            {resell && (
              <p className="field__hint" id="co-pay-hint">
                Resellers pay at checkout, so Not paid yet is off.
              </p>
            )}
          </fieldset>

          {method === "cash" ? (
            <div className="field">
              <label className="field__label" htmlFor="co-cash">
                Cash received
              </label>
              <div className="input-affix">
                <span className="input-affix__prefix input-affix__prefix--lg">₱</span>
                <input
                  id="co-cash"
                  className="input input--num"
                  inputMode="decimal"
                  enterKeyHint="done"
                  placeholder={centsToInput(total)}
                  value={tendered}
                  onChange={(e) => setTendered(e.target.value)}
                  aria-invalid={cashShort || undefined}
                  aria-describedby="co-cash-hint"
                />
              </div>
              <div className="choice-group quick-cash" role="group" aria-label="Quick amounts">
                {cashSuggestions(total).map((c) => (
                  <button
                    key={c}
                    type="button"
                    className="choice"
                    aria-pressed={tenderedCents === c && tendered !== ""}
                    onClick={() => setTendered(centsToInput(c))}
                  >
                    {c === total ? "Exact" : pesos(c)}
                  </button>
                ))}
              </div>
              <p className={cashShort ? "field__error" : "change-due"} id="co-cash-hint" aria-live="polite">
                {cashShort ? (
                  <>
                    <Icon name="alert" />
                    Less than the total ({pesos2(total)})
                  </>
                ) : (
                  <>
                    Change <Money cents={change ?? 0} decimals={2} />
                  </>
                )}
              </p>
            </div>
          ) : pickPayment ? null : unpaid ? (
            <div className="notice notice--info" role="status">
              <Icon name="wallet" />
              <div>
                <p className="notice__title">
                  {buyerName || "The buyer"} owes {pesos2(total)}.
                </p>
                <p>The pieces leave stock now. The sale waits under Owed until it&apos;s paid.</p>
              </div>
            </div>
          ) : (
            <div className="field">
              <label className="field__label" htmlFor="co-ref">
                Reference no. <span className="optional">(optional)</span>
              </label>
              <input
                id="co-ref"
                className="input"
                autoComplete="off"
                maxLength={60}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                aria-describedby="co-ref-hint"
              />
              <p className="field__hint" id="co-ref-hint">
                From the {PAYMENT_METHOD_LABELS[method]} receipt, to match it later.
              </p>
            </div>
          )}

          <label className={`age-check${ageOk ? " is-checked" : ""}`}>
            <input type="checkbox" className="check" checked={ageOk} onChange={(e) => setAgeOk(e.target.checked)} />
            <Icon name="id" />
            <span className="grow">
              <span className="age-check__title">Customer is {minAge} or older</span>
              <span className="t-sm muted">I checked a valid ID, or they look well over {minAge + 7}.</span>
            </span>
          </label>
        </div>
        <footer className="sheet__foot checkout-foot">
          {/* Beside Charge, not at the end of the form: there it was off the screen on a phone. */}
          {(error || takes.length > 0) && (
            <div className="notice notice--danger" role="alert">
              <Icon name="alert" />
              <div>
                <p className="notice__title">{error ? "Not charged." : "Reserved for someone else."}</p>
                {error && <p>{error}</p>}
                {takes.length > 0 && (
                  <div className="checkout-takes">
                    {takes.map(({ hold: h, pieces: n, product: p }) => (
                      <p key={h.id}>
                        <strong>{h.customerName}</strong>: {h.qty} {over.length > 1 ? productLabel(p) : (p.variant ?? p.name)} reserved. Sell
                        anyway takes{" "}
                        {n < h.qty
                          ? `${n}, ${h.qty - n} stay${h.qty - n === 1 ? "s" : ""} reserved.`
                          : `${n === 1 ? "it" : "them all"} and cancels the reservation.`}
                        {h.until && ` Hold until ${h.until}${h.late ? " (past)" : ""}.`}
                        {h.note && ` “${h.note}”`}
                      </p>
                    ))}
                  </div>
                )}
              </div>
              {takes.length > 0 && (
                <div className="notice__actions">
                  <button
                    type="button"
                    className="btn btn--danger btn--sm"
                    aria-disabled={!!blockedReason || busy || undefined}
                    aria-describedby={blockedReason ? "co-blocked" : undefined}
                    onClick={() => charge(true)}
                  >
                    Sell anyway
                  </button>
                </div>
              )}
            </div>
          )}
          <dl className="dl checkout-foot__totals">
            {resell && regularTotal !== subtotal && (
              <>
                <dt>At regular prices</dt>
                <dd>{pesos2(regularTotal)}</dd>
                <dt>Reseller prices</dt>
                <dd>−{pesos2(regularTotal - subtotal)}</dd>
              </>
            )}
            {discountCents > 0 && !discountBad && (
              <>
                <dt>Subtotal</dt>
                <dd>{pesos2(subtotal)}</dd>
                <dt>Discount</dt>
                <dd>−{pesos2(discountCents)}</dd>
              </>
            )}
            <dt className="dl__total">Total</dt>
            <dd className="dl__total">{pesos2(total)}</dd>
          </dl>
          <button
            type="button"
            className="btn btn--money btn--lg btn--block"
            aria-disabled={!!blockedReason || busy || undefined}
            aria-busy={busy || undefined}
            aria-describedby={blockedReason ? "co-blocked" : undefined}
            onClick={() => charge()}
          >
            {busy ? (unpaid ? "Saving…" : "Charging…") : unpaid ? `Save · owes ${pesos2(total)}` : `Charge ${pesos2(total)}`}
          </button>
          {blockedReason && (
            <p className="field__hint checkout-foot__why" id="co-blocked">
              {blockedReason}
            </p>
          )}
        </footer>
      </dialog>

      <dialog
        ref={doneRef}
        className="dialog"
        aria-labelledby="done-title"
        onClose={() => {
          setDone(null);
          searchRef.current?.focus();
        }}
      >
        {done && (
          <>
            <header className="sheet__head">
              <h2 className="sheet__title" id="done-title">
                Sale #{done.saleNumber} done
              </h2>
            </header>
            <div className="sheet__body stack stack-3 sale-done">
              <Icon name="check" className="sale-done__icon" />
              {done.method === "cash" && done.changeCents !== null ? (
                <>
                  <span className="eyebrow">Change</span>
                  <span className="num-hero">
                    <Money cents={done.changeCents} decimals={2} />
                  </span>
                  <span className="t-sm muted">Total {pesos2(done.totalCents)} · Cash</span>
                </>
              ) : done.method === "unpaid" ? (
                <>
                  <span className="eyebrow">Not paid yet</span>
                  <span className="num-hero">
                    <Money cents={done.totalCents} decimals={2} />
                  </span>
                  <span className="t-sm muted">{done.buyer} owes this. It&apos;s under Owed.</span>
                </>
              ) : (
                <>
                  <span className="eyebrow">{PAYMENT_METHOD_LABELS[done.method]}</span>
                  <span className="num-hero">
                    <Money cents={done.totalCents} decimals={2} />
                  </span>
                </>
              )}
              {done.reseller && <span className="t-sm muted">Reseller price</span>}
              {done.buyer && done.method !== "unpaid" && <span className="t-sm muted">Buyer: {done.buyer}</span>}
            </div>
            <footer className="sheet__foot">
              <Link className="btn btn--secondary" href={`/sales/${done.id}?print=1`}>
                <Icon name="printer" />
                Receipt
              </Link>
              <button type="button" className="btn btn--primary" autoFocus onClick={() => doneRef.current?.close()}>
                Next sale
              </button>
            </footer>
          </>
        )}
      </dialog>
    </div>
  );
}
