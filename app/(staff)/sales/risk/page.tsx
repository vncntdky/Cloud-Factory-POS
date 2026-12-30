// Sales → Reports → Risks (owners and managers): what could go wrong next, in pesos, and what to do. Live, as of now:
// no period. One call, risk_report() (supabase/migrations/20261130030000_risk_report.sql): the register of seven risks
// ranked by expected loss (likelihood × pesos), the money for the next batch, credit, stock, payout, supplier and
// lines, tax. Statuses are worked out in SQL; figures and sentences in lib/risk.ts. Never a buyer's name.
// The owner sets the likelihoods the records can't give (tax, supplier, payout) at the Monday review (review_risk).
// The risks' codes (R1 to R7) are for the database and the links only; the page never shows them.
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/EmptyState";
import { Icon } from "@/components/Icon";
import { Kpi, KpiGrid } from "@/components/Kpi";
import { LinkPending } from "@/components/LinkPending";
import { Main } from "@/components/Main";
import { Money } from "@/components/Money";
import { NotAllowed } from "@/components/NotAllowed";
import { PartsBars } from "@/components/report/PartsBars";
import { ReportTop } from "@/components/reports/ReportTop";
import { Status } from "@/components/reports/Status";
import { StatusRow } from "@/components/reports/StatusRow";
import { FundBars } from "@/components/risk/FundBars";
import { ReviewForm } from "@/components/risk/ReviewForm";
import { RiskRow } from "@/components/risk/RiskRow";
import { SalesNav } from "@/components/sales/SalesNav";
import { requireActiveStaff } from "@/lib/auth";
import { friendlyError } from "@/lib/db-errors";
import { can } from "@/lib/permissions";
import {
  answer,
  asOf,
  atOrderHint,
  badDebtHint,
  batchName,
  batchesToPay,
  canPayOut,
  concentrationHint,
  creditAction,
  creditBars,
  creditRule,
  creditShareHint,
  days,
  daysLeftHint,
  daysOfSalesHint,
  delayHint,
  fundBars,
  howLines,
  keptForBatch,
  keptLine,
  lastReleaseLine,
  lateBatchLine,
  likelihoodPct,
  linesHint,
  moneyLead,
  orderByDay,
  orderByHint,
  orderedNowHint,
  overdueCents,
  overdueHint,
  OWNER_SET,
  owedLine,
  owedMeta,
  owedOwnerLine,
  ownerSets,
  payoutBatch,
  payOutHint,
  payOutSum,
  pct,
  peso0,
  pickupHint,
  pickupMeta,
  RESERVE_HREF,
  reserveHint,
  reviewDueText,
  reviewedText,
  riskTitle,
  supplierHint,
  taxHint,
  totalMeta,
  waitHint,
  whatIfLines,
  type RiskId,
  type RiskReport,
} from "@/lib/risk";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Risks" };

type SP = { reviewed?: string };

export default async function RiskPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { supabase, profile } = await requireActiveStaff();
  if (!can(profile, "seeCosts")) return <NotAllowed title="Risks" what="This report" />;
  const sp = await searchParams;
  const isOwner = can(profile, "reviewRisks");

  const { data, error } = await supabase.rpc("risk_report");
  const report = data as RiskReport | null;

  let body: ReactNode;
  if (error || !report) {
    body = <Problem text={friendlyError(error)} />;
  } else if (report.register.length === 0) {
    body = (
      <EmptyState
        title="Nothing to weigh up yet."
        text="Risks are worked out from sales, stock, batches and what buyers owe. They show here once the shop has sold from a batch."
        action={
          <Link className="btn btn--secondary" href="/restock">
            Go to Next batch
            <LinkPending />
          </Link>
        }
      />
    );
  } else {
    // ?reviewed=R5 after the owner saved a likelihood (only the ones the owner sets).
    const reviewed = OWNER_SET.find((id) => id === sp.reviewed) ?? null;
    body = <Report r={report} isOwner={isOwner} reviewed={reviewed} />;
  }

  return (
    <>
      <ReportTop title="Risks" />
      <Main>
        <div className="stack stack-6 fin risk">
          <SalesNav current="reports" />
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
        <p className="notice__title">Couldn&apos;t load the risks.</p>
        <p>{text}</p>
      </div>
    </div>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className="card stack risk-section" id={id} aria-labelledby={`${id}-t`}>
      <h2 className="card__title" id={`${id}-t`}>
        {title}
      </h2>
      {children}
    </section>
  );
}

function Report({ r, isOwner, reviewed }: { r: RiskReport; isOwner: boolean; reviewed: RiskId | null }) {
  const lead = answer(r, isOwner);
  const due = reviewDueText(r);
  const saved = reviewed ? reviewedText(r, reviewed) : null;
  const nb = r.next_batch;
  const c = r.credit;
  const s = r.stock;
  const p = r.payout;
  const k = r.concentration;
  const fund = fundBars(r);
  const bars = creditBars(r);
  const chase = creditAction(r);
  const release = lastReleaseLine(r);
  const b = batchName(r);

  return (
    <>
      {saved && (
        <div className="notice notice--success" role="status">
          <Icon name="check" />
          <div>
            <p className="notice__title">{saved.title}</p>
            <p>{saved.text}</p>
          </div>
        </div>
      )}

      <div className="stack stack-2">
        <p className="risk-lead">
          {lead.rag && lead.rag !== "green" ? (
            <>
              <Status rag={lead.rag} className="risk-lead__chip" />{" "}
            </>
          ) : null}
          {lead.text}
        </p>
        <p className="t-sm muted">
          {asOf(r)}. Worked out from the records each time you open the page; nothing here changes a record.
        </p>
      </div>

      <KpiGrid aria-label="Risks in numbers">
        <Kpi
          label="Expected loss, all risks"
          value={<Money cents={r.total_expected_cents} decimals={0} />}
          meta={totalMeta(r)}
          variant="hero"
        />
        <Kpi
          label="Chance short on pick-up"
          value={nb ? pct(nb.pickup.p_short) : "–"}
          meta={
            <>
              <span>{pickupMeta(r)}</span>
              {nb ? <Status rag={nb.status.pickup} /> : null}
            </>
          }
        />
        <Kpi
          label="Owed by buyers"
          value={<Money cents={c.owed_cents} decimals={0} />}
          meta={
            <>
              <span>{owedMeta(r)}</span>
              <Status rag={c.status.buckets} />
            </>
          }
        />
        <Kpi label="Can pay out" value={<Money cents={canPayOut(p)} decimals={0} />} meta={payOutHint(p, isOwner, batchesToPay(r))} />
      </KpiGrid>

      <Section id="register" title="Risks this week">
        <p className="t-sm muted">
          Ranked by expected loss: how likely × what it costs in pesos. Each Monday the owner sets how likely the ones the
          records can&apos;t tell are.
        </p>
        {due && (
          <div className="notice risk-notice--warn" role="status">
            <Icon name="clock" />
            <p>{due}</p>
          </div>
        )}
        <ol className="risk-list" role="list">
          {r.register.map((row) => (
            <RiskRow key={row.id} row={row} report={r} isOwner={isOwner}>
              {isOwner && ownerSets(row) ? (
                <ReviewForm id={row.id} title={riskTitle(row.id, r)} current={likelihoodPct(row)} note={row.reviewed?.note} />
              ) : null}
            </RiskRow>
          ))}
        </ol>
        <dl className="cost-list risk-total">
          <dt className="cost-list__total">Expected loss, all risks</dt>
          <dd className="cost-list__total">about {peso0(r.total_expected_cents)}</dd>
        </dl>
      </Section>

      <Section id="money" title={nb ? `Money for ${b}` : "Money for the next batch"}>
        <p className="t-sm muted">{moneyLead(r)}</p>
        {nb && fund && (
          <>
            <FundBars {...fund} label={`The fund now and on ${b}'s pick-up, against its cost`} />
            <dl className="cost-list risk-dl">
              <StatusRow label="Short if paid at order" hint={atOrderHint(r)} value={<Money cents={nb.short_at_order_cents} decimals={0} />} rag={nb.status.at_order} />
              <StatusRow label="Chance short on pick-up" hint={pickupHint(r)} value={pct(nb.pickup.p_short)} rag={nb.status.pickup} />
              <StatusRow
                label="Profit lost waiting for the money"
                hint={waitHint(r)}
                value={<Money cents={nb.pickup.wait_cost_cents} decimals={0} />}
                rag={nb.status.wait}
              />
            </dl>
            <ul className="risk-notes" role="list">
              {whatIfLines(r).map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </>
        )}
      </Section>

      <Section id="credit" title="Credit">
        <p className="t-sm">{creditRule(r)}</p>
        {c.owed_cents > 0 ? (
          <>
            <p className="t-sm">{owedLine(r)}</p>
            <PartsBars title="What buyers owe: Usual, Late and Very late" rows={bars.rows} legend={bars.legend} table={bars.table} />
            {chase && (
              <p className="risk-row__action">
                <strong>What to do:</strong> {chase}
              </p>
            )}
          </>
        ) : (
          <p className="t-sm muted">{owedLine(r)}</p>
        )}
        <dl className="cost-list risk-dl">
          {c.owed_cents > 0 && (
            <StatusRow label="Late and Very late" hint={overdueHint(r)} value={<Money cents={overdueCents(r)} decimals={0} />} rag={c.status.buckets} />
          )}
          <StatusRow
            label="Owed in days of sales"
            hint={daysOfSalesHint(r)}
            value={c.days_of_sales !== null ? days(c.days_of_sales) : "–"}
            rag={c.status.days_of_sales}
          />
          <StatusRow label="Sales on credit, last 30 days" hint={creditShareHint(r)} value={pct(c.credit_share_30d)} rag={c.status.credit_share} />
          <StatusRow label="Largest buyer's share" hint={concentrationHint(r)} value={pct(c.top_buyer_share)} rag={c.status.concentration} />
          <StatusRow label="Expected bad debt" hint={badDebtHint(r)} value={<Money cents={c.expected_bad_debt_cents} decimals={0} />} rag={c.status.bad_debt} />
        </dl>
        <Link className="btn btn--secondary btn--sm risk-action" href="/collectibles">
          Collect on Owed
          <LinkPending />
        </Link>
      </Section>

      <Section id="stock" title="Stock">
        <dl className="cost-list risk-dl">
          <StatusRow label="Days of stock left" hint={daysLeftHint(r)} value={s.days_left !== null ? days(s.days_left) : "–"} />
          {s.order_by && <StatusRow label="Order by" hint={orderByHint(r)} value={orderByDay(r)} rag={s.order_by_status} />}
          {s.if_ordered_now && (
            <StatusRow label="If ordered today" hint={orderedNowHint(r)} value={<Money cents={s.if_ordered_now.spread_cents} decimals={0} />} />
          )}
          {s.delay_day_cents !== null && (
            <StatusRow label="Each day's delay" hint={delayHint(r)} value={<Money cents={s.delay_day_cents} decimals={0} />} />
          )}
        </dl>
        {s.late_batches.length > 0 ? (
          <ul className="risk-late" role="list">
            {s.late_batches.map((x) => (
              <li key={x.batch_no}>
                <span>{lateBatchLine(x, r.today)}</span>
                <Status rag={x.status} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="t-sm muted">No batch on the way is past its usual delivery.</p>
        )}
        <Link className="btn btn--secondary btn--sm risk-action" href="/restock">
          Open Next batch
          <LinkPending />
        </Link>
      </Section>

      <Section id="payout" title="Payout">
        <dl className="cost-list risk-dl">
          <StatusRow label="Can pay out" hint={payOutSum(p)} value={<Money cents={canPayOut(p)} decimals={0} />} />
          {(p.owed_owner_cents ?? 0) > 0 && (
            <StatusRow label="Pay the owner back first" hint={owedOwnerLine(r)} value={<Money cents={p.owed_owner_cents} decimals={0} />} />
          )}
          <StatusRow label={`Kept for ${payoutBatch(p)}`} hint={keptLine(p).hint} value={<Money cents={keptForBatch(p)} decimals={0} />} />
          <StatusRow label="Set aside so far" hint={reserveHint(r)} value={<Money cents={p.reserve_cents} decimals={0} />} rag={p.status.reserve} />
          <StatusRow
            label="The app allows up to"
            hint="cash after tax, suppliers and the money set aside, never above the profit kept, once the owner is paid back"
            value={<Money cents={p.safe_cents} decimals={0} />}
          />
        </dl>
        {release && <p className="t-sm muted">{release}</p>}
        {/* Owners and managers both set money aside (Money → Money set aside for the next batch). */}
        <Link className="btn btn--secondary btn--sm risk-action" href={RESERVE_HREF}>
          Set money aside
          <LinkPending />
        </Link>
      </Section>

      <Section id="supplier" title="Supplier, product lines and tax">
        <dl className="cost-list risk-dl">
          <StatusRow label="One supplier's share of goods bought" hint={supplierHint(r)} value={pct(k.top_supplier_share)} rag={k.status.supplier} />
          <StatusRow label="Product lines on the shelf" hint={linesHint(r)} value={String(k.lines_on_shelf)} rag={k.status.lines} />
          {k.week_without_delivery_cents !== null && (
            <StatusRow
              label="A week without a delivery"
              hint={r.empty_day_cents !== null ? `7 empty days at about ${peso0(r.empty_day_cents)}` : "7 empty days"}
              value={<Money cents={k.week_without_delivery_cents} decimals={0} />}
            />
          )}
          <StatusRow label="Percentage tax rate" hint={taxHint(r, isOwner)} value={`${r.tax.rate_bp / 100}%`} rag={r.tax.status} />
        </dl>
        {isOwner && (
          <Link className="btn btn--secondary btn--sm risk-action" href="/sales/pnl#settings">
            Open Money settings
            <LinkPending />
          </Link>
        )}
      </Section>

      <details className="cat risk-how" id="how">
        <summary className="cat__head">
          <span className="cat__main">
            <span className="cat__name">How it&apos;s worked out</span>
          </span>
          <Icon name="chevron-down" className="cat__chevron" />
        </summary>
        <ul className="rpt-notes risk-how__list">
          {howLines(r).map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </details>
    </>
  );
}
