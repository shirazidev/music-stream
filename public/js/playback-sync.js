export function createPlaybackSync(audio, progressBar) {
  let playbackState = null;
  let animationFrameId = null;

  function estimateElapsedMs() {
    if (!playbackState) {
      return 0;
    }

    const serverTimeMs = playbackState.serverTimeMs ?? Date.now();
    const driftMs = Date.now() - serverTimeMs;

    return Math.max(playbackState.elapsedMs + driftMs, 0);
  }

  function syncAudioPosition() {
    if (!playbackState) {
      return;
    }

    const expectedSeconds = estimateElapsedMs() / 1000;

    if (Number.isFinite(expectedSeconds) && Math.abs(audio.currentTime - expectedSeconds) > 0.45) {
      audio.currentTime = expectedSeconds;
    }
  }

  function render() {
    if (playbackState) {
      const elapsedMs = audio.paused ? estimateElapsedMs() : audio.currentTime * 1000;
      progressBar.setProgress(elapsedMs, playbackState.durationMs ?? 0);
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
    playbackState = state;
    syncAudioPosition();
    progressBar.setProgress(estimateElapsedMs(), state.durationMs ?? 0);
  }

  return {
    start,
    stop,
    update,
  };
}
