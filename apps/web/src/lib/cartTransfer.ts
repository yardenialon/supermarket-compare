// Cart hand-off to retailer online stores.
//
// Two undocumented-but-public URL mechanisms (the same ones salmatch and the
// open-source super-app project use):
//   1. Rami Levy:  https://www.rami-levy.co.il/he/basket?items=EAN,qty;EAN,qty
//   2. Stor.ai platform shops (Tiv Taam, Victory, Carrefour, Keshet Taamim,
//      Machsanei HaShuk, Fresh Market, Politzer):
//      https://{domain}/?externalCart=EAN,qty;EAN,qty&externalName=Savy
//      — opens the shop's own "add these to your cart" dialog.
//
// Items are matched on the retailer side by EAN barcode; products without a
// real EAN (store-internal codes, hsk- exclusives, weighed produce) are
// skipped. Ordering/payment happen entirely on the retailer's site.

export interface CartTransferItem {
  barcode: string | null | undefined;
  qty: number;
}

const storAi = (domain: string) => (items: string) =>
  `https://${domain}/?externalCart=${items}&externalName=Savy`;

const TEMPLATES: { match: RegExp; build: (items: string) => string }[] = [
  { match: /רמי לוי|rami[ -]?lev/i, build: (i) => `https://www.rami-levy.co.il/he/basket?items=${i}` },
  { match: /טיב טעם|tiv ?ta/i, build: storAi("www.tivtaam.co.il") },
  { match: /ויקטורי|victory/i, build: storAi("www.victoryonline.co.il") },
  { match: /קרפור|carrefour|מגה|יינות ביתן|ybitan|mega/i, build: storAi("www.carrefour.co.il") },
  { match: /קשת.?טעמים|keshet/i, build: storAi("www.keshet-teamim.co.il") },
  { match: /מחסני השוק|mahsani|machsanei|מחסני כמעט חינם/i, build: storAi("www.mck.co.il") },
  { match: /פרש מרקט|fresh ?market/i, build: storAi("www.freshmarket.co.il") },
  { match: /פוליצר|politzer/i, build: storAi("www.politzer-c.co.il") },
];

/** true when the barcode is a real retail EAN/GTIN (8-14 digits) */
const isEan = (b: string | null | undefined): b is string =>
  !!b && /^[0-9]{8,14}$/.test(b);

/** Which items of the basket would actually transfer to this chain. */
export function transferableItems<T extends CartTransferItem>(items: T[]): T[] {
  return items.filter((i) => isEan(i.barcode) && i.qty > 0);
}

/**
 * Build a cart hand-off URL for a chain, or null when the chain has no
 * known cart mechanism / no item carries a usable EAN.
 */
export function buildCartUrl(chainName: string | null | undefined, items: CartTransferItem[]): string | null {
  if (!chainName) return null;
  const t = TEMPLATES.find((t) => t.match.test(chainName));
  if (!t) return null;
  const valid = transferableItems(items);
  if (!valid.length) return null;
  const encoded = encodeURIComponent(
    valid.map((i) => `${i.barcode},${Math.max(1, Math.round(i.qty))}`).join(";")
  );
  return t.build(encoded);
}

// online stores we can't pre-fill a cart for — at least open their order site
const SITES: { match: RegExp; url: string }[] = [
  { match: /שופרסל|shufersal/i, url: 'https://www.shufersal.co.il/online/' },
  { match: /החישוק/i, url: 'https://hahishook.com' },
];

/** Order-site URL for an online chain with no cart hand-off mechanism. */
export function onlineSiteUrl(chainName: string | null | undefined): string | null {
  if (!chainName) return null;
  const hit = SITES.find((s) => s.match.test(chainName));
  return hit ? hit.url : null;
}

/** Does this chain support cart hand-off at all? (for showing the button) */
export function chainSupportsCartTransfer(chainName: string | null | undefined): boolean {
  return !!chainName && TEMPLATES.some((t) => t.match.test(chainName));
}
