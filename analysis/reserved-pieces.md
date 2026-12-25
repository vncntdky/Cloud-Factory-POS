# Reserved pieces: who may sell them to someone else

Friday 25 Dec 2026, 16:55 Manila. Read-only from the live shop, no names. Numbers: `python3 analysis/reserved-pieces.py`.
**Decided the same day, and the owner chose differently on both:**

- **Owner and manager can Sell anyway.** Built the way the note under section 1 asks: Checkout first shows whose
  reservation gives up how many pieces, its hold date and its note. The same tap takes them off it, and one with nothing
  left is cancelled, not sold. Only as many as the sale needs, so the rest of a reservation stays.
- **Reserved pieces are always protected,** also while the setting is on. A flavour that isn't counted in yet and has
  reserved pieces sells to others once its count is in (or with Sell anyway).

The advice below is as it was given, before the decision.

## Answer

1. **Nobody gets a "Sell anyway" button, the owner and manager included.** To sell a reserved piece to someone else,
   cancel the reservation first (✕ next to the name on the product page), then sell. The piece earns the same ₱169
   either way, so a button would save taps, not make money.
2. **While "Let the register sell more than the stock count" is on, reserved pieces aren't protected either.** On means
   one thing: the count can't be trusted yet. Leave it off, as it is now, and say this in its hint.

Neither needs more building: the draft check already works this way. **No reservation has been made yet** (0 since 9 Nov),
so the data can't say how often this will come up. The pesos below are for one piece or one buyer, never a month.

## 1. Who may sell reserved pieces to someone else

| | ✕ first, then sell (advice) | "Sell anyway" for owner and manager |
|---|---|---|
| Extra profit on the piece | ₱0 | ₱0 |
| Taps when refused while adding | 7 | 2 |
| Taps when refused at Charge | 11, and type the buyer's name again | 2 |
| To take only 1 of Juan's 3 | ✕, sell 1, then reserve 2 for him again: about 5 more taps, and typing his name | The same 2, if built to take only some |
| What you see before you break the promise | Name, note (a deposit?), hold date | Nothing, unless that is built too |
| To build | Nothing | The button in 3 places (adding, + / −, Charge), and a rule for whose pieces to take |

- **It earns nothing extra.** Everything in Batches 1 to 4 sold out (42 of 42 flavours and devices). A held piece sells
  anyway: to Juan or, after ✕, to the next buyer, at the same price.
- **It earns less on a reseller order.** At 12 Dec's ₱250, a reserved pod makes ₱99 instead of ₱169: ₱70 less.
- **It can lose a regular.** 22 of 55 buyers came back. They bought 4.8 pieces each on average in two months, about ₱800
  of profit. If 1 broken promise in 10 loses one (an example, not a measurement), each costs about ₱80.
- **It controls nobody.** Only the owner and the manager have accounts. Staff, once there are any, could still tap ✕.
  Every ✕ is in the Activity log with who tapped it.

**If the owner wants the button anyway:** the same tap must cancel the promised reservation, or take those pieces off it.
It shows the name, note and hold date first, asks whose pieces when several customers hold some, and logs it as
cancelled, not sold. A reservation left open with no pieces behind it is the bug being fixed.

**What would change my mind:** 3 or more reservations in a month cancelled to sell the pieces to someone else that day.
Then build one step for everyone who may tap ✕: "Cancel this reservation and sell", for all of its pieces or only some.
When the first staff account opens, also decide whether staff may ✕ a reservation with a deposit.

## 2. What the setting means for reserved pieces

| While it is on | Not protected (advice) | Still protected |
|---|---|---|
| Stock not entered: count 0, 10 on the shelf, 2 held for Juan. Ana buys 1 | Sells | Refused, "None free (2 reserved)". Not true, and ₱169 lost if she leaves |
| The same, and Maria holds 1 too. Juan picks up his 2 | Sells | Refused, though they are his |
| Count 4, 3 held for Juan. Ana buys all 4 | Sells: Juan's pieces are gone | Refused, rightly |
| To build | Nothing: the register and Reserve already skip their checks | Both have to change too |

- **Free to sell = the count − reserved.** When the count is wrong, so is free to sell. The app would refuse good sales
  just when the setting is there to keep them going, and only the owner or manager could fix the count.
- **It costs ₱0 today.** The setting is off, the settings were last changed on 10 Nov, and no count has ever been below 0.
  While it is on, the tag on Juan's pieces protects them (SOP 7), not the app.
- **Hint to use:** "Leave this off so mistakes in the count show up. Turn it on only while you're still entering stock:
  reserved pieces aren't protected while it's on." Say the same in SOP 17.

**What would change my mind:** it stays on for more than a week, or a reserved piece goes to someone else while it is on.
Then protect reserved pieces wherever the count covers them (4 counted, 3 held). Not now: a half-entered flavour would
still be refused wrongly, and the register and Reserve would need the same rule.

## Assumptions and thin data

- **Profit after fees:** a V2 pod ₱320 − ₱145 − ₱6.07 = ₱168.93. The Device ₱350 − ₱160 − ₱6.07 = ₱183.93.
- **Same price whoever buys,** except resellers. There has been one reseller order, so ₱250 is one example.
- **Buyers are counted by name,** so two people who share a name count as one.
- **Taps** are counted from the code, with one category showing under Reserved and the buyer not paying cash.
- **Too thin for a number:** how often reservations will be broken, or how many customers don't come.
