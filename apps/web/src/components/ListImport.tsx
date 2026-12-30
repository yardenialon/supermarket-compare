'use client';
import { useEffect, useRef, useState } from 'react';
import { parseFreeText, resolveLines, expandLines, fileToResizedBase64, type ResolvedRow, type ParsedLine } from '@/lib/listImport';

const API = (process.env.NEXT_PUBLIC_API_URL || 'https://supermarket-compare-production.up.railway.app/api').replace(/\/api$/, '');

export function speechSupported() {
  if (typeof window === 'undefined') return false;
  return !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
}

export default function ListImport({ open, initialText, autoVoice, onClose, onAdd }: {
  open: boolean;
  initialText?: string;
  autoVoice?: boolean;
  onClose: () => void;
  onAdd: (rows: { product: any; qty: number }[]) => void;
}) {
  const [step, setStep] = useState<'input' | 'voice' | 'preview'>('input');
  const [text, setText] = useState('');
  const [rows, setRows] = useState<ResolvedRow[]>([]);
  const [busy, setBusy] = useState<'' | 'ocr' | 'resolve'>('');
  const [err, setErr] = useState('');
  // voice mode
  const [voiceLines, setVoiceLines] = useState<ParsedLine[]>([]);
  const [interim, setInterim] = useState('');
  const [listening, setListening] = useState(false);
  const [swapFor, setSwapFor] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const recRef = useRef<any>(null);
  const voiceOn = useRef(false); // auto-restart guard

  useEffect(() => {
    if (open) {
      setText(initialText || ''); setRows([]); setErr(''); setBusy(''); setVoiceLines([]); setInterim(''); setSwapFor(null);
      if (autoVoice && speechSupported()) { setStep('voice'); setTimeout(() => startVoice(), 150); }
      else setStep('input');
    } else {
      stopVoice();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => () => stopVoice(), []);

  function stopVoice() {
    voiceOn.current = false;
    try { recRef.current?.stop(); } catch {}
    setListening(false); setInterim('');
  }

  function startVoice() {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) { setErr('הדפדפן לא תומך בזיהוי דיבור — הדביקו או צלמו במקום'); setStep('input'); return; }
    voiceOn.current = true;
    const rec = new SR();
    recRef.current = rec;
    rec.lang = 'he-IL'; rec.interimResults = true; rec.maxAlternatives = 1; rec.continuous = true;
    rec.onstart = () => { setListening(true); setErr(''); };
    rec.onend = () => {
      setListening(false);
      // mobile Chrome ends recognition after every pause — keep the session
      // alive until the user taps "סיימתי"
      if (voiceOn.current) { try { rec.start(); } catch {} }
    };
    rec.onerror = (e: any) => {
      if (e?.error === 'not-allowed' || e?.error === 'service-not-allowed') {
        voiceOn.current = false; setListening(false);
        setErr('אין הרשאת מיקרופון — אפשרו גישה בדפדפן ונסו שוב');
        setStep('input');
      }
    };
    rec.onresult = (e: any) => {
      let interimTxt = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const tr = String(r[0]?.transcript || '').trim();
        if (!tr) continue;
        if (r.isFinal) {
          const parsed = parseFreeText(tr);
          if (parsed.length) {
            // speech carries no punctuation — "חלב ביצים טונה" is one run of
            // words; split it against the search oracle, then chip each item
            expandLines(API, parsed).then((ex) => {
              setVoiceLines((prev) => [...prev, ...ex].slice(0, 40));
            });
          }
        } else {
          interimTxt += tr + ' ';
        }
      }
      setInterim(interimTxt.trim());
    };
    try { rec.start(); } catch {}
  }

  async function resolve(lines: ParsedLine[]) {
    if (!lines.length) { setErr('לא זיהינו מוצרים'); return; }
    setBusy('resolve'); setErr('');
    try {
      const expanded = await expandLines(API, lines);
      setRows(await resolveLines(API, expanded));
      setStep('preview');
    } finally { setBusy(''); }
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
      setBusy('');
      await resolve(items.map((i) => ({ q: i.name, qty: i.qty })));
    } catch {
      setErr('קריאת התמונה נכשלה — נסו שוב או הדביקו את הרשימה כטקסט');
      setBusy('');
    }
  }

  if (!open) return null;

  const matched = rows.filter((r) => r.product && r.qty > 0);
  const setQty = (i: number, qty: number) => setRows((prev) => prev.map((r, j) => (j === i ? { ...r, qty: Math.max(0, qty) } : r)));
  const drop = (i: number) => { setRows((prev) => prev.filter((_, j) => j !== i)); setSwapFor(null); };
  const swap = (i: number, p: any) => { setRows((prev) => prev.map((r, j) => (j === i ? { ...r, product: p } : r))); setSwapFor(null); };
  const dropVoiceLine = (i: number) => setVoiceLines((prev) => prev.filter((_, j) => j !== i));

  return (
    <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-sm" onClick={() => { stopVoice(); onClose(); }}>
      <div dir="rtl" className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[88vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="p-5 pb-3 flex items-center justify-between border-b border-stone-100">
          <h2 className="font-black text-lg text-stone-800">
            {step === 'voice' ? '🎤 תגידו מה צריך' : step === 'preview' ? '✅ הנה מה שזיהינו' : '📋 ייבוא רשימת קניות'}
            <span className="mr-1.5 text-[9px] font-normal text-stone-300 align-middle">v3</span>
          </h2>
          <button onClick={() => { stopVoice(); onClose(); }} className="w-8 h-8 rounded-full bg-stone-100 text-stone-500 font-bold">✕</button>
        </div>

        <div className="p-5 overflow-y-auto flex-1">
          {step === 'input' && (
            <>
              <p className="text-xs text-stone-400 mb-3 leading-relaxed">הדביקו רשימה (שורה או פסיק לכל מוצר), צלמו רשימה כתובה, או תגידו אותה בקול.</p>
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
                <button onClick={() => { setStep('voice'); setVoiceLines([]); startVoice(); }}
                  className="flex items-center justify-center gap-2 py-3 rounded-xl border-2 border-stone-100 hover:border-emerald-200 text-sm font-bold text-stone-600 transition">
                  🎤 הקראה בקול
                </button>
              </div>
              <input ref={fileRef} type="file" accept="image/*" className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) onPhoto(f); e.target.value = ''; }} />
              {err && <div className="mt-3 text-xs font-bold text-red-500 bg-red-50 rounded-xl p-3">{err}</div>}
              <button onClick={() => resolve(parseFreeText(text))} disabled={!text.trim() || !!busy}
                className="mt-4 w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm transition disabled:opacity-40">
                {busy === 'resolve' ? 'מזהים מוצרים...' : 'זהה מוצרים ←'}
              </button>
            </>
          )}

          {step === 'voice' && (
            <div className="text-center">
              <div className={'mx-auto w-24 h-24 rounded-full flex items-center justify-center text-4xl transition ' + (listening ? 'bg-red-50 ring-8 ring-red-100 animate-pulse' : 'bg-stone-100')}>🎤</div>
              <p className="mt-3 text-sm font-bold text-stone-600">{listening ? 'מקשיבים... תגידו מוצר אחרי מוצר' : 'רגע...'}</p>
              <p className="text-[11px] text-stone-400 mt-1">למשל: ״חלב, שתי קוטג׳, לחם פרוס, טונה״ — אפשר גם עם הפסקות</p>
              {interim && <p className="mt-2 text-xs text-emerald-600 font-semibold min-h-[1rem]">{interim}…</p>}

              {voiceLines.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-1.5 justify-center">
                  {voiceLines.map((l, i) => (
                    <span key={i} className="inline-flex items-center gap-1 bg-emerald-50 border border-emerald-100 text-emerald-700 text-xs font-bold rounded-full px-3 py-1.5">
                      {l.qty > 1 ? `${l.qty}× ` : ''}{l.q}
                      <button onClick={() => dropVoiceLine(i)} className="text-emerald-300 hover:text-red-400">✕</button>
                    </span>
                  ))}
                </div>
              )}
              {err && <div className="mt-3 text-xs font-bold text-red-500 bg-red-50 rounded-xl p-3">{err}</div>}

              <div className="flex gap-2 mt-6">
                <button onClick={() => { stopVoice(); setStep('input'); }} className="px-4 py-3 rounded-2xl border-2 border-stone-100 text-stone-500 text-sm font-bold">ביטול</button>
                <button
                  onClick={() => { stopVoice(); resolve(voiceLines); }}
                  disabled={!voiceLines.length || busy === 'resolve'}
                  className="flex-1 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm transition disabled:opacity-40">
                  {busy === 'resolve' ? 'מזהים מוצרים...' : `סיימתי — זהה ${voiceLines.length} מוצרים ✓`}
                </button>
              </div>
            </div>
          )}

          {step === 'preview' && (
            <>
              <p className="text-xs text-stone-400 mb-3">
                זיהינו <b className="text-emerald-600">{matched.length}</b> מתוך {rows.length} — לחצו <b>החלפה</b> כדי לבחור מוצר אחר, ותקנו כמויות לפני ההוספה.
              </p>
              <div className="space-y-1.5">
                {rows.map((r, i) => (
                  <div key={i} className={'rounded-xl border ' + (r.product ? 'border-stone-100 bg-white' : 'border-amber-200 bg-amber-50/60')}>
                    <div className="flex items-center gap-2.5 p-2.5">
                      {r.product?.imageUrl
                        ? <img src={r.product.imageUrl} alt="" className="w-10 h-10 rounded-lg object-contain bg-stone-50 shrink-0" />
                        : <span className="w-10 h-10 rounded-lg bg-stone-100 flex items-center justify-center text-sm shrink-0">{r.product ? '🛒' : '❓'}</span>}
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-bold text-stone-700 leading-snug line-clamp-2">{r.product ? r.product.name : r.q}</div>
                        <div className="text-[10px] text-stone-400 truncate">
                          {r.product
                            ? <>החל מ-₪{Number(r.product.minPrice).toFixed(2)}{r.product.brand && r.product.brand !== 'לא ידוע' ? ` · ${r.product.brand}` : ''}</>
                            : `"${r.q}" — לא נמצא`}
                        </div>
                        {r.candidates.length > 1 && (
                          <button onClick={() => setSwapFor(swapFor === i ? null : i)}
                            className={'mt-1 text-[10px] font-black rounded-full px-2 py-0.5 transition ' + (swapFor === i ? 'bg-emerald-600 text-white' : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100')}>
                            ⇄ החלפה ({r.candidates.length})
                          </button>
                        )}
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
                    {swapFor === i && (
                      <div className="border-t border-stone-100 p-2 flex gap-2 overflow-x-auto">
                        {r.candidates.map((p: any) => (
                          <button key={p.id} onClick={() => swap(i, p)}
                            className={'shrink-0 w-[108px] rounded-xl border-2 p-2 text-right transition ' + (r.product?.id === p.id ? 'border-emerald-400 bg-emerald-50/60' : 'border-stone-100 hover:border-emerald-200')}>
                            <div className="w-full h-14 flex items-center justify-center bg-stone-50 rounded-lg overflow-hidden mb-1">
                              {p.imageUrl ? <img src={p.imageUrl} alt="" className="max-h-full max-w-full object-contain" /> : <span>🛒</span>}
                            </div>
                            <div className="text-[10px] font-bold text-stone-700 leading-tight line-clamp-2 min-h-[24px]">{p.name}</div>
                            <div className="text-[10px] font-black text-emerald-600 mt-0.5">₪{Number(p.minPrice).toFixed(2)}</div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <div className="flex gap-2 mt-4">
                <button onClick={() => setStep('input')} className="px-4 py-3 rounded-2xl border-2 border-stone-100 text-stone-500 text-sm font-bold">→ חזרה</button>
                <button
                  onClick={() => { onAdd(matched.map((r) => ({ product: r.product, qty: r.qty }))); onClose(); }}
                  disabled={!matched.length}
                  className="flex-1 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm transition disabled:opacity-40">
                  הוסף {matched.length} מוצרים לרשימה 🛒
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
