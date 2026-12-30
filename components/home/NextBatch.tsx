// Home, third block: by when to order the next batch, what, and the money by then; or the batch on the way. Opens
// Stock → Next batch. The second chip shows only when the money isn't On track.
import Link from "next/link";
import { LinkPending } from "@/components/LinkPending";
import { Status } from "@/components/reports/Status";
import { NO_PLAN, type NextView } from "@/lib/home";

export function NextBatch({ view, titleId }: { view: NextView | null; titleId: string }) {
  return (
    <Link className="card card--link home-card" href="/restock">
      <div className="home-card__head">
        <h2 className="eyebrow" id={titleId}>
          Next batch
        </h2>
        {view && <Status rag={view.rag} />}
      </div>
      {view ? (
        <>
          <p className="home-lead">{view.title}</p>
          {view.hint && <p className="t-sm muted">{view.hint}</p>}
          <dl className="home-lines">
            {view.lines.map((l) => (
              <div key={l.key}>
                <dt>
                  {l.label} {l.note && <span className="home-lines__note">{l.note}</span>}
                  {l.rag && (
                    <>
                      {" "}
                      <Status rag={l.rag} />
                    </>
                  )}
                </dt>
                <dd className="num">{l.value}</dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <p>{NO_PLAN}</p>
      )}
      <LinkPending />
    </Link>
  );
}
