// Report status (green / amber / red) shared by Home, Empty shelves, Risks, the Weekly review and the Next batch card.
// Owner: package P4. The thresholds are business rules and live in SQL; the app only shows them, with words.
export type Rag = "green" | "amber" | "red" | null;

export function ragLabel(rag: Rag): string | null {
  if (rag === "green") return "On track";
  if (rag === "amber") return "Watch";
  if (rag === "red") return "Act now";
  return null;
}

/** The chip modifier for a status (globals.css: chip--success / chip--warn / chip--danger). */
export function ragChipClass(rag: Rag): string {
  if (rag === "green") return "chip chip--success";
  if (rag === "amber") return "chip chip--warn";
  if (rag === "red") return "chip chip--danger";
  return "chip";
}
