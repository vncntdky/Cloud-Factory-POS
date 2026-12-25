// Home, first block: up to three things to do, Act now first, each with its status in words. The whole line opens the
// page where it is done; when there are more, the last line opens the Weekly review.
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { LinkPending } from "@/components/LinkPending";
import { Status } from "@/components/reports/Status";
import { WEEKLY_REVIEW_HREF, type ToDoRow } from "@/lib/home";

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

export function ToDoList({ rows, more }: { rows: ToDoRow[]; more: number }) {
  if (rows.length === 0)
    return (
      <p className="card home-todo-none">
        <Icon name="check" />
        Nothing to do today
      </p>
    );
  return (
    <ul className="list" role="list">
      {rows.map((t) => (
        <li key={t.key}>
          <Link className="list-row list-row--compact home-todo" href={t.href}>
            <Status rag={t.rag} />
            <span className="home-todo__text">
              <Words text={t.text} />
            </span>
            <LinkPending />
          </Link>
        </li>
      ))}
      {more > 0 && (
        <li>
          <Link className="list-row list-row--compact home-todo home-todo--more" href={WEEKLY_REVIEW_HREF}>
            <span className="home-todo__text">
              {more} more<span className="sr-only"> to do, on the Weekly review</span>
            </span>
            <LinkPending />
          </Link>
        </li>
      )}
    </ul>
  );
}
