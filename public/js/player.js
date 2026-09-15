import { fetchPlaybackState } from './api-client.js';
import { createProgressBar } from './progress-bar.js';
import { createPlaybackSync } from './playback-sync.js';

function getElements() {
  const playerRoot = document.querySelector('[data-player-root]');

  if (!playerRoot) {
    return null;
  }

  const q = (selector) => playerRoot.querySelector(selector);

  return {
    playerRoot,
    decks: Array.from(playerRoot.querySelectorAll('[data-audio-player]')),
    playButton: q('[data-play-button]'),
    playIcon: q('[data-play-icon]'),
    playLabel: q('[data-play-label]'),
    playSpinner: q('[data-play-spinner]'),
    pauseButton: q('[data-pause-button]'),
    volumeSlider: q('[data-volume-slider]'),
    volumeValue: q('[data-volume-value]'),
    artwork: q('[data-artwork]'),
    trackCover: q('[data-track-cover]'),
    coverBackdrop: q('[data-cover-backdrop]'),
    trackName: q('[data-track-name]'),
    trackArtist: q('[data-track-artist]'),
    trackAlbum: q('[data-track-album]'),
    trackAlbumSeparator: q('[data-track-album-separator]'),
    trackTags: q('[data-track-tags]'),
    queuePrevious: q('[data-queue-previous]'),
    queueCurrent: q('[data-queue-current]'),
    queueNext: q('[data-queue-next]'),
    queuePreviousCover: q('[data-queue-previous-cover]'),
    queueCurrentCover: q('[data-queue-current-cover]'),
    queueNextCover: q('[data-queue-next-cover]'),
    mixBadge: q('[data-mix-badge]'),
    mixLabel: q('[data-mix-label]'),
    listenersCount: q('[data-listeners-count]'),
    trackTransition: q('[data-track-transition]'),
    playbackStatus: q('[data-playback-status]'),
    statusMessage: q('[data-status-message]'),
    connectionBadge: q('[data-connection-badge]'),
    connectionLabel: q('[data-connection-label]'),
    progressFill: q('[data-progress-fill]'),
    linearVisualizer: q('[data-linear-visualizer]'),
    currentTime: q('[data-current-time]'),
    totalTime: q('[data-total-time]'),
    trackDuration: q('[data-track-duration]'),
  };
}

const getTrackTitle = (track, fallback) =>
  track?.metadata?.title ?? track?.name ?? fallback;

function createUi(elements, progressBar) {
  let currentCoverUrl;
  let coverRequestId = 0;

  function setPlayPending(isPending, label = 'Connecting...') {
    elements.playButton.disabled = isPending;

    if (elements.playIcon) {
      elements.playIcon.classList.toggle('hidden', isPending);
    }

    if (elements.playSpinner) {
      elements.playSpinner.classList.toggle('hidden', !isPending);
    }

    if (elements.playLabel) {
      elements.playLabel.textContent = isPending ? label : 'Play';
    }
  }

  function setConnection(state, label) {
    elements.connectionBadge.dataset.state = state;
    elements.connectionLabel.textContent = label;
  }

  function setStatus(message) {
    if (elements.statusMessage) {
      elements.statusMessage.textContent = message;
    }
    if (elements.playbackStatus) {
      elements.playbackStatus.textContent = message;
    }
  }

  function applyCover(url) {
    elements.artwork?.classList.toggle('has-cover', Boolean(url));

    if (elements.trackCover) {
      if (url) {
        elements.trackCover.src = url;
      } else {
        elements.trackCover.removeAttribute('src');
      }
    }

    if (elements.coverBackdrop) {
      elements.coverBackdrop.style.backgroundImage = url ? `url("${url}")` : '';
      elements.coverBackdrop.classList.toggle('is-visible', Boolean(url));
    }
  }

  /** Decode the image first so the disc never flashes an empty label. */
  function setCover(url) {
    const nextUrl = url ?? null;
    if (nextUrl === currentCoverUrl) {
      return;
    }

    currentCoverUrl = nextUrl;
    const requestId = ++coverRequestId;

    if (!nextUrl) {
      applyCover(null);
      return;
    }

    const image = new Image();
    image.src = nextUrl;
    const ready = image.decode ? image.decode() : Promise.resolve();
    ready
      .then(() => requestId === coverRequestId && applyCover(nextUrl))
      .catch(() => requestId === coverRequestId && applyCover(null));
  }

  function setTrack(track) {
    const metadata = track?.metadata ?? {};
    const trackTitle = getTrackTitle(track, 'No track available');

    elements.trackName.textContent = trackTitle;
    if (elements.queueCurrent) {
      elements.queueCurrent.textContent = trackTitle;
    }
    elements.trackArtist.textContent = metadata.artist ?? 'Unknown artist';

    const hasAlbum = Boolean(metadata.album);
    elements.trackAlbum.textContent = metadata.album ?? '';
    elements.trackAlbum.classList.toggle('hidden', !hasAlbum);
    elements.trackAlbumSeparator?.classList.toggle('hidden', !hasAlbum);

    if (elements.trackTags) {
      const tags = [metadata.genre, metadata.year].filter(Boolean);
      elements.trackTags.replaceChildren(
        ...tags.map((tag) => {
          const chip = document.createElement('span');
          chip.className = 'track-tag';
          chip.textContent = String(tag);
          return chip;
        }),
      );
      elements.trackTags.classList.toggle('hidden', tags.length === 0);
    }

    setCover(metadata.coverUrl);

    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: trackTitle,
        artist: metadata.artist ?? 'shirazidev radio',
        album: metadata.album ?? 'Live Stream',
        artwork: metadata.coverUrl
          ? [
              {
                src: new URL(metadata.coverUrl, window.location.href).href,
                sizes: '512x512',
              },
            ]
          : [{ src: new URL('/icon.svg', window.location.href).href }],
      });
    }
  }

  function setListeners(count) {
    if (elements.listenersCount) {
      elements.listenersCount.textContent = count ?? 0;
    }
  }

  function setQueueItem(titleElement, coverElement, track, fallback) {
    if (titleElement) {
      titleElement.textContent = getTrackTitle(track, fallback);
    }

    if (coverElement) {
      const coverUrl = track?.metadata?.coverUrl;
      if (coverUrl) {
        if (coverElement.getAttribute('src') !== coverUrl) {
          coverElement.src = coverUrl;
        }
      } else {
        coverElement.removeAttribute('src');
      }
      coverElement.classList.toggle('hidden', !coverUrl);
    }
  }

  function setQueue(previousTrack, currentTrack, nextTrack) {
    setQueueItem(
      elements.queuePrevious,
      elements.queuePreviousCover,
      previousTrack,
      'No previous track',
    );
    setQueueItem(
      elements.queueCurrent,
      elements.queueCurrentCover,
      currentTrack,
      'No track available',
    );
    setQueueItem(
      elements.queueNext,
      elements.queueNextCover,
      nextTrack,
      'Up next soon',
    );
  }

  function setMix(crossfadeMs) {
    if (!elements.mixBadge) {
      return;
    }

    const seconds = Math.round((crossfadeMs ?? 0) / 1000);
    elements.mixBadge.classList.toggle('hidden', seconds <= 0);
    if (elements.mixLabel) {
      elements.mixLabel.textContent = `Mix ${seconds}s`;
    }
  }

  function setMixing(isMixing) {
    elements.playerRoot.classList.toggle('is-mixing', isMixing);
  }

  function setTrackTransition(message, isChanging = false) {
    elements.trackTransition.textContent = message;
    elements.trackTransition.classList.toggle('is-changing', isChanging);
  }

  function setPlaying(isPlaying) {
    elements.playerRoot.classList.toggle('is-playing', isPlaying);
    elements.playButton.classList.toggle('hidden', isPlaying);
    elements.pauseButton.classList.toggle('hidden', !isPlaying);

    if (!isPlaying) {
      setPlayPending(false);
    }
  }

  function setLoading(isLoading) {
    progressBar.setLoading(isLoading);
    elements.playerRoot.classList.toggle('is-loading', isLoading);
  }

  return {
    setConnection,
    setPlayPending,
    setStatus,
    setTrack,
    setQueue,
    setListeners,
    setMix,
    setMixing,
    setTrackTransition,
    setPlaying,
    setLoading,
  };
}

document.addEventListener('DOMContentLoaded', () => {
  const elements = getElements();

  if (!elements || elements.decks.length === 0) {
    return;
  }

  // ─── Decks ───────────────────────────────────────────────────────────────
  // Two <audio> elements: the "active" deck is on air, the other one is
  // either idle or fading out during a crossfade.
  const decks = elements.decks;
  let activeDeckIndex = 0;
  const getActiveAudio = () => decks[activeDeckIndex];

  const progressBar = createProgressBar(elements);
  const playbackSync = createPlaybackSync(getActiveAudio, progressBar);
  const ui = createUi(elements, progressBar);

  const playbackStateUrl = elements.playerRoot.dataset.playbackStateUrl;
  const streamUrl = elements.playerRoot.dataset.streamUrl;

  const docEl = document.documentElement;
  const docBody = document.body;

  let currentTrackKey = null;
  let currentTrackToken = null;
  let pollTimer = null;
  let activePollController = null;
  let isUserPaused = false;
  let isSyncInFlight = false;
  let hasHydrated = false;
  let handoffTriggeredForTrack = false;
  let beatRafId = null;
  let isVisualizerStarting = false;
  let audioContext = null;
  let masterGain = null;
  const deckGains = new Map();
  const elementFadeTimers = new Map();
  let analyserNode = null;
  let beatDataArray = null;
  let lastVisualizerFrameTime = 0;
  let lastAppliedSpectrum = {
    low: -1,
    mid: -1,
    high: -1,
    overall: -1,
    shift: -999,
    transient: -1,
  };
  let smoothedSpectrum = {
    low: 0,
    mid: 0,
    high: 0,
    overall: 0,
  };
  let rhythmHit = 0;
  let isStartingPlayback = false;
  let lastReconnectAttemptMs = 0;
  let reconnectTimer = null;
  let reconnectDelay = 3200;
  let listenersSocket = null;
  let listenersSocketRetryTimer = null;
  let mixOutMs = 0;
  let crossfadeCleanupTimer = null;
  const listenerSessionStorageKey = 'music-stream-listener-id';
  let visualizerBars = [];

  const isIOS =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isMobileViewport = window.matchMedia('(max-width: 768px)').matches;
  const prefersReducedMotion = window.matchMedia(
    '(prefers-reduced-motion: reduce)',
  ).matches;
  const isDesktopViewport = window.matchMedia('(min-width: 641px)').matches;
  const visualizerLiteMode = isIOS || isMobileViewport || prefersReducedMotion;
  const visualizerDisabled = prefersReducedMotion;
  const visualizerFrameMs = visualizerLiteMode ? 75 : 34;
  const linearVisualizerBarCount =
    !visualizerLiteMode && isDesktopViewport ? 28 : 18;
  const INV_255 = 1 / 255;

  if (visualizerLiteMode) {
    docBody.classList.add('visualizer-lite');
  }

  if (visualizerDisabled) {
    docBody.classList.add('visualizer-off');
  }

  // Load saved volume
  let userVolume = 0.75;
  try {
    const parsed = parseInt(
      window.localStorage.getItem('music-stream-volume') ?? '',
      10,
    );
    if (!isNaN(parsed) && parsed >= 0 && parsed <= 100) {
      userVolume = parsed / 100;
    }
  } catch {
    // Storage unavailable (private mode) — keep the default.
  }
  const initialVolume = Math.round(userVolume * 100);
  elements.volumeSlider.value = initialVolume;
  elements.volumeValue.textContent = `${initialVolume}%`;
  elements.volumeSlider.style.setProperty('--volume', `${initialVolume}%`);

  for (const deck of decks) {
    deck.preload = 'auto';
    deck.playsInline = true;
    deck.setAttribute('playsinline', '');
    deck.volume = userVolume;
  }

  if ('audioSession' in navigator && navigator.audioSession) {
    try {
      navigator.audioSession.type = 'playback';
    } catch {
      // Ignore unsupported audioSession assignment failures.
    }
  }

  playbackSync.start();
  ui.setLoading(true);

  // ─── Audio graph & mixing ────────────────────────────────────────────────

  /**
   * deck → deckGain ─┬→ masterGain → speakers
   *                  └→ analyser (visualizer, unaffected by volume)
   * Must first run inside a user gesture so the context isn't suspended.
   */
  function ensureAudioGraph() {
    if (masterGain) {
      return true;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      return false;
    }

    try {
      audioContext = new AudioCtx({ latencyHint: 'playback' });
      masterGain = audioContext.createGain();
      masterGain.gain.value = userVolume;
      masterGain.connect(audioContext.destination);

      for (const deck of decks) {
        const source = audioContext.createMediaElementSource(deck);
        const gain = audioContext.createGain();
        gain.gain.value = deck === getActiveAudio() ? 1 : 0;
        source.connect(gain);
        gain.connect(masterGain);
        deck.volume = 1;
        deckGains.set(deck, gain);
      }

      return true;
    } catch (error) {
      console.warn('Web Audio unavailable, mixing uses element volume:', error);
      masterGain = null;
      deckGains.clear();
      return false;
    }
  }

  /** Equal-power curve so the mix doesn't dip in loudness halfway through. */
  function buildFadeCurve(from, to) {
    const steps = 64;
    const curve = new Float32Array(steps);
    for (let i = 0; i < steps; i++) {
      const t = i / (steps - 1);
      curve[i] =
        to > from
          ? from + (to - from) * Math.sin((t * Math.PI) / 2)
          : to + (from - to) * Math.cos((t * Math.PI) / 2);
    }
    return curve;
  }

  function rampDeck(deck, target, durationSec = 0) {
    const gain = deckGains.get(deck);

    if (gain && audioContext) {
      const now = audioContext.currentTime;
      const from = gain.gain.value;
      gain.gain.cancelScheduledValues(now);

      if (durationSec > 0 && Math.abs(from - target) > 0.001) {
        gain.gain.setValueCurveAtTime(
          buildFadeCurve(from, target),
          now,
          durationSec,
        );
      } else {
        gain.gain.setValueAtTime(target, now);
      }
      return;
    }

    // Fallback without Web Audio (iOS ignores this, so it just hard-cuts)
    window.clearInterval(elementFadeTimers.get(deck));
    const targetVolume = target * userVolume;

    if (durationSec <= 0) {
      deck.volume = targetVolume;
      return;
    }

    const startVolume = deck.volume;
    const startedAt = performance.now();
    const timer = window.setInterval(() => {
      const t = Math.min(1, (performance.now() - startedAt) / (durationSec * 1000));
      deck.volume = startVolume + (targetVolume - startVolume) * t;
      if (t >= 1) {
        window.clearInterval(timer);
      }
    }, 50);
    elementFadeTimers.set(deck, timer);
  }

  function stopDeck(deck) {
    window.clearInterval(elementFadeTimers.get(deck));
    deck.pause();
    deck.playbackRate = 1;
    if (deck.hasAttribute('src')) {
      deck.removeAttribute('src');
      deck.load(); // closes the HTTP stream
    }
    rampDeck(deck, 0);
  }

  /** Abort any running crossfade and leave only the active deck audible. */
  function settleDecks() {
    if (crossfadeCleanupTimer) {
      window.clearTimeout(crossfadeCleanupTimer);
      crossfadeCleanupTimer = null;
    }

    for (const deck of decks) {
      if (deck !== getActiveAudio()) {
        stopDeck(deck);
      }
    }

    ui.setMixing(false);
  }

  async function crossfadeTo(streamSource, fadeMs) {
    const outgoing = getActiveAudio();
    const incomingIndex = (activeDeckIndex + 1) % decks.length;
    const incoming = decks[incomingIndex];

    settleDecks();
    rampDeck(incoming, 0);
    incoming.src = streamSource;
    incoming.load();

    // Switch before play() so buffering/error events from the new deck count
    activeDeckIndex = incomingIndex;

    try {
      await incoming.play();
    } catch (error) {
      stopDeck(outgoing);
      throw error;
    }

    const fadeSec = fadeMs / 1000;
    ui.setMixing(true);
    ui.setTrackTransition('Mixing into the next track…', true);
    rampDeck(incoming, 1, fadeSec);
    rampDeck(outgoing, 0, fadeSec);

    crossfadeCleanupTimer = window.setTimeout(() => {
      crossfadeCleanupTimer = null;
      stopDeck(outgoing);
      ui.setMixing(false);
      ui.setTrackTransition('Synced to the live broadcast', false);
    }, fadeMs + 150);
  }

  function pauseAllDecks() {
    settleDecks();
    getActiveAudio().pause();
  }

  // ─── Visualizer ──────────────────────────────────────────────────────────

  function initializeLinearVisualizer() {
    if (!elements.linearVisualizer) {
      return;
    }

    elements.linearVisualizer.innerHTML = '';
    visualizerBars = Array.from(
      { length: linearVisualizerBarCount },
      (_, index) => {
        const bar = document.createElement('span');
        bar.className = 'linear-visualizer-bar';
        bar.style.setProperty('--bar-index', String(index));
        elements.linearVisualizer.appendChild(bar);
        return bar;
      },
    );
  }

  function buildStreamUrl(trackKey, trackToken) {
    const url = new URL(streamUrl, window.location.href);
    if (trackKey) {
      url.searchParams.set('track', trackKey);
    }
    if (trackToken) {
      url.searchParams.set('token', trackToken);
    }
    const listenerClientId = getListenerClientId();
    if (listenerClientId) {
      url.searchParams.set('clientId', listenerClientId);
    }
    return url.href;
  }

  function getListenerClientId() {
    try {
      const existingId = window.localStorage.getItem(listenerSessionStorageKey);
      if (existingId) {
        return existingId;
      }

      const generatedId =
        window.crypto?.randomUUID?.() ??
        `listener-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

      window.localStorage.setItem(listenerSessionStorageKey, generatedId);
      return generatedId;
    } catch {
      return `listener-fallback-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    }
  }

  function getTrackToken(trackKey, startedAt) {
    if (!trackKey) {
      return null;
    }

    return startedAt ? `${trackKey}:${startedAt}` : trackKey;
  }

  function setBeatVars(spectrum, shiftPx, transient) {
    const intensityBoost = visualizerLiteMode ? 1.35 : 1.6;
    const low = Math.min(Math.max(spectrum.low * intensityBoost, 0), 1);
    const mid = Math.min(Math.max(spectrum.mid * intensityBoost, 0), 1);
    const high = Math.min(Math.max(spectrum.high * intensityBoost, 0), 1);
    const overall = Math.min(Math.max(spectrum.overall * intensityBoost, 0), 1);

    const minDelta = visualizerLiteMode ? 0.03 : 0.015;
    const isUnchanged =
      Math.abs(low - lastAppliedSpectrum.low) < minDelta &&
      Math.abs(mid - lastAppliedSpectrum.mid) < minDelta &&
      Math.abs(high - lastAppliedSpectrum.high) < minDelta &&
      Math.abs(overall - lastAppliedSpectrum.overall) < minDelta &&
      Math.abs(shiftPx - lastAppliedSpectrum.shift) <
        (visualizerLiteMode ? 0.9 : 0.4) &&
      Math.abs(transient - lastAppliedSpectrum.transient) < minDelta;

    if (isUnchanged) {
      return;
    }

    lastAppliedSpectrum = {
      low,
      mid,
      high,
      overall,
      shift: shiftPx,
      transient,
    };

    docBody.classList.add('beat-reactive');

    // Batch CSS property updates to minimize layout thrashing
    const glow = (0.15 + overall * 0.85).toFixed(3);
    const rhythmHitClamped = Math.min(Math.max(transient, 0), 1).toFixed(3);

    docEl.style.cssText = `--beat-intensity:${overall.toFixed(3)};--beat-shift:${shiftPx.toFixed(2)}px;--beat-glow:${glow};--band-low:${low.toFixed(3)};--band-mid:${mid.toFixed(3)};--band-high:${high.toFixed(3)};--rhythm-hit:${rhythmHitClamped};`;
  }

  function resetBeatVars() {
    docBody.classList.remove('beat-reactive');
    docEl.style.cssText = '--beat-intensity:0;--beat-shift:0px;--beat-glow:0.2;--band-low:0;--band-mid:0;--band-high:0;--rhythm-hit:0;';

    lastAppliedSpectrum = {
      low: -1,
      mid: -1,
      high: -1,
      overall: -1,
      shift: -999,
      transient: -1,
    };
    resetLinearVisualizer();
  }

  function updateLinearVisualizer(data) {
    if (!visualizerBars.length || !data?.length) {
      return;
    }

    const binsPerBar = Math.max(
      1,
      Math.floor(data.length / visualizerBars.length),
    );
    const midpoint = (visualizerBars.length - 1) / 2;
    const count = visualizerBars.length;

    for (let index = 0; index < count; index++) {
      const bar = visualizerBars[index];
      const start = index * binsPerBar;
      const end = index === count - 1 ? data.length : start + binsPerBar;
      const level = averageBand(data, start, end);
      const distanceFromCenter = Math.abs(index - midpoint) / Math.max(1, midpoint);
      const waveEnvelope = 1 - distanceFromCenter * 0.45;
      const easedLevel = Math.min(1, 0.06 + level * 1.15 * waveEnvelope);
      const previousLevel = Number.parseFloat(
        bar.style.getPropertyValue('--bar-level') || '0.08',
      );
      const smoothedLevel = previousLevel * 0.45 + easedLevel * 0.55;
      bar.style.cssText = `--bar-index:${index};--bar-level:${smoothedLevel.toFixed(3)};--bar-glow:${Math.min(1, smoothedLevel * 0.75).toFixed(3)};`;
    }
  }

  function resetLinearVisualizer() {
    if (!visualizerBars.length) {
      return;
    }

    const count = visualizerBars.length;
    for (let index = 0; index < count; index++) {
      const bar = visualizerBars[index];
      bar.style.cssText = `--bar-index:${index};--bar-level:0.06;--bar-glow:0;`;
    }
  }

  function averageBand(data, start, end) {
    const safeStart = Math.max(0, start);
    const safeEnd = Math.min(data.length, end);
    const count = Math.max(1, safeEnd - safeStart);

    let total = 0;
    for (let i = safeStart; i < safeEnd; i += 1) {
      total += data[i];
    }

    return (total / count) * INV_255;
  }

  function ensureBeatAnalyzer() {
    if (visualizerDisabled) {
      return false;
    }

    if (analyserNode && beatDataArray) {
      return true;
    }

    if (!ensureAudioGraph()) {
      return false;
    }

    try {
      analyserNode = audioContext.createAnalyser();
      analyserNode.fftSize = visualizerLiteMode ? 128 : 256;
      analyserNode.smoothingTimeConstant = visualizerLiteMode ? 0.9 : 0.84;
      for (const gain of deckGains.values()) {
        gain.connect(analyserNode);
      }

      beatDataArray = new Uint8Array(analyserNode.frequencyBinCount);
      return true;
    } catch (error) {
      console.warn('Beat analyzer unavailable:', error);
      return false;
    }
  }

  async function startBeatReactiveWallpaper() {
    if (visualizerDisabled || document.hidden || isVisualizerStarting) {
      return;
    }

    if (!ensureBeatAnalyzer()) {
      return;
    }

    isVisualizerStarting = true;

    try {
      if (audioContext?.state === 'suspended') {
        await audioContext.resume();
      }
    } finally {
      isVisualizerStarting = false;
    }

    if (beatRafId) {
      return;
    }

    const renderBeat = (timestamp) => {
      if (!analyserNode || !beatDataArray || getActiveAudio().paused) {
        beatRafId = null;
        return;
      }

      if (document.hidden) {
        beatRafId = null;
        return;
      }

      if (timestamp - lastVisualizerFrameTime < visualizerFrameMs) {
        beatRafId = window.requestAnimationFrame(renderBeat);
        return;
      }
      lastVisualizerFrameTime = timestamp;

      analyserNode.getByteFrequencyData(beatDataArray);

      const totalBins = beatDataArray.length;
      const lowEnd = Math.max(4, Math.floor(totalBins * 0.14));
      const midEnd = Math.max(lowEnd + 6, Math.floor(totalBins * 0.56));

      const low = averageBand(beatDataArray, 0, lowEnd);
      const mid = averageBand(beatDataArray, lowEnd, midEnd);
      const high = averageBand(beatDataArray, midEnd, totalBins);

      const overall = Math.min(1, low * 0.45 + mid * 0.35 + high * 0.2);

      const previousLow = smoothedSpectrum.low;
      const previousMid = smoothedSpectrum.mid;
      const transient = Math.max(
        0,
        (low - previousLow) * 2.2,
        (mid - previousMid) * 1.7,
      );

      smoothedSpectrum.low = smoothedSpectrum.low * 0.62 + low * 0.38;
      smoothedSpectrum.mid = smoothedSpectrum.mid * 0.66 + mid * 0.34;
      smoothedSpectrum.high = smoothedSpectrum.high * 0.72 + high * 0.28;
      smoothedSpectrum.overall =
        smoothedSpectrum.overall * 0.64 + overall * 0.36;

      rhythmHit = Math.max(transient * 1.2, rhythmHit * 0.8);

      // Bass drives vertical pulse, mids and highs add subtle counter-motion.
      const shift =
        -20 * smoothedSpectrum.low +
        6 * smoothedSpectrum.mid -
        3.5 * smoothedSpectrum.high;
      setBeatVars(smoothedSpectrum, shift, rhythmHit);
      updateLinearVisualizer(beatDataArray);

      beatRafId = window.requestAnimationFrame(renderBeat);
    };

    beatRafId = window.requestAnimationFrame(renderBeat);
  }

  function stopBeatReactiveWallpaper() {
    if (beatRafId) {
      window.cancelAnimationFrame(beatRafId);
      beatRafId = null;
    }

    smoothedSpectrum = {
      low: 0,
      mid: 0,
      high: 0,
      overall: 0,
    };
    rhythmHit = 0;
    lastVisualizerFrameTime = 0;
    resetBeatVars();
  }

  // ─── Connection & playback ───────────────────────────────────────────────

  function clearReconnectTimer() {
    if (reconnectTimer) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function attachListenersSocket() {
    if (listenersSocket || typeof window.io !== 'function') {
      return;
    }

    const clientId = getListenerClientId();
    listenersSocket = window.io('/listeners', {
      transports: ['websocket'],
      query: { clientId },
    });

    listenersSocket.on('listeners:count', (payload) => {
      if (!payload || typeof payload.count !== 'number') {
        return;
      }

      ui.setListeners(payload.count);
    });
  }

  function connectListenersSocketWithRetry(attempt = 0) {
    attachListenersSocket();

    if (listenersSocket || attempt >= 10) {
      return;
    }

    listenersSocketRetryTimer = window.setTimeout(() => {
      connectListenersSocketWithRetry(attempt + 1);
    }, 300);
  }

  function queueHardReconnect() {
    if (isUserPaused || !currentTrackKey || reconnectTimer) {
      return;
    }

    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;

      if (isUserPaused || !currentTrackKey) {
        return;
      }

      const now = Date.now();
      if (now - lastReconnectAttemptMs < Math.max(1000, reconnectDelay - 500)) {
        return;
      }

      const likelyStarved =
        getActiveAudio().readyState < HTMLMediaElement.HAVE_FUTURE_DATA;
      if (!likelyStarved) {
        // Recovered naturally
        reconnectDelay = 3200;
        return;
      }

      lastReconnectAttemptMs = now;
      // Exponential backoff, cap at 30 seconds
      reconnectDelay = Math.min(30000, reconnectDelay * 2.0);

      beginPlayback(currentTrackKey, currentTrackToken, {
        forceReload: true,
      }).catch(() => {});
    }, reconnectDelay);
  }

  /**
   * @param {object} options
   * @param {boolean} [options.forceReload] - Reopen the stream even if the URL is unchanged.
   * @param {number} [options.mixMs] - Crossfade from the deck on air instead of cutting.
   * @param {object} [options.state] - Playback state to sync once the new source is live.
   */
  async function beginPlayback(trackKey, trackToken, options = {}) {
    if (!trackKey) {
      return;
    }

    if (isStartingPlayback) {
      return;
    }

    const { forceReload = false, mixMs = 0, state = null } = options;
    const streamSource = buildStreamUrl(trackKey, trackToken);
    const normalizedStreamSource = new URL(streamSource, window.location.href)
      .href;
    const shouldMix =
      mixMs > 0 && decks.length > 1 && !getActiveAudio().paused;

    isStartingPlayback = true;
    if (!shouldMix) {
      ui.setPlayPending(true, 'Connecting...');
    }

    // Build the graph inside the user gesture so the context isn't suspended
    ensureAudioGraph();
    if (audioContext?.state === 'suspended') {
      audioContext.resume().catch(() => {});
    }

    try {
      if (shouldMix) {
        await crossfadeTo(streamSource, mixMs);
      } else {
        settleDecks();
        const audio = getActiveAudio();
        if (forceReload || audio.src !== normalizedStreamSource) {
          audio.src = streamSource;
          audio.load();
        }
        rampDeck(audio, 1);
        await audio.play();
      }

      await startBeatReactiveWallpaper();
      ui.setPlaying(true);
      ui.setStatus('Playing live stream');
      ui.setConnection('connected', 'Live');
      // Reset reconnect delay on success
      reconnectDelay = 3200;
    } catch {
      ui.setPlaying(false);
      ui.setStatus('Ready to play');
      ui.setConnection('loading', 'Waiting for interaction');
    } finally {
      isStartingPlayback = false;
      ui.setPlayPending(false);
      if (state) {
        playbackSync.update(state);
      }
    }
  }

  function scheduleNextPoll(delayMs) {
    window.clearTimeout(pollTimer);
    pollTimer = window.setTimeout(() => {
      syncPlaybackState();
    }, delayMs);
  }

  async function syncPlaybackState() {
    if (activePollController) {
      // Abort any pending fetch to avoid stale state causing flicker
      activePollController.abort();
    }

    activePollController = new AbortController();
    const signal = activePollController.signal;

    if (!hasHydrated) {
      ui.setLoading(true);
    }

    try {
      isSyncInFlight = true;
      const state = await fetchPlaybackState(playbackStateUrl, signal);

      if (!state.track) {
        ui.setStatus('Waiting for the next track');
        ui.setConnection('loading', 'Idle');
        hasHydrated = true;
        ui.setLoading(false);
        scheduleNextPoll(1600);
        return;
      }

      hasHydrated = true;
      ui.setConnection('connected', 'In sync');
      ui.setTrack(state.track);
      ui.setQueue(state.previousTrack, state.track, state.nextTrack);
      ui.setListeners(state.listeners);
      ui.setMix(state.crossfadeMs);

      const nextTrackToken = getTrackToken(state.track.key, state.startedAt);
      const isTrackChange =
        Boolean(currentTrackToken) && currentTrackToken !== nextTrackToken;
      // The outgoing track's overlap decides how long this handover blends
      const handoverMixMs = isTrackChange ? mixOutMs : 0;
      mixOutMs = state.mixOutMs ?? 0;

      if (currentTrackToken !== nextTrackToken) {
        currentTrackKey = state.track.key;
        currentTrackToken = nextTrackToken;
        handoffTriggeredForTrack = false;

        if (isUserPaused) {
          playbackSync.update(state);
        } else {
          if (isTrackChange && !handoverMixMs) {
            ui.setTrackTransition('Switching tracks…', true);
          }
          // Sync runs after the new deck is live so the outgoing one isn't seeked
          await beginPlayback(state.track.key, nextTrackToken, {
            mixMs: handoverMixMs,
            state,
          });
        }

        if (!handoverMixMs) {
          window.setTimeout(() => {
            ui.setTrackTransition('Synced to the live broadcast', false);
          }, 260); // CSS transition delay
        }
      } else {
        playbackSync.update(state);
        if (!crossfadeCleanupTimer) {
          ui.setTrackTransition('Synced to the live broadcast', false);
        }
      }

      ui.setStatus(
        getActiveAudio().paused ? 'Paused locally' : 'Playing live stream',
      );

      // Poll just after the server hands over to the next track
      const untilChangeMs =
        state.nextTrackInMs ?? (state.durationMs ?? 0) - (state.elapsedMs ?? 0);
      let nextDelay = 2500;
      if (untilChangeMs > 0 && untilChangeMs < 3000) {
        nextDelay = Math.max(100, untilChangeMs + 80);
      }

      scheduleNextPoll(nextDelay);
    } catch (error) {
      if (error.name === 'AbortError') {
        // Ignore aborted fetches due to parallel calls
        return;
      }
      console.error(error);
      ui.setConnection('disconnected', 'Retrying');
      ui.setStatus('Connection lost, reconnecting…');
      scheduleNextPoll(1800);
    } finally {
      if (activePollController?.signal === signal) {
        activePollController = null;
        isSyncInFlight = false;
        ui.setLoading(false);
      }
    }
  }

  // ─── Controls ────────────────────────────────────────────────────────────

  elements.playButton.addEventListener('click', async () => {
    if (isStartingPlayback || elements.playButton.disabled) {
      return;
    }

    isUserPaused = false;

    if (currentTrackKey) {
      await beginPlayback(currentTrackKey, currentTrackToken);
    } else {
      ui.setPlayPending(true, 'Syncing...');
      await syncPlaybackState();
      if (!currentTrackKey) {
        ui.setPlayPending(false);
      }
    }
  });

  elements.pauseButton.addEventListener('click', () => {
    isUserPaused = true;
    pauseAllDecks();
    stopBeatReactiveWallpaper();
    ui.setPlaying(false);
    ui.setStatus('Paused locally');
    ui.setConnection('loading', 'Paused');
  });

  elements.volumeSlider.addEventListener('input', () => {
    const value = Number(elements.volumeSlider.value);
    userVolume = value / 100;

    if (masterGain && audioContext) {
      masterGain.gain.setTargetAtTime(userVolume, audioContext.currentTime, 0.02);
    } else if (!crossfadeCleanupTimer) {
      getActiveAudio().volume = userVolume;
    }

    elements.volumeValue.textContent = `${value}%`;
    elements.volumeSlider.style.setProperty('--volume', `${value}%`);
    try {
      window.localStorage.setItem('music-stream-volume', value);
    } catch {
      // Storage unavailable — volume just won't persist.
    }
  });

  // ─── Media events (only the deck on air drives the UI) ───────────────────

  function onActiveDeck(type, handler) {
    for (const deck of decks) {
      deck.addEventListener(type, (event) => {
        if (event.currentTarget === getActiveAudio()) {
          handler(event);
        }
      });
    }
  }

  onActiveDeck('playing', () => {
    clearReconnectTimer();
    startBeatReactiveWallpaper().catch(() => {});
    handoffTriggeredForTrack = false;
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'playing';
    }
    ui.setPlaying(true);
    ui.setConnection('connected', 'Live');
    ui.setStatus('Playing live stream');
  });

  onActiveDeck('timeupdate', () => {
    const audio = getActiveAudio();
    if (
      isUserPaused ||
      !Number.isFinite(audio.duration) ||
      audio.duration <= 0
    ) {
      return;
    }

    // With mixing enabled the server hands over `mixOutMs` before the end
    const handoffSec = Math.max(1.2, mixOutMs / 1000 + 0.3);
    const remainingSec = audio.duration - audio.currentTime;
    if (remainingSec <= handoffSec && !handoffTriggeredForTrack) {
      handoffTriggeredForTrack = true;
      syncPlaybackState();
    }
  });

  onActiveDeck('pause', () => {
    stopBeatReactiveWallpaper();

    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'paused';
    }

    if (!isUserPaused) {
      return;
    }

    clearReconnectTimer();
    ui.setPlaying(false);
  });

  onActiveDeck('waiting', () => {
    ui.setConnection('loading', 'Buffering');
    ui.setStatus('Buffering stream…');
    queueHardReconnect();
  });

  onActiveDeck('stalled', () => {
    ui.setConnection('disconnected', 'Reconnecting');
    ui.setStatus('Stream stalled, reconnecting…');
    queueHardReconnect();
    scheduleNextPoll(400);
  });

  onActiveDeck('error', () => {
    // Removing a source (after a crossfade) is not a real error
    if (!getActiveAudio().getAttribute('src')) {
      return;
    }
    stopBeatReactiveWallpaper();
    ui.setConnection('disconnected', 'Reconnecting');
    ui.setStatus('Playback error, reconnecting…');
    queueHardReconnect();
    scheduleNextPoll(500);
  });

  onActiveDeck('ended', () => {
    stopBeatReactiveWallpaper();
    ui.setStatus('Waiting for next live track…');
    ui.setConnection('loading', 'Transitioning');
    handoffTriggeredForTrack = true;
    syncPlaybackState();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopBeatReactiveWallpaper();
      return;
    }

    if (!getActiveAudio().paused) {
      startBeatReactiveWallpaper().catch(() => {});
    }
  });

  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.playbackState = 'paused';
      navigator.mediaSession.setActionHandler('play', async () => {
        isUserPaused = false;
        if (currentTrackKey) {
          await beginPlayback(currentTrackKey, currentTrackToken);
        } else {
          await syncPlaybackState();
        }
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        isUserPaused = true;
        pauseAllDecks();
      });
      navigator.mediaSession.setActionHandler('nexttrack', async () => {
        await syncPlaybackState();
      });
    } catch {
      // Ignore platforms that expose mediaSession without full action support.
    }
  }

  initializeLinearVisualizer();
  resetLinearVisualizer();
  connectListenersSocketWithRetry();

  window.addEventListener('beforeunload', () => {
    if (listenersSocketRetryTimer) {
      window.clearTimeout(listenersSocketRetryTimer);
    }
    if (listenersSocket) {
      listenersSocket.close();
      listenersSocket = null;
    }
  });

  syncPlaybackState();
});
