// Activity log (owner only): every action in the app, newest first, from audit_feed
// (supabase/migrations/20261201050000_activity_log.sql). ?from=&to= (Manila days, default today), ?kind= (a table), ?who=.
import { EmptyState } from "@/components/EmptyState";
import { Icon } from "@/components/Icon";
import { Main } from "@/components/Main";
import { NotAllowed } from "@/components/NotAllowed";
import { Topbar } from "@/components/Topbar";
import { requireActiveStaff } from "@/lib/auth";
import { friendlyError } from "@/lib/db-errors";
import { paymentMethodLabel, pesos } from "@/lib/format";
import { can, roleLabel } from "@/lib/permissions";
import { EXPENSE_CATEGORIES } from "@/lib/pnl";
import { sourceLabel, type PaymentSource } from "@/lib/supplier-payments";
import { formatManilaDate, formatManilaTime, isIsoDate, manilaToday } from "@/lib/time";
import { walletLabel } from "@/lib/wallets";

export const dynamic = "force-dynamic";

/** Each table's kind, as the filter lists it and as one row of it reads. */
const KINDS: Record<string, [string, string]> = {
  sales: ["Sales", "Sale"],
  sale_payments: ["Payments collected", "Payment collected"],
  stock_movements: ["Stock changes", "Stock change"],
  stock_batches: ["Batches", "Batch"],
  batch_payments: ["Supplier payments", "Supplier payment"],
  expenses: ["Expenses", "Expense"],
  fund_releases: ["Payouts", "Payout"],
  fund_set_asides: ["Money set aside", "Money set aside"],
  capital_contributions: ["Capital", "Capital"],
  products: ["Products", "Product"],
  product_costs: ["Costs", "Cost"],
  categories: ["Categories", "Category"],
  reservations: ["Reservations", "Reservation"],
  settings: ["Settings", "Settings"],
  profiles: ["Staff", "Staff"],
  risk_reviews: ["Risk reviews", "Risk review"],
  owner_repayments: ["Pay-backs to the owner", "Pay-back to the owner"],
  cash_moves: ["Moves to cash", "Move to cash"],
  money_counts: ["Money counts", "Money count"],
};

type Rec = Record<string, unknown>;
type Row = {
  id: number;
  at: string;
  actor: string | null;
  name: string | null;
  tbl: string;
  op: "insert" | "update" | "delete" | "before";
  old: Rec | null;
  new: Rec | null;
  sale_no: number | null;
  buyer: string | null;
  product: string | null;
  batch_no: number | null;
  staff: string | null;
};
type Feed = { rows: Row[]; more: boolean; people: { id: string; name: string }[] };
type SP = { from?: string; to?: string; kind?: string; who?: string };

/** The fields shown for a row added, removed or there before the log, in this order. */
const FACTS = ["kind", "delta", "qty", "total_cents", "amount_cents", "place", "counted_cents", "expected_cents", "price_cents",
  "cost_cents", "payment_method", "reseller", "source", "from_wallet", "wallet", "pay_back", "category", "supplier", "name",
  "risk_id", "likelihood_pct", "note"];

/** What happened, in plain words: "Sale #12 · ₱350 · Cash · Buyer A", "Edited product · Pod · price ₱300 → ₱320". */
function describe(r: Row) {
  const show = (k: string, v: unknown) => {
    if (v === null || v === undefined || v === "") return "—";
    if (k.endsWith("_cents")) return pesos(Number(v));
    if (k.endsWith("_bp")) return `${Number(v) / 100}%`;
    if (k.endsWith("_pct")) return `${v}%`;
    if (k === "delta" || k === "qty") return `${k === "delta" && Number(v) > 0 ? "+" : ""}${v} pcs`;
    // A register count only checks the drawer, so even its first one is just a count.
    if (k === "kind" && r.tbl === "money_counts") return v === "opening" && (r.new ?? r.old)?.place !== "register" ? "Opening count" : "Count";
    if (k === "kind")
      return ({ opening: "Opening stock", restock: "Restock", count: "Count", waste: "Damaged / lost" } as Record<string, string>)[String(v)] ?? String(v);
    if (k === "payment_method") return paymentMethodLabel(String(v));
    if (k === "reseller") return "Reseller price";
    if (k === "source") return sourceLabel(v as PaymentSource);
    // Where money was paid from or put into, and the place counted: Register / GCash / Maya / Bank.
    if (k === "wallet" || k === "from_wallet" || k === "place") return walletLabel(String(v));
    if (k === "pay_back") return v === true || v === "true" ? "To be paid back" : "Kept in";
    if (k === "category") return EXPENSE_CATEGORIES.find((c) => c.id === v)?.label ?? String(v);
    if (k === "role") return roleLabel(String(v));
    if (typeof v === "boolean") return v ? "Yes" : "No";
    return isIsoDate(String(v)) ? formatManilaDate(String(v)) : String(v);
  };
  const one = KINDS[r.tbl]?.[1] ?? r.tbl;
  const own = r.tbl === "sales" ? ` #${r.sale_no}` : r.tbl === "stock_batches" ? ` ${r.batch_no}` : "";
  const row = r.new ?? r.old ?? {};
  const facts =
    r.op === "update"
      ? Object.keys(r.new ?? {})
          // Not ids, people or times (voided_at, closed_at); reorder_at shows. A stock change's pieces need no name.
          .filter((k) => !/(^id|_id|_by|ed_at)$/.test(k))
          .map((k) => `${k === "delta" ? "" : `${k.replace(/_(cents|bp|pct)$/, "").replace(/_/g, " ")} `}${show(k, r.old?.[k])} → ${show(k, r.new?.[k])}`)
      : FACTS.filter(
          (k) =>
            row[k] != null &&
            row[k] !== "" &&
            !(k === "name" && r.product) &&
            // Cash from the register is the usual: only another place is worth saying.
            !(k === "wallet" && row[k] === "cash") &&
            // Only a sale at reseller prices says so.
            !(k === "reseller" && row[k] !== true) &&
            // To be paid back or kept in only means something for the owner's money and capital.
            !(k === "pay_back" && row.source !== "owner" && r.tbl !== "capital_contributions"),
        ).map((k) =>
          k === "counted_cents" ? `counted ${show(k, row[k])}` : k === "expected_cents" ? `the records said ${show(k, row[k])}` : k === "from_wallet" ? `from ${show(k, row[k])}` : show(k, row[k]),
        );
  return [
    (r.op === "update" ? `Edited ${one.toLowerCase()}` : r.op === "delete" ? `Deleted ${one.toLowerCase()}` : one) + own,
    r.tbl !== "sales" && r.sale_no !== null && `Sale #${r.sale_no}`,
    r.tbl !== "stock_batches" && r.batch_no !== null && `Batch ${r.batch_no}`,
    r.product,
    r.staff,
    ...facts,
    r.buyer,
  ]
    .filter(Boolean)
    .join(" · ");
}

export default async function ActivityPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { supabase, profile } = await requireActiveStaff();
  if (!can(profile, "seeActivity")) return <NotAllowed title="Activity log" what="The activity log" who="the owner" />;
  const sp = await searchParams;
  const today = manilaToday();
  const from = isIsoDate(sp.from) ? sp.from : today;
  const to = isIsoDate(sp.to) ? sp.to : today;
  const kind = sp.kind && sp.kind in KINDS ? sp.kind : "";
  const who = /^[0-9a-f-]{36}$/i.test(sp.who ?? "") ? sp.who! : "";
  const res = await supabase.rpc("audit_feed", { p_from: from, p_to: to, p_tbl: kind || null, p_actor: who || null });
  const feed = res.data as Feed | null;
  const rows = feed?.rows ?? [];

  return (
    <>
      <Topbar title="Activity log" />
      <Main>
        <div className="stack stack-6">
          <form method="get" action="/activity" className="card" aria-label="Filter the activity log">
            <div className="card__body rpt-pick">
              <div className="form-grid form-grid--2" style={{ gridColumn: "1 / -1" }}>
                <div className="field">
                  <label className="field__label" htmlFor="act-from">
                    From
                  </label>
                  <input className="input" id="act-from" name="from" type="date" defaultValue={from} max={today} required />
                </div>
                <div className="field">
                  <label className="field__label" htmlFor="act-to">
                    To
                  </label>
                  <input className="input" id="act-to" name="to" type="date" defaultValue={to} max={today} required />
                </div>
              </div>
              <div className="field">
                <label className="field__label" htmlFor="act-kind">
                  Kind
                </label>
                <div className="select-wrap">
                  <select className="select" id="act-kind" name="kind" defaultValue={kind}>
                    <option value="">Everything</option>
                    {Object.entries(KINDS).map(([t, [label]]) => (
                      <option key={t} value={t}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="field">
                <label className="field__label" htmlFor="act-who">
                  Person
                </label>
                <div className="select-wrap">
                  <select className="select" id="act-who" name="who" defaultValue={who}>
                    <option value="">Everyone</option>
                    {(feed?.people ?? []).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name || "No name"}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <button type="submit" className="btn btn--secondary" style={{ gridColumn: "1 / -1" }}>
                Show
              </button>
            </div>
          </form>

          {res.error ? (
            <div className="notice notice--danger" role="alert">
              <Icon name="alert" />
              <div>
                <p className="notice__title">Couldn&apos;t load the activity log.</p>
                <p>{friendlyError(res.error)}</p>
              </div>
            </div>
          ) : (
            <section aria-labelledby="act-list" className="stack stack-3">
              <div className="section-head">
                <h2 className="t-heading" id="act-list">
                  {from === to ? formatManilaDate(from) : `${formatManilaDate(from)} – ${formatManilaDate(to)}`}
                </h2>
                <span className="section-head__count num">{rows.length}</span>
              </div>
              {feed?.more && <p className="t-sm muted">Showing the newest 500. Narrow the dates to see the rest.</p>}
              {rows.length === 0 ? (
                <EmptyState compact title="Nothing recorded for these days." />
              ) : (
                <ul className="list" role="list">
                  {rows.map((r) => (
                    <li key={r.id} className="list-row list-row--compact">
                      <span className="list-row__main">
                        <span className="t-body">{describe(r)}</span>
                        <span className="list-row__meta list-row__meta--wrap">
                          {from !== to && `${formatManilaDate(r.at)} · `}
                          {formatManilaTime(r.at)} · {r.name ?? "—"}
                          {r.op === "before" && " · Recorded before the log started"}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      </Main>
    </>
  );
}
