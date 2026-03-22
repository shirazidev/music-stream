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
  }

  function setLoading(isLoading) {
    progressBar.setLoading(isLoading);
    elements.playerRoot.classList.toggle('is-loading', isLoading);
  }

  return {
    setConnection,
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
  let reconnectTimer = null;
  let isUserPaused = false;

  elements.audio.volume = Number(elements.volumeSlider.value) / 100;
  playbackSync.start();
  ui.setLoading(true);

  function buildStreamUrl(trackKey) {
    return `${streamUrl}?track=${encodeURIComponent(trackKey)}&t=${Date.now()}`;
  }

  async function beginPlayback(trackKey) {
    if (!trackKey) {
      return;
    }

    elements.audio.src = buildStreamUrl(trackKey);
    elements.audio.load();

    try {
      await elements.audio.play();
      ui.setPlaying(true);
      ui.setStatus('Playing live stream');
      ui.setConnection('connected', 'Live');
    } catch {
      ui.setPlaying(false);
      ui.setStatus('Ready to play');
      ui.setConnection('loading', 'Waiting for interaction');
    }
  }

  function scheduleReconnect(delayMs = 1800) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = window.setTimeout(() => {
      syncPlaybackState();
    }, delayMs);
  }

  async function syncPlaybackState() {
    ui.setLoading(true);

    try {
      const state = await fetchPlaybackState(playbackStateUrl);

      if (!state.track) {
        ui.setStatus('Waiting for the next track');
        ui.setConnection('loading', 'Idle');
        ui.setLoading(false);
        return;
      }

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
    } catch (error) {
      console.error(error);
      ui.setConnection('disconnected', 'Retrying');
      ui.setStatus('Connection lost, reconnecting…');
      scheduleReconnect();
    } finally {
      ui.setLoading(false);
    }
  }

  elements.playButton.addEventListener('click', async () => {
    isUserPaused = false;

    if (currentTrackKey) {
      await beginPlayback(currentTrackKey);
    } else {
      await syncPlaybackState();
    }
  });

  elements.pauseButton.addEventListener('click', () => {
    isUserPaused = true;
    elements.audio.pause();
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
    ui.setPlaying(true);
    ui.setConnection('connected', 'Live');
    ui.setStatus('Playing live stream');
  });

  elements.audio.addEventListener('pause', () => {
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
    scheduleReconnect(900);
  });

  elements.audio.addEventListener('error', () => {
    ui.setConnection('disconnected', 'Reconnecting');
    ui.setStatus('Playback error, reconnecting…');
    scheduleReconnect(1200);
  });

  elements.audio.addEventListener('ended', () => {
    ui.setStatus('Waiting for next live track…');
    ui.setConnection('loading', 'Transitioning');
    scheduleReconnect(800);
  });

  window.setInterval(syncPlaybackState, 2000);
  syncPlaybackState();
});
