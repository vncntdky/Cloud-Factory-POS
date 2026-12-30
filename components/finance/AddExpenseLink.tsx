// "Add expense", top right on Sales → Money and Sales → Expenses: opens the form at the top of Expenses, ready to fill in.
// With replace (on Expenses itself) the phone's Back still leaves the page, not just the form.
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { LinkPending } from "@/components/LinkPending";

export const ADD_EXPENSE_HREF = "/restock/expenses?add=1";

export function AddExpenseLink({ href = ADD_EXPENSE_HREF, replace }: { href?: string; replace?: boolean }) {
  return (
    <Link className="btn btn--primary btn--sm" href={href} replace={replace}>
      <Icon name="plus" />
      Add expense
      <LinkPending />
    </Link>
  );
}
