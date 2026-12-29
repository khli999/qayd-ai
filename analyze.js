export default async function handler(req, res) {
  // CORS headers for safety
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: 'مفتاح GEMINI_API_KEY غير مضاف في إعدادات Vercel (Environment Variables).'
    });
  }

  try {
    const { mode, text, audioBase64, mimeType, lang = 'ar', titleHint = '' } = req.body || {};

    if (mode === 'text' && (!text || !text.trim())) {
      return res.status(400).json({ error: 'المرجو إدخال نص المحاضرة أولاً.' });
    }
    if (mode === 'audio' && !audioBase64) {
      return res.status(400).json({ error: 'لم يتم استلام الملف الصوتي.' });
    }

    const outputLang = lang === 'fr' ? 'French' : 'Arabic';

    const systemPrompt = `You are Qayd AI (قَيد AI), an elite academic & conference note-taking assistant.
Analyze the provided lecture/seminar ${mode === 'audio' ? 'audio recording' : 'transcript/text'} (which may be in Arabic, Moroccan Darija, French, English, or mixed).
Extract structured, high-value notes in ${outputLang}.

Return ONLY a valid JSON object matching this exact schema:
{
  "title": "Concise, compelling title for the seminar/lecture",
  "speaker": "Speaker name if mentioned, otherwise empty string",
  "summary": "A crisp 2-3 sentence executive summary of the core thesis",
  "cards": [
    {
      "time": "MM:SS timestamp (estimate logically if text-only, e.g. 00:00, 02:15)",
      "type": "One of: idea | quote | question | action | ref",
      "text": "The main punchy point, verbatim quote, smart Q&A question, actionable step, or book/reference",
      "detail": "Optional 1-sentence context or explanation"
    }
  ]
}

Rules:
- Generate between 6 and 12 rich, non-redundant cards.
- Include a balanced mix of types: core ideas ("idea"), memorable quotes ("quote"), smart Q&A questions the attendee can ask the speaker ("question"), practical applications ("action"), and any books/studies/names mentioned ("ref").
- Keep language sharp, insightful, and editorial. No filler.
${titleHint ? `- User context/title hint: ${titleHint}` : ''}`;

    const parts = [{ text: systemPrompt }];

    if (mode === 'audio') {
      parts.push({
        inlineData: {
          mimeType: mimeType || 'audio/webm',
          data: audioBase64
        }
      });
    } else {
      parts.push({
        text: `LECTURE CONTENT:\n${text.slice(0, 35000)}`
      });
    }

    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;

    const response = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: {
          temperature: 0.35,
          responseMimeType: 'application/json'
        }
      })
    });

    const data = await response.json();

    if (!response.ok) {
      const msg = data?.error?.message || 'Gemini API request failed';
      return res.status(response.status).json({ error: `خطأ من Gemini API: ${msg}` });
    }

    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      return res.status(502).json({ error: 'لم يرجع الذكاء الاصطناعي أي محتوى. حاول مرة أخرى.' });
    }

    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      const cleaned = rawText.replace(/```json|```/g, '').trim();
      parsed = JSON.parse(cleaned);
    }

    if (!Array.isArray(parsed.cards)) {
      parsed.cards = [];
    }

    return res.status(200).json(parsed);
  } catch (err) {
    return res.status(500).json({
      error: `حدث خطأ داخلي في الخادم: ${err.message || 'Unknown error'}`
    });
  }
}
