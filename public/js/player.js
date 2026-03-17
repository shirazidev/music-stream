document.addEventListener('DOMContentLoaded', () => {
  const audio = document.getElementById('audioPlayer');
  const playBtn = document.getElementById('playBtn');
  const pauseBtn = document.getElementById('pauseBtn');
  const volumeSlider = document.getElementById('volumeSlider');
  const volumeValue = document.getElementById('volumeValue');
  const trackName = document.getElementById('trackName');
  const status = document.getElementById('status');
  const playerCard = document.querySelector('.player-card');

  let trackPollInterval = null;

  audio.volume = volumeSlider.value / 100;

  function startStream() {
    audio.src = '/stream?' + Date.now();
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
    if (!audio.src || audio.src === window.location.href) {
      startStream();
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
    startTrackPolling();
  });

  audio.addEventListener('pause', () => {
    showPaused();
    stopTrackPolling();
  });

  audio.addEventListener('error', () => {
    status.textContent = 'Stream error — retrying...';
    setTimeout(() => startStream(), 3000);
  });

  async function fetchCurrentTrack() {
    try {
      const res = await fetch('/current-track');
      const data = await res.json();
      if (data.track && data.track.name) {
        trackName.textContent = data.track.name;
      }
    } catch {
      // ignore fetch errors
    }
  }

  function startTrackPolling() {
    stopTrackPolling();
    fetchCurrentTrack();
    trackPollInterval = setInterval(fetchCurrentTrack, 5000);
  }

  function stopTrackPolling() {
    if (trackPollInterval) {
      clearInterval(trackPollInterval);
      trackPollInterval = null;
    }
  }
});
