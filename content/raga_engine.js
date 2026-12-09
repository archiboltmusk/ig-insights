/**
 * Odyssey Prahar Raga & Ancient Wisdom Engine:
 *  - Maps local hour to the traditional Hindustani Prahar Raga
 *  - 100% local Web Audio API Tanpura drone + soft Raga motif (zero external streams)
 *  - Contextual Bhagavad Gita, Stoic, Upanishad, and Zen wisdom
 */
(function initOdysseyRaga(root) {
  const PRAHAR_RAGAS = [
    {
      id: 'bhairav',
      hours: [4, 5, 6],
      name: 'Raga Bhairav',
      prahar: 'Dawn (4–7 AM)',
      mood: 'Stillness & waking clarity',
      rootHz: 146.83,
      droneFifth: 1.5,
      intervals: [1, 1.0667, 1.25, 1.3333, 1.5, 1.6, 1.875, 2],
    },
    {
      id: 'ahir_bhairav',
      hours: [7, 8, 9, 10, 11],
      name: 'Raga Ahir Bhairav',
      prahar: 'Morning (7 AM–12 PM)',
      mood: 'Focused execution',
      rootHz: 146.83,
      droneFifth: 1.5,
      intervals: [1, 1.0667, 1.25, 1.3333, 1.5, 1.6667, 1.7778, 2],
    },
    {
      id: 'bhimpalasi',
      hours: [12, 13, 14, 15],
      name: 'Raga Bhimpalasi',
      prahar: 'Afternoon (12–4 PM)',
      mood: 'Steady endurance',
      rootHz: 146.83,
      droneFifth: 1.5,
      intervals: [1, 1.185, 1.3333, 1.5, 1.7778, 2],
    },
    {
      id: 'yaman',
      hours: [16, 17, 18],
      name: 'Raga Yaman',
      prahar: 'Dusk (4–7 PM)',
      mood: 'Evening reflection',
      rootHz: 146.83,
      droneFifth: 1.5,
      intervals: [1, 1.125, 1.25, 1.406, 1.5, 1.6667, 1.875, 2],
    },
    {
      id: 'darbari',
      hours: [19, 20, 21, 22],
      name: 'Raga Darbari Kanada',
      prahar: 'Night (7–11 PM)',
      mood: 'Deep quiet & poise',
      rootHz: 130.81,
      droneFifth: 1.5,
      intervals: [1, 1.125, 1.185, 1.3333, 1.5, 1.6, 1.7778, 2],
    },
    {
      id: 'malkauns',
      hours: [23, 0, 1, 2, 3],
      name: 'Raga Malkauns',
      prahar: 'Late Night (11 PM–4 AM)',
      mood: 'Rest & step away',
      rootHz: 130.81,
      droneFifth: 1.3333,
      intervals: [1, 1.185, 1.3333, 1.6, 1.7778, 2],
    },
  ];

  const WISDOM_BANK = {
    scroll_impulse: [
      { source: 'Bhagavad Gita 2.62', line: 'Dwelling on sense-objects breeds attachment; guard your attention at the gate.' },
      { source: 'Epictetus', line: 'First say to yourself what you would be; then do what you have to do.' },
      { source: 'Dhammapada', line: 'As rain breaks through an ill-thatched house, craving breaks into an unguarded mind.' },
    ],
    vanity: [
      { source: 'Bhagavad Gita 2.47', line: 'You have a right to the work alone, never to its fruits or applause.' },
      { source: 'Marcus Aurelius', line: 'Waste no more time arguing about what a good person should be. Be one.' },
      { source: 'Seneca', line: 'We suffer more in imagination than in reality.' },
    ],
    work_focus: [
      { source: 'Bhagavad Gita 2.50', line: 'Yoga is skill in action—steady, unhurried, and whole.' },
      { source: 'Tao Te Ching', line: 'Nature does not hurry, yet everything is accomplished.' },
      { source: 'Mundaka Upanishad', line: 'Truth alone triumphs, not noise.' },
    ],
    late_night: [
      { source: 'Bhagavad Gita 6.17', line: 'Regulated in work, food, and sleep—clarity belongs to the balanced.' },
      { source: 'Marcus Aurelius', line: 'At dawn, remember you were made to do the work of a human being, not to scroll.' },
    ],
    general: [
      { source: 'Bhagavad Gita 2.14', line: 'Heat and cold, praise and blame come and go. Endure them steadily.' },
      { source: 'Katha Upanishad', line: 'Arise, awake, and stop not until the goal is reached.' },
      { source: 'Epictetus', line: 'No one is free who is not master of themselves.' },
    ],
  };

  function getPraharRaga(hour = new Date().getHours()) {
    const h = ((Number(hour) % 24) + 24) % 24;
    return PRAHAR_RAGAS.find((r) => r.hours.includes(h)) || PRAHAR_RAGAS[0];
  }

  function getContextualWisdom(contextKey = 'general', idx = null) {
    const list = WISDOM_BANK[contextKey] || WISDOM_BANK.general;
    const pick = Number.isInteger(idx)
      ? Math.abs(idx) % list.length
      : Math.floor(Date.now() / 60000) % list.length;
    return list[pick];
  }

  let audioCtx = null;
  let masterGain = null;
  let droneNodes = [];
  let motifTimer = null;
  let activeRagaId = null;

  function stopRagaAudio() {
    if (motifTimer) {
      clearInterval(motifTimer);
      motifTimer = null;
    }
    try {
      if (masterGain && audioCtx) {
        masterGain.gain.setTargetAtTime(0.0001, audioCtx.currentTime, 0.25);
      }
      setTimeout(() => {
        for (const n of droneNodes) {
          try { n.stop?.(); } catch {}
          try { n.disconnect?.(); } catch {}
        }
        droneNodes = [];
        try { audioCtx?.close?.(); } catch {}
        audioCtx = null;
        masterGain = null;
        activeRagaId = null;
      }, 350);
    } catch {
      droneNodes = [];
      audioCtx = null;
      masterGain = null;
      activeRagaId = null;
    }
    return false;
  }

  function startRagaAudio(hour = new Date().getHours()) {
    const AudioCtor = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AudioCtor) return null;
    stopRagaAudio();

    const raga = getPraharRaga(hour);
    const ctx = new AudioCtor();
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.setTargetAtTime(0.055, ctx.currentTime, 0.8);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(680, ctx.currentTime);
    gain.connect(filter);
    filter.connect(ctx.destination);

    const ratios = [1, raga.droneFifth, 2];
    const nodes = ratios.map((ratio, idx) => {
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = idx === 1 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(raga.rootHz * ratio, ctx.currentTime);
      oscGain.gain.setValueAtTime(idx === 0 ? 0.55 : 0.28, ctx.currentTime);
      osc.connect(oscGain);
      oscGain.connect(gain);
      osc.start();
      return osc;
    });

    let step = 0;
    motifTimer = setInterval(() => {
      if (!audioCtx || audioCtx.state !== 'running') return;
      try {
        const noteOsc = ctx.createOscillator();
        const noteGain = ctx.createGain();
        const ratio = raga.intervals[step % raga.intervals.length];
        step += 1;
        noteOsc.type = 'sine';
        noteOsc.frequency.setValueAtTime(raga.rootHz * 2 * ratio, ctx.currentTime);
        noteGain.gain.setValueAtTime(0.0001, ctx.currentTime);
        noteGain.gain.linearRampToValueAtTime(0.18, ctx.currentTime + 0.35);
        noteGain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 2.6);
        noteOsc.connect(noteGain);
        noteGain.connect(gain);
        noteOsc.start();
        noteOsc.stop(ctx.currentTime + 2.7);
      } catch {}
    }, 3200);

    audioCtx = ctx;
    masterGain = gain;
    droneNodes = nodes;
    activeRagaId = raga.id;
    return raga;
  }

  function isRagaPlaying() {
    return Boolean(audioCtx && activeRagaId);
  }

  function toggleRagaAudio(hour = new Date().getHours()) {
    if (isRagaPlaying()) {
      stopRagaAudio();
      return { playing: false, raga: getPraharRaga(hour) };
    }
    const raga = startRagaAudio(hour);
    return { playing: Boolean(raga), raga: raga || getPraharRaga(hour) };
  }

  const api = {
    PRAHAR_RAGAS,
    getPraharRaga,
    getContextualWisdom,
    startRagaAudio,
    stopRagaAudio,
    toggleRagaAudio,
    isRagaPlaying,
  };

  if (root && typeof root === 'object') {
    root.__odysseyRaga = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
