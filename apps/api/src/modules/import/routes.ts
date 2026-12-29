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

    try {
      const res = await anthropic.messages.create({
        model: 'claude-haiku-5-5',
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
      req.log?.warn({ err: e?.message }, 'ocr failed');
      return reply.code(502).send({ error: 'ocr failed' });
    }
  });
}
