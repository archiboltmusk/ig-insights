// IG Insights — 8-Persona DM Message Helper
// Extracted from content/ig_enhance.js. Loaded before ig_enhance.js in manifest.json.
// 100% local, user-initiated draft helper (zero auto-send).

const DM_PERSONAS = [
  { key: 'eddie', label: 'Eddie Morra' },
  { key: 'hank', label: 'Hank Moody' },
  { key: 'ray', label: 'Satyajit Ray' },
  { key: 'srijit', label: 'Srijit Mukherji' },
  { key: 'feluda', label: 'Feluda' },
  { key: 'byomkesh', label: 'Byomkesh' },
  { key: 'wilde', label: 'Oscar Wilde' },
  { key: 'murakami', label: 'Haruki Murakami' },
];

function getRecentDmTranscript(maxMessages = 10) {
  const pane = document.querySelector('div[role="grid"]')
    || document.querySelector('main div[style*="overflow"]')?.parentElement
    || document.querySelector('main');
  const paneRect = pane?.getBoundingClientRect?.();
  const paneCenterX = paneRect && paneRect.width > 200
    ? paneRect.left + paneRect.width / 2
    : window.innerWidth * 0.62;

  const nodes = Array.from(document.querySelectorAll('div[role="row"] div[dir="auto"]'));
  const seenRects = new Set();
  const items = [];
  const skipRe = /^(seen|sent|active|today|yesterday|\d{1,2}:\d{2}|(mon|tue|wed|thu|fri|sat|sun)\b|\d{1,2}\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))/i;

  for (const el of nodes) {
    if (el.closest('#ig-dm-helper-pop, .ig-insights-drawer, .ig-insights-dm-context')) continue;
    const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (t.length < 2 || t.length > 280 || skipRe.test(t)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 12 || r.height < 12 || r.bottom < 0 || r.top > window.innerHeight) continue;
    const key = `${Math.round(r.top)}:${t}`;
    if (seenRects.has(key)) continue;
    seenRects.add(key);

    const centerX = r.left + r.width / 2;
    const sender = centerX > paneCenterX ? 'You' : 'Them';
    items.push({ sender, text: t });
  }
  return items.slice(-maxMessages);
}

function getLastIncomingDmText(transcript) {
  const list = Array.isArray(transcript) ? transcript : getRecentDmTranscript(12);
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (list[i].sender === 'Them') return list[i].text;
  }
  return '';
}

function buildPersonaDmDrafts(personaKey, lang, lastMsg) {
  const clean = String(lastMsg || '').replace(/\s+/g, ' ').trim();
  const topic = clean ? clean.split(' ').slice(0, 5).join(' ').replace(/[.,!?]+$/, '') : '';
  const refEn = topic ? `that "${topic}" line` : 'what you just said';
  const refBn = topic ? `ei "${topic}" kotha ta` : 'tomar last line ta';

  const bank = {
    eddie: {
      en: [
        ['Playful', `Sharp point — though I think there’s a cleaner version of ${refEn}. Want to hear it?`],
        ['Witty', `You move fast. Respect. Let’s skip the filler and trade our actual best hot takes.`],
        ['Coffee / IRL', `Better conversation in person than on a tiny screen. Coffee this week?`],
      ],
      bn: [
        ['Playful', `Point ta bhalo chilo, tobe ${refBn}-r ekta aro sharp version ache. Sunbe?`],
        ['Witty', `Direct kotha bhalo laglo. Small talk bad diye ekta honest hot take bol.`],
        ['Coffee / IRL', `Chat-e jotota bhalo lagche, samna-samni aro bhalo lagbe. Ei soptah-e coffee?`],
      ],
    },
    hank: {
      en: [
        ['Playful', `Dangerous thing to say to a writer — now I’m obligated to top ${refEn}.`],
        ['Witty', `I was trying to stay charming and mysterious, and you just ruined it in one text.`],
        ['Coffee / IRL', `Tell me that story over bad coffee and good company before I invent my own ending.`],
      ],
      bn: [
        ['Playful', `Bhalo dangerous line chilo — ebar amar upor pressure ${refBn}-ke beat korar.`],
        ['Witty', `Serious ar mysterious thakar try korchilam, ek message-ei sob sesh kore dile.`],
        ['Coffee / IRL', `Ei golpo ta screen-e noy, ek cup coffee-r opare shunte chai. Kothao bosa jak?`],
      ],
    },
    ray: {
      en: [
        ['Playful', `There’s a whole scene hiding inside ${refEn} — quiet humour always wins.`],
        ['Witty', `It feels less like a chat and more like the opening frame of a rather good film.`],
        ['Coffee / IRL', `Some conversations deserve a proper pause, a cup of tea, and zero notifications. Free soon?`],
      ],
      bn: [
        ['Playful', `${refBn} er modhye ekta puro golpo lukiye ache — ektu halka hasi-tai sobcheye bhalo.`],
        ['Witty', `Mone hocche chat noy, kono ekta bhalo cinemar opening scene cholche.`],
        ['Coffee / IRL', `Kichu kotha notification-chara ek cup cha-er sathei bhalo jome. Ei soptah-e time ache?`],
      ],
    },
    srijit: {
      en: [
        ['Playful', `Careful — ${refEn} sounds suspiciously like a plot twist before the interval.`],
        ['Witty', `Solid dialogue. I’d give it a sharp background score and leave the rest to suspense.`],
        ['Coffee / IRL', `Let’s take this debate off-script over coffee. Second half deserves better lighting.`],
      ],
      bn: [
        ['Playful', `Sabdhan — ${refBn} sune interval er ager plot twist mone hocche.`],
        ['Witty', `Dialogue ta darun. Ebar ektu BGM dilei puro scene ta jome jabe.`],
        ['Coffee / IRL', `Second half ta chat-e noy, coffee-te hok. Debate ta bhalo jombe.`],
      ],
    },
    feluda: {
      en: [
        ['Playful', `Interesting clue — ${refEn} tells me you’ve got a sharper sense of humour than you let on.`],
        ['Witty', `Elementary, really: anyone who texts like that definitely has a good story behind it.`],
        ['Coffee / IRL', `A proper detective follows up in person. Shall we test this theory over coffee?`],
      ],
      bn: [
        ['Playful', `Interesting clue — ${refBn} dekhe bujhlam sense of humour ta besh sharp.`],
        ['Witty', `Easy deduction: jar message erokom, tar kache bhalo golpo thakbei.`],
        ['Coffee / IRL', `Bhalo case samna-samni solve korai niyom. Coffee-te bosa jak?`],
      ],
    },
    byomkesh: {
      en: [
        ['Playful', `A gentle nudge at the truth — ${refEn} sounds like something only half said.`],
        ['Witty', `Between the lines is usually where the best conversation actually lives.`],
        ['Coffee / IRL', `Would rather hear the full truth over tea than piece it together over text. When works?`],
      ],
      bn: [
        ['Playful', `Ektu kotha baki roye gelo mone hocche — ${refBn}-er porer line ta ki?`],
        ['Witty', `Asol kotha ta sob somoy du-line er majhkhanei thake.`],
        ['Coffee / IRL', `Puro golpo ta cha-er sathei shunte bhalo lagbe. Kakhon free acho?`],
      ],
    },
    wilde: {
      en: [
        ['Playful', `I can resist almost anything except a reply as effortlessly good as ${refEn}.`],
        ['Witty', `Modesty is terribly overrated — especially when you’re winning the banter.`],
        ['Coffee / IRL', `Good company is the rarest luxury. Shall we schedule an unhurried coffee?`],
      ],
      bn: [
        ['Playful', `Sob kichu ignore korte pari, kintu ${refBn}-er moto bhalo line noy.`],
        ['Witty', `Banter-e tumi jite jaccho, tai bhalo lagche har ta mene nite.`],
        ['Coffee / IRL', `Bhalo adda khub rare. Ei soptah-e ekta calm coffee plan kora jak?`],
      ],
    },
    murakami: {
      en: [
        ['Playful', `Funny how ${refEn} feels like a quiet song playing in an empty café.`],
        ['Witty', `There’s probably a cat somewhere nodding politely at that thought.`],
        ['Coffee / IRL', `Let’s trade good playlists and ordinary stories over coffee one evening.`],
      ],
      bn: [
        ['Playful', `${refBn} ta sune ekta faka cafe-r halka gaaner moto laglo.`],
        ['Witty', `Ekhane kothao ekta beral thakle nischoy matha nerche.`],
        ['Coffee / IRL', `Kono ek sondhya-e bhalo gaan ar sadharon golpo niye coffee?`],
      ],
    },
  };
  return (bank[personaKey] || bank.eddie)[lang] || bank.eddie.en;
}

const DM_REPLY_TONES = ['Warm', 'Direct', 'Witty', 'Professional', 'Short'];

function getChromeAiApi() {
  if (typeof LanguageModel !== 'undefined' && typeof LanguageModel?.create === 'function') {
    return { kind: 'standard', api: LanguageModel };
  }
  if (typeof self !== 'undefined' && self.ai?.languageModel && typeof self.ai.languageModel.create === 'function') {
    return { kind: 'legacy', api: self.ai.languageModel };
  }
  return null;
}

async function checkChromeAiAvailability() {
  const found = getChromeAiApi();
  if (!found) {
    return { available: false, status: 'unavailable', note: 'Built-in AI not available in this browser — using local drafts.' };
  }
  try {
    if (found.kind === 'standard' && typeof found.api.availability === 'function') {
      const state = await found.api.availability();
      if (state === 'available' || state === 'readily') {
        return { available: true, status: 'ready', note: 'On-device AI ready' };
      }
      if (state === 'downloadable' || state === 'downloading' || state === 'after-download') {
        return { available: true, status: 'downloading', note: 'On-device AI model downloading or ready on first use' };
      }
      return { available: false, status: String(state || 'unavailable'), note: `On-device AI status: ${state || 'unavailable'}` };
    }
    if (typeof found.api.capabilities === 'function') {
      const caps = await found.api.capabilities();
      const av = caps?.available || 'no';
      if (av === 'readily') return { available: true, status: 'ready', note: 'On-device AI ready' };
      if (av === 'after-download') return { available: true, status: 'downloading', note: 'On-device AI available after model download' };
      return { available: false, status: av, note: `On-device AI status: ${av}` };
    }
    return { available: true, status: 'unknown', note: 'On-device AI detected' };
  } catch {
    return { available: false, status: 'error', note: 'Could not query on-device AI — using local drafts.' };
  }
}

async function generateChromeAiReplies({ lastMsg, transcript, username, tone, lang, hint }) {
  const found = getChromeAiApi();
  if (!found) {
    throw new Error('Built-in Chrome AI is not available in this browser.');
  }
  const langLabel = lang === 'bn' ? 'natural Banglish (Bengali written in Latin script)' : 'natural everyday English';
  const systemPrompt = [
    'You read the visible Instagram DM conversation and draft 3 natural, context-accurate replies for "You" to send next.',
    'Respond directly to what "Them" actually asked or said—never reply to generic single words out of context.',
    'Match the conversation language naturally if they mix languages (e.g. Banglish/Hinglish) unless asked otherwise.',
    'Return strictly 3 distinct replies, one per line, prefixed with "1. ", "2. ", "3. ".',
    'No quotes, no emojis, no explanations, no robotic filler.',
    'Keep each reply under 22 words.',
  ].join(' ');
  const userPrompt = [
    `Recipient: @${username || 'user'}`,
    `Tone: ${tone || 'Warm'}`,
    `Language: ${langLabel}`,
    transcript && transcript.length
      ? `Recent conversation on screen (oldest to newest):\n${transcript.map((m) => `${m.sender}: ${m.text}`).join('\n')}`
      : (lastMsg ? `Incoming message: "${lastMsg}"` : 'Incoming message: (none visible — write a natural opener)'),
    hint ? `Extra instruction: ${hint}` : '',
    'Write 3 ready-to-send replies now.',
  ].filter(Boolean).join('\n');

  const session = found.kind === 'standard'
    ? await found.api.create({ initialPrompts: [{ role: 'system', content: systemPrompt }] })
    : await found.api.create({ systemPrompt });

  try {
    const raw = String(await session.prompt(userPrompt) || '').trim();
    const lines = raw
      .split(/\n+/)
      .map((l) => l.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, '').replace(/^["'“”]+|["'“”]+$/g, '').trim())
      .filter((l) => l.length >= 2 && l.length <= 280)
      .slice(0, 3);
    if (!lines.length) throw new Error('On-device AI returned an empty response.');
    return lines.map((txt, idx) => [`${tone} ${idx + 1}`, txt]);
  } finally {
    try { session.destroy?.(); } catch {}
  }
}

function openDmPersonaHelper(username) {
  const existing = document.getElementById('ig-dm-helper-pop');
  if (existing) existing.remove();

  let persona = 'eddie';
  let lang = 'en';
  let replyMode = 'ai';
  let replyTone = 'Warm';
  try {
    persona = localStorage.getItem('ig_dm_persona') || 'eddie';
    lang = localStorage.getItem('ig_dm_lang') || 'en';
    replyMode = localStorage.getItem('ig_dm_mode') || 'ai';
    replyTone = localStorage.getItem('ig_dm_tone') || 'Warm';
  } catch {}
  const transcript = getRecentDmTranscript(10);
  const lastMsg = getLastIncomingDmText(transcript);

  const pop = document.createElement('div');
  pop.id = 'ig-dm-helper-pop';
  pop.className = 'ig-dm-helper-pop';

  const head = document.createElement('div');
  head.className = 'ig-dm-helper-head';
  const controls = document.createElement('div');
  controls.className = 'ig-dm-helper-controls';

  const sel = document.createElement('select');
  sel.className = 'ig-dm-helper-select';
  for (const p of DM_PERSONAS) {
    const o = document.createElement('option');
    o.value = p.key;
    o.textContent = p.label;
    if (p.key === persona) o.selected = true;
    sel.appendChild(o);
  }

  const langBtn = document.createElement('button');
  langBtn.type = 'button';
  langBtn.className = 'ig-dm-helper-lang';
  langBtn.textContent = lang === 'bn' ? 'Banglish' : 'EN';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'ig-dm-helper-close';
  closeBtn.textContent = '×';
  closeBtn.addEventListener('click', () => pop.remove());

  controls.append(sel, langBtn);
  head.append(controls, closeBtn);

  const ctx = document.createElement('div');
  ctx.className = 'ig-dm-helper-context';
  ctx.textContent = transcript.length
    ? `Read ${transcript.length} msgs · ${lastMsg ? `Last from them: "${lastMsg.slice(0, 42)}${lastMsg.length > 42 ? '…' : ''}"` : 'Replying in thread'}`
    : `Drafting for @${username}`;

  const modeBar = document.createElement('div');
  modeBar.className = 'ig-dm-mode-bar';
  const aiModeBtn = document.createElement('button');
  aiModeBtn.type = 'button';
  aiModeBtn.className = `ig-dm-mode-btn${replyMode === 'ai' ? ' active' : ''}`;
  aiModeBtn.textContent = 'Chrome AI';
  const localModeBtn = document.createElement('button');
  localModeBtn.type = 'button';
  localModeBtn.className = `ig-dm-mode-btn${replyMode === 'local' ? ' active' : ''}`;
  localModeBtn.textContent = 'Local Drafts';
  modeBar.append(aiModeBtn, localModeBtn);

  const aiControls = document.createElement('div');
  aiControls.className = 'ig-dm-ai-controls';
  const toneRow = document.createElement('div');
  toneRow.className = 'ig-dm-tone-row';
  for (const tName of DM_REPLY_TONES) {
    const tb = document.createElement('button');
    tb.type = 'button';
    tb.className = `ig-dm-tone-chip${tName === replyTone ? ' active' : ''}`;
    tb.textContent = tName;
    tb.addEventListener('click', () => {
      replyTone = tName;
      try { localStorage.setItem('ig_dm_tone', replyTone); } catch {}
      toneRow.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.textContent === replyTone));
      if (replyMode === 'ai') runAiGeneration();
    });
    toneRow.appendChild(tb);
  }
  const hintRow = document.createElement('div');
  hintRow.className = 'ig-dm-hint-row';
  const hintInput = document.createElement('input');
  hintInput.type = 'text';
  hintInput.className = 'ig-dm-hint-input';
  hintInput.placeholder = 'Optional note (e.g. free Friday, politely decline)';
  const genBtn = document.createElement('button');
  genBtn.type = 'button';
  genBtn.className = 'ig-dm-gen-btn';
  genBtn.textContent = 'Generate';
  hintRow.append(hintInput, genBtn);
  const statusLine = document.createElement('div');
  statusLine.className = 'ig-dm-ai-status';
  aiControls.append(toneRow, hintRow, statusLine);

  const draftsEl = document.createElement('div');
  draftsEl.className = 'ig-dm-helper-drafts';

  const appendDraftItems = (items) => {
    draftsEl.innerHTML = '';
    for (const [toneLabel, replyText] of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ig-dm-helper-draft';
      const toneEl = document.createElement('span');
      toneEl.className = 'ig-dm-helper-tone';
      toneEl.textContent = toneLabel;
      btn.appendChild(toneEl);
      btn.appendChild(document.createTextNode(replyText));
      btn.addEventListener('click', async () => {
        const box = document.querySelector('div[role="textbox"][contenteditable="true"], textarea[placeholder*="Message"]');
        if (box) {
          box.focus();
          document.execCommand('insertText', false, replyText);
          pop.remove();
        } else {
          try { await navigator.clipboard.writeText(replyText); } catch {}
          toneEl.textContent = `${toneLabel} · Copied`;
          setTimeout(() => pop.remove(), 500);
        }
      });
      draftsEl.appendChild(btn);
    }
  };

  let aiRequestId = 0;
  const runAiGeneration = async () => {
    const reqId = ++aiRequestId;
    const avail = await checkChromeAiAvailability();
    if (reqId !== aiRequestId || !document.body.contains(pop)) return;
    if (!avail.available) {
      statusLine.textContent = avail.note;
      statusLine.className = 'ig-dm-ai-status warn';
      genBtn.disabled = true;
      appendDraftItems(buildPersonaDmDrafts(persona, lang, lastMsg));
      return;
    }
    genBtn.disabled = false;
    statusLine.textContent = 'Generating on-device replies…';
    statusLine.className = 'ig-dm-ai-status';
    try {
      const freshTranscript = getRecentDmTranscript(10);
      const freshLast = getLastIncomingDmText(freshTranscript) || lastMsg;
      const aiItems = await generateChromeAiReplies({
        lastMsg: freshLast,
        transcript: freshTranscript,
        username,
        tone: replyTone,
        lang,
        hint: hintInput.value.trim(),
      });
      if (reqId !== aiRequestId || !document.body.contains(pop)) return;
      statusLine.textContent = 'Generated locally with Chrome AI';
      statusLine.className = 'ig-dm-ai-status ok';
      appendDraftItems(aiItems);
    } catch (err) {
      if (reqId !== aiRequestId || !document.body.contains(pop)) return;
      statusLine.textContent = `Chrome AI unavailable (${err?.message || 'error'}) — showing local drafts.`;
      statusLine.className = 'ig-dm-ai-status warn';
      appendDraftItems(buildPersonaDmDrafts(persona, lang, lastMsg));
    }
  };

  const renderDrafts = () => {
    aiModeBtn.classList.toggle('active', replyMode === 'ai');
    localModeBtn.classList.toggle('active', replyMode === 'local');
    aiControls.hidden = replyMode !== 'ai';
    sel.hidden = replyMode === 'ai';
    if (replyMode === 'ai') {
      runAiGeneration();
    } else {
      appendDraftItems(buildPersonaDmDrafts(persona, lang, lastMsg));
    }
  };

  aiModeBtn.addEventListener('click', () => {
    replyMode = 'ai';
    try { localStorage.setItem('ig_dm_mode', replyMode); } catch {}
    renderDrafts();
  });
  localModeBtn.addEventListener('click', () => {
    replyMode = 'local';
    try { localStorage.setItem('ig_dm_mode', replyMode); } catch {}
    renderDrafts();
  });
  genBtn.addEventListener('click', () => runAiGeneration());
  hintInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runAiGeneration();
    }
  });
  sel.addEventListener('change', () => {
    persona = sel.value;
    try { localStorage.setItem('ig_dm_persona', persona); } catch {}
    if (replyMode === 'local') renderDrafts();
  });
  langBtn.addEventListener('click', () => {
    lang = lang === 'en' ? 'bn' : 'en';
    langBtn.textContent = lang === 'bn' ? 'Banglish' : 'EN';
    try { localStorage.setItem('ig_dm_lang', lang); } catch {}
    renderDrafts();
  });

  pop.append(head, modeBar, ctx, aiControls, draftsEl);
  document.body.appendChild(pop);
  renderDrafts();

  const onEsc = (e) => {
    if (e.key === 'Escape') {
      pop.remove();
      document.removeEventListener('keydown', onEsc);
    }
  };
  document.addEventListener('keydown', onEsc);
}
