// The top bar of a report page (Sales → Reports → …): its name, and a back arrow to the list of reports that stays on
// screen while the page scrolls (some reports are nine phone screens long).
import { Topbar } from "@/components/Topbar";

export const REPORTS_HREF = "/sales/reports";

export function ReportTop({ title }: { title: string }) {
  return <Topbar title={title} backHref={REPORTS_HREF} backLabel="Back to Reports" />;
}
