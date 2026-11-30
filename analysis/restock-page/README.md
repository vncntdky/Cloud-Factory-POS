# Restock plan page (preview)

Source of the live page at https://claude.ai/artifact/PYemL49XKuxiU6GN2T57jv (a claude.ai data page, private to the
owner until shared). Nothing in the app depends on it.

- `plan.sql`: the Restock tab's reorder plan, worked out the same way as the app (`lib/restock.ts` planProduct,
  `sales_pace(28)`), read-only as the owner. On 30 Nov 17:30 it gave 383 pieces, ₱67,610, the same as the app.
- `money.sql`: the company fund, what buyers owe and the owners' reserve, from `finance_report`.
- `batch4-order.json`: the consultant's per-batch Batch 4 order (31 pieces, ₱5,639 with fees, paid on pick-up),
  from `../batch4-order-size.py`; attached to the page as a fixed file (its code is in its `meta`).
- `index.html`: the page (published as `files/index.html`); `store/`: the dataset documents.
- Owner decision (30 Nov): plan one batch at a time until Batch 7 has sold out with every order and arrival day
  recorded; then a pace-based plan. See `../MEMORY.md` and `../batch4-order-size.md`.
