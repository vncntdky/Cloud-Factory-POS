// Money → Payouts: the sum behind Can pay out, so the owner can check it line by line, then what the app itself allows
// when that is more (until money is set aside for the next batch). Words and figures from lib/risk.ts.
import { Money } from "@/components/Money";
import { Line } from "@/components/finance/Line";
import type { FinanceNow } from "@/lib/finance";
import { payoutLimitText, payoutLines, type HomeToday } from "@/lib/risk";

export function PayoutSum({ now, risk }: { now: FinanceNow; risk: HomeToday }) {
  const lines = payoutLines({ cash: Number(now.cash), tax: Number(now.tax_reserve), suppliers: Number(now.supplier_reserve ?? 0) }, risk);
  const limit = payoutLimitText(risk.payout);
  return (
    <>
      <dl className="cost-list">
        {lines.map((l) => (
          <Line key={l.key} label={l.label} hint={l.hint} cents={l.cents} out={l.out} total={l.total} sub={l.out} />
        ))}
      </dl>
      <div className="stack stack-2">
        {limit && <p className="t-sm">{limit}</p>}
        <p className="t-sm muted">
          Never more than the profit kept in the shop: <Money cents={Number(now.retained)} /> (profit earned, less payouts).
        </p>
      </div>
    </>
  );
}
