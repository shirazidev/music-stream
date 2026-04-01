import { fetchPlaybackState } from './api-client.js';
import { createProgressBar } from './progress-bar.js';
import { createPlaybackSync } from './playback-sync.js';

function getElements() {
  const playerRoot = document.querySelector('[data-player-root]');

  if (!playerRoot) {
    return null;
  }

  return {
    playerRoot,
    audio: playerRoot.querySelector('[data-audio-player]'),
    playButton: playerRoot.querySelector('[data-play-button]'),
    playIcon: playerRoot.querySelector('[data-play-icon]'),
    playLabel: playerRoot.querySelector('[data-play-label]'),
    playSpinner: playerRoot.querySelector('[data-play-spinner]'),
    pauseButton: playerRoot.querySelector('[data-pause-button]'),
    volumeSlider: playerRoot.querySelector('[data-volume-slider]'),
    volumeValue: playerRoot.querySelector('[data-volume-value]'),
    trackName: playerRoot.querySelector('[data-track-name]'),
    trackArtist: playerRoot.querySelector('[data-track-artist]'),
    trackAlbum: playerRoot.querySelector('[data-track-album]'),
    queuePrevious: playerRoot.querySelector('[data-queue-previous]'),
    queueCurrent: playerRoot.querySelector('[data-queue-current]'),
    queueNext: playerRoot.querySelector('[data-queue-next]'),
    listenersCount: playerRoot.querySelector('[data-listeners-count]'),
    trackTransition: playerRoot.querySelector('[data-track-transition]'),
    playbackStatus: playerRoot.querySelector('[data-playback-status]'),
    statusMessage: playerRoot.querySelector('[data-status-message]'),
    connectionBadge: playerRoot.querySelector('[data-connection-badge]'),
    connectionLabel: playerRoot.querySelector('[data-connection-label]'),
    progressFill: playerRoot.querySelector('[data-progress-fill]'),
    linearVisualizer: playerRoot.querySelector('[data-linear-visualizer]'),
    currentTime: playerRoot.querySelector('[data-current-time]'),
    totalTime: playerRoot.querySelector('[data-total-time]'),
    trackDuration: playerRoot.querySelector('[data-track-duration]'),
  };
}

function createUi(elements, progressBar) {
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

  function setTrack(track) {
    const metadata = track?.metadata ?? {};
    const trackTitle =
      track?.metadata?.title ?? track?.name ?? 'No track available';
    elements.trackName.textContent = trackTitle;
    if (elements.queueCurrent) {
      elements.queueCurrent.textContent = trackTitle;
    }
    elements.trackArtist.textContent = metadata.artist ?? 'Unknown artist';
    elements.trackAlbum.textContent = metadata.album ?? 'Unknown album';

    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: trackTitle,
        artist: 'shirazidev radio',
        album: metadata.album ?? 'Live Stream',
      });
    }
  }

  function setListeners(count) {
    if (elements.listenersCount) {
      elements.listenersCount.textContent = count ?? 0;
    }
  }

  function setQueue(previousTrack, currentTrack, nextTrack) {
    const getTitle = (track, fallback) =>
      track?.metadata?.title ?? track?.name ?? fallback;

    if (elements.queuePrevious) {
      elements.queuePrevious.textContent = getTitle(
        previousTrack,
        'No previous track',
      );
    }

    if (elements.queueCurrent) {
      elements.queueCurrent.textContent = getTitle(
        currentTrack,
        'No track available',
      );
    }

    if (elements.queueNext) {
      elements.queueNext.textContent = getTitle(nextTrack, 'Up next soon');
    }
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
    setTrackTransition,
    setPlaying,
    setLoading,
  };
}

document.addEventListener('DOMContentLoaded', () => {
  const elements = getElements();

  if (!elements) {
    return;
  }

  const progressBar = createProgressBar(elements);
  const playbackSync = createPlaybackSync(elements.audio, progressBar);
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
  let mediaSourceNode = null;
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
  const savedVolume = window.localStorage.getItem('music-stream-volume');
  let initialVolume = 75;
  if (savedVolume !== null) {
      const parsed = parseInt(savedVolume, 10);
      if (!isNaN(parsed) && parsed >= 0 && parsed <= 100) {
          initialVolume = parsed;
      }
  }
  elements.volumeSlider.value = initialVolume;
  elements.audio.volume = initialVolume / 100;
  elements.volumeValue.textContent = `${initialVolume}%`;

  elements.audio.preload = 'auto';
  elements.audio.playsInline = true;
  elements.audio.setAttribute('playsinline', '');

  if ('audioSession' in navigator && navigator.audioSession) {
    try {
      navigator.audioSession.type = 'playback';
    } catch {
      // Ignore unsupported audioSession assignment failures.
    }
  }

  playbackSync.start();
  ui.setLoading(true);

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
      // Return relative or absolute URL (url.href works universally and properly encodes things)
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

    if (!('AudioContext' in window || 'webkitAudioContext' in window)) {
      return false;
    }

    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!audioContext) {
        audioContext = new AudioCtx({ latencyHint: 'playback' });
      }

      if (!mediaSourceNode) {
        mediaSourceNode = audioContext.createMediaElementSource(elements.audio);
        mediaSourceNode.connect(audioContext.destination);
      }

      if (!analyserNode) {
        analyserNode = audioContext.createAnalyser();
        analyserNode.fftSize = visualizerLiteMode ? 128 : 256;
        analyserNode.smoothingTimeConstant = visualizerLiteMode ? 0.9 : 0.84;
        mediaSourceNode.connect(analyserNode);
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
      if (!analyserNode || !beatDataArray || elements.audio.paused) {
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
        elements.audio.readyState < HTMLMediaElement.HAVE_FUTURE_DATA;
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

  async function beginPlayback(trackKey, trackToken, options = {}) {
    if (!trackKey) {
      return;
    }

    if (isStartingPlayback) {
      return;
    }

    const { forceReload = false } = options;
    const streamSource = buildStreamUrl(trackKey, trackToken);
    const normalizedStreamSource = new URL(streamSource, window.location.href)
      .href;
    const shouldReloadSource =
      forceReload || elements.audio.src !== normalizedStreamSource;

    isStartingPlayback = true;
    ui.setPlayPending(true, 'Connecting...');

    try {
      if (shouldReloadSource) {
        elements.audio.src = streamSource;
        elements.audio.load();
      }

      await elements.audio.play();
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
      playbackSync.update(state);

      const nextTrackToken = getTrackToken(state.track.key, state.startedAt);
      const isTrackChange =
        currentTrackToken && currentTrackToken !== nextTrackToken;

      if (isTrackChange) {
        ui.setTrackTransition('Switching tracks…', true);
      }

      if (currentTrackToken !== nextTrackToken) {
        currentTrackKey = state.track.key;
        currentTrackToken = nextTrackToken;
        handoffTriggeredForTrack = false;

        if (!isUserPaused) {
          await beginPlayback(state.track.key, nextTrackToken);
        }

        window.setTimeout(() => {
          ui.setTrackTransition('Synced to the live broadcast', false);
        }, 260); // CSS transition delay
      } else {
        ui.setTrackTransition('Synced to the live broadcast', false);
      }

      ui.setStatus(
        elements.audio.paused ? 'Paused locally' : 'Playing live stream',
      );

      // Smart polling: aim closer to the actual track end instead of a fixed 2s
      const remainingMs = (state.durationMs ?? 0) - (state.elapsedMs ?? 0);
      let nextDelay = 2000;
      if (remainingMs > 0) {
        if (remainingMs < 3000) {
           nextDelay = Math.max(100, remainingMs - 200); // 200ms before it's supposed to end
        } else {
           nextDelay = 2500;
        }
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
    elements.audio.pause();
    stopBeatReactiveWallpaper();
    ui.setPlaying(false);
    ui.setStatus('Paused locally');
    ui.setConnection('loading', 'Paused');
  });

  elements.volumeSlider.addEventListener('input', () => {
    const value = Number(elements.volumeSlider.value);
    elements.audio.volume = value / 100;
    elements.volumeValue.textContent = `${value}%`;
    window.localStorage.setItem('music-stream-volume', value);
  });

  elements.audio.addEventListener('playing', () => {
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

  elements.audio.addEventListener('timeupdate', () => {
    if (
      isUserPaused ||
      !Number.isFinite(elements.audio.duration) ||
      elements.audio.duration <= 0
    ) {
      return;
    }

    const remainingSec = elements.audio.duration - elements.audio.currentTime;
    if (remainingSec <= 1.2 && !handoffTriggeredForTrack) {
      handoffTriggeredForTrack = true;
      syncPlaybackState();
    }
  });

  elements.audio.addEventListener('pause', () => {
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

  elements.audio.addEventListener('waiting', () => {
    ui.setConnection('loading', 'Buffering');
    ui.setStatus('Buffering stream…');
    queueHardReconnect();
  });

  elements.audio.addEventListener('stalled', () => {
    ui.setConnection('disconnected', 'Reconnecting');
    ui.setStatus('Stream stalled, reconnecting…');
    queueHardReconnect();
    scheduleNextPoll(400);
  });

  elements.audio.addEventListener('error', () => {
    stopBeatReactiveWallpaper();
    ui.setConnection('disconnected', 'Reconnecting');
    ui.setStatus('Playback error, reconnecting…');
    queueHardReconnect();
    scheduleNextPoll(500);
  });

  elements.audio.addEventListener('ended', () => {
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

    if (!elements.audio.paused) {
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
        elements.audio.pause();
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
