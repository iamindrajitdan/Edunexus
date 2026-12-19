(() => {
  const STORAGE_KEY = 'edunexus_theme';

  function getTheme() {
    return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  }

  function syncSwitchUI(theme) {
    const isLight = theme === 'light';
    document.querySelectorAll('[data-theme-switch]').forEach((btn) => {
      btn.setAttribute('aria-checked', String(isLight));
      btn.setAttribute('data-mode', theme);
      btn.setAttribute('title', isLight ? 'Switch to Obsidian Dark theme' : 'Switch to Chrome Light theme');
      const label = btn.querySelector('.theme-mode-text');
      if (label) label.textContent = isLight ? 'Light' : 'Obsidian';
    });
  }

  function applyTheme(theme, persist = true) {
    const next = theme === 'light' ? 'light' : 'dark';
    document.documentElement.classList.add('is-theme-transitioning');
    document.documentElement.setAttribute('data-theme', next);
    if (persist) {
      try {
        localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // ignore storage restrictions
      }
    }
    syncSwitchUI(next);
    window.dispatchEvent(new CustomEvent('edunexus:themechange', { detail: { theme: next } }));
    window.setTimeout(() => {
      document.documentElement.classList.remove('is-theme-transitioning');
    }, 280);
  }

  function initThemeControls() {
    syncSwitchUI(getTheme());
    document.querySelectorAll('[data-theme-switch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        applyTheme(getTheme() === 'dark' ? 'light' : 'dark', true);
      });
    });
  }

  window.EdunexusTheme = { getTheme, applyTheme, initThemeControls };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initThemeControls);
  } else {
    initThemeControls();
  }
})();
