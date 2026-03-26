let previousElapsedSec = -1;
let previousDurationSec = -1;

function formatTime(ms) {
  if (!ms || ms < 0) {
    return '0:00';
  }

  const totalSeconds = Math.floor(ms / 1000);

  // Return cached string if the second hasn't changed (avoids padStart allocations every frame)
  if (totalSeconds === previousElapsedSec) {
    return _cachedElapsedStr;
  }

  const minutes = Math.floor(totalSeconds / 60);
  const seconds = String(totalSeconds % 60).padStart(2, '0');

  return `${minutes}:${seconds}`;
}

// Cached formatted strings to skip redundant DOM writes
let _cachedElapsedStr = '0:00';
let _cachedDurationStr = '0:00';

export function createProgressBar(elements) {
  // Throttle threshold — skip DOM write if elapsed changed by less than this (ms)
  const WRITE_THRESHOLD_MS = 500;
  let lastWrittenElapsedMs = -Infinity;
  let lastWrittenDurationMs = -1;

  function setProgress(elapsedMs, durationMs) {
    const safeDuration = durationMs && durationMs > 0 ? durationMs : 0;

    // Skip redundant DOM writes when neither value has changed meaningfully
    const elapsedDelta = Math.abs(elapsedMs - lastWrittenElapsedMs);
    const durationChanged = safeDuration !== lastWrittenDurationMs;
    if (elapsedDelta < WRITE_THRESHOLD_MS && !durationChanged) {
      return;
    }

    lastWrittenElapsedMs = elapsedMs;
    lastWrittenDurationMs = safeDuration;

    const ratio = safeDuration
      ? Math.min(Math.max(elapsedMs / safeDuration, 0), 1)
      : 0;

    elements.progressFill.style.width = `${ratio * 100}%`;

    // Build formatted strings, updating caches
    const elapsedSec = Math.floor(elapsedMs / 1000);
    if (elapsedSec !== previousElapsedSec) {
      previousElapsedSec = elapsedSec;
      const m = Math.floor(elapsedSec / 60);
      const s = String(elapsedSec % 60).padStart(2, '0');
      _cachedElapsedStr = `${m}:${s}`;
    }

    const durationSec = Math.floor(safeDuration / 1000);
    if (durationSec !== previousDurationSec) {
      previousDurationSec = durationSec;
      const m = Math.floor(durationSec / 60);
      const s = String(durationSec % 60).padStart(2, '0');
      _cachedDurationStr = `${m}:${s}`;
    }

    elements.currentTime.textContent = _cachedElapsedStr;
    elements.totalTime.textContent = _cachedDurationStr;
    elements.trackDuration.textContent = _cachedDurationStr;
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
