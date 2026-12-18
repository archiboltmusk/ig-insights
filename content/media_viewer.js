// IG Insights — Media Viewer & Download Controls
// Extracted from content/ig_enhance.js. Loaded before ig_enhance.js in manifest.json.
// Depends on isolated-world globals from ig_enhance.js at runtime: currentPrefs, showInsightsToast.

function openPhotoLightbox(srcOrList, startIndex = 0) {
  const list = Array.isArray(srcOrList) ? srcOrList.filter(Boolean) : [srcOrList].filter(Boolean);
  if (list.length === 0) return;

  let currentIndex = Math.max(0, Math.min(startIndex, list.length - 1));
  const existing = document.querySelector('.ig-insights-lightbox');
  if (existing) existing.remove();

  document.documentElement.classList.add('ig-insights-lightbox-open');
  const overlay = document.createElement('div');
  overlay.className = 'ig-insights-lightbox';

  const img = document.createElement('img');
  img.src = list[currentIndex];
  img.alt = 'Full-window photo preview';
  img.draggable = false;

  let scale = 1;
  let panX = 0;
  let panY = 0;
  let isDragging = false;
  let dragMoved = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let panStartX = 0;
  let panStartY = 0;
  let lastSwipeAt = 0;

  const zoomReadout = document.createElement('span');
  zoomReadout.className = 'ig-insights-lightbox-zoom-val';

  const clampPan = () => {
    if (scale <= 1.01) {
      panX = 0;
      panY = 0;
      return;
    }
    const maxX = ((img.clientWidth || window.innerWidth * 0.8) * (scale - 1)) / 2 + 120;
    const maxY = ((img.clientHeight || window.innerHeight * 0.8) * (scale - 1)) / 2 + 120;
    panX = Math.max(-maxX, Math.min(maxX, panX));
    panY = Math.max(-maxY, Math.min(maxY, panY));
  };

  const applyTransform = (animate = false) => {
    clampPan();
    img.style.transition = animate ? 'transform 0.16s ease' : 'none';
    img.style.transform = `translate3d(${panX.toFixed(1)}px, ${panY.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
    img.style.cursor = scale > 1.01 ? (isDragging ? 'grabbing' : 'grab') : 'zoom-in';
    zoomReadout.textContent = `${scale.toFixed(1)}x`;
  };

  const setZoomAt = (nextScale, clientX = window.innerWidth / 2, clientY = window.innerHeight / 2, animate = false) => {
    const clamped = Math.max(1, Math.min(5, nextScale));
    if (clamped <= 1.02) {
      scale = 1;
      panX = 0;
      panY = 0;
      applyTransform(animate);
      return;
    }
    const cx = clientX - window.innerWidth / 2;
    const cy = clientY - window.innerHeight / 2;
    const factor = clamped / scale;
    panX = cx - (cx - panX) * factor;
    panY = cy - (cy - panY) * factor;
    scale = clamped;
    applyTransform(animate);
  };

  img.addEventListener('click', (e) => {
    e.stopPropagation();
    if (dragMoved) {
      dragMoved = false;
      return;
    }
  });

  img.addEventListener('dblclick', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (scale > 1.05) setZoomAt(1, e.clientX, e.clientY, true);
    else setZoomAt(2.5, e.clientX, e.clientY, true);
  });

  img.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || scale <= 1.01) return;
    e.preventDefault();
    e.stopPropagation();
    isDragging = true;
    dragMoved = false;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    panStartX = panX;
    panStartY = panY;
    img.setPointerCapture?.(e.pointerId);
    applyTransform(false);
  });

  img.addEventListener('pointermove', (e) => {
    if (!isDragging) return;
    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragMoved = true;
    panX = panStartX + dx;
    panY = panStartY + dy;
    applyTransform(false);
  });

  const endDrag = () => {
    if (!isDragging) return;
    isDragging = false;
    applyTransform(false);
  };
  img.addEventListener('pointerup', endDrag);
  img.addEventListener('pointercancel', endDrag);

  overlay.addEventListener('wheel', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.ctrlKey || e.metaKey) {
      const next = scale * Math.exp(-e.deltaY * 0.012);
      setZoomAt(next, e.clientX, e.clientY, false);
      return;
    }
    if (scale > 1.01) {
      panX -= e.deltaX;
      panY -= e.deltaY;
      applyTransform(false);
      return;
    }
    if (list.length > 1 && Math.abs(e.deltaX) > 36 && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.4) {
      const now = Date.now();
      if (now - lastSwipeAt > 480) {
        lastSwipeAt = now;
        updateSlide(e.deltaX > 0 ? currentIndex + 1 : currentIndex - 1);
      }
    }
  }, { passive: false });

  const counterEl = document.createElement('div');
  counterEl.className = 'ig-insights-lightbox-counter';

  const updateSlide = (nextIdx) => {
    currentIndex = (nextIdx + list.length) % list.length;
    setZoomAt(1, window.innerWidth / 2, window.innerHeight / 2, false);
    img.src = list[currentIndex];
    counterEl.textContent = `${currentIndex + 1} / ${list.length}`;
  };

  const closeBtn = document.createElement('button');
  closeBtn.className = 'ig-insights-lightbox-close';
  closeBtn.type = 'button';
  closeBtn.textContent = '×';
  closeBtn.setAttribute('aria-label', 'Close photo viewer');

  const close = () => {
    overlay.remove();
    document.documentElement.classList.remove('ig-insights-lightbox-open');
    window.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
    if (e.key === '0') setZoomAt(1, window.innerWidth / 2, window.innerHeight / 2, true);
    if (e.key === '+' || e.key === '=') setZoomAt(scale + 0.5, window.innerWidth / 2, window.innerHeight / 2, true);
    if (e.key === '-') setZoomAt(scale - 0.5, window.innerWidth / 2, window.innerHeight / 2, true);
    if (list.length > 1 && (e.key === 'ArrowLeft' || e.key === '<' || e.key === ',')) {
      e.preventDefault();
      updateSlide(currentIndex - 1);
    }
    if (list.length > 1 && (e.key === 'ArrowRight' || e.key === '>' || e.key === '.')) {
      e.preventDefault();
      updateSlide(currentIndex + 1);
    }
    if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      downloadMediaUrl(list[currentIndex], 'jpg');
      showInsightsToast('Saving current slide');
    }
  };

  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    close();
  });
  overlay.addEventListener('click', () => {
    if (dragMoved) {
      dragMoved = false;
      return;
    }
    close();
  });
  window.addEventListener('keydown', onKey);

  const zoomHud = document.createElement('div');
  zoomHud.className = 'ig-insights-lightbox-zoom-hud';
  zoomHud.addEventListener('click', (e) => e.stopPropagation());
  const mkZoomBtn = (txt, title, fn) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = txt;
    b.title = title;
    b.addEventListener('click', fn);
    return b;
  };
  zoomHud.append(
    mkZoomBtn('−', 'Zoom out (-)', () => setZoomAt(scale - 0.5, window.innerWidth / 2, window.innerHeight / 2, true)),
    zoomReadout,
    mkZoomBtn('+', 'Zoom in (+)', () => setZoomAt(scale + 0.5, window.innerWidth / 2, window.innerHeight / 2, true)),
    mkZoomBtn('Reset', 'Reset zoom (0)', () => setZoomAt(1, window.innerWidth / 2, window.innerHeight / 2, true))
  );
  applyTransform(false);

  overlay.appendChild(img);
  overlay.appendChild(zoomHud);

  if (list.length > 1) {
    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'ig-insights-lightbox-nav prev';
    prevBtn.textContent = '‹';
    prevBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      updateSlide(currentIndex - 1);
    });

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'ig-insights-lightbox-nav next';
    nextBtn.textContent = '›';
    nextBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      updateSlide(currentIndex + 1);
    });

    counterEl.textContent = `${currentIndex + 1} / ${list.length}`;
    overlay.appendChild(prevBtn);
    overlay.appendChild(nextBtn);
    overlay.appendChild(counterEl);
  }

  if (currentPrefs.saveMedia) {
    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'ig-insights-pill-btn';
    saveBtn.textContent = '↓ Save';
    saveBtn.style.position = 'fixed';
    saveBtn.style.top = '18px';
    saveBtn.style.right = '70px';
    saveBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      downloadMediaUrl(list[currentIndex], 'jpg');
    });
    overlay.appendChild(saveBtn);
  }
  overlay.appendChild(closeBtn);
  document.body.appendChild(overlay);
}

async function downloadMediaUrl(url, ext) {
  if (!url || url.startsWith('blob:')) {
    window.alert('This video uses a chunked browser stream (MSE). You can download your own original media via Meta Accounts Center Export.');
    return;
  }
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = `ig-media-${Date.now()}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(objUrl);
  } catch {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

function ensureRelativeContainer(el) {
  const parent = el.parentElement;
  if (!parent) return null;
  const style = window.getComputedStyle(parent);
  if (style.position === 'static') {
    parent.style.position = 'relative';
  }
  return parent;
}

function resolveVisiblePhotoSrc(bar, fallbackImg) {
  const scope =
    bar.closest('div[role="presentation"]') ||
    bar.closest('article') ||
    bar.parentElement ||
    fallbackImg?.closest('div[role="presentation"], article') ||
    fallbackImg?.parentElement ||
    document.documentElement;

  const rectTarget = bar.parentElement || fallbackImg?.parentElement || document.documentElement;
  const scopeRect = rectTarget.getBoundingClientRect();
  const imgs = Array.from(scope.querySelectorAll('img')).filter((el) => {
    if (el.closest('header') || /profile picture/i.test(el.alt || '')) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 200 && r.height >= 200;
  });

  let bestImg = fallbackImg;
  let bestArea = -1;

  for (const el of imgs) {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
      continue;
    }
    const r = el.getBoundingClientRect();
    const xOverlap = Math.max(0, Math.min(r.right, scopeRect.right, window.innerWidth) - Math.max(r.left, scopeRect.left, 0));
    const yOverlap = Math.max(0, Math.min(r.bottom, scopeRect.bottom, window.innerHeight) - Math.max(r.top, scopeRect.top, 0));
    const area = xOverlap * yOverlap;
    if (area > bestArea) {
      bestArea = area;
      bestImg = el;
    }
  }

  return bestImg ? (bestImg.currentSrc || bestImg.src) : '';
}

const carouselSlideCache = new WeakMap();

function detectCarouselTotalDots(scope) {
  if (!scope || !scope.querySelectorAll) return null;
  // Classic Instagram pagination dot class
  const classicDots = scope.querySelectorAll('._acnb');
  if (classicDots.length >= 2 && classicDots.length <= 20) {
    return classicDots.length;
  }
  // Structural fallback: row of 2–20 identical small circular dots (4px–10px)
  const candidates = Array.from(scope.querySelectorAll('div, ul')).filter((el) => {
    const kids = el.children;
    if (!kids || kids.length < 2 || kids.length > 20) return false;
    const style = window.getComputedStyle(el);
    if (style.display !== 'flex' || style.flexDirection !== 'row') return false;
    let validDots = 0;
    for (const k of kids) {
      const r = k.getBoundingClientRect();
      if (r.width >= 4 && r.width <= 10 && r.height >= 4 && r.height <= 10 && Math.abs(r.width - r.height) <= 2) {
        const kr = window.getComputedStyle(k).borderRadius;
        if (kr && (kr.includes('50%') || parseFloat(kr) >= 2)) validDots++;
      }
    }
    return validDots === kids.length;
  });
  if (candidates.length === 1) return candidates[0].children.length;
  return null;
}

function resolveCarouselGallery(bar, fallbackImg) {
  const activeSrc = resolveVisiblePhotoSrc(bar, fallbackImg);
  const scope =
    bar.closest('div[role="presentation"]') ||
    bar.closest('article') ||
    bar.parentElement ||
    fallbackImg?.closest('div[role="presentation"], article') ||
    fallbackImg?.parentElement ||
    document.documentElement;

  const domSrcs = Array.from(scope.querySelectorAll('img'))
    .filter((el) => {
      if (el.closest('header') || /profile picture/i.test(el.alt || '')) return false;
      const r = el.getBoundingClientRect();
      return r.width >= 200 && r.height >= 200;
    })
    .map((el) => el.currentSrc || el.src)
    .filter(Boolean);

  // Accumulate slides seen as the user swipes through Instagram's virtualized carousel
  let seen = carouselSlideCache.get(scope);
  if (!seen) {
    seen = new Set();
    carouselSlideCache.set(scope, seen);
  }
  for (const s of domSrcs) seen.add(s);
  if (activeSrc) seen.add(activeSrc);

  const srcs = Array.from(seen);
  const detectedTotal = detectCarouselTotalDots(scope);
  const totalCount = detectedTotal && detectedTotal >= srcs.length ? detectedTotal : null;

  if (srcs.length === 0 && activeSrc) {
    return { list: [activeSrc], index: 0, loadedCount: 1, totalCount };
  }
  const idx = Math.max(0, srcs.indexOf(activeSrc));
  return { list: srcs, index: idx, loadedCount: srcs.length, totalCount };
}

function formatCarouselSaveLabel(gal) {
  if (gal.totalCount && gal.loadedCount < gal.totalCount) {
    return `Save ${gal.loadedCount}/${gal.totalCount}`;
  }
  if (gal.totalCount && gal.loadedCount >= gal.totalCount) {
    return `Save all (${gal.loadedCount})`;
  }
  return `Save (${gal.loadedCount} loaded)`;
}

function attachPhotoControls(img) {
  if (img.dataset.igInsightsBound) return;
  const rect = img.getBoundingClientRect();
  if (rect.width < 220 || rect.height < 220) return;
  // Never attach to profile/repost avatars or profile grid thumbnails (Z key zooms grid tiles)
  if (img.closest('header') || /profile picture/i.test(img.alt || '')) return;
  if (img.closest('main a[href*="/p/"], main a[href*="/reel/"]') && !img.closest('article, div[role="dialog"]')) return;

  const host = img.closest('article') || img.closest('div[role="dialog"]');
  const container = host || ensureRelativeContainer(img);
  if (!container) return;
  if (host && window.getComputedStyle(host).position === 'static') {
    host.style.position = 'relative';
  }
  img.dataset.igInsightsBound = '1';

  const postScope = img.closest('article') || img.closest('div[role="presentation"]') || container;
  if (postScope.querySelector('.ig-insights-media-bar')) return;

  const bar = document.createElement('div');
  bar.className = 'ig-insights-media-bar';

  if (currentPrefs.photoViewer) {
    const zoomBtn = document.createElement('button');
    zoomBtn.type = 'button';
    zoomBtn.className = 'ig-insights-pill-btn';
    zoomBtn.textContent = 'Zoom';
    zoomBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const gal = resolveCarouselGallery(bar, img);
      openPhotoLightbox(gal.list, gal.index);
    });
    bar.appendChild(zoomBtn);
  }
  if (currentPrefs.saveMedia) {
    const galInit = resolveCarouselGallery(bar, img);
    if (galInit.loadedCount > 1 || (galInit.totalCount && galInit.totalCount > 1)) {
      const saveAllBtn = document.createElement('button');
      saveAllBtn.type = 'button';
      saveAllBtn.className = 'ig-insights-pill-btn';
      const syncSaveLabel = () => {
        const galNow = resolveCarouselGallery(bar, img);
        saveAllBtn.textContent = formatCarouselSaveLabel(galNow);
        if (galNow.totalCount && galNow.loadedCount < galNow.totalCount) {
          saveAllBtn.title = `${galNow.loadedCount} of ${galNow.totalCount} slides are currently loaded in this tab. Swipe through the carousel to load the remaining slides.`;
        } else if (galNow.totalCount) {
          saveAllBtn.title = `All ${galNow.loadedCount} carousel slides are loaded and ready to save.`;
        } else {
          saveAllBtn.title = `${galNow.loadedCount} carousel slides are currently loaded. Swipe to capture any unmounted slides.`;
        }
        return galNow;
      };
      syncSaveLabel();
      container.addEventListener('mouseenter', syncSaveLabel);
      container.addEventListener('click', (ev) => {
        if (ev.target && ev.target.closest('button') && !ev.target.closest('.ig-insights-media-bar')) {
          setTimeout(syncSaveLabel, 220);
        }
      });
      saveAllBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const galNow = syncSaveLabel();
        galNow.list.forEach((src, idx) => {
          setTimeout(() => {
            const a = document.createElement('a');
            a.href = src;
            a.download = `ig-slide-${idx + 1}.jpg`;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.click();
          }, idx * 180);
        });
        if (galNow.totalCount && galNow.loadedCount < galNow.totalCount) {
          showInsightsToast(`Saving ${galNow.loadedCount} of ${galNow.totalCount} loaded slides — swipe to load the rest`);
        } else if (galNow.totalCount) {
          showInsightsToast(`Saving all ${galNow.loadedCount} carousel slides`);
        } else {
          showInsightsToast(`Saving ${galNow.loadedCount} loaded carousel slides`);
        }
      });
      bar.appendChild(saveAllBtn);
    }
  }

  container.addEventListener('mouseenter', () => {
    lastHoveredMediaBar = bar;
  });
  if (bar.children.length > 0) {
    container.appendChild(bar);
  } else {
    bar.style.display = 'none';
    container.appendChild(bar);
  }
}

function attachVideoControls(video) {
  if (video.dataset.igInsightsVideoBound) return;
  const host = video.closest('article') || video.closest('div[role="dialog"]');
  const container = host || ensureRelativeContainer(video);
  if (!container) return;
  if (host && window.getComputedStyle(host).position === 'static') {
    host.style.position = 'relative';
  }
  if (container.querySelector(':scope > .ig-insights-video-bar')) {
    video.dataset.igInsightsVideoBound = '1';
    return;
  }
  video.dataset.igInsightsVideoBound = '1';

  // Remember preferred video volume, mute & playback speed across posts/Reels
  try {
    const savedVol = Number(localStorage.getItem('ig_insights_vol'));
    if (Number.isFinite(savedVol) && savedVol >= 0 && savedVol <= 1) {
      video.volume = savedVol;
    }
    const savedMuted = localStorage.getItem('ig_insights_muted');
    if (savedMuted === '1' || savedMuted === '0') {
      video.muted = savedMuted === '1';
    }
    const savedRate = Number(localStorage.getItem('ig_insights_rate'));
    if (Number.isFinite(savedRate) && savedRate >= 0.5 && savedRate <= 3) {
      video.playbackRate = savedRate;
    }
  } catch {
    // ignore
  }
  video.addEventListener('volumechange', () => {
    try {
      localStorage.setItem('ig_insights_vol', String(video.volume));
      localStorage.setItem('ig_insights_muted', video.muted ? '1' : '0');
    } catch {
      // ignore
    }
  });
  video.addEventListener('ratechange', () => {
    try {
      localStorage.setItem('ig_insights_rate', String(video.playbackRate));
    } catch {
      // ignore
    }
  });

  video.addEventListener('mouseenter', () => {
    lastHoveredVideo = video;
    if (currentPrefs.storyHoverPause && window.location.pathname.startsWith('/stories') && !video.paused) {
      video.dataset.igInsightsHoverPaused = '1';
      video.pause();
    }
  });

  video.addEventListener('mouseleave', () => {
    if (video.dataset.igInsightsHoverPaused === '1' && video.dataset.igInsightsFreeze !== '1') {
      delete video.dataset.igInsightsHoverPaused;
      video.play().catch(() => {});
    }
  });

  if (currentPrefs.videoPlayer) {
    if (!window.location.pathname.startsWith('/reels')) {
      video.controls = true;
    }

    const bar = document.createElement('div');
    bar.className = 'ig-insights-video-bar';

    const freezeBtn = document.createElement('button');
    freezeBtn.type = 'button';
    freezeBtn.textContent = '⏸';
    freezeBtn.title = 'Freeze / Unfreeze playback';
    freezeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (video.dataset.igInsightsFreeze === '1') {
        delete video.dataset.igInsightsFreeze;
        freezeBtn.classList.remove('active');
        freezeBtn.textContent = '⏸';
        video.play().catch(() => {});
      } else {
        video.dataset.igInsightsFreeze = '1';
        freezeBtn.classList.add('active');
        freezeBtn.textContent = '▶';
        video.pause();
      }
    });
    bar.appendChild(freezeBtn);

    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.textContent = '-5s';
    backBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      video.currentTime = Math.max(0, video.currentTime - 5);
    });
    bar.appendChild(backBtn);

    const speeds = [1, 1.25, 1.5, 2];
    const speedBtns = [];
    for (const rate of speeds) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = `${rate}x`;
      if (video.playbackRate === rate) btn.classList.add('active');
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        video.playbackRate = rate;
        speedBtns.forEach((b) => b.classList.toggle('active', b === btn));
      });
      speedBtns.push(btn);
      bar.appendChild(btn);
    }

    const fwdBtn = document.createElement('button');
    fwdBtn.type = 'button';
    fwdBtn.textContent = '+5s';
    fwdBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      video.currentTime = Math.min(video.duration || video.currentTime + 5, video.currentTime + 5);
    });
    bar.appendChild(fwdBtn);

    const snapBtn = document.createElement('button');
    snapBtn.type = 'button';
    snapBtn.textContent = '';
    snapBtn.title = 'Capture video frame as PNG';
    snapBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth || 720;
        canvas.height = video.videoHeight || 1280;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const a = document.createElement('a');
        a.href = canvas.toDataURL('image/png');
        a.download = `ig-frame-${Date.now()}.png`;
        a.click();
      } catch {
        window.alert('Could not capture frame due to browser media security restrictions.');
      }
    });
    bar.appendChild(snapBtn);

    if (document.pictureInPictureEnabled) {
      const pipBtn = document.createElement('button');
      pipBtn.type = 'button';
      pipBtn.textContent = 'PiP';
      pipBtn.title = 'Picture-in-Picture (V)';
      pipBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        try {
          if (document.pictureInPictureElement === video) {
            await document.exitPictureInPicture();
          } else {
            await video.requestPictureInPicture();
          }
        } catch {
          // Ignore if browser blocks PiP
        }
      });
      bar.appendChild(pipBtn);
    }

    container.appendChild(bar);
  }
}



// Global Carousel & Post Modal Keyboard Shortcuts
function isEditableTarget(el) {
  if (!el) return false;
  const tag = (el.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if (el.isContentEditable) return true;
  if (el.closest && el.closest('[contenteditable="true"], [role="textbox"]')) return true;
  return false;
}

function getActivePostScope() {
  const dialog = document.querySelector('div[role="dialog"]');
  if (dialog) {
    return dialog.querySelector('article') || dialog.querySelector('div[role="presentation"]') || dialog;
  }
  if (lastHoveredMediaBar && lastHoveredMediaBar.isConnected) {
    return lastHoveredMediaBar.closest('article') || lastHoveredMediaBar.closest('div[role="presentation"]') || lastHoveredMediaBar.parentElement;
  }
  if (/^\/(p|reel)\//.test(window.location.pathname)) {
    return document.querySelector('main article') || document.querySelector('main');
  }
  return null;
}

function findCarouselArrow(scope, direction) {
  if (!scope) return null;
  const isPrev = direction === 'prev';
  const labels = isPrev
    ? ['button[aria-label="Go back"]', 'button[aria-label*="Previous" i]', 'button[aria-label*="Back" i]']
    : ['button[aria-label="Next"]', 'button[aria-label*="Next" i]'];
  for (const sel of labels) {
    const btns = Array.from(scope.querySelectorAll(sel)).filter((b) => {
      if (b.disabled || b.closest('.ig-insights-media-bar')) return false;
      const r = b.getBoundingClientRect();
      // Ignore outer dialog post-switcher arrows positioned way outside the media pane
      if (r.width === 0 || r.height === 0) return false;
      return true;
    });
    if (btns.length > 0) return btns[0];
  }
  return null;
}

function triggerMediaShortcuts() {
  if (window.__igMediaShortcutsBound) return;
  window.__igMediaShortcutsBound = true;

  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (document.documentElement.classList.contains('ig-insights-lightbox-open')) return;
    if (isEditableTarget(e.target)) return;
    if (document.querySelector('.ig-insights-cmd-backdrop, #ig-dm-helper-pop')) return;

    const scope = getActivePostScope();
    if (!scope) return;

    const k = e.key;
    if (k === '<' || k === ',' || k === '[') {
      const btn = findCarouselArrow(scope, 'prev');
      if (btn) {
        e.preventDefault();
        e.stopPropagation();
        btn.click();
      }
      return;
    }
    if (k === '>' || k === '.' || k === ']') {
      const btn = findCarouselArrow(scope, 'next');
      if (btn) {
        e.preventDefault();
        e.stopPropagation();
        btn.click();
      }
      return;
    }
    if (k === '?') {
      e.preventDefault();
      showInsightsToast('Shortcuts: < > Slide · Z Zoom · S Save slide · Shift+S Save loaded · Esc Close');
      return;
    }
    if (k === 'S' && e.shiftKey) {
      const bar = scope.querySelector('.ig-insights-media-bar') || lastHoveredMediaBar;
      const saveAllBtn = bar && Array.from(bar.querySelectorAll('button')).find((b) => /^Save\b/i.test(b.textContent || ''));
      if (saveAllBtn) {
        e.preventDefault();
        saveAllBtn.click();
      }
      return;
    }
    if (k === 's' && !e.shiftKey) {
      const bar = scope.querySelector('.ig-insights-media-bar') || lastHoveredMediaBar;
      const fallbackImg = scope.querySelector('img');
      const src = bar ? resolveVisiblePhotoSrc(bar, fallbackImg) : (fallbackImg?.currentSrc || fallbackImg?.src || '');
      if (src) {
        e.preventDefault();
        downloadMediaUrl(src, 'jpg');
        showInsightsToast('Saving current slide');
      }
      return;
    }
    if (k === 'z' || k === 'Z') {
      const bar = scope.querySelector('.ig-insights-media-bar') || lastHoveredMediaBar;
      const zoomBtn = bar && Array.from(bar.querySelectorAll('button')).find((b) => /^Zoom$/i.test(b.textContent || ''));
      if (zoomBtn) {
        e.preventDefault();
        zoomBtn.click();
      }
    }
  });
}

triggerMediaShortcuts();
