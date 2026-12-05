/**
 * On-Device AI & BYO-Key Hook/Caption Co-Pilot.
 * Priority:
 *  1. Chrome Built-in AI (LanguageModel / Gemini Nano)
 *  2. User-provided Gemini API key (stored locally in chrome.storage.local)
 *  3. Deterministic offline creator templates (always available)
 */

export async function generateCreatorCopy(topic, apiKey = '') {
  const cleanTopic = String(topic || '').trim();
  if (!cleanTopic) {
    throw new Error('Enter a 1-line topic or niche first.');
  }

  const prompt = `You are an Instagram growth strategist for small creators.
Topic: "${cleanTopic}"
Return:
1) 3 punchy 3-second Reel hooks
2) A short engaging caption (2-3 lines + CTA)
3) 8 relevant hashtags
Keep it concise and ready to paste.`;

  // 1. Try Chrome Built-in AI (LanguageModel / window.ai)
  try {
    const lm = globalThis.LanguageModel || globalThis.ai?.languageModel;
    if (lm && typeof lm.create === 'function') {
      const session = await lm.create();
      const text = await session.prompt(prompt);
      if (text && text.trim()) {
        return { source: 'Chrome Built-In AI', text: text.trim() };
      }
    }
  } catch {
    // Fall through to API key or offline fallback
  }

  // 2. Try user-provided Gemini API key
  if (apiKey && apiKey.trim()) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey.trim())}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
        }),
      });
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (text && text.trim()) {
        return { source: 'Gemini API (BYO Key)', text: text.trim() };
      }
    } catch {
      // Fall through to offline fallback
    }
  }

  // 3. Offline Creator Template Fallback
  const slug = cleanTopic.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const offlineText = [
    `HOOKS FOR "${cleanTopic.toUpperCase()}":`,
    `• Stop making this common mistake with ${cleanTopic}…`,
    `• 3 things I wish I knew earlier about ${cleanTopic}:`,
    `• How I simplified ${cleanTopic} in under 15 minutes a day:`,
    ``,
    `CAPTION:`,
    `Most people overcomplicate ${cleanTopic}. Here is the exact routine that actually works for me—save this so you can try it this week!`,
    ``,
    `What’s your biggest struggle with ${cleanTopic}? Drop it below 👇`,
    ``,
    `#${slug || 'creator'} #instagramreels #contentcreator #smallcreator #growthmindset #reelstips #creatorworkflow #dailyroutine`,
  ].join('\n');

  return { source: 'Offline Creator Templates', text: offlineText };
}
