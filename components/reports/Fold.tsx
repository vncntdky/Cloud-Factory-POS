// A section of the page folded under one line (Trends: Every product; Next batch: Stock by product). What opens sits on
// the page under the line, not inside a card, so it can hold tiles, lists and tables of its own. For a few lines of
// text, the .cat fold ("How it's worked out") is enough.
import type { ReactNode } from "react";
import { Icon } from "@/components/Icon";

export function Fold({
  id,
  title,
  meta,
  open,
  children,
}: {
  id?: string;
  title: ReactNode;
  /** A small line under the title. */
  meta?: ReactNode;
  /** Start open (closed by default). */
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="fold" id={id} open={open}>
      <summary className="cat__head fold__head">
        <span className="cat__main">
          <span className="cat__name">{title}</span>
          {meta && <span className="cat__meta">{meta}</span>}
        </span>
        <Icon name="chevron-down" className="cat__chevron" />
      </summary>
      <div className="fold__body stack">{children}</div>
    </details>
  );
}
