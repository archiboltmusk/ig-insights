/**
 * Odyssey Prahar Raga & Ancient Wisdom Engine:
 *  - Maps local hour to the traditional Hindustani Prahar Raga
 *  - 100% local Web Audio API Tanpura 4-beat pluck + Raga Alap with Meend glides (zero external streams)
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
      pakad: [0, 1, 2, 3, 2, 1, 0, 4, 5, 4, 3, 2, 1, 0],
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
      pakad: [0, 1, 2, 3, 4, 5, 6, 4, 3, 2, 1, 0],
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
      pakad: [0, 1, 2, 3, 4, 5, 4, 3, 2, 1, 0],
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
      pakad: [0, 1, 2, 3, 4, 5, 6, 7, 6, 4, 3, 2, 1, 0],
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
      pakad: [0, 1, 2, 3, 4, 5, 6, 4, 3, 2, 1, 0],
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
      pakad: [0, 1, 2, 3, 4, 5, 4, 3, 2, 1, 0],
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

  function getPraharRaga(hour = new Date().getHours(), overrideId = null) {
    if (overrideId && overrideId !== 'auto') {
      const found = PRAHAR_RAGAS.find((r) => r.id === overrideId);
      if (found) return found;
    }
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
  let tanpuraTimer = null;
  let activeRagaId = null;
  let currentVolume = 0.18;
  let currentDroneOnly = false;
  let lastRagaObj = null;

  function clampVol(v) {
    const num = Number(v);
    if (!Number.isFinite(num)) return 0.18;
    return Math.max(0.02, Math.min(0.5, num));
  }

  function stopRagaAudio() {
    if (motifTimer) {
      clearInterval(motifTimer);
      motifTimer = null;
    }
    if (tanpuraTimer) {
      clearInterval(tanpuraTimer);
      tanpuraTimer = null;
    }
    const oldCtx = audioCtx;
    const oldGain = masterGain;
    const oldNodes = droneNodes;

    audioCtx = null;
    masterGain = null;
    droneNodes = [];
    activeRagaId = null;

    if (!oldCtx) return false;
    try {
      if (oldGain) {
        oldGain.gain.setTargetAtTime(0.0001, oldCtx.currentTime, 0.08);
      }
      setTimeout(() => {
        for (const n of oldNodes) {
          try { n.stop?.(); } catch {}
          try { n.disconnect?.(); } catch {}
        }
        try { oldCtx.close?.(); } catch {}
      }, 260);
    } catch {
      for (const n of oldNodes) {
        try { n.stop?.(); } catch {}
      }
      try { oldCtx.close?.(); } catch {}
    }
    return false;
  }

  function pluckTanpuraString(ctx, dest, freqHz, peakGain = 0.24) {
    try {
      const osc = ctx.createOscillator();
      const oscHarm = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'triangle';
      oscHarm.type = 'sine';
      osc.frequency.setValueAtTime(freqHz, ctx.currentTime);
      oscHarm.frequency.setValueAtTime(freqHz * 2.002, ctx.currentTime);
      env.gain.setValueAtTime(0.0001, ctx.currentTime);
      env.gain.linearRampToValueAtTime(peakGain, ctx.currentTime + 0.045);
      env.gain.exponentialRampToValueAtTime(0.0008, ctx.currentTime + 2.2);
      osc.connect(env);
      oscHarm.connect(env);
      env.connect(dest);
      osc.start(ctx.currentTime);
      oscHarm.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 2.3);
      oscHarm.stop(ctx.currentTime + 2.3);
    } catch {}
  }

  function playAlapNote(ctx, dest, prevFreq, nextFreq) {
    try {
      const osc = ctx.createOscillator();
      const subOsc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      subOsc.type = 'triangle';

      const t = ctx.currentTime;
      const startFreq = prevFreq || nextFreq;
      osc.frequency.setValueAtTime(startFreq, t);
      osc.frequency.exponentialRampToValueAtTime(nextFreq, t + 0.28);
      subOsc.frequency.setValueAtTime(startFreq * 0.5, t);
      subOsc.frequency.exponentialRampToValueAtTime(nextFreq * 0.5, t + 0.28);

      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.32, t + 0.24);
      env.gain.exponentialRampToValueAtTime(0.0006, t + 2.5);

      osc.connect(env);
      subOsc.connect(env);
      env.connect(dest);
      osc.start(t);
      subOsc.start(t);
      osc.stop(t + 2.6);
      subOsc.stop(t + 2.6);
    } catch {}
  }

  function startRagaAudio(hour = new Date().getHours(), opts = {}) {
    const AudioCtor = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AudioCtor) return null;
    stopRagaAudio();

    const raga = getPraharRaga(hour, opts?.ragaId);
    currentVolume = clampVol(opts?.volume ?? currentVolume);
    currentDroneOnly = Boolean(opts?.droneOnly ?? currentDroneOnly);
    lastRagaObj = raga;

    const ctx = new AudioCtor();
    if (typeof ctx.resume === 'function' && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.setTargetAtTime(currentVolume, ctx.currentTime, 0.28);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1450, ctx.currentTime);
    gain.connect(filter);
    filter.connect(ctx.destination);

    // Subtle acoustic room reverb (synthetic stereo impulse response)
    try {
      const len = Math.floor(ctx.sampleRate * 1.4);
      const ir = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const data = ir.getChannelData(ch);
        for (let i = 0; i < len; i++) {
          data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.8);
        }
      }
      const convolver = ctx.createConvolver();
      convolver.buffer = ir;
      const wet = ctx.createGain();
      wet.gain.setValueAtTime(0.24, ctx.currentTime);
      filter.connect(convolver);
      convolver.connect(wet);
      wet.connect(ctx.destination);
    } catch {}

    // Warm continuous Tanpura harmonic bed
    const droneSpecs = [
      { ratio: 1, type: 'sine', level: 0.42, detune: 0 },
      { ratio: raga.droneFifth, type: 'triangle', level: 0.22, detune: 2.5 },
      { ratio: 2, type: 'sine', level: 0.2, detune: -2.0 },
    ];
    const nodes = droneSpecs.map((spec) => {
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = spec.type;
      osc.frequency.setValueAtTime(raga.rootHz * spec.ratio, ctx.currentTime);
      if (osc.detune) osc.detune.setValueAtTime(spec.detune, ctx.currentTime);
      oscGain.gain.setValueAtTime(spec.level, ctx.currentTime);
      osc.connect(oscGain);
      oscGain.connect(gain);
      osc.start();
      return osc;
    });

    audioCtx = ctx;
    masterGain = gain;
    droneNodes = nodes;
    activeRagaId = raga.id;

    // 4-beat plucked Tanpura cycle (Pa/Ma -> Sa -> Sa -> low Sa)
    const tanpuraSeq = [raga.droneFifth * 2, 2, 2, 1];
    let tStep = 0;
    const tickTanpura = () => {
      if (audioCtx !== ctx) return;
      if (ctx.state === 'suspended') ctx.resume?.().catch(() => {});
      const ratio = tanpuraSeq[tStep % tanpuraSeq.length];
      tStep += 1;
      pluckTanpuraString(ctx, gain, raga.rootHz * ratio, 0.22);
    };
    setTimeout(tickTanpura, 60);
    tanpuraTimer = setInterval(tickTanpura, 1450);

    // Expressive Raga Alap motif with Meend glides
    if (!currentDroneOnly) {
      const pakad = Array.isArray(raga.pakad) && raga.pakad.length
        ? raga.pakad
        : raga.intervals.map((_, i) => i);
      let mStep = 0;
      let prevFreq = raga.rootHz * 2;
      const tickAlap = () => {
        if (audioCtx !== ctx) return;
        if (ctx.state === 'suspended') ctx.resume?.().catch(() => {});
        const idx = pakad[mStep % pakad.length];
        const ratio = raga.intervals[idx % raga.intervals.length] || 1;
        const nextFreq = raga.rootHz * 2 * ratio;
        mStep += 1;
        playAlapNote(ctx, gain, prevFreq, nextFreq);
        prevFreq = nextFreq;
      };
      setTimeout(tickAlap, 180);
      motifTimer = setInterval(tickAlap, 2800);
    }

    return raga;
  }

  function setRagaVolume(vol) {
    currentVolume = clampVol(vol);
    if (masterGain && audioCtx) {
      try {
        masterGain.gain.setTargetAtTime(currentVolume, audioCtx.currentTime, 0.12);
      } catch {}
    }
    return currentVolume;
  }

  function isRagaPlaying() {
    return Boolean(audioCtx && activeRagaId);
  }

  function getRagaState(hour = new Date().getHours(), overrideId = null) {
    return {
      playing: isRagaPlaying(),
      raga: lastRagaObj && isRagaPlaying() ? lastRagaObj : getPraharRaga(hour, overrideId),
      volume: currentVolume,
      droneOnly: currentDroneOnly,
      ragaId: activeRagaId || overrideId || 'auto',
    };
  }

  function toggleRagaAudio(hour = new Date().getHours(), opts = {}) {
    if (isRagaPlaying()) {
      const curRaga = lastRagaObj || getPraharRaga(hour, opts?.ragaId);
      stopRagaAudio();
      return { playing: false, raga: curRaga };
    }
    const raga = startRagaAudio(hour, opts);
    return { playing: Boolean(raga), raga: raga || getPraharRaga(hour, opts?.ragaId) };
  }

  function getRealRagaUrl(hour = new Date().getHours(), overrideId = null) {
    const raga = getPraharRaga(hour, overrideId);
    const q = encodeURIComponent(`${raga.name} classical bansuri sitar instrumental`);
    return `https://www.youtube.com/results?search_query=${q}`;
  }

  const api = {
    PRAHAR_RAGAS,
    getPraharRaga,
    getRealRagaUrl,
    getContextualWisdom,
    startRagaAudio,
    stopRagaAudio,
    toggleRagaAudio,
    setRagaVolume,
    getRagaState,
    isRagaPlaying,
  };

  if (root && typeof root === 'object') {
    root.__odysseyRaga = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
