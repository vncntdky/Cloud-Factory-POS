// The page the app opens on: Home for owners and managers, Sell for staff (the sign-in, the logo and the phone icon all
// come here). /?reservation=<id>, Sell's address before 25 Dec, goes on to /sell with the same reservation.
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { HomeScreen } from "@/components/home/HomeScreen";
import { SellScreen } from "@/components/register/SellScreen";
import { isManager, requireActiveStaff, requireStaff } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** The tab says which of the two it is (the profile is read once for the title, the menu and the page). */
export async function generateMetadata(): Promise<Metadata> {
  const { profile } = await requireStaff();
  return { title: isManager(profile) ? "Home" : "Sell" };
}

export default async function StartPage({ searchParams }: { searchParams: Promise<{ reservation?: string }> }) {
  const { profile } = await requireActiveStaff();
  const { reservation } = await searchParams;
  if (reservation) redirect(`/sell?reservation=${encodeURIComponent(reservation)}`);
  return isManager(profile) ? <HomeScreen /> : <SellScreen />;
}
