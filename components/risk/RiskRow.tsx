// One risk in the register (Sales → Reports → Risks): its title and status with words, "60% × ₱478 = about ₱287",
// the plain sentence behind it, what to do this week, and where the likelihood comes from. The owner's form to set
// the likelihood (tax, supplier, payout) goes in as children. The sentences come from lib/risk.ts. The row's code (R3)
// is only in its address (#risk-R3), never on the page.
import type { ReactNode } from "react";
import { Status } from "@/components/reports/Status";
import {
  riskAction,
  riskBasis,
  riskMath,
  riskSource,
  riskTitle,
  type RiskReport,
  type RiskRow as RiskRowData,
} from "@/lib/risk";

export function RiskRow({
  row,
  report,
  isOwner,
  children,
}: {
  row: RiskRowData;
  report: RiskReport;
  isOwner: boolean;
  /** The owner's review form, under the row. */
  children?: ReactNode;
}) {
  const title = riskTitle(row.id, report);
  const action = riskAction(row, report, isOwner);
  const headId = `risk-${row.id}-title`;
  return (
    <li className="risk-row" id={`risk-${row.id}`} data-risk={row.id} aria-labelledby={headId}>
      <div className="risk-row__head">
        <span className="risk-row__rank" aria-hidden="true">
          {row.rank}
        </span>
        <h3 className="risk-row__title" id={headId}>
          {title}
        </h3>
        <Status rag={row.status} className="risk-row__status" />
      </div>
      <p className="risk-row__math">{riskMath(row)}</p>
      <p className="risk-row__basis">{riskBasis(row, report)}</p>
      {action && (
        <p className="risk-row__action">
          <strong>What to do:</strong> {action}
        </p>
      )}
      <p className="risk-row__source">
        {riskSource(row, isOwner)}
        {row.reviewed?.note ? <span className="risk-row__note"> Note: {row.reviewed.note}</span> : null}
      </p>
      {children}
    </li>
  );
}
