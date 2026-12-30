// One line of a report block (inside <dl className="cost-list risk-dl">): the label and its hint on the left, the figure
// and its status chip on the right (no chip when there is no status). Used by Risks and the Weekly review.
import type { ReactNode } from "react";
import { Status } from "@/components/reports/Status";
import type { Rag } from "@/lib/report-status";

export function StatusRow({ label, hint, value, rag }: { label: ReactNode; hint?: ReactNode; value: ReactNode; rag?: Rag }) {
  return (
    <>
      <dt>
        {label}
        {hint ? <span className="fin-hint">{hint}</span> : null}
      </dt>
      <dd>
        <span className="risk-dl__value">{value}</span>
        {rag ? <Status rag={rag} /> : null}
      </dd>
    </>
  );
}
