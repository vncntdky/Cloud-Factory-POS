"use client";

// Money → Payouts (the owner): record profit paid out, split owner : manager, paid from a place (Cash, GCash, Maya or
// Bank). The amount starts at Can pay out, the one payout figure (risk_report: the next batch comes first); above it a
// warning says so. What the database allows is `available` (Safe to distribute) and hasn't changed: it refuses more, and
// anything at all while the owner is owed.
import { useState } from "react";
import { releaseProfits, type RestockFormState } from "@/app/(staff)/restock/actions";
import { Icon } from "@/components/Icon";
import { Money } from "@/components/Money";
import { PlaceHint, WalletChoice, type Balances } from "@/components/finance/MoneyForms";
import { centsToInput, pesos, toCents } from "@/lib/format";
import { splitProfit } from "@/lib/pnl";
import { useFormAction } from "@/lib/use-form-action";
import type { Wallet } from "@/lib/wallets";

/** Why the app allows nothing yet, by cause: the owner is owed (and why they can't be paid back yet), or the lines. */
function nothingAllowed(owed: number, canPayBack: number, reserveDue: boolean) {
  if (owed <= 0) return "Nothing can be paid out yet. The lines above show what holds it back.";
  if (canPayBack > 0) return `Nothing can be paid out until the owner is paid back (${pesos(canPayBack)} can be paid back now).`;
  if (reserveDue) return "Nothing can be paid out yet: set money aside for the next batch, then pay the owner back.";
  return "Nothing can be paid out until the owner is paid back, and no cash is left after tax, suppliers and the money set aside yet.";
}

export function ReleaseForm({
  available,
  canPayOut,
  warning,
  split,
  owed = 0,
  canPayBack = 0,
  reserveDue = false,
  balances,
}: {
  /** The most the app allows (Safe to distribute). */
  available: number;
  /** Can pay out, where the amount starts; null when it couldn't be worked out (the amount then starts empty). */
  canPayOut: number | null;
  /** Shown while the amount is above Can pay out: "That takes money Batch 6 needs." */
  warning: string;
  split: { owner: number; manager: number };
  /** Owed to the owner, what can be paid back now and whether the app asks for the next reserve (the reason line). */
  owed?: number;
  canPayBack?: number;
  reserveDue?: boolean;
  /** What each place holds in the records, for the "holds only" hint. */
  balances?: Balances;
}) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(canPayOut !== null && canPayOut > 0 ? centsToInput(canPayOut) : "");
  const [wallet, setWallet] = useState<Wallet>("cash");
  const [state, onSubmit, pending] = useFormAction<RestockFormState>(releaseProfits, null);
  const cents = toCents(amount) ?? 0;
  const s = splitProfit(Math.max(0, cents), split.owner, split.manager);
  const tooMuch = canPayOut !== null && cents - canPayOut >= 100; // Can pay out is in whole pesos

  if (!open) {
    return (
      <div>
        <button
          type="button"
          className="btn btn--money"
          onClick={() => setOpen(true)}
          disabled={available <= 0}
          aria-expanded={false}
        >
          Record a payout
        </button>
        {available <= 0 && <p className="field__hint">{nothingAllowed(owed, canPayBack, reserveDue)}</p>}
      </div>
    );
  }
  return (
    <form onSubmit={onSubmit} className="stack" aria-label="Record a payout">
      <div className="form-grid form-grid--2">
        <div className="field">
          <label className="field__label" htmlFor="rel-amount">
            Amount to pay out
          </label>
          <div className="input-affix">
            <span className="input-affix__prefix" aria-hidden="true">
              ₱
            </span>
            <input
              id="rel-amount"
              name="amount"
              className="input input--num"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
              aria-invalid={state?.field === "amount" || undefined}
              aria-describedby="rel-amount-warn rel-amount-h"
            />
          </div>
          <div id="rel-amount-warn" aria-live="polite">
            {tooMuch && (
              <p className="field__warn">
                <Icon name="alert" />
                {warning}
              </p>
            )}
          </div>
          <p className="field__hint" id="rel-amount-h">
            Owner gets <Money cents={s.owner} />, manager <Money cents={s.manager} />. The app allows up to <Money cents={available} />.
          </p>
          <PlaceHint wallet={wallet} cents={cents} balances={balances} />
        </div>
        <div className="field">
          <label className="field__label" htmlFor="rel-note">
            Note <span className="optional">(optional)</span>
          </label>
          <input id="rel-note" name="note" className="input" maxLength={200} placeholder="Profit for November…" />
        </div>
        <WalletChoice value={wallet} onChange={setWallet} className="span-all" />
      </div>
      {state?.error && (
        <p className="field__error" role="alert">
          <Icon name="alert" />
          {state.error}
        </p>
      )}
      <div className="btn-row">
        <button type="submit" className="btn btn--money btn--sm" disabled={pending} aria-busy={pending || undefined}>
          Pay out <Money cents={Math.max(0, cents)} />
        </button>
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpen(false)} disabled={pending}>
          Cancel
        </button>
      </div>
    </form>
  );
}
