"use client";

// How a batch was paid: in full, part (a downpayment) or not yet, and whose money paid (company fund, owner's money,
// investment). Used when ordering, when receiving a delivery and on Arrived (paid on pick-up). Sends pay = full |
// part | none, pay_amount (pesos, for part) and pay_source; for the company fund pay_wallet (where it was paid from),
// for the owner's money pay_back ("1" to be paid back, "0" kept in: the owner's form only; a manager's sends nothing and
// the database marks it to be paid back).
import { useState } from "react";
import { Icon } from "@/components/Icon";
import { Money } from "@/components/Money";
import { WalletChoice } from "@/components/finance/MoneyForms";
import { toCents } from "@/lib/format";
import { PAYMENT_SOURCES, type PaymentSource } from "@/lib/supplier-payments";

/**
 * Whose money paid, and what follows from it: the company fund says where it was paid from; the owner's money is to be
 * paid back unless the owner unticks it (a manager sees how it stands, read only); an investment is kept in the shop.
 * `payBack` is how an existing owner payment stands (new ones: to be paid back).
 */
export function SourceFollowUp({
  source,
  isOwner,
  walletName,
  wallet,
  payBack = true,
}: {
  source: PaymentSource;
  isOwner: boolean;
  walletName: string;
  wallet?: "cash" | "gcash" | "maya" | "bank";
  payBack?: boolean;
}) {
  const [back, setBack] = useState(payBack);
  if (source === "company")
    return (
      <>
        <p className="field__hint">Comes out of the company fund (what sales brought in).</p>
        <WalletChoice name={walletName} defaultValue={wallet ?? "cash"} />
      </>
    );
  if (source === "investment") return <p className="field__hint">Counts as owner capital: kept in the shop, not paid back.</p>;
  if (!isOwner)
    return (
      <p className="field__hint">
        {payBack ? "To be paid back to the owner" : "Kept in the shop as owner capital"} (the owner can change this on Finance →
        Balance).
      </p>
    );
  return (
    <>
      <input type="hidden" name="pay_back" value={back ? "1" : "0"} />
      <label className="check-row">
        <input type="checkbox" className="check" checked={back} onChange={(e) => setBack(e.target.checked)} />
        <span className="grow">
          <span className="check-row__title">To be paid back to the owner</span>
          <span className="t-sm muted">
            {back
              ? "Owed to the owner: paid back before any profit payout."
              : "Kept in the shop as owner capital: not paid back."}
          </span>
        </span>
      </label>
    </>
  );
}

type Pay = "full" | "part" | "none";
export type PayMode = "order" | "receive" | "pickup";

const LABELS: Record<PayMode, Record<Pay, { label: string; hint: string }>> = {
  order: {
    full: { label: "Paid in full", hint: "The whole order is paid now." },
    part: { label: "Downpayment", hint: "Part now, the rest on pick-up." },
    none: { label: "Cash on pick-up", hint: "Nothing paid yet: all of it is paid when you pick it up." },
  },
  receive: {
    full: { label: "Paid in full", hint: "All of it is paid." },
    part: { label: "Part paid", hint: "The rest stays owed to the supplier." },
    none: { label: "Not paid yet", hint: "All of it stays owed to the supplier." },
  },
  pickup: {
    full: { label: "Paid the rest", hint: "Everything still owed is paid on pick-up." },
    part: { label: "Paid part", hint: "The rest stays owed to the supplier." },
    none: { label: "Nothing now", hint: "What's still owed stays owed to the supplier." },
  },
};

export function PaymentFields({
  mode,
  total,
  invalid,
  idPrefix = "pay",
  isOwner = false,
}: {
  mode: PayMode;
  /** What "in full" comes to (centavos), when known: the order's cost, or what's still owed on pick-up. */
  total: number | null;
  invalid?: string;
  idPrefix?: string;
  /** The owner sees the "To be paid back to the owner" tick; a manager sees how it stands. */
  isOwner?: boolean;
}) {
  // On pick-up with pieces that have no cost, "the rest" can't be worked out: the amount paid is entered instead.
  const canFull = !(mode === "pickup" && total === null);
  const [pay, setPay] = useState<Pay>(!canFull ? "part" : mode === "pickup" && total !== null && total <= 0 ? "none" : "full");
  const [source, setSource] = useState<PaymentSource>("company");
  const [amount, setAmount] = useState("");
  const labels = LABELS[mode];
  const part = toCents(amount);
  const left = total === null ? null : pay === "full" ? 0 : pay === "none" ? total : part === null ? null : total - part;

  return (
    <div className="stack">
      <input type="hidden" name="pay" value={pay} />
      <fieldset className="fieldset">
        <legend className="field__label">{mode === "pickup" ? "Paid on pick-up" : "How it was paid"}</legend>
        <div className="choice-group" role="radiogroup" aria-label={mode === "pickup" ? "Paid on pick-up" : "How it was paid"}>
          {(["full", "part", "none"] as Pay[]).filter((p) => p !== "full" || canFull).map((p) => (
            <button key={p} type="button" className="choice" role="radio" aria-checked={pay === p} onClick={() => setPay(p)}>
              {labels[p].label}
            </button>
          ))}
        </div>
        <p className="field__hint">{labels[pay].hint}</p>
      </fieldset>

      {pay === "part" && (
        <div className="field">
          <label className="field__label" htmlFor={`${idPrefix}-amount`}>
            {mode === "order" ? "Downpayment" : "Amount paid"}
          </label>
          <div className="input-affix">
            <span className="input-affix__prefix" aria-hidden="true">
              ₱
            </span>
            <input
              id={`${idPrefix}-amount`}
              name="pay_amount"
              className="input input--num"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
              aria-invalid={invalid === "pay_amount" || undefined}
            />
          </div>
        </div>
      )}

      {pay !== "none" && (
        <fieldset className="fieldset">
          <legend className="field__label">Whose money paid</legend>
          <input type="hidden" name="pay_source" value={source} />
          <div className="choice-group" role="radiogroup" aria-label="Whose money paid">
            {PAYMENT_SOURCES.map((s) => (
              <button key={s.id} type="button" className="choice" role="radio" aria-checked={source === s.id} onClick={() => setSource(s.id)}>
                {s.label}
              </button>
            ))}
          </div>
          <SourceFollowUp source={source} isOwner={isOwner} walletName="pay_wallet" />
        </fieldset>
      )}

      {total === null && pay === "full" && mode !== "pickup" && (
        <p className="t-sm muted">Enter the cost per piece of every product, so the app knows what in full is.</p>
      )}
      {!canFull && (
        <p className="t-sm muted">Some pieces have no cost per piece, so enter the amount paid. Fix the costs on the batch page once it has arrived.</p>
      )}
      {total !== null && pay === "full" && (
        <p className="t-sm muted">
          <Money cents={total} /> paid {mode === "pickup" ? "on pick-up" : "now"}.
        </p>
      )}
      {total !== null && left !== null && pay !== "full" && (
        <p className={left < 0 ? "field__error" : "t-sm muted"} role={left < 0 ? "alert" : undefined}>
          {left < 0 ? (
            <>
              <Icon name="alert" />
              That&apos;s more than the <Money cents={total} /> {mode === "pickup" ? "still owed" : "it costs"}.
            </>
          ) : (
            <>
              <Money cents={left} /> {mode === "order" ? "to pay on pick-up" : "stays owed to the supplier"}.
            </>
          )}
        </p>
      )}
    </div>
  );
}
