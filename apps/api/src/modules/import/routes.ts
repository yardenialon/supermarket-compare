import Anthropic from '@anthropic-ai/sdk';

// POST /list/ocr — photo of a shopping list (handwritten or printed) in,
// structured items out. Vision via Claude Haiku; the client resolves the
// item names against /search itself, so this endpoint only reads the image.
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! });

const hits = new Map<string, number[]>(); // ip -> timestamps, 6/min
function allow(ip: string) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  if (arr.length >= 6) return false;
  arr.push(now);
  hits.set(ip, arr);
  return true;
}

const MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

export async function importRoutes(app: any) {
  app.post('/list/ocr', { bodyLimit: 6_000_000 }, async (req: any, reply: any) => {
    const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.ip || 'x';
    if (!allow(ip)) return reply.code(429).send({ error: 'rate' });
    if (!process.env.ANTHROPIC_API_KEY) return reply.code(503).send({ error: 'ocr unavailable' });

    const { image, mime } = req.body || {};
    const media = MIMES.has(mime) ? mime : 'image/jpeg';
    if (typeof image !== 'string' || image.length < 100 || image.length > 5_500_000) {
      return reply.code(400).send({ error: 'bad image' });
    }
    const data = image.replace(/^data:[^;]+;base64,/, '');

    // the account's key may not cover every model generation — walk down
    let lastErr: any = null;
    const MODELS = ['claude-haiku-5-5', 'claude-3-5-haiku-latest', 'claude-sonnet-4-20250514'];
    for (const model of MODELS) {
    try {
      const res = await anthropic.messages.create({
        model,
        max_tokens: 1000,
        messages: [{
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: media, data } },
            {
              type: 'text',
              text: 'בתמונה רשימת קניות (כתב יד, הדפסה או צילום מסך). חלץ את הפריטים בלבד. החזר אך ורק JSON תקין בפורמט {"items":[{"name":"שם מוצר קצר בעברית","qty":1}]} — qty הוא מספר שלם (ברירת מחדל 1; "2 חלב" או "חלב x2" => qty 2). דלג על כותרות, תאריכים וקשקושים. אם אין רשימת קניות בתמונה החזר {"items":[]}.',
            },
          ],
        }],
      });
      const text = res.content.map((b: any) => (b.type === 'text' ? b.text : '')).join('');
      const m = text.match(/\{[\s\S]*\}/);
      const parsed = m ? JSON.parse(m[0]) : { items: [] };
      const items = (Array.isArray(parsed.items) ? parsed.items : [])
        .map((i: any) => ({
          name: String(i?.name || '').trim().slice(0, 60),
          qty: Math.min(50, Math.max(1, Math.round(Number(i?.qty) || 1))),
        }))
        .filter((i: any) => i.name.length >= 2)
        .slice(0, 40);
      return { items };
    } catch (e: any) {
      lastErr = e;
      const status = e?.status || e?.response?.status;
      // model unknown to this key -> try the next one; anything else is final
      if (status === 404 || status === 400 || status === 403) continue;
      break;
    }
    }
    req.log?.warn({ err: lastErr?.message }, 'ocr failed');
    // key fingerprint (safe: format prefix + length only) — catches a stale
    // deploy, a quoted paste, or the variable landing on the wrong service
    const k = process.env.ANTHROPIC_API_KEY || '';
    return reply.code(502).send({
      error: 'ocr failed',
      detail: String(lastErr?.message || '').slice(0, 160),
      key_shape: k ? `${k.slice(0, 7)}…(${k.length})` : 'MISSING',
    });
  });
}
