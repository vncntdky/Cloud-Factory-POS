// Sales → Today · Money · Reports: the switch at the top of every Sales page, for owners and managers (staff have only
// today's sales). The pages behind one of them light it too: every report lights Reports, Expenses lights Money.
import { SubNav, type SubNavOption } from "@/components/sales/SubNav";

export type SalesView = "today" | "money" | "reports";

const OPTIONS: SubNavOption<SalesView>[] = [
  { id: "today", href: "/sales", label: "Today" },
  { id: "money", href: "/sales/pnl", label: "Money" },
  { id: "reports", href: "/sales/reports", label: "Reports" },
];

export function SalesNav({ current }: { current: SalesView }) {
  return <SubNav label="Sales" options={OPTIONS} current={current} />;
}
