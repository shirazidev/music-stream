/**
 * @param {() => HTMLAudioElement} getAudio - Returns the deck currently on air.
 */
export function createPlaybackSync(getAudio, progressBar) {
  let playbackState = null;
  let animationFrameId = null;
  let lastStartedAt = null;
  let lastProgressMs = -Infinity;

  // Rate nudge thresholds (seconds)
  const NUDGE_THRESHOLD = 0.3;  // Start nudging when drift exceeds this
  const SEEK_THRESHOLD = 4.0;   // Hard seek only when drift is severe

  function estimateElapsedMs() {
    if (!playbackState) {
      return 0;
    }

    const serverTimeMs = playbackState.serverTimeMs ?? Date.now();
    const driftMs = Date.now() - serverTimeMs;

    return Math.max(playbackState.elapsedMs + driftMs, 0);
  }

  function syncAudioPosition(options = {}) {
    const { force = false } = options;

    if (!playbackState) {
      return;
    }

    const audio = getAudio();
    const expectedSeconds = estimateElapsedMs() / 1000;

    if (!Number.isFinite(expectedSeconds)) {
      return;
    }

    if (force && !audio.paused) {
      // During active playback use soft rate-nudge to avoid audible clicks.
      // Only hard-seek when drift is severe (>4s) or audio is paused/ended.
      const drift = audio.currentTime - expectedSeconds;

      if (Math.abs(drift) > SEEK_THRESHOLD) {
        // Severe drift — emergency hard seek
        audio.currentTime = expectedSeconds;
        audio.playbackRate = 1.0;
      } else if (drift > NUDGE_THRESHOLD) {
        // We're ahead — slow down slightly to let the server catch up
        audio.playbackRate = 0.96;
      } else if (drift < -NUDGE_THRESHOLD) {
        // We're behind — speed up slightly to catch the server
        audio.playbackRate = 1.04;
      } else {
        // In sync — restore normal speed
        audio.playbackRate = 1.0;
      }
      return;
    }

    // Paused or forced with paused audio: seek directly
    if (Math.abs(audio.currentTime - expectedSeconds) > 0.45) {
      audio.currentTime = expectedSeconds;
    }
  }

  function render() {
    if (playbackState) {
      const audio = getAudio();
      const elapsedMs = audio.paused
        ? estimateElapsedMs()
        : audio.currentTime * 1000;

      // Only push to progress bar if value changed meaningfully
      // (progress-bar.js also has its own threshold, but skip even the call
      //  when nothing changed to avoid function call overhead each frame)
      if (Math.abs(elapsedMs - lastProgressMs) >= 250) {
        lastProgressMs = elapsedMs;
        progressBar.setProgress(elapsedMs, playbackState.durationMs ?? 0);
      }
    }

    animationFrameId = window.requestAnimationFrame(render);
  }

  function start() {
    if (!animationFrameId) {
      animationFrameId = window.requestAnimationFrame(render);
    }
  }

  function stop() {
    if (animationFrameId) {
      window.cancelAnimationFrame(animationFrameId);
      animationFrameId = null;
    }
  }

  function update(state) {
    const nextStartedAt = state?.startedAt ?? null;
    const trackInstanceChanged =
      Boolean(nextStartedAt) && nextStartedAt !== lastStartedAt;

    playbackState = state;
    const audio = getAudio();

    if (
      trackInstanceChanged ||
      audio.paused ||
      audio.ended ||
      audio.currentTime <= 0.05
    ) {
      syncAudioPosition({ force: true });
    }

    lastStartedAt = nextStartedAt ?? lastStartedAt;
    const elapsedMs = estimateElapsedMs();
    lastProgressMs = elapsedMs;
    progressBar.setProgress(elapsedMs, state.durationMs ?? 0);
  }

  return {
    start,
    stop,
    update,
  };
}
