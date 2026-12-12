import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { stapleBySlug, STAPLES } from "@/lib/staples";

const API = process.env.NEXT_PUBLIC_API_URL || "https://supermarket-compare-production.up.railway.app/api";

interface SearchProduct {
  id: number;
  name: string;
  brand: string | null;
  imageUrl: string | null;
  minPrice: number | null;
  maxPrice: number | null;
  storeCount: number;
}

async function getProducts(q: string): Promise<SearchProduct[]> {
  try {
    const res = await fetch(`${API}/search?q=${encodeURIComponent(q)}&limit=12`, { next: { revalidate: 3600 } });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.results ?? []).filter((p: SearchProduct) => p.minPrice != null && p.storeCount > 5);
  } catch { return []; }
}

interface ChainRow { chain: string; chainHe: string | null; stores: number; minPrice: number; avgPrice: number }
interface StapleBreakdown {
  product: { id: number; name: string; brand: string | null; imageUrl: string | null };
  chains: ChainRow[];
}

async function getBreakdown(anchorId?: number): Promise<StapleBreakdown | null> {
  if (!anchorId) return null;
  try {
    const res = await fetch(`${API}/compare/staple/${anchorId}`, { next: { revalidate: 21600 } });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.chains?.length || data.chains.length < 3) return null;
    return data;
  } catch { return null; }
}

function priceStats(products: SearchProduct[]) {
  if (!products.length) return null;
  const mins = products.map((p) => Number(p.minPrice));
  return {
    low: Math.min(...mins),
    high: Math.max(...mins),
    count: products.length,
  };
}

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const staple = stapleBySlug(params.slug);
  if (!staple) return { title: "מחירים | Savy" };
  const [stats, breakdown] = await Promise.all([
    getProducts(staple.q).then(priceStats),
    getBreakdown(staple.anchorId),
  ]);
  const cheapest = breakdown?.chains[0];
  const title = cheapest
    ? `כמה עולה ${staple.he}? איפה הכי זול — השוואת מחירים | Savy`
    : `כמה עולה ${staple.he}? מחירים עדכניים 2026 | Savy`;
  const description = cheapest
    ? `${staple.he} הכי זול ב${cheapest.chainHe || cheapest.chain} (ממוצע ₪${cheapest.avgPrice.toFixed(2)}). השוואת מחירי ${staple.he} בין כל רשתות הסופרמרקט בישראל — עדכון יומי מנתוני שקיפות המחירים.`
    : stats
    ? `מחיר ${staple.he} נע היום בין ₪${stats.low.toFixed(2)} ל-₪${stats.high.toFixed(2)} (לפי המוצרים הנפוצים). השוואת מחירים בין כל רשתות הסופרמרקט — עדכון יומי.`
    : `כמה עולה ${staple.he} בסופרמרקטים בישראל? השוואת מחירים עדכנית בין כל הרשתות — עדכון יומי מנתוני שקיפות המחירים.`;
  return {
    title, description,
    alternates: { canonical: `https://savy.co.il/prices/${params.slug}` },
    openGraph: { title, description, url: `https://savy.co.il/prices/${params.slug}`, siteName: "Savy", locale: "he_IL", type: "article" },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function StaplePricePage({ params }: { params: { slug: string } }) {
  const staple = stapleBySlug(params.slug);
  if (!staple) notFound();
  const [products, breakdown] = await Promise.all([
    getProducts(staple.q),
    getBreakdown(staple.anchorId),
  ]);
  const stats = priceStats(products);
  const cheapest = breakdown?.chains[0];
  const priciest = breakdown ? breakdown.chains[breakdown.chains.length - 1] : null;
  const yearlyGap = cheapest && priciest ? (priciest.avgPrice - cheapest.avgPrice) * 52 : 0;
  const today = new Date().toLocaleDateString("he-IL", { day: "numeric", month: "long", year: "numeric" });
  const others = STAPLES.filter((s) => s.slug !== staple.slug).slice(0, 16);

  const faq = stats && {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: [
      {
        "@type": "Question",
        name: `כמה עולה ${staple.he} בסופרמרקט?`,
        acceptedAnswer: {
          "@type": "Answer",
          text: `נכון ל-${today}, המחיר הזול ביותר ל${staple.he} (המוצרים הנפוצים) נע בין ₪${stats.low.toFixed(2)} ל-₪${stats.high.toFixed(2)} — תלוי במותג, בגודל האריזה וברשת. הנתונים מבוססים על נתוני שקיפות המחירים ומתעדכנים יומית.`,
        },
      },
      {
        "@type": "Question",
        name: `איפה הכי זול לקנות ${staple.he}?`,
        acceptedAnswer: {
          "@type": "Answer",
          text: breakdown && cheapest
            ? `לפי השוואת מחירים של ${breakdown.product.name} נכון ל-${today}, הרשתות הזולות ביותר הן ${breakdown.chains.slice(0, 3).map((c) => `${c.chainHe || c.chain} (ממוצע ₪${c.avgPrice.toFixed(2)})`).join(", ")}. המחיר משתנה בין סניפים — ההשוואה המלאה בעמוד המוצר ב-Savy.`
            : `המחיר משתנה בין הרשתות והסניפים. בעמוד של כל מוצר ב-Savy מוצגת השוואת מחירים מלאה בין כל הרשתות, כולל המחיר הזול ביותר ליד הבית.`,
        },
      },
    ],
  };

  return (
    <div className="min-h-screen pb-24" dir="rtl">
      {faq && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faq) }} />}
      <div className="max-w-3xl mx-auto">
        <nav className="text-xs text-stone-400 pt-2 mb-4">
          <a href="/" className="hover:text-emerald-600">ראשי</a>
          <span className="mx-1">›</span>
          <a href="/prices" className="hover:text-emerald-600">כמה עולה?</a>
          <span className="mx-1">›</span>
          <span className="text-stone-500">{staple.he}</span>
        </nav>

        <h1 className="font-black text-2xl sm:text-3xl text-stone-800 leading-tight mb-3">
          {staple.emoji} כמה עולה {staple.he}? מחירים עדכניים
        </h1>

        <section className="bg-white rounded-2xl border border-stone-100 shadow-sm p-5 mb-6 text-sm text-stone-600 leading-relaxed">
          {stats ? (
            <p>
              נכון ל-{today}, המחיר הזול ביותר ל<strong>{staple.he}</strong> נע בין{" "}
              <strong className="text-emerald-700">₪{stats.low.toFixed(2)} ל-₪{stats.high.toFixed(2)}</strong>{" "}
              במוצרים הנפוצים — תלוי במותג, בגודל האריזה וברשת. ההפרש בין הרשת הזולה ליקרה על אותו מוצר בדיוק
              יכול להגיע לעשרות אחוזים. לחצו על מוצר להשוואת מחירים מלאה בין כל הרשתות.
            </p>
          ) : (
            <p>לא הצלחנו לטעון כרגע את המחירים. אפשר לחפש {staple.he} ישירות ב<a href="/" className="text-emerald-600 hover:underline">חיפוש של Savy</a>.</p>
          )}
        </section>

        {breakdown && cheapest && (
          <section className="mb-8">
            <h2 className="font-black text-lg text-stone-800 mb-1">איפה הכי זול לקנות {staple.he}?</h2>
            <p className="text-xs text-stone-400 mb-3">
              השוואה בין הרשתות על מוצר מדגם אחד —{" "}
              <a href={`/product/${breakdown.product.id}`} className="text-emerald-600 hover:underline font-semibold">
                {breakdown.product.name}
              </a>
              {" "}— לפי ממוצע המחיר בכל סניפי הרשת (נתוני שקיפות מחירים, מתעדכן יומית).
            </p>
            <div className="bg-white rounded-2xl border border-stone-100 shadow-sm overflow-hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-right text-[11px] text-stone-400 border-b border-stone-100">
                    <th className="py-2.5 px-4 font-semibold">רשת</th>
                    <th className="py-2.5 px-2 font-semibold">מחיר ממוצע</th>
                    <th className="py-2.5 px-2 font-semibold hidden sm:table-cell">הזול בסניף</th>
                    <th className="py-2.5 px-2 font-semibold hidden sm:table-cell">סניפים</th>
                    <th className="py-2.5 px-4 font-semibold">פער</th>
                  </tr>
                </thead>
                <tbody>
                  {breakdown.chains.slice(0, 12).map((c, i) => {
                    const gap = cheapest.avgPrice > 0 ? ((c.avgPrice - cheapest.avgPrice) / cheapest.avgPrice) * 100 : 0;
                    return (
                      <tr key={c.chain} className={`border-b border-stone-50 last:border-0 ${i === 0 ? "bg-emerald-50/60" : ""}`}>
                        <td className="py-2.5 px-4 font-semibold text-stone-700">
                          {c.chainHe || c.chain}
                          {i === 0 && <span className="mr-1.5 text-[10px] font-black text-emerald-700">🏆 הכי זולה</span>}
                        </td>
                        <td className="py-2.5 px-2 font-mono font-black text-stone-800">₪{c.avgPrice.toFixed(2)}</td>
                        <td className="py-2.5 px-2 font-mono text-stone-500 hidden sm:table-cell">₪{c.minPrice.toFixed(2)}</td>
                        <td className="py-2.5 px-2 text-stone-400 text-xs hidden sm:table-cell">{c.stores}</td>
                        <td className="py-2.5 px-4 text-xs font-semibold">
                          {i === 0 ? <span className="text-emerald-600">—</span> : <span className="text-rose-500">+{gap.toFixed(0)}%</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {yearlyGap >= 10 && (
              <p className="text-xs text-stone-500 mt-2 leading-relaxed">
                💡 מי שקונה {staple.he} פעם בשבוע ברשת היקרה במקום בזולה משלם בערך{" "}
                <strong className="text-stone-700">₪{Math.round(yearlyGap)} יותר בשנה</strong> — על מוצר אחד בלבד.
              </p>
            )}
          </section>
        )}

        {products.length > 0 && (
          <section className="mb-8">
            <h2 className="font-black text-lg text-stone-800 mb-3">מחירי {staple.he} — המוצרים הנפוצים</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {products.map((p) => (
                <a key={p.id} href={`/product/${p.id}`}
                  className="bg-white rounded-2xl border border-stone-100 shadow-sm p-3 hover:shadow-md transition flex flex-col gap-1.5">
                  <div className="w-full aspect-square bg-stone-50 rounded-xl flex items-center justify-center overflow-hidden">
                    {p.imageUrl
                      ? <img src={p.imageUrl} alt={p.name} loading="lazy" className="max-w-full max-h-full object-contain p-2" />
                      : <span className="text-3xl">{staple.emoji}</span>}
                  </div>
                  <div className="font-semibold text-stone-800 text-xs leading-snug line-clamp-2">{p.name}</div>
                  {p.brand && p.brand !== "לא ידוע" && <div className="text-[11px] text-stone-400">{p.brand}</div>}
                  <div className="font-mono font-black text-emerald-600 text-sm">
                    החל מ-₪{Number(p.minPrice).toFixed(2)}
                  </div>
                  <div className="text-[10px] text-stone-400">{p.storeCount} חנויות</div>
                </a>
              ))}
            </div>
          </section>
        )}

        <section>
          <h2 className="font-black text-lg text-stone-800 mb-3">כמה עולה —</h2>
          <div className="flex flex-wrap gap-2">
            {others.map((s) => (
              <a key={s.slug} href={`/prices/${s.slug}`} className="px-3 py-1.5 rounded-full bg-white border border-stone-200 text-xs font-semibold text-stone-600 hover:border-emerald-300 hover:text-emerald-700 transition">
                {s.emoji} {s.he}
              </a>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
