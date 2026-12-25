"""Reserved pieces: who may sell them to someone else, and what the negative-stock setting means for them.

Snapshot of the live shop, read-only, 25 Dec 2026 16:55 Manila. No names. Standard library only.
Run: python3 analysis/reserved-pieces.py   (it checks itself; amounts in pesos)
"""

# ───────── Records ─────────
FEES_A_PIECE = 364 / 60                    # Batch 5, the pieces on the shelf now: fees / pieces received
V2_PRICE, V2_COST = 320, 145
DEVICE_PRICE, DEVICE_COST = 350, 160       # Batch 5's cost (the product page says 165)
RESELLER_PRICE = 250                       # the one reseller order so far (12 Dec, 10 V2 pods)
LINES = {1: 149, 2: 5, 3: 3}               # completed sale lines by pieces
LAST_PIECE_LINES = 42                      # lines that sold the last piece of a flavour
SOLD_OUT = {1: (10, 10), 2: (10, 10), 3: (11, 11), 4: (11, 11)}  # batch: (sold out, flavours and devices in it)
BUYERS, CAME_BACK, PIECES_CAME_BACK = 55, 22, 4.82               # by name, reseller left out, 59 days

# ───────── Pesos a piece ─────────
v2 = V2_PRICE - V2_COST - FEES_A_PIECE
device = DEVICE_PRICE - DEVICE_COST - FEES_A_PIECE
reseller = RESELLER_PRICE - V2_COST - FEES_A_PIECE
regular = PIECES_CAME_BACK * v2
print(f"Profit after fees: V2 pod ₱{v2:.2f}, Device ₱{device:.2f}; V2 pod to a reseller at ₱{RESELLER_PRICE} ₱{reseller:.2f}"
      f" (₱{v2 - reseller:.0f} less)")
print(f"A buyer who came back ({CAME_BACK} of {BUYERS}): {PIECES_CAME_BACK} pieces in 59 days = ₱{regular:.0f};"
      f" 1 lost in 10 broken promises = ₱{regular / 10:.0f} each")
lines, pieces = sum(LINES.values()), sum(q * n for q, n in LINES.items())
out, had = (sum(x) for x in zip(*SOLD_OUT.values()))
print(f"{lines} lines, {pieces} pieces; {LAST_PIECE_LINES} ({LAST_PIECE_LINES / lines:.0%}) sold a last piece;"
      f" Batches 1 to 4: {out} of {had} flavours and devices sold out")
assert (lines, pieces) == (157, 168) and out == had == LAST_PIECE_LINES

# ───────── Taps (counted from Register.tsx, Nav.tsx, inventory/page.tsx, Reservations.tsx) ─────────
CANCEL = ["Inventory", "Reserved filter", "product", "✕", "OK", "Sell"]
TAPS = {
    "✕ first, refused while adding": CANCEL + ["product again"],
    "✕ first, refused at Charge": ["close Checkout"] + CANCEL + ["Charge", "how they paid", "age box", "Charge"],  # + name typed
    "Sell anyway, either place": ["Sell anyway", "OK"],
}
for route, taps in TAPS.items():
    print(f"{len(taps):>3} taps: {route}")
assert [len(t) for t in TAPS.values()] == [7, 11, 2]


# ───────── The check, as drafted in 20261225020000_sale_keeps_reserved_pieces.sql ─────────
def sale(count, others, qty, on=False, protect="no"):
    """count: on the shelf in the app; others: held for other customers; on: the setting. protect, while it is on:
    'no' (advice), 'always', or 'covered' (only when the count covers what is held)."""
    free = count - others
    checked = not on or protect == "always" or (protect == "covered" and count >= others)
    if others > 0 and qty > free and checked:
        return f"{f'Only {free}' if free > 0 else 'None'} free ({others} reserved)"
    if qty > count and not on:
        return f"Only {max(count, 0)} left"
    return "sells"


CASES = [  # what happens, count, held for others, pieces
    ("Count 4, 3 held for Juan: Ana buys 4", 4, 3, 4),
    ("Count 4, 3 held for Juan: Juan picks up 3", 4, 0, 3),
    ("Not entered (0), 2 held for Juan: Ana buys 1", 0, 2, 1),
    ("Not entered (0), Juan 2 + Maria 1: Juan picks up 2", 0, 1, 2),
    ("Part entered (1 of 10), 1 held for Juan: Ana buys 1", 1, 1, 1),
    ("Count 3, Juan 3 + Maria 2 (a loss after): Juan picks up 3", 3, 2, 3),
]
print(f"\n{'':<59}{'off':<26}{'on: not protected':<20}{'on: always':<26}on: when covered")
for name, count, others, qty in CASES:
    print(f"{name:<59}{sale(count, others, qty):<26}{sale(count, others, qty, True):<20}"
          f"{sale(count, others, qty, True, 'always'):<26}{sale(count, others, qty, True, 'covered')}")
assert sale(4, 3, 4) == "Only 1 free (3 reserved)" and sale(4, 3, 1) == "sells" and sale(4, 0, 3) == "sells"
assert all(sale(c, o, q, True) == "sells" for _, c, o, q in CASES)
assert sale(0, 2, 1, True, "always") == "None free (2 reserved)" and sale(0, 1, 2, True, "always") == "None free (1 reserved)"
