// One line that points to another page instead of repeating it: "Profit lost to empty shelves: about ₱2,565 →
// Opportunity cost", "Top risk: … → Risk". Status in words first. Owner: package P7.
import Link from "next/link";
import { LinkPending } from "@/components/LinkPending";
import { Status } from "@/components/reports/Status";
import type { Rag } from "@/lib/report-status";

export function GoLine({ rag, text, href, label, className }: { rag: Rag; text: string; href: string; label: string; className?: string }) {
  return (
    <p className={`sc-goline${className ? ` ${className}` : ""}`}>
      {rag && <Status rag={rag} className="sc-goline__chip" />}
      <span className="sc-goline__text">
        {text}{" "}
        <Link className="sc-go" href={href}>
          {label}
          <span aria-hidden="true"> →</span>
          <LinkPending />
        </Link>
      </span>
    </p>
  );
}
