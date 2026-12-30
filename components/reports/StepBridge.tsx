// A bridge (waterfall) made for a phone: one row per step, top to bottom, from a starting total through each move to
// the end total. Each row says its label and its signed amount in words (+ in, − out), and under them a bar on one
// scale shared by every row runs from where the step starts to where it ends. The start and end totals are bold, with
// a full bar from ₱0; a rule sets the end total apart. Green = in, red = out, purple = totals, and a line at ₱0 when
// a total is below it. It fits a 360 px phone with nothing to scroll; the list is plain text for screen readers, with
// the figure's summary (like CashBridge's label) read first. Used by the Weekly review's profit bridge and cash walk.
import type { BridgeStep } from "@/components/finance/CashBridge";
import { pesos } from "@/lib/format";

export function StepBridge({ steps, label }: { steps: BridgeStep[]; label: string }) {
  let run = 0;
  const rows = steps.map((s) => {
    const from = s.kind === "total" ? 0 : run;
    const to = s.kind === "total" ? s.cents : run + (s.kind === "in" ? s.cents : -s.cents);
    run = to;
    return { ...s, from, to };
  });
  const lo = Math.min(0, ...rows.map((r) => Math.min(r.from, r.to)));
  const hi = Math.max(1, ...rows.map((r) => Math.max(r.from, r.to)));
  const at = (v: number) => ((v - lo) / (hi - lo)) * 100;
  const pct = (x: number) => `${Math.max(0, Math.min(100, x)).toFixed(2)}%`;
  const last = rows.length - 1;

  return (
    <figure className="step-bridge">
      <figcaption className="sr-only">{label}</figcaption>
      <ol className="step-bridge__list" role="list">
        {rows.map((r, i) => {
          const a = at(Math.min(r.from, r.to));
          const b = at(Math.max(r.from, r.to));
          const value =
            r.kind === "total" || r.cents === 0 ? pesos(r.cents) : `${r.kind === "in" ? "+" : "−"}${pesos(r.cents)}`;
          return (
            <li
              key={`${i}-${r.label}`}
              className={`step-bridge__row step-bridge__row--${r.kind}${i === last && r.kind === "total" && i > 0 ? " step-bridge__row--end" : ""}`}
            >
              <span className="step-bridge__label">{r.label}</span>
              <span className="step-bridge__value">{value}</span>
              <span className="step-bridge__track" aria-hidden="true">
                {lo < 0 && <span className="step-bridge__zero" style={{ left: pct(at(0)) }} />}
                <span className={`step-bridge__bar step-bridge__bar--${r.kind}`} style={{ left: pct(a), width: pct(b - a) }} />
              </span>
            </li>
          );
        })}
      </ol>
    </figure>
  );
}
