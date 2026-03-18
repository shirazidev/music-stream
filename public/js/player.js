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
  let isConnected = false;
  let userPaused = false;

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

  function updateMediaSession(track, durationMs) {
    if (!('mediaSession' in navigator)) return;
    const metadata = track?.metadata ?? {};
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track?.name || 'Live Music Radio',
      artist: metadata.artist || 'Unknown artist',
      album: metadata.album || 'Unknown album',
    });
    navigator.mediaSession.setActionHandler('play', () => { userPaused = false; syncPlaybackState(true); });
    navigator.mediaSession.setActionHandler('pause', () => { userPaused = true; audio.pause(); });
    navigator.mediaSession.setActionHandler('stop', () => { userPaused = true; audio.pause(); });
  }

  function startStream(trackKey) {
    isConnected = false;
    // اضافه کردن timestamp برای جلوگیری از cache مرورگر در هنگام سوییچ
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
    if (!userPaused && !audio.ended) {
      isConnected = false;
      stopSyncPolling();
      setTimeout(() => syncPlaybackState(true), 1500);
    }
  });

  // ✅ FIX: مدیریت پایان ترک برای جلوگیری از Loop
  audio.addEventListener('ended', () => {
    isConnected = false;
    audio.src = ''; // تخلیه بافر برای جلوگیری از تکرار لحظه‌ای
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
      updateMediaSession(data.track, data.durationMs);

      if (userPaused && !forceRestart) {
        return;
      }

      const nextTrackKey = data.track.key;
      const trackChanged = currentTrackKey !== null && currentTrackKey !== nextTrackKey;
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
    // ✅ کاهش زمان پولینگ به ۲ ثانیه برای سینک سریع‌تر در رادیو
    syncPollInterval = setInterval(syncPlaybackState, 2000);
  }

  function stopSyncPolling() {
    if (syncPollInterval) {
      clearInterval(syncPollInterval);
      syncPollInterval = null;
    }
  }

  syncPlaybackState();
});
