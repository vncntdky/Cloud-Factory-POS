# Owner's scorecard (preview)

The source of the live scorecard preview at https://claude.ai/artifact/VBxzCWUSifFRxiKYHN4gey
(a claude.ai data page; private to the owner until shared). It is a preview for the owner's approval.
Nothing in the app depends on it.

- `ops.v4.sql`, `gaps.v1.sql`: the shelf and "why the shelf was empty" queries (read-only, run as the
  owner through the Supabase connector). `queries.json` holds every dataset's query as published.
- `store/`: the documents published to the page's database (`datasets/<id>`, `dash/meta`, `dash/params`).
  The page itself is `index.html` (published as `files/index.html`).
- `tests/harness_v4.py` (18 cases) and `tests/harness_v4c.py` (31 cases, 9 of them through the app's own
  order, Arrived and payment functions): run against a throwaway local Postgres loaded with the app's
  migrations. They were written for a scratch setup, so check their connection settings before running.
- `BUILD-NOTES.md`: how it was built, the rules, the checks and their results, and what is still open.
- The cause rules are in `../empty-shelf-causes.md`, "Final rules for the scorecard".

## Status (30 Nov)

Approved by the owner on 30 Nov; round 3 is published (datasets ops v5, gaps v2, lines v2; page v7). The last
independent recheck found no must-fix in the page. These items are carried into the app build (planning engine
and reports), not fixed in the preview:

- Rules: step 0 should apply only to a batch entered before it came (order form), so a Receive-form or back-filled
  payment can't read as paid ahead (`and (a.at is null or a.at > b.created_at)`); only a batch's arrival (first
  restock) ends a stretch with that batch, not a top-up restock; profit a piece counts completed sales only;
  due_at is empty only without a batch or a delivery-clock start; the "nothing on order" money yardstick is the
  latest company-paid batch booked by the stretch's end. None changes today's records.
- Page: the supplier sentence after "Ordered late" in the same paragraph; say "the shelf is empty now" at the top
  when it is; explain why a line with under 3 flavour-days isn't ranked; the owed definition counts open sales
  too; "197% less" should read as a loss; replay pesos need finance_report with an as-of day.
- D7: offer to move payments dated the old day after "Put back on the way" or a date edit, plus the SOP line.
