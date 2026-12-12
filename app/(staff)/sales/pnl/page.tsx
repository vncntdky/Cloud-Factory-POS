// Sales → Finance (owners and managers): the shop's statements, worked out live from sales, stock,
// batches, expenses, owner capital and distributions (finance_report, supabase/migrations/…_finance.sql).
//   Overview       safe to distribute, key numbers, the cash bridge, next restock, distributions, who owes
//   Profit & loss  accrual: counted when sold (cost = landed cost of the pieces sold)
//   Cash flow      cash: counted when money moves
//   Balance        what the business holds = what it owes (tax, suppliers, the owner) + the owners' share; owner money
//   Batches        each batch's running profit and loss line by line, the running total, expenses
// The Overview also shows Where the money is today (the register, GCash, Maya, the bank; Move to cash; counts) and
// Owed to the owner (Pay back): supabase/migrations/20261208000000_owner_pay_back_and_gcash.sql.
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
import { BatchSplit } from "@/components/finance/BatchSplit";
import { BatchStatementLines } from "@/components/finance/BatchStatementLines";
import { CapitalForm } from "@/components/finance/CapitalForm";
import { EditCapital, EditPayBack, EditRelease } from "@/components/finance/EditForms";
import { CountForm, MoveToCashForm, OwnerMarkButton, PayBackForm, type Balances } from "@/components/finance/MoneyForms";
import { Status } from "@/components/reports/Status";
import { CashBridge } from "@/components/finance/CashBridge";
import { FinanceNav } from "@/components/finance/FinanceNav";
import { Line } from "@/components/finance/Line";
import { PeriodSelect } from "@/components/finance/PeriodSelect";
import { TaxRateForm } from "@/components/finance/TaxRateForm";
import { SalesNav } from "@/components/sales/SalesNav";
import { ExpenseForm, SplitForm } from "@/components/restock/PnlForms";
import { ReleaseForm } from "@/components/restock/ReleaseForm";
import { SetAsideForm } from "@/components/restock/SetAsideForm";
import { deleteCapital, deleteCashMove, deleteCount, deletePayBack, undoRelease } from "@/app/(staff)/restock/actions";
import { requireActiveStaff, type ServerSupabase } from "@/lib/auth";
import { NEXT_BATCH_HREF, reserveFor, reserveForText, reserveTarget, type BatchPlan } from "@/lib/batch-plan";
import { friendlyError } from "@/lib/db-errors";
import {
  balance,
  cashFlow,
  formatDay,
  moneyPlaces,
  periodOptions,
  placeBalances,
  profitAndLoss,
  receivablesAging,
  type FinanceNow,
  type FinanceReport,
  type MoneyCount,
} from "@/lib/finance";
import { PAYMENT_METHOD_LABELS, pesos, type SaleMethod } from "@/lib/format";
import { can } from "@/lib/permissions";
import { EXPENSE_CATEGORIES, shareLabel, splitProfit } from "@/lib/pnl";
import { ownerMoneyChip } from "@/lib/supplier-payments";
import { addDays, formatManilaDate, manilaToday } from "@/lib/time";
import { fromWalletText, intoWalletText, isNonCash, isPlace, placeName, walletLabel, type NonCash, type Place, type Wallet } from "@/lib/wallets";
import { batchStatement, batchTitle, loadBatchStatements, loadBatches, totals } from "../../restock/data";

export const dynamic = "force-dynamic";

const VIEWS = [
  { id: "overview", label: "Overview" },
  { id: "pl", label: "Profit & loss" },
  { id: "cash", label: "Cash flow" },
  { id: "balance", label: "Balance" },
  { id: "batches", label: "Batches" },
] as const;
type View = (typeof VIEWS)[number]["id"];

type SP = {
  view?: string;
  period?: string;
  split?: string;
  expense?: string;
  released?: string;
  kept?: string;
  capital?: string;
  tax?: string;
  /** Pay-backs to the owner: 1 | edited | undone | error. */
  paidback?: string;
  /** Move to cash: gcash | maya | bank (moved from there) | undone | error. */
  moved?: string;
  /** A count: register | gcash | maya | bank, with diff (counted − records), exp (records) and kind=opening; undone | error. */
  counted?: string;
  diff?: string;
  exp?: string;
  kind?: string;
};

type Funds = {
  needs_decision: boolean;
  kept_cents: number;
  set_aside_cents: number;
  set_aside_used_cents: number;
  set_aside_at: string | null;
  set_aside_note: string | null;
  last_batch_no: number | null;
  last_batch_cents: number | null;
};

type Release = {
  id: string;
  amount_cents: number;
  owner_cents: number;
  manager_cents: number;
  note: string | null;
  released_on: string;
  wallet?: Wallet;
};
type Repayment = { id: string; amount_cents: number; paid_on: string; note: string | null; wallet?: Wallet };
type CashMove = {
  id: string;
  from_wallet: NonCash;
  amount_cents: number;
  moved_on: string;
  note: string | null;
  created_at: string;
  /** The move's fee (a Payment fees expense); one row, or a list of one, from the embed. */
  fee: { amount_cents: number } | { amount_cents: number }[] | null;
};
type CountRow = {
  id: string;
  place: Place;
  kind?: "opening" | "count";
  counted_cents: number;
  expected_cents: number;
  counted_on: string;
  created_at: string;
  note: string | null;
};

const pct = (x: number | null) => (x === null ? "–" : `${(x * 100).toFixed(1)}%`);
const CATEGORY = Object.fromEntries(EXPENSE_CATEGORIES.map((c) => [c.id, c.label])) as Record<string, string>;

function Amount({ cents }: { cents: number | null }) {
  if (cents === null) return <>–</>;
  return <span className={cents < 0 ? "text-alert" : undefined}>{<Money cents={cents} />}</span>;
}

function Basis({ children }: { children: ReactNode }) {
  return <span className="chip fin-basis">{children}</span>;
}

function Notice({
  children,
  danger,
  info,
  detail,
  watch,
}: {
  children: ReactNode;
  danger?: boolean;
  /** Neither good nor bad news: something to look at. */
  info?: boolean;
  detail?: ReactNode;
  /** Show a Watch status (with words) before the title. */
  watch?: boolean;
}) {
  const tone = danger ? "notice--danger" : info || watch ? "notice--info" : "notice--success";
  return (
    <div className={`notice ${tone}`} role={danger ? "alert" : "status"}>
      <Icon name={danger || watch ? "alert" : info ? "info" : "check"} />
      <div>
        <p className="notice__title">
          {watch && (
            <>
              <Status rag="amber" />{" "}
            </>
          )}
          {children}
        </p>
        {detail && <p>{detail}</p>}
      </div>
    </div>
  );
}

async function loadReport(supabase: ServerSupabase, period: string | undefined, today: string) {
  const m = /^(\d{4})-(\d{2})$/.exec(period ?? "");
  let from = "2020-01-01";
  let to = today;
  let value = "all";
  if (m && `${m[1]}-${m[2]}-01` <= today) {
    from = `${m[1]}-${m[2]}-01`;
    const next = Number(m[2]) === 12 ? `${Number(m[1]) + 1}-01-01` : `${m[1]}-${String(Number(m[2]) + 1).padStart(2, "0")}-01`;
    const last = addDays(next, -1);
    to = last > today ? today : last;
    value = `${m[1]}-${m[2]}`;
  }
  const { data, error } = await supabase.rpc("finance_report", { p_from: from, p_to: to });
  return { report: data as FinanceReport | null, error, value };
}

export default async function FinancePage({ searchParams }: { searchParams: Promise<SP> }) {
  const { supabase, profile } = await requireActiveStaff();
  if (!can(profile, "seeCosts")) return <NotAllowed title="Finance" what="Finance" />;
  const sp = await searchParams;
  const view: View = (VIEWS.find((v) => v.id === sp.view)?.id ?? "overview") as View;
  const today = manilaToday();
  const isOwner = can(profile, "editSettings");

  return (
    <>
      <Topbar title="Finance" />
      <Main>
        <div className="stack stack-6 fin">
          <SalesNav current="finance" />
          <FinanceNav current={view} profile={profile} period={sp.period} />
          {view === "batches" ? (
            <BatchesView supabase={supabase} isOwner={isOwner} sp={sp} />
          ) : (
            <StatementsView supabase={supabase} view={view} sp={sp} today={today} isOwner={isOwner} />
          )}
        </div>
      </Main>
    </>
  );
}

async function StatementsView({
  supabase,
  view,
  sp,
  today,
  isOwner,
}: {
  supabase: ServerSupabase;
  view: Exclude<View, "batches">;
  sp: SP;
  today: string;
  isOwner: boolean;
}) {
  // Finance is only for roles that see costs (the page checks), so the Next batch plan's amounts can show here: on the
  // Overview, for the line under the inventory reserve. Asked for with the other calls (about 0.2 s, in parallel).
  const [
    { report, error, value },
    fundsRes,
    planRes,
    releasesRes,
    splitRes,
    capitalRes,
    ownerBatchesRes,
    batchNosRes,
    repaymentsRes,
    movesRes,
    countsRes,
  ] = await Promise.all([
    loadReport(supabase, sp.period, today),
    view === "overview" ? supabase.rpc("company_funds") : Promise.resolve({ data: null }),
    view === "overview" ? supabase.rpc("batch_plan") : Promise.resolve({ data: null, error: null }),
    view === "overview"
      ? supabase
          .from("fund_releases")
          .select("id, amount_cents, owner_cents, manager_cents, note, released_on, wallet")
          .order("released_on", { ascending: false })
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] }),
    supabase.from("settings").select("split_owner_parts, split_manager_parts").maybeSingle(),
    view === "balance"
      ? supabase
          .from("capital_contributions")
          .select("id, amount_cents, note, put_in_on, pay_back, wallet")
          .order("put_in_on", { ascending: false })
      : Promise.resolve({ data: [] }),
    view === "balance"
      ? supabase
          .from("batch_payments")
          .select("id, batch_id, amount_cents, paid_on, source, note, pay_back")
          .in("source", ["owner", "investment"])
          .order("paid_on")
      : Promise.resolve({ data: [] }),
    view === "balance" ? supabase.from("stock_batches").select("id, batch_no") : Promise.resolve({ data: [] }),
    // Overview: pay-backs to the owner, the last moves to cash and the last counts (Where the money is).
    view === "overview"
      ? supabase
          .from("owner_repayments")
          .select("id, amount_cents, paid_on, wallet, note")
          .order("paid_on", { ascending: false })
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] }),
    view === "overview"
      ? supabase
          .from("cash_moves")
          .select("id, from_wallet, amount_cents, moved_on, note, created_at, fee:expenses(amount_cents)")
          .order("moved_on", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(10)
      : Promise.resolve({ data: [] }),
    view === "overview"
      ? supabase
          .from("money_counts")
          .select("id, place, kind, counted_cents, expected_cents, counted_on, created_at, note")
          .order("created_at", { ascending: false })
          .limit(10)
      : Promise.resolve({ data: [] }),
  ]);
  if (error || !report) {
    return <Notice danger>Couldn&apos;t load the finances. {friendlyError(error)}</Notice>;
  }
  const splitRow = splitRes.data as { split_owner_parts: number; split_manager_parts: number } | null;
  const split = { owner: splitRow?.split_owner_parts ?? 2, manager: splitRow?.split_manager_parts ?? 1 };
  const parts = split.owner + split.manager;
  const pl = profitAndLoss(report);
  const cf = cashFlow(report);
  const bs = balance(report);
  const batchNo = new Map(((batchNosRes.data ?? []) as { id: string; batch_no: number }[]).map((b) => [b.id, b.batch_no]));
  const now = report.now;
  const reg = now.register ?? null;
  const safe = Math.max(0, Number(now.safe_to_distribute));
  const shares = splitProfit(safe, split.owner, split.manager);
  const toLabel = formatDay(report.to);
  // Owed to the owner: tax → suppliers → inventory reserve → the owner → payouts (no payout while anything is owed).
  const owed = Math.max(0, Number(now.owed_owner ?? 0));
  const canPayBack = Math.max(0, Number(now.can_pay_back ?? 0));
  const afterReserves = now.after_reserves === undefined || now.after_reserves === null ? null : Number(now.after_reserves);
  const reserveDue = now.reserve_due === true;
  const places = moneyPlaces(now);
  const balances: Balances = placeBalances(now);
  const bridge = [
    { label: "Opening cash", cents: cf.opening, kind: "total" as const },
    { label: "Owner money in", cents: cf.capitalCash, kind: "in" as const },
    { label: "Customer receipts", cents: cf.receipts, kind: "in" as const },
    { label: "Paid for stock", cents: cf.stockPaid, kind: "out" as const },
    { label: "Operating expenses", cents: cf.opex, kind: "out" as const },
    { label: "Taxes paid", cents: cf.taxPaid, kind: "out" as const },
    { label: "Owner draws", cents: cf.distributions, kind: "out" as const },
    ...(cf.repaid !== 0 ? [{ label: "Paid back to the owner", cents: cf.repaid, kind: "out" as const }] : []),
    { label: "Closing cash", cents: cf.closing, kind: "total" as const },
  ];

  return (
    <>
      <div className="fin-period">
        <PeriodSelect value={value} options={periodOptions(report.first_day, today)} />
        <span className="t-sm muted">
          {view === "balance" ? `As of ${toLabel}` : `${formatDay(report.from < (report.first_day ?? report.from) ? report.first_day ?? report.from : report.from)} – ${toLabel}`}
        </span>
      </div>

      {view === "overview" && (
        <>
          {sp.released === "1" && <Notice>Distribution recorded.</Notice>}
          {sp.released === "undone" && <Notice>Distribution undone: the money is back in the business.</Notice>}
          {sp.released === "error" && <Notice danger>Couldn&apos;t change that distribution. Try again.</Notice>}
          {sp.released === "edited" && <Notice>Distribution updated.</Notice>}
          <KpiGrid aria-label="Key numbers">
            <Kpi
              variant="hero"
              wide
              label="Safe to distribute"
              value={<Money cents={safe} />}
              meta={
                owed > 0 && safe === 0 ? (
                  "today · the owner is paid back first"
                ) : (
                  <>
                    today · owner <Money cents={shares.owner} /> · manager <Money cents={shares.manager} />
                  </>
                )
              }
              href="#distributions"
            />
            <Kpi
              wide
              label="Should be in the register"
              variant={places.register < 0 ? "alert" : undefined}
              value={<Money cents={places.register} />}
              meta={
                <>
                  cash in the drawer
                  {places.rows.map((r) => (
                    <span key={r.id}>
                      {" "}
                      · {walletLabel(r.id)} <Money cents={Number(r.place.cents)} />
                    </span>
                  ))}
                </>
              }
              href="#register"
            />
            {owed > 0 && (
              <Kpi
                wide
                variant="due"
                label="Owed to the owner"
                value={<Money cents={owed} />}
                meta={
                  <>
                    can pay back now <Money cents={canPayBack} />
                  </>
                }
                href="#owed"
              />
            )}
            <Kpi label="Net sales" value={<Money cents={pl.net} />} meta="after discounts" />
            <Kpi label="Gross margin" value={pct(pl.grossMargin)} meta="after landed cost of goods sold" />
            <Kpi
              label="Net profit (est.)"
              variant={pl.netProfit < 0 ? "alert" : undefined}
              value={<Money cents={pl.netProfit} />}
              meta={pl.netMargin === null ? "no sales yet" : `${pct(pl.netMargin)} of net sales, after tax`}
              href={href2("pl", sp)}
            />
            <Kpi label="Closing cash" value={<Money cents={cf.closing} />} meta="register, GCash, Maya and bank" href={href2("cash", sp)} />
          </KpiGrid>

          <section className="card stack" aria-labelledby="bridge-t">
            <div className="card__head">
              <h2 className="card__title" id="bridge-t">
                Where the cash went
              </h2>
              <Basis>Cash</Basis>
            </div>
            <CashBridge
              steps={bridge}
              label={`Cash bridge: opening ${cf.opening / 100} pesos, closing ${cf.closing / 100} pesos`}
            />
            <p className="t-sm muted">
              Counted when money moves. Owner money in is cash the owners put in. Stock the owners paid the supplier for
              themselves isn&apos;t cash, so it isn&apos;t here: it is owner money on Balance.
            </p>
          </section>

          <WhereTheMoneyIs
            places={places}
            reg={reg}
            cash={Number(now.cash)}
            moves={(movesRes.data ?? []) as CashMove[]}
            counts={(countsRes.data ?? []) as CountRow[]}
            isOwner={isOwner}
            today={today}
            sp={sp}
          />

          {(owed > 0 || ((repaymentsRes.data ?? []) as Repayment[]).length > 0 || sp.paidback) && (
            <OwedCard
              owed={owed}
              canPayBack={canPayBack}
              afterReserves={afterReserves}
              reserveDue={reserveDue}
              repayments={(repaymentsRes.data ?? []) as Repayment[]}
              balances={balances}
              isOwner={isOwner}
              today={today}
              sp={sp}
            />
          )}

          <div className="fin-grid">
            <section className="card stack" id="distributions" aria-labelledby="dist-t">
              <div className="card__head">
                <h2 className="card__title" id="dist-t">
                  Owner distributions
                </h2>
                <Basis>Today</Basis>
              </div>
              <dl className="cost-list">
                <Line label="Profit kept in the business" hint="profit earned, less distributions" cents={Number(now.retained)} />
                <Line label="Cash" cents={Number(now.cash)} sub />
                <Line label="Tax reserve" hint="estimated tax not yet paid" cents={Number(now.tax_reserve)} out sub />
                {Number(now.supplier_reserve ?? 0) !== 0 && (
                  <Line label="Owed to suppliers" hint="orders and deliveries not paid yet" cents={Number(now.supplier_reserve)} out sub />
                )}
                <Line label="Inventory reserve" hint="kept for the next restock" cents={Number(now.inventory_reserve)} out sub />
                {afterReserves !== null && <Line label="Cash after tax, suppliers and the reserve" cents={afterReserves} total />}
                {owed > 0 && <Line label="Owed to the owner" hint="paid back first" cents={owed} out sub />}
                <Line label="Spare cash" cents={Number(now.spare_cash)} total />
                <Line
                  label="Safe to distribute"
                  hint={`the lower of profit kept and spare cash${owed > 0 ? "; ₱0 until the owner is paid back" : ""}`}
                  cents={safe}
                  total
                />
              </dl>
              <p className="t-sm">
                <Link href="/sales/risk#payout" className="tap-link" style={{ position: "relative", fontWeight: 600 }}>
                  Before a payout, read Risk → Payout
                  <LinkPending />
                </Link>
              </p>
              {isOwner ? (
                <ReleaseForm
                  available={safe}
                  split={split}
                  owed={owed}
                  canPayBack={canPayBack}
                  reserveDue={reserveDue}
                  balances={balances}
                />
              ) : (
                <p className="t-sm muted">Only the owner records distributions.</p>
              )}
              <ReleasedList
                releases={(releasesRes.data ?? []) as Release[]}
                isOwner={isOwner}
                safe={safe}
                split={split}
                today={today}
              />
            </section>

            <div className="stack stack-6">
              <section className="card stack" aria-labelledby="restock-t">
                <div className="card__head">
                  <h2 className="card__title" id="restock-t">
                    Inventory reserve
                  </h2>
                  <Basis>Today</Basis>
                </div>
                {sp.kept === "1" && <p className="t-sm notice-inline">Saved: the business keeps that for the next restock.</p>}
                {/* Spare cash before this reserve, as the Distributions card counts it (after what is owed to the
                    owner), so "Leaves ₱X of spare cash" is the Spare cash line there once it is kept. */}
                <ReserveCard
                  funds={fundsRes.data as Funds | null}
                  spare={Number(now.cash) - Number(now.tax_reserve) - Number(now.supplier_reserve ?? 0) - owed}
                  plan={planRes.error ? null : (planRes.data as BatchPlan | null)}
                />
              </section>

              <section className="card stack" aria-labelledby="ar-t">
                <div className="card__head">
                  <h2 className="card__title" id="ar-t">
                    Receivables by age
                  </h2>
                  <Basis>Today</Basis>
                </div>
                <dl className="cost-list">
                  {receivablesAging(report).map((b) => (
                    <Line
                      key={b.label}
                      label={b.label}
                      hint={
                        b.items.length > 0
                          ? b.items.map((x) => `${x.customer_name?.trim() || "No name"} ₱${(x.cents / 100).toLocaleString("en-PH")}`).join(" · ")
                          : undefined
                      }
                      cents={b.cents}
                    />
                  ))}
                </dl>
                <Link className="text-btn" href="/collectibles">
                  Collect in Collectibles
                </Link>
              </section>
            </div>
          </div>

          {isOwner && (
            <section className="card stack" id="settings" aria-labelledby="set-t">
              <div className="card__head">
                <h2 className="card__title" id="set-t">
                  Finance settings
                </h2>
                <span className="chip chip--ok">Owner only</span>
              </div>
              {sp.tax === "saved" && <p className="t-sm notice-inline">Tax rate saved.</p>}
              {sp.split === "saved" && <p className="t-sm notice-inline">Profit split saved.</p>}
              <dl className="cost-list">
                <dt>
                  Percentage tax on net sales
                  <span className="fin-hint">used for the tax estimate and the tax reserve</span>
                </dt>
                <dd>{(Number(report.end.tax_rate_bp) / 100).toString()}%</dd>
                <dt>
                  Profit split
                  <span className="fin-hint">how each distribution is shared</span>
                </dt>
                <dd>
                  owner {shareLabel(split.owner, parts)}, manager {shareLabel(split.manager, parts)}
                </dd>
              </dl>
              <div className="stack stack-2">
                <TaxRateForm bp={Number(report.end.tax_rate_bp)} returnTo="/sales/pnl" />
                <SplitForm returnTo="/sales/pnl" owner={split.owner} manager={split.manager} />
              </div>
              <p className="t-sm muted">
                Everything else is edited where it lives: distributions, pay-backs to the owner and the inventory reserve
                above, owner money (to be paid back or kept in) on Balance, expenses under Restock → Expenses, and each
                batch&apos;s costs and details on its page.
              </p>
            </section>
          )}
        </>
      )}

      {view === "pl" && (
        <section className="card stack" id="pl" aria-labelledby="pl-t">
          <div className="card__head">
            <h2 className="card__title" id="pl-t">
              Profit &amp; loss
            </h2>
            <Basis>Accrual</Basis>
          </div>
          {sp.tax === "saved" && <p className="t-sm notice-inline">Tax rate saved.</p>}
          <dl className="cost-list">
            <Line label="Gross sales" hint={`${pl.sales} sale${pl.sales === 1 ? "" : "s"}`} cents={pl.gross} />
            <Line label="Discounts" cents={pl.discounts} out />
            <Line label="Net sales" cents={pl.net} total />
            <Line label="Cost of goods sold" hint="landed cost of the pieces sold: goods + restocking fees" cents={pl.cogs} out />
            <Line label="Gross profit" cents={pl.grossProfit} total extra={pct(pl.grossMargin)} />
            {Object.entries(pl.opexBy).map(([k, v]) => (
              <Line key={k} label={CATEGORY[k] ?? k} cents={v} out sub />
            ))}
            {pl.countDiffs !== 0 && (
              <Line label="Stock count differences" hint="counts and losses at landed cost" cents={pl.countDiffs} sub />
            )}
            <Line label="Operating profit" cents={pl.operating} total extra={pct(pl.operatingMargin)} />
            <Line label={`Percentage tax (${(pl.taxRate * 100).toFixed(pl.taxRate * 100 % 1 ? 2 : 0)}%, est.)`} cents={pl.tax} out />
            <Line label="Net profit" hint="before income tax" cents={pl.netProfit} total extra={pct(pl.netMargin)} />
          </dl>
          {pl.cogsUncosted > 0 && (
            <p className="t-sm muted">
              {pl.cogsUncosted} piece{pl.cogsUncosted === 1 ? "" : "s"} sold had no cost, so cost of goods sold is low.
            </p>
          )}
          <p className="t-sm muted">
            Counted when sold, paid or not. Cost is what the sold pieces cost, not what was bought. The tax line is an estimate
            on net sales; record the tax you pay as an expense under Taxes paid.
          </p>
          {pl.resellerOrders > 0 && (
            <div className="stack stack-2">
              <h3 className="t-heading" id="pl-resell">
                Reseller orders
              </h3>
              <dl className="cost-list" aria-labelledby="pl-resell">
                <Line
                  label="Reseller sales"
                  hint={`${pl.resellerOrders} order${pl.resellerOrders === 1 ? "" : "s"} · ${pl.resellerPieces} pcs`}
                  cents={pl.resellerNet}
                />
                <Line label="Cost of goods sold" hint="landed cost of the pieces sold to resellers" cents={pl.resellerCogs} out />
                <Line label="Gross profit on them" cents={pl.resellerProfit} total extra={pct(pl.resellerMargin)} />
              </dl>
              <p className="t-sm muted">Already counted in the lines above, at what resellers paid.</p>
            </div>
          )}
          {isOwner && <TaxRateForm bp={Number(report.end.tax_rate_bp)} />}
        </section>
      )}

      {view === "cash" && (
        <section className="card stack" aria-labelledby="cf-t">
          <div className="card__head">
            <h2 className="card__title" id="cf-t">
              Cash flow
            </h2>
            <Basis>Cash</Basis>
          </div>
          <CashBridge steps={bridge} label={`Cash bridge: opening ${cf.opening / 100} pesos, closing ${cf.closing / 100} pesos`} />
          <dl className="cost-list">
            <Line label="Opening cash" cents={cf.opening} total />
            <Line label="Owner money in" hint="capital put in, to be paid back or kept in" cents={cf.capitalCash} />
            <Line label="Customer receipts" cents={cf.receipts} />
            {Object.entries(cf.receiptsBy).map(([m, v]) => (
              <Line key={m} label={PAYMENT_METHOD_LABELS[m as SaleMethod] ?? m} cents={v} sub />
            ))}
            <Line label="Paid for stock" hint="to suppliers from the company fund: goods and restocking costs, on the day paid" cents={cf.stockPaid} out />
            <Line label="Operating expenses" cents={cf.opex} out />
            <Line label="Taxes paid" cents={cf.taxPaid} out />
            <Line label="Owner distributions" cents={cf.distributions} out />
            {cf.repaid !== 0 && <Line label="Paid back to the owner" hint="not an expense and not a payout" cents={cf.repaid} out />}
            <Line label="Closing cash" cents={cf.closing} total />
          </dl>
          <p className="t-sm muted">
            Counted when money moves. Sales not paid yet come in here when they&apos;re collected; stock comes out when it&apos;s
            paid for, even before it arrives.
            {cf.stockPaidByOwners !== 0 && (
              <>
                {" "}
                Stock paid with the owners&apos; money or an investment (<Money cents={cf.stockPaidByOwners} />) isn&apos;t cash: it is
                owner money on Balance (owed to the owner, or kept in).
              </>
            )}
          </p>
        </section>
      )}

      {view === "balance" && (
        <>
          {sp.capital === "added" && <Notice>Capital recorded.</Notice>}
          {sp.capital === "removed" && <Notice>Capital entry removed.</Notice>}
          {sp.capital === "edited" && <Notice>Capital entry updated.</Notice>}
          {sp.capital === "error" && <Notice danger>Couldn&apos;t change that capital entry. Try again.</Notice>}
          {sp.capital === "marked" && <Notice>Saved: owner money marked.</Notice>}
          <section className="card stack" aria-labelledby="bs-t">
            <div className="card__head">
              <h2 className="card__title" id="bs-t">
                What the business holds
              </h2>
              <Basis>As of {toLabel}</Basis>
            </div>
            <dl className="cost-list">
              <Line label="Cash" hint="the register, GCash, Maya and the bank" cents={bs.cash} />
              <Line label="Receivables" hint="sales not paid yet" cents={bs.receivables} />
              <Line label="Inventory at cost" hint="pieces on the shelf at landed cost" cents={bs.inventory} />
              {bs.onTheWay !== 0 && <Line label="Stock on the way" hint="ordered, not arrived yet, at cost" cents={bs.onTheWay} />}
              {bs.paidAhead !== 0 && (
                <Line label="Paid to suppliers ahead" hint="paid more than a batch cost: check its payments" cents={bs.paidAhead} />
              )}
              <Line label="Total assets" cents={bs.assets} total />
              <Line label="Tax payable (est.)" cents={bs.taxPayable} sub />
              {bs.owedSuppliers !== 0 && (
                <Line label="Owed to suppliers" hint="ordered or received, not paid yet" cents={bs.owedSuppliers} sub />
              )}
              {bs.owedOwner !== 0 && <Line label="Owed to the owner" hint="owner money to be paid back" cents={bs.owedOwner} sub />}
              <Line label="Owner capital" hint="kept in the shop" cents={bs.capital} sub />
              <Line label="Profit earned" cents={bs.profitEarned} sub />
              <Line label="Owner distributions" cents={bs.distributions} out sub />
              <Line label="Owed + owners' share" cents={bs.taxPayable + bs.owedSuppliers + bs.owedOwner + bs.ownersShare} total />
            </dl>
            <p className="t-sm muted">{ownerMoneyText(bs)}</p>
          </section>

          {(report.suppliers ?? []).length > 0 && (
            <section className="card stack" id="suppliers" aria-labelledby="sup-t">
              <div className="card__head">
                <h2 className="card__title" id="sup-t">
                  Orders and suppliers
                </h2>
                <Basis>Today</Basis>
              </div>
              <ul className="list list--plain" role="list">
                {(report.suppliers ?? []).map((b) => (
                  <li key={b.batch_id}>
                    <Link className="list-row list-row--compact" href={`/restock/batches/${b.batch_id}#payments`}>
                      <span className="list-row__main">
                        <span className="list-row__title">
                          <span>Batch {b.batch_no}</span>
                          {b.on_the_way && <span className="chip chip--info">On the way</span>}
                        </span>
                        <span className="list-row__meta">
                          {b.on_the_way || !b.received_on
                            ? `Ordered ${formatManilaDate(b.ordered_on)}`
                            : `Arrived ${formatManilaDate(b.received_on)}`}{" "}
                          · costs <Money cents={Number(b.cost_cents)} /> · paid{" "}
                          <Money cents={Number(b.paid_cents)} />
                        </span>
                      </span>
                      <span className="list-row__trail">
                        <span className={Number(b.owed_cents) > 0 ? "num text-alert" : "num"}>
                          {Number(b.owed_cents) > 0 ? <Money cents={Number(b.owed_cents)} /> : Number(b.owed_cents) < 0 ? "paid ahead" : "paid"}
                        </span>
                        {Number(b.owed_cents) > 0 && <span className="t-caption muted">owed</span>}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              <p className="t-sm muted">Tap a batch to record a payment or mark it arrived.</p>
            </section>
          )}

          <section className="card stack" id="capital" aria-labelledby="cap-t">
            <div className="card__head">
              <h2 className="card__title" id="cap-t">
                Owner money
              </h2>
              <span className="t-caption muted">
                kept in <Money cents={bs.capital} /> · owed <Money cents={bs.owedOwner} />
              </span>
            </div>
            <ul className="list list--plain" role="list">
              {(
                (ownerBatchesRes.data ?? []) as {
                  id: string;
                  batch_id: string;
                  amount_cents: number;
                  paid_on: string;
                  source: string;
                  note: string | null;
                  pay_back?: boolean;
                }[]
              ).map((p) => {
                // No chip for owner money when the mark isn't there (a report from before pay-backs).
                const chip = p.source === "investment" || p.pay_back !== undefined ? ownerMoneyChip(p.source, p.pay_back) : null;
                return (
                  <li key={p.id} className="list-row list-row--compact list-row--wrap">
                    <span className="list-row__main">
                      <span className="list-row__title">
                        {/* Wraps rather than hide the batch on a narrow phone. */}
                        <span style={{ whiteSpace: "normal" }}>
                          <Money cents={Number(p.amount_cents)} /> {p.source === "investment" ? "investment" : "owner's money"} for{" "}
                          {batchNo.get(p.batch_id) ? `Batch ${batchNo.get(p.batch_id)}` : "a batch"}
                        </span>
                      </span>
                      {/* The mark goes on the meta line, so the amount and the batch keep the title's width on a phone. */}
                      <span className="list-row__meta list-row__meta--wrap">
                        {chip && (
                          <>
                            <span className={`chip ${p.source === "owner" && p.pay_back !== false ? "chip--warn" : "chip--neutral"}`}>{chip}</span>{" "}
                          </>
                        )}
                        {formatManilaDate(p.paid_on)}
                        {p.note && ` · ${p.note}`} · change it on the <Link href={`/restock/batches/${p.batch_id}#payments`}>batch page</Link>
                      </span>
                    </span>
                    {isOwner && p.source === "owner" && p.pay_back !== undefined && (
                      <OwnerMarkButton kind="batch_payment" id={p.id} payBack={p.pay_back} />
                    )}
                  </li>
                );
              })}
              {(
                (capitalRes.data ?? []) as {
                  id: string;
                  amount_cents: number;
                  note: string | null;
                  put_in_on: string;
                  pay_back?: boolean;
                  wallet?: Wallet;
                }[]
              ).map((c) => {
                const chip = c.pay_back === undefined ? null : ownerMoneyChip("owner", c.pay_back);
                return (
                  <li key={c.id} className="list-row list-row--compact list-row--wrap">
                    <span className="list-row__main">
                      <span className="list-row__title">
                        <span>
                          <Money cents={Number(c.amount_cents)} /> put in
                        </span>
                      </span>
                      <span className="list-row__meta list-row__meta--wrap">
                        {chip && (
                          <>
                            <span className={`chip ${c.pay_back !== false ? "chip--warn" : "chip--neutral"}`}>{chip}</span>{" "}
                          </>
                        )}
                        {formatManilaDate(c.put_in_on)}
                        {intoWalletText(c.wallet) && ` · ${intoWalletText(c.wallet)}`}
                        {c.note && ` · ${c.note}`}
                      </span>
                    </span>
                    {isOwner && <EditCapital entry={c} today={today} />}
                    {isOwner && (
                      <form action={deleteCapital}>
                        <input type="hidden" name="id" value={c.id} />
                        <button type="submit" className="icon-btn" aria-label="Remove this capital entry">
                          <Icon name="trash" />
                        </button>
                      </form>
                    )}
                    {/* Last, on a line of its own. */}
                    {isOwner && c.pay_back !== undefined && <OwnerMarkButton kind="capital" id={c.id} payBack={c.pay_back} />}
                  </li>
                );
              })}
            </ul>
            <p className="t-sm muted">
              Owner money is paid back to the owner unless the owner marks it kept in. Investment is kept in. Payouts wait until
              nothing is owed to the owner; to pay out profit while still owed, the owner can mark that money kept in instead.
            </p>
            {isOwner ? (
              <CapitalForm today={today} />
            ) : (
              <p className="t-sm muted">Only the owner records owner money and marks it to be paid back or kept in.</p>
            )}
          </section>
        </>
      )}
      <p className="t-sm muted">
        Split for distributions: owner {shareLabel(split.owner, parts)}, manager {shareLabel(split.manager, parts)}.
      </p>
    </>
  );
}

/** "The owners put in ₱A: ₱R paid back, ₱O owed, to be paid back, ₱K kept in; the business now holds ₱X." */
function ownerMoneyText(bs: ReturnType<typeof balance>) {
  const put = bs.capitalCash + bs.capitalStock;
  if (put <= 0) {
    return "Both totals always match: everything the business holds is either owed (tax, suppliers, the owner) or belongs to the owners.";
  }
  const parts = [
    bs.ownerRepaid !== 0 ? `${pesos(bs.ownerRepaid)} paid back` : null,
    bs.owedOwner !== 0 ? `${pesos(bs.owedOwner)} owed, to be paid back` : null,
    `${pesos(bs.capital)} kept in`,
  ].filter(Boolean);
  return `The owners put in ${pesos(put)}: ${parts.join(", ")}; the business now holds ${pesos(bs.assets)}.`;
}

/** A count against the records: "₱D short", "₱D over" or "matches". */
function diffWords(diff: number) {
  return diff === 0 ? "matches" : diff < 0 ? `${pesos(-diff)} short` : `${pesos(diff)} over`;
}

const num = (v: string | undefined) => {
  const x = Number(v ?? "");
  return Number.isFinite(x) ? x : 0;
};

/** The notice after Move to cash or a count (?moved=, ?counted=&diff=&exp=&kind=). */
function MoneyNotices({ sp }: { sp: SP }) {
  const out: ReactNode[] = [];
  if (sp.moved && isNonCash(sp.moved)) {
    out.push(
      <Notice key="moved">
        Move to cash recorded: the money is in the register now, out of {placeName(sp.moved)}.
      </Notice>,
    );
  }
  if (sp.moved === "undone") out.push(<Notice key="moved">Move to cash undone.</Notice>);
  if (sp.moved === "error") out.push(<Notice key="moved" danger>Couldn&apos;t undo that move to cash. Try again.</Notice>);
  if (sp.counted === "undone") out.push(<Notice key="counted">Count undone.</Notice>);
  if (sp.counted === "error") out.push(<Notice key="counted" danger>Couldn&apos;t undo that count. Try again.</Notice>);
  if (isPlace(sp.counted)) {
    const p = sp.counted;
    const diff = num(sp.diff);
    const exp = num(sp.exp);
    const counted = exp + diff;
    const Name = placeName(p, true);
    const name = placeName(p);
    const label = walletLabel(p);
    if (p === "register") {
      out.push(
        diff === 0 ? (
          <Notice key="counted">Register counted: matches the records ({pesos(counted)}).</Notice>
        ) : (
          <Notice
            key="counted"
            watch
            detail={
              diff < 0
                ? "Check for cash taken out of the drawer or a payment from it not recorded yet (the notes below). The count changes nothing in the records."
                : "Check for a payment recorded as Cash that was paid from GCash, Maya or Bank, or a starting float not recorded. The count changes nothing in the records."
            }
          >
            Register counted: {diffWords(diff)} of the records. The records say {pesos(exp)}; the drawer has {pesos(counted)}.
          </Notice>
        ),
      );
    } else if (sp.kind === "opening") {
      out.push(
        <Notice
          key="counted"
          detail={
            diff === 0
              ? "It matches the records."
              : counted === 0
                ? `The ${pesos(exp)} the records had in ${name} is taken as already moved to the drawer or spent.`
                : diff < 0
                  ? `The other ${pesos(-diff)} the records had in ${name} is taken as already moved to the drawer or spent.`
                  : `The records had ${pesos(exp)} in ${name}; the extra ${pesos(diff)} comes off the register's figure until the next register count.`
          }
        >
          {Name} set to {pesos(counted)} (opening count).
        </Notice>,
      );
    } else if (diff < 0) {
      out.push(
        <Notice
          key="counted"
          info
          detail={`If a fee or payment came out of ${name}, record it (Expenses or its batch, Paid from ${label}). If money was taken out as cash, record Move to cash.`}
        >
          {Name} is {pesos(-diff)} short of the records.
        </Notice>,
      );
    } else if (diff > 0) {
      out.push(
        <Notice key="counted" watch>
          {pesos(diff)} is in {name} that the records don&apos;t have: a {label} payment not entered yet?
        </Notice>,
      );
    } else {
      out.push(
        <Notice key="counted">
          {Name} counted: matches the records ({pesos(counted)}).
        </Notice>,
      );
    }
  }
  return out.length > 0 ? <>{out}</> : null;
}

/**
 * Where the money is, today: the Register (the drawer) and the places outside it (GCash always; Maya and the Bank once
 * used), each worked out from its own last count; Move to cash (owner, manager); counts (the register: owner and
 * manager; GCash, Maya and the bank: the owner); the last moves and counts with undo.
 */
function WhereTheMoneyIs({
  places,
  reg,
  cash,
  moves,
  counts,
  isOwner,
  today,
  sp,
}: {
  places: ReturnType<typeof moneyPlaces>;
  reg: FinanceNow["register"] | null;
  cash: number;
  moves: CashMove[];
  counts: CountRow[];
  isOwner: boolean;
  today: string;
  sp: SP;
}) {
  const regCount = places.registerCount;
  const after = (c: MoneyCount) => !regCount || Date.parse(c.at) > Date.parse(regCount.at);
  // A GCash, Maya or bank count after the last register count that found a difference: the register's figure carries it.
  const carried = places.rows.flatMap(({ id, place }) => {
    const c = place.counted;
    if (!c || (c.kind ?? "count") !== "count" || Number(c.cents) === Number(c.expected_cents) || !after(c)) return [];
    return [{ id, count: c, diff: Number(c.cents) - Number(c.expected_cents) }];
  });
  const r = (k: keyof NonNullable<FinanceNow["register"]>) => Number(reg?.[k] ?? 0);
  return (
    <section className="card stack" id="register" aria-labelledby="reg-t">
      <div className="card__head">
        <h2 className="card__title" id="reg-t">
          Where the money is
        </h2>
        <Basis>Today</Basis>
      </div>
      <MoneyNotices sp={sp} />

      <div className="stack stack-2">
        <dl className="cost-list">
          <Line label="Register" hint="cash in the drawer: what it should hold today" cents={places.register} />
        </dl>
        {regCount && (
          <p className="t-sm muted">
            Last register count: <Money cents={Number(regCount.cents)} /> on {formatManilaDate(regCount.on)}, the records said{" "}
            <Money cents={Number(regCount.expected_cents)} />: {diffWords(Number(regCount.cents) - Number(regCount.expected_cents))}.
          </p>
        )}
        {carried.map((c) => (
          <p key={c.id} className="t-sm muted">
            The register&apos;s figure includes the {pesos(Math.abs(c.diff))} that the {walletLabel(c.id)} count of{" "}
            {formatManilaDate(c.count.on)} found {c.diff < 0 ? "short" : "over"}, until the next register count.
          </p>
        ))}
        {places.register < 0 && (
          <p className="t-sm text-alert">
            More was paid from the register than came into it, so some payments didn&apos;t come from the drawer: edit their
            Paid from.
          </p>
        )}
        <div>
          <CountForm place="register" expected={places.register} />
        </div>
      </div>

      {places.rows.map(({ id, place }) => {
        const c = place.counted;
        const since = c ? "since the count" : "since opening";
        const by = Object.entries(place.in_by_method ?? {}).filter(([, v]) => Number(v) !== 0);
        const byHint =
          by.length > 1 || (by.length === 1 && by[0][0] !== id)
            ? by.map(([m, v]) => `${m === "capital" ? "Owner money put in" : (PAYMENT_METHOD_LABELS[m as SaleMethod] ?? m)} ${pesos(Number(v))}`).join(" · ")
            : undefined;
        return (
          <div key={id} className="stack stack-2">
            <dl className="cost-list">
              <Line
                label={walletLabel(id)}
                hint={
                  c ? (
                    <>
                      counted <Money cents={Number(c.cents)} /> on {formatManilaDate(c.on)}
                      {c.kind === "opening" ? " (opening count)" : ""}
                    </>
                  ) : (
                    "not counted yet"
                  )
                }
                cents={Number(place.cents)}
              />
              <Line label={`Received ${since}`} hint={byHint} cents={Number(place.in_cents)} sub />
              {Number(place.out_cents) !== 0 && (
                <Line label={`Paid from ${walletLabel(id)} ${since}`} hint="with fees" cents={Number(place.out_cents)} out sub />
              )}
              {Number(place.moved_cents) !== 0 && <Line label={`Moved to cash ${since}`} cents={Number(place.moved_cents)} out sub />}
            </dl>
            {Number(place.cents) < 0 && <p className="t-sm text-alert">{placeName(id, true)} reads below ₱0: the owner counts it.</p>}
            {isOwner && (
              <div>
                <CountForm place={id} expected={Number(place.cents)} />
              </div>
            )}
          </div>
        );
      })}
      {places.unused.length > 0 && (
        <p className="t-sm muted">{places.unused.map((u) => walletLabel(u)).join(" and ")}: nothing received yet.</p>
      )}

      <dl className="cost-list">
        <Line label="All money" hint="same as Closing cash" cents={cash} total />
      </dl>

      <MoveToCashForm places={places.rows.map(({ id, place }) => ({ id, cents: Number(place.cents) }))} today={today} />

      {(moves.length > 0 || counts.length > 0) && (
        <details className="chart__table">
          <summary>Recent moves and counts</summary>
          <div className="stack stack-2">
            {moves.length > 0 && (
              <ul className="list list--plain" role="list" aria-label="Moves to cash">
                {moves.map((m) => {
                  const fee = Number((Array.isArray(m.fee) ? m.fee[0] : m.fee)?.amount_cents ?? 0);
                  return (
                    <li key={m.id} className="list-row list-row--compact list-row--wrap">
                      <span className="list-row__main">
                        <span className="list-row__title">
                          <span>
                            <Money cents={Number(m.amount_cents)} /> moved to cash from {placeName(m.from_wallet)}
                          </span>
                        </span>
                        <span className="list-row__meta">
                          {formatManilaDate(m.moved_on)}
                          {fee !== 0 && (
                            <>
                              {" "}
                              · fee <Money cents={fee} />
                            </>
                          )}
                          {m.note && ` · ${m.note}`}
                        </span>
                      </span>
                      <form action={deleteCashMove}>
                        <input type="hidden" name="id" value={m.id} />
                        <button type="submit" className="icon-btn" aria-label="Undo this move to cash">
                          <Icon name="undo" />
                        </button>
                      </form>
                    </li>
                  );
                })}
              </ul>
            )}
            {counts.length > 0 && (
              <ul className="list list--plain" role="list" aria-label="Counts">
                {counts.map((c) => (
                  <li key={c.id} className="list-row list-row--compact list-row--wrap">
                    <span className="list-row__main">
                      <span className="list-row__title">
                        <span>
                          {placeName(c.place, true)} counted <Money cents={Number(c.counted_cents)} />
                          {/* A register count only checks the drawer: no opening count there. */}
                          {c.kind === "opening" && c.place !== "register" ? " (opening count)" : ""}
                        </span>
                      </span>
                      <span className="list-row__meta">
                        {formatManilaDate(c.counted_on)} · the records said <Money cents={Number(c.expected_cents)} /> ·{" "}
                        {diffWords(Number(c.counted_cents) - Number(c.expected_cents))}
                        {c.note && ` · ${c.note}`}
                      </span>
                    </span>
                    {(c.place === "register" || isOwner) && (
                      <form action={deleteCount}>
                        <input type="hidden" name="id" value={c.id} />
                        <button type="submit" className="icon-btn" aria-label="Undo this count">
                          <Icon name="undo" />
                        </button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </details>
      )}

      {reg && (
        <details className="chart__table">
          <summary>How the register figure is worked out</summary>
          <dl className="cost-list">
            <Line label="Cash sales and collections" hint="paid in cash since opening" cents={r("cash_received")} />
            {r("capital_cash") !== 0 && <Line label="Owner money put into the register" cents={r("capital_cash")} />}
            {r("moved_in") !== 0 && <Line label="Moved to cash" hint="from GCash, Maya or the bank" cents={r("moved_in")} />}
            <Line label="Paid for stock" hint="to suppliers from the company fund, paid from the register" cents={r("stock")} out />
            <Line label="Expenses" hint="paid from the register" cents={r("expenses")} out />
            {r("tax_paid") !== 0 && <Line label="Taxes paid" cents={r("tax_paid")} out />}
            {r("distributions") !== 0 && <Line label="Owner distributions" cents={r("distributions")} out />}
            {r("repaid") !== 0 && <Line label="Paid back to the owner" cents={r("repaid")} out />}
            {r("count_adjust") !== 0 && (
              <Line label="GCash, Maya and bank counts" hint="what the counts found short (+) or over (−)" cents={r("count_adjust")} />
            )}
            <Line label="Should be in the register" cents={places.register} total />
          </dl>
        </details>
      )}

      <p className="t-sm muted">When you count the drawer, your count is:</p>
      <ul className="t-sm muted fin-notes">
        <li>Lower by cash taken out of the drawer and not recorded.</li>
        <li>Lower by a payment from the drawer not recorded yet (record it on its batch, as an expense or a pay-back).</li>
        <li>Higher by a starting float not recorded as owner money.</li>
        <li>Off by anything recorded as Cash that was paid from GCash, Maya or Bank, or the other way round: edit its Paid from.</li>
      </ul>
      <p className="t-sm muted">
        For today only, see <Link href="/sales">Daily sales</Link>.
      </p>
    </section>
  );
}

/** Owed to the owner: what is owed, what can be paid back now (after tax, suppliers and the reserve), Pay back, pay-backs. */
function OwedCard({
  owed,
  canPayBack,
  afterReserves,
  reserveDue,
  repayments,
  balances,
  isOwner,
  today,
  sp,
}: {
  owed: number;
  canPayBack: number;
  afterReserves: number | null;
  reserveDue: boolean;
  repayments: Repayment[];
  balances: Balances;
  isOwner: boolean;
  today: string;
  sp: SP;
}) {
  const total = repayments.reduce((n, x) => n + Number(x.amount_cents), 0);
  return (
    <section className="card stack" id="owed" aria-labelledby="owed-t">
      <div className="card__head">
        <h2 className="card__title" id="owed-t">
          Owed to the owner
        </h2>
        <Basis>Today</Basis>
      </div>
      {sp.paidback === "1" && <Notice>Pay-back recorded.</Notice>}
      {sp.paidback === "edited" && <Notice>Pay-back updated.</Notice>}
      {sp.paidback === "undone" && <Notice>Pay-back undone: that money is owed to the owner again.</Notice>}
      {sp.paidback === "error" && <Notice danger>Couldn&apos;t change that pay-back. Try again.</Notice>}
      <dl className="cost-list">
        <Line label="Owed to the owner" hint="owner money to be paid back" cents={owed} />
        {afterReserves !== null && <Line label="Cash after tax, suppliers and the reserve" cents={afterReserves} sub />}
        <Line
          label="Can pay back now"
          hint={reserveDue && owed > 0 ? "₱0 while the next reserve is due" : "the lower of the two"}
          cents={canPayBack}
          total
        />
      </dl>
      {owed > 0 && canPayBack === 0 && (
        <p className="t-sm">
          {reserveDue ? (
            <>
              Set the inventory reserve for the next order first (<a href="#next-restock">Inventory reserve</a>). Pay back
              then opens once cash after tax, suppliers and that reserve is above ₱0.
            </>
          ) : (
            "No cash is left after tax, suppliers and the inventory reserve yet."
          )}
        </p>
      )}
      {owed > 0 && (
        <p className="t-sm muted">
          Pay the owner back first: payouts wait until this is ₱0. To pay out profit while still owed, the owner can mark that
          money kept in instead (<Link href="/sales/pnl?view=balance#capital">Balance → Owner money</Link>).
        </p>
      )}
      {owed > 0 &&
        (isOwner ? (
          <PayBackForm canPayBack={canPayBack} owed={owed} today={today} balances={balances} />
        ) : (
          <p className="t-sm muted">Only the owner records a pay-back.</p>
        ))}
      {repayments.length > 0 && (
        <div className="stack stack-2">
          <h3 className="eyebrow">Paid back</h3>
          <ul className="list list--plain" role="list">
            {repayments.map((x) => (
              <li key={x.id} className="list-row list-row--compact list-row--wrap">
                <span className="list-row__main">
                  <span className="list-row__title">
                    <span>
                      <Money cents={Number(x.amount_cents)} />
                    </span>
                  </span>
                  <span className="list-row__meta">
                    {formatManilaDate(x.paid_on)}
                    {fromWalletText(x.wallet) && ` · ${fromWalletText(x.wallet)}`}
                    {x.note && ` · ${x.note}`}
                  </span>
                </span>
                {isOwner && <EditPayBack entry={x} max={Number(x.amount_cents) + canPayBack} today={today} balances={balances} />}
                {isOwner && (
                  <form action={deletePayBack}>
                    <input type="hidden" name="id" value={x.id} />
                    <button type="submit" className="icon-btn" aria-label="Undo this pay-back">
                      <Icon name="undo" />
                    </button>
                  </form>
                )}
              </li>
            ))}
          </ul>
          <p className="t-sm muted">
            So far paid back: <Money cents={total} />.
          </p>
        </div>
      )}
    </section>
  );
}

function href2(v: View, sp: SP) {
  const q = new URLSearchParams({ view: v });
  if (sp.period) q.set("period", sp.period);
  return `/sales/pnl?${q.toString()}`;
}

function ReserveCard({ funds, spare, plan }: { funds: Funds | null; spare: number; plan: BatchPlan | null }) {
  if (!funds) return null;
  // What to keep, from the Next batch plan's range (none without a range, or when the plan didn't load).
  const target = plan ? reserveFor(plan) : null;
  return (
    <SetAsideForm
      planTarget={target ? reserveTarget(target) : null}
      planLine={
        target ? (
          <>
            {reserveForText(target)} (
            <Link href={NEXT_BATCH_HREF} style={{ position: "relative" }}>
              Restock → Next batch
              <LinkPending />
            </Link>
            ).
          </>
        ) : null
      }
      s={{
        needsDecision: funds.needs_decision,
        kept: Number(funds.kept_cents),
        setAside: Number(funds.set_aside_cents),
        used: Number(funds.set_aside_used_cents),
        setAt: funds.set_aside_at,
        note: funds.set_aside_note,
        lastBatchNo: funds.last_batch_no,
        lastBatchCents: funds.last_batch_cents === null ? null : Number(funds.last_batch_cents),
        balance: spare,
      }}
    />
  );
}

function ReleasedList({
  releases,
  isOwner,
  safe,
  split,
  today,
}: {
  releases: Release[];
  isOwner: boolean;
  safe: number;
  split: { owner: number; manager: number };
  today: string;
}) {
  const owner = releases.reduce((s, r) => s + r.owner_cents, 0);
  const manager = releases.reduce((s, r) => s + r.manager_cents, 0);
  return (
    <div className="stack stack-2">
      <h3 className="eyebrow">Distributed</h3>
      {releases.length === 0 ? (
        <p className="t-sm muted">Nothing distributed yet.</p>
      ) : (
        <ul className="list list--plain" role="list">
          {releases.map((r) => (
            <li key={r.id} className="list-row list-row--compact list-row--wrap">
              <span className="list-row__main">
                <span className="list-row__title">
                  <span>
                    <Money cents={r.amount_cents} />
                  </span>
                </span>
                <span className="list-row__meta">
                  {formatManilaDate(r.released_on)} · owner <Money cents={r.owner_cents} /> · manager <Money cents={r.manager_cents} />
                  {fromWalletText(r.wallet) && ` · ${fromWalletText(r.wallet)}`}
                  {r.note && ` · ${r.note}`}
                </span>
              </span>
              {isOwner && (
                <EditRelease release={r} max={r.amount_cents + safe} split={split} today={today} earliest={addDays(today, -400)} />
              )}
              {isOwner && (
                <form action={undoRelease}>
                  <input type="hidden" name="id" value={r.id} />
                  <button type="submit" className="icon-btn" aria-label="Undo this distribution">
                    <Icon name="undo" />
                  </button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
      {releases.length > 0 && (
        <p className="t-sm muted">
          So far: owner <Money cents={owner} />, manager <Money cents={manager} />.
        </p>
      )}
    </div>
  );
}

async function BatchesView({ supabase, isOwner, sp }: { supabase: ServerSupabase; isOwner: boolean; sp: SP }) {
  const today = manilaToday();
  const [{ list, expenses, error }, { statements, error: statementsError }, settingsRes, reportRes, stockRes] = await Promise.all([
    loadBatches(supabase),
    loadBatchStatements(supabase),
    supabase.from("settings").select("split_owner_parts, split_manager_parts, tax_rate_bp").maybeSingle(),
    supabase.rpc("finance_report", { p_from: "2020-01-01", p_to: today }),
    supabase.rpc("stock_value"),
  ]);
  const settings = settingsRes.data as { split_owner_parts: number; split_manager_parts: number; tax_rate_bp: number } | null;
  const split = { owner: settings?.split_owner_parts ?? 2, manager: settings?.split_manager_parts ?? 1 };
  const parts = split.owner + split.manager;
  const ownerLabel = `Owner (${shareLabel(split.owner, parts)})`;
  const managerLabel = `Manager (${shareLabel(split.manager, parts)})`;
  const taxRateBp = Number(settings?.tax_rate_bp ?? 0);
  // Pieces ordered, for orders still on the way (their statement has no pieces in yet).
  const orderedPcs = new Map(
    list.filter((e) => e.batch.id !== null && e.batch.received_on === null).map((e) => [e.batch.id!, e.lines.reduce((n, l) => n + l.qty, 0)]),
  );
  // Oldest first, so the running total reads down the page like a ledger.
  let running = 0;
  const ledger = list
    .map(({ batch, rows: lines }) => {
      const t = totals(lines);
      // A batch's arrival date, or when the first piece came in for stock from before batches.
      // An order still on the way: the day it was ordered.
      return {
        batch,
        since: batch.received_on ?? batch.ordered_on ?? t.firstIn,
        st: batchStatement(statements.get(batch.id ?? ""), batch, expenses, taxRateBp),
      };
    })
    .sort((a, b) => a.since.slice(0, 10).localeCompare(b.since.slice(0, 10)) || (a.batch.batch_no ?? -1) - (b.batch.batch_no ?? -1))
    .map((r) => {
      running += r.st.netProfit;
      // The batch's own shares, before the shop's general expenses.
      return { ...r, running, share: splitProfit(r.st.netProfit, split.owner, split.manager) };
    });
  const batchesNet = running;
  // Taxes paid aren't an expense: they lower the tax still owed, not the profit.
  const general = expenses.filter((e) => !e.batch_id && e.category !== "tax");
  const generalTotal = general.reduce((n, e) => n + e.amount_cents, 0);
  // Profit & loss is the reference. What it counts that no batch does (sales of a product since
  // removed or of pieces sold beyond the stock count, rounding) gets its own row, so the running
  // total always ends at the net profit in Profit & loss.
  const report = reportRes.error ? null : (reportRes.data as FinanceReport | null);
  const shopNet = report ? Number(report.end.net_profit) : batchesNet - generalTotal;
  const other = shopNet - (batchesNet - generalTotal);
  // When everything sells: the whole shelf at today's prices, less what it cost (and the tax on it).
  const stock = stockRes.error ? null : (stockRes.data as { retail_cents: number } | null);
  const whenSoldOut =
    report && stock
      ? shopNet + Number(stock.retail_cents) - Number(report.end.inventory) - Math.round((Number(stock.retail_cents) * taxRateBp) / 10000)
      : ledger.reduce((n, r) => n + r.st.whenSoldOut, 0) - generalTotal + other;
  const totalSplit = splitProfit(shopNet, split.owner, split.manager);
  const projectedSplit = splitProfit(whenSoldOut, split.owner, split.manager);
  const anchor = (id: string | null) => `b-${id ?? "before"}`;
  // Batches still selling, and the newest one, start open; sold-out ones are folded.
  const newest = ledger.at(-1)?.batch.id ?? null;

  return (
    <>
      {error || statementsError || settingsRes.error ? (
        <div className="notice notice--danger" role="alert">
          <Icon name="alert" />
          <div>
            <p className="notice__title">Couldn&apos;t load the P&amp;L.</p>
            <p>{friendlyError(error ?? statementsError ?? settingsRes.error)}</p>
          </div>
        </div>
      ) : ledger.length === 0 ? (
        <EmptyState
          title="No batches yet."
          text="Each batch gets its own profit and loss. Order stock under Restock (or receive a delivery that's already here), then add its expenses on the batch's page."
          action={
            <Link className="btn btn--money" href="/restock/order">
              <Icon name="plus" />
              Order stock
            </Link>
          }
        />
      ) : (
        <>
          {sp.expense === "added" && (
            <div className="notice notice--success" role="status">
              <Icon name="check" />
              <div>
                <p className="notice__title">Expense saved.</p>
              </div>
            </div>
          )}
          {sp.split === "saved" && (
            <div className="notice notice--success" role="status">
              <Icon name="check" />
              <div>
                <p className="notice__title">Profit split saved.</p>
              </div>
            </div>
          )}
          <section className="stack stack-3" aria-labelledby="pnl-total-t" id="pnl">
            <div className="row row--between row--wrap">
              <h2 className="eyebrow" id="pnl-total-t">
                Whole shop · owner {shareLabel(split.owner, parts)}, manager {shareLabel(split.manager, parts)}
              </h2>
              {isOwner && <SplitForm returnTo="/sales/pnl?view=batches" owner={split.owner} manager={split.manager} />}
            </div>
            <KpiGrid aria-label="Whole shop">
              <Kpi
                wide
                label="Shop net profit so far"
                variant={shopNet < 0 ? "alert" : undefined}
                value={<Money cents={shopNet} />}
                meta={
                  <>
                    when everything sells: <Money cents={whenSoldOut} />
                  </>
                }
              />
              <Kpi
                label="Owner"
                value={<Money cents={totalSplit.owner} />}
                meta={
                  <>
                    when sold out: <Money cents={projectedSplit.owner} />
                  </>
                }
              />
              <Kpi
                label="Manager"
                value={<Money cents={totalSplit.manager} />}
                meta={
                  <>
                    when sold out: <Money cents={projectedSplit.manager} />
                  </>
                }
              />
            </KpiGrid>
            {report ? (
              <p className="t-sm muted">
                Profit on the pieces sold so far, after their cost, fees and expenses. The shop total matches Profit &amp; loss
                since opening. &ldquo;When sold out&rdquo; adds the pieces left at today&apos;s prices.
              </p>
            ) : (
              <p className="t-sm text-alert">
                Couldn&apos;t check this against Profit &amp; loss just now, so the shop total here is the batches less general
                expenses. Reload to try again.
              </p>
            )}
          </section>

          <section className="stack stack-3" aria-labelledby="run-t">
            <h2 className="eyebrow" id="run-t">
              Running net profit by batch · oldest first
            </h2>
            <div className="table-wrap fin-run">
              <table className="table table--stack" role="table">
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader" scope="col">
                      Batch
                    </th>
                    <th role="columnheader" scope="col" className="num">
                      Sold
                    </th>
                    <th role="columnheader" scope="col" className="num">
                      Net sales
                    </th>
                    <th role="columnheader" scope="col" className="num">
                      Net profit so far
                    </th>
                    <th role="columnheader" scope="col" className="num">
                      {ownerLabel}
                    </th>
                    <th role="columnheader" scope="col" className="num">
                      {managerLabel}
                    </th>
                    <th role="columnheader" scope="col" className="num">
                      Running net profit
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {ledger.map(({ batch, since, st, share, running: total }) => (
                    <tr key={batch.id ?? "before"} role="row">
                      <td role="cell" data-label="" className="cell-primary">
                        <a href={`#${anchor(batch.id)}`}>
                          {batchTitle(batch)}
                          {batch.supplier && ` · ${batch.supplier}`}
                        </a>
                        <span className="t-caption muted pnl-when">
                          {batch.received_on
                            ? formatManilaDate(batch.received_on)
                            : batch.id
                              ? `on the way, ordered ${formatManilaDate(since)}`
                              : `from ${formatManilaDate(since)}`}
                        </span>
                      </td>
                      <td role="cell" data-label="Sold" className="num">
                        {st.sold} / {st.received}
                      </td>
                      <td role="cell" data-label="Net sales" className="num">
                        <Money cents={st.net} />
                      </td>
                      <td role="cell" data-label="Net profit so far" className="num">
                        <Amount cents={st.netProfit} />
                      </td>
                      <td role="cell" data-label={ownerLabel} className="num">
                        <Amount cents={share.owner} />
                      </td>
                      <td role="cell" data-label={managerLabel} className="num">
                        <Amount cents={share.manager} />
                      </td>
                      <td role="cell" data-label="Running net profit" className="num">
                        <Amount cents={total} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot role="rowgroup">
                  <tr role="row">
                    <td role="cell" colSpan={6}>
                      General expenses (not in a batch)
                    </td>
                    <td role="cell" className="num">
                      <Amount cents={-generalTotal} />
                    </td>
                  </tr>
                  {other !== 0 && (
                    <tr role="row">
                      <td role="cell" colSpan={6}>
                        Not in any batch
                        <span className="fin-hint">sales of removed products or of pieces sold beyond the count, and rounding</span>
                      </td>
                      <td role="cell" className="num">
                        <Amount cents={other} />
                      </td>
                    </tr>
                  )}
                  <tr role="row">
                    <td role="cell" colSpan={6}>
                      Shop net profit so far
                    </td>
                    <td role="cell" className="num">
                      <Amount cents={shopNet} />
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <p className="t-sm muted">
              Tap a batch for every line behind its number. Owner and manager are their shares of each batch&apos;s net
              profit so far, before general expenses. A guide, not a payout: what can be paid out is on Overview → Safe to
              distribute.
            </p>
          </section>

          <section className="card stack" aria-labelledby="pnl-exp-t">
            <div className="card__head">
              <h2 className="card__title" id="pnl-exp-t">
                General expenses
              </h2>
              <Link className="text-btn" href="/restock/expenses">
                See all
              </Link>
            </div>
            <dl className="cost-list pnl">
              {general.map((e) => (
                <Line
                  key={e.id}
                  label={CATEGORY[e.category] ?? e.category}
                  hint={`${formatManilaDate(e.spent_on)}${e.note ? ` · ${e.note}` : ""}`}
                  cents={e.amount_cents}
                  sub
                />
              ))}
              <Line label="General expenses (not in a batch)" cents={generalTotal} out total />
            </dl>
            <p className="t-sm muted">
              Charge an expense to a batch (it shows as its own line in that batch below) or to the whole shop (it comes off
              the shop total above, before the split).
            </p>
            <ExpenseForm
              batches={list
                .filter((b) => b.batch.id !== null)
                .map((b) => ({
                  id: b.batch.id as string,
                  label: `${batchTitle(b.batch)}${b.batch.supplier ? ` · ${b.batch.supplier}` : ""}`,
                }))}
              returnTo="/sales/pnl?view=batches"
              today={today}
              earliest={addDays(today, -400)}
            />
          </section>

          {[...ledger].reverse().map(({ batch, since, st }) => {
            const title = batchTitle(batch);
            return (
              <details key={batch.id ?? "before"} className="cat fin-batch" id={anchor(batch.id)} open={st.left > 0 || batch.id === newest}>
                <summary className="cat__head">
                  <span className="cat__main">
                    <span className="cat__name">
                      {title}
                      {batch.supplier && ` · ${batch.supplier}`}
                    </span>
                    <span className="cat__meta">
                      {batch.received_on
                        ? `Arrived ${formatManilaDate(batch.received_on)}`
                        : batch.id
                          ? `On the way, ordered ${formatManilaDate(since)}`
                          : `From ${formatManilaDate(since)}`}{" "}
                      ·{" "}
                      {st.sold} of {st.received} pcs sold
                    </span>
                  </span>
                  <span className="fin-batch__net">
                    <Amount cents={st.netProfit} />
                  </span>
                  <Icon name="chevron-down" className="cat__chevron" />
                </summary>
                <div className="stack fin-batch__body">
                  <BatchStatementLines batch={batch} st={st} taxRateBp={taxRateBp} ordered={orderedPcs.get(batch.id ?? "")} />
                  <div className="pnl-split">
                    <h3 className="eyebrow">
                      Split · owner {shareLabel(split.owner, parts)}, manager {shareLabel(split.manager, parts)}
                    </h3>
                    <BatchSplit st={st} split={split} />
                  </div>
                  <Link className="text-btn" href={`/restock/batches/${batch.id ?? "before"}${batch.id ? "#pnl" : ""}`}>
                    Open batch
                  </Link>
                </div>
              </details>
            );
          })}
        </>
      )}
    </>
  );
}
