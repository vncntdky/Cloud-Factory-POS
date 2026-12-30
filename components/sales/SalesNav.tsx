// Sales → Today · Money · Expenses · Reports: the switch at the top of every Sales page, for owners and managers (staff
// have only today's sales). Every report lights Reports.
import { SubNav, type SubNavOption } from "@/components/sales/SubNav";

export type SalesView = "today" | "money" | "expenses" | "reports";

const OPTIONS: SubNavOption<SalesView>[] = [
  { id: "today", href: "/sales", label: "Today" },
  { id: "money", href: "/sales/pnl", label: "Money" },
  { id: "expenses", href: "/restock/expenses", label: "Expenses" },
  { id: "reports", href: "/sales/reports", label: "Reports" },
];

export function SalesNav({ current }: { current: SalesView }) {
  return <SubNav label="Sales" options={OPTIONS} current={current} />;
}
