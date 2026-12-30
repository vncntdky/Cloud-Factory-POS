// Stock → Next batch: the plan's card. The per-batch plan (batch_plan(), worked out in the database) in plain words: by
// when to order (or sooner, at so many pods left: the day keeps a spare), a Minimum, the Suggested order and a Maximum
// (the range: what the shelf needs and what the fund pays on pick-up), its status with words, the list by flavour, Order
// this (Order stock ?plan=1 starts at the suggestion) and Copy order list. A plan without a range (no batch yet, too
// early, no money cap) shows the order as before. Owners and managers. Owner: package P8.
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { Kpi, KpiGrid } from "@/components/Kpi";
import { LinkPending } from "@/components/LinkPending";
import { Money } from "@/components/Money";
import { CopyOrder } from "@/components/restock/CopyOrder";
import { Status } from "@/components/reports/Status";
import {
  cappedText,
  costMeta,
  eachFlavourLine,
  enoughText,
  howItsWorkedOut,
  itemMeta,
  itemsToOrder,
  moneyTile,
  noPiecesText,
  orderByTile,
  planAnswer,
  planOrderText,
  planWhen,
  podsDevices,
  rangeChipText,
  rangeHints,
  rangeReasonLines,
  rangeTiles,
  rangeWords,
  spareText,
  type BatchPlan,
  type BatchRange,
  type RangeLine,
} from "@/lib/batch-plan";
import { friendlyError, type DbError } from "@/lib/db-errors";

export function NextBatchCard({ plan, error, shopName }: { plan: BatchPlan | null; error: DbError | null; shopName: string }) {
  if (!plan) {
    return (
      <section className="stack stack-3 plan" aria-label="The plan" id="next-batch">
        <div className="notice notice--danger" role="alert">
          <Icon name="alert" />
          <div>
            <p className="notice__title">Couldn&apos;t load the next batch plan.</p>
            <p>{friendlyError(error)}</p>
          </div>
        </div>
      </section>
    );
  }

  if (!plan.current_batch) {
    return (
      <section className="stack stack-3 plan" aria-labelledby="plan-next-t" id="next-batch">
        <h2 className="plan-lead" id="plan-next-t">
          {planAnswer(plan)}
        </h2>
        {plan.rule.reason && <p className="t-sm muted">{plan.rule.reason}</p>}
      </section>
    );
  }

  const rows = itemsToOrder(plan);
  const enough = enoughText(plan);
  const range = plan.range ?? null;

  return (
    <section className="stack stack-3 plan" aria-labelledby="plan-next-t" id="next-batch">
      {range ? <RangeTop plan={plan} range={range} /> : <PlanTop plan={plan} />}

      {rows.length > 0 && (
        <div className="card card--flush plan-list">
          <div className="card__head">
            <h3 className="card__title">By flavour</h3>
            <span className="section-head__count num">{plan.order.pieces} pcs</span>
          </div>
          <ul className="list list--plain" role="list" aria-label={`Batch ${plan.target.batch_no} by flavour`}>
            {rows.map((i) => (
              <li key={i.product_id} className="list-row list-row--compact plan-item">
                <span className="list-row__main">
                  <span className="list-row__title">
                    <span>{i.product}</span>
                  </span>
                  <span className="list-row__meta">{itemMeta(i)}</span>
                </span>
                <span className="list-row__trail stock-count">
                  <span className="num-lg">{i.qty}</span>
                  <span className="t-caption muted">to order</span>
                </span>
              </li>
            ))}
          </ul>
          <div className="plan-list__foot stack stack-3">
            {enough && <p className="t-sm muted">{enough}</p>}
            <div className="btn-row">
              <Link className="btn btn--primary" href="/restock/order?plan=1">
                <Icon name="box" />
                Order this
                <LinkPending />
              </Link>
              <CopyOrder text={planOrderText(plan, shopName)} />
            </div>
          </div>
        </div>
      )}

      <details className="cat plan-how">
        <summary className="cat__head">
          <span className="cat__main">
            <span className="cat__name">How it&apos;s worked out</span>
          </span>
          <Icon name="chevron-down" className="cat__chevron" />
        </summary>
        <ul className="plan-how__list">
          {howItsWorkedOut(plan).map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </details>
    </section>
  );
}

/** The plan with its range: by when, Minimum · Suggested · Maximum, the status in words, why, and the two hints. */
function RangeTop({ plan, range }: { plan: BatchPlan; range: BatchRange }) {
  const n = plan.target.batch_no;
  const when = planWhen(plan);
  const spare = spareText(plan);
  const words = rangeWords(plan, range);
  const each = eachFlavourLine(plan, range);
  const hints = rangeHints(plan, range);
  const reasons = rangeReasonLines(plan, range);
  return (
    <>
      <div className="plan-when">
        <h2 className="plan-lead" id="plan-next-t">
          {when.text}
        </h2>
        {spare && <p className="t-sm plan-spare">{spare}</p>}
        {(plan.target.order_by_status !== null || when.when || when.arrives) && (
          <p className="plan-when__meta">
            <Status rag={plan.target.order_by_status} />
            {when.when && <span>{when.when}</span>}
            {when.arrives && <span className="plan-when__arrives">{when.arrives}</span>}
          </p>
        )}
      </div>

      <div className="stack stack-2">
        <KpiGrid aria-label={`Batch ${n}: minimum, suggested and maximum`} className="plan-range">
          {rangeTiles(range).map((t) => (
            <Kpi
              key={t.key}
              label={t.label}
              value={<Money cents={t.cents} decimals={0} />}
              meta={
                <>
                  {t.meta.map((m) => (
                    <span key={m}>{m}</span>
                  ))}
                </>
              }
              className={t.key === "suggested" ? "plan-range__pick" : undefined}
            />
          ))}
        </KpiGrid>
        {each && <p className="t-sm muted plan-each">{each}</p>}
      </div>

      <div className={`plan-status plan-status--${range.rag ?? "none"}`}>
        <p className="plan-status__head">
          {/* What this chip rates (the Suggested against the range); the order-by chip above rates the timing. */}
          <Status rag={range.rag} className="plan-status__chip">
            {rangeChipText(range)}
          </Status>{" "}
          {words.head}
        </p>
        {words.choices && (
          <>
            <p className="plan-status__choose">Choose one:</p>
            <ol className="plan-choices" aria-label="Choose one">
              {words.choices.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ol>
          </>
        )}
      </div>

      {reasons.length > 0 && (
        <ul className="plan-reasons" aria-label={`Batch ${n}: worth knowing`}>
          {reasons.map((l) => (
            <li key={l.key}>
              <ReasonText line={l} />
            </li>
          ))}
        </ul>
      )}

      <dl className="plan-hints">
        <div>
          <dt>Minimum</dt>
          <dd>{hints.min}</dd>
        </div>
        <div>
          <dt>Maximum</dt>
          <dd>{hints.max}</dd>
        </div>
      </dl>
    </>
  );
}

/** A reason line; "Risks" in it is a link to the fund on pick-up. */
function ReasonText({ line }: { line: RangeLine }) {
  const at = line.link ? line.text.indexOf(line.link.text) : -1;
  if (!line.link || at < 0) return <>{line.text}</>;
  return (
    <>
      {line.text.slice(0, at)}
      <Link href={line.link.href}>{line.link.text}</Link>
      {line.text.slice(at + line.link.text.length)}
    </>
  );
}

/** The plan without a range: the answer line and the four tiles, as before the range. */
function PlanTop({ plan }: { plan: BatchPlan }) {
  const capped = cappedText(plan);
  const by = orderByTile(plan);
  const money = moneyTile(plan);
  const spare = spareText(plan);
  return (
    <>
      <h2 className="plan-lead" id="plan-next-t">
        {planAnswer(plan)}
      </h2>
      {spare && <p className="t-sm plan-spare">{spare}</p>}
      {plan.order.pieces === 0 && plan.rule.reason && <p className="t-sm muted">{plan.rule.reason}</p>}

      <KpiGrid aria-label={`Batch ${plan.target.batch_no}`} className="plan-kpis">
        <Kpi
          label="Order by"
          value={by.value}
          meta={
            <>
              <Status rag={plan.target.order_by_status} />
              <span>{by.meta}</span>
            </>
          }
        />
        <Kpi
          label="Pieces"
          value={<span className="num">{plan.order.pieces}</span>}
          meta={plan.order.pieces > 0 ? podsDevices(plan.order, " · ") : noPiecesText(plan)}
        />
        <Kpi label="Cost with fees" value={<Money cents={plan.order.cost_cents} />} meta={costMeta(plan)} />
        <Link className="kpi" href="/sales/risk#money">
          {/* A non-breaking hyphen: "pick-up" never splits across lines on a narrow phone. */}
          <span className="kpi__label">Money on pick‑up</span>
          <span className="kpi__value">{money.cents === null ? "–" : <Money cents={money.cents} decimals={0} />}</span>
          <span className="kpi__meta">{money.meta}</span>
          <LinkPending />
        </Link>
      </KpiGrid>

      {capped && (
        <div className="notice plan-notice--warn" role="note">
          <Icon name="info" />
          <div>
            <p>{capped}</p>
          </div>
        </div>
      )}
    </>
  );
}
