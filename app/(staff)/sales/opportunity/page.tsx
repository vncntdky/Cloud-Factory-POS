// Sales → Finance → Opportunity cost (owner and manager): what empty shelves cost, and why, for a Week, Month or
// Quarter, This or Last. Data: opportunity_report(p_period, p_back) (supabase/migrations/20261130020000_opportunity_report.sql),
// the approved scorecard's rules in Postgres. The figures, sentences and statuses are worked out in lib/opportunity.ts;
// this page only lays them out. Owner: package P5.
import Link from "next/link";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/EmptyState";
import { Icon } from "@/components/Icon";
import { Kpi, KpiGrid } from "@/components/Kpi";
import { LinkPending } from "@/components/LinkPending";
import { Main } from "@/components/Main";
import { Money } from "@/components/Money";
import { NotAllowed } from "@/components/NotAllowed";
import { Topbar } from "@/components/Topbar";
import { FinanceNav } from "@/components/finance/FinanceNav";
import { CauseLines, CostLines } from "@/components/opportunity/CauseLines";
import { StretchList } from "@/components/opportunity/StretchList";
import { PartsBars } from "@/components/report/PartsBars";
import { PeriodChips } from "@/components/reports/PeriodChips";
import { Status } from "@/components/reports/Status";
import { SalesNav } from "@/components/sales/SalesNav";
import { requireActiveStaff } from "@/lib/auth";
import { friendlyError } from "@/lib/db-errors";
import {
  answerLine,
  causeBars,
  causeRows,
  emptyNowLine,
  howItWorks,
  kpis,
  otherLines,
  periodCaption,
  reportState,
  stretchHead,
  stretchStory,
  stretchesNewestFirst,
  upToLine,
  type OpportunityReport,
} from "@/lib/opportunity";
import { can } from "@/lib/permissions";
import { parsePeriod } from "@/lib/report-period";

export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;

export default async function OpportunityPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { supabase, profile } = await requireActiveStaff();
  if (!can(profile, "seeCosts")) return <NotAllowed title="Opportunity cost" what="Opportunity cost" />;
  const { period, back } = parsePeriod(await searchParams);

  const { data, error } = await supabase.rpc("opportunity_report", { p_period: period, p_back: back });
  const r = (error ? null : data) as OpportunityReport | null;

  let body: ReactNode;
  if (error || !r) {
    body = <Problem text={friendlyError(error)} />;
  } else {
    const state = reportState(r);
    body =
      state === "closed" ? (
        <EmptyState
          compact
          title="The shop wasn't open in this period."
          text={`Pick This ${r.period.kind} to see the time since the shop opened.`}
        />
      ) : state === "no-sales" ? (
        <EmptyState
          title="No sales yet."
          text="What empty shelves cost is worked out from the shop's own sales: its usual pace and profit a piece. It shows here once the shop has sold."
        />
      ) : (
        <Report r={r} />
      );
  }

  return (
    <>
      <Topbar title="Opportunity cost" />
      <Main>
        <div className="stack stack-6 fin opp">
          <SalesNav current="finance" />
          <FinanceNav current="opportunity" profile={profile} />
          <div className="stack stack-2">
            <PeriodChips basePath="/sales/opportunity" period={period} back={back} />
            {r && <p className="t-sm muted opp-caption">{periodCaption(r.period)}</p>}
          </div>
          {body}
        </div>
      </Main>
    </>
  );
}

function Problem({ text }: { text: string }) {
  return (
    <div className="notice notice--danger" role="alert">
      <Icon name="alert" />
      <div>
        <p className="notice__title">Couldn&apos;t load Opportunity cost.</p>
        <p>{text}</p>
      </div>
    </div>
  );
}

function Report({ r }: { r: OpportunityReport }) {
  const now = emptyNowLine(r);
  const answer = answerLine(r);
  const tiles = kpis(r);
  const anyEmpty = r.shelf.empty_days > 0;
  const bars = causeBars(r);
  const stretches = stretchesNewestFirst(r).map((s) => {
    const head = stretchHead(s);
    return { key: s.started_at, when: head.when, meta: head.meta, story: stretchStory(s), open: s.is_open };
  });
  const other = otherLines(r);
  const upTo = upToLine(r);

  return (
    <>
      {now && (
        <div className="notice notice--danger opp-now" role="status">
          <Icon name="alert" />
          <div>
            <p className="notice__title">
              {/* The status in words too, never by colour alone (Colours: "The shelf is empty now" is Act now). */}
              <Status rag={r.status.empty_now ?? "red"} />{" "}
              {now.title}
            </p>
            {now.text && <p>{now.text}</p>}
          </div>
          <div className="notice__actions">
            <Link className="btn btn--secondary btn--sm opp-link" href="/restock">
              Open Restock
              <LinkPending />
            </Link>
          </div>
        </div>
      )}

      <p className="opp-answer">
        <Status rag={answer.rag} className="opp-answer__chip" />
        <span>{answer.text}</span>
      </p>

      <KpiGrid aria-label="Opportunity cost">
        {tiles.map((t) => (
          <Kpi
            key={t.key}
            className={`opp-kpi opp-kpi--${t.key}`}
            variant={t.key === "lost" ? "hero" : undefined}
            wide={t.key === "lost" || t.key === "sellout"}
            label={t.label}
            value={
              t.figure !== undefined ? (
                t.figure
              ) : (
                <>
                  {t.about && <span className="opp-about">about </span>}
                  <Money cents={t.cents} />
                </>
              )
            }
            meta={
              <>
                <span>{t.meta}</span>
                {t.rag && <Status rag={t.rag} />}
              </>
            }
          />
        ))}
      </KpiGrid>

      {anyEmpty && (
        <section className="card stack" aria-labelledby="opp-why">
          <h2 className="card__title" id="opp-why">
            Why the shelf was empty
          </h2>
          <p className="t-sm muted">
            Each empty minute gets the first reason that fits. The bar shows the empty days; tap a part to read it.
          </p>
          <PartsBars title="Empty days by reason" rows={bars.rows} legend={bars.legend} table={bars.table} />
          <CauseLines rows={causeRows(r)} />
        </section>
      )}

      {stretches.length > 0 && (
        <section className="stack stack-3" aria-labelledby="opp-stretches">
          <h2 className="card__title opp-h2" id="opp-stretches">
            Each empty stretch
          </h2>
          <StretchList items={stretches} />
        </section>
      )}

      {other.length > 0 && (
        <section className="card stack" aria-labelledby="opp-other">
          <h2 className="card__title" id="opp-other">
            Other costs
          </h2>
          <p className="t-sm muted">As of today: money the next batch can&apos;t use, and what holding it costs.</p>
          <CostLines lines={other} />
        </section>
      )}

      {upTo && <p className="t-sm muted opp-upto">{upTo}</p>}

      <details className="cat opp-how">
        <summary className="cat__head">
          <span className="cat__main">
            <span className="cat__name">How it&apos;s worked out</span>
          </span>
          <Icon name="chevron-down" className="cat__chevron" />
        </summary>
        <ul className="rpt-notes opp-how__list">
          {howItWorks(r).map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </details>
    </>
  );
}
