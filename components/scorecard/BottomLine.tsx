// The Weekly review's bottom line: up to three plain sentences, each with its status in words and a way to act.
// Owner: package P7. The sentences come from lib/scorecard.ts (bottomLine); this only lays them out.
import Link from "next/link";
import { LinkPending } from "@/components/LinkPending";
import { Status } from "@/components/reports/Status";
import type { BottomItem } from "@/lib/scorecard";

export function BottomLine({ items }: { items: BottomItem[] }) {
  return (
    <ol className="sc-bottom" role="list">
      {items.map((it) => (
        <li key={it.key} className={`sc-bottom__item sc-bottom__item--${it.key}`}>
          {it.rag && <Status rag={it.rag} className="sc-bottom__chip" />}
          <p className="sc-bottom__text">
            {it.text}
            {it.link && (
              <>
                {" "}
                <Link className="sc-go" href={it.link.href}>
                  {it.link.label}
                  <span aria-hidden="true"> →</span>
                  <LinkPending />
                </Link>
              </>
            )}
          </p>
        </li>
      ))}
    </ol>
  );
}
