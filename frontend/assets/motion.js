(() => {
  const prefersReduced = () =>
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const activeAnimations = new Set();

  function trackAnim(anim) {
    if (!anim) return null;
    activeAnimations.add(anim);
    anim.addEventListener('finish', () => activeAnimations.delete(anim), { once: true });
    anim.addEventListener('cancel', () => activeAnimations.delete(anim), { once: true });
    return anim;
  }

  function animateViewEntrance(viewEl) {
    if (!viewEl) return;
    if (prefersReduced() || typeof viewEl.animate !== 'function') return;

    const head = viewEl.querySelector('.view-header');
    const body = viewEl.querySelector('.view-body');
    const targets = [head, body].filter(Boolean);
    if (!targets.length) {
      trackAnim(
        viewEl.animate(
          [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'translateY(0)' }],
          { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' }
        )
      );
      return;
    }

    targets.forEach((el, idx) => {
      trackAnim(
        el.animate(
          [
            { opacity: 0, transform: 'translateY(8px)' },
            { opacity: 1, transform: 'translateY(0)' }
          ],
          {
            duration: 260,
            delay: idx * 55,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'both'
          }
        )
      );
    });
  }

  function animateWidth(el, targetPct) {
    if (!el) return;
    const clamped = `${Math.max(0, Math.min(100, Number(targetPct) || 0))}%`;
    if (prefersReduced() || typeof el.animate !== 'function') {
      el.style.width = clamped;
      return;
    }
    el.style.width = clamped;
    trackAnim(
      el.animate(
        [{ transform: 'scaleX(0)', transformOrigin: 'left center' }, { transform: 'scaleX(1)', transformOrigin: 'left center' }],
        { duration: 360, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
      )
    );
  }

  function updateNavIndicator(navEl, activeLink) {
    if (!navEl) return;
    const indicator = navEl.querySelector('.nav-active-pill');
    if (!indicator) return;
    if (!activeLink || activeLink.offsetParent === null) {
      indicator.style.opacity = '0';
      return;
    }
    indicator.style.opacity = '1';
    indicator.style.transform = `translateY(${activeLink.offsetTop}px)`;
    indicator.style.height = `${activeLink.offsetHeight}px`;
  }

  function showToast(message, tone = 'info', durationMs = 3800) {
    const region = document.querySelector('#toastRegion');
    if (!region || !message) return;

    const toast = document.createElement('div');
    toast.className = `toast toast-${tone}`;
    toast.setAttribute('role', tone === 'err' ? 'alert' : 'status');

    const msgSpan = document.createElement('span');
    msgSpan.textContent = String(message);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'toast-close';
    closeBtn.setAttribute('aria-label', 'Dismiss notification');
    closeBtn.textContent = 'x';

    toast.appendChild(msgSpan);
    toast.appendChild(closeBtn);
    region.appendChild(toast);

    const dismiss = () => {
      if (!toast.isConnected) return;
      if (prefersReduced() || typeof toast.animate !== 'function') {
        toast.remove();
        return;
      }
      const anim = toast.animate(
        [{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: 'translateY(6px)' }],
        { duration: 180, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' }
      );
      anim.addEventListener('finish', () => toast.remove(), { once: true });
    };

    closeBtn.addEventListener('click', dismiss, { once: true });
    if (!prefersReduced() && typeof toast.animate === 'function') {
      trackAnim(
        toast.animate(
          [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'translateY(0)' }],
          { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        )
      );
    }
    if (durationMs > 0) {
      window.setTimeout(dismiss, durationMs);
    }
  }

  function setButtonLoading(btn, isLoading, loadingText) {
    if (!btn) return;
    if (isLoading) {
      if (!btn.dataset.origLabel) btn.dataset.origLabel = btn.textContent;
      btn.disabled = true;
      btn.classList.add('is-loading');
      if (loadingText) btn.textContent = loadingText;
    } else {
      btn.disabled = false;
      btn.classList.remove('is-loading');
      if (btn.dataset.origLabel) {
        btn.textContent = btn.dataset.origLabel;
        delete btn.dataset.origLabel;
      }
    }
  }

  function destroy() {
    activeAnimations.forEach((anim) => {
      try {
        anim.cancel();
      } catch {
        // ignore
      }
    });
    activeAnimations.clear();
  }

  window.EdunexusMotion = {
    prefersReduced,
    animateViewEntrance,
    animateWidth,
    updateNavIndicator,
    showToast,
    setButtonLoading,
    destroy
  };

  window.addEventListener('pagehide', destroy);
})();
