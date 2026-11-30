// The fund for the next batch, now and on pick-up (19 times in 20 at least, 4 times in 5 at least, on average), drawn to
// one scale against a dashed line at the batch's cost. Phone first: each bar has the full card width, with its name
// and amount on the line above, so nothing scrolls sideways. Every figure is text, so it reads without the picture.
import { peso0, type FundBar } from "@/lib/risk";

export function FundBars({
  bars,
  costCents,
  costLabel,
  scale,
  label,
}: {
  bars: FundBar[];
  costCents: number;
  costLabel: string;
  scale: number;
  /** What the chart shows, for screen readers. */
  label: string;
}) {
  const at = (cents: number) => `${Math.max(0, Math.min(100, (cents / scale) * 100)).toFixed(2)}%`;
  const line = at(costCents);
  const right = costCents / scale > 0.5;
  return (
    <figure className="risk-fund" aria-label={label}>
      <div className="risk-fund__track risk-fund__track--head">
        <span className={`risk-fund__cost${right ? " risk-fund__cost--right" : ""}`} style={{ left: line }}>
          {costLabel}
        </span>
        <span className="risk-fund__line" style={{ left: line }} aria-hidden="true" />
      </div>
      {bars.map((b) => (
        <div key={b.key} className="risk-fund__row">
          <div className="risk-fund__text">
            <span>{b.label}</span>
            <span className="risk-fund__value">{peso0(b.cents)}</span>
          </div>
          <div className="risk-fund__track">
            <span className={`risk-fund__bar${b.short ? " risk-fund__bar--short" : ""}`} style={{ width: at(b.cents) }} />
            <span className="risk-fund__line" style={{ left: line }} aria-hidden="true" />
          </div>
        </div>
      ))}
    </figure>
  );
}
