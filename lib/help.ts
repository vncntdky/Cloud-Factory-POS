// Help: the app handbook, the shop's standard operating procedures (SOPs) and how the app plans (Planning), shown on
// /help. Kept in step with the "Cloud Factory POS — Standard Operating Procedures" doc (link in CLAUDE.md; tabs SOPs,
// App handbook, Planning and risk). Change both together: `node docs/sop-doc.js` prints this file as the doc's
// markdown sections.
import type { StaffRole } from "@/lib/auth";

/** A step, optionally with sub-points. */
export type Step = string | { text: string; sub: string[] };

export type Sop = {
  no: number;
  title: string;
  who: string;
  when: string;
  /** Roles that do this task; staff only see the SOPs they do. */
  roles: StaffRole[];
  parts: { title?: string; steps: Step[] }[];
  notes?: { label: string; text: string }[];
  check: string;
};

const ALL: StaffRole[] = ["owner", "manager", "cashier"];
const MGR: StaffRole[] = ["owner", "manager"];

export const GOLDEN_RULES = [
  "Every piece that comes in is recorded in a batch. Never fix the shelf with a Count when a delivery arrived; record it as a restock in its batch.",
  "Every count and loss names the batch the pieces came from.",
  "Ring up every sale in the app at the moment it happens, even when the buyer pays later.",
  "Wrong entry? Use Fix, Edit or Void on that entry (undo for a distribution). Don't enter an opposite entry to cancel it out.",
  "Order stock in the app the day you order it, right after you send the order, and tap Arrived on it the day it comes in.",
  "Money only leaves the business four ways, each entered in the app with where it was paid from (Cash, GCash, Maya or Bank): a payment to a supplier on its batch (the day it was paid), an expense, an owner distribution (owner only), or a pay-back to the owner (owner only). Money goes from GCash, Maya or the bank into the drawer only with Move to cash. Money the owners put in is owner money (to be paid back, or kept in), never a sale.",
  "Pay the owner back first: payouts wait until Owed to the owner is ₱0. To pay out profit while still owed, the owner can mark that money Kept in instead.",
];

export const WHO_DOES_WHAT: { task: string; owner: boolean; manager: boolean; staff: boolean }[] = [
  { task: "Sell, reserve, collect what's owed", owner: true, manager: true, staff: true },
  { task: "Add or change a product photo", owner: true, manager: true, staff: true },
  { task: "Add products, change prices and costs", owner: true, manager: true, staff: false },
  { task: "Give a discount above the staff limit", owner: true, manager: true, staff: false },
  { task: "Sell at reseller prices", owner: true, manager: true, staff: false },
  { task: "Sell pieces reserved for someone else (Sell anyway)", owner: true, manager: true, staff: false },
  { task: "Order and receive stock, pay suppliers, count, record losses, fix stock", owner: true, manager: true, staff: false },
  { task: "Void a sale, see past days", owner: true, manager: true, staff: false },
  { task: "Expenses, dashboard, Finance (view)", owner: true, manager: true, staff: false },
  { task: "Set the inventory reserve for the next restock", owner: true, manager: true, staff: false },
  { task: "Move money to cash from GCash, Maya or the bank; count the register", owner: true, manager: true, staff: false },
  { task: "Scorecard, Opportunity cost, Risk (view)", owner: true, manager: true, staff: false },
  { task: "Set assumed risk likelihoods", owner: true, manager: false, staff: false },
  { task: "Count GCash, Maya and the bank", owner: true, manager: false, staff: false },
  {
    task: "Batch report, owner distributions, pay the owner back, mark owner money to be paid back or kept in, owner capital, tax rate, profit split",
    owner: true,
    manager: false,
    staff: false,
  },
  { task: "Delete test sales or products, shop settings, staff accounts", owner: true, manager: false, staff: false },
];

export const SOPS: Sop[] = [
  {
    no: 1,
    title: "Sign in and staff accounts",
    who: "Everyone. Adding and removing staff: owner.",
    when: "Start and end of every shift; when someone joins or leaves.",
    roles: ALL,
    parts: [
      {
        title: "Sign in",
        steps: [
          "Open the shop app on the shop phone or your own phone.",
          "Enter your email and password, then tap Sign in.",
          "Check your name and role at the bottom of the menu (Settings on a phone).",
          "Never sign in as someone else. Every sale, void and stock change is recorded under the person who made it.",
          "At the end of your shift on a shared phone, sign out: Settings → Sign out (on a computer, Sign out at the bottom of the menu).",
        ],
      },
      {
        title: "Add a new staff member (owner)",
        steps: [
          "The new person opens the app, taps Create a staff account on the sign-in screen, enters their name, email and a password (at least 8 characters), and taps Create account.",
          "If it says Check your email, they tap the link in that email. Until you let them in, they see “Waiting for the owner to activate your account”.",
          "Go to Settings & staff. Under Waiting for you, find them by name and email. Only let in people you know.",
          "Pick their Role (Staff, Manager or Owner), tick Can sign in, and tap Save. It applies the next time they open a page.",
        ],
      },
      {
        title: "When someone leaves (owner)",
        steps: [
          "Go to Settings & staff, untick Can sign in on their card and tap Save.",
          "Their past sales stay in the records. The shop always needs at least one active owner.",
        ],
      },
    ],
    check: "Staff do not see the Restock tab, costs, or the Dashboard and Finance tabs on Sales. If they do, their role is wrong.",
  },
  {
    no: 2,
    title: "Add or change a product",
    who: "Owner or manager. Photos: anyone. Deleting a test product: owner only.",
    when: "Before a new flavour or item is first sold, and when its price, cost or details change.",
    roles: MGR,
    parts: [
      {
        title: "Add a new product",
        steps: [
          "Go to Inventory and tap Add product.",
          "Add a photo (optional) so staff can spot it on the Sell screen.",
          "Fill in Brand, Product and Flavour / variant. Each flavour is its own product, for example Black TEO · Very Chill.",
          "Scan the box into Barcode, or leave it empty.",
          "Pick the Category, or choose + New category and type its name under New category.",
          "Enter the Selling price and the Cost per piece (what the supplier charges).",
          "Set Low-stock alert at, the number of pieces that should trigger a reorder.",
          {
            text: "Pieces on the shelf now:",
            sub: [
              "Ordering it, or arriving with a delivery? Leave it at 0, then order or receive the pieces with SOP 3.",
              "Already on the shelf? Enter the pieces and pick the Batch they came in.",
            ],
          },
          "Tap Add product. Or tap Add and enter another: the next flavour starts with the same brand, product, category, price, cost, low-stock alert and batch. Change the flavour and barcode.",
        ],
      },
      {
        title: "Add many products from a CSV file",
        steps: [
          "In Inventory, tap Import (next to Add product).",
          "Tap Download template and open it in Google Sheets or Excel. Type one row per product or flavour. Product and Selling price are needed; Category, Brand, Flavour / variant, Barcode, Cost per piece, Low-stock alert at (5 if empty) and For sale (yes if empty) are optional. Write each product the way it is in the app (Brand BLXCK Signature, Product Mango), so products already there are skipped. Type prices like 340 or 1,250.50. The two Example rows are skipped.",
          "In Excel, set the Barcode column to Text before typing barcodes (select the column, then Format Cells, Text). Otherwise Excel turns long barcodes into numbers like 4.8E+12 and drops leading zeros.",
          "Save or download the sheet as CSV, then tap Choose CSV file and pick it.",
          "Check the list. New rows will be added; Already in the app rows (same brand, product and flavour) are skipped and never changed; a Fix this row says what to fix. Fix those rows in the sheet and choose the file again: nothing is added until every row is right.",
          "Tap Add (it shows how many). They start with 0 pieces: order or receive their stock with SOP 3, and add photos on each product's page.",
        ],
      },
      {
        title: "Change a price, cost or details",
        steps: [
          "In Inventory, open the product and scroll to Product details.",
          "Change the Selling price, Cost per piece, Low-stock alert at, name, category or barcode, then tap Save changes.",
          "The new price is used from the next sale. Past sales keep the price they were sold at.",
          "A new Cost per piece is used for the next pieces received. Pieces already received keep their cost: fix those on the batch page (SOP 4).",
        ],
      },
      {
        title: "Stop selling it",
        steps: [
          "In Product details, untick For sale and tap Save changes.",
          "It leaves the Sell screen, the reorder plan, Order stock and Receive batch. Its history and batches stay. Find it in Inventory under Not for sale.",
          "To sell it again, tick For sale and tap Save changes.",
        ],
      },
      {
        title: "Add or change the photo (anyone)",
        steps: [
          "In Inventory, open the product.",
          "Under Photo, tap Upload photo (Replace if it has one), then take or pick the picture. Tap Remove to take it off.",
        ],
      },
      {
        title: "Delete a test product (owner)",
        steps: [
          "Only for products made by mistake or for practice. For a real product, untick For sale instead.",
          "Open the product, scroll to the bottom and tap Delete product.",
          "Leave Also delete its sales unticked to keep its sales in Sales under its name. Tick it only when those were test sales too.",
          "Tap Delete product to confirm. It can't be undone: its stock history, cost and photo go, and what was paid for it leaves Finance.",
        ],
      },
    ],
    check: "The product shows in Inventory under its category with the right price and pieces. A product you stopped selling is under Not for sale, not on the Sell screen.",
  },
  {
    no: 3,
    title: "Order stock, and tap Arrived when it comes",
    who: "Owner or manager.",
    when: "The day you order from a supplier (by the Order-by day on Restock → Next batch), and the day the order comes in, before any of it is sold.",
    roles: MGR,
    parts: [
      {
        title: "Order",
        steps: [
          "Go to Restock. On Reorder, the Next batch card says what to order and by when (SOP 14). Tap Order this: each flavour starts at the card's pieces. (Order stock opens an empty order.)",
          "Enter the Supplier, Ordered on (the day you ordered, up to 60 days back) and a Note (for example the order number).",
          "For each product you ordered, enter the pieces and the cost per piece. Use the category chips or Find a product to get to it faster.",
          "A product that isn't listed: if it's new, add it first with SOP 2 (0 pieces). If it's under Not for sale in Inventory, tick For sale on its page first (SOP 2).",
          "Under Restock costs, tap Add and enter the shipping, tax, MOOE and other fees you already know. You can add the rest when it arrives.",
          "Under Payment, pick what the supplier agreed when you sent the order (SOP 14 asks to pay on pick-up in that message): Cash on pick-up if they accept it (nothing paid yet). The company fund then has the days until pick-up to collect what buyers owe: Risk → Money for the next batch shows how likely it is to be enough.",
          "If they want paying when you order: Paid in full, or Downpayment (enter the amount paid now).",
          {
            text: "Then pick Whose money paid:",
            sub: [
              "Company fund (what sales brought in): under Paid from, pick where the money left: Cash (the register), GCash, Maya or Bank.",
              "Owner's money: it is paid back to the owner before any payout (Owed to the owner on Finance). The owner sees To be paid back to the owner, ticked; untick it to keep the money in the shop. A manager leaves it as it is.",
              "Investment: kept in the shop as owner capital, never paid back.",
            ],
          },
          "Tap Save order right after you send the order to the supplier. The time you save it is the order's time (one saved on a later day counts from noon of its order day). That time decides whether an empty shelf counts as Ordered late or Supplier slower than usual (Sales → Finance → Opportunity cost).",
          "The order shows under Restock → Batches with On the way. Its pieces are not on the shelf yet and can't be sold. Next batch counts them and plans the batch after this one, so nothing is ordered twice.",
          "Right after you save the order, set the inventory reserve for the next batch (SOP 14): its Suggested on Restock → Next batch, and at least its Minimum. Go to Sales → Finance: the Inventory reserve card asks you. (If you paid part now from the company fund, the note after Save order also links there: “decide what to keep for the next restock”.)",
        ],
      },
      {
        title: "When it arrives",
        steps: [
          "Count the pieces against the supplier's receipt. Set aside damaged pieces.",
          "Open the order (Restock → Batches, or On the way on Reorder) and tap Arrived.",
          "Arrived on starts at today; change it if it came another day. Under Pieces that came, change a number if fewer came (0 if none did).",
          "Under Paid on pick-up, pick Paid the rest, Paid part (enter the amount) or Nothing now, and whose money paid (for the Company fund, also Paid from).",
          "Fund short on pick-up and the owner pays the rest? Pick Paid part with the Company fund for what the fund has. After Arrived, on the batch page tap Record a payment for the rest with Owner's money: it is to be paid back, and shows on Finance as Owed to the owner (SOP 18).",
          "Tap Put N pcs on the shelf. They sell after the older pieces of each product.",
          "Record any damaged pieces from step 1 with SOP 6, in this batch.",
          "Tapped Arrived by mistake? On the batch page, tap Not here yet? Put it back on the way (only while none of its pieces were sold, counted or reserved).",
        ],
      },
      {
        title: "Stock that is already here",
        steps: [
          "Bought and brought in the same day, without an order in the app: on Restock → Batches, tap Receive batch.",
          "Fill it in like an order, with Arrived on instead of Ordered on. Under Payment, pick Paid in full, Part paid or Not paid yet, and whose money paid (for the Company fund, also Paid from).",
          "Tap Receive batch: the pieces go on the shelf at once.",
        ],
      },
    ],
    check: "The batch page shows every product with the right pieces, and the shelf count of each product went up by that number. Paid to the supplier lists each payment with whose money it was (owner's money marked To be paid back or Kept in), and shows Paid in full once everything is paid.",
  },
  {
    no: 4,
    title: "Fix a batch entry or add a missed product",
    who: "Owner or manager.",
    when: "A batch has the wrong pieces or cost, a product was left off, shipping was missed, or its details are wrong.",
    roles: MGR,
    parts: [
      {
        title: "Wrong pieces or cost",
        steps: [
          "Go to Restock, tap Batches, and open the batch.",
          "Under By product, find the product and its line, for example “Received: 3 pcs at ₱165 each”.",
          "Tap Fix, enter the right pieces (and the cost per piece, for a Received line), then tap Save fix. Counted and Damaged / lost lines are fixed the same way. You can also tap Fix next to the change in the product's Stock history in Inventory.",
          "If the line should not exist at all (the product never came), tap Fix, then Remove it.",
          "A count or loss saved in the wrong batch: tap Fix, then Remove it, and record it again in the right batch (SOP 5 or SOP 6).",
        ],
      },
      {
        title: "A product left off the batch",
        steps: [
          "On the batch page, under By product, tap Add a product to this batch.",
          "Pick the product, enter the pieces and cost per piece, then tap Add to batch.",
        ],
      },
      {
        title: "Missed shipping, tax or MOOE",
        steps: [
          "On the batch page, in the Profit and loss card, tap Edit restock costs. Enter the Shipping, Tax, MOOE or Other amount, then tap Save costs.",
        ],
      },
      {
        title: "Payments to the supplier",
        steps: [
          "Paid the rest later (on pick-up or after)? On the batch page, under Paid to the supplier, tap Record a payment. The amount starts at what is still to pay. Enter the day it was paid, whose money paid (for the Company fund, also Paid from: Cash, GCash, Maya or Bank) and a note, then tap Save payment.",
          "Owner's money is to be paid back to the owner unless the owner unticks To be paid back to the owner. Only the owner changes that: with Edit here, or on Finance → Balance → Owner money (Mark kept in, Mark to be paid back). A manager can't change a payment to or from Investment, or from owner money kept in, either: ask the owner.",
          "Wrong amount, day, whose money or Paid from? Tap Edit next to the payment. Entered by mistake? Tap the bin next to it.",
          "The app refuses a payment above what is still to pay. If the pieces or costs were fixed after it was paid, check the payments again.",
          "If you paid on pick-up, check the payment's day after you change the batch's dates. After Arrived on a new day, or a new arrival date, the batch page asks “Paid on pick-up? Move it to …”: tap Move to … to give the payment the new day, or Keep the day.",
          "After Not here yet? Put it back on the way, payments stay on their day. If you paid on pick-up, move them when it arrives again.",
        ],
      },
      {
        title: "An order that was cancelled",
        steps: [
          "If anything was paid on it and the supplier gave it back, remove those payments first (bin next to each).",
          "On the order's page, tap Order cancelled? Remove it, then Remove Batch N.",
        ],
      },
      {
        title: "Wrong supplier, date or note",
        steps: [
          "On the batch page, tap Edit supplier, dates or note (Edit supplier, order date or note while it is on the way). Change the Supplier, Ordered on, Arrived on or Note, then tap Save changes.",
          "The arrival day can be changed any time, to any day from the day it was ordered to today. Owner: it can also be changed on the batch's report (Sales → Finance → Report): tap Change the date it arrived, pick the day, then Save changes.",
          "Paid on pick-up? After a new arrival day, check the payment's day (Payments to the supplier, above).",
        ],
      },
    ],
    check: "The batch's received pieces match the supplier's receipt, and the product's shelf count is right. Later counts stay as they were counted.",
  },
  {
    no: 5,
    title: "Shelf count",
    who: "Owner or manager.",
    when: "Once a week, and whenever the app's number looks wrong.",
    roles: MGR,
    parts: [
      {
        steps: [
          "Count the pieces on the shelf for one product, including reserved pieces set aside for customers.",
          "In Inventory, open the product.",
          "Under Change stock, tap Count.",
          "Pick the Batch these pieces are from. It starts on the batch the product last came in with.",
          "Enter the number on the shelf now and add a note if something explains the difference.",
          "Tap Save count.",
        ],
      },
    ],
    notes: [
      {
        label: "If the count is higher than the app",
        text: "Check first whether a delivery was never received. If so, record it with SOP 3 or SOP 4 instead of a count.",
      },
      {
        label: "If the count is lower than the app",
        text: "Check first for a sale not rung up or a damaged piece not recorded (SOP 6). Pieces missing in a count come off the profit at what they cost: they show as Stock count differences in Sales → Finance → Profit & loss and in the batch's Profit and loss.",
      },
      {
        label: "Entered the wrong number",
        text: "On the product page, under Stock history, tap Fix next to the count. Enter the right number and tap Save fix, or tap Remove it. The batch page has the same Fix (SOP 4).",
      },
    ],
    check: "On the shelf matches your count, and the batch page shows the line “Counted N on the shelf”.",
  },
  {
    no: 6,
    title: "Damaged or lost pieces",
    who: "Owner or manager. Staff report it to them the same day.",
    when: "A piece leaks, breaks, expires or goes missing.",
    roles: MGR,
    parts: [
      {
        steps: [
          "Set the damaged piece aside. Don't sell it and don't throw it away until it is recorded.",
          "In Inventory, open the product.",
          "Under Change stock, tap Damaged / lost.",
          "Pick the Batch the piece came from.",
          "Enter the pieces lost and a note with the reason (leaking, broken, expired, missing).",
          "Tap Save loss.",
          "If the supplier will replace it, keep the piece and the note for the claim. When the replacement arrives, open the batch page, tap Fix on its “Damaged / lost” line and lower the pieces lost (or tap Remove it if all were replaced). The shelf count goes back up and the loss leaves the profit. If you counted that product after the loss, the shelf stays as counted: count it again now (SOP 5) so the replacement pieces show.",
        ],
      },
    ],
    notes: [
      {
        label: "Entered the wrong number",
        text: "On the product page, under Stock history, tap Fix next to the loss. Enter the right number and tap Save fix, or tap Remove it. The batch page has the same Fix (SOP 4).",
      },
    ],
    check: "On the shelf dropped by the pieces lost, and the batch's pieces left dropped too. Cash doesn't change, because those pieces were already paid for. Their cost comes off the profit: it shows as Stock count differences in Sales → Finance → Profit & loss and in the batch's Profit and loss, and lowers its Net profit so far.",
  },
  {
    no: 7,
    title: "Reserve pieces for a customer",
    who: "Anyone.",
    when: "A customer asks you to hold a flavour, for example Lychee Ice, for pickup later.",
    roles: ALL,
    parts: [
      {
        title: "Reserve",
        steps: [
          "In Inventory, open the product and check Free to sell.",
          "Under Reserved, tap Reserve.",
          "Enter the Customer's name, the Pieces, and Hold until (the pickup date, optional). Add a note such as their number or a deposit.",
          "Tap Reserve. Put the pieces aside with a tag showing the customer's name.",
        ],
      },
      {
        title: "When they pick up",
        steps: [
          "On the product page, under Reserved, tap Sell next to their name. If the note says Reseller, the owner or manager does it (SOP 20). Staff: ask them.",
          "The Sell screen opens with their pieces and name in the cart. If they reserved more than one product, open each of the others and tap Sell next to their name before you charge: it all goes in one cart.",
          "Finish the sale with SOP 8. Every reservation in it closes by itself.",
        ],
      },
      {
        title: "When they don't come",
        steps: [
          "To see every reservation, go to Inventory and tap the Reserved filter. Open a product to see its reservations; one past its date shows Past hold date.",
          "After the Hold until date, call them once.",
          "If they cancel or don't answer, tap ✕ next to their name and confirm. The pieces are free to sell again.",
        ],
      },
      {
        title: "When someone else wants the reserved pieces (owner or manager)",
        steps: [
          "On Sell, tap the product. When it says how many are free to sell, tap Add anyway. (In Checkout, just use +.)",
          "Read the red note in Checkout: whose reservation gives up the pieces, how many, until when they are held, and any note, such as a deposit.",
          "If that is all right, tap Sell anyway, not Charge. The pieces come off that reservation. One with nothing left is cancelled.",
          "Tell that customer.",
        ],
      },
    ],
    notes: [
      {
        label: "They take fewer pieces",
        text: "Lower the count in the cart before you charge. The rest stays reserved for them, and the cart says how many. If they don't want the rest, tap ✕ next to their name on the product page.",
      },
      {
        label: "Always start with Sell next to their name",
        text: "Without it, the app only sells pieces that are free, and the reservation stays open. If that happened, tap ✕ next to their name.",
      },
    ],
    check: "The app won't sell reserved pieces to anyone else unless the owner or a manager taps Sell anyway, so cancel reservations that are no longer needed.",
  },
  {
    no: 8,
    title: "Make a sale",
    who: "Anyone.",
    when: "Every sale, at the counter, before the customer leaves.",
    roles: ALL,
    parts: [
      {
        steps: [
          "Check the customer's age. Ask for a valid ID unless they clearly look well over the age on the Checkout age box (25 when the minimum age is 18).",
          "On Sell, scan the barcode or tap the product to add one. Each scan adds one more. Tapping a product that's already in the cart takes it out (tap Undo to put it back).",
          "Tap Charge. Check the cart at the top of Checkout and use + / − to change how many.",
          "Add the Buyer (optional for paid sales) and any Discount in pesos off the whole sale. Staff can take off up to the limit shown under Discount; for more, an owner or manager rings up the sale on their own login.",
          {
            text: "Pick how they paid:",
            sub: [
              "Cash: enter Cash received or tap a quick amount, and give the change shown.",
              "GCash, Maya, card or bank: check the payment went through on your phone or terminal, then enter the Reference no.",
              "Not paid yet: the Buyer's name is required. Use SOP 9.",
            ],
          },
          "Tick Customer is 18 or older (the shop's minimum age).",
          "Tap Charge (or Save · owes for Not paid yet). Wait for “Sale #N done” before handing over the goods. Tap Receipt to print one, or Next sale. You can reprint it later: open the sale on Sales and tap Print receipt.",
        ],
      },
    ],
    notes: [
      {
        label: "If it says Not charged",
        text: "Read the reason. “Only N left” means the shelf count is wrong: sell what's there and ask a manager to count it (SOP 5).",
      },
      {
        label: "If it says free to sell (M reserved)",
        text: "Those pieces are held for other customers. It can also show when you tap Charge, if another phone reserved them just now. The screen then shows what is left: use − or take the product out, and tap Charge again. If this customer reserved them, start with Sell next to their name (SOP 7). Only the owner or a manager can sell them to someone else anyway (SOP 7).",
      },
      {
        label: "A reseller order",
        text: "A reseller buys at a price agreed for the order and pays at checkout. Only the owner or manager rings it up, on their own login (SOP 20). Staff: ask them.",
      },
    ],
    check: "The sale shows on Sales for today, and the product's shelf count went down.",
  },
  {
    no: 9,
    title: "Not paid yet sales and collecting payment",
    who: "Anyone. The owner or manager decides who may buy on credit.",
    when: "A trusted buyer takes goods now and pays later. Not for reseller orders: those are paid at checkout (SOP 20).",
    roles: ALL,
    parts: [
      {
        title: "Sell on credit",
        steps: [
          "Ring up the sale with SOP 8 and pick Not paid yet.",
          "Enter the Buyer's full name, spelled the same way every time. The app suggests names of people who already owe.",
          "Tap Save · owes. The pieces leave stock now; the money comes in when collected.",
        ],
      },
      {
        title: "Collect a payment",
        steps: [
          "Go to Collectibles (Owed on a phone) and find the buyer. With several buyers, use Search a buyer.",
          "Tap Collect next to the sale they are paying. A buyer with several sales has a Collect on each. You can also tap Collect on the sale's own page.",
          "Amount received starts at the full amount owed. For a part payment, change it; the rest stays owed.",
          "Under Paid with, pick how they paid. For GCash, Maya, Card or Bank transfer, enter the Reference no.",
          "Tap Record ₱X (the amount you entered).",
        ],
      },
    ],
    check: "The buyer's balance went down, and paid-in-full sales leave the list. Owner or manager: chase from the Late day (Sales → Finance → Risk → Credit; 11 days on 30 Nov). Very late (18 days on 30 Nov): no new credit for that buyer until it is paid.",
  },
  {
    no: 10,
    title: "Void or delete a sale",
    who: "Void: owner or manager. Delete: owner only.",
    when: "A sale was rung up wrong, or the customer returned the goods unopened.",
    roles: MGR,
    parts: [
      {
        title: "Void (real sales rung up wrong)",
        steps: [
          "Go to Sales, pick the day (Today, Yesterday, Last 7 days, This month, or Pick a date or range), and open the sale.",
          "Tap Void sale, enter the Reason (for example “wrong flavour”), and tap Void sale again to confirm.",
          "Give back the money the same way it was paid, then ring up the correct sale with SOP 8. A Not paid yet sale is no longer owed once voided: give back only what the buyer already paid.",
          "The pieces go back on the shelf and the sale leaves every total. A voided sale stays on record, marked voided.",
        ],
      },
      {
        title: "Delete (test sales only)",
        steps: [
          "Open the sale and tap Delete sale. Use this only for practice or test sales that never happened.",
          "The sale disappears from every report and its pieces go back on the shelf.",
        ],
      },
    ],
    check: "Never delete a real sale. If unsure, void it.",
  },
  {
    no: 11,
    title: "Record an expense",
    who: "Owner or manager.",
    when: "The day money is paid out of the business for anything other than stock.",
    roles: MGR,
    parts: [
      {
        steps: [
          "Keep the receipt or take a photo of it.",
          "Go to Restock → Expenses and tap Add expense. (Add expense is also on a batch page, where the expense goes to that batch, and on Sales → Finance → Batches.)",
          {
            text: "Pick Charge to:",
            sub: [
              "A batch: costs for that delivery, such as the salary for the weeks it sells.",
              "General: shop costs not tied to one batch, such as rent.",
            ],
          },
          "Under For, pick what it was: Salaries, Rent, Utilities, Supplies, Payment fees (GCash, Maya, card, bank), Taxes paid or Other.",
          "Enter the Amount, the Paid on date (today, or up to 400 days back) and a Note (who or what, for example “Cashier, Nov 1–15”).",
          "Under Paid from, pick where the money left: Cash (the register), GCash, Maya or Bank. Payment fees start on GCash; everything else starts on Cash.",
          "Tap Save expense. The app shows “Expense saved.”",
        ],
      },
    ],
    notes: [
      {
        label: "Not an expense",
        text: "A supplier's goods, shipping, tax and MOOE for a delivery. Enter those on the batch (SOP 3 or SOP 4).",
      },
      {
        label: "Taxes paid",
        text: "When you pay the percentage tax, record it under Taxes paid. It lowers the tax still owed, not the profit (the tax estimate already counts it).",
      },
    ],
    check: "The expense shows in the list, with “from GCash”, “from Maya” or “from the bank” when it wasn't paid from the register, and Finance → Profit & loss shows it under its category (Taxes paid show under Cash flow). Wrong amount, type, date, Paid from or note? Tap Edit on the expense. Wrong batch? Edit it on Restock → Expenses, where you can change Charge to. Entered by mistake? Tap the bin next to it.",
  },
  {
    no: 12,
    title: "End of day check",
    who: "The person closing; a manager reviews.",
    when: "At closing, every day.",
    roles: ALL,
    parts: [
      {
        steps: [
          "Go to Sales and read Money in by method for today: each way people paid, Not paid yet, and Collected on earlier unpaid sales.",
          "Count the cash drawer. Under Money in by method the app says “The cash drawer should have ₱X more than the opening float” (today's cash sales plus cash collected). The drawer should hold the opening float plus that amount, minus any cash paid out of it today.",
          "Owner or manager: enter the count on Sales → Finance → Where the money is. Tap Count the register, enter what the drawer holds and tap Save count. It says matches, short or over, and changes nothing in the records (SOP 19).",
          "Write down every peso that left the drawer today and what it was for (an expense, a supplier, a pay-back to the owner, cash taken out to keep or deposit). Give the list to a manager; they enter the expenses with SOP 11.",
          "Check GCash, Maya, card and bank against today's amounts in the app, including what was collected by each.",
          "Money taken out of GCash, Maya or the bank as cash for the drawer? A manager records Move to cash with its fee (SOP 19). Staff: tell a manager.",
          "If something doesn't match, look through today's sales for a missing or wrong entry, for example a GCash payment rung up as Cash. Staff: tell a manager before you leave. Managers: fix it with SOP 10.",
          "Make sure every piece damaged or lost today is recorded (SOP 6). Staff: tell a manager so they record it.",
          "In Inventory, tap the Reserved filter. Check anyone due to pick up today, and call anyone past their hold date (SOP 7).",
        ],
      },
    ],
    check: "The drawer and the GCash, Maya, card and bank totals match, or the difference and its reason are reported to a manager the same night.",
  },
  {
    no: 13,
    title: "Weekly review: Scorecard, Risk and Finance",
    who: "Owner and manager together. Setting how likely a risk is: owner.",
    when: "Every Monday (the same day each week).",
    roles: MGR,
    parts: [
      {
        title: "Monday: Scorecard and Risk (10 minutes)",
        steps: [
          "Open Sales → Finance → Scorecard. Pick Week, then Last. Read the Bottom line: up to three things to act on first.",
          "Open Opportunity cost, Week, Last. If the shelf was empty, read why and fix the largest reason. Each reason says what to do.",
          "Open Risk. Read the top three risks under Risks this week, and act on every one marked Act now.",
          "Owner: set how likely the three assumed risks are (R3 tax, R5 supplier can't supply, R6 a payout leaves the next order short). Under each, tap Set how likely, pick How likely this week, add a note, and tap Save likelihood. Until you do, the page says “Not reviewed this week”.",
          "First week of the month: Scorecard Month → Last. Under Cash and payouts, Cash from running the shop should be at least that month's payouts (On track). Watch means the shop's own cash didn't cover its stock, expenses and payouts (it is below ₱0, or below the payouts): the sentence under it says why (more owed by buyers: collect, SOP 9; more stock: a bigger batch was paid for; the owners paid for stock: owner money, planned). Each quarter, with the accountant: Quarter → Last (for the BIR 2551Q).",
        ],
      },
      {
        title: "Shelf, Dashboard and Finance",
        steps: [
          "Count the shelf for the products that sell most (SOP 5).",
          "Open Sales → Dashboard. Note net sales against the previous period, profit per piece, and still owed. Use the category filter to check each category.",
          "Look at Best sellers (how fast they sell, days of stock left) and Slowest movers. Plan a discount or stop reordering the slowest ones.",
          "Open Sales → Finance → Profit & loss. Read net sales, gross margin and net profit, and compare with last month (pick the month at the top).",
          "Open Cash flow. Check where the cash went: paid for stock, expenses, taxes, distributions and pay-backs to the owner.",
          {
            text: "On Overview, tap Should be in the register to go to Where the money is: the Register (what the drawer should hold), GCash, and Maya and Bank once used. Count the drawer and tap Count the register (SOP 19). If it says short or over, your count is:",
            sub: [
              "lower by cash taken out of the drawer and not recorded,",
              "lower by a payment from the drawer not recorded yet (record it on its batch, as an expense or a pay-back),",
              "higher by a starting float not recorded as owner money,",
              "off by anything recorded as Cash that was paid from GCash, Maya or Bank, or the other way round: edit its Paid from.",
            ],
          },
          "Still a difference? Look through the week's sales and expenses for a missing or wrong entry.",
          "Owner: open the GCash app, and Maya and the bank if the shop uses them. Enter the week's payments there first, then on Where the money is tap Count GCash (Count Maya, Count the bank) with what each shows (SOP 19).",
          "If Owed to the owner shows on Overview, read Can pay back now: the owner pays back first, before any payout (SOP 18).",
          "Open Balance. Total assets and Owed + owners' share must match. Check the inventory value looks right for what's on the shelf, and that Stock on the way and Owed to suppliers match your open orders (listed under Orders and suppliers).",
          "Open Batches. It always covers since opening. Read the running net profit: each batch's net profit so far, the owner's and the manager's share of it, and the running total. After general expenses it ends at Shop net profit so far, the same as Net profit on Profit & loss with Since opening picked.",
          "Tap a batch to see every line: sales, discounts, what the pieces sold cost, each expense, how much of the batch's cost is still to earn back, and its owner / manager split. The shares are a guide, not a payout: what can be paid out is Safe to distribute.",
          "Owner: open Report (after Batches, or Report on a batch's page). It compares the newest batch with the one before: net profit, how fast it sold, the day it earned back its cost, where each peso went, who still owes and how each flavour sold. Pick another batch at the top; under Compare with, pick another batch, All batches (every batch on the charts and in the statement) or Nothing.",
          "Open Collectibles and follow up on everyone who owes (SOP 9).",
          "Check that every expense for the week is entered (SOP 11).",
        ],
      },
    ],
    check: "You both agree on what to reorder (SOP 14) and whether to pay the owner back (SOP 18) or distribute profit (SOP 15), and every risk marked Act now has someone and a day to fix it.",
  },
  {
    no: 14,
    title: "Plan the next batch and set its reserve",
    who: "Owner or manager.",
    when: "At the weekly review, by the order-by day on Restock → Next batch, and right after each order is recorded.",
    roles: MGR,
    parts: [
      {
        title: "Read the Next batch card",
        steps: [
          "Open Restock → Next batch (on Reorder, it comes first). It shows the order-by day, a Minimum, a Maximum and the order we suggest. On 1 Dec (07:02) it would say “Batch 4 is on the way, due Tue 8 Dec. Order Batch 5 by Sat 5 Dec.”, with Minimum ₱4,997 (28 pcs), Suggested ₱6,071 (28 pods, 6 devices) and Maximum ₱12,811 (72 pcs). The picture is from the test shop, so its amounts differ.",
          "The chip by the order-by day rates the timing: On track (more than 3 days away), Watch (within 3 days) or Act now (passed). With a batch on the way, the card plans the one after it, and the order-by day is that batch's.",
          "Minimum: order less and the shelf is expected to run out before a batch ordered a week later arrives. Even at the Minimum it runs out about 1 time in 2.",
          "Maximum: one batch plus a spare for a slow delivery or a busy week. It lasts until the next batch, ordered at the usual gap, about 19 times in 20. More is stock for the batch after. It is not the money you have.",
          "Suggested: the most the fund pays on pick-up 4 times in 5, never more than the Maximum. The list by flavour, Order this and Copy order list use it.",
        ],
      },
      {
        title: "Decide: the status under the three amounts",
        steps: [
          "The chip in the box under the three amounts rates the Suggested against them (the order-by chip rates the timing, so the two can differ).",
          "On track (“On track: in the range” or “On track: a whole batch”): order the suggestion by the order-by day. Tap Order this.",
          "Watch (“Watch: the Minimum”): the fund pays the Minimum and no more. Order it, and collect what's owed before the next order.",
          {
            text: "Act now (“Act now: below the Minimum”): the fund can't pay the Minimum 4 times in 5. Choose one of the two below:",
            sub: [
              "Either order the suggestion, and order the next batch by the earlier day the card shows;",
              "Or order the Minimum with owner money ready on pick-up. The card says how much covers it 4 times in 5 and 19 times in 20. Tap Order this: the line at the top says how many pods and devices to add for the Minimum. Add them by flavour, and send the supplier those numbers (not Copy order list). Owner money is paid back to the owner before any payout (the owner can mark it kept in the shop instead): record the part the owner pays as its own payment, with Owner's money (SOP 4).",
            ],
          },
          "“Two supplier bills close together”: a batch is still on the way when this one must be ordered. Check Risk → Money before the second pick-up.",
          "Below the Minimum, the next order comes sooner. Above the Maximum, money sits in stock for the batch after.",
        ],
      },
      {
        title: "Order it",
        steps: [
          "Check the list by flavour. The fastest sellers get the most, less what is still on the shelf. Adjust for what you know (a flavour the supplier is out of, a promo coming). A product line that isn't in the batch on the shelf now, such as one you want to try, is left to you.",
          "The card counts single pieces. “About 3 of each flavour” is a guide if the supplier sells in sets.",
          "If a reseller has asked for an order, add its pieces on top, by flavour, in the message and on the order: the plan leaves reseller orders out of the pace.",
          "Tap Copy order list and paste it in your message to the supplier. Change any number in the message for what you know, ask to pay on pick-up, and send it. Then tap Order this, enter the same numbers, and save the order (SOP 3): the day you send it, at the time you send it.",
          "If you see Update low-stock alerts (with a number), tap it. It sets each selling product's low-stock alert to its reorder point, so the badge comes on at the right time.",
          "How it's worked out, at the bottom of the card, shows the pace, the delivery days, how the Minimum and the Maximum are worked out, and the money on pick-up (Help → Planning). The old pace-based plan is folded under Pace-based plan (used after Batch 7 has sold out): it is not used yet.",
        ],
      },
      {
        title: "Set the next batch's reserve right after the order",
        steps: [
          "As soon as the order is recorded, set the inventory reserve to the next batch's suggestion, and at least its Minimum. Saving an order the company fund pays for (now or on pick-up) uses up the reserve, and Finance asks again. So does an order paid with owner money to be paid back. Answer it that day, before any payout or pay-back to the owner: a payout made first can leave the next order short, and a pay-back waits for the reserve.",
          "Go to Sales → Finance. On the Overview, find the Inventory reserve card. If it isn't asking you, tap Change the amount.",
          "Keep the next batch's Suggested, at least its Minimum. The card shows both, from Restock → Next batch (it now plans the batch after the one you ordered), and the amount starts there: the first quick amount, “Batch N Suggested” (or “Batch N Minimum” when the fund pays less than the Minimum). On 1 Dec (07:02), after Batch 4: “Batch 5: Suggested ₱6,071, at least ₱4,997.” The other quick amounts (Same as Batch N, All spare cash, Nothing) are there too.",
          "Read the line under the amount (“Leaves ₱X of spare cash”, or how much more than the spare cash it is), add a note (for example “Batch 5”), and tap Keep this amount.",
        ],
      },
    ],
    check: "The order is recorded by its order-by day: the suggestion, or the Minimum with owner money ready. Right after it, the Inventory reserve on Finance shows the next batch's suggestion (at least its Minimum), the question is gone, and Risk → Payout shows Reserve against the next batch On track.",
  },
  {
    no: 15,
    title: "Owner distributions (owner)",
    who: "Owner only.",
    when: "After the weekly or monthly review, once the inventory reserve is set and nothing is owed to the owner.",
    roles: ["owner"],
    parts: [
      {
        steps: [
          "Make sure the expenses are entered (SOP 11) and the inventory reserve is set (SOP 14).",
          "If Owed to the owner shows on Finance → Overview, pay the owner back first (SOP 18). Nothing is safe to distribute until it is ₱0. To pay out profit while still owed, mark that owner money Kept in instead (Finance → Balance → Owner money, SOP 16).",
          "Go to Sales → Finance and read Safe to distribute. It is the lower of profit kept in the business and spare cash (cash minus the tax reserve, what is still owed to suppliers, the inventory reserve and what is owed to the owner), and ₱0 while anything is owed to the owner.",
          "Open Risk → Payout and read Suggested payout. Pay out no more than Suggested payout: the app allows up to Safe to distribute, but the next order may need the difference (Hold for the next batch).",
          "Tap Record distribution (on the Overview). The amount starts at the full safe amount: change it to the suggested payout or less. The app refuses more than Safe to distribute. Under Paid from, pick where the money leaves: Cash (the register), GCash, Maya or Bank.",
          "Check the shares shown under the amount: “Owner gets ₱X, manager ₱Y”. They follow the profit split in Finance settings (SOP 16).",
          "Add a note (for example “Batch 1 profit, week of 10 Nov”), then tap Distribute ₱X. It is dated today (change the date with Edit, step 9).",
          "Pay out the shares from the place you picked under Paid from, the same day.",
          "Wrong amount, date, Paid from or note? Tap Edit next to it in the Distributed list. Entered by mistake? Tap undo.",
        ],
      },
    ],
    check: "The distribution shows in the Distributed list, and Closing cash went down by it. Distributions are profit only. Owner money comes back only as a pay-back (SOP 18).",
  },
  {
    no: 16,
    title: "Owner money, tax rate and profit split (owner)",
    who: "Owner only.",
    when: "When the owners put money into the business or pay for stock; when the tax setup is confirmed; when the owners agree a new profit split.",
    roles: ["owner"],
    parts: [
      {
        title: "Money put in",
        steps: [
          "Go to Sales → Finance → Balance.",
          "Tap Record capital put in, enter the Amount put in, the Date and a Note.",
          "Under Put into, pick where the money went: Cash (the register), GCash, Maya or Bank.",
          "To be paid back to the owner starts ticked: the shop pays it back before any profit payout (Owed to the owner). Untick it to keep the money in the shop as owner capital.",
          "Tap Save capital. To correct one later, tap Edit next to it. Entered by mistake? Tap the bin next to it.",
          "Never ring it up as a sale or enter it as anything else: owner money is not sales and not profit.",
        ],
      },
      {
        title: "Stock the owners paid for",
        steps: [
          "When ordering or receiving stock paid with the owner's own money or an investment, pick Owner's money or Investment under Whose money paid (SOP 3). The same for a payment recorded later (SOP 4).",
          "Owner's money is to be paid back unless you untick To be paid back to the owner. Investment is always kept in the shop.",
          "Each one shows on Finance → Balance → Owner money, with its batch: To be paid back (counted in Owed to the owner) or Kept in (owner capital).",
          "Picked the wrong source? Open the batch page and, under Paid to the supplier, tap Edit next to the payment and pick the right one.",
        ],
      },
      {
        title: "To be paid back or kept in: change the mark",
        steps: [
          "On Finance → Balance → Owner money, tap Mark kept in or Mark to be paid back next to the entry. Only the owner sees these.",
          "The mark applies from the day the money was put in, so Balance for earlier days changes with it.",
          "If that money was already paid back, marking it kept in is refused (“That would pay the owner back more than the owner lent …”): undo or change the pay-back first (SOP 18).",
        ],
      },
      {
        title: "Tax rate",
        steps: [
          "Go to Sales → Finance. At the bottom of the Overview, Finance settings shows the rate in use next to Percentage tax on net sales. Tap Change tax rate. (It is also on Profit & loss.)",
          "Enter the percentage tax your accountant confirms (3% for most shops that aren't VAT-registered; 0 for no estimate), then tap Save rate.",
          "At 0% there is no tax estimate and no tax reserve, so more shows as Safe to distribute. Set the rate your accountant confirms before you distribute.",
        ],
      },
      {
        title: "Profit split",
        steps: [
          "Go to Sales → Finance. At the bottom of the Overview, under Finance settings, tap Change split. (Change split is also on Finance → Batches and on a batch page.)",
          "Enter Owner parts and Manager parts in whole numbers: 2 and 1 = owner two thirds, manager one third; 1 and 1 = half each.",
          "Tap Save split. The app shows “Profit split saved.”",
          "New distributions and every batch's owner and manager shares use the new split at once. Distributions already recorded keep their old shares; if you edit one, it is split again with the new split.",
        ],
      },
    ],
    check: "On Balance, Total assets and Owed + owners' share still match, and Owner money shows each entry as To be paid back or Kept in (Investment is kept in).",
  },
  {
    no: 17,
    title: "Shop settings (owner)",
    who: "Owner only. Everyone else sees the shop name, minimum age and staff discount limit on Settings.",
    when: "When the shop opens, and whenever the receipt details, the age rule or the staff discount limit change.",
    roles: ["owner"],
    parts: [
      {
        steps: [
          "Go to Settings & staff. Under Shop, set the Shop name, Address on receipts and Receipt message. They print on every receipt.",
          "Minimum age: the age the cashier confirms on every sale (18 to 30; the Philippines' Vape Law sets 18).",
          "Staff discount limit: the most Staff can take off one sale, in pesos (0 = no discounts). Owners and managers have no limit.",
          "Leave “Let the register sell more than the stock count” unticked, so mistakes in the count show up. Tick it only while you're still entering stock, then untick it. Reserved pieces stay protected even while it's ticked.",
          "Tap Save settings.",
        ],
      },
    ],
    check: "“Settings saved.” shows under Shop, and the next sale's age box shows the new minimum age.",
  },
  {
    no: 18,
    title: "Pay the owner back (owner)",
    who: "Owner only. Managers see Owed to the owner on Finance but can't record a pay-back.",
    when: "When Owed to the owner shows an amount and Can pay back now is above ₱0: before any payout, and before recording the next order (after that, Finance holds the next reserve too).",
    roles: ["owner"],
    parts: [
      {
        title: "Pay back",
        steps: [
          "If Finance asks for the inventory reserve, set it first (SOP 14). Can pay back now stays ₱0 until it is set.",
          "Go to Sales → Finance. On the Overview, the Owed to the owner card shows Owed to the owner, Cash after tax, suppliers and the reserve, and Can pay back now (the lower of the two).",
          "Tap Pay back. Enter the Amount to pay back (it starts at Can pay back now; the app refuses more), Paid on (today, or up to 7 days back) and Paid from (Cash, GCash, Maya or Bank). Add a note, for example “Back for the Batch 4 pick-up”.",
          "Tap Pay back ₱X. The app shows “Pay-back recorded.”",
          "Hand over the money the same day, from the place you picked.",
        ],
      },
      {
        title: "A wrong pay-back",
        steps: [
          "Under Paid back on the same card, tap Edit next to it to change the amount, the day (up to 400 days back), Paid from or the note.",
          "Entered by mistake? Tap undo next to it. That money is owed to the owner again.",
        ],
      },
    ],
    notes: [
      {
        label: "Not an expense, not a payout",
        text: "A pay-back lowers cash and Owed to the owner. It doesn't change profit and isn't split with the manager. No interest is added.",
      },
      {
        label: "Can pay back now is ₱0",
        text: "Either Finance is asking for the next inventory reserve (set it, SOP 14), or no cash is left after tax, what is owed to suppliers and the reserve (collect what's owed, SOP 9). The card says which.",
      },
      {
        label: "Pay out profit while still owed",
        text: "Payouts wait until Owed to the owner is ₱0. To pay out profit first, mark that owner money Kept in instead (Finance → Balance → Owner money, SOP 16).",
      },
    ],
    check: "Owed to the owner went down by the amount, the pay-back is listed under Paid back, and Closing cash went down by it. Safe to distribute stays ₱0 until Owed to the owner is ₱0.",
  },
  {
    no: 19,
    title: "Money outside the drawer: move to cash and count",
    who: "Owner or manager. Counting GCash, Maya and the bank: owner only. Staff tell a manager when money is taken out as cash.",
    when: "When money is taken out of GCash, Maya or the bank as cash for the drawer; the register at closing, or at least at the weekly review; GCash, Maya and the bank once a week.",
    roles: MGR,
    parts: [
      {
        title: "Read Where the money is",
        steps: [
          "Go to Sales → Finance. On the Overview, Where the money is shows the Register (what the drawer should hold), GCash, and Maya and Bank once used (Bank includes card payments).",
          "Each place outside the drawer = its last count, plus what came in there since, minus what was paid from it or moved to cash since. The Register is the rest of the cash.",
          "All money is the same as Closing cash.",
        ],
      },
      {
        title: "Move to cash",
        steps: [
          "Took money out of GCash, Maya or the bank as cash for the drawer (a partner outlet, an ATM, or a swap with the owner's own cash)? On Where the money is, tap Move to cash.",
          "Pick From, then enter the Amount moved to cash and the Fee: GCash charges 2% at partner outlets (₱13.80 on ₱690); ₱0 for a swap with the owner's own cash or a free bank withdrawal.",
          "Set Moved on (today, or up to 7 days back) and a note, then tap Move ₱X to cash.",
          "The place goes down by the amount and the fee; the register goes up by the amount. The fee is a Payment fees expense paid from that place.",
          "Wrong? Under Recent moves and counts, tap undo next to it (its fee goes too), then record it again.",
        ],
      },
      {
        title: "Count the register",
        steps: [
          "Enter the day's sales and payments first. Then count the drawer.",
          "Tap Count the register, enter what the drawer holds under Counted in the drawer, and tap Save count.",
          "It says matches, short or over. A register count changes nothing in the records: if it's off, find the reason (the notes under the card, SOP 13) and record what is missing.",
        ],
      },
      {
        title: "Count GCash, Maya and the bank (owner)",
        steps: [
          "Enter the day's GCash, Maya and bank payments first (sales, collections, and anything paid from there), then count.",
          "Open the GCash app (or Maya, or the bank). On Where the money is, tap Count GCash (Count Maya, Count the bank), enter what it shows and tap Save count.",
          "The count sets what that place holds from now on. The first count of a place is its opening count.",
          "Short? If a fee or payment came out of it, record it (Expenses or its batch, Paid from that place). If money was taken out as cash, record Move to cash. Over (shown as Watch): a payment received there not entered yet?",
          "A difference the count found shows in the register's figure until the next register count. The line under Register says so.",
          "Counted wrong? Under Recent moves and counts, tap undo next to the count, then count again.",
        ],
      },
    ],
    notes: [
      {
        label: "Paid from",
        text: "Every money-out says where it came from: supplier payments from the company fund, expenses, distributions and pay-backs. Capital says where it was Put into. The app refuses a money-out of GCash, Maya or the bank above what that place holds in the records; if it really holds more, the owner counts it first.",
      },
      {
        label: "A sale voided after a count",
        text: "A GCash, Maya or bank sale made before that place was counted and voided after the count lowers the register's figure, not the place's, until the place is counted again.",
      },
    ],
    check: "Where the money is shows each count with matches, or the reason is found and recorded. All money is the same as Closing cash.",
  },
  {
    no: 20,
    title: "Sell at reseller prices",
    who: "Owner or manager. Staff can't: the switch isn't on their Checkout, and the app refuses it.",
    when: "A reseller buys to sell again, at a price you agreed for this order.",
    roles: MGR,
    parts: [
      {
        title: "Before you agree a price",
        steps: [
          "Set the price by demand, above what a piece cost. On 12 Dec a piece cost about ₱151 (TRANSPARENT V2 PODS), ₱172 (BLXCK Signature), ₱173 (Black TEO) and ₱196 (the Device), restocking fees included.",
          "Pieces from the shelf are pieces your own buyers can't buy before the next batch. For a big order, order the reseller's pieces on top of the next batch (SOP 14) and sell them when they arrive.",
          "Tell them they pay when they take the pieces: cash, GCash, Maya, card or bank transfer. A reseller order is never Not paid yet.",
        ],
      },
      {
        title: "Ring it up",
        steps: [
          "On Sell, add the products and how many, as in SOP 8. Tap Charge.",
          "Tick Reseller price. Under Reseller price each, type the price for each product. The first price you type fills the other products with the same regular price; change any that differ.",
          "Each line shows the regular price and how much off each. Check the total at the bottom before you charge.",
          "Type the reseller's name under Reseller, spelled the same way every time. A reseller sale has no discount: type the lower price instead.",
          "Take the payment and pick how they paid, as in SOP 8 (Not paid yet isn't there for a reseller). Tick the age box and tap Charge. The receipt says Reseller price.",
        ],
      },
    ],
    notes: [
      {
        label: "Where it shows",
        text: "Sales: a Reseller tag on the sale and a Reseller orders tile. Finance → Profit & loss: Reseller orders, with what they paid and the gross profit on them. The plan and Restock's stock by product leave reseller orders out of the pace, so add the pieces you expect resellers to order (SOP 14).",
      },
      {
        label: "They can't pay yet",
        text: "Don't ring it up, and keep the pieces until they pay. To hold them, reserve each flavour in the reseller's name (SOP 7). In the Note, type Reseller and the agreed price, so staff know to ask you. When they come to pay, tap Sell next to their name on each product: all the flavours go in one cart. Then tap Charge and tick Reseller price, and it is one sale.",
      },
      { label: "Wrong price", text: "Void the sale (SOP 10) and ring it up again." },
    ],
    check: "The sale is on Sales with the Reseller tag, at the prices you agreed, and paid: it isn't in Collectibles.",
  },
];

export const SCREENS: { screen: string; who: string; what: string; href: string; managers?: boolean }[] = [
  { screen: "Sell", who: "Everyone", href: "/", what: "Scan or tap products, take payment, or record a sale as Not paid yet. Owner and manager: Reseller price, paid at checkout." },
  {
    screen: "Sales",
    who: "Everyone; past days for owner and manager",
    href: "/sales",
    what: "Today's sales, money in by method (with each payment collected on an earlier Not paid yet sale: who paid, how and for which sale) and top sellers. Reseller sales are tagged Reseller, with a Reseller orders tile. Open a sale to print the receipt or collect what's owed. Owner and manager: other days, CSV export and Void sale. Owner: Delete sale.",
  },
  {
    screen: "Sales → Dashboard",
    who: "Owner, manager",
    href: "/sales/dashboard",
    managers: true,
    what: "Net sales against the previous period, profit per piece, best sellers, slowest movers and busiest times, with a category filter.",
  },
  {
    screen: "Sales → Finance",
    who: "Owner, manager",
    href: "/sales/pnl",
    managers: true,
    what: "Overview (safe to distribute, what should be in the register, where the cash went, Where the money is: the register, GCash, Maya and the bank, with Move to cash and counts; Owed to the owner with Pay back; distributions, inventory reserve, who owes, and Finance settings: the owner's tax rate and split), then Scorecard, Opportunity cost and Risk (below), Profit & loss, Cash flow, Balance with owner money (owed to the owner or kept in), stock on the way and what is owed to suppliers, and Batches: the running net profit with each batch's owner and manager share, and each batch's full statement. Owner: Report compares one batch with another, with charts by day, where each peso went, who still owes, each flavour and the two statements side by side.",
  },
  {
    screen: "Sales → Finance → Scorecard",
    who: "Owner, manager",
    href: "/sales/scorecard",
    managers: true,
    what: "The report for a week, month or quarter (This or Last) in six sections: bottom line, profit, shelf, collections (with what buyers owed in days of sales at the end of the period), cash and payouts (with Cash from running the shop: what was collected, less stock, expenses and tax), products. Each against the period before, per day open. Links to Opportunity cost and Risk.",
  },
  {
    screen: "Sales → Finance → Opportunity cost",
    who: "Owner, manager",
    href: "/sales/opportunity",
    managers: true,
    what: "What empty shelves cost in profit, and why: ordered late, supplier slower than usual, waiting for money, no order day. One line per empty stretch, other costs of money tied up, and whether the shelf is empty now. Week, Month or Quarter, This or Last.",
  },
  {
    screen: "Sales → Finance → Risk",
    who: "Owner, manager; the owner sets the assumed likelihoods",
    href: "/sales/risk",
    managers: true,
    what: "What could go wrong next, in pesos, and what to do: the risks ranked by expected loss, the money for the next batch (fund on pick-up, chance short), credit (Late, Very late), stock and the order-by day, payout (hold, suggested payout, the reserve against the next batch's range), supplier, product lines and tax. Always as of now.",
  },
  {
    screen: "Inventory",
    who: "Everyone. Anyone can reserve pieces and add a photo; stock and product changes by owner and manager",
    href: "/inventory",
    what: "Products by category with their shelf count, a Low or Out badge, and filters: For sale, Low stock, Out, Not for sale, Reserved. Owners and managers also see each cost and the stock at cost, Add product, and Import to add many products from a CSV file. A product's page holds its photo, reservations, Change stock, Product details, Stock history with Fix, and Delete product (owner).",
  },
  {
    screen: "Restock",
    who: "Owner, manager",
    href: "/restock",
    managers: true,
    what: "Reorder: Next batch: by when to order, its Minimum, Suggested and Maximum with a status in words, the list by flavour, Order this and Copy order list. Below it, each product's stock (Order now, Within a week, Enough stock), orders on the way, how many days orders took to arrive, Update low-stock alerts, and the pace-based plan for later (not used yet). Order stock, and Receive batch for stock already here. Batches: orders on the way, each delivery's sales, what customers still owe, what is still to pay suppliers, and its net profit so far with the owner and manager shares; an order's page has Arrived and its payments; a batch's page has its payments, profit and loss, restock costs, expenses, and Fix for each product line. Expenses.",
  },
  {
    screen: "Activity log",
    who: "Owner",
    href: "/activity",
    managers: true,
    what: "Every action in the app, newest first, with who did it: sales, payments collected, stock changes, batches, supplier payments, expenses, payouts, pay-backs to the owner, moves to cash, money counts, reserve, capital, products, costs, reservations, settings, staff and risk reviews. An edit shows what changed (old → new). Pick the days, the kind and the person. In the side menu on a computer; on a phone, under Settings & staff. Records from before the log started show as Recorded before the log started.",
  },
  {
    screen: "Collectibles (Owed on a phone)",
    who: "Everyone",
    href: "/collectibles",
    what: "Who still owes and how much. Collect payments here.",
  },
  {
    screen: "Settings",
    who: "Everyone; shop and staff for the owner",
    href: "/settings",
    what: "Your profile, Help & SOPs, light or dark theme and Sign out. Everyone sees the shop name, minimum age and staff discount limit. The owner changes them, the receipt details and whether the register may sell more than the stock count, and sets each staff member's role and whether they can sign in.",
  },
];

/** Annotated screenshots (public/help/*.webp, 780 × 1688). Red numbers match the steps. */
export const PICTURES: { id: string; title: string; sop: number; img: string; alt: string; managers?: boolean; steps: string[] }[] = [
  {
    id: "sell",
    title: "Sell a product",
    sop: 8,
    img: "/help/sell.webp",
    alt: "Sell screen: search, product, Charge",
    steps: [
      "Scan the barcode, or type to search.",
      "Tap the product to add it. Scan it again for another piece, or change how many in the cart. Tapping it again takes it out.",
      "Tap Charge.",
    ],
  },
  {
    id: "checkout",
    title: "Take payment",
    sop: 8,
    img: "/help/checkout.webp",
    alt: "Checkout: payment, cash received, age check, Charge",
    steps: [
      "Pick how they paid. Not paid yet needs the buyer's name.",
      "For cash, enter what they gave or tap a quick amount. Give the change shown.",
      "Check their ID, then tick the age box.",
      "Tap Charge and wait for the sale number.",
    ],
  },
  {
    id: "change-stock",
    title: "Change stock on a product",
    sop: 5,
    img: "/help/change-stock.webp",
    alt: "Change stock: kind, batch, pieces, Save",
    managers: true,
    steps: [
      "Pick Restock, Count or Damaged / lost.",
      "Pick the batch the pieces belong to.",
      "Enter the pieces. For a count, enter what's on the shelf now.",
      "Tap Save restock, Save count or Save loss.",
    ],
  },
  {
    id: "reserve",
    title: "Reserve for a customer",
    sop: 7,
    img: "/help/reserve.webp",
    alt: "Reserved card and Reserve button",
    steps: [
      "Reserved shows the pieces held and how many are free to sell.",
      "Tap Reserve, then enter the customer's name, pieces and pickup date.",
    ],
  },
  {
    id: "next-batch",
    title: "Next batch: what to order",
    sop: 14,
    img: "/help/next-batch.webp",
    alt: "Restock, Next batch card: the order-by day, Minimum, Suggested and Maximum, what to order in words, what the two limits mean",
    managers: true,
    steps: [
      "By when to order the next batch, with its timing status (On track, Watch or Act now) and when it arrives. The picture is from the test shop, so its amounts differ from your shop's.",
      "Minimum, Suggested and Maximum. The Suggested is the order.",
      "What to order, in words, with a chip that rates the Suggested against the range (here “On track: in the range”). Below the Minimum it lists two choices.",
      "What the Minimum and the Maximum mean. Under them: the pieces for each flavour, Order this (SOP 3) and Copy order list.",
    ],
  },
  {
    id: "order-details",
    title: "Order stock: the order",
    sop: 3,
    img: "/help/order-details.webp",
    alt: "Order stock: supplier, the day it was ordered",
    managers: true,
    steps: ["Enter the supplier.", "Set the day you ordered."],
  },
  {
    id: "order-pieces",
    title: "Order stock: the pieces",
    sop: 3,
    img: "/help/order-pieces.webp",
    alt: "Order stock: categories, pieces and cost, Save order",
    managers: true,
    steps: [
      "Tap a category to shorten the list.",
      "Enter the pieces ordered and the cost per piece for each product.",
      "Check the total, then tap Save order.",
    ],
  },
  {
    id: "order-payment",
    title: "Order stock: the payment",
    sop: 3,
    img: "/help/order-payment.webp",
    alt: "Order stock: paid in full, downpayment or cash on pick-up, and whose money paid",
    managers: true,
    steps: [
      "Pick how it was paid: in full, a downpayment, or cash on pick-up.",
      "Pick whose money paid: company fund (then Paid from), owner's money (to be paid back) or investment (kept in).",
    ],
  },
  {
    id: "order-arrived",
    title: "When it arrives: Arrived",
    sop: 3,
    img: "/help/order-arrived.webp",
    alt: "Arrived: the day, the pieces that came, paid on pick-up, put on the shelf",
    managers: true,
    steps: [
      "Check the day it arrived.",
      "Change a number if fewer pieces came.",
      "Pick what was paid on pick-up and whose money, then tap Put N pcs on the shelf below.",
    ],
  },
  {
    id: "batch-fix",
    title: "Fix a batch",
    sop: 4,
    img: "/help/batch-fix.webp",
    alt: "Batch page: product lines, Fix, Add a product to this batch",
    managers: true,
    steps: [
      "Each product lists what came in, plus any counts and losses.",
      "Tap Fix to correct the pieces or cost, or to remove the line.",
      "Tap Add a product to this batch for one that was left off.",
    ],
  },
  {
    id: "finance",
    title: "Finance overview",
    sop: 13,
    img: "/help/finance.webp",
    alt: "Finance overview: safe to distribute, should be in the register, net sales, gross margin, net profit, closing cash",
    managers: true,
    steps: [
      "Safe to distribute today, with the owner and manager shares.",
      "Should be in the register: the cash the drawer should hold today (Finance's cash less GCash, Maya and the bank). Tap it for Where the money is: each place, Move to cash and the counts.",
      "Net sales for the period, after discounts.",
      "Gross margin: what's left after the landed cost of the pieces sold.",
      "Net profit after expenses and the tax estimate. Tap it for the full Profit & loss.",
      "Closing cash. Tap it for the Cash flow.",
    ],
  },
  {
    id: "scorecard",
    title: "Scorecard: the week, month or quarter",
    sop: 13,
    img: "/help/scorecard.webp",
    alt: "Scorecard: period chips, bottom line, profit against the period before",
    managers: true,
    steps: [
      "Pick Week, Month or Quarter, then This or Last.",
      "Bottom line: up to three things to act on first.",
      "Profit, against the period before per day open (▲ up, ▼ down).",
    ],
  },
  {
    id: "opportunity",
    title: "Opportunity cost: what empty shelves cost",
    sop: 13,
    img: "/help/opportunity.webp",
    alt: "Opportunity cost: period chips, profit lost to empty shelves, why the shelf was empty",
    managers: true,
    steps: [
      "Pick Week, Month or Quarter, then This or Last.",
      "Profit lost to empty shelves (about). Under it, what ordering on time would have saved, and the empty days.",
      "Why the shelf was empty: each reason with its days, pesos, status and what to do.",
    ],
  },
  {
    id: "risk",
    title: "Risk: what could go wrong next",
    sop: 13,
    img: "/help/risk.webp",
    alt: "Risk: the top risk, expected loss, chance short on pick-up, risks this week",
    managers: true,
    steps: [
      "The top risk and what to do about it.",
      "Expected loss of all risks, the chance the fund is short on pick-up, what buyers owe, the suggested payout.",
      "Risks this week, ranked: how likely × how much, with the status. Owner: under the assumed ones, tap Set how likely, then Save likelihood.",
    ],
  },
  {
    id: "distribute",
    title: "Owner distributions",
    sop: 15,
    img: "/help/distribute.webp",
    alt: "Owner distributions: profit kept, cash, reserves, spare cash, safe to distribute, Record distribution",
    managers: true,
    steps: [
      "Profit kept and spare cash (cash minus the tax reserve, anything still owed to suppliers, the inventory reserve and what is owed to the owner). Safe to distribute is the lower of the two, and ₱0 while anything is owed to the owner.",
      "Owner only: tap Record distribution and enter up to the safe amount.",
    ],
  },
  {
    id: "reserve-fund",
    title: "Set the inventory reserve",
    sop: 14,
    img: "/help/reserve-fund.webp",
    alt: "Inventory reserve: quick amounts, amount, Keep this amount",
    managers: true,
    steps: [
      "The amount starts at the next batch's Suggested from Restock → Next batch (its Minimum when the fund pays less), the first quick amount. The others: the last batch's cost, all spare cash, or nothing.",
      "Or type the amount, at least the next batch's Minimum. The line under it says how much spare cash is left, or how much more than the spare cash it is.",
      "Tap Keep this amount.",
    ],
  },
  {
    id: "collect",
    title: "Collect what's owed",
    sop: 9,
    img: "/help/collect.webp",
    alt: "Collectibles: buyer and Collect",
    steps: ["Each buyer and how much they owe.", "Tap Collect, then enter the amount and how they paid."],
  },
];

export const WORDS: { word: string; meaning: string; managers?: boolean }[] = [
  { word: "Batch", meaning: "One supplier order or delivery, numbered Batch 1, 2, 3. Every piece that comes in, and every count or loss, belongs to a batch." },
  {
    word: "On the way / Arrived",
    meaning: "An order recorded in the app whose stock hasn't come yet. Its pieces aren't on the shelf and can't be sold. Tap Arrived on its page when it comes in: then they are.",
    managers: true,
  },
  { word: "On the shelf", meaning: "The pieces the app says are in the shop now. A sale lowers it; a restock raises it; a count resets it." },
  { word: "Reserved / Free to sell", meaning: "Pieces held for a named customer / pieces anyone can buy." },
  { word: "Low-stock alert at", meaning: "The shelf count that turns on the low-stock badge for a product." },
  {
    word: "First in, first out",
    meaning: "Sales are matched to a product's oldest pieces first. That's how each batch knows how much of it has sold.",
    managers: true,
  },
  {
    word: "Restock costs / Restocking fees",
    meaning: "Shipping, tax, MOOE and other fees for a delivery, on top of the goods. Entered on the batch; Finance shows them as Restocking fees. MOOE = maintenance and other operating expenses.",
    managers: true,
  },
  {
    word: "Expenses",
    meaning: "Money paid out for things other than stock: salaries, rent, utilities, supplies. Charged to a batch or to the whole shop.",
    managers: true,
  },
  { word: "Gross / Net sales", meaning: "Sales before / after discounts. Reseller sales count at what the reseller paid." },
  {
    word: "Reseller price",
    meaning: "A price the owner or manager types at Checkout for a reseller's order (SOP 20). The reseller pays at checkout, never Not paid yet. The sale is tagged Reseller and counts in sales and profit at what the reseller paid. The plan and Restock's stock by product leave it out of the pace. On the Scorecard a big reseller order reads as more pieces at a lower price a piece.",
  },
  {
    word: "Not paid yet / Still owed",
    meaning: "A sale whose buyer pays later. It counts as a sale the day it's rung up, but the money only comes in once it's collected. Collectibles shows who still owes. Finance shows it under Receivables.",
  },
  {
    word: "Company fund / Owner's money / Investment",
    meaning: "Whose money paid a supplier. Company fund = the shop's money from sales: it comes out of cash, from the place under Paid from. Owner's money is paid back to the owner before any payout (Owed to the owner), unless the owner marks it kept in. Investment is kept in the shop as owner capital. Batch 1 was paid by the owners and is kept in.",
    managers: true,
  },
  {
    word: "To be paid back / Kept in",
    meaning: "How each piece of owner money is marked. To be paid back (the default for new owner money) counts in Owed to the owner. Kept in is owner capital, not paid back. Investment is always kept in. Only the owner changes the mark (Finance → Balance → Owner money). The mark applies from the day the money was put in, so a change also changes Balance for earlier days.",
    managers: true,
  },
  {
    word: "Owed to the owner",
    meaning: "Owner money to be paid back, less what was paid back. A debt on Balance. It is paid after tax, what is owed to suppliers and the inventory reserve, and before any profit payout: payouts wait until it is ₱0. No interest.",
    managers: true,
  },
  {
    word: "Can pay back now",
    meaning: "The lower of Owed to the owner and the cash left after tax, what is owed to suppliers and the inventory reserve (Cash after tax, suppliers and the reserve). ₱0 while Finance asks for the next inventory reserve. Not limited by profit: a pay-back isn't profit.",
    managers: true,
  },
  {
    word: "Pay-back",
    meaning: "Money the shop pays back to the owner (owner only: Finance → Owed to the owner → Pay back). It lowers cash and Owed to the owner. Not an expense, not a payout, and not split with the manager.",
    managers: true,
  },
  {
    word: "Paid from / Put into",
    meaning: "The place money left: Cash (the register), GCash, Maya or Bank (bank transfers, also card payments). Every supplier payment from the company fund, expense, distribution and pay-back has one. Capital says where it was Put into. Payment fees start on GCash; everything else starts on Cash.",
    managers: true,
  },
  {
    word: "Where the money is",
    meaning: "The card on Finance → Overview: the Register (what the drawer should hold), GCash, and Maya and Bank once used. Each place outside the drawer is worked out from its own last count: plus what came in there since, minus what was paid from it or moved to cash since. All money is the same as Closing cash.",
    managers: true,
  },
  {
    word: "Move to cash",
    meaning: "Money taken out of GCash, Maya or the bank as cash for the drawer (owner, manager). The place goes down by the amount and the fee; the register goes up by the amount. The fee is a Payment fees expense paid from that place.",
    managers: true,
  },
  {
    word: "Count (register, GCash, Maya, Bank)",
    meaning: "A count of the drawer (owner, manager) only checks: it says matches, short or over and changes nothing. A count of GCash, Maya or the bank (owner) sets what that place holds from then on; the first one is its opening count. Counts are made now: enter the day's payments first, then count.",
    managers: true,
  },
  {
    word: "Downpayment / Cash on pick-up",
    meaning: "Part of an order paid when ordering, the rest when you pick it up / nothing paid until pick-up. What isn't paid yet shows as still to pay on the batch, and as Owed to suppliers in Finance.",
    managers: true,
  },
  {
    word: "Stock on the way / Owed to suppliers",
    meaning: "On Balance: orders not arrived yet, at cost / what is still to pay suppliers for orders and deliveries. Owed to suppliers is held back from Safe to distribute.",
    managers: true,
  },
  {
    word: "Accrual / Cash / Today",
    meaning: "Tags on the Finance cards. Accrual = counted when sold, paid or not (Profit & loss). Cash = counted when money moves (Cash flow, Where the cash went). Today = the position now, whatever month is picked (where the money is, owed to the owner, distributions, inventory reserve, receivables). As of a date = what the business holds on that day (Balance).",
    managers: true,
  },
  { word: "Cost of goods sold", meaning: "What the pieces sold cost, at landed cost: the goods plus their batch's shipping, tax, MOOE and other fees.", managers: true },
  { word: "Gross profit / margin", meaning: "Net sales minus cost of goods sold; the margin is that as a % of net sales.", managers: true },
  { word: "Operating expenses", meaning: "Salaries, rent, utilities, supplies, payment fees and other costs of running the shop.", managers: true },
  { word: "Percentage tax (est.)", meaning: "An estimate of the tax on net sales at the owner's rate (3% by default). Record the tax you pay under Taxes paid.", managers: true },
  {
    word: "EBITDA",
    meaning: "What lenders and investors may ask for: profit before loan interest, income tax and the wear of equipment spread over years. Here it is the same as Net profit, while the shop has no loan, no equipment and no income tax. Don't add the percentage tax back: it is a tax on sales. Net profit in the app is before income tax (none is recorded). While the tax rate is 0%, it also equals Operating profit.",
    managers: true,
  },
  {
    word: "Cash",
    meaning: "Money the business holds: the register, GCash, Maya and the bank. Collected sales and owner money put in, minus what was paid for stock from the company fund, expenses, taxes, distributions and pay-backs to the owner.",
    managers: true,
  },
  {
    word: "Cash from running the shop",
    meaning: "Money collected from buyers, less stock paid for (by the company fund or by the owners), expenses and tax paid. Owner money put in, pay-backs to the owner and payouts are left out. Scorecard → Cash and payouts: a month or quarter is On track at ₱0 or more and at least the payouts made in it, otherwise Watch; a week has no colour. (Operating cash flow, counting stock the owners paid as if the shop paid it; here also free cash flow, since the shop buys no equipment.)",
    managers: true,
  },
  {
    word: "Should be in the register",
    meaning: "The paper cash the drawer should hold today: Finance's cash minus what GCash, Maya and the bank hold. Tap it on Finance for Where the money is and how it's worked out. A drawer count is lower by cash taken out and not recorded, or by a payment from the drawer not recorded yet; higher by a float not recorded as owner money; off by anything recorded as Cash that was paid from GCash, Maya or Bank, or the other way round.",
    managers: true,
  },
  { word: "Net profit so far", meaning: "A batch's profit on the pieces sold so far: net sales, minus what those pieces cost with their share of restocking fees, minus the batch's expenses. All batches, minus general expenses, give the net profit in Profit & loss.", managers: true },
  {
    word: "Owner / Manager share (on a batch)",
    meaning: "A batch's net profit so far divided by the profit split in Finance settings, with what each share becomes when the batch sells out. It is before the shop's general expenses, so it is a guide, not a payout: what can be paid out is Safe to distribute.",
    managers: true,
  },
  { word: "Receivables", meaning: "Sales not paid yet. Shown by age: 0–7, 8–30 and over 30 days.", managers: true },
  {
    word: "Owner capital",
    meaning: "Owner money kept in the shop, and investment. Not a sale and not profit. Owner money to be paid back is Owed to the owner instead.",
    managers: true,
  },
  { word: "Profit kept", meaning: "All profit earned so far minus what's been distributed (retained earnings).", managers: true },
  { word: "Tax reserve", meaning: "Estimated tax not yet paid. Held back from distributions.", managers: true },
  {
    word: "Inventory reserve",
    meaning: "The amount you decided to keep for the next restock. The next order the company fund pays for (now or on pick-up), or owner money to be paid back pays for, comes out of it; then Finance asks again. Set it right after each order is recorded: the next batch's Suggested, at least its Minimum.",
    managers: true,
  },
  {
    word: "Safe to distribute",
    meaning: "The lower of profit kept and spare cash (cash minus the tax reserve, what is owed to suppliers, the inventory reserve and what is owed to the owner). ₱0 while anything is owed to the owner: the owner is paid back first. Only the owner records distributions, shared by the profit split in Finance settings.",
    managers: true,
  },
  {
    word: "Next batch",
    meaning: "The card at the top of Restock → Reorder: which batch to order and by when, its order range (Minimum, Suggested and Maximum) with a status in words, and how many pieces of each flavour.",
    managers: true,
  },
  {
    word: "Minimum (order range)",
    meaning: "The least to order for the next batch. Order less and the shelf is expected to run out before a batch ordered a week later arrives. Even at the Minimum it runs out about 1 time in 2.",
    managers: true,
  },
  {
    word: "Maximum (order range)",
    meaning: "One batch plus a spare for a slow delivery or a busy week: it lasts until the next batch, ordered at the usual gap, about 19 times in 20. Never more than 30 days of sales. More is stock for the batch after. It is not the money you have.",
    managers: true,
  },
  {
    word: "Suggested (order range)",
    meaning: "What the Next batch card says to order: the most the company fund pays on pick-up 4 times in 5, never more than the Maximum. Below the Minimum the card says Act now and gives two choices (SOP 14).",
    managers: true,
  },
  {
    word: "Plan one batch at a time",
    meaning: "How the app sizes the next order until Batch 7 has sold out: what one batch needs (the pace over the usual days between orders, plus buyers waiting on an empty shelf, plus a spare for a slow delivery) is the Maximum; the order is the most the fund pays on pick-up 4 times in 5, never more than the Maximum. Help → Planning explains it.",
    managers: true,
  },
  {
    word: "Order-by day",
    meaning: "The latest time to order so the next batch arrives before the shelf is empty: when the pods run out at the usual pace, minus the usual delivery days. On Next batch, Risk and the Scorecard alike, a deadline before 6 in the morning shows as the evening before. On track more than 3 days away, Watch within 3 days, Act now once it has passed (with a batch on the way, the order-by is the next batch's).",
    managers: true,
  },
  {
    word: "Opportunity cost",
    meaning: "Profit the shop could have made but didn't. Sales → Finance → Opportunity cost shows what empty shelves cost, and why, plus the cost of money tied up in what buyers owe and in stock (at 3% a month, the owners' cost of money).",
    managers: true,
  },
  {
    word: "Profit lost to empty shelves",
    meaning: "The time with nothing on the shelf × the usual pace (pieces a day on days with stock, over 90 days) × profit a piece. Shown as “about”, because some buyers only wait and buy later.",
    managers: true,
  },
  {
    word: "Ordered late",
    meaning: "The part of an empty stretch that an order placed by the Order-by day would have avoided.",
    managers: true,
  },
  {
    word: "Supplier slower than usual",
    meaning: "The part of an empty stretch when the order was in on time but hadn't arrived after the usual delivery days. An order with no time recorded counts from noon of its day.",
    managers: true,
  },
  {
    word: "Waiting for money",
    meaning: "The part of an empty stretch when the company fund couldn't pay what was due when it was due.",
    managers: true,
  },
  {
    word: "No order day",
    meaning: "The batch has no order day recorded, so ordering late and a slow delivery can't be told apart. Record every order with its day (SOP 3).",
    managers: true,
  },
  {
    word: "Thin shelf",
    meaning: "Only a few flavours left: 30% or fewer of a full shelf (the most flavours out at once in the last 90 days), but not empty. Full is 70% or more. Thin days come just before empty days. “Up to” on Opportunity cost also counts the time short of full as lost, as an upper bound.",
    managers: true,
  },
  {
    word: "Expected loss",
    meaning: "How likely a risk is × how much it would cost if it happens. Risk adds them up and ranks the risks by it.",
    managers: true,
  },
  {
    word: "Likelihood (computed, assumed)",
    meaning: "How likely a risk is. Computed ones come from the records. Assumed ones (tax due at 3%, the supplier can't supply for a week, a payout leaves the next order short) are a starting guess until the owner sets them at the Monday review.",
    managers: true,
  },
  {
    word: "Fund on pick-up (4 times in 5)",
    meaning: "What the company fund is likely to hold on the day the next batch is picked up: the fund now, plus what buyers are likely to pay by then, plus the shelf's own sales, minus running costs. “4 times in 5” is the amount it reaches in 4 cases out of 5; the Next batch's Suggested never costs more.",
    managers: true,
  },
  {
    word: "Chance short on pick-up",
    meaning: "How often the fund on pick-up day would be less than the batch's cost, from how fast buyers pay and when the batch may arrive.",
    managers: true,
  },
  {
    word: "Late / Very late",
    meaning: "What buyers owe, by how old it is, measured against how fast past buyers paid in full. Late: older than when 4 in 5 had paid (11 days on 30 Nov). Very late: older than when 19 in 20 had paid, and at least a week after Late (18 days on 30 Nov). Very late money isn't counted as coming in.",
    managers: true,
  },
  {
    word: "Owed in days of sales",
    meaning: "What buyers owe ÷ net sales a day over the last 30 days: how many days of sales are still with buyers. On track up to the usual days to collect, Watch up to 14 days, Act now over 14. Risk shows it as of now; the Scorecard at the end of each period, next to the end of the period before.",
    managers: true,
  },
  {
    word: "Hold for the next batch",
    meaning: "What to keep before any payout: the part of the next batch's cost that the money coming in by pick-up won't cover (4 times in 5), plus a month of running costs.",
    managers: true,
  },
  {
    word: "Suggested payout",
    meaning: "The most to pay out now so the next order is still covered: the fund now minus the hold, never more than Safe to distribute. Risk → Payout shows it.",
    managers: true,
  },
  { word: "Void / Delete", meaning: "Void cancels a real sale and keeps it on record. Delete removes a test sale completely (owner only)." },
  {
    word: "Fix",
    meaning: "Corrects a restock, count or loss entered by mistake, or removes it. It sits next to each line on the batch page and in the product's Stock history.",
    managers: true,
  },
];

export const PROBLEMS: { see: string; doThis: string; managers?: boolean }[] = [
  {
    see: "“Waiting for the owner” after signing up",
    doThis: "If you were asked to check your email, tap the link first. Then tell the owner: they tick Can sign in for you in Settings & staff and tap Save (SOP 1).",
  },
  { see: "No Restock tab, no costs, no Dashboard or Finance", doThis: "You're signed in as Staff. Ask the owner if your role should change." },
  {
    see: "“Only N left”, “Only N of … free to sell” or “None of … free to sell” at Sell, but the shelf has more",
    doThis: "If it says (M reserved), those pieces are held for a customer: open the product and check Reserved (SOP 7). Otherwise sell what the app allows, then a manager counts it (SOP 5) or receives the missing delivery (SOP 3).",
  },
  { see: "Wrong flavour, price or quantity rung up", doThis: "Void the sale and ring it up again (SOP 10). Staff: ask a manager." },
  {
    see: "A piece leaks, breaks, expires or goes missing",
    doThis: "Set it aside. Don't sell it or throw it away. Tell the owner or a manager the same day so they record it as Damaged / lost (SOP 6).",
  },
  { see: "A delivery's pieces or cost entered wrong", doThis: "Batch page → Fix on that line (SOP 4).", managers: true },
  { see: "A product missing from a batch", doThis: "Batch page → Add a product to this batch (SOP 4).", managers: true },
  {
    see: "A delivery came more than 60 days ago and Arrived on won't go back that far",
    doThis: "Receive the batch with today's date, then on its page tap Edit supplier, dates or note and set the real date, or change it on the batch's report (SOP 4).",
    managers: true,
  },
  { see: "Change stock asks for a batch and none fits", doThis: "Receive the delivery as a batch first, or tap Arrived on its order (SOP 3). An order still on the way can't take stock.", managers: true },
  { see: "Stock was ordered but the app shows it on the shelf", doThis: "Open its batch and tap Not here yet? Put it back on the way, then tap Arrived when it comes (SOP 3).", managers: true },
  { see: "A supplier was paid but the batch still shows money to pay", doThis: "Batch page → Paid to the supplier → Record a payment, with the day it was paid and whose money (SOP 4).", managers: true },
  {
    see: "Import says a row needs fixing, or Nothing was added",
    doThis: "Fix each row marked Fix this in your sheet, save it as CSV again and choose the file again. Nothing is added until every row is right. A barcode shown like 4.8E+12 was changed by Excel: set the Barcode column to Text and type it again (SOP 2).",
    managers: true,
  },
  {
    see: "The page reloaded mid-sale",
    doThis: "Carry on: the products in the cart stay on this phone until you charge or clear them. Enter the buyer, discount and payment again.",
  },
  {
    see: "A payment was recorded with the wrong amount or method",
    doThis: "It can't be changed in the app yet. Don't record another payment to even it out. Write down the buyer, the sale number and the right amount, and tell the owner the same day.",
  },
  {
    see: "Cash drawer doesn't match the app",
    doThis: "Check today's sales for a missed or wrong entry (for example GCash rung up as Cash), and list any cash paid out of the drawer today. Tell a manager the same night (SOP 12).",
  },
  {
    see: "Cash doesn't match Finance → Should be in the register",
    doThis: "On Where the money is, tap Count the register and enter the drawer: it says short or over. Your count is lower by cash taken out of the drawer and not recorded, or by a payment from the drawer not recorded yet (record it on its batch, as an expense or a pay-back); higher by a float not recorded as owner money; off by anything recorded as Cash that was paid from GCash, Maya or Bank, or the other way round: edit its Paid from. A GCash, Maya or bank count that found a difference is in the register's figure until the next register count (SOP 19).",
    managers: true,
  },
  {
    see: "Should be in the register is below ₱0",
    doThis: "More was recorded as paid from the register than came into it, so some payments came from GCash, Maya or the bank. Edit their Paid from: supplier payments on the batch page (SOP 4), expenses on Restock → Expenses (SOP 11).",
    managers: true,
  },
  {
    see: "Safe to distribute is ₱0",
    doThis: "Profit kept or spare cash is ₱0 or less, or the owner is owed money. Read the lines in the Owner distributions card to see which. Owed to the owner: nothing is safe to distribute until it is ₱0. Pay the owner back first (SOP 18); if Finance asks for the next reserve, set it first (SOP 14). To pay out profit while still owed, the owner marks that money Kept in (SOP 16). Otherwise collect what's owed, wait for sales, or pay what's owed to suppliers and record it (SOP 4). If the inventory reserve is more than the next batch's Suggested (and its Minimum), lower it to that (SOP 14).",
    managers: true,
  },
  {
    see: "Can pay back now is ₱0 (Finance → Owed to the owner)",
    doThis: "If Finance asks for the next inventory reserve, set it (SOP 14): a pay-back waits for it. Otherwise no cash is left after tax, what is owed to suppliers and the reserve: collect what's owed (SOP 9) and wait for sales.",
    managers: true,
  },
  {
    see: "“GCash holds only ₱X in the records” (or Maya, or the bank)",
    doThis: "The money-out is more than that place holds in the records. Check Paid from: pick the place the money really left. If GCash really holds more, a payment received there isn't entered yet: enter it, or the owner counts GCash (SOP 19).",
    managers: true,
  },
  {
    see: "“That would pay the owner back more than the owner lent by …”",
    doThis: "A pay-back is dated before the money was lent, or owner money already paid back is being marked kept in, removed or moved to a later day. Change the pay-back first (its day or amount), then try again (SOP 18).",
    managers: true,
  },
  {
    see: "“Only the owner decides whether the owner's money is paid back”",
    doThis: "A manager can't change the mark on owner money, or change a payment to or from Investment or from owner money kept in. Ask the owner (SOP 16).",
    managers: true,
  },
  {
    see: "GCash reads below ₱0 (or Maya, or the bank)",
    doThis: "More was recorded as paid from it than it received since its last count. Check the Paid from of recent payments and edit any that came from another place. Then the owner counts it (SOP 19).",
    managers: true,
  },
  {
    see: "A GCash, Maya or bank count reads short or over",
    doThis: "Enter the day's GCash, Maya and bank payments first, then count. Short: record any fee or payment that came out of it (Expenses or its batch, Paid from that place), or Move to cash if money was taken out as cash. Over: a payment received there not entered yet? Counted wrong: the owner undoes the count under Recent moves and counts and counts again (SOP 19).",
    managers: true,
  },
  {
    see: "A GCash, Maya or bank sale was voided after that place was counted",
    doThis: "The void lowers the register's figure, not the place's, until the place is counted again. Give the money back the way it was paid; then the owner counts that place (SOP 19).",
    managers: true,
  },
  {
    see: "Cash from running the shop says Watch (Scorecard, Month or Quarter)",
    doThis: "The shop's own cash didn't cover its stock, expenses and payouts (it is below ₱0, or below the payouts). Read the sentence under it. More owed by buyers: chase Late buyers first (SOP 9). More stock, or paid to the supplier: a batch was paid for, which is planned. The owners paid for stock: owner money, also planned. Whatever the reason, pay out no more than Suggested payout (SOP 15).",
    managers: true,
  },
  { see: "A distribution was entered by mistake", doThis: "Owner taps undo next to it in the Distributed list (SOP 15).", managers: true },
  {
    see: "Order-by says Act now (Restock → Next batch or Risk)",
    doThis: "The order-by day passed and nothing is on the way. Order today (SOP 3, SOP 14): each day of delay costs about one empty day's profit (₱478 on 30 Nov).",
    managers: true,
  },
  {
    see: "Chance short on pick-up says Watch or Act now (Risk)",
    doThis: "Ask the supplier to accept payment on pick-up, chase Late buyers, make no payout, and order what the fund can pay (the Next batch card's Suggested already is).",
    managers: true,
  },
  {
    see: "A buyer's balance is Very late (Risk → Credit)",
    doThis: "Chase it first. No new credit for that buyer until it is paid (SOP 9).",
    managers: true,
  },
  {
    see: "Risk says “Not reviewed this week”",
    doThis: "Owner: on Risk, under Risks this week, set how likely R3, R5 and R6 are and tap Save likelihood (SOP 13).",
    managers: true,
  },
  {
    see: "Opportunity cost says “The shelf is empty now”",
    doThis: "Open the batch on the way (Restock → Batches) and message the supplier about its pick-up day. Nothing on the way? Order today (SOP 3). Tap Arrived the moment it comes.",
    managers: true,
  },
  {
    see: "Next batch's status, under Minimum, Suggested and Maximum, says Watch or Act now",
    doThis: "Watch: the fund pays the Minimum and no more. Order it, and collect what's owed before the next order (SOP 9). Act now: the fund pays less than the Minimum. Choose one of the two the card lists (SOP 14): the suggestion, with the next batch ordered by the earlier day it shows; or the Minimum, with owner money ready on pick-up, paid back to the owner before any payout. Ask the supplier to accept payment on pick-up.",
    managers: true,
  },
  {
    see: "A supplier payment still shows the old pick-up day",
    doThis: "Open the batch. Tap Move to … when it asks, or tap Edit next to the payment and change its day (SOP 4).",
    managers: true,
  },
  {
    see: "Balance totals don't match",
    doThis: "They always should. Write down both numbers and tell the developer the same day.",
    managers: true,
  },
];

/** A part of a Planning topic: paragraphs, numbered steps and/or a small table (each optional). */
export type PlanPart = { title?: string; text?: string[]; steps?: Step[]; table?: { head: string[]; rows: string[][] } };
export type PlanTopic = { id: string; title: string; managers: true; href?: string; open?: string; parts: PlanPart[] };

/**
 * Help → Planning (owner and manager): how the app plans the next batch and reads what empty shelves and risks cost.
 * The SOP doc prints these as its third tab, "Planning and risk", after PLANNING_INTRO. Examples are dated: "30 Nov" is
 * the shop at 18:45 that day (the golden test's records, supabase/tests/golden_test.sql); "1 Dec" is the live reading
 * of 1 Dec 2026 at 07:02 (unless another time is given).
 */
/** The line above the Planning topics (Help → Planning, and the top of the SOP doc's Planning and risk tab). */
export const PLANNING_INTRO =
  "How the app plans the next batch, and how to read what empty shelves and risks cost: Restock → Next batch, and Sales → Finance → Scorecard, Opportunity cost and Risk. Figures dated 30 Nov are the shop at 18:45 that day, before Batch 4 was ordered; figures dated 1 Dec are 07:02 that morning (another time is given when it differs). The pages show today's.";

export const PLANNING: PlanTopic[] = [
  {
    id: "plan-batch",
    title: "Plan one batch at a time",
    managers: true,
    href: "/restock",
    open: "Open Restock",
    parts: [
      {
        text: [
          "Restock → Reorder starts with the Next batch card. It says which batch to order and by when, gives a Minimum, a Maximum and the order we suggest with a status in words, and lists the pieces for each flavour. On 1 Dec at 07:02 it would say: “Batch 4 is on the way, due Tue 8 Dec. Order Batch 5 by Sat 5 Dec.” and, On track, “Order ₱6,071 (34 pcs: 28 pods, 6 devices) for Batch 5: the most the fund pays on pick-up 4 times in 5. The range is ₱4,997 (28 pcs) to ₱12,811 (72 pcs).”",
          "The owners decided on 30 Nov to plan one batch at a time until Batch 7 has sold out, and asked for a minimum and a maximum on each batch. The card replaced the old suggested order (383 pieces, ₱67,610 on 30 Nov), which assumed a steady pace the shop doesn't have yet.",
        ],
      },
      {
        title: "The range",
        text: ["The card shows the order-by day, a Minimum, a Maximum and the order we suggest."],
        steps: [
          "Minimum: order less and the shelf is expected to run out before a batch ordered a week later arrives. Even at the Minimum it runs out about 1 time in 2.",
          "Maximum: one batch plus a spare for a slow delivery or a busy week. It lasts until the next batch, ordered at the usual gap, about 19 times in 20. More is stock for the batch after. It is not the money you have.",
          "Suggested: the most the fund pays on pick-up 4 times in 5, never more than the Maximum. It is the order: the list by flavour, Order this and Copy order list use it.",
        ],
        table: {
          head: ["The status", "On track", "Watch", "Act now"],
          rows: [
            ["The fund on pick-up, 4 times in 5", "Pays more than the Minimum, or the whole batch", "Pays the Minimum and no more", "Can't pay the Minimum"],
            ["The chip says", "On track: in the range (or: a whole batch)", "Watch: the Minimum", "Act now: below the Minimum"],
            ["Do this", "Order the suggestion by the order-by day", "Order the Minimum; collect what's owed before the next order", "Choose one of the two below"],
          ],
        },
      },
      {
        title: "Below the Minimum: two choices",
        text: [
          "Either order the suggestion, and order the next batch by the earlier day the card shows; or order the Minimum with owner money ready on pick-up. The card gives that money as odds, never as “up to”: what covers it 4 times in 5, what covers it 19 times in 20, and how often some is needed. Owner money is paid back to the owner before any payout, unless the owner marks it kept in the shop.",
          "Example, 30 Nov at 18:45, before Batch 4 was ordered: “The fund pays ₱5,402 (30 pcs: 24 pods, 6 devices) on pick-up 4 times in 5. That is below the Minimum, ₱6,810 (38 pcs).” Its choices: order ₱5,402 and order Batch 5 by Sat 5 Dec; or order the Minimum with owner money ready on pick-up: ₱1,235 covers it 4 times in 5 and ₱2,335 covers it 19 times in 20. Some owner money is needed about 1 time in 2.",
          "Below the Minimum, the next order comes sooner. Batch 4 was ordered below its Minimum at the time (1 Dec 03:18: Minimum ₱8,148, 46 pcs; ordered 30 pods and 10 devices, ₱7,214), so on 1 Dec at 07:02 the card said to order Batch 5 by Sat 5 Dec, before Batch 4 arrives (due Tue 8 Dec): “two supplier bills close together”. The day moves as sales come in; the card shows today's. Check Risk → Money before the second pick-up. Above the Maximum, money sits in stock for the batch after.",
        ],
      },
      {
        title: "How the card works it out",
        steps: [
          "Pace: pods sold a day since this batch arrived, without the rush of buyers who waited while the shelf was empty, leaned on the earlier batches' pace while the batch is young (3.0 pods a day on 30 Nov). Devices the same way, leaned on how many new buyers come a day (1.1 a day).",
          "Waiting buyers: the pods that would sell while the shelf is empty before the batch arrives. Pod buyers wait for the next batch; device buyers don't, so a device the shelf doesn't have is a lost sale.",
          "Delivery: the usual days from order to Arrived, learned from your recorded orders and starting from 7 days (7.0 days on 30 Nov, 1 delivery measured). It can be 2 days faster or 3 days slower.",
          "Rhythm: the usual days between orders, kept between 7 and 30 (12.5 days on 30 Nov).",
          "Minimum: what sells in the week after the batch arrives (or the delivery days, if longer), plus the waiting buyers, minus what will still be on the shelf, with no spare, rounded up for pods and devices (38 pieces on 30 Nov: 30 pods, 8 devices). Never under the fee floor (12 pieces on 30 Nov): a smaller order pays too much in fees a piece.",
          "Maximum, what one batch needs: the pace over the rhythm, plus the waiting buyers, plus a spare for a slow delivery or a busy week, minus what will still be on the shelf when it arrives, rounded up for pods and devices (85 pieces on 30 Nov: 62 pods, 23 devices). Never more than 30 days of sales.",
          "Money cap: what the company fund will hold on pick-up day 4 times in 5, for an order placed on the order-by day, or today once that has passed (₱5,574 on 30 Nov). The Suggested is the most pieces whose cost with fees fits under it, never above the Maximum; its pods and devices go from the Minimum's mix towards the Maximum's (24 pods and 6 devices, ₱5,402, on 30 Nov). Fees follow your past batches: a fixed part plus a little a piece (₱174 a batch + ₱2.25 a piece on 30 Nov).",
          "Flavours: pods go to the flavours that sold fastest since the batch arrived, less what is still on the shelf; devices the same. A product line that isn't in the batch on the shelf now, such as one you want to try, is left to you.",
          "Reseller orders: pieces sold at reseller prices leave the shelf, so they bring the order-by closer, but they aren't in the pace, the spare or the flavour split: one big order would make the plan buy for a buyer who may not come back. Risk's days left follow the same pace. Add the pieces you expect resellers to order; Sales → This month shows the Reseller orders tile.",
          "Order-by: when the pods run out at the pace, minus the usual delivery days. A deadline before 6 in the morning shows as the evening before, the same on Next batch, Risk and the Scorecard: Batch 4's, Sat 28 Nov 01:11, reads Fri 27 Nov. With a batch on the way, the card plans the one after it, and the money cap counts what the batch on the way still needs first. The batch after that is due when the Suggested's pods run out, minus the delivery days (Next, in How it's worked out).",
        ],
      },
      {
        title: "Why not the pace-based plan yet",
        text: [
          "The pace-based plan (pace × the days an order must cover, plus a spare) needs a pace that has settled and known delivery times. With 2 batches sold out and 1 delivery measured, it would order far too much, and more than the fund can pay.",
          "It switches when all four are true: 7 batches sold out, 5 deliveries measured, 4 gaps between orders, and the batches' paces agreeing within 25%. On 30 Nov that was 2 of 7, 1 of 5 and 0 of 4: about the end of January at the usual rhythm (an order about every 12 days); early January only with weekly orders. The card's How it's worked out shows the count. Until then the old plan stays folded under Pace-based plan, marked not used yet.",
        ],
      },
    ],
  },
  {
    id: "plan-opportunity",
    title: "Opportunity cost: what empty shelves cost",
    managers: true,
    href: "/sales/opportunity",
    open: "Open Opportunity cost",
    parts: [
      {
        text: [
          "Sales → Finance → Opportunity cost says what empty shelves cost in profit, and why. Pick Week, Month or Quarter, then This (so far) or Last (the one before). When the shelf is empty right now, it says so at the top.",
          "Profit lost to empty shelves = the time with nothing on the shelf × the usual pace (pieces a day on days with stock, over the 90 days to the period's end) × profit a piece (Finance's gross profit ÷ pieces). It says “about”, because some buyers only wait and buy later. Example, 1 Oct to 30 Nov: 5.4 empty days at about ₱478 an empty day, about ₱2,565 (the page works it out unrounded).",
        ],
      },
      {
        title: "Why the shelf was empty: the first reason that fits",
        steps: [
          "Ordered late: an order placed by the Order-by day would have had stock on the shelf. Fix: order by the Order-by day on Restock.",
          "Supplier slower than usual: the order was in on time but hadn't arrived after the usual delivery days. Fix: message the supplier; save each order right after you send it, so its time is known.",
          "Waiting for money: the company fund couldn't pay what was due when it was due. Fix: hold payouts, ask to pay on pick-up, order what the fund pays.",
          "No order day: the batch has no order day, so the first two reasons can't be told apart. Fix: record every order with its day.",
        ],
        text: [
          "Each minute of an empty stretch gets one reason, checked in this order: Supplier slower than usual, Waiting for money, No order day; if none fits, Ordered late. Each stretch also gets one paragraph saying why, newest first.",
        ],
      },
      {
        title: "The other lines",
        text: [
          "Ordering on time would have saved: the Ordered late part (₱970 for 1 Oct to 30 Nov). Its top end adds the No order day part (₱1,461): up to ₱2,430.",
          "Up to: the cost if thin shelves lose sales too (₱14,609 for 1 Oct to 30 Nov). An upper bound, so it has no chip.",
          "Ordering only at sell-out costs: one delivery's worth of empty days (₱3,344 a batch on 30 Nov).",
          "Other costs, this period only: a payout made before the next order was covered (₱3,652 of the ₱4,232 paid out on Wed 25 Nov), and money tied up in what buyers owe and in stock, at 3% a month, the owners' cost of money.",
          "Each period uses its own pace and profit a piece, so the weeks don't add up exactly to the quarter.",
        ],
      },
    ],
  },
  {
    id: "plan-risk",
    title: "Risk: what could go wrong next",
    managers: true,
    href: "/sales/risk",
    open: "Open Risk",
    parts: [
      {
        text: [
          "Sales → Finance → Risk says what could go wrong next, in pesos, and what to do. It is always as of now.",
          "Expected loss = how likely × how much. The risks are ranked by it and added up. Example, 30 Nov: the supplier slower than the usual 7 days, 60% × ₱478 = about ₱287; all seven risks came to about ₱2,900.",
        ],
      },
      {
        title: "Computed and assumed likelihoods",
        text: [
          "Four come from the records: the shelf empty before the next batch (R1), the fund short on pick-up (R2), the supplier slower than usual (R4) and bad debt (R7).",
          "Three can't: percentage tax due at 3% while the rate is 0% (R3, 50% assumed), the supplier can't supply for a week (R5, 5%) and a payout leaves the next order short (R6, 10%). The owner sets them at the Monday review (Set how likely, How likely this week, a note, Save likelihood). Until then the row says Assumed, and the page says “Not reviewed this week”.",
        ],
      },
      {
        title: "Money for the next batch",
        text: [
          "Fund now = cash − the tax reserve − what arrived batches still owe suppliers (₱1,750 on 30 Nov). Short if paid at order = the batch's cost − the fund now.",
          "Fund on pick-up = the fund now + what buyers are likely to pay by then + the shelf's own sales by then − running costs. 4 times in 5 it is at least ₱X (₱5,574 on 30 Nov); the Next batch's Suggested never costs more.",
          "Each buyer's balance comes in or not, by how fast past buyers paid; balances past Very late are left out. The odds are worked out exactly from the records, not guessed.",
          "Chance short on pick-up = how often the fund would be less than the batch's cost (18.4% on 30 Nov for the plan's ₱5,402). Two what-ifs show a faster delivery and slower collections.",
        ],
      },
      {
        title: "Credit: Late and Very late",
        text: [
          "The days come from credit sales paid in full in the last 180 days: half were paid within the usual days; Late is after 4 in 5 had paid; Very late is after 19 in 20 had paid, and at least a week after Late. On 30 Nov: usual 9 days, Late after 11, Very late after 18, from 34 sales paid in full. With fewer than 10 paid, it uses 7 and 30 days.",
          "Also on the card: what is owed in days of sales, the share of sales on credit (7 and 30 days), the largest buyer's share of what is owed (no names), and the expected bad debt.",
        ],
      },
      {
        title: "Payout: Hold and Suggested payout",
        text: [
          "Hold for the next batch = the part of its cost the money coming in by pick-up won't cover (4 times in 5) + a month of running costs.",
          "Suggested payout = the fund now − the hold, never more than Safe to distribute. Safe to distribute is the most the app allows; Suggested payout is what the next order can spare. Pay out no more than Suggested payout (SOP 15).",
          "Safe to distribute waits while the owner is owed: it is ₱0 until Owed to the owner is ₱0, so Suggested payout is ₱0 too. Risk → Payout then shows Pay the owner back first, with what is owed and what can be paid back now (SOP 18).",
          "Reserve against the next batch compares the inventory reserve with the range of the batch Next batch plans (with a batch on the way, the one after it). On track at its Suggested or more, and at least its Minimum; Watch below its Suggested; Act now below its Minimum. When the fund pays less than the Minimum, keep the Minimum. Example, 30 Nov at 18:45: ₱8,000 kept, Batch 4's Minimum ₱6,810: On track. Set it on Finance → Inventory reserve (SOP 14).",
        ],
      },
      {
        title: "Supplier, product lines, tax",
        text: [
          "One supplier (or none recorded), or one over 80% of what was bought in 90 days: Watch. Record the supplier on each order, and find a backup. One product line on the shelf: try a second. A week without a delivery costs 7 empty days' profit (₱3,344 on 30 Nov).",
          "Tax: while the rate is 0% and not confirmed, the page shows what 3% would be (₱872 on net sales to 30 Nov). Ask the accountant, then set the rate (SOP 16).",
        ],
      },
    ],
  },
  {
    id: "plan-scorecard",
    title: "Scorecard: the week, month or quarter",
    managers: true,
    href: "/sales/scorecard",
    open: "Open Scorecard",
    parts: [
      {
        text: [
          "Sales → Finance → Scorecard is the report for a period, in six sections. Each figure is compared with the period before, per day open, so a short week compares fairly.",
        ],
        steps: [
          "Bottom line: up to three sentences on what needs doing first: short for the next order, an order due or late, profit moved, empty shelves, late payers, payout.",
          "Profit: net profit, margin, net sales and pieces (▲ up, ▼ down), price and landed cost a piece, and the profit bridge: volume, price, cost, expenses.",
          "Shelf: the share of time in stock; empty, thin and full days; the usual and full-shelf pace; flavours on the shelf a day; one line to Opportunity cost.",
          "Collections: Owed in days of sales at the end of the period, with the end of the period before under it; then, as of now, what is still owed, Usual, Late and Very late; and the share of the period's sales on credit.",
          "Cash and payouts: where the cash went (with Paid back, when the owner was paid back); Cash from running the shop, with one sentence on why it differs from profit; Safe to distribute, the inventory reserve, what is owed to the owner now (when anything is), owner capital, and one line to Risk.",
          "Products: flavours by pieces sold a day on the shelf, lines by net sales a day for each flavour on the shelf. Under 3 days on the shelf (a line's flavours added together) is “too few days on the shelf to rank”.",
        ],
      },
      {
        title: "Week, Month, Quarter; This, Last",
        text: [
          "Week runs Monday to Sunday. This = from the period's first day to today; Last = the whole period before.",
          "Each number shows once: why the shelf was empty is on Opportunity cost; the money odds, buyers' shares and the payout hold are on Risk.",
        ],
      },
      {
        title: "Cash from running the shop",
        text: [
          "Money collected from buyers, less stock paid for (whoever paid: the company fund or the owners), expenses and tax paid. Owner money put in, pay-backs to the owner and payouts are left out. In the cash chart above it, it is Collected − Stock − Expenses. It answers: did the shop's own trading pay for its stock and its payouts?",
          "Stock the owners paid for is taken off here as if the shop paid it (in the cash chart above, it shows under both Owners in and Stock), so it makes this figure lower, never higher. Example, read 7 Dec: October −₱2,799 (₱2,240 collected, less Batch 1's ₱5,039 of stock, which the owners paid); November ₱5,442 against ₱4,232 paid out; since opening ₱5,333.",
          "The sentence under it says why it differs from net profit, the reasons by size, then anything that partly offset them: more owed by buyers (or collected from buyers on earlier sales), more stock on the shelf and on the way (or stock sold down), what is still to pay the supplier (or was paid for an earlier order), tax not paid yet. They add up exactly. November: ₱4,707 of its ₱10,149 profit wasn't cash yet, ₱4,170 more owed by buyers and ₱537 more stock.",
          "Month and Quarter: On track at ₱0 or more and at least the payouts made in the period; otherwise Watch. Never Act now: a month with a planned pick-up can go below ₱0 (December, ₱2,690 on 6 Dec, would fall to −₱6,524 if Batch 4's ₱9,214 were paid from the fund with nothing more collected), and Risk already warns about pick-ups. A week has no colour: one pick-up swings it.",
        ],
      },
      {
        title: "Owed in days of sales",
        text: [
          "What buyers owed at the end of the period's last day ÷ net sales a day over the 30 days to that day (over the days open, when fewer). The same figure and rule as Risk, which shows it as of now; for This week and This month the two agree.",
          "On track up to the usual days to collect, Watch up to 14 days, Act now over 14. Read 7 Dec: 3.5 days at the end of October (usual 7 then: On track) and 12.7 at the end of November (₱9,610 owed, ₱759 of sales a day; usual 9: Watch).",
          "It jumps after a batch arrives, because many buyers take pieces on credit the same day (29–30 Nov: ₱10,640 of sales, 81% Not paid yet), while none of that new credit is Late yet. Judge it on the month, and read Late and Very late with it.",
        ],
      },
      {
        title: "The rhythm",
        steps: [
          "Every Monday, about 10 minutes: Scorecard Week → Last, Opportunity cost Week → Last, then the Risk register (SOP 13).",
          "First week of the month: Month → Last.",
          "Each quarter, with the accountant: Quarter → Last (for the BIR 2551Q).",
        ],
      },
    ],
  },
  {
    id: "plan-colours",
    title: "Colours: On track, Watch, Act now",
    managers: true,
    parts: [
      {
        text: [
          "Every status is a word on a coloured chip, never a colour alone: On track (nothing to do), Watch (look at it this week), Act now (do something today). Lines with no chip are for information (Up to, other costs, the what-ifs).",
        ],
        table: {
          head: ["What", "On track", "Watch", "Act now"],
          rows: [
            ["Profit lost to empty shelves", "No empty time", "Under 1 empty day a week", "1 empty day a week or more"],
            ["Ordered late, Waiting for money", "None", "–", "More than about an hour"],
            ["No order day", "None", "More than about an hour", "–"],
            ["Supplier slower than usual", "Under half a day in a stretch", "Half a day or more", "2 days or more, or a batch on the way 2 days past due"],
            ["The shelf is empty now", "–", "–", "While it is empty"],
            ["A payout before the next order was covered", "₱0", "–", "Above ₱0"],
            ["Order-by day (with a batch on the way, the next batch's)", "More than 3 days away", "Within 3 days", "Passed"],
            ["The order range (Next batch)", "The fund pays more than the Minimum, or the whole batch", "The fund pays the Minimum and no more", "The fund can't pay the Minimum"],
            ["A batch on the way past its due day", "Under 1 day past", "1 to 2 days past", "More than 2 days past"],
            ["A risk's expected loss", "Under ₱100", "₱100 or more", "One empty day's profit or more (₱478 on 30 Nov)"],
            ["Chance short on pick-up", "Under 10%", "10% to 30%", "Over 30%"],
            ["Short if paid at order", "₱0", "Above ₱0 while the supplier's terms are unknown", "Above ₱0 when paying at order"],
            ["Profit lost waiting for the money", "Under ₱100", "₱100 or more", "One empty day's profit or more"],
            ["Late / Very late", "Nothing Late", "Anything Late", "Anything Very late"],
            ["Owed in days of sales (Risk: now; Scorecard: end of each period)", "Up to the usual days to collect", "Up to 14 days", "Over 14 days"],
            ["Cash from running the shop (Month, Quarter; weeks have no colour)", "The shop's own cash covers the payouts: ₱0 or more, and at least the payouts", "Otherwise", "– (never: a planned pick-up can take a month below ₱0)"],
            ["Share of sales on credit", "80% or less", "Over 80% (7 or 30 days) while the terms are unknown", "–"],
            ["Largest buyer's share of what is owed", "Up to 25%", "Over 25%", "Over 50%, or the largest balance is Late"],
            ["Expected bad debt", "Up to 5% of owed", "Over 5%", "Over 10%"],
            ["Suggested payout", "Equals Safe to distribute", "Safe to distribute is higher", "–"],
            ["Reserve against the next batch", "Its Suggested or more, and its Minimum", "Below its Suggested", "Below its Minimum"],
            ["Supplier, product lines", "–", "One supplier (or none recorded), or one over 80%; one line on the shelf", "–"],
            ["Tax rate", "A rate set, or the tax risk (R3) set to 0% or 100%", "0% and not confirmed", "–"],
          ],
        },
      },
    ],
  },
];
