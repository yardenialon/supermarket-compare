// Online-store delivery terms per chain — fee, minimum order, free-delivery
// threshold. Curated from public reporting (arbiter.co.il comparison checked
// 23 Dec 2026; ynet/calcalist Jul 2026). Chains don't publish these in the
// transparency files and change them at will, so every figure ships to the
// client with an "as published, may change" note.
//
// fee: null = delivery price not published / varies by region (shown as such,
// not added to the total). minOrder: below it the site won't take the order.

export interface DeliveryTerms {
  fee: number | null;
  minOrder: number | null;
  freeAbove: number | null;
  note?: string;
}

const TERMS: { match: RegExp; terms: DeliveryTerms }[] = [
  { match: /רמי לוי|rami[ -]?lev/i, terms: { fee: 35.9, minOrder: null, freeAbove: null, note: '29.90 ₪ למחזיקי כרטיס האשראי של הרשת' } },
  { match: /שופרסל|shufersal/i, terms: { fee: 35.9, minOrder: null, freeAbove: null } },
  { match: /ויקטורי|victory/i, terms: { fee: 35.9, minOrder: 250, freeAbove: null, note: 'משלוח חינם בהזמנות ליום ראשון' } },
  { match: /קרפור|carrefour|יינות ביתן|ybitan|mega/i, terms: { fee: 35.9, minOrder: null, freeAbove: null } },
  { match: /טיב טעם|tiv ?ta/i, terms: { fee: 29.9, minOrder: 300, freeAbove: 750 } },
  { match: /קשת.?טעמים|keshet/i, terms: { fee: 29.9, minOrder: null, freeAbove: null, note: 'מעל 750 ₪ — משלוח 14.90 ₪' } },
  { match: /חצי חינם|hazi ?hinam/i, terms: { fee: 35.9, minOrder: 500, freeAbove: null } },
  { match: /מחסני השוק|mahsani|machsanei/i, terms: { fee: null, minOrder: 300, freeAbove: null, note: 'דמי המשלוח משתנים לפי אזור' } },
  { match: /וולט|wolt/i, terms: { fee: null, minOrder: null, freeAbove: null, note: 'דמי משלוח לפי מרחק (כ-14-20 ₪)' } },
  { match: /שוק העיר/i, terms: { fee: null, minOrder: null, freeAbove: null, note: 'דמי המשלוח לפי סניף' } },
  { match: /יוחננוף|yochananof/i, terms: { fee: null, minOrder: null, freeAbove: null, note: 'איסוף עצמי בלבד (15 ₪)' } },
];

export function deliveryFor(chainName: string | null | undefined): DeliveryTerms | null {
  if (!chainName) return null;
  const hit = TERMS.find((t) => t.match.test(chainName));
  return hit ? hit.terms : null;
}

/** Attach delivery fields to an online row that carries a `total`. */
export function withDelivery<T extends { total: number; chainName?: string }>(row: T, chainName: string): T & {
  deliveryFee: number | null;
  deliveryMinOrder: number | null;
  deliveryFreeAbove: number | null;
  deliveryNote: string | null;
  deliveryFreeApplied: boolean;
  belowMinOrder: boolean;
  totalWithDelivery: number | null;
} {
  const t = deliveryFor(chainName);
  if (!t) {
    return { ...row, deliveryFee: null, deliveryMinOrder: null, deliveryFreeAbove: null, deliveryNote: null, deliveryFreeApplied: false, belowMinOrder: false, totalWithDelivery: null };
  }
  const freeApplied = t.freeAbove != null && row.total >= t.freeAbove;
  const fee = freeApplied ? 0 : t.fee;
  return {
    ...row,
    deliveryFee: t.fee,
    deliveryMinOrder: t.minOrder,
    deliveryFreeAbove: t.freeAbove,
    deliveryNote: t.note || null,
    deliveryFreeApplied: freeApplied,
    belowMinOrder: t.minOrder != null && row.total < t.minOrder,
    totalWithDelivery: fee != null ? +(row.total + fee).toFixed(2) : null,
  };
}
