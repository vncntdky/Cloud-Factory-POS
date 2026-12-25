// Home, first block: up to three things to do, Act now first, each with its status in words. The whole line opens the
// page where it is done; when there are more, the last line ("1 more") opens the rest under it.
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { LinkPending } from "@/components/LinkPending";
import { Status } from "@/components/reports/Status";
import type { ToDoRow } from "@/lib/home";

/** "Collect ₱690: 1 sale is very late": when it needs two lines, the second starts after the colon. */
function Words({ text }: { text: string }) {
  const at = text.indexOf(": ");
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at + 1)} <span className="home-todo__then">{text.slice(at + 2)}</span>
    </>
  );
}

function Rows({ rows }: { rows: ToDoRow[] }) {
  return rows.map((t) => (
    <li key={t.key}>
      <Link className="list-row list-row--compact home-todo" href={t.href}>
        <Status rag={t.rag} />
        <span className="home-todo__text">
          <Words text={t.text} />
        </span>
        <LinkPending />
      </Link>
    </li>
  ));
}

export function ToDoList({ rows, more }: { rows: ToDoRow[]; more: ToDoRow[] }) {
  if (rows.length === 0)
    return (
      <p className="card home-todo-none">
        <Icon name="check" />
        Nothing to do today
      </p>
    );
  return (
    <ul className="list" role="list">
      <Rows rows={rows} />
      {more.length > 0 && (
        <li>
          <details className="home-more">
            <summary className="list-row list-row--compact">
              {more.length} more<span className="sr-only"> to do</span>
              <Icon name="chevron-down" />
            </summary>
            <ul role="list">
              <Rows rows={more} />
            </ul>
          </details>
        </li>
      )}
    </ul>
  );
}
