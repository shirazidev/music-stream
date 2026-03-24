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
    listenersCount: playerRoot.querySelector('[data-listeners-count]'),
    trackTransition: playerRoot.querySelector('[data-track-transition]'),
    playbackStatus: playerRoot.querySelector('[data-playback-status]'),
    statusMessage: playerRoot.querySelector('[data-status-message]'),
    connectionBadge: playerRoot.querySelector('[data-connection-badge]'),
    connectionLabel: playerRoot.querySelector('[data-connection-label]'),
    progressFill: playerRoot.querySelector('[data-progress-fill]'),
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
    const trackTitle = track?.metadata?.title ?? track?.name ?? 'No track available';
    elements.trackName.textContent = trackTitle;
    elements.trackArtist.textContent = metadata.artist ?? 'Unknown artist';
    elements.trackAlbum.textContent = metadata.album ?? 'Unknown album';

    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: trackTitle,
        artist: 'shirazidev radio',
        album: metadata.album ?? 'Live Stream'
      });
    }
  }

  function setListeners(count) {
    if (elements.listenersCount) {
      elements.listenersCount.textContent = count ?? 0;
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

  let currentTrackKey = null;
  let pollTimer = null;
  let isUserPaused = false;
  let isSyncInFlight = false;
  let hasHydrated = false;
  let beatRafId = null;
  let audioContext = null;
  let mediaSourceNode = null;
  let analyserNode = null;
  let beatDataArray = null;
  let smoothedBeat = 0;
  let isStartingPlayback = false;

  elements.audio.volume = Number(elements.volumeSlider.value) / 100;
  playbackSync.start();
  ui.setLoading(true);

  function buildStreamUrl(trackKey) {
    return `${streamUrl}?track=${encodeURIComponent(trackKey)}&t=${Date.now()}`;
  }

  function setBeatVars(intensity, shiftPx) {
    const clamped = Math.min(Math.max(intensity, 0), 1);
    document.body.classList.add('beat-reactive');
    document.documentElement.style.setProperty('--beat-intensity', clamped.toFixed(3));
    document.documentElement.style.setProperty('--beat-shift', `${shiftPx.toFixed(2)}px`);
    document.documentElement.style.setProperty('--beat-glow', (0.15 + clamped * 0.85).toFixed(3));
  }

  function resetBeatVars() {
    document.body.classList.remove('beat-reactive');
    document.documentElement.style.setProperty('--beat-intensity', '0');
    document.documentElement.style.setProperty('--beat-shift', '0px');
    document.documentElement.style.setProperty('--beat-glow', '0.2');
  }

  function ensureBeatAnalyzer() {
    if (analyserNode && beatDataArray) {
      return true;
    }

    if (!('AudioContext' in window || 'webkitAudioContext' in window)) {
      return false;
    }

    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!audioContext) {
        audioContext = new AudioCtx();
      }

      if (!mediaSourceNode) {
        mediaSourceNode = audioContext.createMediaElementSource(elements.audio);
        mediaSourceNode.connect(audioContext.destination);
      }

      if (!analyserNode) {
        analyserNode = audioContext.createAnalyser();
        analyserNode.fftSize = 256;
        analyserNode.smoothingTimeConstant = 0.84;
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
    if (!ensureBeatAnalyzer()) {
      return;
    }

    if (audioContext?.state === 'suspended') {
      await audioContext.resume();
    }

    if (beatRafId) {
      return;
    }

    const renderBeat = () => {
      if (!analyserNode || !beatDataArray || elements.audio.paused) {
        beatRafId = null;
        return;
      }

      analyserNode.getByteFrequencyData(beatDataArray);

      const lowBandLimit = Math.max(4, Math.floor(beatDataArray.length * 0.1));
      let lowEnergy = 0;
      let overallEnergy = 0;

      for (let i = 0; i < beatDataArray.length; i += 1) {
        const value = beatDataArray[i];
        overallEnergy += value;
        if (i < lowBandLimit) {
          lowEnergy += value;
        }
      }

      const lowAvg = lowEnergy / lowBandLimit / 255;
      const overallAvg = overallEnergy / beatDataArray.length / 255;
      const beat = Math.min(1, lowAvg * 1.3 + overallAvg * 0.55);

      smoothedBeat = smoothedBeat * 0.72 + beat * 0.28;
      const shift = -8 * smoothedBeat;
      setBeatVars(smoothedBeat, shift);

      beatRafId = window.requestAnimationFrame(renderBeat);
    };

    beatRafId = window.requestAnimationFrame(renderBeat);
  }

  function stopBeatReactiveWallpaper() {
    if (beatRafId) {
      window.cancelAnimationFrame(beatRafId);
      beatRafId = null;
    }

    smoothedBeat = 0;
    resetBeatVars();
  }

  async function beginPlayback(trackKey) {
    if (!trackKey) {
      return;
    }

    if (isStartingPlayback) {
      return;
    }

    isStartingPlayback = true;
    ui.setPlayPending(true, 'Connecting...');

    elements.audio.src = buildStreamUrl(trackKey);

    try {
      await elements.audio.play();
      await startBeatReactiveWallpaper();
      ui.setPlaying(true);
      ui.setStatus('Playing live stream');
      ui.setConnection('connected', 'Live');
    } catch {
      ui.setPlaying(false);
      ui.setStatus('Ready to play');
      ui.setConnection('loading', 'Waiting for interaction');
    } finally {
      isStartingPlayback = false;
      ui.setPlayPending(false);
    }
  }

  function scheduleNextPoll(delayMs = 2000) {
    window.clearTimeout(pollTimer);
    pollTimer = window.setTimeout(() => {
      syncPlaybackState();
    }, delayMs);
  }

  async function syncPlaybackState() {
    if (isSyncInFlight) {
      return;
    }

    isSyncInFlight = true;

    if (!hasHydrated) {
      ui.setLoading(true);
    }

    try {
      const state = await fetchPlaybackState(playbackStateUrl);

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
      ui.setListeners(state.listeners);
      playbackSync.update(state);

      const isTrackChange = currentTrackKey && currentTrackKey !== state.track.key;

      if (isTrackChange) {
        ui.setTrackTransition('Switching tracks…', true);
      }

      if (currentTrackKey !== state.track.key) {
        currentTrackKey = state.track.key;

        if (!isUserPaused) {
          await beginPlayback(state.track.key);
        }

        window.setTimeout(() => {
          ui.setTrackTransition('Synced to the live broadcast', false);
        }, 260);
      } else {
        ui.setTrackTransition('Synced to the live broadcast', false);
      }

      ui.setStatus(elements.audio.paused ? 'Paused locally' : 'Playing live stream');

      const remainingMs = (state.durationMs ?? 0) - (state.elapsedMs ?? 0);
      const nextDelay = remainingMs > 0 && remainingMs < 2500 ? 450 : 2000;
      scheduleNextPoll(nextDelay);
    } catch (error) {
      console.error(error);
      ui.setConnection('disconnected', 'Retrying');
      ui.setStatus('Connection lost, reconnecting…');
      scheduleNextPoll(1800);
    } finally {
      isSyncInFlight = false;
      ui.setLoading(false);
    }
  }

  elements.playButton.addEventListener('click', async () => {
    if (isStartingPlayback || elements.playButton.disabled) {
      return;
    }

    isUserPaused = false;

    if (currentTrackKey) {
      await beginPlayback(currentTrackKey);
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
  });

  elements.audio.addEventListener('playing', () => {
    startBeatReactiveWallpaper().catch(() => {});
    ui.setPlaying(true);
    ui.setConnection('connected', 'Live');
    ui.setStatus('Playing live stream');
  });

  elements.audio.addEventListener('pause', () => {
    stopBeatReactiveWallpaper();

    if (!isUserPaused) {
      return;
    }

    ui.setPlaying(false);
  });

  elements.audio.addEventListener('waiting', () => {
    ui.setConnection('loading', 'Buffering');
    ui.setStatus('Buffering stream…');
  });

  elements.audio.addEventListener('stalled', () => {
    ui.setConnection('disconnected', 'Reconnecting');
    ui.setStatus('Stream stalled, reconnecting…');
    scheduleNextPoll(400);
  });

  elements.audio.addEventListener('error', () => {
    stopBeatReactiveWallpaper();
    ui.setConnection('disconnected', 'Reconnecting');
    ui.setStatus('Playback error, reconnecting…');
    scheduleNextPoll(500);
  });

  elements.audio.addEventListener('ended', () => {
    stopBeatReactiveWallpaper();
    ui.setStatus('Waiting for next live track…');
    ui.setConnection('loading', 'Transitioning');
    scheduleNextPoll(120);
  });

  syncPlaybackState();
});
