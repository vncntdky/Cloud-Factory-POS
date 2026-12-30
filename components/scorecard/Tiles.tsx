// The Weekly review's tiles: a figure, a line under it, and the change a day against the period before (▲ / ▼ in words,
// good news green, bad news red, never colour alone). Owner: package P7. Figures from lib/scorecard.ts.
import { Kpi, KpiGrid } from "@/components/Kpi";
import { Money } from "@/components/Money";
import type { Delta, Tile } from "@/lib/scorecard";

function DeltaLine({ d }: { d: Delta }) {
  return (
    <span className={`rpt-delta rpt-delta--${d.tone} sc-delta`}>
      {d.dir !== "same" && <span aria-hidden="true">{d.dir === "up" ? "▲ " : "▼ "}</span>}
      {d.text}
    </span>
  );
}

export function Tiles({ tiles, label }: { tiles: Tile[]; label: string }) {
  return (
    <KpiGrid aria-label={label} className="sc-tiles">
      {tiles.map((t) => (
        <Kpi
          key={t.key}
          className={`sc-tile sc-tile--${t.key}`}
          variant={t.alert ? "alert" : undefined}
          label={t.label}
          value={t.figure !== undefined ? t.figure : <Money cents={t.cents} decimals={0} />}
          meta={
            <>
              {t.meta && <span>{t.meta}</span>}
              {t.delta && <DeltaLine d={t.delta} />}
              {!t.delta && t.note && <span className="sc-note">{t.note}</span>}
            </>
          }
        />
      ))}
    </KpiGrid>
  );
}
