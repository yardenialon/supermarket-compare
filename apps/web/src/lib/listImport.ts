// Shopping-list import: free text (paste), voice transcript, or OCR lines
// in — resolved Savy products out. One parser + resolver shared by all three.

export interface ParsedLine { q: string; qty: number }

export const HEB_NUMS: Record<string, number> = {
  'שתי': 2, 'שני': 2, 'שניים': 2, 'שתיים': 2, 'זוג': 2,
  'שלוש': 3, 'שלושה': 3, 'ארבע': 4, 'ארבעה': 4,
  'חמש': 5, 'חמישה': 5, 'שש': 6, 'שישה': 6,
};

function cleanLine(raw: string): ParsedLine | null {
  let s = raw
    .replace(/^[\s\u200f\u200e]*([-–*•·☐✓✔\d]+[.)]?)\s+/, (m, g) => (/^\d+$/.test(String(g).replace(/[.)]/g, '')) && raw.trim().split(/\s+/).length === 1 ? m : ' '))
    .replace(/[☐✓✔•·]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return null;
  let qty = 1;

  // "x2" / "×2" / "*2" suffix
  let m = s.match(/[x×*]\s*(\d{1,2})\s*$/i);
  if (m) { qty = +m[1]; s = s.slice(0, m.index).trim(); }
  // "2 יח'" / "2 יחידות" suffix
  m = s.match(/(\d{1,2})\s*(יח'?|יחידות)\s*$/);
  if (m) { qty = +m[1]; s = s.slice(0, m.index).trim(); }
  // leading count: "2 חלב", "שתי ביצים"
  m = s.match(/^(\d{1,2})\s+(?=[א-ת])/);
  if (m) { qty = +m[1]; s = s.slice(m[0].length).trim(); }
  else {
    const first = s.split(' ')[0];
    if (HEB_NUMS[first]) { qty = HEB_NUMS[first]; s = s.split(' ').slice(1).join(' '); }
  }
  s = s.replace(/\s+/g, ' ').trim();
  if (s.length < 2 || /^\d+$/.test(s)) return null;
  return { q: s.slice(0, 50), qty: Math.min(50, Math.max(1, qty)) };
}

/**
 * Split pasted text / a voice transcript into shopping items.
 * Newlines, commas and semicolons always split; a bare " ו" conjunction
 * splits only when the text has no other delimiter (voice input).
 */
export function parseFreeText(text: string): ParsedLine[] {
  const t = String(text || '').slice(0, 4000);
  let parts: string[];
  if (/[\n,;]/.test(t)) {
    parts = t.split(/[\n,;]+/);
  } else {
    parts = t.split(/\s+ו(?=[א-ת]{2,})/); // "חלב ולחם וביצים" → spoken list
  }
  const out: ParsedLine[] = [];
  for (const p of parts) {
    const c = cleanLine(p);
    if (c) out.push(c);
    if (out.length >= 40) break;
  }
  return out;
}

// ── spoken-phrase segmentation ─────────────────────────────────────────────
// Hebrew speech recognition emits no punctuation: "חלב, ביצים, טונה" arrives
// as one run of words. The search API matches ILIKE '%whole phrase%', so a
// phrase that spans two products returns NOTHING — which makes it a perfect
// split oracle: grow a segment word by word while the search still matches,
// cut where it stops.
const hasCache = new Map<string, boolean>();
async function hasResults(apiBase: string, q: string): Promise<boolean> {
  const key = q.trim();
  if (hasCache.has(key)) return hasCache.get(key)!;
  try {
    const r = await fetch(`${apiBase}/api/search?q=${encodeURIComponent(key)}&limit=2`);
    if (!r.ok) return true; // on API trouble, don't split
    const d = await r.json();
    const ok = (d.results || []).length > 0;
    hasCache.set(key, ok);
    return ok;
  } catch { return true; }
}

export async function expandLine(apiBase: string, line: ParsedLine): Promise<ParsedLine[]> {
  const words = line.q.split(/\s+/).filter(Boolean);
  if (words.length < 2) return [line];
  if (await hasResults(apiBase, line.q)) return [line]; // one real product
  const segs: ParsedLine[] = [];
  let cur: string[] = [];
  let pendQty = line.qty || 1;
  const flush = () => { if (cur.length) { segs.push({ q: cur.join(' ').slice(0, 50), qty: Math.min(50, pendQty) } as ParsedLine); cur = []; pendQty = 1; } };
  for (const w of words) {
    const num = HEB_NUMS[w] || (/^\d{1,2}$/.test(w) ? +w : 0);
    if (num) { flush(); pendQty = num; continue; }
    if (!cur.length) { cur = [w]; continue; }
    if (await hasResults(apiBase, [...cur, w].join(' '))) cur.push(w);
    else { flush(); cur = [w]; }
  }
  flush();
  return segs.length ? segs : [line];
}

export async function expandLines(apiBase: string, lines: ParsedLine[]): Promise<ParsedLine[]> {
  const out: ParsedLine[] = [];
  for (const l of lines) out.push(...await expandLine(apiBase, l));
  return out.slice(0, 40);
}

export interface ResolvedRow extends ParsedLine {
  product: any | null;   // chosen Savy product, or null when unresolved
  candidates: any[];     // ranked alternatives for the swap picker
}

/** Rank search candidates for a free-text item name, best first. */
function rankCandidates(q: string, results: any[]): any[] {
  const cands = (results || []).filter((p) => p.minPrice != null && (p.storeCount || 0) > 5);
  return cands.map((p) => {
    const name = String(p.name || '').trim();
    let s = 0;
    if (name === q) s += 40;
    if (name.startsWith(q)) s += 20;
    else if (name.includes(q)) s += 8;
    s += Math.min(15, (p.storeCount || 0) / 120);
    return { p, s };
  }).sort((a, b) => b.s - a.s).map((x) => x.p);
}

export async function resolveLines(apiBase: string, lines: ParsedLine[]): Promise<ResolvedRow[]> {
  const out = await Promise.all(lines.map(async (l) => {
    try {
      const res = await fetch(`${apiBase}/api/search?q=${encodeURIComponent(l.q)}&limit=12`);
      if (!res.ok) return { ...l, product: null, candidates: [] };
      const data = await res.json();
      const ranked = rankCandidates(l.q, data.results || []);
      return { ...l, product: ranked[0] || null, candidates: ranked.slice(0, 6) };
    } catch {
      return { ...l, product: null, candidates: [] };
    }
  }));
  return out;
}

/** Downscale a photo client-side so the OCR upload stays small. */
export function fileToResizedBase64(file: File, maxDim = 1400): Promise<{ data: string; mime: string }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) return reject(new Error('canvas'));
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
      resolve({ data: dataUrl.split(',')[1], mime: 'image/jpeg' });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('img')); };
    img.src = url;
  });
}
