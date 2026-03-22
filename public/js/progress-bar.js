function formatTime(ms) {
  if (!ms || ms < 0) {
    return '0:00';
  }

  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = String(totalSeconds % 60).padStart(2, '0');

  return `${minutes}:${seconds}`;
}

export function createProgressBar(elements) {
  function setProgress(elapsedMs, durationMs) {
    const safeDuration = durationMs && durationMs > 0 ? durationMs : 0;
    const ratio = safeDuration ? Math.min(Math.max(elapsedMs / safeDuration, 0), 1) : 0;

    elements.progressFill.style.width = `${ratio * 100}%`;
    elements.currentTime.textContent = formatTime(elapsedMs);
    elements.totalTime.textContent = formatTime(safeDuration);
    elements.trackDuration.textContent = formatTime(safeDuration);
  }

  function setLoading(isLoading) {
    elements.playerRoot.classList.toggle('is-loading', isLoading);
  }

  return {
    setProgress,
    setLoading,
    formatTime,
  };
}
