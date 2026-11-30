// Lines and flavours with too few days on the shelf to rank: listed with what they did, never ranked. Folded under
// one line ("Too few days on the shelf to rank: 1 line and 13 flavours") so a phone isn't a long list.
// Owner: package P7. Rows from lib/scorecard.ts (tooFew).
import { Icon } from "@/components/Icon";
import { tooFewCount, type TooFew } from "@/lib/scorecard";

export function TooFewList({ rows, minDays }: { rows: TooFew[]; minDays: number }) {
  if (rows.length === 0) return null;
  return (
    <details className="sc-toofew">
      <summary className="sc-toofew__head">
        <span>
          <span className="sc-toofew__title">Too few days on the shelf to rank:</span> {tooFewCount(rows)}
        </span>
        <Icon name="chevron-down" className="sc-toofew__chevron" />
      </summary>
      <p className="t-sm muted">Under {minDays} days on the shelf in this period, so one good or bad day decides the rate.</p>
      <ul className="sc-toofew__list" role="list">
        {rows.map((r) => (
          <li key={r.key}>
            <span className="sc-toofew__name">{r.name}</span>
            <span className="sc-toofew__text">{r.text}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
