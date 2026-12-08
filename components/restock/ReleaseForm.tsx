"use client";

// Owner distributions (owner): up to what's safe to distribute, split owner : manager, paid from a place (Cash, GCash,
// Maya or Bank). Nothing is safe to distribute while anything is owed to the owner: the owner is paid back first.
import { useState } from "react";
import { releaseProfits, type RestockFormState } from "@/app/(staff)/restock/actions";
import { Icon } from "@/components/Icon";
import { Money } from "@/components/Money";
import { PlaceHint, WalletChoice, type Balances } from "@/components/finance/MoneyForms";
import { centsToInput, pesos, toCents } from "@/lib/format";
import { splitProfit } from "@/lib/pnl";
import { useFormAction } from "@/lib/use-form-action";
import type { Wallet } from "@/lib/wallets";

/** Why nothing is safe to distribute, by cause: the owner is owed (and why they can't be paid back yet), or the lines. */
function nothingSafe(owed: number, canPayBack: number, reserveDue: boolean) {
  if (owed <= 0) return "Nothing is safe to distribute yet. See the lines above for what holds it back.";
  if (canPayBack > 0) return `Nothing is safe to distribute until the owner is paid back (${pesos(canPayBack)} can be paid back now).`;
  if (reserveDue) return "Nothing is safe to distribute: set the next reserve, then pay the owner back.";
  return "Nothing is safe to distribute until the owner is paid back; no cash is left after tax, suppliers and the reserve yet.";
}

export function ReleaseForm({
  available,
  split,
  owed = 0,
  canPayBack = 0,
  reserveDue = false,
  balances,
}: {
  available: number;
  split: { owner: number; manager: number };
  /** Owed to the owner, what can be paid back now and whether Finance asks for the next reserve (the reason line). */
  owed?: number;
  canPayBack?: number;
  reserveDue?: boolean;
  /** What each place holds in the records, for the "holds only" hint. */
  balances?: Balances;
}) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(available > 0 ? centsToInput(available) : "");
  const [wallet, setWallet] = useState<Wallet>("cash");
  const [state, onSubmit, pending] = useFormAction<RestockFormState>(releaseProfits, null);
  const cents = toCents(amount) ?? 0;
  const s = splitProfit(Math.max(0, cents), split.owner, split.manager);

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
          Record distribution
        </button>
        {available <= 0 && <p className="field__hint">{nothingSafe(owed, canPayBack, reserveDue)}</p>}
      </div>
    );
  }
  return (
    <form onSubmit={onSubmit} className="stack" aria-label="Record distribution">
      <div className="form-grid form-grid--2">
        <div className="field">
          <label className="field__label" htmlFor="rel-amount">
            Amount to distribute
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
            />
          </div>
          <p className="field__hint">
            Up to <Money cents={available} />. Owner gets <Money cents={s.owner} />, manager <Money cents={s.manager} />.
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
          Distribute <Money cents={Math.max(0, cents)} />
        </button>
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpen(false)} disabled={pending}>
          Cancel
        </button>
      </div>
    </form>
  );
}
