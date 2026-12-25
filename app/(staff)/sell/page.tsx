// Sell (/sell): the register, for everyone. Staff also open the app on it, at / (app/(staff)/page.tsx).
// ?reservation=<id> sells a reservation (Stock → a product → Reserved → Sell).
import type { Metadata } from "next";
import { SellScreen } from "@/components/register/SellScreen";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sell" };

export default async function SellPage({ searchParams }: { searchParams: Promise<{ reservation?: string }> }) {
  const { reservation } = await searchParams;
  return <SellScreen reservationId={reservation} />;
}
