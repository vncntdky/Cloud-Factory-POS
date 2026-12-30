// Home, fourth block: the newest batch's pods sold so far, against the batches before it at the same age. The bar shows
// what the last line says (their lowest to highest, and a dot for this batch), so it is hidden from screen readers. The
// owner's opens Compare batches on this batch; a manager can't open that page, so theirs opens Stock → Batches.
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { LinkPending } from "@/components/LinkPending";
import { Status } from "@/components/reports/Status";
import type { BatchView } from "@/lib/home";

export function ThisBatch({ view, titleId, compare }: { view: BatchView; titleId: string; compare: boolean }) {
  const r = view.range;
  return (
    <Link className="card card--link home-card" href={compare ? `/sales/report?batch=${view.id}` : "/restock?view=batches"}>
      <div className="home-card__head">
        <h2 className="eyebrow" id={titleId}>
          {view.title}
        </h2>
        {view.chip && <Status rag={view.chip.rag}>{view.chip.word}</Status>}
      </div>
      <p className="home-lead">{view.lead}</p>
      {r && (
        <>
          <div className="home-range" aria-hidden="true">
            <span className="home-range__usual" style={{ left: `${r.from}%`, right: `${100 - r.to}%` }} />
            <span className="home-range__now" style={{ left: `${r.at}%` }} />
          </div>
          <p className="t-sm muted">{r.text}</p>
        </>
      )}
      {compare && (
        <p className="home-card__go">
          Compare batches
          <Icon name="chevron-right" size={18} />
        </p>
      )}
      <LinkPending />
    </Link>
  );
}
