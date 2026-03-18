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

  const progressFill = document.getElementById('progressFill');
  const currentTimeEl = document.getElementById('currentTime');
  const totalTimeEl = document.getElementById('totalTime');

  const status = document.getElementById('status');
  const playerCard = document.querySelector('.player-card');

  let syncPollInterval = null;
  let progressTimer = null;

  let currentTrackKey = null;
  let isConnected = false;
  let userPaused = false;

  let lastElapsed = 0;
  let lastDuration = 0;

  audio.volume = volumeSlider.value / 100;

  function formatTime(ms) {
    if (!ms) return '0:00';

    const s = Math.floor(ms / 1000);
    const m = Math.floor(s / 60);
    const r = s % 60;

    return `${m}:${r.toString().padStart(2, '0')}`;
  }

  function updateMetadata(track, durationMs) {
    const metadata = track?.metadata ?? {};

    trackName.textContent = track?.name || 'No track';

    trackArtist.textContent = metadata.artist || 'Unknown artist';
    trackAlbum.textContent = metadata.album || 'Unknown album';

    trackDuration.textContent = formatTime(metadata.durationMs || durationMs);
  }

  function updateProgress(elapsedMs, durationMs) {
    if (!durationMs) return;

    const percent = (elapsedMs / durationMs) * 100;

    progressFill.style.width = percent + '%';

    currentTimeEl.textContent = formatTime(elapsedMs);
    totalTimeEl.textContent = formatTime(durationMs);
  }

  function startProgressTimer() {
    if (progressTimer) clearInterval(progressTimer);

    progressTimer = setInterval(() => {
      lastElapsed += 1000;

      if (lastElapsed > lastDuration) {
        lastElapsed = lastDuration;
      }

      updateProgress(lastElapsed, lastDuration);
    }, 1000);
  }

  function updateMediaSession(track) {
    if (!('mediaSession' in navigator)) return;

    const metadata = track?.metadata ?? {};

    navigator.mediaSession.metadata = new MediaMetadata({
      title: track?.name || 'Live Music Radio',
      artist: metadata.artist || 'Unknown artist',
      album: metadata.album || 'Unknown album',
    });
  }

  function startStream(trackKey) {
    isConnected = false;

    audio.src = `/stream?track=${encodeURIComponent(trackKey)}&t=${Date.now()}`;

    audio.load();

    audio.play().catch(() => {
      status.textContent = 'Click play to start';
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
    userPaused = false;
    syncPlaybackState(true);
  });

  pauseBtn.addEventListener('click', () => {
    userPaused = true;
    audio.pause();
  });

  volumeSlider.addEventListener('input', () => {
    const vol = volumeSlider.value;

    audio.volume = vol / 100;

    volumeValue.textContent = vol + '%';
  });

  audio.addEventListener('playing', () => {
    isConnected = true;

    showPlaying();

    startSyncPolling();
  });

  audio.addEventListener('pause', () => {
    showPaused();
  });

  // Critical: cleanup src to avoid decoder re-reading the last chunk if the HTTP stream is kept open
  audio.addEventListener('ended', () => {
    isConnected = false;

    audio.src = '';
    audio.load();

    status.textContent = 'Loading next track...';

    syncPlaybackState(true);
  });

  audio.addEventListener('error', () => {
    isConnected = false;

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
      updateMediaSession(data.track);

      lastElapsed = data.elapsedMs;
      lastDuration = data.durationMs;

      updateProgress(lastElapsed, lastDuration);
      startProgressTimer();

      if (userPaused && !forceRestart) {
        return;
      }

      const nextTrackKey = data.track.key;

      const trackChanged =
        currentTrackKey !== null && currentTrackKey !== nextTrackKey;

      currentTrackKey = nextTrackKey;

      if (forceRestart || !isConnected || trackChanged) {
        startStream(nextTrackKey);
      }
    } catch {
      status.textContent = 'Unable to reach server';
    }
  }

  function startSyncPolling() {
    stopSyncPolling();
    syncPollInterval = setInterval(syncPlaybackState, 2000);
  }

  function stopSyncPolling() {
    if (syncPollInterval) {
      clearInterval(syncPollInterval);
      syncPollInterval = null;
    }
  }

  // Initial sync
  syncPlaybackState();
});
