"use client";
import { useState, useRef, useCallback, useEffect } from "react";
import dynamic from "next/dynamic";
import { api, dealsApi } from "@/lib/api";
import { buildCartUrl, onlineSiteUrl } from "@/lib/cartTransfer";
import ListImport, { speechSupported } from "@/components/ListImport";
import { parseFreeText } from "@/lib/listImport";
import { useAuth } from "@/lib/useAuth";
import { DealModal, HotDealsSlider } from "@/components/DealModal";
import QuickAddProducts from "@/components/QuickAddProducts";
import RecipeSlider from "@/components/RecipeSlider";
import AlertsOptIn from "@/components/AlertsOptIn";
import { syncWatchList, watchItemsFromList } from "@/components/PushNotifications";
import HowItWorks from "@/components/HowItWorks";

import { useBarcodeScanner } from '@/hooks/useBarcodeScanner';
const BarcodeScanner = dynamic(() => import('@/components/BarcodeScanner'), { ssr: false });

// API host WITHOUT the /api suffix (callers append it). This was referenced
// in three places but never defined at module scope — a silent ReferenceError
// swallowed by try/catch, which killed barcode search and the list-snapshot
// image/price refresh (ignoreBuildErrors hid it from the build).
const API = (process.env.NEXT_PUBLIC_API_URL || 'https://supermarket-compare-production.up.railway.app/api').replace(/\/api$/, '');

interface Product { id: number; barcode: string; name: string; brand: string; unitQty: string; unitMeasure: string; matchScore: number; minPrice: number | null; maxPrice: number | null; storeCount: number; imageUrl?: string | null; }
interface Price { price: number; isPromo: boolean; storeId: number; storeName: string; city: string; chainName: string; subchainName?: string; dist?: number; isOnline?: boolean; deeplink?: string | null; }
interface ListItem { product: Product; qty: number; }
// what you'd actually pay: online rows include delivery (fee waived above the free threshold)
const effTotal = (s: { total: number; isOnline?: boolean; totalWithDelivery?: number | null }) =>
  (s.isOnline && s.totalWithDelivery != null) ? s.totalWithDelivery : s.total;
interface StoreResult { storeId: number; storeName: string; chainName: string; subchainName?: string; city: string; isOnline?: boolean; total: number; deliveryFee?: number | null; deliveryMinOrder?: number | null; deliveryFreeAbove?: number | null; deliveryNote?: string | null; deliveryFreeApplied?: boolean; belowMinOrder?: boolean; totalWithDelivery?: number | null; availableCount: number; missingCount: number; promoSavings?: number; promoTotal?: number; promoClubTotal?: number; dist?: number; breakdown: { productId: number; price: number; qty: number; subtotal: number }[]; }

const CHAINS: Record<string, { he: string; color: string; logo: string }> = {
  'Shufersal':    { he: 'שופרסל',        color: '#e11d48', logo: '/logos/shufersal.png' },
  'החישוק':       { he: 'החישוק', color: '#65a30d', logo: '/logos/hahishook.png' },
  'Super Pharm':  { he: 'סופר-פארם', color: '#d7282f', logo: '/logos/super-pharm.png' },
  'Rami Levy':    { he: 'רמי לוי',       color: '#2563eb', logo: '/logos/rami-levy.png' },
  'Victory':      { he: 'ויקטורי',       color: '#f59e0b', logo: '/logos/victory.png' },
  'Mega':         { he: 'מגה',           color: '#16a34a', logo: '/logos/mega.png' },
  'Osher Ad':     { he: 'אושר עד',       color: '#8b5cf6', logo: '/logos/osher-ad.png' },
  'Tiv Taam':     { he: 'טיב טעם',       color: '#ec4899', logo: '/logos/tiv-taam.png' },
  'Yochananof':   { he: 'יוחננוף',       color: '#0891b2', logo: '/logos/yochananof.png' },
  'Hazi Hinam':   { he: 'חצי חינם',      color: '#ea580c', logo: '/logos/hazi-hinam.png' },
  'Keshet Taamim':{ he: 'קשת טעמים',     color: '#059669', logo: '/logos/keshet-taamim.png' },
  'Freshmarket':  { he: 'פרשמרקט',       color: '#6366f1', logo: '/logos/freshmarket.png' },
  'Yayno Bitan':  { he: 'יינות ביתן',    color: '#dc2626', logo: '/logos/yayno-bitan.png' },
  'Dor Alon':     { he: 'דור אלון',      color: '#0d9488', logo: '/logos/alunit.png' },
  'AM-PM':         { he: 'AM-PM',         color: '#e67e00', logo: '/logos/ampm.png' },
  'אלונית':        { he: 'אלונית',        color: '#0d9488', logo: '/logos/alunit.png' },
  'דוכן':          { he: 'דוכן',          color: '#5b6b7c', logo: '/logos/dohan.png' },
  'Bareket':      { he: 'סופר ברקת',     color: '#a855f7', logo: '/logos/bareket.png' },
  'Yellow':       { he: 'ילו (כרפור)',   color: '#eab308', logo: '/logos/yellow.png' },
  'King Store':   { he: 'קינג סטור',     color: '#3b82f6', logo: '/logos/king-store.png' },
  'Mahsani Ashuk':{ he: 'מחסני השוק',    color: '#f97316', logo: '/logos/mahsani-ashuk.png' },
  'Zol Vebegadol':{ he: 'זול ובגדול',    color: '#22c55e', logo: '/logos/zol-vebegadol.png' },
  'Polizer':      { he: 'פוליצר',        color: '#14b8a6', logo: '/logos/polizer.png' },
  'City Market':  { he: 'סיטי מרקט',     color: '#6b7280', logo: '/logos/city-market.png' },
  'Good Pharm':   { he: 'גוד פארם',      color: '#10b981', logo: '/logos/Good-Pharm.png' },
  'Het Cohen':    { he: 'חט כהן',        color: '#7c3aed', logo: '/logos/Het-Cohen.png' },
  'Maayan 2000':  { he: 'מעיין 2000',    color: '#0ea5e9', logo: '/logos/maian2000.png' },
  'Meshmat Yosef':{ he: 'משמת יוסף',     color: '#d97706', logo: '' },
  'Netiv Hased':  { he: 'נתיב החסד',     color: '#be185d', logo: '/logos/Netiv-Hased.png' },
  'Salach Dabach':{ he: 'סאלח דבאח',     color: '#b45309', logo: '/logos/salach-dabach.png' },
  'Shefa Barcart Ashem': { he: 'שפע ברכת השם', color: '#7c3aed', logo: '/logos/Shefa-Barcart-Ashem.png' },
  'Shuk Ahir':     { he: 'שוק העיר',       color: '#dc2626', logo: '/logos/shuk-haeir.png' },
  'Stop Market':  { he: 'סטופ מרקט',     color: '#dc2626', logo: '/logos/stopmarket.png' },
  'Super Sapir':   { he: 'סופר ספיר',     color: '#f59e0b', logo: '/logos/Super-Sapir.png' },
  'Super Yuda':   { he: 'סופר יודה',     color: '#15803d', logo: '/logos/super-yuda.png' },
  'Wolt':         { he: 'וולט',          color: '#00c2e8', logo: '/logos/wolt.png' },
  'Super Dosh':   { he: 'סופר דוש',      color: '#7e22ce', logo: '' },
  'Carrefour':    { he: 'קרפור',         color: '#004e9f', logo: '/logos/Carrefour.png' },
};
const SUBCHAINS: Record<string, { he: string; logo: string }> = {
  'שופרסל שלי':    { he: 'שופרסל שלי',    logo: '/logos/subchains/shufersal-sheli.png' },
  'שופרסל דיל':    { he: 'שופרסל דיל',    logo: '/logos/subchains/shufersal-deal.png' },
  'שופרסל אקספרס': { he: 'שופרסל אקספרס', logo: '/logos/subchains/shufersal-express.png' },
  'יש חסד':        { he: 'יש חסד',        logo: '/logos/subchains/yesh-hesed.png' },
  'Be':            { he: 'BE',             logo: '/logos/subchains/be.png' },
  'יש חסד':        { he: 'יש חסד',         logo: '/logos/subchains/yesh-hesed.png' },
  'יוניברס':       { he: 'יוניברס',        logo: '/logos/subchains/universe.png' },
  'יש בשכונה':     { he: 'יש בשכונה',      logo: '/logos/subchains/yesh-bashchuna.png' },
  'יש Good':       { he: 'יש Good',        logo: '/logos/subchains/yesh-good.png' },
  'שערי רווחה':    { he: 'שערי רווחה',     logo: '/logos/subchains/shaarei-revaha.png' },
  'Cash&Carry':    { he: 'Cash & Carry',   logo: '/logos/subchains/cash-carry.png' },
  'AM-PM':         { he: 'AM-PM',           logo: '/logos/ampm.png' },
  'אלונית':        { he: 'אלונית',          logo: '/logos/alunit.png' },
  'דוכן':          { he: 'דוכן',            logo: '/logos/dohan.png' },
};
const chainHe = (n: string) => CHAINS[n]?.he || n;

const chainUrl = (chainName: string): string | null => {
  const n = (chainName || '').toLowerCase();
  if (n.includes('shufersal')) return 'https://www.shufersal.co.il';
  if (n.includes('rami')) return 'https://www.rami-levy.co.il';
  if (n.includes('victory')) return 'https://www.victoryonline.co.il';
  if (n.includes('yochananof')) return 'https://www.yochananof.co.il';
  if (n.includes('tiv')) return 'https://www.tivtaam.co.il';
  if (n.includes('keshet')) return 'https://www.keshet-teamim.co.il';
  if (n.includes('hazi') || n.includes('half')) return 'https://www.half-price.co.il';
  if (n.includes('mahsani')) return 'https://www.mahsaniashuk.co.il';
  if (n.includes('osher')) return 'https://www.osherad.co.il';
  if (n.includes('mega')) return 'https://www.mega.co.il';
  return null;
};

const chainClr = (n: string) => CHAINS[n]?.color || '#6b7280';
const chainLogo = (n: string) => CHAINS[n]?.logo || '';
const subchainLogo = (sub?: string) => sub ? (SUBCHAINS[sub]?.logo || '') : '';
const subchainHe = (sub?: string) => sub ? (SUBCHAINS[sub]?.he || sub) : '';

/* ---- Logo component with fallback initial ---- */
function CLogo({ name, subchain, size = 40 }: { name: string; subchain?: string; size?: number }) {
  const sLogo = subchainLogo(subchain);
  const logo = sLogo || chainLogo(name);
  const color = chainClr(name);
  const he = subchain ? subchainHe(subchain) : chainHe(name);
  const [err, setErr] = useState(false);
  if (logo && !err) return <div style={{ width: size, height: size, borderRadius: size > 40 ? 16 : 10, backgroundColor: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}><img src={logo} alt={he} width={size} height={size} onError={() => setErr(true)} className="object-contain p-1" style={{ width: size, height: size }} /></div>;
  return <span className="flex items-center justify-center text-white font-black" style={{ backgroundColor: color, width: size, height: size, borderRadius: size > 40 ? 16 : 10, fontSize: size * 0.42 }}>{he.charAt(0)}</span>;
}

/* ---- Product image with lightbox ---- */
function ProductImg({ barcode, name, size = 48, imageUrl, clickable = true }: { barcode: string; name: string; size?: number; imageUrl?: string | null; clickable?: boolean }) {
  const [err, setErr] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const proxyUrl = imageUrl && !err
    ? 'https://supermarket-compare-production.up.railway.app/api/image-proxy?u=' + encodeURIComponent(imageUrl)
    : '';
  const url = proxyUrl;

  if (!url) return (
    <div className="rounded-xl bg-stone-100 flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <span className="text-stone-300" style={{ fontSize: size * 0.45 }}>📦</span>
    </div>
  );
  return (
    <>
      <div
        onClick={clickable ? (e) => { e.stopPropagation(); setShowModal(true); } : undefined}
        className={"rounded-xl bg-stone-50 shrink-0 overflow-hidden flex items-center justify-center " + (clickable ? "cursor-zoom-in hover:ring-2 hover:ring-emerald-400/50 transition-all" : "")}
        style={{ width: size, height: size }}
      >
        <img src={url} alt={name} onError={() => setErr(true)} className="max-w-full max-h-full object-contain" />
      </div>
      {showModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={() => setShowModal(false)}>
          <div className="relative max-w-[90vw] max-h-[85vh] animate-scaleIn" onClick={e => e.stopPropagation()}>
            <button onClick={() => setShowModal(false)} className="absolute -top-3 -right-3 w-8 h-8 rounded-full bg-white shadow-lg flex items-center justify-center text-stone-500 hover:text-stone-800 text-lg font-bold z-10 transition">✕</button>
            <div className="bg-white rounded-2xl shadow-2xl p-4 flex flex-col items-center gap-3">
              <img src={url} alt={name} className="max-w-[80vw] max-h-[65vh] object-contain rounded-xl" />
              <div className="text-center">
                <div className="font-bold text-stone-800 text-sm">{name}</div>
                {barcode && <div className="text-[11px] text-stone-400 mt-0.5">ברקוד: {barcode}</div>}
              </div>
            </div>
          </div>
          <style>{`
            @keyframes scaleIn { from { opacity:0; transform:scale(0.9); } to { opacity:1; transform:scale(1); } }
            .animate-scaleIn { animation: scaleIn 0.2s ease-out; }
          `}</style>
        </div>
      )}
    </>
  );
}

/* ---- Distance helper ---- */
function distToKm(dist: number): number {
  // dist is (dlat^2 + dlng^2), approximate km using 111km per degree
  return Math.sqrt(dist) * 111;
}

/* ---- Logo scroll strip ---- */
const LOGO_LIST = Object.entries(CHAINS).filter(([k, v]) => v.logo && k !== 'Mega' && k !== 'Yellow').map(([k, v]) => ({ key: k, ...v }));
function LogoMarquee() {
  return (
    <div className="w-full overflow-x-auto py-4 -mt-2 scrollbar-hide" style={{ WebkitOverflowScrolling: 'touch' }}>
      <div className="flex gap-3 sm:gap-4 px-4 w-max mx-auto">
        {LOGO_LIST.map((c) => (
          <div key={c.key} className="shrink-0 flex flex-col items-center gap-1.5 group cursor-default">
            <div className="rounded-xl sm:rounded-2xl bg-white shadow-md border border-stone-100 p-2 sm:p-2.5 group-hover:shadow-xl group-hover:scale-105 transition-all duration-300">
              <img src={c.logo} alt={c.he} className="object-contain w-20 h-20 sm:w-24 sm:h-24" />
            </div>
            <span className="text-[10px] sm:text-xs text-stone-400 group-hover:text-stone-600 font-semibold transition-colors">{c.he}</span>
          </div>
        ))}
      </div>
      <style>{`.scrollbar-hide::-webkit-scrollbar { display: none; } .scrollbar-hide { -ms-overflow-style: none; scrollbar-width: none; }`}</style>


    </div>
  );
}

const CATS = [
  { emoji: '🥛', label: 'חלב', q: 'חלב' }, { emoji: '🍞', label: 'לחם', q: 'לחם' },
  { emoji: '🥩', label: 'בשר', q: 'עוף' }, { emoji: '🥬', label: 'ירקות', q: 'עגבניה' },
  { emoji: '🥫', label: 'שימורים', q: 'טונה' }, { emoji: '🧃', label: 'משקאות', q: 'מים מינרליים' },
  { emoji: '🍫', label: 'חטיפים', q: 'במבה' }, { emoji: '☕', label: 'קפה', q: 'קפה' },
  { emoji: '🧹', label: 'ניקיון', q: 'אקונומיקה' }, { emoji: '🧴', label: 'טיפוח', q: 'שמפו' },
  { emoji: '👶', label: 'תינוקות', q: 'חיתול' }, { emoji: '🐕', label: 'חיות', q: 'מזון כלבים' },
];



export default function Home() {

  async function handleBarcodeDetected(barcode: string) {
    setShowBarcodeScanner(false);
    setBarcodeScanning(true);
    try {
      const searchRes = await fetch(`${API}/api/search?q=${barcode}&limit=1`);
      const searchData = await searchRes.json();
      const product = searchData.results?.[0];
      if (product) {
        addToList(product);
      } else {
        alert('המוצר לא נמצא במאגר (ברקוד: ' + barcode + ')');
      }
    } catch {
      alert('שגיאה בחיפוש');
    }
    setBarcodeScanning(false);
  }

  async function scanBarcode(file: File) {
    setBarcodeScanning(true);
    try {
      try {
        const base64 = await new Promise<string>((res) => {
          const r = new FileReader();
          r.onload = () => res((r.result as string).split(',')[1]);
          r.readAsDataURL(file);
        });
        const response = await fetch('/internal/barcode-scan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ image: base64 })
        });
        const data = await response.json();
        if (data.barcode) {
          const searchRes = await fetch(`${API}/api/search?q=${data.barcode}&limit=1`);
          const searchData = await searchRes.json();
          const product = searchData.results?.[0];
          if (product) {
            addToList(product);
          } else {
            alert('המוצר לא נמצא במאגר (ברקוד: ' + data.barcode + ')');
          }
        } else {
          alert('לא זוהה ברקוד — נסה לצלם מקרוב יותר עם תאורה טובה');
        }
      } catch {
        alert('שגיאה בסריקה — נסה שוב');
      }
      setBarcodeScanning(false);
      return;
    } catch {
      setBarcodeScanning(false);
      alert('שגיאה בסריקה');
    }
  }

  const [barcodeScanning, setBarcodeScanning] = useState(false);
  const [showBarcodeScanner, setShowBarcodeScanner] = useState(false);
  const barcodeInputRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<'search' | 'list'>(() => {
    if (typeof window !== 'undefined') {
      const p = new URLSearchParams(window.location.search).get('tab');
      if (p === 'list') return 'list';
    }
    return 'search';
  });
  // the list overlay has no hero logo, so ask the header to show its own
  useEffect(() => {
    document.dispatchEvent(new CustomEvent('savy-force-logo', { detail: tab === 'list' }));
    return () => { document.dispatchEvent(new CustomEvent('savy-force-logo', { detail: false })); };
  }, [tab]);
  const [q, setQ] = useState(""); const [results, setResults] = useState<Product[]>([]); const [sel, setSel] = useState<Product | null>(null);
  const [prices, setPrices] = useState<Price[]>([]); const [loading, setLoading] = useState(false); const [pLoading, setPLoading] = useState(false);
  const [showCats, setShowCats] = useState(false); const [chainFilter, setChainFilter] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<'price' | 'stores' | 'name'>('stores'); const db = useRef<any>(null);
  const { user, syncCartToCloud, loadCartFromCloud } = useAuth();
  const [list, setList] = useState<ListItem[]>([]); const [listResults, setListResults] = useState<StoreResult[]>([]);
  const [includeClubPromos, setIncludeClubPromos] = useState(false);
  useEffect(() => { try { setIncludeClubPromos(localStorage.getItem('savy_club_promos') === '1'); } catch {} }, []);

  // Load list from localStorage on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem('savy-list');
      if (saved) { const parsed = JSON.parse(saved); if (Array.isArray(parsed) && parsed.length > 0) setList(parsed); }
    } catch {}
    // Warm up API + DB connection
    api.search('x').catch(() => {});
  }, []);

  // refresh stale list snapshots (image fixes, price moves) — items live in
  // localStorage with the imageUrl/minPrice from the moment they were added
  const listRefreshed = useRef(false);
  useEffect(() => {
    if (listRefreshed.current || !list.length) return;
    listRefreshed.current = true;
    (async () => {
      try {
        const updates = await Promise.all(list.slice(0, 40).map(async (it) => {
          if (!it.product?.id) return null;
          try {
            // by id, not barcode: weighed produce carries short store-internal
            // codes that defeat barcode search, and id is exact anyway
            const res = await fetch(`${API}/api/product/${it.product.id}`);
            if (!res.ok) return null;
            const fresh = await res.json();
            return { id: it.product.id, imageUrl: fresh.imageUrl ?? null, minPrice: fresh.minPrice };
          } catch { return null; }
        }));
        const map = new Map(updates.filter(Boolean).map((u: any) => [u.id, u]));
        if (map.size) {
          setList(prev => prev.map(it => {
            const u = map.get(it.product.id);
            return u ? { ...it, product: { ...it.product, imageUrl: u.imageUrl, minPrice: u.minPrice } } : it;
          }));
        }
      } catch {}
    })();
  }, [list.length]);
  // Sync cart with cloud after auth
  const cloudSynced = useRef(false);
  useEffect(() => {
    if (!user || cloudSynced.current) return;
    cloudSynced.current = true;
    loadCartFromCloud().then(cloudItems => {
      if (cloudItems && cloudItems.length > 0) {
        setList(cloudItems);
        localStorage.setItem('savy-list', JSON.stringify(cloudItems));
      } else if (list.length > 0) {
        syncCartToCloud(list);
      }
    });
  }, []);

  // Save list to localStorage on change
  const listLoaded = useRef(false);
  useEffect(() => {
    if (!listLoaded.current) { listLoaded.current = true; return; }
    try { localStorage.setItem('savy-list', JSON.stringify(list)); window.dispatchEvent(new CustomEvent('savy-list-changed')); } catch {}
    if (user) syncCartToCloud(list);
  }, [list]);

  // keep the price-drop watch list in sync for push subscribers (debounced;
  // no-op when there is no push subscription)
  useEffect(() => {
    const t = setTimeout(() => { syncWatchList(watchItemsFromList(list)); }, 4000);
    return () => clearTimeout(t);
  }, [list]);
  const [selImage, setSelImage] = useState<string | null>(null);
  const [productImages, setProductImages] = useState<Record<number, string>>({});
  // Load productImages from localStorage on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem('savy-images');
      if (saved) setProductImages(JSON.parse(saved));
    } catch {}
  }, []);
  // Save productImages to localStorage on change
  useEffect(() => {
    try { localStorage.setItem('savy-images', JSON.stringify(productImages)); } catch {}
  }, [productImages]);
  const [userLoc, setUserLoc] = useState<{lat: number; lng: number} | null>(() => {
    try {
      const saved = localStorage.getItem('savy-loc');
      return saved ? JSON.parse(saved) : null;
    } catch { return null; }
  });
  const [promoModal, setPromoModal] = useState<any>(null);
  const { isOpen: scannerOpen, open: openScanner, close: closeScanner, handleScan } = useBarcodeScanner();
  const [locStatus, setLocStatus] = useState<'idle'|'loading'|'granted'|'denied'>('idle');
  const [locMode, setLocMode] = useState<'nearby'|'cheapest'|'bychain'>('nearby');
  const [chainResults, setChainResults] = useState<any[]>([]);
  const [chainLoading, setChainLoading] = useState(false);
  const [radius, setRadius] = useState<number>(10);
  const [toast, setToast] = useState(""); const [sharing, setSharing] = useState(false); const [listLoading, setListLoading] = useState(false); const [expandedStore, setExpandedStore] = useState<number | null>(null);

  // Re-fetch prices when mode changes
  useEffect(() => {
    if (sel) pick(sel);
  }, [locMode]);

  // Request geolocation on mount - silently, don't auto-switch
  useEffect(() => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => { const loc = { lat: pos.coords.latitude, lng: pos.coords.longitude }; setUserLoc(loc); setLocStatus('granted'); try { localStorage.setItem('savy-loc', JSON.stringify(loc)); } catch {} },
        () => { setLocStatus('idle'); },
        { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 }
      );
    }
  }, []);

  // ✅ FIXED: AbortError is ignored — only the last search request wins
  const search = useCallback((v: string) => {
    if (!v.trim()) { setResults([]); return; }
    setLoading(true);
    setSortBy('stores');
    api.search(v)
      .then((d: any) => setResults(d.results || []))
      .catch((err: any) => {
        // Ignore abort errors — they're intentional (new search started)
        if (err?.name !== 'AbortError') {
          setResults([]);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const onInput = (v: string) => { setQ(v); clearTimeout(db.current); db.current = setTimeout(() => search(v), 300); };
  // desktop header search lands here as /?q=...
  useEffect(() => { try { const qq = new URLSearchParams(window.location.search).get('q'); if (qq) { onInput(qq); window.history.replaceState(null, '', '/'); } } catch {} }, []);
  const pick = (p: Product) => {
    setSel(p); setPLoading(true); setChainFilter(null);
    setSelImage(productImages[p.id] || p.imageUrl || null);
    const useLoc = locMode === 'nearby' && userLoc;
    api.prices(p.id, useLoc ? userLoc.lat : undefined, useLoc ? userLoc.lng : undefined, useLoc ? radius : undefined).then((d: any) => {
      // Fallback: if no results with location, retry without
      if ((!d.prices || d.prices.length === 0) && useLoc) {
        api.prices(p.id).then((d2: any) => {
          setPrices(d2.prices || []);
          if (d2.imageUrl) { setSelImage(d2.imageUrl); setProductImages(prev => ({ ...prev, [p.id]: d2.imageUrl })); }
        }).catch(() => {});
      } else {
        setPrices(d.prices || []);
        if (d.imageUrl) { setSelImage(d.imageUrl); setProductImages(prev => ({ ...prev, [p.id]: d.imageUrl })); }
        else if (!p.imageUrl) {
          api.image(p.id).then((img: any) => {
            if (img.imageUrl) { setSelImage(img.imageUrl); setProductImages(prev => ({ ...prev, [p.id]: img.imageUrl })); }
          }).catch(() => {});
        }
      }
    }).catch(() => {}).finally(() => setPLoading(false));
  };
  const addToList = (p: Product) => { setList(prev => { const ex = prev.find(i => i.product.id === p.id); if (ex) return prev.map(i => i.product.id === p.id ? { ...i, qty: i.qty + 1 } : i); return [...prev, { product: p, qty: 1 }]; }); setToast(p.name); setTimeout(() => setToast(""), 2000); };
  const bulkAddToList = (rows: { product: Product; qty: number }[]) => {
    setList(prev => {
      const next = [...prev];
      for (const r of rows) {
        const idx = next.findIndex(i => i.product.id === r.product.id);
        if (idx >= 0) next[idx] = { ...next[idx], qty: next[idx].qty + r.qty };
        else next.push({ product: r.product, qty: r.qty });
      }
      return next;
    });
    setToast(`${rows.length} מוצרים נוספו לרשימה 🎉`); setTimeout(() => setToast(""), 2500);
  };
  const [importOpen, setImportOpen] = useState(false);
  const [importInitial, setImportInitial] = useState("");
  const [importVoice, setImportVoice] = useState(false);
  const heroListening = false;
  // the mic opens the full list-dictation flow: speak item after item,
  // each becomes a chip, then per-item alternatives before adding
  const heroVoice = () => { setImportInitial(""); setImportVoice(true); setImportOpen(true); };
  const removeFromList = (id: number) => setList(prev => prev.filter(i => i.product.id !== id));
  const updateQty = (id: number, qty: number) => { if (qty <= 0) { removeFromList(id); return; } setList(prev => prev.map(i => i.product.id === id ? { ...i, qty } : i)); };

  const shareList = async () => {
    if (!list.length) return;
    setSharing(true);
    // פתח חלון מיד (לפני async) כדי לעבוד ב-iOS Safari
    const win = window.open('', '_blank');
    try {
      const API = process.env.NEXT_PUBLIC_API || 'https://supermarket-compare-production.up.railway.app';
      const res = await fetch(`${API}/api/shared-list`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: list.map(i => ({ productId: i.product.id, name: i.product.name, barcode: i.product.barcode, brand: i.product.brand, qty: i.qty, minPrice: i.product.minPrice })) }) });
      const data = await res.json();
      if (data.id) {
        const url = `${window.location.origin}/list/${data.id}`;
        const cheapest = listResults[0];
        const chainHe = (name: string) => CHAINS[name]?.he || name;
        const cheapestText = cheapest ? `\n─────────────────────\n🏆 הכי זול: ₪${cheapest.total.toFixed(0)} ב${chainHe(cheapest.subchainName || cheapest.chainName)}` : '';
        const text = `🛒 *רשימת קניות - סאבי*\n─────────────────────\n${list.map(i => `☐ ${i.product.name}${i.qty > 1 ? ` (x${i.qty})` : ''}`).join('\n')}${cheapestText}\n─────────────────────\n👉 ${url}`;
        if (win) win.location.href = `https://wa.me/?text=${encodeURIComponent(text)}`;
        else window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
      } else { win?.close(); }
    } catch { win?.close(); setToast('שגיאה בשיתוף'); setTimeout(() => setToast(''), 2000); }
    setSharing(false);
  };

  useEffect(() => {
    if (locMode !== 'bychain') return;
    if (!list.length) { setChainResults([]); return; }
    setChainLoading(true);
    fetch((process.env.NEXT_PUBLIC_API_URL || 'https://supermarket-compare-production.up.railway.app/api') + '/list/by-chain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: list.map(i => ({ productId: i.product.id, qty: i.qty })) })
    }).then(r => r.json()).then(d => setChainResults(d.chains || [])).catch(() => {}).finally(() => setChainLoading(false));
  }, [list, locMode]);

  useEffect(() => { if (!list.length) { setListResults([]); return; } setListLoading(true); const useLoc = locMode === 'nearby' && userLoc; api.list(list.map(i => ({ productId: i.product.id, qty: i.qty })), useLoc ? userLoc.lat : undefined, useLoc ? userLoc.lng : undefined, locMode === 'nearby' ? radius : undefined).then((d: any) => setListResults(d.bestStoreCandidates || [])).catch(() => {}).finally(() => setListLoading(false)); }, [list, locMode, radius, userLoc]);

  // refetch selected-product prices when the radius changes — the API caps at 50 rows,
  // so widening the radius must go back to the server, not just re-filter locally
  useEffect(() => {
    if (!sel || locMode !== 'nearby' || !userLoc) return;
    setPLoading(true);
    api.prices(sel.id, userLoc.lat, userLoc.lng, radius)
      .then((d: any) => setPrices(d.prices || []))
      .catch(() => {})
      .finally(() => setPLoading(false));
  }, [radius, locMode, userLoc]);

  const fp = prices.filter((p: Price) => {
    if (chainFilter && p.chainName !== chainFilter) return false;
    if (locMode === 'nearby' && p.dist !== undefined && p.dist !== null) {
      const km = distToKm(p.dist);
      if (km > radius) return false;
    }
    return true;
  }).sort((a, b) => a.price - b.price);
  const uChains = [...new Set(prices.map((p: Price) => p.chainName))].sort();
  const sorted = [...results].sort((a, b) => sortBy === 'price' ? (a.minPrice || 999) - (b.minPrice || 999) : sortBy === 'stores' ? (b.storeCount || 0) - (a.storeCount || 0) : a.name.localeCompare(b.name, 'he'));
  const cheap = fp.length ? Math.min(...fp.map(p => p.price)) : 0;
  const exp = fp.length ? Math.max(...fp.map(p => p.price)) : 0;

  return (
    <div className="pb-24">
      {/* Toast */}
      <ListImport open={importOpen} initialText={importInitial} autoVoice={importVoice} onClose={() => { setImportOpen(false); setImportVoice(false); }} onAdd={(rows) => bulkAddToList(rows as any)} />
      {toast && <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50"><div className="bg-stone-900 text-white px-5 py-2.5 rounded-xl shadow-2xl text-sm flex items-center gap-2"><span className="w-5 h-5 rounded-full bg-emerald-500 flex items-center justify-center text-[10px]">✓</span>{toast}{toast.includes('נוספו') ? '' : ' נוסף לרשימה'}</div></div>}

      {/* Hamburger Menu Button */}
      {!q.trim() && !sel && (<>
      {/* Hero */}
      <section className="relative overflow-hidden pt-4 pb-3 px-4">
        {/* רקע דקורטיבי */}
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute -top-20 -right-20 w-64 h-64 bg-emerald-100/60 rounded-full blur-3xl" />
          <div className="absolute -top-10 -left-20 w-48 h-48 bg-teal-100/40 rounded-full blur-3xl" />
        </div>

        <div className="relative text-center max-w-lg mx-auto">
          {/* לוגו */}
          <div className="flex justify-center mb-3">
            <img src="/icons/savy-logo.png" alt="Savy" className="h-14 sm:h-24 object-contain drop-shadow-sm" />
          </div>

          {/* כותרת */}
          <h1 className="font-black text-3xl sm:text-4xl tracking-tight text-stone-800 leading-tight mb-2">
            כמה אתם <span className="relative inline-block">
              <span className="bg-gradient-to-l from-emerald-600 to-teal-500 bg-clip-text text-transparent">באמת</span>
              <svg className="absolute -bottom-1 right-0 left-0 w-full" height="4" viewBox="0 0 100 4" preserveAspectRatio="none">
                <path d="M0,3 Q50,0 100,3" stroke="url(#g)" strokeWidth="2.5" fill="none" strokeLinecap="round"/>
                <defs><linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stopColor="#059669"/><stop offset="100%" stopColor="#0d9488"/></linearGradient></defs>
              </svg>
            </span> משלמים?
          </h1>

          {/* סטטיסטיקות */}
          <div className="flex justify-center gap-4 mt-3">
            <div className="bg-white/80 backdrop-blur-sm border border-stone-100 rounded-2xl px-4 py-2.5 shadow-sm">
              <div className="font-black text-lg text-emerald-600 leading-none">30+</div>
              <div className="text-[10px] text-stone-400 mt-0.5">רשתות</div>
            </div>
            <div className="bg-white/80 backdrop-blur-sm border border-stone-100 rounded-2xl px-4 py-2.5 shadow-sm">
              <div className="font-black text-lg text-emerald-600 leading-none">8.6M</div>
              <div className="text-[10px] text-stone-400 mt-0.5">מחירים</div>
            </div>
            <div className="bg-white/80 backdrop-blur-sm border border-stone-100 rounded-2xl px-4 py-2.5 shadow-sm">
              <div className="font-black text-lg text-emerald-600 leading-none">חינם</div>
              <div className="text-[10px] text-stone-400 mt-0.5">לגמרי</div>
            </div>
          </div>
        </div>
      </section>
      </>)}


      {/* Logo Marquee */}
      {/* Tabs */}
      <div className="flex justify-center px-4 mb-3 mt-1">
        <div className="flex bg-gray-100 rounded-2xl p-1 gap-1 w-full max-w-sm">
          <button onClick={() => setTab('search')}
            className={"flex-1 flex items-center justify-center gap-2 py-3.5 rounded-xl text-sm font-bold transition-all duration-200 " +
              (tab === 'search' ? "bg-white text-gray-900 shadow-sm" : "text-gray-400 hover:text-gray-600")}>
            <div className={"w-6 h-6 rounded-lg flex items-center justify-center " + (tab === 'search' ? "bg-emerald-500" : "bg-transparent")}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none">
                <circle cx="11" cy="11" r="7" stroke={tab === 'search' ? 'white' : 'currentColor'} strokeWidth="2.5"/>
                <path d="M21 21L16.65 16.65" stroke={tab === 'search' ? 'white' : 'currentColor'} strokeWidth="2.5" strokeLinecap="round"/>
              </svg>
            </div>
            חיפוש מוצר
          </button>
          <button onClick={() => setTab('list')}
            className={"flex-1 flex items-center justify-center gap-2 py-3.5 rounded-xl text-sm font-bold transition-all duration-200 relative " +
              (tab === 'list' ? "bg-white text-gray-900 shadow-sm" : "text-gray-400 hover:text-gray-600")}>
            <div className={"w-6 h-6 rounded-lg flex items-center justify-center " + (tab === 'list' ? "bg-emerald-500" : "bg-transparent")}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none">
                <path d="M9 6h11M9 12h11M9 18h11" stroke={tab === 'list' ? 'white' : 'currentColor'} strokeWidth="2" strokeLinecap="round"/>
                <circle cx="4" cy="6" r="1.5" fill={tab === 'list' ? 'white' : 'currentColor'}/>
                <circle cx="4" cy="12" r="1.5" fill={tab === 'list' ? 'white' : 'currentColor'}/>
                <circle cx="4" cy="18" r="1.5" fill={tab === 'list' ? 'white' : 'currentColor'}/>
              </svg>
            </div>
            רשימת קניות
            {list.length > 0 && <span className="absolute -top-1.5 -left-1.5 bg-emerald-500 text-white text-[10px] w-5 h-5 rounded-full flex items-center justify-center font-black shadow">{list.length}</span>}
          </button>
        </div>
      </div>
      {/* ==================== SEARCH TAB ==================== */}
      <div>
        <div className="max-w-2xl mx-auto px-4 mb-4">
          {!q.trim() && !sel && (
            <p className="text-center text-sm font-bold text-stone-600 mb-2">מה בודקים היום? 👇</p>
          )}
          <div className="rounded-[21px] p-[3px] bg-gradient-to-l from-emerald-400 via-teal-400 to-emerald-500 shadow-xl shadow-emerald-500/25">
            <div className="relative bg-white rounded-[18px]">
              <input value={q} onChange={e => onInput(e.target.value)} placeholder="חלב, במבה, שמפו, או ברקוד..." className="w-full px-4 py-5 pr-14 pl-[5.5rem] rounded-[18px] bg-white border-0 text-lg font-medium focus:outline-none placeholder:text-gray-300" />
              <button onClick={heroVoice} className={"absolute left-12 top-1/2 -translate-y-1/2 p-1.5 transition-colors rounded-lg " + (heroListening ? "text-red-500 animate-pulse" : "text-gray-300 hover:text-emerald-500")} aria-label="חיפוש קולי">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v1a7 7 0 0014 0v-1"/><path d="M12 18v4"/></svg>
              </button>
              <button onClick={openScanner} className="absolute left-3 top-1/2 -translate-y-1/2 p-1.5 text-gray-300 hover:text-emerald-500 transition-colors rounded-lg" aria-label="סרוק ברקוד"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M3 5h2v14H3zM7 5h1v14H7zM10 5h2v14h-2zM14 5h1v14h-1zM17 5h1v14h-1zM20 5h1v14h-1z"/><path d="M1 3h4v3" strokeWidth="2"/><path d="M23 3h-4v3" strokeWidth="2"/><path d="M1 21h4v-3" strokeWidth="2"/><path d="M23 21h-4v-3" strokeWidth="2"/></svg></button>
              <div className="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-xl flex items-center justify-center" style={{background:'linear-gradient(135deg,#10b981,#059669)'}}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
        <circle cx="11" cy="11" r="7" stroke="white" strokeWidth="2.5"/>
        <path d="M21 21L16.65 16.65" stroke="white" strokeWidth="2.5" strokeLinecap="round"/>
      </svg>
    </div>
            </div>
          </div>
          <div className="flex items-center justify-center gap-2 mt-2.5">
            <button onClick={() => { setImportInitial(""); setImportVoice(false); setImportOpen(true); }}
              className="flex items-center gap-1.5 text-[11px] font-bold text-stone-500 bg-white border border-stone-200 hover:border-emerald-300 hover:text-emerald-700 rounded-full px-3 py-1.5 transition shadow-sm">
              📋 הדביקו או צלמו רשימת קניות
            </button>
            <button onClick={heroVoice}
              className="flex items-center gap-1.5 text-[11px] font-bold text-stone-500 bg-white border border-stone-200 hover:border-emerald-300 hover:text-emerald-700 rounded-full px-3 py-1.5 transition shadow-sm">
              🎤 תגידו רשימה בקול
            </button>
          </div>
        </div>
        {!q.trim() && !sel && <QuickAddProducts onAdd={(p) => addToList(p)} />}
        <div className="max-w-2xl mx-auto px-4">
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button onClick={() => { if (userLoc) { setLocStatus('granted'); setLocMode('nearby'); } else { setLocStatus('loading'); setLocMode('nearby'); navigator.geolocation?.getCurrentPosition((pos) => { setUserLoc({lat: pos.coords.latitude, lng: pos.coords.longitude}); setLocStatus('granted'); }, () => { setLocStatus('denied'); setLocMode('cheapest'); }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 }); } }} className={"flex flex-col items-center gap-1.5 py-3 px-2 rounded-2xl border-2 transition-all " + (locMode === 'nearby' ? "bg-emerald-500 border-emerald-500 shadow-lg" : locStatus === 'loading' ? "bg-amber-50 border-amber-300 animate-pulse" : "bg-white border-gray-100 hover:border-emerald-200")}>
              <div className={"w-9 h-9 rounded-xl flex items-center justify-center " + (locMode === 'nearby' ? "bg-white/20" : "bg-gray-50")}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                  <circle cx="12" cy="10" r="3" stroke={locMode === 'nearby' ? 'white' : '#6b7280'} strokeWidth="2"/>
                  <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z" stroke={locMode === 'nearby' ? 'white' : '#6b7280'} strokeWidth="2"/>
                </svg>
              </div>
              <span className={"text-xs font-bold tracking-tight " + (locMode === 'nearby' ? "text-white" : "text-gray-700")}>{locStatus === 'loading' ? 'מאתר...' : 'הכי זול ליד'}</span>
              <span className={"text-[10px] " + (locMode === 'nearby' ? "text-white/70" : "text-gray-400")}>לפי מיקום</span>
            </button>
            <button onClick={() => setLocMode('cheapest')} className={"flex flex-col items-center gap-1.5 py-3 px-2 rounded-2xl border-2 transition-all " + (locMode === 'cheapest' ? "bg-emerald-500 border-emerald-500 shadow-lg" : "bg-white border-gray-100 hover:border-emerald-200")}>
              <div className={"w-9 h-9 rounded-xl flex items-center justify-center " + (locMode === 'cheapest' ? "bg-white/20" : "bg-gray-50")}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                  <path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z" stroke={locMode === 'cheapest' ? 'white' : '#6b7280'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </div>
              <span className={"text-xs font-bold tracking-tight " + (locMode === 'cheapest' ? "text-white" : "text-gray-700")}>הכי זול בארץ</span>
              <span className={"text-[10px] " + (locMode === 'cheapest' ? "text-white/70" : "text-gray-400")}>כל הסניפים</span>
            </button>
          </div>
          {locMode === 'nearby' && (
            <div className="mt-3 mx-auto max-w-sm">
              <div className="bg-white rounded-2xl border border-stone-100 shadow-sm px-5 py-4">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold text-stone-400">📍 רדיוס חיפוש</span>
                  <span className="font-mono font-black text-lg text-emerald-600">{radius} <span className="text-xs font-semibold text-stone-400">ק״מ</span></span>
                </div>
                <div className="relative">
                  <div className="h-1.5 bg-stone-100 rounded-full overflow-hidden">
                    <div className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 rounded-full transition-all duration-300 mr-auto" style={{ width: `${(([1,3,5,10,15,20,30,50].indexOf(radius) + 1) / 8) * 100}%`, marginRight: 0, marginLeft: 'auto' }} />
                  </div>
                  <input
                    aria-label="רדיוס חיפוש בקילומטרים"
                    type="range"
                    min={0}
                    max={7}
                    value={[1,3,5,10,15,20,30,50].indexOf(radius)}
                    onChange={e => setRadius([1,3,5,10,15,20,30,50][7 - parseInt(e.target.value)])} dir="ltr"
                    className="absolute inset-0 w-full opacity-0 cursor-pointer"
                    style={{ height: '36px', top: '-14px' }}
                  />
                  <div
                    className="absolute top-1/2 -translate-y-1/2 w-5 h-5 bg-white border-2 border-emerald-500 rounded-full shadow-md transition-all duration-300 pointer-events-none"
                    style={{ right: `calc(${([1,3,5,10,15,20,30,50].indexOf(radius) / 7) * 100}% - 10px)`, left: 'auto' }}
                  />
                </div>
                <div className="flex justify-between mt-2 px-0.5">
                  {[1,3,5,10,15,20,30,50].map((v, i) => (
                    <button key={v} onClick={() => setRadius(v)} className={"text-[10px] font-bold transition-colors " + (radius === v ? "text-emerald-600" : "text-stone-500 hover:text-stone-700")}>{v}</button>
                  ))}
                </div>
              </div>
            </div>
          )}
          <div className="mt-4">
            <p className="text-[11px] font-semibold text-gray-400 mb-2.5 px-1 uppercase tracking-wide">חיפושים פופולריים</p>
            <div className="flex gap-2 overflow-x-auto pb-1" style={{scrollbarWidth:'none'}}>
              {[{e:'🥛',l:'חלב',q:'חלב'},{e:'🍞',l:'לחם',q:'לחם'},{e:'🥚',l:'ביצים',q:'ביצים'},{e:'🍫',l:'במבה',q:'במבה'},{e:'☕',l:'קפה',q:'קפה'},{e:'🧴',l:'שמפו',q:'שמפו'},{e:'🛢️',l:'שמן',q:'שמן'},{e:'🍚',l:'אורז',q:'אורז'},{e:'🍝',l:'פסטה',q:'פסטה'},{e:'🧀',l:'גבינה',q:'גבינה'},{e:'🥩',l:'עוף',q:'עוף'},{e:'🥤',l:'קולה',q:'קולה'}].map(qs => (
                <button key={qs.q} onClick={() => { setQ(qs.q); search(qs.q); setSortBy('stores'); }} className="flex-shrink-0 flex flex-col items-center gap-1.5 bg-white border-2 border-gray-100 rounded-2xl px-3.5 py-2.5 hover:border-emerald-400 hover:bg-emerald-50 hover:-translate-y-0.5 transition-all">
                  <span className="text-2xl leading-none">{qs.e}</span>
                  <span className="text-[11px] font-semibold text-gray-700 whitespace-nowrap">{qs.l}</span>
                </button>
              ))}
              <button onClick={() => setShowCats(p => !p)} className={"flex-shrink-0 flex flex-col items-center gap-1.5 border-2 rounded-2xl px-3.5 py-2.5 transition-all " + (showCats ? "border-emerald-400 bg-emerald-50" : "bg-white border-gray-100 hover:border-emerald-400")}>
                <span className="text-2xl leading-none">📂</span>
                <span className="text-[11px] font-semibold text-gray-700 whitespace-nowrap">קטגוריות</span>
              </button>
            </div>
          </div>
          {showCats && <div className="mt-3 grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2">{CATS.map(c => (<button key={c.label} onClick={() => { setQ(c.q); search(c.q); setShowCats(false); setSortBy('stores'); }} className="flex flex-col items-center gap-1.5 p-3.5 sm:p-3 rounded-xl bg-white border border-stone-100 hover:border-emerald-400 hover:bg-emerald-50 transition"><span className="text-2xl">{c.emoji}</span><span className="text-xs sm:text-[11px] font-semibold text-stone-500">{c.label}</span></button>))}</div>}
        </div>

        {results.length > 0 && <div className="max-w-2xl mx-auto mt-4 flex items-center gap-2 px-4">
          <span className="text-stone-500 text-sm sm:text-xs">מיון:</span>
          {([['price','מחיר'],['stores','חנויות'],['name','א-ב']] as const).map(([k,l]) => (<button key={k} onClick={() => setSortBy(k)} className={"px-4 sm:px-3 py-2 sm:py-1.5 rounded-lg text-sm sm:text-xs font-semibold transition " + (sortBy === k ? "bg-stone-900 text-white" : "bg-white text-stone-400 border border-stone-200")}>{l}</button>))}
          <span className="text-stone-500 text-sm sm:text-xs mr-auto">{results.length} תוצאות</span>
        </div>}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mt-4 px-4">
          {/* Results */}
          <div className="space-y-2">
            {loading && (
              <div className="text-center py-16">
                <div className="inline-flex flex-col items-center gap-3">
                  <div className="relative w-14 h-14">
                    <div className="absolute inset-0 rounded-full border-[3px] border-emerald-100" />
                    <div className="absolute inset-0 rounded-full border-[3px] border-transparent border-t-emerald-500 animate-spin" />
                    <div className="absolute inset-0 flex items-center justify-center">
                      <img src="/icons/savy-logo.png" alt="" className="w-8 h-8 object-contain" />
                    </div>
                  </div>
                  <p className="text-sm text-stone-400 font-medium animate-pulse">מחפש את המחיר הטוב ביותר...</p>
                </div>
              </div>
            )}
            {sorted.map((p: Product) => (
              <div key={p.id} className={"group rounded-xl transition-all bg-white border " + (sel?.id === p.id ? "border-emerald-500 shadow-md ring-1 ring-emerald-500/20" : "border-stone-100 hover:border-stone-200 hover:shadow-sm")}>
                <button onClick={() => pick(p)} className="w-full text-right p-4 sm:p-3.5">
                  <div className="flex items-center gap-3">
                    <ProductImg barcode={p.barcode} name={p.name} size={60} imageUrl={productImages[p.id] || p.imageUrl} />
                    <div className="flex-1"><div className="font-bold text-stone-800 text-base sm:text-sm leading-snug">{p.name}</div><div className="text-sm sm:text-xs text-stone-400 mt-0.5">{p.brand}{p.unitQty && p.unitQty !== '0' ? ` · ${p.unitQty} ${p.unitMeasure}` : ''}</div></div>
                    <div className="text-left shrink-0 flex items-center gap-2 sm:gap-3">
                      <div>{p.minPrice && <div className="font-mono font-black text-xl sm:text-lg text-emerald-600 leading-none">₪{Number(p.minPrice).toFixed(2)}</div>}{p.storeCount > 0 && <div className="text-xs sm:text-[11px] text-stone-400 mt-0.5">{p.storeCount} חנויות</div>}</div>
                      <span className="text-stone-200 group-hover:text-stone-400 transition text-lg">‹</span>
                    </div>
                  </div>
                </button>
                <div className="px-4 pb-3 -mt-1 flex items-center gap-2"><button onClick={() => addToList(p)} className="text-sm sm:text-xs px-5 sm:px-4 py-2 sm:py-1.5 rounded-lg bg-emerald-50 text-emerald-600 font-semibold hover:bg-emerald-100 transition">+ לרשימה</button><a href={`/product/${p.id}`} className="text-sm sm:text-xs px-4 sm:px-3 py-2 sm:py-1.5 rounded-lg bg-stone-50 text-stone-400 font-semibold hover:bg-stone-100 hover:text-stone-600 transition flex items-center gap-1">דף מוצר <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg></a></div>
              </div>
            ))}
            {!loading && !q.trim() && (
              <div className="text-center pt-8 pb-2">
                <p className="text-stone-400 text-sm font-medium">חפשו מוצר לפי שם או ברקוד</p>
                <p className="text-stone-400 text-xs mt-1">למשל: חלב, במבה, שמפו...</p>
              </div>
            )}
            {!loading && q.trim() && !results.length && (
              <div className="text-center py-16">
                <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-stone-50 flex items-center justify-center">
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none">
                    <circle cx="11" cy="11" r="7" stroke="#d1d5db" strokeWidth="2"/>
                    <path d="M21 21L16.65 16.65" stroke="#d1d5db" strokeWidth="2" strokeLinecap="round"/>
                    <path d="M8 11H14" stroke="#d1d5db" strokeWidth="2" strokeLinecap="round"/>
                  </svg>
                </div>
                <p className="text-stone-400 text-sm font-medium">לא מצאנו תוצאות עבור "{q}"</p>
                <p className="text-stone-400 text-xs mt-1">נסו לחפש בשם אחר או ברקוד</p>
              </div>
            )}
          </div>

          {/* Price panel - desktop: side panel, mobile: bottom sheet */}
          <div className="hidden lg:block">{sel ? (<div className="rounded-xl bg-white border border-stone-100 shadow-sm overflow-hidden sticky top-16">
            <div className="p-5 border-b border-stone-100">
              <div className="flex items-start gap-4">
                <ProductImg barcode={sel.barcode} name={sel.name} size={72} imageUrl={selImage} />
                <div className="min-w-0 flex-1">
                  <div className="font-black text-xl text-stone-800 leading-snug">{sel.name}</div>
                  <div className="text-sm text-stone-400 mt-1">{sel.brand}{sel.barcode && ` · ${sel.barcode}`}</div>
                  {fp.length > 0 && <div className="mt-2 flex items-baseline gap-2"><span className="font-mono font-black text-3xl text-emerald-600">₪{cheap.toFixed(2)}</span>{exp > cheap && <span className="text-sm text-stone-400">— ₪{exp.toFixed(2)} ({((exp - cheap) / cheap * 100).toFixed(0)}% הפרש)</span>}</div>}
                </div>
              </div>
            </div>
            {uChains.length > 1 && <div className="px-4 py-3 bg-stone-50/80 border-b flex flex-wrap gap-1.5">
              <button onClick={() => setChainFilter(null)} className={"px-3 py-1 rounded text-xs font-semibold transition " + (!chainFilter ? "bg-stone-900 text-white" : "text-stone-400 hover:text-stone-600")}>הכל</button>
              {uChains.map((ch: string) => (<button key={ch} onClick={() => setChainFilter(chainFilter === ch ? null : ch)} className={"px-3 py-1 rounded text-xs font-semibold transition flex items-center gap-1.5 " + (chainFilter === ch ? "text-white" : "text-stone-400 hover:text-stone-600")} style={chainFilter === ch ? { backgroundColor: chainClr(ch) } : {}}>
                <CLogo name={ch} size={18} />{chainHe(ch)}
              </button>))}
            </div>}
            <div className="max-h-[52vh] overflow-y-auto divide-y divide-stone-50">
              {pLoading ? <div className="p-10 text-center">
                  <div className="relative w-12 h-12 mx-auto">
                    <div className="absolute inset-0 rounded-full border-2 border-emerald-100" />
                    <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-emerald-500 animate-spin" />
                    <div className="absolute inset-0 flex items-center justify-center">
                      <img src="/icons/savy-logo.png" alt="" className="w-7 h-7 object-contain" />
                    </div>
                  </div>
                  <p className="text-xs text-stone-300 mt-3 animate-pulse">משווה מחירים...</p>
                </div> :
              !fp.length ? <div className="p-10 text-center text-stone-300 text-sm">אין מחירים</div> :
              fp.map((p: Price, i: number) => (
                <div key={i} className={"flex items-center justify-between px-5 py-4 transition hover:bg-stone-50 " + (i === 0 ? "bg-emerald-50/40" : "")}>
                  <div className="flex items-center gap-3">
                    <CLogo name={p.chainName} subchain={p.subchainName} size={80} />
                    <div>
                      <div className="font-bold text-base text-stone-700 flex items-center gap-1.5">{p.subchainName ? subchainHe(p.subchainName) : chainHe(p.chainName)}{p.isOnline && <span className="text-[9px] font-bold bg-sky-100 text-sky-700 px-1.5 py-0.5 rounded-full">🚚 אונליין</span>}</div>
                      <div className="text-sm text-stone-400">
                        {p.storeName}{p.city && p.city !== '0' && !p.city.match(/^\d+$/) && ` · ${p.city}`}
                        {p.dist !== undefined && p.dist !== null && <span className="text-blue-400 mr-1"> · {distToKm(p.dist).toFixed(1)} ק״מ</span>}
                        {cheap > 0 && p.price > cheap && <span className="text-red-400 mr-1"> +{((p.price - cheap) / cheap * 100).toFixed(0)}%</span>}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5"><div className={"font-mono font-black text-xl " + (i === 0 ? "text-emerald-600" : "text-stone-700")}>₪{Number(p.price).toFixed(2)}</div>{p.deeplink && <a href={p.deeplink} target="_blank" rel="noopener nofollow" onClick={(e) => e.stopPropagation()} className="text-[10px] font-bold bg-sky-600 text-white px-2 py-0.5 rounded-full leading-none hover:bg-sky-700 transition-colors">להזמנה</a>}{p.isPromo && <button onClick={(e) => { e.stopPropagation(); fetch(`${process.env.NEXT_PUBLIC_API_URL}/deals?chain=${encodeURIComponent(p.chainName)}&limit=5`).then(r=>r.json()).then(data=>{ const deal = data.deals?.[0]; if(deal) setPromoModal(deal); else alert('לא נמצאו מבצעים לרשת זו'); }); }} className="text-[10px] font-bold bg-red-500 text-white px-1.5 py-0.5 rounded-full leading-none hover:bg-red-600 transition-colors cursor-pointer">🔥 מבצע</button>}</div>
                </div>
              ))}
            </div>
          </div>) : <div className="text-center py-24"><div className="text-3xl mb-2 opacity-20">📊</div><div className="text-stone-300 text-sm">בחרו מוצר</div></div>}</div>
        </div>

        {/* recipe showcase — full page width, outside the two-column grid */}
        {!q.trim() && !sel && <RecipeSlider />}

        {/* Mobile bottom sheet for price panel */}
        {promoModal && <DealModal deal={promoModal} onClose={() => setPromoModal(null)} onAddToList={() => {}} />}
      {sel && <div className="lg:hidden fixed inset-0 z-40" onClick={() => setSel(null)}>
          <div className="absolute inset-0 bg-black/30" />
          <div className="absolute bottom-0 left-0 right-0 bg-white rounded-t-2xl shadow-2xl max-h-[85vh] overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="flex justify-center py-2"><div className="w-10 h-1 rounded-full bg-stone-300" /></div>
            <div className="p-4 border-b border-stone-100">
              <div className="flex items-start gap-3">
                <ProductImg barcode={sel.barcode} name={sel.name} size={56} imageUrl={selImage} />
                <div className="min-w-0 flex-1">
                  <div className="font-black text-base text-stone-800 leading-snug">{sel.name}</div>
                  <div className="text-xs text-stone-400 mt-1">{sel.brand}</div>
                  {fp.length > 0 && <div className="mt-1.5 flex items-baseline gap-2"><span className="font-mono font-black text-2xl text-emerald-600">₪{cheap.toFixed(2)}</span>{exp > cheap && <span className="text-xs text-stone-400">— ₪{exp.toFixed(2)}</span>}</div>}
                </div>
                <button onClick={() => setSel(null)} className="text-stone-400 text-xl p-1">✕</button>
              </div>
            </div>
            {uChains.length > 1 && <div className="px-4 py-2 bg-stone-50/80 border-b flex flex-wrap gap-1.5">
              <button onClick={() => setChainFilter(null)} className={"px-2.5 py-1 rounded text-xs font-semibold transition " + (!chainFilter ? "bg-stone-900 text-white" : "text-stone-400")}>הכל</button>
              {uChains.map((ch: string) => (<button key={ch} onClick={() => setChainFilter(chainFilter === ch ? null : ch)} className={"px-2.5 py-1 rounded text-xs font-semibold transition flex items-center gap-1 " + (chainFilter === ch ? "text-white" : "text-stone-400")} style={chainFilter === ch ? { backgroundColor: chainClr(ch) } : {}}>
                <CLogo name={ch} size={16} />{chainHe(ch)}
              </button>))}
            </div>}
            <div className="overflow-y-auto divide-y divide-stone-50" style={{ maxHeight: 'calc(85vh - 200px)' }}>
              {pLoading ? <div className="p-10 text-center">
                  <div className="relative w-12 h-12 mx-auto">
                    <div className="absolute inset-0 rounded-full border-2 border-emerald-100" />
                    <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-emerald-500 animate-spin" />
                    <div className="absolute inset-0 flex items-center justify-center">
                      <img src="/icons/savy-logo.png" alt="" className="w-7 h-7 object-contain" />
                    </div>
                  </div>
                  <p className="text-xs text-stone-300 mt-3 animate-pulse">משווה מחירים...</p>
                </div> :
              !fp.length ? <div className="p-10 text-center text-stone-300 text-sm">אין מחירים</div> :
              fp.map((p: Price, i: number) => (
                <div key={i} className={"flex items-center justify-between px-4 py-3.5 " + (i === 0 ? "bg-emerald-50/40" : "")}>
                  <div className="flex items-center gap-3">
                    <CLogo name={p.chainName} subchain={p.subchainName} size={76} />
                    <div>
                      <div className="font-bold text-sm text-stone-700 flex items-center gap-1.5">{p.subchainName ? subchainHe(p.subchainName) : chainHe(p.chainName)}{p.isOnline && <span className="text-[9px] font-bold bg-sky-100 text-sky-700 px-1.5 py-0.5 rounded-full">🚚 אונליין</span>}</div>
                      <div className="text-xs text-stone-400">
                        {p.storeName}{p.city && p.city !== '0' && !p.city.match(/^\d+$/) && ` · ${p.city}`}
                        {p.dist !== undefined && p.dist !== null && <span className="text-blue-400 mr-1"> · {distToKm(p.dist).toFixed(1)} ק״מ</span>}
                        {cheap > 0 && p.price > cheap && <span className="text-red-400 mr-1"> +{((p.price - cheap) / cheap * 100).toFixed(0)}%</span>}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1"><div className={"font-mono font-black text-lg " + (i === 0 ? "text-emerald-600" : "text-stone-700")}>₪{Number(p.price).toFixed(2)}</div>{p.deeplink && <a href={p.deeplink} target="_blank" rel="noopener nofollow" onClick={(e) => e.stopPropagation()} className="text-[9px] font-bold bg-sky-600 text-white px-1.5 py-0.5 rounded-full leading-none hover:bg-sky-700 transition-colors">להזמנה</a>}{p.isPromo && <button onClick={(e) => { e.stopPropagation(); fetch(`${process.env.NEXT_PUBLIC_API_URL}/deals?chain=${encodeURIComponent(p.chainName)}&limit=5`).then(r=>r.json()).then(data=>{ const deal = data.deals?.[0]; if(deal) setPromoModal(deal); else alert('לא נמצאו מבצעים לרשת זו'); }); }} className="text-[9px] font-bold bg-red-500 text-white px-1 py-0.5 rounded-full leading-none hover:bg-red-600 cursor-pointer">🔥</button>}</div>
                </div>
              ))}
            </div>
          </div>
        </div>}
      </div>

      
      {scannerOpen && <BarcodeScanner onScan={handleScan} onClose={closeScanner} />}
<LogoMarquee />

      {/* How It Works */}
      <HowItWorks />
      {/* ==================== LIST TAB ==================== */}
      {tab === 'list' && (<div className="fixed inset-x-0 bottom-0 top-14 z-40 bg-gray-50 overflow-y-auto pb-24" dir="rtl"><div className="max-w-xl mx-auto px-4 pt-4">
        {/* Header */}
        <div className="sticky top-0 bg-gray-50 pt-2 pb-3 z-10">
          <div className="flex items-center justify-between mb-3">
            <button onClick={() => setTab('search')} className="w-9 h-9 flex items-center justify-center rounded-xl bg-white border border-gray-100 text-gray-500 hover:text-gray-800 transition">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M15 18l-6-6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
            </button>
            <div className="text-center">
              <h1 className="text-base font-bold text-gray-900">רשימת קניות</h1>
              {list.length > 0 && <p className="text-xs text-gray-400">{list.length} פריטים</p>}
            </div>
            <div className="w-9" />
          </div>
          {/* חיפוש inline */}
          <div className="relative">
            <div className="flex items-center bg-white border-2 border-gray-100 rounded-2xl px-3 py-2.5 gap-2 focus-within:border-emerald-400 transition-all">
              <div className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0" style={{background:'linear-gradient(135deg,#10b981,#059669)'}}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none"><circle cx="11" cy="11" r="7" stroke="white" strokeWidth="2.5"/><path d="M21 21L16.65 16.65" stroke="white" strokeWidth="2.5" strokeLinecap="round"/></svg>
              </div>
              <input
                value={q}
                onChange={e => onInput(e.target.value)}
                placeholder="הוסיפו מוצר לרשימה..."
                className="flex-1 outline-none text-sm text-gray-800 placeholder-gray-300 bg-transparent"
                autoComplete="off"
              />
              {q && <button onClick={() => { setQ(''); setResults([]); }} className="text-gray-300 hover:text-gray-500 transition text-lg leading-none">×</button>}
            </div>
            {/* תוצאות חיפוש */}
            {results && results.length > 0 && q && (
              <div className="absolute top-full right-0 left-0 mt-1.5 bg-white rounded-2xl shadow-2xl border border-gray-100 z-50 overflow-hidden max-h-72 overflow-y-auto">
                {results.slice(0, 6).map((p: any) => (
                  <button key={p.id} onClick={() => { addToList(p); setQ(''); setResults([]); }}
                    className="w-full flex items-center gap-3 px-4 py-3 hover:bg-emerald-50 active:bg-emerald-100 transition text-right border-b border-gray-50 last:border-0">
                    <ProductImg barcode={p.barcode} name={p.name} size={36} imageUrl={productImages[p.id] || p.imageUrl} />
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-gray-900 text-sm truncate">{p.name}</div>
                      <div className="text-xs text-gray-400">{p.minPrice ? `מ-₪${Number(p.minPrice).toFixed(2)}` : ''}{p.brand ? ` · ${p.brand}` : ''}</div>
                    </div>
                    <div className="w-7 h-7 rounded-lg bg-emerald-500 flex items-center justify-center text-white font-bold text-sm flex-shrink-0">+</div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        {!list.length ? (
          <div className="text-center py-24">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-white border border-gray-100 flex items-center justify-center text-3xl mb-4 shadow-sm">📋</div>
            <div className="text-lg font-bold text-gray-700 mb-1">הרשימה ריקה</div>
            <div className="text-sm text-gray-400 mb-6">חפשו מוצרים והוסיפו לרשימה</div>
            <button onClick={() => setTab('search')} className="px-6 py-3 rounded-xl bg-emerald-500 text-white text-sm font-bold hover:bg-emerald-600 transition shadow-lg shadow-emerald-100">
              🔍 חפשו מוצרים
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {/* רשימת מוצרים */}
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 border-b border-gray-50">
                <span className="font-bold text-sm text-gray-900">הרשימה שלי</span>
                <div className="flex items-center gap-2">
                  <button onClick={shareList} disabled={sharing} className="flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg bg-[#25D366] text-white hover:bg-[#1fb855] transition disabled:opacity-50">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="white"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
                    {sharing ? "שולח..." : "שתף"}
                  </button>
                  <button onClick={() => { setList([]); setListResults([]); }} className="text-xs px-3 py-1.5 rounded-lg border border-gray-100 text-gray-400 hover:text-red-500 hover:border-red-100 transition">
                    נקה
                  </button>
                </div>
              </div>
              <div className="divide-y divide-gray-50">
                {list.map(item => (
                  <div key={item.product.id} className="flex items-center gap-3 px-4 py-3">
                    <ProductImg barcode={item.product.barcode} name={item.product.name} size={40} imageUrl={productImages[item.product.id] || item.product.imageUrl} />
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-sm text-gray-900 truncate">{item.product.name}</div>
                      <div className="text-xs text-gray-400 truncate">{item.product.minPrice ? `מ-₪${Number(item.product.minPrice).toFixed(2)}` : ''}{item.product.brand ? ` · ${item.product.brand}` : ''}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button onClick={() => updateQty(item.product.id, item.qty - 1)} className="w-8 h-8 rounded-lg bg-gray-100 flex items-center justify-center text-gray-600 font-bold hover:bg-gray-200 transition">−</button>
                      <span className="w-6 text-center font-bold text-sm">{item.qty}</span>
                      <button onClick={() => updateQty(item.product.id, item.qty + 1)} className="w-9 h-9 sm:w-7 sm:h-7 rounded-lg bg-emerald-100 flex items-center justify-center text-emerald-700 font-bold text-base sm:text-sm hover:bg-emerald-200 transition">+</button>
                      <button onClick={() => removeFromList(item.product.id)} className="w-9 h-9 sm:w-7 sm:h-7 rounded-lg flex items-center justify-center text-stone-300 hover:text-red-500 hover:bg-red-50 transition text-base sm:text-sm">✕</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* השוואת סלים */}
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 border-b border-gray-50">
                <span className="font-bold text-sm text-gray-900">השוואת סלים</span>
                <div className="flex items-center gap-1.5">
                  <button onClick={() => setLocMode('cheapest')} className={"text-xs font-bold px-2.5 py-1.5 rounded-lg transition border " + (locMode === 'cheapest' ? "border-emerald-400 bg-emerald-50 text-emerald-700" : "border-gray-100 bg-gray-50 text-gray-400")}>💰 זול</button>
                  {locStatus === 'granted' ? (
                    <button onClick={() => setLocMode('nearby')} className={"px-3 py-1.5 sm:py-1 rounded-lg text-xs sm:text-[10px] font-bold transition border " + (locMode === 'nearby' ? "border-emerald-500 bg-emerald-50 text-emerald-700" : "border-stone-200 bg-white text-stone-400")}>📍 קרוב אליי</button>
                  ) : locStatus === 'loading' ? (
                    <button disabled className="px-3 py-1.5 sm:py-1 rounded-lg text-xs sm:text-[10px] font-bold border border-amber-300 bg-amber-50 text-amber-600 animate-pulse">📍 מאתר...</button>
                  ) : locStatus !== 'denied' ? (
                    <button onClick={() => {
                      setLocStatus('loading');
                      navigator.geolocation?.getCurrentPosition(
                        (pos) => { setUserLoc({ lat: pos.coords.latitude, lng: pos.coords.longitude }); setLocStatus('granted'); setLocMode('nearby'); },
                        () => { setLocStatus('denied'); },
                        { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 }
                      );
                    }} className="px-3 py-1.5 sm:py-1 rounded-lg text-xs sm:text-[10px] font-bold transition border border-emerald-400 bg-white text-emerald-600 hover:bg-emerald-50">📍 קרוב אליי</button>
                  ) : null}
                  <button onClick={() => setLocMode('bychain')} className={"px-3 py-1.5 sm:py-1 rounded-lg text-xs sm:text-[10px] font-bold transition border " + (locMode === 'bychain' ? "border-emerald-500 bg-emerald-50 text-emerald-700" : "border-stone-200 bg-white text-stone-400")}>🏪 לפי רשת</button>
                </div>
              </div>
              {locMode === 'nearby' && locStatus === 'granted' && (
                <div className="mb-3">
                  <div className="bg-white rounded-2xl border border-stone-100 shadow-sm px-5 py-4">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-xs font-semibold text-stone-400">📍 רדיוס חיפוש</span>
                      <span className="font-mono font-black text-lg text-emerald-600">{radius} <span className="text-xs font-semibold text-stone-400">ק״מ</span></span>
                    </div>
                    <div className="relative">
                      <div className="h-1.5 bg-stone-100 rounded-full overflow-hidden">
                        <div className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 rounded-full transition-all duration-300 mr-auto" style={{ width: `${(([1,3,5,10,15,20,30,50].indexOf(radius) + 1) / 8) * 100}%`, marginRight: 0, marginLeft: 'auto' }} />
                      </div>
                      <input aria-label="רדיוס חיפוש בקילומטרים" type="range" min={0} max={7} value={[1,3,5,10,15,20,30,50].indexOf(radius)} onChange={e => setRadius([1,3,5,10,15,20,30,50][7 - parseInt(e.target.value)])} dir="ltr" className="absolute inset-0 w-full opacity-0 cursor-pointer" style={{ height: '36px', top: '-14px' }} />
                      <div className="absolute top-1/2 -translate-y-1/2 w-5 h-5 bg-white border-2 border-emerald-500 rounded-full shadow-md transition-all duration-300 pointer-events-none" style={{ right: `calc(${([1,3,5,10,15,20,30,50].indexOf(radius) / 7) * 100}% - 10px)`, left: 'auto' }} />
                    </div>
                    <div className="flex justify-between mt-2 px-0.5">
                      {[1,3,5,10,15,20,50].map(v => (
                        <button key={v} onClick={() => setRadius(v)} className={"text-[10px] font-bold transition-colors " + (radius === v ? "text-emerald-600" : "text-stone-500 hover:text-stone-700")}>{v}</button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
              {listLoading ? <div className="text-center py-16"><div className="inline-block w-7 h-7 border-[3px] border-stone-200 border-t-stone-800 rounded-full animate-spin"></div></div> :
              locMode === 'bychain' ? (
                chainLoading ? <div className="text-center py-16"><div className="inline-block w-7 h-7 border-[3px] border-stone-200 border-t-stone-800 rounded-full animate-spin"></div></div> :
                !chainResults.length ? <div className="text-center py-16 text-stone-300 text-sm">לא נמצאו תוצאות</div> :
                <div className="space-y-2">
                  {chainResults.map((c: any, i: number) => (
                    <div key={c.chainName} className={"bg-white rounded-2xl border shadow-sm p-4 flex items-center gap-3 " + (i === 0 ? "border-emerald-300 bg-emerald-50/40" : "border-stone-100")}>
                      <div className="shrink-0">{(() => { const logo = CHAINS[c.chainName.replace(/ אונליין$/, '')]?.logo; return logo ? <img src={logo} alt={c.chainName} className="w-10 h-10 object-contain" onError={e => (e.currentTarget.style.display='none')} /> : <span className="w-10 h-10 rounded-xl flex items-center justify-center text-white font-black text-sm" style={{backgroundColor: CHAINS[c.chainName.replace(/ אונליין$/, '')]?.color || '#6b7280'}}>{(CHAINS[c.chainName.replace(/ אונליין$/, '')]?.he || c.chainName).charAt(0)}</span>; })()}</div>
                      <div className="flex-1 min-w-0">
                        <div className="font-bold text-stone-800 text-sm flex items-center gap-1.5">{CHAINS[c.chainName.replace(/ אונליין$/, '')]?.he || c.chainName.replace(/ אונליין$/, '')}{c.isOnline && <span className="text-[9px] font-bold bg-sky-100 text-sky-700 px-1.5 py-0.5 rounded-full">🚚 אונליין</span>}</div>
                        <div className="text-xs text-stone-400">{c.storeName} · {c.city}</div>
                        {c.missingCount > 0 && <div className="text-xs text-red-400">חסרים {c.missingCount} מוצרים</div>}
                      </div>
                      <div className="shrink-0 text-left">
                        <div className={"font-mono font-black text-xl " + (i === 0 ? "text-emerald-600" : "text-stone-700")}>₪{effTotal(c).toFixed(2)}</div>
                        {c.isOnline && c.totalWithDelivery != null && !c.deliveryFreeApplied && <div className="text-[10px] text-stone-400">כולל משלוח ₪{(c.totalWithDelivery - c.total).toFixed(2)}</div>}
                        {c.isOnline && c.deliveryFreeApplied && <div className="text-[10px] font-bold text-emerald-500">🚚 משלוח חינם ✓</div>}
                        {c.isOnline && c.belowMinOrder && c.deliveryMinOrder != null && <div className="text-[10px] font-bold text-amber-600">⚠️ מינימום ₪{c.deliveryMinOrder}</div>}
                        {i === 0 && chainResults[1] && <div className="text-xs text-emerald-600">חיסכון ₪{(effTotal(chainResults[1]) - effTotal(c)).toFixed(2)}</div>}
                        {i > 0 && <div className="text-xs text-stone-400">+₪{(effTotal(c) - effTotal(chainResults[0])).toFixed(2)}</div>}
                        {(() => {
                          const url = buildCartUrl(c.chainName, list.map(l => ({ barcode: l.product.barcode, qty: l.qty })));
                          return url ? (
                            <a href={url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}
                              className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-white bg-emerald-600 hover:bg-emerald-700 px-2 py-1 rounded-lg transition">
                              🛒 שלח סל לאתר
                            </a>
                          ) : null;
                        })()}
                      </div>
                    </div>
                  ))}
                </div>
              ) :
              !listResults.length ? <div className="text-center py-16 text-stone-300 text-sm">לא נמצאו חנויות</div> :
              <div className="space-y-3">
                <AlertsOptIn list={list} />
                {listResults.some((s: StoreResult) => s.promoClubTotal != null) && (
                  <label className="flex items-center justify-end gap-2 text-xs text-stone-500 cursor-pointer select-none px-1">
                    <input type="checkbox" checked={includeClubPromos}
                      onChange={(e) => { setIncludeClubPromos(e.target.checked); try { localStorage.setItem('savy_club_promos', e.target.checked ? '1' : '0'); } catch {} }}
                      className="accent-emerald-600 w-3.5 h-3.5" />
                    כלול מבצעי מועדון בחישוב
                  </label>
                )}
                {listResults.map((store: StoreResult, i: number) => {
                  const sav = i > 0 ? (effTotal(store) - effTotal(listResults[0])) : 0;
                  const foundIds = new Set(store.breakdown?.map((b: any) => b.productId) || []);
                  const missing = list.filter(l => !foundIds.has(l.product.id));
                  const isOpen = expandedStore === i;
                  const isWinner = i === 0;
                  return (
                    <div key={store.storeId} className={"rounded-xl border transition-all " + (isWinner ? "border-emerald-200 bg-gradient-to-l from-emerald-50/80 to-white shadow-md" : "border-stone-100 bg-white hover:shadow-sm")}>
                      {/* Header - always visible */}
                      <button onClick={() => setExpandedStore(isOpen ? null : i)} className="w-full p-4 text-right">
                        <div className="flex items-start gap-3">
                          {/* לוגו */}
                          <div className="relative shrink-0 mt-0.5">
                            <CLogo name={store.chainName} subchain={store.subchainName} size={44} />
                            {isWinner && <span className="absolute -top-1.5 -right-1.5 text-sm">🏆</span>}
                          </div>
                          {/* מידע */}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-start justify-between gap-2">
                              <div className="font-black text-base text-stone-800 leading-tight">{store.subchainName ? subchainHe(store.subchainName) : chainHe(store.chainName)}{store.isOnline && <span className="text-[9px] font-bold bg-sky-100 text-sky-700 px-1.5 py-0.5 rounded-full mr-1.5 align-middle">🚚 אונליין</span>}</div>
                              <div className="shrink-0 text-right">
                                <div className={"font-mono font-black text-xl leading-tight " + (isWinner ? "text-emerald-600" : "text-stone-700")}>₪{effTotal(store).toFixed(2)}</div>
                                {store.isOnline && store.totalWithDelivery != null && !store.deliveryFreeApplied && <div className="text-[10px] text-stone-400">מוצרים ₪{store.total.toFixed(2)} + משלוח ₪{(store.totalWithDelivery - store.total).toFixed(2)}</div>}
                                {store.isOnline && store.deliveryFreeApplied && <div className="text-[10px] font-bold text-emerald-500">🚚 משלוח חינם ✓</div>}
                                {sav > 0 && <div className="text-xs text-red-400 font-semibold">+₪{sav.toFixed(2)}</div>}
                                {isWinner && listResults.length > 1 && <div className="text-xs text-emerald-600 font-bold">הכי זול ✓</div>}
                              </div>
                            </div>
                            <div className="text-xs text-stone-400 mt-0.5 line-clamp-1">
                              {store.storeName}
                              {store.city && store.city !== '0' && !store.city.match(/^\d+$/) && ` · ${store.city}`}
                              {store.dist !== undefined && store.dist !== null && <span className="text-blue-400"> · {distToKm(store.dist).toFixed(1)} ק״מ</span>}
                            </div>
                            <div className="flex items-center justify-between mt-1.5">
                              <div className="flex items-center gap-2">
                                <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-semibold">{store.availableCount} נמצאו</span>
                                {store.missingCount > 0 && <span className="text-[11px] px-2 py-0.5 rounded-full bg-red-50 text-red-500 font-semibold">{store.missingCount} חסרים</span>}
                                {store.isOnline && store.belowMinOrder && store.deliveryMinOrder != null && (
                                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 font-bold">⚠️ מינימום הזמנה ₪{store.deliveryMinOrder} — חסרים ₪{(store.deliveryMinOrder - store.total).toFixed(0)}</span>
                                )}
                                {store.isOnline && store.deliveryFee == null && store.deliveryNote && (
                                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-stone-100 text-stone-500 font-semibold">🚚 {store.deliveryNote}</span>
                                )}
                                {store.isOnline && !store.deliveryFreeApplied && store.deliveryFreeAbove != null && store.total < store.deliveryFreeAbove && (store.deliveryFreeAbove - store.total) <= 120 && (
                                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-600 font-semibold">עוד ₪{(store.deliveryFreeAbove - store.total).toFixed(0)} למשלוח חינם</span>
                                )}
                                {(() => {
                                  const u = buildCartUrl(store.chainName, (store.breakdown || []).map((b: any) => { const prod = list.find(l => l.product.id === b.productId); return { barcode: prod?.product.barcode, qty: b.qty || 1 }; })) || (store.isOnline ? onlineSiteUrl(store.chainName) : null);
                                  return u ? (
                                    <span role="link" tabIndex={0}
                                      onClick={(e) => { e.stopPropagation(); window.open(u, '_blank', 'noopener'); }}
                                      className="text-[11px] px-2 py-0.5 rounded-full bg-sky-500 text-white font-bold cursor-pointer hover:bg-sky-600 transition shadow-sm">
                                      🛒 להזמנה אונליין
                                    </span>
                                  ) : null;
                                })()}
                              </div>
                              <span className={"text-stone-300 transition-transform text-lg " + (isOpen ? "rotate-90" : "")} style={{ display: 'inline-block' }}>‹</span>
                            </div>
                          </div>
                        </div>
                      </button>

                      {/* Expandable detail */}
                      {isOpen && (
                        <div className="px-4 pb-4 border-t border-stone-100">
                          {/* Found items */}
                          {store.breakdown && store.breakdown.length > 0 && (
                            <div className="mt-3">
                              <div className="text-[11px] font-bold text-stone-400 mb-2 uppercase tracking-wide">מוצרים בסל</div>
                              <div className="rounded-lg overflow-hidden border border-stone-100">
                                {store.breakdown.map((b: any, bi: number) => {
                                  const prod = list.find(l => l.product.id === b.productId);
                                  return (
                                    <div key={b.productId} className={"flex items-center justify-between px-3 py-2.5 text-xs " + (bi % 2 === 0 ? "bg-white" : "bg-stone-50/50")}>
                                      <div className="flex items-center gap-2 min-w-0">
                                        <ProductImg barcode={prod?.product.barcode || ''} name={prod?.product.name || ''} size={30} imageUrl={prod ? productImages[prod.product.id] : undefined} />
                                        <span className="text-stone-700 font-medium leading-snug">{prod ? prod.product.name : `מוצר #${b.productId}`}</span>
                                        {b.qty > 1 && <span className="text-stone-400 shrink-0">×{b.qty}</span>}
                                      </div>
                                      <div className="flex items-center gap-3 shrink-0 mr-2">
                                        <span className="text-stone-400">₪{Number(b.price).toFixed(2)}</span>
                                        <span className="font-mono font-bold text-stone-800 w-16 text-left">₪{b.subtotal.toFixed(2)}</span>
                                      </div>
                                    </div>
                                  );
                                })}
                                {/* Total row */}
                                <div className="flex items-center justify-between px-3 py-2.5 bg-stone-100 border-t border-stone-200">
                                  <span className="text-xs font-bold text-stone-600">סה״כ</span>
                                  <span className={"font-mono font-black text-sm w-16 text-left " + (isWinner ? "text-emerald-600" : "text-stone-800")}>₪{store.total.toFixed(2)}</span>
                                </div>
                              </div>
                            </div>
                          )}

                          {/* Missing items */}
                          {missing.length > 0 && (
                            <div className="mt-3">
                              <div className="text-[11px] font-bold text-red-400 mb-2 uppercase tracking-wide">לא נמצאו בסניף</div>
                              <div className="rounded-lg border border-red-100 bg-red-50/30 overflow-hidden">
                                {missing.map(item => (
                                  <div key={item.product.id} className="flex items-center gap-2 px-3 py-2 text-xs border-b border-red-50 last:border-0">
                                    <span className="w-5 h-5 rounded-md bg-red-100 text-red-400 flex items-center justify-center text-[10px] shrink-0 font-bold">✕</span>
                                    <span className="text-red-400">{item.product.name}</span>
                                    {item.qty > 1 && <span className="text-red-300">×{item.qty}</span>}
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Savings banner */}
                          {isWinner && listResults.length > 1 && (
                            <div className="mt-3 text-center text-xs font-bold text-emerald-600 bg-emerald-50 py-2 rounded-lg">
                              💰 חיסכון של ₪{(effTotal(listResults[listResults.length - 1]) - effTotal(store)).toFixed(2)} לעומת הכי יקר
                            </div>
                          )}

                          {/* Promo engine: effective total when the basket meets promo
                              conditions; falls back to the rough upside estimate */}
                          {(() => {
                            const eff = includeClubPromos ? store.promoClubTotal : store.promoTotal;
                            if (eff != null && eff < store.total - 0.5) {
                              return (
                                <div className="mt-2 text-center text-[11px] font-bold text-red-600 bg-red-50 py-1.5 rounded-lg"
                                  title="מחושב רק לפי מבצעים שהסל שלך עומד בתנאי הכמות שלהם, לפי מחירי מבצע מפורסמים">
                                  🏷️ עם מבצעים: ₪{eff.toFixed(2)} · חוסך ₪{(store.total - eff).toFixed(2)}{includeClubPromos ? " (כולל מועדון)" : ""}
                                </div>
                              );
                            }
                            if ((store.promoSavings ?? 0) >= 1) {
                              return (
                                <div className="mt-2 text-center text-[11px] font-semibold text-red-500 bg-red-50 py-1.5 rounded-lg"
                                  title="הערכה לפי מחירי מבצע מפורסמים — חלק מהמבצעים מותנים בכמות או במועדון">
                                  🏷️ עד ₪{store.promoSavings!.toFixed(2)} חיסכון נוסף במבצעים (בכפוף לתנאים)
                                </div>
                              );
                            }
                            return null;
                          })()}

                          {/* Cart hand-off: open the chain's online store with this basket pre-filled */}
                          {(() => {
                            const cartItems = (store.breakdown || [])
                              .map((b: any) => {
                                const prod = list.find(l => l.product.id === b.productId);
                                return { barcode: prod?.product.barcode, qty: b.qty || 1 };
                              });
                            const url = buildCartUrl(store.chainName, cartItems);
                            if (!url) {
                              const site = store.isOnline ? onlineSiteUrl(store.chainName) : null;
                              return site ? (
                                <a href={site} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}
                                  className="mt-3 flex items-center justify-center gap-2 w-full py-2.5 rounded-lg bg-sky-500 hover:bg-sky-600 text-white text-sm font-bold transition shadow-sm">
                                  🌐 לאתר ההזמנות של {chainHe(store.chainName).replace(/ אונליין$/, '')}
                                </a>
                              ) : null;
                            }
                            const nTransfer = cartItems.filter(c => c.barcode && /^[0-9]{8,14}$/.test(c.barcode)).length;
                            return (
                              <a
                                href={url}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="mt-3 flex items-center justify-center gap-2 w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold transition shadow-sm"
                              >
                                🛒 שלח את הסל לאתר {chainHe(store.chainName).replace(/ אונליין$/, '')}
                                <span className="text-[10px] font-semibold opacity-80">({nTransfer} מתוך {list.length} מוצרים)</span>
                              </a>
                            );
                          })()}

                          {/* Navigate button */}
                          {store.storeName && !store.isOnline && (
                            <a
                              href={`https://waze.com/ul?q=${encodeURIComponent(store.storeName + (store.city && !store.city.match(/^\d+$/) ? ' ' + store.city : '') + ' ישראל')}&navigate=yes`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="mt-3 flex items-center justify-center gap-2 w-full py-2.5 rounded-lg bg-[#33ccff] hover:bg-[#28b8e8] text-white text-sm font-bold transition shadow-sm"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <svg width="18" height="18" viewBox="0 0 24 24" fill="white"><path d="M20.54 6.63c-1.41-4.35-6.2-5.95-10.14-4.89C7.5 2.59 5.1 4.59 4.28 7.27c-.83 2.68-.2 5.62 1.6 7.67l5.87 7.07c.3.36.8.36 1.1 0l5.87-7.07c1.19-1.35 1.89-3.09 1.89-4.95 0-1.14-.24-2.25-.69-3.26l.62-.1zM12 13.5c-2.49 0-4.5-2.01-4.5-4.5S9.51 4.5 12 4.5s4.5 2.01 4.5 4.5-2.01 4.5-4.5 4.5z"/></svg>
                              נווט עם Waze
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>}
            </div>
          </div>
        )}
      </div>)}




      {/* SEO Categories */}
      <div className="max-w-3xl mx-auto px-4 pt-8 pb-4">
        <h2 className="font-bold text-stone-600 text-sm mb-3">קטגוריות</h2>
        <div className="flex flex-wrap gap-2">
          {["ניקיון ובית","ירקות ופירות","חטיפים וממתקים","היגיינה ויופי","משקאות","שימורים ומזון יבש","מוצרי חלב","דגנים וקטניות","לחם ומאפה","בשר ועוף","דגים ופירות ים","מוצרי תינוקות","מוצרים קפואים","מזון לחיות מחמד","בריאות ותוספים"].map(cat => (
            <a key={cat} href={`/category/${encodeURIComponent(cat)}`}
              className="px-3 py-1.5 bg-white border border-stone-200 rounded-full text-xs text-stone-600 hover:border-emerald-400 hover:text-emerald-600 transition">
              {cat}
            </a>
          ))}
        </div>
      </div></div>)}

      {/* Footer */}
      <footer className="mt-12 border-t border-stone-100 bg-white/80 backdrop-blur-sm">
        <div className="max-w-2xl mx-auto px-4 py-8">
          <div className="flex flex-col items-center gap-5">
            {/* Logo */}
            <div className="text-2xl font-black text-emerald-600 tracking-tight">savy</div>
            <p className="text-xs text-stone-400 text-center">השוואת מחירי סופרמרקט בישראל · 30+ רשתות · 8.6 מיליון מחירים</p>

            {/* Social Icons */}
            <div className="flex items-center gap-4">
              <a href="https://www.facebook.com/profile.php?id=61588513298725" target="_blank" rel="noopener noreferrer" aria-label="Savy בפייסבוק"
                className="w-9 h-9 rounded-xl bg-emerald-50 hover:bg-emerald-100 flex items-center justify-center transition-all hover:scale-110">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                  <path d="M18 2h-3a5 5 0 00-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 011-1h3z" stroke="#10b981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </a>
              <a href="https://www.instagram.com/savy.co.il" target="_blank" rel="noopener noreferrer" aria-label="Savy באינסטגרם"
                className="w-9 h-9 rounded-xl bg-emerald-50 hover:bg-emerald-100 flex items-center justify-center transition-all hover:scale-110">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                  <rect x="2" y="2" width="20" height="20" rx="5" ry="5" stroke="#10b981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                  <circle cx="12" cy="12" r="4" stroke="#10b981" strokeWidth="2"/>
                  <circle cx="17.5" cy="6.5" r="1" fill="#10b981"/>
                </svg>
              </a>
              <a href="https://www.tiktok.com/@savy.co.il" target="_blank" rel="noopener noreferrer" aria-label="Savy בטיקטוק"
                className="w-9 h-9 rounded-xl bg-emerald-50 hover:bg-emerald-100 flex items-center justify-center transition-all hover:scale-110">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="#10b981">
                  <path d="M19.59 6.69a4.83 4.83 0 01-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 01-2.88 2.5 2.89 2.89 0 01-2.89-2.89 2.89 2.89 0 012.89-2.89c.28 0 .54.04.79.1V9.01a6.33 6.33 0 00-.79-.05 6.34 6.34 0 00-6.34 6.34 6.34 6.34 0 006.34 6.34 6.34 6.34 0 006.33-6.34V8.69a8.18 8.18 0 004.78 1.52V6.74a4.85 4.85 0 01-1.01-.05z"/>
                </svg>
              </a>
              <a href="https://www.youtube.com/@SAVYCOIL" target="_blank" rel="noopener noreferrer" aria-label="Savy ביוטיוב"
                className="w-9 h-9 rounded-xl bg-emerald-50 hover:bg-emerald-100 flex items-center justify-center transition-all hover:scale-110">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                  <path d="M22.54 6.42a2.78 2.78 0 00-1.95-1.96C18.88 4 12 4 12 4s-6.88 0-8.59.46a2.78 2.78 0 00-1.95 1.96A29 29 0 001 12a29 29 0 00.46 5.58A2.78 2.78 0 003.41 19.6C5.12 20 12 20 12 20s6.88 0 8.59-.46a2.78 2.78 0 001.95-1.95A29 29 0 0023 12a29 29 0 00-.46-5.58z" stroke="#10b981" strokeWidth="2"/>
                  <polygon points="9.75 15.02 15.5 12 9.75 8.98 9.75 15.02" stroke="#10b981" strokeWidth="2" strokeLinejoin="round"/>
                </svg>
              </a>
            </div>

            {/* Chain links — SEO internal linking */}
            <div className="w-full border-t border-stone-100 pt-4">
              <p className="text-xs text-stone-400 text-center mb-2">רשתות סופרמרקט</p>
              <div className="flex flex-wrap gap-1.5 justify-center">
                {[
                  { name: "Shufersal", he: "שופרסל" },
                  { name: "Rami Levy", he: "רמי לוי" },
                  { name: "Osher Ad", he: "אושר עד" },
                  { name: "Yochananof", he: "יוחננוף" },
                  { name: "Carrefour", he: "קרפור" },
                  { name: "Victory", he: "ויקטורי" },
                  { name: "Hazi Hinam", he: "חצי חינם" },
                  { name: "Tiv Taam", he: "טיב טעם" },
                  { name: "Mahsani Ashuk", he: "מחסני השוק" },
                  { name: "Freshmarket", he: "פרשמרקט" },
                  { name: "Netiv Hased", he: "נתיב החסד" },
                  { name: "Super Sapir", he: "סופר ספיר" },
                  { name: "Keshet Taamim", he: "קשת טעמים" },
                  { name: "Zol Vebegadol", he: "זול ובגדול" },
                  { name: "Dor Alon", he: "דור אלון" },
                ].map(c => (
                  <a key={c.name} href={`/chain/${encodeURIComponent(c.name)}`}
                    className="text-[11px] text-stone-400 hover:text-emerald-600 transition px-2 py-0.5 rounded-lg hover:bg-emerald-50">
                    {c.he}
                  </a>
                ))}
              </div>
            </div>

            {/* Links */}
            <div className="flex items-center gap-4 flex-wrap justify-center">
              <a href="/supermarkets" className="text-xs text-stone-400 hover:text-emerald-600 transition">רשתות סופרמרקט</a>
              <span className="text-stone-200">·</span>
              <a href="/terms" className="text-xs text-stone-400 hover:text-emerald-600 transition">תנאי שימוש</a>
              <a href="/guide" className="text-xs text-stone-400 hover:text-emerald-600 transition">מדריך השוואת מחירים</a>
              <span className="text-stone-200">·</span>
              <a href="/accessibility" className="text-xs text-stone-400 hover:text-emerald-600 transition">נגישות</a>
              <span className="text-stone-200">·</span>
              <button onClick={() => { setMenuOpen(true); setMenuPage('contact'); }} className="text-xs text-stone-400 hover:text-emerald-600 transition">צור קשר</button>
              <span className="text-stone-200">·</span>
              <button onClick={() => { setMenuOpen(true); setMenuPage('privacy'); }} className="text-xs text-stone-400 hover:text-emerald-600 transition">פרטיות</button>
            </div>

            <p className="text-[11px] text-stone-300">© 2025 Savy · כי מגיע לכם לדעת</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
