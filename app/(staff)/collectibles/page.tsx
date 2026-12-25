// Owed: who owes the shop, from sales charged as "Not paid yet". Grouped by buyer: those with a Very late sale first,
// then Late, then the oldest. Late and Very late come with each sale from collectibles(), by the rule Risks uses. Every
// active staff member sees the list and can record a payment (?q= filters by name).
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/EmptyState";
import { Icon } from "@/components/Icon";
import { Kpi, KpiGrid } from "@/components/Kpi";
import { Main } from "@/components/Main";
import { Money } from "@/components/Money";
import { Topbar } from "@/components/Topbar";
import { CollectPayment } from "@/components/collectibles/CollectPayment";
import { requireActiveStaff } from "@/lib/auth";
import { friendlyError } from "@/lib/db-errors";
import { buyerKey, saleNo } from "@/lib/format";
import { can } from "@/lib/permissions";
import { formatManilaDate, manilaToday, relativeTime } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Owed by buyers" };

type Owed = {
  id: string;
  sale_number: number;
  business_date: string;
  created_at: string;
  customer_name: string | null;
  total_cents: number;
  balance_cents: number;
  items: { name: string; quantity: number }[];
  /** Days since the sale, and how late it is (null: within the time buyers usually take). Absent before 25 Dec. */
  days?: number;
  late?: "late" | "very_late" | null;
};

type Buyer = { key: string; name: string; owed: number; sales: Owed[] };

/** Very late first, then Late, then the rest. */
const lateRank = (late: Owed["late"]) => (late === "very_late" ? 0 : late === "late" ? 1 : 2);

/** "Very late · 26 days": how late a sale is, in words. */
function LateMark({ s }: { s: Owed }) {
  if (!s.late) return null;
  return (
    <span className="owed-late">
      <span className={`chip ${s.late === "very_late" ? "chip--danger" : "chip--warn"}`}>
        {s.late === "very_late" ? "Very late" : "Late"}
      </span>
      {s.days !== undefined && <span className="t-sm muted">{s.days} days</span>}
    </span>
  );
}

export default async function OwedPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { supabase, profile } = await requireActiveStaff();
  const q = ((await searchParams).q ?? "").trim().slice(0, 80);
  const { data, error } = await supabase.rpc("collectibles");
  const rows = (data ?? []) as Owed[];
  const today = manilaToday();
  // Staff can open today's sales only; owners and managers any day.
  const canOpen = (s: Owed) => can(profile, "seeSalesHistory") || s.business_date === today;

  // Rows come oldest first, so each buyer's group (and the group order) is oldest first too.
  const byKey = new Map<string, Buyer>();
  for (const r of rows) {
    const key = buyerKey(r.customer_name) || "—";
    const b = byKey.get(key) ?? { key, name: r.customer_name?.trim() || "No name", owed: 0, sales: [] };
    b.owed += r.balance_cents;
    b.sales.push(r);
    byKey.set(key, b);
  }
  // A buyer goes by their worst mark; buyers with the same mark stay oldest first (the sort is stable).
  const rank = (b: Buyer) => Math.min(...b.sales.map((s) => lateRank(s.late)));
  const buyers = [...byKey.values()].sort((a, b) => rank(a) - rank(b));
  const needle = buyerKey(q);
  const shown = needle ? buyers.filter((b) => b.key.includes(needle)) : buyers;
  const total = buyers.reduce((n, b) => n + b.owed, 0);
  const oldest = rows[0];
  const veryLate = rows.filter((r) => r.late === "very_late");
  const late = rows.filter((r) => r.late === "late");
  const sum = (xs: Owed[]) => xs.reduce((n, x) => n + x.balance_cents, 0);
  const plural = (n: number) => `${n} ${n === 1 ? "sale" : "sales"}`;

  return (
    <>
      <Topbar title="Owed by buyers" />
      <Main>
        <div className="stack stack-6">
          {error ? (
            <div className="notice notice--danger" role="alert">
              <Icon name="alert" />
              <div>
                <p className="notice__title">Couldn&apos;t load what&apos;s owed.</p>
                <p>{friendlyError(error)}</p>
              </div>
            </div>
          ) : rows.length === 0 ? (
            <EmptyState
              title="Nobody owes the shop anything."
              text="When a sale is saved as “Not paid yet”, it waits here under the buyer's name until it's collected."
              action={
                <Link className="btn btn--primary" href="/sell">
                  Go to Sell
                </Link>
              }
            />
          ) : (
            <>
              <KpiGrid aria-label="Owed">
                <Kpi
                  variant="hero"
                  wide
                  label="Total owed"
                  value={<Money cents={total} />}
                  meta={`${buyers.length} ${buyers.length === 1 ? "buyer" : "buyers"} · ${plural(rows.length)}`}
                />
                {oldest && (
                  <Kpi
                    label="Oldest"
                    value={formatManilaDate(oldest.business_date, { weekday: false })}
                    meta={oldest.business_date === today ? "today" : relativeTime(oldest.created_at)}
                    variant={oldest.business_date < today ? "alert" : undefined}
                  />
                )}
                {(veryLate.length > 0 || late.length > 0) && (
                  <Kpi
                    label={veryLate.length > 0 ? "Very late" : "Late"}
                    value={<Money cents={sum(veryLate.length > 0 ? veryLate : late)} />}
                    meta={
                      veryLate.length > 0 && late.length > 0 ? (
                        <>
                          {plural(veryLate.length)}; <Money cents={sum(late)} /> more is late
                        </>
                      ) : (
                        `${plural(veryLate.length + late.length)}: collect first`
                      )
                    }
                    variant={veryLate.length > 0 ? "alert" : undefined}
                  />
                )}
              </KpiGrid>
              {(veryLate.length > 0 || late.length > 0) && (
                <p className="t-sm muted">
                  Late: longer than 4 in 5 past sales took to be paid. Very late: longer than 19 in 20, and at least a week after
                  Late.
                </p>
              )}

              {buyers.length > 1 && (
                <form className="search search--lg" role="search" method="get" action="/collectibles">
                  <Icon name="search" className="search__icon" />
                  <input
                    className="input"
                    type="search"
                    name="q"
                    defaultValue={q}
                    placeholder="Search a buyer"
                    aria-label="Search buyers"
                    autoComplete="off"
                    enterKeyHint="search"
                  />
                  <kbd>/</kbd>
                </form>
              )}

              {shown.length === 0 ? (
                <EmptyState
                  compact
                  title={`Nobody called “${q}” owes anything.`}
                  action={
                    <Link className="text-btn" href="/collectibles">
                      Show everyone
                    </Link>
                  }
                />
              ) : (
                shown.map((b, idx) => (
                  <section key={b.key} className="stack stack-2" aria-labelledby={`buyer-${idx}`}>
                    <div className="section-head">
                      <h2 className="t-heading" id={`buyer-${idx}`}>
                        {b.name}
                      </h2>
                      <Money cents={b.owed} owed className="section-head__amount" />
                    </div>
                    <ul className="list" role="list">
                      {b.sales.map((s) => {
                        const label = `Sale ${saleNo(s.sale_number)} · ${formatManilaDate(s.business_date)}`;
                        const title = (
                          <>
                            Sale {saleNo(s.sale_number)} · <span className="nowrap">{formatManilaDate(s.business_date)}</span>
                          </>
                        );
                        return (
                          <li key={s.id} className="list-row owed-row">
                            <span className="list-row__main">
                              <span className="list-row__title">
                                {canOpen(s) ? <Link href={`/sales/${s.id}`}>{title}</Link> : <span>{title}</span>}
                              </span>
                              <LateMark s={s} />
                              <span className="list-row__meta">
                                {s.items.map((i) => (i.quantity > 1 ? `${i.quantity}× ${i.name}` : i.name)).join(", ")}
                              </span>
                            </span>
                            <span className="list-row__trail">
                              <Money cents={s.balance_cents} owed />
                              {s.balance_cents < s.total_cents && (
                                <span className="t-caption muted">
                                  of <Money cents={s.total_cents} />
                                </span>
                              )}
                            </span>
                            <CollectPayment saleId={s.id} buyer={b.name} label={label} balanceCents={s.balance_cents} />
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ))
              )}
            </>
          )}
        </div>
      </Main>
    </>
  );
}
