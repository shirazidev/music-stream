document.addEventListener('DOMContentLoaded', () => {
  const audio = document.getElementById('audioPlayer');
  const playBtn = document.getElementById('playBtn');
  const pauseBtn = document.getElementById('pauseBtn');
  const volumeSlider = document.getElementById('volumeSlider');
  const volumeValue = document.getElementById('volumeValue');
  const trackName = document.getElementById('trackName');
  const trackArtist = document.getElementById('trackArtist');
  const trackAlbum = document.getElementById('trackAlbum');
  const trackDuration = document.getElementById('trackDuration');
  const status = document.getElementById('status');
  const playerCard = document.querySelector('.player-card');

  let syncPollInterval = null;
  let currentTrackKey = null;
  let isStartingStream = false;
  let pendingSoftSeekMs = null;

  const SOFT_SYNC_DRIFT_MS = 1800;
  const HARD_SYNC_DRIFT_MS = 7000;
  const MAX_SOFT_SEEK_MS = 2200;
  const MIN_BUFFER_AHEAD_SECONDS = 8;

  audio.volume = volumeSlider.value / 100;

  function formatDuration(durationMs) {
    if (!durationMs || durationMs <= 0) {
      return '--:--';
    }

    const totalSeconds = Math.floor(durationMs / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${String(seconds).padStart(2, '0')}`;
  }

  function updateMetadata(track, durationMs) {
    const metadata = track?.metadata ?? {};
    trackName.textContent = track?.name || 'No track playing';
    trackArtist.textContent = metadata.artist || 'Unknown artist';
    trackAlbum.textContent = metadata.album || 'Unknown album';
    trackDuration.textContent = formatDuration(metadata.durationMs || durationMs);
  }

  function getStreamUrl(trackKey) {
    const suffix = trackKey ? `track=${encodeURIComponent(trackKey)}&` : '';
    return `/stream?${suffix}t=${Date.now()}`;
  }

  function startStream(trackKey) {
    if (isStartingStream) {
      return;
    }

    isStartingStream = true;
    audio.src = getStreamUrl(trackKey);
    audio.load();
    audio.play()
      .catch(() => {
        status.textContent = 'Click play to start';
      })
      .finally(() => {
        isStartingStream = false;
        pendingSoftSeekMs = null;
      });
  }

  function getBufferedAheadSeconds() {
    if (!audio.buffered || audio.buffered.length === 0) {
      return 0;
    }

    const currentTime = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;

    for (let index = 0; index < audio.buffered.length; index += 1) {
      const start = audio.buffered.start(index);
      const end = audio.buffered.end(index);

      if (currentTime >= start && currentTime <= end) {
        return Math.max(0, end - currentTime);
      }
    }

    return 0;
  }

  function canSoftSync(targetSeconds) {
    if (!audio.seekable || audio.seekable.length === 0) {
      return false;
    }

    const bufferAheadSeconds = getBufferedAheadSeconds();
    if (bufferAheadSeconds < MIN_BUFFER_AHEAD_SECONDS) {
      return false;
    }

    for (let index = 0; index < audio.seekable.length; index += 1) {
      const start = audio.seekable.start(index);
      const end = audio.seekable.end(index);

      if (targetSeconds >= start && targetSeconds <= end) {
        return true;
      }
    }

    return false;
  }

  function applySoftSync(serverElapsedMs) {
    const targetSeconds = Math.max(0, serverElapsedMs / 1000);
    const currentSeconds = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
    const seekDeltaMs = Math.abs(targetSeconds - currentSeconds) * 1000;

    if (seekDeltaMs > MAX_SOFT_SEEK_MS || !canSoftSync(targetSeconds)) {
      return false;
    }

    pendingSoftSeekMs = serverElapsedMs;
    audio.currentTime = targetSeconds;
    status.textContent = 'Fine-tuning sync...';
    return true;
  }

  function showPlaying() {
    playBtn.classList.add('hidden');
    pauseBtn.classList.remove('hidden');
    playerCard.classList.add('playing');
    status.textContent = 'Streaming live';
  }

  function showPaused() {
    pauseBtn.classList.add('hidden');
    playBtn.classList.remove('hidden');
    playerCard.classList.remove('playing');
    status.textContent = 'Paused';
  }

  playBtn.addEventListener('click', () => {
    if (!audio.src || audio.src === window.location.href) {
      syncPlaybackState(true);
    } else {
      audio.play();
    }
  });

  pauseBtn.addEventListener('click', () => {
    audio.pause();
  });

  volumeSlider.addEventListener('input', () => {
    const vol = volumeSlider.value;
    audio.volume = vol / 100;
    volumeValue.textContent = vol + '%';
  });

  audio.addEventListener('playing', () => {
    showPlaying();
    startSyncPolling();
  });

  audio.addEventListener('seeked', () => {
    if (pendingSoftSeekMs !== null) {
      status.textContent = 'Sync adjusted smoothly';
      pendingSoftSeekMs = null;
    }
  });

  audio.addEventListener('pause', () => {
    showPaused();
    stopSyncPolling();
  });

  audio.addEventListener('error', () => {
    status.textContent = 'Stream error — retrying...';
    setTimeout(() => syncPlaybackState(true), 3000);
  });

  async function syncPlaybackState(forceRestart = false) {
    try {
      const res = await fetch('/playback-state', { cache: 'no-store' });
      const data = await res.json();
      if (data.status !== 'playing' || !data.track) {
        status.textContent = 'No track playing';
        return;
      }

      updateMetadata(data.track, data.durationMs);

      const nextTrackKey = data.track.key;
      const serverElapsedMs = Number(data.elapsedMs) || 0;
      const shouldRestart =
        forceRestart ||
        currentTrackKey !== nextTrackKey ||
        !audio.src ||
        audio.paused ||
        audio.ended;

      currentTrackKey = nextTrackKey;

      if (shouldRestart) {
        startStream(nextTrackKey);
        return;
      }

      if (audio.readyState >= 2 && Number.isFinite(audio.currentTime)) {
        const driftMs = Math.abs(audio.currentTime * 1000 - serverElapsedMs);
        if (driftMs >= HARD_SYNC_DRIFT_MS) {
          startStream(nextTrackKey);
          status.textContent = 'Re-syncing live playback...';
          return;
        }

        if (driftMs >= SOFT_SYNC_DRIFT_MS && applySoftSync(serverElapsedMs)) {
          return;
        }
      }
    } catch {
      status.textContent = 'Unable to sync playback';
    }
  }

  function startSyncPolling() {
    stopSyncPolling();
    syncPlaybackState();
    syncPollInterval = setInterval(syncPlaybackState, 5000);
  }

  function stopSyncPolling() {
    if (syncPollInterval) {
      clearInterval(syncPollInterval);
      syncPollInterval = null;
    }
  }

  syncPlaybackState();
});
