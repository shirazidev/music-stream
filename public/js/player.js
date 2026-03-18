document.addEventListener('DOMContentLoaded', () => {
  const audio = document.getElementById('audioPlayer');

  const playBtn = document.getElementById('playBtn');
  const pauseBtn = document.getElementById('pauseBtn');
  const waveformCanvas = document.getElementById('waveformCanvas');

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

  let currentTrackKey = null;
  let userPaused = false;
  let waveformData = null;
  let lastServerState = null;

  audio.volume = volumeSlider.value / 100;

  /* ------------------ utils ------------------ */

  const formatTime = (ms) => {
    if (!ms || ms < 0) return '0:00';
    const s = Math.floor(ms / 1000);
    return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`;
  };

  const getRealDurationMs = (fallbackMs) =>
    !isNaN(audio.duration) && audio.duration > 0 ? audio.duration * 1000 : fallbackMs || 0;

  /* ------------------ waveform rendering ------------------ */

  const drawWaveform = (arr) => {
    if (!waveformCanvas) return;
    const ctx = waveformCanvas.getContext('2d');
    const { width, height } = waveformCanvas;
    ctx.clearRect(0, 0, width, height);
    const mid = height / 2;
    ctx.fillStyle = '#4cc2ff';
    for (let i = 0; i < arr.length; i++) {
      const x = (i / arr.length) * width;
      const h = arr[i] * (mid / 255);
      ctx.fillRect(x, mid - h, 1, h * 2);
    }
  };

  const updateWaveProgress = () => {
    if (!waveformCanvas || !waveformData || !audio.duration) return;
    const ctx = waveformCanvas.getContext('2d');
    const w = waveformCanvas.width;
    const h = waveformCanvas.height;
    const progress = audio.currentTime / audio.duration;
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.fillRect(progress * w, 0, w, h);
  };

  waveformCanvas?.addEventListener('click', (e) => {
    if (!audio.duration) return;
    const rect = waveformCanvas.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / rect.width;
    audio.currentTime = ratio * audio.duration;
  });

  /* ------------------ ui/meta ------------------ */

  const updateMetadata = (track) => {
    const meta = track?.metadata ?? {};
    trackName.textContent = track?.name || 'No track';
    trackArtist.textContent = meta.artist || 'Unknown';
    trackAlbum.textContent = meta.album || 'Unknown';
  };

  const updateProgress = () => {
    const elapsed = audio.currentTime * 1000;
    const duration = getRealDurationMs(lastServerState?.durationMs);

    if (!duration) return;

    progressFill.style.width = `${(elapsed / duration) * 100}%`;
    currentTimeEl.textContent = formatTime(elapsed);
    totalTimeEl.textContent = formatTime(duration);
    trackDuration.textContent = formatTime(duration);

    updateWaveProgress();
  };

  const showPlaying = () => {
    playBtn.classList.add('hidden');
    pauseBtn.classList.remove('hidden');
    playerCard.classList.add('playing');
    status.textContent = 'Playing';
  };

  const showPaused = () => {
    pauseBtn.classList.add('hidden');
    playBtn.classList.remove('hidden');
    playerCard.classList.remove('playing');
    status.textContent = 'Paused';
  };

  /* ------------------ events ------------------ */

  playBtn.addEventListener('click', () => {
    userPaused = false;
    audio.play();
  });

  pauseBtn.addEventListener('click', () => {
    userPaused = true;
    audio.pause();
  });

  volumeSlider.addEventListener('input', () => {
    audio.volume = volumeSlider.value / 100;
    volumeValue.textContent = `${volumeSlider.value}%`;
  });

  audio.addEventListener('timeupdate', updateProgress);
  audio.addEventListener('playing', showPlaying);
  audio.addEventListener('pause', showPaused);

  /* ------------------ جلوگیری از loops ------------------ */

  audio.addEventListener('ended', () => {
    console.log('Track ended, waiting for server...');
    status.textContent = 'Waiting for next track...';

    audio.pause();
    audio.removeAttribute('src');
    audio.load();

    // ناپدید کردن لوپ و توقف
  });

  /* ------------------ استریم کردن ------------------ */

  function startStream(track) {
    const streamUrl =
      track.hlsUrl ||
      `/stream?track=${encodeURIComponent(track.key)}&t=${Date.now()}`;

    if (window.Hls && Hls.isSupported() && streamUrl.endsWith('.m3u8')) {
      const hls = new Hls({ enableWorker: true });
      hls.loadSource(streamUrl);
      hls.attachMedia(audio);
    } else {
      audio.src = streamUrl;
      audio.load();
    }

    audio.play().catch(() => (status.textContent = 'Click play to start'));
  }

  /* ------------------ هم‌ترازی با سرور ------------------ */

  function applyServerSync(data) {
    if (!data.serverTimeMs) return;

    const clientNow = Date.now();
    const offset = clientNow - data.serverTimeMs;

    const expectedPositionMs = data.elapsedMs + offset;
    const expectedPositionSec = expectedPositionMs / 1000;

    if (
      !isNaN(expectedPositionSec) &&
      Math.abs(audio.currentTime - expectedPositionSec) > 0.35
    ) {
      audio.currentTime = expectedPositionSec;
    }
  }

  /* ------------------ sync اتوماتیک ------------------ */

  async function syncPlaybackState() {
    try {
      const res = await fetch('/playback-state', { cache: 'no-store' });
      const data = await res.json();

      if (!data.track) return;

      lastServerState = data;

      updateMetadata(data.track);

      const trackChanged = currentTrackKey !== data.track.key;
      currentTrackKey = data.track.key;

      // شروع استریم فقط اگر ترک تغییر کرده باشد
      if (trackChanged) {
        startStream(data.track);
        try {
          const wf = await fetch(`/cdn/${data.track.key}/waveform.json`);
          const json = wf.ok ? await wf.json() : null;
          if (json?.data) {
            waveformData = json.data;
            drawWaveform(json.data);
          }
        } catch {}
      }

      // هم‌ترازی با سرور
      applyServerSync(data);
    } catch (err) {
      status.textContent = 'Sync error';
      console.error(err);
    }
  }

  /* ------------------ polling برای sync ------------------ */

  setInterval(syncPlaybackState, 2000);
  syncPlaybackState();
});
