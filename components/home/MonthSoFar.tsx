// Home, fifth block: the month so far in six figures, the month before small under each, and a chip where the database
// rates it. Nothing taps here: the Weekly review under it has the detail.
import { Status } from "@/components/reports/Status";
import type { MonthView } from "@/lib/home";

export function MonthSoFar({ view, titleId }: { view: MonthView; titleId: string }) {
  return (
    <div className="card">
      <div className="home-card__head">
        <h2 className="eyebrow" id={titleId}>
          {view.title}
        </h2>
        {view.before && <span className="t-sm muted">{view.before} below</span>}
      </div>
      <dl className="home-month">
        {view.rows.map((r) => (
          <div key={r.key}>
            <dt>
              {r.label}
              {r.hint && <span className="home-month__hint">{r.hint}</span>}
            </dt>
            <dd className="home-month__figs">
              <span className="num">{r.value}</span>
              {r.prev !== null && (
                <span className="num home-month__prev">
                  <span className="sr-only">{view.before}: </span>
                  {r.prev}
                </span>
              )}
            </dd>
            {r.rag && (
              <dd className="home-month__chip">
                <Status rag={r.rag} />
              </dd>
            )}
          </div>
        ))}
      </dl>
    </div>
  );
}
