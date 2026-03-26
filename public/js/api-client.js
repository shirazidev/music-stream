/**
 * Fetches the current playback state from the server.
 *
 * @param {string} url - The URL to fetch from.
 * @param {AbortSignal} [signal] - Optional AbortSignal to cancel the request.
 * @returns {Promise<object>} The parsed JSON playback state.
 */
export async function fetchPlaybackState(url, signal) {
  const response = await fetch(url, {
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
    },
    signal,
  });

  if (!response.ok) {
    throw new Error(`Playback state request failed with ${response.status}`);
  }

  return response.json();
}
