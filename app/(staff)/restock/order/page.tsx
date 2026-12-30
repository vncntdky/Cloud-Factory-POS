// Order stock (owners and managers): the batch waits as an order on the way, off the shelf, until someone taps
// Arrived on its page. Money paid now leaves the books on the order day. ?plan=1 starts each product at the Next
// batch plan (batch_plan(): the card on Stock → Next batch); ?suggested=1 at the pace-based plan's suggestion.
import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { Main } from "@/components/Main";
import { NotAllowed } from "@/components/NotAllowed";
import { Topbar } from "@/components/Topbar";
import { ReceiveForm } from "@/components/restock/ReceiveForm";
import { requireActiveStaff } from "@/lib/auth";
import { friendlyError } from "@/lib/db-errors";
import { planPrefill, prefillNote } from "@/lib/batch-plan";
import { can } from "@/lib/permissions";
import { addDays, manilaToday } from "@/lib/time";
import { loadBatchPlan, loadReorderPlan } from "../data";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Order stock" };

export default async function OrderStockPage({
  searchParams,
}: {
  searchParams: Promise<{ suggested?: string; plan?: string }>;
}) {
  const { supabase, profile } = await requireActiveStaff();
  if (!can(profile, "editStock")) return <NotAllowed title="Order stock" what="Ordering stock" />;
  const sp = await searchParams;
  const fromPlan = sp.plan === "1";
  const [{ products, error }, cats, batchPlan] = await Promise.all([
    loadReorderPlan(supabase),
    supabase.from("categories").select("id, name").eq("active", true).order("sort_order").order("name"),
    fromPlan ? loadBatchPlan(supabase) : Promise.resolve(null),
  ]);
  const categories = (cats.data ?? []) as { id: string; name: string }[];
  const today = manilaToday();
  // ?plan=1: each product starts at the plan's pieces (none when the plan didn't load: the form starts empty).
  const prefill = batchPlan?.plan ? planPrefill(batchPlan.plan) : null;
  const matched = prefill ? products.filter((p) => prefill.has(p.id)).length : 0;

  return (
    <>
      <Topbar title="Order stock" backHref="/restock" backLabel="Back to Next batch" />
      <Main hasActionbar>
        <div className="stack stack-6 narrow">
          {error ? (
            <div className="notice notice--danger" role="alert">
              <Icon name="alert" />
              <div>
                <p className="notice__title">Couldn&apos;t load products.</p>
                <p>{friendlyError(error)}</p>
              </div>
            </div>
          ) : (
            <>
              {fromPlan && batchPlan && !batchPlan.plan && (
                <div className="notice notice--danger" role="alert">
                  <Icon name="alert" />
                  <div>
                    <p className="notice__title">Couldn&apos;t load the next batch plan, so nothing is filled in.</p>
                    <p>{friendlyError(batchPlan.error)}</p>
                  </div>
                </div>
              )}
              {batchPlan?.plan && prefill && (
                <div className="notice notice--info" role="status">
                  <Icon name="info" />
                  <div>
                    <p>{prefillNote(batchPlan.plan, matched)}</p>
                  </div>
                </div>
              )}
              <p className="t-sm muted">
                Enter what you ordered from the supplier and how it was paid. It waits as an order on the way: its pieces go
                on the shelf when you tap Arrived on its page. Already here? <Link href="/restock/receive">Receive batch</Link>{" "}
                instead.
              </p>
              <ReceiveForm
                mode="order"
                isOwner={can(profile, "editSettings")}
                products={products.map((p) => ({
                  id: p.id,
                  brand: p.brand,
                  name: p.name,
                  variant: p.variant,
                  on_hand: p.on_hand,
                  cost_cents: p.cost_cents,
                  suggest: prefill ? (prefill.get(p.id) ?? 0) : p.plan.suggest,
                  on_order: p.plan.onOrder,
                  category_id: p.category_id,
                }))}
                categories={categories}
                prefill={prefill !== null || sp.suggested === "1"}
                today={today}
                earliest={addDays(today, -60)}
              />
            </>
          )}
        </div>
      </Main>
    </>
  );
}
