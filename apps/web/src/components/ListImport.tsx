'use client';
import { useEffect, useRef, useState } from 'react';
import { parseFreeText, resolveLines, fileToResizedBase64, type ResolvedRow } from '@/lib/listImport';

const API = (process.env.NEXT_PUBLIC_API_URL || 'https://supermarket-compare-production.up.railway.app/api').replace(/\/api$/, '');

export function speechSupported() {
  if (typeof window === 'undefined') return false;
  return !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
}

export default function ListImport({ open, initialText, onClose, onAdd }: {
  open: boolean;
  initialText?: string;
  onClose: () => void;
  onAdd: (rows: { product: any; qty: number }[]) => void;
}) {
  const [text, setText] = useState('');
  const [rows, setRows] = useState<ResolvedRow[] | null>(null);
  const [busy, setBusy] = useState<'' | 'ocr' | 'resolve'>('');
  const [err, setErr] = useState('');
  const [listening, setListening] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const recRef = useRef<any>(null);

  useEffect(() => {
    if (open) { setText(initialText || ''); setRows(null); setErr(''); setBusy(''); }
    return () => { try { recRef.current?.stop(); } catch {} };
  }, [open, initialText]);

  if (!open) return null;

  async function resolve(fromText?: string) {
    const lines = parseFreeText(fromText ?? text);
    if (!lines.length) { setErr('לא זיהינו מוצרים — נסו שורה לכל מוצר'); return; }
    setBusy('resolve'); setErr('');
    try { setRows(await resolveLines(API, lines)); } finally { setBusy(''); }
  }

  async function onPhoto(file: File) {
    setBusy('ocr'); setErr('');
    try {
      const { data, mime } = await fileToResizedBase64(file);
      const res = await fetch(`${API}/api/list/ocr`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: data, mime }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const d = await res.json();
      const items = (d.items || []) as { name: string; qty: number }[];
      if (!items.length) { setErr('לא נמצאה רשימת קניות בתמונה'); setBusy(''); return; }
      const t = items.map((i) => (i.qty > 1 ? `${i.qty} ${i.name}` : i.name)).join('\n');
      setText(t);
      await resolve(t);
    } catch {
      setErr('קריאת התמונה נכשלה — נסו שוב או הדביקו את הרשימה כטקסט');
      setBusy('');
    }
  }

  function startVoice() {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) { setErr('הדפדפן לא תומך בזיהוי דיבור — נסו בכרום'); return; }
    try { recRef.current?.stop(); } catch {}
    const rec = new SR();
    recRef.current = rec;
    rec.lang = 'he-IL'; rec.interimResults = false; rec.maxAlternatives = 1; rec.continuous = false;
    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    rec.onerror = () => { setListening(false); setErr('לא שמענו — נסו שוב'); };
    rec.onresult = (e: any) => {
      const tr = Array.from(e.results).map((r: any) => r[0].transcript).join(' ').trim();
      if (tr) setText((prev) => (prev.trim() ? prev.trim() + '\n' : '') + tr);
    };
    try { rec.start(); } catch {}
  }

  const matched = (rows || []).filter((r) => r.product);
  const setQty = (i: number, qty: number) => setRows((prev) => prev!.map((r, j) => (j === i ? { ...r, qty: Math.max(0, qty) } : r)));
  const drop = (i: number) => setRows((prev) => prev!.filter((_, j) => j !== i));

  return (
    <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-sm" onClick={onClose}>
      <div dir="rtl" className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[88vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="p-5 pb-3 flex items-center justify-between border-b border-stone-100">
          <h2 className="font-black text-lg text-stone-800">📋 ייבוא רשימת קניות</h2>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-stone-100 text-stone-500 font-bold">✕</button>
        </div>

        <div className="p-5 overflow-y-auto flex-1">
          {!rows && (
            <>
              <p className="text-xs text-stone-400 mb-3 leading-relaxed">הדביקו רשימה (שורה או פסיק לכל מוצר), צלמו רשימה כתובה, או פשוט תגידו אותה בקול.</p>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={'חלב 3%\n2 קוטג\u05f3\nלחם פרוס\nבמבה x3'}
                rows={6}
                className="w-full rounded-2xl border-2 border-stone-100 focus:border-emerald-300 focus:outline-none p-4 text-sm font-medium resize-none"
              />
              <div className="grid grid-cols-2 gap-2 mt-3">
                <button onClick={() => fileRef.current?.click()} disabled={busy === 'ocr'}
                  className="flex items-center justify-center gap-2 py-3 rounded-xl border-2 border-stone-100 hover:border-emerald-200 text-sm font-bold text-stone-600 transition disabled:opacity-50">
                  {busy === 'ocr' ? <span className="inline-block w-4 h-4 border-2 border-stone-300 border-t-emerald-500 rounded-full animate-spin" /> : '📷'} צילום רשימה
                </button>
                <button onClick={startVoice}
                  className={'flex items-center justify-center gap-2 py-3 rounded-xl border-2 text-sm font-bold transition ' + (listening ? 'border-red-300 bg-red-50 text-red-500 animate-pulse' : 'border-stone-100 hover:border-emerald-200 text-stone-600')}>
                  🎤 {listening ? 'מקשיבים...' : 'הקראה בקול'}
                </button>
              </div>
              <input ref={fileRef} type="file" accept="image/*" className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) onPhoto(f); e.target.value = ''; }} />
              {err && <div className="mt-3 text-xs font-bold text-red-500 bg-red-50 rounded-xl p-3">{err}</div>}
              <button onClick={() => resolve()} disabled={!text.trim() || !!busy}
                className="mt-4 w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm transition disabled:opacity-40">
                {busy === 'resolve' ? 'מזהים מוצרים...' : 'זהה מוצרים ←'}
              </button>
            </>
          )}

          {rows && (
            <>
              <p className="text-xs text-stone-400 mb-3">זיהינו <b className="text-emerald-600">{matched.length}</b> מתוך {rows.length} — אפשר לתקן כמויות לפני ההוספה.</p>
              <div className="space-y-1.5">
                {rows.map((r, i) => (
                  <div key={i} className={'flex items-center gap-2.5 rounded-xl border p-2.5 ' + (r.product ? 'border-stone-100 bg-white' : 'border-amber-200 bg-amber-50/60')}>
                    {r.product?.imageUrl
                      ? <img src={r.product.imageUrl} alt="" className="w-9 h-9 rounded-lg object-contain bg-stone-50 shrink-0" />
                      : <span className="w-9 h-9 rounded-lg bg-stone-100 flex items-center justify-center text-sm shrink-0">{r.product ? '🛒' : '❓'}</span>}
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-bold text-stone-700 truncate">{r.product ? r.product.name : r.q}</div>
                      <div className="text-[10px] text-stone-400 truncate">
                        {r.product
                          ? <>החל מ-₪{Number(r.product.minPrice).toFixed(2)}{r.product.brand && r.product.brand !== 'לא ידוע' ? ` · ${r.product.brand}` : ''}</>
                          : 'לא נמצא — חפשו ידנית אחרי הייבוא'}
                      </div>
                    </div>
                    {r.product && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button onClick={() => setQty(i, r.qty - 1)} className="w-7 h-7 rounded-lg bg-stone-100 text-stone-500 font-bold text-sm">−</button>
                        <span className="w-5 text-center text-xs font-black">{r.qty}</span>
                        <button onClick={() => setQty(i, r.qty + 1)} className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-700 font-bold text-sm">+</button>
                      </div>
                    )}
                    <button onClick={() => drop(i)} className="w-6 h-6 rounded-md text-stone-300 hover:text-red-400 text-xs shrink-0">✕</button>
                  </div>
                ))}
              </div>
              <div className="flex gap-2 mt-4">
                <button onClick={() => setRows(null)} className="px-4 py-3 rounded-2xl border-2 border-stone-100 text-stone-500 text-sm font-bold">→ חזרה</button>
                <button
                  onClick={() => { onAdd(matched.filter((r) => r.qty > 0).map((r) => ({ product: r.product, qty: r.qty }))); onClose(); }}
                  disabled={!matched.filter((r) => r.qty > 0).length}
                  className="flex-1 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm transition disabled:opacity-40">
                  הוסף {matched.filter((r) => r.qty > 0).length} מוצרים לרשימה 🛒
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
