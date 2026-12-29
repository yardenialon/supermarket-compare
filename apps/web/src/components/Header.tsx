'use client';
import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/useAuth';
import AuthModal from './AuthModal';
import dynamic from 'next/dynamic';
const HamburgerMenu = dynamic(() => import('./HamburgerMenu'), { ssr: false });

const NAV_CATEGORIES = [
  "מוצרי חלב", "לחם ומאפה", "בשר ועוף", "ירקות ופירות", "משקאות", "חטיפים וממתקים",
  "שימורים ומזון יבש", "מוצרים קפואים", "ניקיון ובית", "היגיינה ויופי", "מוצרי תינוקות", "מזון לחיות מחמד",
];

function DesktopNav() {
  const [catsOpen, setCatsOpen] = useState(false);
  const [count, setCount] = useState(0);
  const [path, setPath] = useState("");
  useEffect(() => { try { setPath(window.location.pathname); } catch {} }, []);
  useEffect(() => {
    const read = () => { try { setCount((JSON.parse(localStorage.getItem('savy-list') || '[]') as any[]).length); } catch { setCount(0); } };
    read();
    window.addEventListener('savy-list-changed', read);
    window.addEventListener('storage', read);
    return () => { window.removeEventListener('savy-list-changed', read); window.removeEventListener('storage', read); };
  }, []);
  useEffect(() => {
    if (!catsOpen) return;
    const close = () => setCatsOpen(false);
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [catsOpen]);

  const link = (href: string) =>
    "px-3 py-2 rounded-xl text-sm font-bold transition whitespace-nowrap " +
    (path === href || (href !== "/" && path.startsWith(href))
      ? "text-emerald-700 bg-emerald-50"
      : "text-stone-600 hover:text-emerald-700 hover:bg-emerald-50");
  return (
    <div className="hidden lg:flex flex-1 items-center gap-1 px-4 min-w-0">
      <a href="/" className="shrink-0 ml-2"><img src="/icons/savy-logo.png" alt="Savy" className="h-9 object-contain" /></a>
      <div className="relative shrink-0">
        <button onClick={(e) => { e.stopPropagation(); setCatsOpen(v => !v); }} className={link("/category") + (catsOpen ? " bg-emerald-50 text-emerald-700" : "")}>
          מחלקות <span className="text-[10px]">▼</span>
        </button>
        {catsOpen && (
          <div className="absolute top-full right-0 mt-1 w-[420px] bg-white rounded-2xl border border-stone-100 shadow-xl p-3 grid grid-cols-2 gap-1 z-50">
            {NAV_CATEGORIES.map((c) => (
              <a key={c} href={`/category/${encodeURIComponent(c)}`} className="px-3 py-2 rounded-xl text-sm font-semibold text-stone-600 hover:bg-emerald-50 hover:text-emerald-700 transition">{c}</a>
            ))}
          </div>
        )}
      </div>
      <a href="/supermarkets" className={link("/supermarkets")}>הכי זול לידכם</a>
      <a href="/recipes" className={link("/recipes")}>מתכונים</a>
      <a href="/prices" className={link("/prices")}>כמה עולה?</a>
      <form action="/" method="get" className="flex-1 min-w-0 mx-2">
        <div className="relative">
          <input name="q" placeholder="חפשו מוצר או ברקוד..." className="w-full rounded-full border-2 border-stone-100 focus:border-emerald-300 focus:outline-none py-2 pr-4 pl-10 text-sm font-medium bg-stone-50/50" />
          <button type="submit" className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-emerald-600" aria-label="חיפוש">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>
          </button>
        </div>
      </form>
      <a href="/" className="shrink-0 relative flex items-center gap-1.5 px-4 py-2 rounded-full font-black text-sm text-white transition active:scale-95" style={{ background: 'linear-gradient(135deg,#10b981,#059669)', boxShadow: '0 2px 10px rgba(16,185,129,0.3)' }}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 002 1.61h9.72a2 2 0 002-1.61L23 6H6"/></svg>
        הסל שלי
        {count > 0 && <span className="absolute -top-1.5 -left-1.5 min-w-[20px] h-5 px-1 rounded-full bg-stone-800 text-white text-[11px] font-black flex items-center justify-center border-2 border-white">{count}</span>}
      </a>
    </div>
  );
}

export default function Header() {
  const [showAuth, setShowAuth] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  // views without the hero logo (e.g. the shopping-list overlay) force the header logo on
  const [forceLogo, setForceLogo] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 35);
    const onForceLogo = (e: Event) => setForceLogo(!!(e as CustomEvent).detail);
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('savy-force-logo', onForceLogo);
    return () => {
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('savy-force-logo', onForceLogo);
    };
  }, []);
  const showLogo = scrolled || forceLogo;
  const { user, setUser, logout } = useAuth();

  const initials = (user as any)?.name
    ? (user as any).name.split(' ').map((w: string) => w[0]).join('').slice(0, 2)
    : ((user as any)?.phone || '?')[0];

  return (
    <>
      <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-xl transition-all duration-300"
        style={{ borderBottom: scrolled ? '1px solid rgba(16,185,129,0.12)' : 'none' }}>
        <div className="max-w-5xl mx-auto px-4 h-14 flex items-center justify-between">

          {/* שמאל — פרופיל / כניסה */}
          <div className="w-28 flex justify-start">
            {user ? (
              <div className="flex items-center gap-2">
                {(user as any).picture ? (
                  <img
                    src={(user as any).picture}
                    alt=""
                    className="w-8 h-8 rounded-full object-cover"
                    style={{ outline: '2px solid #d1fae5', outlineOffset: '1px' }}
                  />
                ) : (
                  <div
                    className="w-8 h-8 rounded-full flex items-center justify-center text-white font-bold text-xs"
                    style={{ background: 'linear-gradient(135deg,#10b981,#059669)' }}
                  >
                    {initials}
                  </div>
                )}
                <button
                  onClick={logout}
                  className="text-xs text-gray-400 hover:text-red-400 transition-colors"
                >
                  יציאה
                </button>
              </div>
            ) : (
              <button
                onClick={() => setShowAuth(true)}
                className="flex items-center gap-1.5 text-white text-sm font-semibold px-3 py-1.5 rounded-xl transition-all active:scale-95"
                style={{
                  background: 'linear-gradient(135deg,#10b981,#059669)',
                  boxShadow: '0 2px 10px rgba(16,185,129,0.35)',
                }}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
                  <path d="M20 21V19C20 17.9391 19.5786 16.9217 18.8284 16.1716C18.0783 15.4214 17.0609 15 16 15H8C6.93913 15 5.92172 15.4214 5.17157 16.1716C4.42143 16.9217 4 17.9391 4 19V21"
                    stroke="white" strokeWidth="2" strokeLinecap="round" />
                  <circle cx="12" cy="7" r="4" stroke="white" strokeWidth="2" />
                </svg>
                כניסה
              </button>
            )}
          </div>

          {/* דסקטופ — תפריט מלא */}
          <DesktopNav />

          {/* מרכז — לוגו (מובייל בלבד; בדסקטופ הלוגו חי בתפריט) */}
          <a href="/" className={`lg:hidden absolute left-1/2 -translate-x-1/2 transition-all duration-300 ${showLogo ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-2 pointer-events-none'}`}>
            <img src="/icons/savy-logo.png" alt="Savy" className="h-9 object-contain" />
          </a>

          {/* ימין — המבורגר */}
          <div className="w-28 flex justify-end">
            <button
              onClick={() => document.dispatchEvent(new CustomEvent('open-hamburger'))}
              className="w-9 h-9 flex flex-col items-center justify-center gap-[5px] rounded-xl transition-colors hover:bg-emerald-50 active:bg-emerald-100"
              aria-label="תפריט"
            >
              <span className="w-5 h-[2px] rounded-full bg-gray-600 transition-colors" />
              <span className="w-3.5 h-[2px] rounded-full bg-gray-400 transition-colors" />
              <span className="w-5 h-[2px] rounded-full bg-gray-600 transition-colors" />
            </button>
          </div>

        </div>
      </header>

      {showAuth && (
        <AuthModal
          onClose={() => setShowAuth(false)}
          onSuccess={(u) => { setUser(u); setShowAuth(false); }}
        />
      )}
      <HamburgerMenu />
    </>
  );
}
