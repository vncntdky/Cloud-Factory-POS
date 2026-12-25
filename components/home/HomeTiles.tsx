// Home, second block: Can pay out · Cash on hand · Sold today · Owed by buyers, two by two. Each opens its page.
import { Fragment } from "react";
import { Kpi, KpiGrid } from "@/components/Kpi";
import { LinkPending } from "@/components/LinkPending";
import { Money } from "@/components/Money";
import type { HomeTile } from "@/lib/home";

export function HomeTiles({ tiles }: { tiles: HomeTile[] }) {
  return (
    <KpiGrid>
      {tiles.map((t) => (
        <Kpi
          key={t.key}
          href={t.href}
          label={t.label}
          value={<Money cents={t.cents} decimals={0} />}
          meta={
            <>
              {/* "owner ₱2,000 · manager ₱1,000" is too long for one line of a tile: each part gets its own. */}
              {t.hint.split(" · ").map((part, i) => (
                <Fragment key={part}>
                  {i > 0 && <span className="sr-only"> · </span>}
                  <span className="home-part">{part}</span>
                </Fragment>
              ))}
              <LinkPending />
            </>
          }
          variant={t.alert ? "alert" : undefined}
        />
      ))}
    </KpiGrid>
  );
}
