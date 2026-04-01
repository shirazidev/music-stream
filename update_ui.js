const fs = require('fs');

const playerEjs = `<section
  class="spotify-mobile-card"
  data-player-root
  data-stream-url="/stream?p=<%= typeof currentPlaylist !== 'undefined' ? currentPlaylist : 'default' %>"
  data-playback-state-url="/playback-state?p=<%= typeof currentPlaylist !== 'undefined' ? currentPlaylist : 'default' %>"
  data-current-track-url="/current-track?p=<%= typeof currentPlaylist !== 'undefined' ? currentPlaylist : 'default' %>"
>
  <div class="cover-art-container">
    <div class="cover-art-placeholder">
      <div class="art-gradient">
          <svg viewBox="0 0 24 24" class="art-logo" fill="rgba(255,255,255,0.8)"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.5 14.5c-.2.2-.5.2-.7 0-1.8-1.1-4.1-1.3-6.8-.7-.3.1-.5-.1-.6-.3s.1-.5.3-.6c3-.6 5.5-.3 7.5.9.2.1.3.4.3.7zm1.1-2.5c-.2.3-.6.4-.9.2-2.1-1.3-5.3-1.6-7.8-.9-.3.1-.7-.1-.8-.4-.1-.3.1-.7.4-.8 2.8-.8 6.4-.5 8.9 1 .3.1.4.5.3.8zm.1-2.6c-2.5-1.5-6.6-1.6-9-.9-.4.1-.9-.1-1-.6-.1-.4.1-.9.6-1 2.9-.8 7.4-.6 10.3 1.1.4.2.5.6.3 1-.2.4-.6.5-1 .4z"/></svg>
      </div>
    </div>
  </div>

  <div class="track-info-section">
    <div class="track-titles">
      <h2 class="track-title" data-track-name title="<% if (typeof currentTrack !== 'undefined' && currentTrack) { %><%= currentTrack %><% } else { %>Station Tune<% } %>">
        <% if (typeof currentTrack !== 'undefined' && currentTrack) { %><%= currentTrack %><% } else { %>Radio Offline<% } %>
      </h2>
      <p class="track-artist" data-track-metadata>
        Live Radio &bull; <%= typeof listenersCount !== 'undefined' ? listenersCount : 1 %> listening
      </p>
    </div>
    
    <div class="like-button">
      <svg fill="currentColor" viewBox="0 0 24 24"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>
    </div>
  </div>

  <%- include('progress-bar') %>

  <div class="spotify-controls">
    <audio id="audioPlayer" data-audio-player crossorigin="anonymous"></audio>

    <button class="control-btn-aux shuffle-btn" type="button" aria-hidden="true" style="opacity: 0.5; pointer-events: none;">
      <svg viewBox="0 0 24 24" fill="currentColor"><path d="M10.59 9.17L5.41 4M4 5.41l5.17 5.17M14.59 8H19l-1.2 1.2m-2-4.4l1.2 1.2m1.29-2.7l3 13h4v2m-15 0H14l1.25-1.23m.81-2.61l-1.77 1.77-1.17-1.17m3.28-3.28M5.41 19L4.5 19m15 0m-11-14H4m-1.1-1l-.89 5.89L0 12h"/></svg>
    </button>

    <button class="control-btn-aux prev-btn" type="button" aria-hidden="true" style="opacity: 0.5; pointer-events: none;">
      <svg viewBox="0 0 24 24" fill="currentColor" width="24" height="24"><path d="M14.5 12l5.5 5.5v-11l-5.5 5.5zM4 12l5.5 5.5v-11L4 12z"/></svg>
    </button>

    <div class="play-pause-wrapper">
      <button class="control-btn-pliy" id="playButton" data-play-button type="button" aria-label="Play">
        <svg data-play-icon viewBox="0 0 24 24" fill="currentColor" width="38" height="38" style="margin-left: 4px;"><path d="M8 5v14l11-7z"/></svg>
        <span class="button-spinner hidden" data-play-spinner aria-hidden="true"></span>
      </button>

      <button class="control-btn-pliy hidden" id="pauseButton" data-pause-button type="button" aria-label="Pause">
        <svg viewBox="0 0 24 24" fill="currentColor" width="38" height="38"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>
      </button>
    </div>

    <button class="control-btn-aux next-btn" type="button" aria-hidden="true" style="opacity: 0.5; pointer-events: none;">
      <svg viewBox="0 0 24 24" fill="currentColor" width="24" height="24"><path d="M9.5 12l-5.5-5.5v11l5.5-5.5zM20 12l-5.5-5.5v11L20 12z"/></svg>
    </button>

    <button class="control-btn-aux repeat-btn" type="button" aria-hidden="true" style="opacity: 0.5; pointer-events: none;">
      <svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 7m10 0M17 7v-4L17 12m10 0h-4v4z"/></svg>
    </button>
  </div>
  
  <div class="spotify-bottom-bar">
    <div class="device-connect">
      <svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18"><path d="M22 19h15v2-15V18H5c-.55 0-1 .45-1 1v.5c0 .55.45 1 1 1zM20 3H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V1c-1 0-2 .9-2 2zm-2 4H6V1hl10 6z"/></svg>
      <span>Listening on Music Stream App</span>
    </div>
    <span class="up-next" data-next-track>
      <% if (typeof nextTrack !== 'undefined' && nextTrack) { %>Up Next: <%= nextTrack %><% } %>
    </span>
  </div>
</section>`;

const styleCssOrig = fs.readFileSync('public/css/style.css', 'utf-8');

// I am appending the mobile spotify template overrides at the bottom, which will naturally override the original layout
const appendedOverrides = `
/* --- SPOTIFY MOBILE SPRING THEME OVERRIDES --- */
:root {
  --spring-bg: linear-gradient(170deg, #b9fbc0 0%, #171717 65%, #121212 100%);
  --spring-card: transparent;
  --spring-accent: #1db954;
  --spring-accent-hover: #1ed760;
  --text-primary: #ffffff;
  --text-secondary: #b3b3b3;
  --icon-color: #b3b3b3;
  --icon-hover: #ffffff;
  --art-shadow: 0 16px 40px rgba(0,0,0,0.5);
}

body {
  background: #121212;
  overflow: hidden;
}

body::before, body::after {
  display: none !important;
}

.app-shell {
  background: var(--spring-bg);
  min-height: 100vh;
  padding: 0;
  display: flex !important;
  flex-direction: column !important;
}

.app-topbar, .haft-seen-chip {
  display: none !important;
}

.page {
  max-width: 500px;
  width: 100%;
  margin: 0 auto;
  height: 100vh;
  display: flex;
  flex-direction: column;
  padding: 16px 20px 32px;
}

.playlist-header {
  margin-bottom: 2rem;
  padding-top: 2rem;
  display: flex;
  justify-content: center;
  align-items: center;
}

.playlist-selector {
  position: relative;
  background: rgba(0, 0, 0, 0.4);
  border-radius: 20px;
  backdrop-filter: blur(10px);
}

.spotify-select {
  appearance: none;
  background: transparent;
  border: none;
  padding: 8px 32px 8px 16px;
  color: white;
  font-size: 0.9rem;
  font-weight: 600;
  cursor: pointer;
  outline: none;
}

.select-icon {
  position: absolute;
  right: 10px;
  top: 50%;
  transform: translateY(-50%);
  width: 16px;
  height: 16px;
  pointer-events: none;
  fill: white;
}

.spotify-mobile-card {
  flex: 1;
  display: flex;
  flex-direction: column;
  border: none;
}

.cover-art-container {
  aspect-ratio: 1 / 1;
  width: 100%;
  margin-bottom: 32px;
  border-radius: 8px;
  box-shadow: var(--art-shadow);
  overflow: hidden;
}

.cover-art-placeholder {
  width: 100%;
  height: 100%;
  position: relative;
  background: #282828;
}

.art-gradient {
  width: 100%;
  height: 100%;
  background: linear-gradient(135deg, #1db954 0%, #ffb3c6 50%, #fcec9c 100%);
  animation: art-spin 20s ease-in-out infinite alternate;
  display: flex;
  align-items: center;
  justify-content: center;
}

.art-logo {
  width: 50%;
  height: 50%;
  filter: drop-shadow(0 0 10px rgba(0,0,0,0.2));
}

@keyframes art-spin {
  0% { transform: scale(1.1) rotate(-5deg); background-position: 0% 0%; }
  100% { transform: scale(1.2) rotate(5deg); background-position: 100% 100%; }
}

.track-info-section {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 32px;
}

.track-titles {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
}

.track-title {
  font-size: 1.55rem;
  font-weight: 700;
  color: var(--text-primary);
  margin: 0 0 4px 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.track-artist {
  font-size: 1.05rem;
  color: var(--text-secondary);
  margin: 0;
}

.like-button {
  color: var(--icon-color);
  width: 24px;
  height: 24px;
  cursor: pointer;
  margin-left: 16px;
}
.like-button:hover, .like-button:active {
  color: #1db954;
}

.progress-bar {
  background: rgba(255,255,255,0.1) !important;
  height: 4px !important;
  border-radius: 2px !important;
  margin-bottom: 8px !important;
}
.progress-fill {
  background: var(--text-primary) !important;
}
.progress-time {
  font-size: 0.75rem;
  color: var(--text-secondary) !important;
}

.spotify-controls {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin: 24px 0;
}

.control-btn-aux {
  background: none;
  border: none;
  color: var(--icon-color);
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.control-btn-aux:hover {
  color: var(--icon-hover);
}

.play-pause-wrapper {
  width: 68px;
  height: 68px;
  background: var(--spring-accent);
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #000;
  cursor: pointer;
  transition: transform 0.1s, box-shadow 0.1s;
}

.play-pause-wrapper:active {
  transform: scale(0.96);
  box-shadow: none;
}

.control-btn-pliy {
  background: none;
  border: none;
  color: #000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  margin: 0;
}

.spotify-bottom-bar {
  margin-top: auto;
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: rgba(0, 0, 0, 0.4);
  border-radius: 8px;
  padding: 12px 16px;
}

.device-connect {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--spring-accent);
  font-size: 0.8rem;
  font-weight: 600;
}

.up-next {
  color: var(--text-secondary);
  font-size: 0.8rem;
  max-width: 150px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
`;

fs.writeFileSync('src/views/partials/player.ejs', playerEjs);
fs.writeFileSync('public/css/style.css', styleCssOrig + '\n' + appendedOverrides);
console.log('Written successfully');
