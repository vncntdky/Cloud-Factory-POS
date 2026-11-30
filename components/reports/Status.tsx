// A status chip with words, never colour alone: green "On track", amber "Watch", red "Act now". Owner: package P4.
// The status itself is worked out in SQL (the thresholds are business rules); this only shows it.
import type { ReactNode } from "react";
import { ragChipClass, ragLabel, type Rag } from "@/lib/report-status";

export function Status({ rag, children, className }: { rag: Rag; children?: ReactNode; className?: string }) {
  const words = children ?? ragLabel(rag);
  if (rag === null && children === undefined) return null;
  return <span className={`${ragChipClass(rag)}${className ? ` ${className}` : ""}`}>{words}</span>;
}
