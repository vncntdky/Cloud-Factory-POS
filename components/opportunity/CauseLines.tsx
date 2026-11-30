// Opportunity cost: one line per reason the shelf was empty (days, pesos, status with words, and what to do when
// it is Watch or Act now), and the same kind of line for the other costs. Owner: package P5.
// Figures and sentences come worked out from lib/opportunity.ts; this only lays them out.
import { Icon } from "@/components/Icon";
import { Money } from "@/components/Money";
import { Status } from "@/components/reports/Status";
import type { CauseRow, OtherLine } from "@/lib/opportunity";
import type { Rag } from "@/lib/report-status";
import type { ReactNode } from "react";

function Row({
  name,
  rag,
  hint,
  action,
  amount,
  id,
}: {
  name: string;
  rag: Rag;
  hint: ReactNode;
  action: string | null;
  amount: ReactNode;
  id: string;
}) {
  return (
    <li className="opp-line" data-line={id}>
      <div className="opp-line__main">
        <span className="opp-line__head">
          <span className="opp-line__name">{name}</span>
          <Status rag={rag} />
        </span>
        <span className="opp-line__hint">{hint}</span>
        {action && (
          <span className="opp-line__action">
            <Icon name="alert" size={16} />
            {action}
          </span>
        )}
      </div>
      <span className="opp-line__amount">{amount}</span>
    </li>
  );
}

/** Ordered late · Supplier slower than usual · Waiting for money · No order day. */
export function CauseLines({ rows }: { rows: CauseRow[] }) {
  return (
    <ul className="opp-lines" role="list" aria-label="Reasons">
      {rows.map((r) => (
        <Row
          key={r.key}
          id={r.key}
          name={r.name}
          rag={r.rag}
          hint={`${r.daysText}. ${r.means}`}
          action={r.action}
          amount={<Money cents={r.cents} />}
        />
      ))}
    </ul>
  );
}

/** Other costs: a payout made before the next order was covered, money tied up in what buyers owe and in stock. */
export function CostLines({ lines }: { lines: OtherLine[] }) {
  return (
    <ul className="opp-lines" role="list" aria-label="Other costs">
      {lines.map((l) => (
        <Row
          key={l.key}
          id={l.key}
          name={l.label}
          rag={l.rag}
          hint={l.hint}
          action={l.action}
          amount={
            l.key === "payout" ? (
              <Money cents={l.cents} />
            ) : (
              <span className="opp-line__per">
                <span>
                  about <Money cents={l.cents} />
                </span>
                <span className="opp-line__unit">a month</span>
              </span>
            )
          }
        />
      ))}
    </ul>
  );
}
