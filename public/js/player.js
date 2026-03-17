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
      });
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
        if (driftMs > 2500) {
          startStream(nextTrackKey);
          status.textContent = 'Re-syncing live playback...';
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
