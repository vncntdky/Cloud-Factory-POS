// Where the shop's money is: the Register (cash in the drawer), GCash, Maya and the Bank (bank transfers and card
// payments). Money in by a payment method goes to its place; every money-out says which place paid it ("Paid from"),
// and capital says where it went ("Put into"). Each non-cash place is worked out from its own last count; the Register
// is Finance's cash less the non-cash places (supabase/migrations/20261208000000_owner_pay_back_and_gcash.sql,
// wallet_now()). The database checks every rule; this file only names things.
import type { PaymentMethod } from "@/lib/format";

/** A place money is paid from or put into: cash = the Register. */
export type Wallet = "cash" | "gcash" | "maya" | "bank";
/** A place outside the drawer. */
export type NonCash = Exclude<Wallet, "cash">;
/** What can be counted: the drawer or a place outside it. */
export type Place = "register" | NonCash;

/** The four choices, as the forms show them: Cash · GCash · Maya · Bank. */
export const WALLETS: { id: Wallet; short: string; label: string; hint: string | null }[] = [
  { id: "cash", short: "Cash", label: "Register", hint: "cash in the drawer" },
  { id: "gcash", short: "GCash", label: "GCash", hint: null },
  { id: "maya", short: "Maya", label: "Maya", hint: null },
  { id: "bank", short: "Bank", label: "Bank", hint: "bank transfers and card payments" },
];

/** GCash first: the places outside the drawer. */
export const NON_CASH: NonCash[] = ["gcash", "maya", "bank"];

export function isWallet(v: unknown): v is Wallet {
  return v === "cash" || v === "gcash" || v === "maya" || v === "bank";
}

export function isNonCash(v: unknown): v is NonCash {
  return v === "gcash" || v === "maya" || v === "bank";
}

export function isPlace(v: unknown): v is Place {
  return v === "register" || isNonCash(v);
}

/** Register / GCash / Maya / Bank. */
export function walletLabel(w: Wallet | string | null | undefined): string {
  if (w === "cash" || w === "register") return "Register";
  return WALLETS.find((x) => x.id === w)?.label ?? String(w ?? "");
}

/** The place in a sentence: "the register", "GCash", "Maya", "the bank". */
export function placeName(p: Place | Wallet | string, capital = false): string {
  const s = p === "register" || p === "cash" ? "the register" : p === "bank" ? "the bank" : walletLabel(p);
  return capital ? `${s.charAt(0).toUpperCase()}${s.slice(1)}` : s;
}

/** "from GCash", "from Maya", "from the bank"; "" for cash from the register (the usual, so not said). */
export function fromWalletText(w: Wallet | string | null | undefined): string {
  return isNonCash(w) ? `from ${placeName(w)}` : "";
}

/** "into GCash", "into the bank"; "" for the register. */
export function intoWalletText(w: Wallet | string | null | undefined): string {
  return isNonCash(w) ? `into ${placeName(w)}` : "";
}

/** Where money paid by a method lands: card and bank transfers in the Bank. */
export const METHOD_WALLET: Record<PaymentMethod, Wallet> = {
  cash: "cash",
  gcash: "gcash",
  maya: "maya",
  card: "bank",
  bank_transfer: "bank",
};
