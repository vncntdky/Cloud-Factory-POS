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
