"use server";

// Sales → Reports → Risks: the owner sets how likely a risk is at the Monday review (R3 tax, R5 supplier, R6 payout;
// the others are worked out from the records). review_risk (supabase/migrations/20261130030000_risk_report.sql)
// checks the role and the risk too; this only turns the form into its call and its plain-words errors.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireActiveStaff } from "@/lib/auth";
import { friendlyError, type DbError } from "@/lib/db-errors";
import { can } from "@/lib/permissions";
import { OWNER_SET } from "@/lib/risk";

export type RiskFormState = { error: string; field?: string } | null;

/** Save the owner's likelihood (and an optional note) for one risk, then show the register again. */
export async function reviewRisk(_prev: RiskFormState, fd: FormData): Promise<RiskFormState> {
  let staff;
  try {
    staff = await requireActiveStaff();
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Sign in again." };
  }
  if (!can(staff.profile, "reviewRisks")) return { error: "Only the owner can set how likely a risk is." };

  const id = String(fd.get("id") ?? "");
  const risk = OWNER_SET.find((r) => r === id);
  if (!risk) return { error: "This one is worked out from the records; it can't be set by hand." };

  const raw = String(fd.get("likelihood") ?? "").trim();
  const likelihood = /^\d{1,3}$/.test(raw) ? Number(raw) : NaN;
  if (!(likelihood >= 0 && likelihood <= 100)) return { error: "Pick how likely it is, from 0% to 100%.", field: "likelihood" };

  const note = String(fd.get("note") ?? "").trim().replace(/\s+/g, " ");
  if (note.length > 300) return { error: "Keep the note under 300 characters.", field: "note" };

  const { error } = await staff.supabase.rpc("review_risk", {
    p_id: risk,
    p_likelihood_pct: likelihood,
    p_note: note === "" ? null : note,
  });
  if (error) return { error: friendlyError(error as DbError) };
  revalidatePath("/sales/risk");
  redirect(`/sales/risk?reviewed=${risk}#register`);
}
