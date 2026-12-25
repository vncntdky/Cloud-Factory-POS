// Stock → On the shelf · Next batch · Batches: the switch at the top of these three pages, for owners and managers
// (staff see only what is on the shelf).
import { SubNav, type SubNavOption } from "@/components/sales/SubNav";

export type StockView = "shelf" | "next" | "batches";

const OPTIONS: SubNavOption<StockView>[] = [
  { id: "shelf", href: "/inventory", label: "On the shelf" },
  { id: "next", href: "/restock", label: "Next batch" },
  { id: "batches", href: "/restock?view=batches", label: "Batches" },
];

export function StockNav({ current }: { current: StockView }) {
  return <SubNav label="Stock" options={OPTIONS} current={current} />;
}
