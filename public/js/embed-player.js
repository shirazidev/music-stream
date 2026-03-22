document.addEventListener('DOMContentLoaded', () => {
    const playPauseBtn = document.getElementById('play-pause-btn');
    const iconPlay = document.getElementById('icon-play');
    const iconPause = document.getElementById('icon-pause');
    const trackTitle = document.getElementById('track-title');
    const progressBar = document.getElementById('progress-bar');
    const playerContainer = document.querySelector('.player-container');

    const audio = new Audio();
    // Use an absolute or relative path to your existing stream endpoint
    const streamUrl = '/stream'; 
    const stateUrl = '/playback-state';

    let isPlaying = false;
    let syncInterval = null;
    let trackDurationMs = 0;
    let currentPositionMs = 0;

    // Fetch the current playback state and track metadata
    async function syncPlaybackState() {
        try {
            const response = await fetch(stateUrl);
            if (!response.ok) throw new Error('Network response was not ok');
            
            const data = await response.json();
            
            // Assume the API structure resembles: 
            // { isPlaying: true, position: 10000, track: { title: "Song", duration: 180000 } }
            if (data && data.track) {
                // Update title
                const titleStr = data.track.title || data.track.name || 'Unknown Track';
                trackTitle.textContent = titleStr;
                
                if ('mediaSession' in navigator) {
                    navigator.mediaSession.metadata = new MediaMetadata({
                        title: titleStr,
                        artist: 'shirazidev radio',
                        album: 'Live Stream'
                    });
                }
                
                trackDurationMs = data.track.duration || 0;
                currentPositionMs = data.position || 0;
                
                updateProgressBar();
            } else {
                trackTitle.textContent = 'No track playing';
                progressBar.style.width = '0%';
            }
        } catch (error) {
            console.error('Failed to fetch playback state:', error);
            trackTitle.textContent = 'Offline';
            progressBar.style.width = '0%';
        }
    }

    // Update the visual width of the progress bar
    function updateProgressBar() {
        if (trackDurationMs > 0) {
            const percentage = Math.min((currentPositionMs / trackDurationMs) * 100, 100);
            progressBar.style.width = `${percentage}%`;
        } else {
            // For live endless streams with no duration, you could animate a steady slow pulse
            progressBar.style.width = '100%'; 
        }
    }

    // Toggle playback logic
    function togglePlay() {
        if (isPlaying) {
            // Pause logic
            audio.pause();
            audio.src = ''; // Clear source to stop buffering the stream network request
            isPlaying = false;
            
            iconPlay.style.display = 'block';
            iconPause.style.display = 'none';
            playerContainer.classList.remove('is-playing');
            
            clearInterval(syncInterval);
        } else {
            // Play logic - Bypass browser cache to avoid playing stale chunks
            audio.src = `${streamUrl}?t=${Date.now()}`;
            
            audio.play().then(() => {
                isPlaying = true;
                iconPlay.style.display = 'none';
                iconPause.style.display = 'block';
                playerContainer.classList.add('is-playing');
                
                // Keep the UI synced with backend every 3 seconds
                syncPlaybackState();
                syncInterval = setInterval(() => {
                    syncPlaybackState();
                    // Optimistically move the progress bar between API polls
                    if (isPlaying && trackDurationMs > 0 && currentPositionMs < trackDurationMs) {
                        currentPositionMs += 3000;
                        updateProgressBar();
                    }
                }, 3000);
            }).catch((err) => {
                console.error("Audio playback failed (probably requires user interaction):", err);
                trackTitle.textContent = 'Playback Error';
            });
        }
    }

    // Error handling for stream dropping
    audio.addEventListener('error', (e) => {
        if (isPlaying) {
            console.warn("Stream interrupted. Attempting reconnect...");
            setTimeout(() => {
                if (isPlaying) {
                    audio.src = `${streamUrl}?t=${Date.now()}`;
                    audio.play().catch(e => console.error("Reconnect fail", e));
                }
            }, 3000);
        }
    });

    // Event Listeners
    playPauseBtn.addEventListener('click', togglePlay);

    // Initial load: Fetch the playing track but don't start audio until user clicks Play
    syncPlaybackState();
});