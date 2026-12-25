// Sales → Reports → Weekly review (owner and manager): the approved scorecard's six sections for a Week, Month or
// Quarter, This or Last: bottom line, profit, shelf, collections, cash and payouts, products. Data: period_report and
// shelf_report (supabase/migrations/20261130040000_scorecard_reports.sql), opportunity_report for the same period and
// risk_report (now), called together. Figures, sentences and statuses come from lib/scorecard.ts; this page only lays
// them out. What empty shelves cost and why, and the odds, stay on Empty shelves and Risks (each linked once), so no
// number shows twice. Owner: package P7.
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/EmptyState";
import { Icon } from "@/components/Icon";
import { Main } from "@/components/Main";
import { Money } from "@/components/Money";
import { NotAllowed } from "@/components/NotAllowed";
import { ColumnChart } from "@/components/charts/ColumnChart";
import { RankBars } from "@/components/charts/RankBars";
import { Line } from "@/components/finance/Line";
import { PartsBars } from "@/components/report/PartsBars";
import { PeriodChips } from "@/components/reports/PeriodChips";
import { ReportTop } from "@/components/reports/ReportTop";
import { Status } from "@/components/reports/Status";
import { StatusRow } from "@/components/reports/StatusRow";
import { StepBridge } from "@/components/reports/StepBridge";
import { SalesNav } from "@/components/sales/SalesNav";
import { BottomLine } from "@/components/scorecard/BottomLine";
import { GoLine } from "@/components/scorecard/GoLine";
import { Tiles } from "@/components/scorecard/Tiles";
import { TooFewList } from "@/components/scorecard/TooFewList";
import { requireActiveStaff } from "@/lib/auth";
import { friendlyError, type DbError } from "@/lib/db-errors";
import type { OpportunityReport } from "@/lib/opportunity";
import { can } from "@/lib/permissions";
import { parsePeriod } from "@/lib/report-period";
import type { RiskReport } from "@/lib/risk";
import {
  bottomLine,
  cashBridge,
  cashLead,
  cashNowLines,
  creditShareLine,
  flavourRows,
  howLines,
  lineRows,
  lostLine,
  madeRow,
  madeWhy,
  opportunityHref,
  owedBars,
  owedDaysRow,
  owedLead,
  owedRule,
  periodCaption,
  productsLead,
  profitBridge,
  profitLead,
  profitTiles,
  profitTree,
  reportState,
  shelfChart,
  shelfLead,
  shelfTiles,
  tooFew,
  topRiskLine,
  type PeriodReport,
  type Scorecard,
  type ShelfReport,
} from "@/lib/scorecard";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Weekly review" };

type SP = Record<string, string | string[] | undefined>;

export default async function WeeklyReviewPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { supabase, profile } = await requireActiveStaff();
  if (!can(profile, "seeCosts")) return <NotAllowed title="Weekly review" what="The weekly review" />;
  const { period, back } = parsePeriod(await searchParams);

  const args = { p_period: period, p_back: back };
  const [pr, sr, or, rr] = await Promise.all([
    supabase.rpc("period_report", args),
    supabase.rpc("shelf_report", args),
    supabase.rpc("opportunity_report", args),
    supabase.rpc("risk_report"),
  ]);
  const p = (pr.error ? null : pr.data) as PeriodReport | null;
  const s = (sr.error ? null : sr.data) as ShelfReport | null;
  const o = (or.error ? null : or.data) as OpportunityReport | null;
  const r = (rr.error ? null : rr.data) as RiskReport | null;

  let body: ReactNode;
  if (!p || !s) {
    body = <Problem title="Couldn't load the weekly review." text={friendlyError((pr.error ?? sr.error) as DbError | null)} />;
  } else if (reportState(p) === "closed") {
    body = (
      <EmptyState compact title="The shop wasn't open in this period." text={`Pick This ${p.period.kind} to see the time since the shop opened.`} />
    );
  } else {
    const missing = [!o && "Empty shelves", !r && "Risks"].filter(Boolean) as string[];
    const partError = (or.error ?? rr.error) as DbError | null;
    body = (
      <>
        {missing.length > 0 && (
          <Problem
            title={`Couldn't load the ${missing.join(" and ")} figures.`}
            text={`${friendlyError(partError)} The rest of the review is below.`}
          />
        )}
        <Report sc={{ p, s, o, r, asked: { period, back } }} />
      </>
    );
  }

  return (
    <>
      <ReportTop title="Weekly review" />
      <Main>
        <div className="stack stack-6 fin sc">
          <SalesNav current="reports" />
          <div className="stack stack-2">
            <PeriodChips basePath="/sales/scorecard" period={period} back={back} />
            {p && <p className="t-sm muted sc-caption">{periodCaption(p.period, p.run_at)}</p>}
          </div>
          {body}
        </div>
      </Main>
    </>
  );
}

function Problem({ title, text }: { title: string; text: string }) {
  return (
    <div className="notice notice--danger" role="alert">
      <Icon name="alert" />
      <div>
        <p className="notice__title">{title}</p>
        <p>{text}</p>
      </div>
    </div>
  );
}

function Section({ id, title, lead, aside, children }: { id: string; title: string; lead?: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="card stack sc-section" id={id} aria-labelledby={`${id}-t`}>
      <div className="sc-section__head">
        <h2 className="card__title" id={`${id}-t`}>
          {title}
        </h2>
        {aside}
      </div>
      {lead && <p className="sc-lead">{lead}</p>}
      {children}
    </section>
  );
}

function Report({ sc }: { sc: Scorecard }) {
  const { p, s, o, r } = sc;
  const bridge = profitBridge(p);
  const chart = shelfChart(s);
  const lines = lineRows(s);
  const flavours = flavourRows(s);
  const few = tooFew(s);
  const cash = cashBridge(p);
  const made = madeRow(p);
  const why = madeWhy(p);
  const owed = owedDaysRow(p);
  const oppHref = opportunityHref(sc);

  return (
    <>
      {/* 1. Bottom line: answer first */}
      <section className="card stack sc-section sc-bottomline" id="bottom-line" aria-labelledby="bottom-line-t">
        <h2 className="card__title" id="bottom-line-t">
          Bottom line
        </h2>
        <BottomLine items={bottomLine(sc)} />
      </section>

      {/* 2. Profit */}
      <Section id="profit" title="Profit" lead={profitLead(p)}>
        <Tiles tiles={profitTiles(p)} label="Profit" />
        <dl className="cost-list sc-tree">
          {profitTree(p).map((l) => (
            <Line key={l.key} label={l.label} hint={l.hint ?? undefined} cents={l.cents} out={l.out} total={l.total} />
          ))}
        </dl>
        {/* With nothing earlier to compare with, the lead says so; the bridge shows only when there is one. */}
        {"steps" in bridge && (
          <>
            <h3 className="sc-h3">What moved net profit</h3>
            <StepBridge steps={bridge.steps} label={bridge.label} />
            <p className="t-sm muted">
              The period before is scaled to this period&apos;s days. Pieces: more or fewer pieces at the earlier profit a
              piece. Price: the change in price a piece. Cost: the change in landed cost a piece.
            </p>
          </>
        )}
      </Section>

      {/* 3. Shelf */}
      <Section id="shelf" title="Shelf" lead={o ? shelfLead(o) : undefined}>
        {o && <Tiles tiles={shelfTiles(o)} label="Shelf" />}
        {s.daily.length > 0 ? (
          <>
            <h3 className="sc-h3">Flavours on the shelf each day, out of {chart.full}</h3>
            <ColumnChart
              title="Flavours on the shelf on average each day, and how many were missing from a full shelf"
              labels={chart.labels}
              series={chart.series}
              unit="count"
              tooltips={chart.tooltips}
              table={chart.table}
            />
          </>
        ) : (
          <p className="t-sm muted sc-none">No trading days in this period.</p>
        )}
        {o && (() => {
          const l = lostLine(o);
          return <GoLine rag={l.rag} text={l.text} href={oppHref} label="Empty shelves" className="sc-goline--opp" />;
        })()}
      </Section>

      {/* 4. Collections (owed in days at the period's end; still owed now) */}
      <Section
        id="collections"
        title="Collections"
        lead={r ? owedLead(r) : undefined}
        aside={r && r.credit.owed_cents > 0 ? <Status rag={r.credit.status.buckets} /> : undefined}
      >
        {owed && (
          <div className="stack stack-2">
            <dl className="cost-list risk-dl sc-owed">
              <StatusRow label={owed.label} hint={owed.hint} value={owed.figure} rag={owed.rag} />
            </dl>
            {owed.prev && <p className="t-sm muted sc-owed__prev">{owed.prev}</p>}
          </div>
        )}
        {r && r.credit.owed_cents > 0 && (() => {
          const b = owedBars(r);
          return <PartsBars title="Still owed now, by how late it is" rows={b.rows} legend={b.legend} table={b.table} />;
        })()}
        {r && <p className="t-sm">{owedRule(r)}</p>}
        {(() => {
          const line = creditShareLine(p, o);
          return line ? <p className="t-sm">{line}</p> : null;
        })()}
        <p className="t-sm muted">
          Owed in days of sales is at the end of the period; Still owed is as of now, every sale not paid in full yet.
        </p>
      </Section>

      {/* 5. Cash and payouts */}
      <Section id="cash" title="Cash and payouts" lead={cashLead(p)}>
        <StepBridge steps={cash.steps} label={cash.label} />
        <p className="t-sm muted">
          Collected: cash sales and payments from buyers. Owners in: money the owners put in, including stock they paid the
          supplier for. Stock: payments to suppliers, from the fund or by the owners. Expenses: running costs and tax paid
          from the fund. Payouts: profit paid out to the owner and the manager.{cash.steps.some((s) => s.label === "Paid back") && " Paid back: money paid back to the owner (not a payout)."}
        </p>
        {made && (
          <div className="stack stack-2">
            {/* A week has no status: the row shows without a chip. */}
            <dl className="cost-list risk-dl sc-made">
              <StatusRow label={made.label} hint={made.hint} value={<Money cents={made.cents} decimals={0} />} rag={made.rag} />
            </dl>
            {why && <p className="t-sm sc-made__why">{why}</p>}
          </div>
        )}
        <dl className="cost-list sc-now">
          {cashNowLines(p, r).map((l) => (
            <Line key={l.key} label={l.label} hint={l.hint ?? undefined} cents={l.cents} />
          ))}
        </dl>
        {r && (() => {
          const t = topRiskLine(r);
          return <GoLine rag={t.rag} text={t.text} href="/sales/risk#register" label="Risks" className="sc-goline--risk" />;
        })()}
      </Section>

      {/* 6. Products */}
      <Section id="products" title="Products" lead={productsLead(s)}>
        {lines.length > 0 && (
          <>
            <h3 className="sc-h3">Lines: net sales a day for each flavour on the shelf</h3>
            <RankBars rows={lines} label="Product lines by net sales a day for each flavour on the shelf" />
          </>
        )}
        {flavours.length > 0 && (
          <>
            <h3 className="sc-h3">Flavours: pieces sold a day on the shelf</h3>
            <RankBars rows={flavours} label="Flavours by pieces sold a day while on the shelf" />
          </>
        )}
        <TooFewList rows={few} minDays={s.min_rank_days} />
        <p className="t-sm muted">
          Each batch brings a few pieces of each flavour and they all sell, so sales alone can&apos;t rank flavours or lines.
          How fast each sold for each day it was out can.
        </p>
      </Section>

      <details className="cat sc-how" id="how">
        <summary className="cat__head">
          <span className="cat__main">
            <span className="cat__name">How it&apos;s worked out</span>
          </span>
          <Icon name="chevron-down" className="cat__chevron" />
        </summary>
        <ul className="rpt-notes sc-how__list">
          {howLines(s).map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </details>
    </>
  );
}
