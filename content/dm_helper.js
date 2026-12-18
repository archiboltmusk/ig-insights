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

function getLastIncomingDmText() {
  const rows = Array.from(document.querySelectorAll('div[role="row"] div[dir="auto"], main div[dir="auto"]'));
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const t = (rows[i].textContent || '').trim();
    if (t.length >= 4 && t.length <= 280) return t;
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

function openDmPersonaHelper(username) {
  const existing = document.getElementById('ig-dm-helper-pop');
  if (existing) existing.remove();

  let persona = 'eddie';
  let lang = 'en';
  try {
    persona = localStorage.getItem('ig_dm_persona') || 'eddie';
    lang = localStorage.getItem('ig_dm_lang') || 'en';
  } catch {}
  const lastMsg = getLastIncomingDmText();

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
  ctx.textContent = lastMsg ? `Replying to: "${lastMsg.slice(0, 56)}${lastMsg.length > 56 ? '…' : ''}"` : `Drafting for @${username}`;

  const draftsEl = document.createElement('div');
  draftsEl.className = 'ig-dm-helper-drafts';

  const renderDrafts = () => {
    draftsEl.innerHTML = '';
    const items = buildPersonaDmDrafts(persona, lang, lastMsg);
    for (const [tone, text] of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ig-dm-helper-draft';
      const toneEl = document.createElement('span');
      toneEl.className = 'ig-dm-helper-tone';
      toneEl.textContent = tone;
      btn.appendChild(toneEl);
      btn.appendChild(document.createTextNode(text));
      btn.addEventListener('click', async () => {
        const box = document.querySelector('div[role="textbox"][contenteditable="true"], textarea[placeholder*="Message"]');
        if (box) {
          box.focus();
          document.execCommand('insertText', false, text);
          pop.remove();
        } else {
          try { await navigator.clipboard.writeText(text); } catch {}
          toneEl.textContent = `${tone} · Copied`;
          setTimeout(() => pop.remove(), 500);
        }
      });
      draftsEl.appendChild(btn);
    }
  };

  sel.addEventListener('change', () => {
    persona = sel.value;
    try { localStorage.setItem('ig_dm_persona', persona); } catch {}
    renderDrafts();
  });
  langBtn.addEventListener('click', () => {
    lang = lang === 'en' ? 'bn' : 'en';
    langBtn.textContent = lang === 'bn' ? 'Banglish' : 'EN';
    try { localStorage.setItem('ig_dm_lang', lang); } catch {}
    renderDrafts();
  });

  pop.append(head, ctx, draftsEl);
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
