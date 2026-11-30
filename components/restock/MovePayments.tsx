"use client";

// A batch's arrival day changed (Arrived again after "Put back on the way", or the day edited) and some of its
// payments are still dated the old day. Paid on pick-up? One tap moves them to the day it arrived now; "Keep the day"
// leaves them. Owners and managers; the database checks each payment again (update_batch_payment).
import Link from "next/link";
import { movePickupPayments, type RestockFormState } from "@/app/(staff)/restock/actions";
import { Icon } from "@/components/Icon";
import { LinkPending } from "@/components/LinkPending";
import { pesos } from "@/lib/format";
import { formatManilaDate } from "@/lib/time";
import { useFormAction } from "@/lib/use-form-action";

export type MovablePayment = { id: string; amount_cents: number };

/** "Sat 28 Nov", kept on one line inside a sentence. */
function day(d: string) {
  return formatManilaDate(d).replace(/ /g, "\u00a0");
}

/** "1 payment of ₱7,214 is dated Sat 28 Nov." / "2 payments, ₱7,714 in all, are dated Sat 28 Nov." */
export function moveTitle(payments: MovablePayment[], from: string) {
  const total = payments.reduce((n, p) => n + Number(p.amount_cents), 0);
  return payments.length === 1
    ? `1 payment of ${pesos(total)} is dated ${day(from)}.`
    : `${payments.length} payments, ${pesos(total)} in all, are dated ${day(from)}.`;
}

/** "Paid on pick-up? Move it to Mon 30 Nov." */
export function moveQuestion(count: number, to: string) {
  return `Paid on pick-up? Move ${count === 1 ? "it" : "them"} to ${day(to)}.`;
}

export function MovePayments({
  batchId,
  from,
  to,
  payments,
  keepHref,
}: {
  batchId: string;
  /** The day the payments are dated now (the old arrival day). */
  from: string;
  /** The day the batch arrived now. */
  to: string;
  payments: MovablePayment[];
  /** The same page without the offer. */
  keepHref: string;
}) {
  const [state, onSubmit, pending] = useFormAction<RestockFormState>(movePickupPayments.bind(null, batchId, from, to), null);
  return (
    <section className="notice notice--info" id="move" aria-labelledby="move-t">
      <Icon name="calendar" />
      <div>
        <p className="notice__title" id="move-t">
          {moveTitle(payments, from)}
        </p>
        <p>{moveQuestion(payments.length, to)}</p>
        {state?.error && (
          <p className="field__error" role="alert">
            <Icon name="alert" />
            {state.error}
          </p>
        )}
      </div>
      <div className="notice__actions">
        <form onSubmit={onSubmit} aria-label={`Move the payments to ${formatManilaDate(to)}`}>
          {payments.map((p) => (
            <input key={p.id} type="hidden" name="id" value={p.id} />
          ))}
          <button type="submit" className="btn btn--primary btn--sm" disabled={pending} aria-busy={pending || undefined}>
            Move to {formatManilaDate(to)}
          </button>
        </form>
        <Link className="btn btn--ghost btn--sm" href={keepHref} scroll={false}>
          Keep the day
          <LinkPending />
        </Link>
      </div>
    </section>
  );
}
