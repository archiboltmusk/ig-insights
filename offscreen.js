(() => {
  const rApi = globalThis.__odysseyRaga;
  if (!rApi) return;

  let lastOpts = {
    hour: new Date().getHours(),
    ragaId: 'auto',
    volume: 0.18,
    droneOnly: false,
  };

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg.type !== 'string') return;
    if (msg.type === 'OFFSCREEN_RAGA_START') {
      lastOpts = {
        hour: Number.isFinite(Number(msg.hour)) ? Number(msg.hour) : new Date().getHours(),
        ragaId: msg.ragaId || 'auto',
        volume: Number.isFinite(Number(msg.volume)) ? Number(msg.volume) : lastOpts.volume,
        droneOnly: Boolean(msg.droneOnly),
      };
      const playing = rApi.startRagaAudio(lastOpts.hour, lastOpts);
      const raga = rApi.getPraharRaga(lastOpts.hour, lastOpts.ragaId);
      sendResponse({ ok: true, playing, raga });
      return true;
    }
    if (msg.type === 'OFFSCREEN_RAGA_STOP') {
      rApi.stopRagaAudio();
      const raga = rApi.getPraharRaga(lastOpts.hour, lastOpts.ragaId);
      sendResponse({ ok: true, playing: false, raga });
      return true;
    }
    if (msg.type === 'OFFSCREEN_RAGA_TOGGLE') {
      lastOpts = {
        hour: Number.isFinite(Number(msg.hour)) ? Number(msg.hour) : new Date().getHours(),
        ragaId: msg.ragaId || lastOpts.ragaId || 'auto',
        volume: Number.isFinite(Number(msg.volume)) ? Number(msg.volume) : lastOpts.volume,
        droneOnly: typeof msg.droneOnly === 'boolean' ? msg.droneOnly : lastOpts.droneOnly,
      };
      const out = rApi.toggleRagaAudio(lastOpts.hour, lastOpts);
      sendResponse({ ok: true, playing: out.playing, raga: out.raga });
      return true;
    }
    if (msg.type === 'OFFSCREEN_RAGA_VOLUME') {
      const vol = rApi.setRagaVolume(msg.volume);
      lastOpts.volume = vol;
      sendResponse({ ok: true, volume: vol });
      return true;
    }
    if (msg.type === 'OFFSCREEN_RAGA_STATUS') {
      const hour = Number.isFinite(Number(msg.hour)) ? Number(msg.hour) : new Date().getHours();
      const ragaId = msg.ragaId || lastOpts.ragaId || 'auto';
      const st = rApi.getRagaState(hour, ragaId);
      sendResponse({ ok: true, playing: st.playing, raga: st.raga, volume: st.volume });
      return true;
    }
  });
})();
