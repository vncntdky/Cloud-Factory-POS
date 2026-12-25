// Sales → Reports (owners and managers): every report in one plain list, each with the question it answers. The daily
// look is Home; these are for the Monday review, the books and the charts. The Batch report is the owner's.
import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { LinkPending } from "@/components/LinkPending";
import { Main } from "@/components/Main";
import { NotAllowed } from "@/components/NotAllowed";
import { Topbar } from "@/components/Topbar";
import { SalesNav } from "@/components/sales/SalesNav";
import { requireActiveStaff } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { isReviewDay } from "@/lib/scorecard";
import { manilaToday } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Reports" };

type Row = { href: string; name: string; answers: string; due?: boolean };

export default async function ReportsPage() {
  const { profile } = await requireActiveStaff();
  if (!can(profile, "seeCosts")) return <NotAllowed title="Reports" what="This page" />;

  const groups: { id: string; title: string; rows: Row[] }[] = [
    {
      id: "week",
      title: "Every week",
      rows: [
        {
          href: "/sales/scorecard",
          name: "Weekly review",
          answers: "How did the week or month go, and what to do",
          due: isReviewDay(manilaToday()),
        },
        { href: "/sales/opportunity", name: "Empty shelves", answers: "What sold-out days cost, and why" },
        { href: "/sales/risk", name: "Risks", answers: "What could go wrong next, in pesos" },
      ],
    },
    {
      id: "books",
      title: "The books",
      rows: [
        { href: "/sales/pnl?view=pl", name: "Profit & loss", answers: "Did we make a profit?" },
        { href: "/sales/pnl?view=cash", name: "Cash flow", answers: "Where the cash went" },
        { href: "/sales/pnl?view=balance", name: "Balance", answers: "What we have and what we owe" },
        { href: "/sales/pnl?view=batches", name: "Profit by batch", answers: "What each batch earned, and the split" },
        ...(can(profile, "seeReports") ? [{ href: "/sales/report", name: "Batch report", answers: "One batch against the last" }] : []),
      ],
    },
    {
      id: "sales",
      title: "Sales",
      rows: [{ href: "/sales/dashboard", name: "Trends", answers: "Charts, best and slowest sellers, busy times" }],
    },
  ];

  return (
    <>
      <Topbar title="Reports" />
      <Main>
        <div className="stack stack-6">
          <SalesNav current="reports" />
          {groups.map((g) => (
            <section key={g.id} className="stack stack-2" aria-labelledby={`reports-${g.id}`}>
              <h2 className="eyebrow" id={`reports-${g.id}`}>
                {g.title}
              </h2>
              <ul className="list" role="list">
                {g.rows.map((r) => (
                  <li key={r.href}>
                    <Link className="list-row report-row" href={r.href}>
                      <span className="list-row__main">
                        <span className="list-row__title">
                          <span>{r.name}</span>
                          {r.due && <span className="chip chip--warn">due</span>}
                        </span>
                        <span className="list-row__meta list-row__meta--wrap">{r.answers}</span>
                      </span>
                      <Icon name="chevron-right" size={20} />
                      <LinkPending />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </Main>
    </>
  );
}
