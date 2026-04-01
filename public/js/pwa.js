(() => {
  const installButton = document.getElementById('installButton');
  let deferredInstallPrompt = null;

  function isStandaloneMode() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  }

  function updateInstallUi() {
    if (!installButton) {
      return;
    }

    if (isStandaloneMode()) {
      installButton.classList.remove('hidden');
      installButton.disabled = true;
      installButton.textContent = 'Installed';
      document.body.classList.add('is-standalone');
      return;
    }

    document.body.classList.remove('is-standalone');

    if (deferredInstallPrompt) {
      installButton.classList.remove('hidden');
      installButton.disabled = false;
      installButton.textContent = 'Install App';
    } else {
      installButton.classList.add('hidden');
    }
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    updateInstallUi();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    updateInstallUi();
  });

  const splashScreen = document.getElementById('pwaSplashScreen');
  const splashConfigKey = 'music-stream-splash-shown';

  if (isStandaloneMode() && splashScreen) {
    if (!sessionStorage.getItem(splashConfigKey)) {
      sessionStorage.setItem(splashConfigKey, 'true');
      splashScreen.classList.remove('hidden');
      setTimeout(() => {
        splashScreen.classList.add('fade-out');
        setTimeout(() => {
          splashScreen.classList.add('hidden');
        }, 500);
      }, 2000);
    }
  }

  if (installButton) {
    installButton.addEventListener('click', async () => {
      if (!deferredInstallPrompt) {
        return;
      }

      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      updateInstallUi();
    });
  }

  updateInstallUi();
})();
