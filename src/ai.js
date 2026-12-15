/**
 * On-Device AI & BYO-Key Hook/Caption Co-Pilot + Personal PA Strategist.
 * Priority:
 *  1. Chrome Built-in AI (LanguageModel / Gemini Nano)
 *  2. User-provided Gemini API key (stored locally in chrome.storage.local)
 *  3. Deterministic offline creator templates (always available, context-aware)
 */

export async function generateCreatorCopy(topic, apiKey = '', context = {}) {
  const cleanTopic = String(topic || '').trim();
  if (!cleanTopic) {
    throw new Error('Enter a 1-line topic or niche first.');
  }

  const bioSnippet = String(context.bioDraft || '').trim().slice(0, 160);
  const savedTags = Array.isArray(context.hashtagSets)
    ? context.hashtagSets.map((h) => h.tags).filter(Boolean).slice(0, 2).join(' ')
    : '';
  const accountName = String(context.accountName || '').trim();

  const contextLines = [
    accountName ? `Creator handle/label: ${accountName}` : '',
    bioSnippet ? `Creator bio/positioning: "${bioSnippet}"` : '',
    savedTags ? `Preferred hashtag pool: ${savedTags}` : '',
  ].filter(Boolean).join('\n');

  const prompt = `You are Odyssey, a work-first creator strategist (famous by craft, not follower vanity; Law 4 conciseness).
Topic: "${cleanTopic}"
${contextLines ? `${contextLines}\n` : ''}Return:
1) 3 punchy 3-second Reel hooks grounded in real work
2) A concise, high-signal caption (2-3 lines + genuine question)
3) 8 relevant hashtags
Keep it crisp and ready to paste.`;

  // 1. Try Chrome Built-in AI Suite (LanguageModel / Writer / Gemini Nano)
  try {
    const lm = globalThis.LanguageModel || globalThis.ai?.languageModel;
    if (lm && typeof lm.create === 'function') {
      const session = await lm.create();
      const text = await session.prompt(prompt);
      if (text && text.trim()) {
        return { source: 'Chrome Built-In AI', text: text.trim() };
      }
    }
    const writer = globalThis.Writer || globalThis.ai?.writer;
    if (writer && typeof writer.create === 'function') {
      const session = await writer.create({ tone: 'neutral', length: 'short' });
      const text = await session.write(prompt);
      if (text && text.trim()) {
        return { source: 'Chrome Built-In Writer AI', text: text.trim() };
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
      if (!res.ok) throw new Error(`Gemini request failed (${res.status}). Check the key and network permission.`);
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (text && text.trim()) {
        return { source: 'Gemini API (BYO Key)', text: text.trim() };
      }
    } catch {
      // Fall through to offline fallback
    }
  }

  // 3. Offline Creator Template Fallback (context-aware)
  const slug = cleanTopic.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const extraTags = savedTags
    ? savedTags.split(/\s+/).filter((t) => t.startsWith('#')).slice(0, 4).join(' ')
    : '';
  const bioLine = bioSnippet ? `\n(${bioSnippet.split('\n')[0]})` : '';
  const offlineText = [
    `HOOKS FOR "${cleanTopic.toUpperCase()}":`,
    `• Stop making this common mistake with ${cleanTopic}…`,
    `• 3 things I wish I knew earlier about ${cleanTopic}:`,
    `• How I simplified ${cleanTopic} in under 15 minutes a day:`,
    ``,
    `CAPTION:`,
    `Most people overcomplicate ${cleanTopic}. Here is the exact routine that actually works for me—save this so you can try it this week!${bioLine}`,
    ``,
    `What’s your biggest struggle with ${cleanTopic}? Drop it below 👇`,
    ``,
    `#${slug || 'creator'} #instagramreels #contentcreator #smallcreator #growthmindset #reelstips ${extraTags}`.trim(),
  ].join('\n');

  return { source: 'Offline Creator Templates', text: offlineText };
}

export async function generatePaStrategy(brief, apiKey = '', context = {}) {
  const topPr = (brief?.prSuggestions || []).slice(0, 2).map((s) => `- ${s.title} (${s.impact})`).join('\n');
  const topGrowth = (brief?.growthSuggestions || []).slice(0, 2).map((s) => `- ${s.title} (${s.impact})`).join('\n');
  const peak = brief?.peakWindow?.window ? `Peak audience window: ${brief.peakWindow.window}.` : '';
  const bioSnippet = String(context.bioDraft || '').trim().slice(0, 140);

  const prompt = `You are a sharp, pragmatic Personal PR & Instagram Growth PA.
Account metrics:
- PR Score: ${brief?.prScore ?? 70}/100
- Popularity Score: ${brief?.popularityScore ?? 50}/100
- Followers: ${brief?.followersCount ?? 0}, Following: ${brief?.followingCount ?? 0} (Ratio: ${brief?.curRatio ?? 1}x)
${peak}
${bioSnippet ? `Bio positioning: "${bioSnippet}"` : ''}

Top PR priorities:
${topPr || '- Keep Following list clean'}

Top Popularity priorities:
${topGrowth || '- Ship 1 Reel or Carousel today'}

Give a concise 3-step today action plan (Morning PR Check, Content & Hook Move, Evening Engagement Move).`;

  try {
    const lm = globalThis.LanguageModel || globalThis.ai?.languageModel;
    if (lm && typeof lm.create === 'function') {
      const session = await lm.create();
      const text = await session.prompt(prompt);
      if (text && text.trim()) return { source: 'Chrome Built-In AI', text: text.trim() };
    }
  } catch {
    // fall through
  }

  if (apiKey && apiKey.trim()) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey.trim())}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
      });
      if (!res.ok) throw new Error(`Gemini request failed (${res.status}). Check the key and network permission.`);
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (text && text.trim()) return { source: 'Gemini API (BYO Key)', text: text.trim() };
    } catch {
      // fall through
    }
  }

  const lines = [
    `TODAY'S PA BRIEFING (PR ${brief?.prScore ?? 70}/100 · Popularity ${brief?.popularityScore ?? 50}/100)`,
    ``,
    `1) MAINTAIN PR (5 min):`,
    `• ${brief?.prSuggestions?.[0]?.title || 'Review Following list for off-brand/PR-risk accounts.'}`,
    `• Keep manual unfollows under 20/hr to stay 100% policy-safe.`,
    ``,
    `2) INCREASE POPULARITY (15 min):`,
    `• ${brief?.growthSuggestions?.[0]?.title || 'Draft 1 short Reel with a 3-second hook.'}`,
    peak ? `• Aim to publish or engage around your peak window: ${brief.peakWindow.window}.` : `• Reply to early comments within the first hour to boost distribution.`,
    ``,
    `3) CONTINUOUS MONITORING:`,
    `• Keep browsing Instagram normally — IG Insights passively tracks own-profile ratio, ER, and new followers locally.`,
  ];
  return { source: 'Offline PA Strategist', text: lines.join('\n') };
}

export async function generateCrossPlatformPack(topic, apiKey = '', context = {}) {
  const cleanTopic = String(topic || '').trim();
  if (!cleanTopic) {
    throw new Error('Enter a 1-line topic or idea first.');
  }
  const bioSnippet = String(context.bioDraft || '').trim().slice(0, 140);
  const prompt = `You are a cross-platform social media PA. Turn this 1-line idea into 4 ready-to-post drafts:
Topic: "${cleanTopic}"
${bioSnippet ? `Creator bio: "${bioSnippet}"` : ''}

Format clearly with these 4 headers:
[INSTAGRAM REEL]
[X / TWITTER THREAD (3 POSTS)]
[LINKEDIN POST]
[YOUTUBE SHORTS TITLE + PINNED COMMENT]`;

  try {
    const lm = globalThis.LanguageModel || globalThis.ai?.languageModel;
    if (lm && typeof lm.create === 'function') {
      const session = await lm.create();
      const text = await session.prompt(prompt);
      if (text && text.trim()) return { source: 'Chrome Built-In AI', text: text.trim() };
    }
  } catch {
    // fall through
  }

  if (apiKey && apiKey.trim()) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey.trim())}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
      });
      if (!res.ok) throw new Error(`Gemini request failed (${res.status}). Check the key and network permission.`);
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (text && text.trim()) return { source: 'Gemini API (BYO Key)', text: text.trim() };
    } catch {
      // fall through
    }
  }

  const slug = cleanTopic.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const offline = [
    `[INSTAGRAM REEL]`,
    `Hook (0-3s): Nobody talks about this 1 shift with ${cleanTopic}…`,
    `Caption: Most people overcomplicate ${cleanTopic}. Save this 3-step workflow and try it today. What’s your biggest blocker? 👇`,
    `Tags: #${slug || 'creator'} #reels #instagramtips`,
    ``,
    `[X / TWITTER THREAD (3 POSTS)]`,
    `1/ Most people get ${cleanTopic} backwards. Here is the 3-step playbook that actually compounds:`,
    `2/ Step 1: Cut noise & measure signal. Step 2: Ship consistently in your peak window. Step 3: Turn replies into your next post.`,
    `3/ If this helped, bookmark it and reply with your niche — I’ll share a custom angle.`,
    ``,
    `[LINKEDIN POST]`,
    `I used to overthink ${cleanTopic}.\n\nHere’s what changed when I simplified it into a repeatable system:\n• Clearer positioning\n• Faster execution\n• Better audience feedback\n\nHow are you approaching ${cleanTopic} this quarter?`,
    ``,
    `[YOUTUBE SHORTS TITLE + PINNED COMMENT]`,
    `Title: The 60-Second ${cleanTopic} Fix Most People Miss`,
    `Pinned Comment: Want the full checklist? Drop "CHECKLIST" below and tell me you’re building!`,
  ].join('\n');

  return { source: 'Offline Cross-Platform Pack', text: offline };
}
