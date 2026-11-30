"use client";
// Put inside a sideways-scrolling chip row (.filter-row): on load it scrolls the row so the current chip
// (aria-current) is on screen. Only the row moves, never the page.
import { useEffect, useRef } from "react";

export function ScrollToCurrent() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const row = ref.current?.parentElement;
    const chip = row?.querySelector<HTMLElement>("[aria-current]");
    if (!row || !chip) return;
    const r = row.getBoundingClientRect();
    const c = chip.getBoundingClientRect();
    if (c.left >= r.left && c.right <= r.right) return;
    row.scrollLeft += c.left - r.left - (r.width - c.width) / 2;
  }, []);
  return <span ref={ref} hidden />;
}
