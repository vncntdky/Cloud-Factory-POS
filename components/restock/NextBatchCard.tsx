// Restock → Reorder: the Next batch card. The per-batch plan (batch_plan(), worked out in the database) in plain
// words: what to order, by when, what it costs and whether the fund can pay, the list by flavour, Order this
// (Order stock ?plan=1 starts at these numbers) and Copy order list. Owners and managers. Owner: package P8.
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
  enoughText,
  howItsWorkedOut,
  itemMeta,
  itemsToOrder,
  moneyTile,
  orderByTile,
  planAnswer,
  planOrderText,
  podsDevices,
  type BatchPlan,
} from "@/lib/batch-plan";
import { friendlyError, type DbError } from "@/lib/db-errors";

export function NextBatchCard({ plan, error, shopName }: { plan: BatchPlan | null; error: DbError | null; shopName: string }) {
  if (!plan) {
    return (
      <section className="stack stack-3 plan" aria-labelledby="plan-next-t" id="next-batch">
        <h2 className="plan__title" id="plan-next-t">
          Next batch
        </h2>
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

  const rows = itemsToOrder(plan);
  const answer = planAnswer(plan);
  const capped = cappedText(plan);
  const enough = enoughText(plan);
  const by = orderByTile(plan);
  const money = moneyTile(plan);

  if (!plan.current_batch) {
    return (
      <section className="stack stack-3 plan" aria-labelledby="plan-next-t" id="next-batch">
        <h2 className="plan__title" id="plan-next-t">
          Next batch
        </h2>
        <p className="plan-lead">{answer}</p>
        {plan.rule.reason && <p className="t-sm muted">{plan.rule.reason}</p>}
      </section>
    );
  }

  return (
    <section className="stack stack-3 plan" aria-labelledby="plan-next-t" id="next-batch">
      <h2 className="plan__title" id="plan-next-t">
        Next batch
      </h2>
      <p className="plan-lead">{answer}</p>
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
          meta={plan.order.pieces > 0 ? podsDevices(plan.order, " · ") : "nothing the fund can pay for yet"}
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
