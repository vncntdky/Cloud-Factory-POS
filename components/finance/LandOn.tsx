"use client";

// After a save, back on the card it was made in. A server action's redirect("/sales/pnl?kept=1#next-restock") loses its
// "#next-restock" on the way to the browser (Next 15.5), so the page would open at its top with "Saved" somewhere below.
// The page knows which card shows the notice and names it here. `stamp` is new on every answer from the server, so the
// same save twice in a row lands there twice.
import { useEffect } from "react";

export function LandOn({ id, stamp }: { id: string | null; stamp: number }) {
  useEffect(() => {
    // A link that kept its "#card" (from Home, say) has been followed already.
    if (id && !window.location.hash) document.getElementById(id)?.scrollIntoView();
  }, [id, stamp]);
  return null;
}
