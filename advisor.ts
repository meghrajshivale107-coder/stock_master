// Vercel serverless function. The key stays on the server (GEMINI_API_KEY env var).
export default async function handler(req: any, res: any) {
  const key = process.env.GEMINI_API_KEY
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' })
  if (!key) return res.status(503).json({ error: 'AI not configured' })
  try {
    const summary = typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? {})
    const model = process.env.GEMINI_MODEL || 'gemini-3.8-flash'
    const prompt =
      'You advise an Indian kirana shop owner. Using ONLY this data (amounts in INR, profit is gross profit), give 3 to 5 recommendations as a JSON array of objects {"title","why","action"}. Do not invent numbers or discounts. Data: ' +
      summary.slice(0, 8000)
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json' },
        }),
      }
    )
    if (!r.ok) return res.status(502).json({ error: 'AI request failed' })
    const j: any = await r.json()
    const items = JSON.parse(j.candidates?.[0]?.content?.parts?.[0]?.text ?? '[]')
    if (!Array.isArray(items)) return res.status(502).json({ error: 'Bad AI output' })
    return res.status(200).json({ items: items.slice(0, 5) })
  } catch {
    return res.status(500).json({ error: 'AI error' })
  }
}
