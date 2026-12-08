"use client";

// Money forms on Sales → Finance and wherever money goes out or comes in:
//   WalletChoice    Paid from / Put into: Cash · GCash · Maya · Bank (every money-out, and capital)
//   PlaceHint       "The register holds ₱X in the records" / "GCash holds only ₱X in the records"
//   PayBackForm     the owner: pay the owner back, up to Can pay back now
//   MoveToCashForm  owners and managers: money out of GCash, Maya or the bank as cash for the drawer, with its fee
//   CountForm       the register (owners and managers) or GCash, Maya, the bank (the owner)
//   OwnerMarkButton the owner: mark owner money kept in the shop or to be paid back
// The database checks every rule again (supabase/migrations/20261208000000_owner_pay_back_and_gcash.sql).
import { useState } from "react";
import {
  countMoney,
  moveToCash,
  payBackOwner,
  setOwnerMoneyMark,
  type RestockFormState,
} from "@/app/(staff)/restock/actions";
import { Icon } from "@/components/Icon";
import { Money } from "@/components/Money";
import { centsToInput, pesos, toCents } from "@/lib/format";
import { addDays } from "@/lib/time";
import { WALLETS, isNonCash, placeName, walletLabel, type NonCash, type Place, type Wallet } from "@/lib/wallets";
import { useFormAction } from "@/lib/use-form-action";

/** What each place holds in the records today (cash = the register). */
export type Balances = Partial<Record<Wallet, number>>;

function ErrorLine({ state }: { state: RestockFormState }) {
  if (!state?.error) return null;
  return (
    <p className="field__error" role="alert">
      <Icon name="alert" />
      {state.error}
    </p>
  );
}

/**
 * Where the money came from (legend "Paid from") or went (capital: "Put into"): four short choices, Cash by default.
 * Controlled when `value` is given (e.g. an expense's default follows its category until someone picks).
 */
export function WalletChoice({
  name = "wallet",
  legend = "Paid from",
  defaultValue = "cash",
  value,
  onChange,
  className,
}: {
  name?: string;
  legend?: "Paid from" | "Put into";
  defaultValue?: Wallet;
  value?: Wallet;
  onChange?: (w: Wallet) => void;
  className?: string;
}) {
  const [own, setOwn] = useState<Wallet>(defaultValue);
  const v = value ?? own;
  return (
    <fieldset className={`fieldset${className ? ` ${className}` : ""}`}>
      <legend className="field__label">{legend}</legend>
      <input type="hidden" name={name} value={v} />
      <div className="choice-group" role="radiogroup" aria-label={legend}>
        {WALLETS.map((w) => (
          <button
            key={w.id}
            type="button"
            className="choice"
            role="radio"
            aria-checked={v === w.id}
            onClick={() => {
              setOwn(w.id);
              onChange?.(w.id);
            }}
          >
            {w.short}
          </button>
        ))}
      </div>
      <p className="field__hint">Cash is the register (the drawer). Bank is bank transfers, also card payments.</p>
    </fieldset>
  );
}

/**
 * A line under an amount when it is more than the place holds in the records: from the register a hint only (the
 * drawer is never checked); from GCash, Maya or the bank the database refuses it, so it says so.
 */
export function PlaceHint({ wallet, cents, balances }: { wallet: Wallet; cents: number; balances?: Balances }) {
  const have = balances?.[wallet];
  if (have === undefined || !(cents > 0) || cents <= have) return null;
  if (wallet === "cash") return <p className="field__hint">The register holds {pesos(have)} in the records.</p>;
  return (
    <p className="t-sm text-alert">
      {placeName(wallet, true)} holds only {pesos(Math.max(0, have))} in the records. If it really holds more, the owner
      counts it first (Where the money is).
    </p>
  );
}

function PesoField({
  id,
  name,
  label,
  value,
  onChange,
  invalid,
  hint,
}: {
  id: string;
  name: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  invalid?: boolean;
  hint?: React.ReactNode;
}) {
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <div className="input-affix">
        <span className="input-affix__prefix" aria-hidden="true">
          ₱
        </span>
        <input
          id={id}
          name={name}
          className="input input--num"
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          required
          aria-invalid={invalid || undefined}
        />
      </div>
      {hint}
    </div>
  );
}

function DayField({ id, name, label, today, back, invalid }: { id: string; name: string; label: string; today: string; back: number; invalid?: boolean }) {
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        name={name}
        type="date"
        className="input"
        defaultValue={today}
        min={addDays(today, -back)}
        max={today}
        required
        aria-invalid={invalid || undefined}
      />
    </div>
  );
}

function NoteField({ id, placeholder }: { id: string; placeholder?: string }) {
  return (
    <div className="field span-all">
      <label className="field__label" htmlFor={id}>
        Note <span className="optional">(optional)</span>
      </label>
      <input id={id} name="note" className="input" maxLength={200} placeholder={placeholder} />
    </div>
  );
}

/**
 * The owner pays the owner back: up to Can pay back now (the lower of what is owed and the cash after tax, suppliers and
 * the inventory reserve). The day is today or up to 7 days back. Disabled at ₱0: the card says why above it.
 */
export function PayBackForm({
  canPayBack,
  owed,
  today,
  balances,
}: {
  canPayBack: number;
  owed: number;
  today: string;
  balances?: Balances;
}) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(canPayBack > 0 ? centsToInput(canPayBack) : "");
  const [wallet, setWallet] = useState<Wallet>("cash");
  const [state, onSubmit, pending] = useFormAction<RestockFormState>(payBackOwner, null);
  const cents = toCents(amount) ?? 0;
  if (!open) {
    return (
      <div>
        <button type="button" className="btn btn--money" onClick={() => setOpen(true)} disabled={canPayBack <= 0} aria-expanded={false}>
          Pay back
        </button>
      </div>
    );
  }
  return (
    <form onSubmit={onSubmit} className="stack" aria-label="Pay the owner back">
      <div className="form-grid form-grid--2">
        <PesoField
          id="pb-amount"
          name="amount"
          label="Amount to pay back"
          value={amount}
          onChange={setAmount}
          invalid={state?.field === "amount"}
          hint={
            <>
              <p className="field__hint">
                Up to <Money cents={canPayBack} /> now. Owed to the owner: <Money cents={owed} />.
              </p>
              <PlaceHint wallet={wallet} cents={cents} balances={balances} />
            </>
          }
        />
        <DayField id="pb-date" name="paid_on" label="Paid on" today={today} back={7} invalid={state?.field === "paid_on"} />
        <WalletChoice value={wallet} onChange={setWallet} className="span-all" />
        <NoteField id="pb-note" placeholder="e.g. Back for the Batch 4 pick-up" />
      </div>
      <p className="t-sm muted">Not an expense and not a payout: it lowers cash and what is owed to the owner.</p>
      <ErrorLine state={state} />
      <div className="btn-row">
        <button type="submit" className="btn btn--money btn--sm" disabled={pending} aria-busy={pending || undefined}>
          Pay back <Money cents={Math.max(0, cents)} />
        </button>
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpen(false)} disabled={pending}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/**
 * Owners and managers: money taken out of GCash, Maya or the bank as cash for the drawer. The place goes down by the
 * amount and the fee; the register goes up by the amount. The fee is a Payment fees expense paid from that place.
 */
export function MoveToCashForm({ places, today }: { places: { id: NonCash; cents: number }[]; today: string }) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState<NonCash>(places[0]?.id ?? "gcash");
  const [amount, setAmount] = useState("");
  const [fee, setFee] = useState("0");
  const [state, onSubmit, pending] = useFormAction<RestockFormState>(moveToCash, null);
  const cents = toCents(amount) ?? 0;
  const feeCents = toCents(fee) ?? 0;
  const balances: Balances = Object.fromEntries(places.map((p) => [p.id, p.cents]));
  if (!open) {
    return (
      <div>
        <button type="button" className="btn btn--secondary btn--sm" onClick={() => setOpen(true)} aria-expanded={false}>
          Move to cash
        </button>
      </div>
    );
  }
  return (
    <form onSubmit={onSubmit} className="stack edit-form" aria-label="Move to cash">
      <div className="form-grid form-grid--2">
        <fieldset className="fieldset span-all">
          <legend className="field__label">From</legend>
          <input type="hidden" name="from" value={from} />
          <div className="choice-group" role="radiogroup" aria-label="From">
            {places.map((p) => (
              <button key={p.id} type="button" className="choice" role="radio" aria-checked={from === p.id} onClick={() => setFrom(p.id)}>
                {walletLabel(p.id)}
              </button>
            ))}
          </div>
          <p className="field__hint">
            {walletLabel(from)} holds <Money cents={balances[from] ?? 0} /> in the records.
          </p>
        </fieldset>
        <PesoField
          id="mc-amount"
          name="amount"
          label="Amount moved to cash"
          value={amount}
          onChange={setAmount}
          invalid={state?.field === "amount"}
          hint={<PlaceHint wallet={from} cents={cents + feeCents} balances={balances} />}
        />
        <PesoField
          id="mc-fee"
          name="fee"
          label="Fee"
          value={fee}
          onChange={setFee}
          invalid={state?.field === "fee"}
          hint={
            <p className="field__hint">
              GCash charges 2% at partner outlets (₱13.80 on ₱690). ₱0 for a swap with the owner&apos;s own cash or a free bank
              withdrawal.
            </p>
          }
        />
        <DayField id="mc-date" name="moved_on" label="Moved on" today={today} back={7} invalid={state?.field === "moved_on"} />
        <NoteField id="mc-note" placeholder="e.g. Partner outlet, ref. no." />
      </div>
      <ErrorLine state={state} />
      <div className="btn-row">
        <button type="submit" className="btn btn--primary btn--sm" disabled={pending} aria-busy={pending || undefined}>
          Move <Money cents={Math.max(0, cents)} /> to cash
        </button>
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpen(false)} disabled={pending}>
          Cancel
        </button>
      </div>
    </form>
  );
}

const COUNT_WORDS: Record<Place, { open: string; label: string }> = {
  register: { open: "Count the register", label: "Counted in the drawer" },
  gcash: { open: "Count GCash", label: "GCash shows" },
  maya: { open: "Count Maya", label: "Maya shows" },
  bank: { open: "Count the bank", label: "The bank shows" },
};

/**
 * A count, made now. The register's is a check only (it shows short, over or matches and changes nothing); a count of
 * GCash, Maya or the bank sets what that place holds from now on.
 */
export function CountForm({ place, expected }: { place: Place; expected: number }) {
  const [open, setOpen] = useState(false);
  const [counted, setCounted] = useState("");
  const [state, onSubmit, pending] = useFormAction<RestockFormState>(countMoney, null);
  const w = COUNT_WORDS[place];
  if (!open) {
    return (
      <button type="button" className="btn btn--secondary btn--sm" onClick={() => setOpen(true)} aria-expanded={false}>
        {w.open}
      </button>
    );
  }
  return (
    <form onSubmit={onSubmit} className="stack edit-form" aria-label={w.open}>
      <input type="hidden" name="place" value={place} />
      <div className="form-grid form-grid--2">
        <PesoField
          id={`cnt-${place}`}
          name="counted"
          label={w.label}
          value={counted}
          onChange={setCounted}
          invalid={state?.field === "counted"}
          hint={
            <p className="field__hint">
              The records say <Money cents={expected} />.
              {isNonCash(place) && ` Enter the day's ${walletLabel(place)} payments first, then count.`}
            </p>
          }
        />
        <NoteField id={`cnt-${place}-note`} />
      </div>
      <ErrorLine state={state} />
      <div className="btn-row">
        <button type="submit" className="btn btn--primary btn--sm" disabled={pending} aria-busy={pending || undefined}>
          Save count
        </button>
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpen(false)} disabled={pending}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** The owner: mark owner money kept in the shop, or to be paid back (the opposite of how it stands now). It takes a
 *  line of its own under its row (a `list-row--wrap`, as the last item), so the row's amount and batch stay readable
 *  on a phone. */
export function OwnerMarkButton({ kind, id, payBack }: { kind: "batch_payment" | "capital"; id: string; payBack: boolean }) {
  const [state, onSubmit, pending] = useFormAction<RestockFormState>(setOwnerMoneyMark, null);
  return (
    <form onSubmit={onSubmit} className="stack stack-2" style={{ flexBasis: "100%", marginTop: "calc(-1 * var(--space-2))" }}>
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="pay_back" value={payBack ? "0" : "1"} />
      <div>
        <button type="submit" className="text-btn" disabled={pending} aria-busy={pending || undefined}>
          {payBack ? "Mark kept in" : "Mark to be paid back"}
        </button>
      </div>
      <ErrorLine state={state} />
    </form>
  );
}
