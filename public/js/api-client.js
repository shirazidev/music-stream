export async function fetchPlaybackState(url) {
  const response = await fetch(url, {
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    throw new Error(`Playback state request failed with ${response.status}`);
  }

  return response.json();
}
