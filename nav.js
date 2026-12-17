/* ============================================================
   ZooLoop — Navigation, Scroll Reveal & Page Transitions
   ============================================================ */

(function () {
  if (window.__zooLoopNavInitialized) return;
  window.__zooLoopNavInitialized = true;

  var STORAGE_KEY = 'zl-transition-origin';
  var LEAVE_DURATION = 400;
  var ENTER_DURATION = 440;
  var ORIGIN_MAX_AGE = 5000;

  var hamburger = null;
  var navLinks = null;
  var backdrop = null;

  var overlayEl = null;
  var discEl = null;

  var isNavigating = false;
  var hasHandledInitialEntry = false;
  var lastOriginXPct = 50;
  var lastOriginYPct = 50;

  var navTimer = null;
  var revealTimer = null;
  var safetyTimer = null;
  var rafId1 = null;
  var rafId2 = null;

  function prefersReducedMotion() {
    return Boolean(
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }

  function closeMenu() {
    if (hamburger) hamburger.classList.remove('is-active');
    if (navLinks) navLinks.classList.remove('is-active');
    if (backdrop) backdrop.classList.remove('is-active');
    if (document.body) {
      document.body.style.overflow = '';
    }
  }

  function toggleMenu(e) {
    if (e) e.preventDefault();
    if (!hamburger || !navLinks) return;
    var isActive = hamburger.classList.toggle('is-active');
    navLinks.classList.toggle('is-active');
    if (backdrop) backdrop.classList.toggle('is-active');
    if (document.body) {
      document.body.style.overflow = isActive ? 'hidden' : '';
    }
  }

  function clearTimers() {
    if (navTimer !== null) {
      clearTimeout(navTimer);
      navTimer = null;
    }
    if (revealTimer !== null) {
      clearTimeout(revealTimer);
      revealTimer = null;
    }
    if (safetyTimer !== null) {
      clearTimeout(safetyTimer);
      safetyTimer = null;
    }
    if (rafId1 !== null) {
      cancelAnimationFrame(rafId1);
      rafId1 = null;
    }
    if (rafId2 !== null) {
      cancelAnimationFrame(rafId2);
      rafId2 = null;
    }
  }

  function ensureOverlay() {
    if (!document.body) return null;

    if (!overlayEl || !document.body.contains(overlayEl)) {
      overlayEl = document.querySelector('.circle-transition-overlay');
      if (!overlayEl) {
        overlayEl = document.createElement('div');
        overlayEl.className = 'circle-transition-overlay';
        overlayEl.setAttribute('aria-hidden', 'true');
        document.body.appendChild(overlayEl);
      }
    }

    discEl = overlayEl.querySelector('.circle-transition-disc');
    if (!discEl) {
      discEl = document.createElement('div');
      discEl.className = 'circle-transition-disc';
      overlayEl.appendChild(discEl);
    }

    return overlayEl;
  }

  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  function setOrigin(overlay, xPct, yPct) {
    if (!overlay) return;
    var vw = window.innerWidth || document.documentElement.clientWidth || 1280;
    var vh = window.innerHeight || document.documentElement.clientHeight || 800;

    var safeXPct = clamp(typeof xPct === 'number' && !isNaN(xPct) ? xPct : 50, 0, 100);
    var safeYPct = clamp(typeof yPct === 'number' && !isNaN(yPct) ? yPct : 50, 0, 100);

    lastOriginXPct = safeXPct;
    lastOriginYPct = safeYPct;

    var cx = (safeXPct / 100) * vw;
    var cy = (safeYPct / 100) * vh;
    var maxDist = Math.hypot(Math.max(cx, vw - cx), Math.max(cy, vh - cy));
    var diameter = Math.ceil(maxDist * 3.4);

    overlay.style.setProperty('--cx', cx.toFixed(1) + 'px');
    overlay.style.setProperty('--cy', cy.toFixed(1) + 'px');
    overlay.style.setProperty('--cdiam', diameter + 'px');
  }

  function resetOverlayImmediate() {
    clearTimers();
    isNavigating = false;
    document.documentElement.classList.remove('zl-entering');

    var overlay = ensureOverlay();
    if (!overlay) return;

    overlay.classList.remove(
      'is-visible',
      'is-animating',
      'is-entering',
      'is-leaving',
      'is-covered'
    );
  }

  function consumeStoredOrigin() {
    try {
      var raw = sessionStorage.getItem(STORAGE_KEY);
      sessionStorage.removeItem(STORAGE_KEY);
      if (!raw) return null;

      var parsed = JSON.parse(raw);
      if (
        parsed &&
        typeof parsed.xPct === 'number' &&
        typeof parsed.yPct === 'number' &&
        typeof parsed.ts === 'number' &&
        Date.now() - parsed.ts < ORIGIN_MAX_AGE
      ) {
        return parsed;
      }
    } catch (e) { }
    return null;
  }

  function saveOrigin(xPct, yPct) {
    try {
      sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ xPct: xPct, yPct: yPct, ts: Date.now() })
      );
    } catch (e) { }
  }

  function isBackForwardNavigation() {
    try {
      if (window.performance && window.performance.getEntriesByType) {
        var entries = window.performance.getEntriesByType('navigation');
        if (entries && entries.length > 0 && entries[0].type === 'back_forward') {
          return true;
        }
      }
      if (window.performance && window.performance.navigation) {
        return window.performance.navigation.type === 2;
      }
    } catch (e) { }
    return false;
  }

  function playRevealFromCovered(xPct, yPct) {
    if (prefersReducedMotion()) {
      resetOverlayImmediate();
      return;
    }

    var overlay = ensureOverlay();
    if (!overlay || !discEl) {
      document.documentElement.classList.remove('zl-entering');
      return;
    }

    clearTimers();
    isNavigating = false;
    setOrigin(overlay, xPct, yPct);

    overlay.classList.remove('is-animating', 'is-entering', 'is-leaving');
    overlay.classList.add('is-visible', 'is-covered');

    // Commit initial covered frame before removing html.zl-entering and animating out
    void discEl.offsetWidth;
    document.documentElement.classList.remove('zl-entering');

    rafId1 = requestAnimationFrame(function () {
      rafId1 = null;
      rafId2 = requestAnimationFrame(function () {
        rafId2 = null;
        if (!overlayEl) return;
        overlayEl.classList.add('is-animating', 'is-entering');
        overlayEl.classList.remove('is-covered');
      });
    });

    var onRevealDone = function (e) {
      if (e && (e.target !== discEl || e.propertyName !== 'transform')) return;
      if (discEl) discEl.removeEventListener('transitionend', onRevealDone);
      resetOverlayImmediate();
    };

    discEl.addEventListener('transitionend', onRevealDone);
    revealTimer = setTimeout(function () {
      if (discEl) discEl.removeEventListener('transitionend', onRevealDone);
      resetOverlayImmediate();
    }, ENTER_DURATION + 90);
  }

  function handleInitialEntry() {
    if (hasHandledInitialEntry) return;
    hasHandledInitialEntry = true;

    var origin = consumeStoredOrigin();
    if (prefersReducedMotion()) {
      resetOverlayImmediate();
      return;
    }

    if (origin) {
      playRevealFromCovered(origin.xPct, origin.yPct);
    } else if (isBackForwardNavigation()) {
      playRevealFromCovered(50, 50);
    } else {
      resetOverlayImmediate();
    }
  }

  function resolveInternalUrl(link) {
    if (!link) return null;
    var rawHref = link.getAttribute('href');
    if (!rawHref) return null;

    rawHref = rawHref.trim();
    if (
      !rawHref ||
      rawHref.charAt(0) === '#' ||
      /^mailto:/i.test(rawHref) ||
      /^tel:/i.test(rawHref) ||
      /^javascript:/i.test(rawHref)
    ) {
      return null;
    }

    if (link.target && link.target.toLowerCase() !== '_self') return null;
    if (link.hasAttribute('download')) return null;

    try {
      var targetUrl = new URL(rawHref, window.location.href);
      var currentUrl = new URL(window.location.href);

      if (
        targetUrl.protocol !== 'http:' &&
        targetUrl.protocol !== 'https:' &&
        targetUrl.protocol !== 'file:'
      ) {
        return null;
      }

      if (targetUrl.protocol !== 'file:' && targetUrl.origin !== currentUrl.origin) {
        return null;
      }

      // Allow native smooth scroll for same-page hash anchors
      if (
        targetUrl.pathname === currentUrl.pathname &&
        targetUrl.search === currentUrl.search &&
        targetUrl.hash
      ) {
        return null;
      }

      return targetUrl.href;
    } catch (e) {
      return null;
    }
  }

  function getClickOriginPct(e, link) {
    var vw = window.innerWidth || document.documentElement.clientWidth || 1280;
    var vh = window.innerHeight || document.documentElement.clientHeight || 800;
    var xPx;
    var yPx;

    if (e && e.detail > 0 && (e.clientX || e.clientY)) {
      xPx = e.clientX;
      yPx = e.clientY;
    } else {
      var rect = link.getBoundingClientRect();
      xPx = rect.left + rect.width / 2;
      yPx = rect.top + rect.height / 2;
    }

    return {
      xPct: clamp((xPx / vw) * 100, 0, 100),
      yPct: clamp((yPx / vh) * 100, 0, 100)
    };
  }

  function handleDocumentClick(e) {
    if (
      e.defaultPrevented ||
      e.button !== 0 ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.altKey
    ) {
      return;
    }

    var link = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!link) return;

    var targetUrl = resolveInternalUrl(link);
    if (!targetUrl) return;

    if (isNavigating) {
      e.preventDefault();
      return;
    }

    e.preventDefault();
    closeMenu();

    if (prefersReducedMotion()) {
      resetOverlayImmediate();
      window.location.href = targetUrl;
      return;
    }

    var overlay = ensureOverlay();
    if (!overlay || !discEl) {
      window.location.href = targetUrl;
      return;
    }

    var origin = getClickOriginPct(e, link);
    saveOrigin(origin.xPct, origin.yPct);

    clearTimers();
    isNavigating = true;

    overlay.classList.remove(
      'is-animating',
      'is-entering',
      'is-leaving',
      'is-covered'
    );
    setOrigin(overlay, origin.xPct, origin.yPct);
    overlay.classList.add('is-visible');

    void discEl.offsetWidth;

    overlay.classList.add('is-animating', 'is-leaving', 'is-covered');

    navTimer = setTimeout(function () {
      navTimer = null;
      window.location.href = targetUrl;
    }, LEAVE_DURATION);

    // Recover gracefully if navigation is cancelled/aborted (e.g. Esc or Back mid-load)
    safetyTimer = setTimeout(function () {
      safetyTimer = null;
      if (isNavigating) {
        playRevealFromCovered(lastOriginXPct, lastOriginYPct);
      }
    }, LEAVE_DURATION + 2000);
  }

  function initSiteUI() {
    hamburger = document.querySelector('.hamburger');
    navLinks = document.querySelector('.nav-links');
    backdrop = document.querySelector('.nav-backdrop');

    if (!backdrop && document.body) {
      backdrop = document.createElement('div');
      backdrop.className = 'nav-backdrop';
      document.body.appendChild(backdrop);
    }

    if (hamburger) {
      hamburger.addEventListener('click', toggleMenu);
    }

    if (backdrop) {
      backdrop.addEventListener('click', closeMenu);
    }

    if (navLinks) {
      var links = navLinks.querySelectorAll('a');
      links.forEach(function (link) {
        link.addEventListener('click', closeMenu);
      });
    }

    var navbar = document.querySelector('.navbar');
    if (navbar) {
      window.addEventListener(
        'scroll',
        function () {
          if (window.scrollY > 20) {
            navbar.classList.add('scrolled');
          } else {
            navbar.classList.remove('scrolled');
          }
        },
        { passive: true }
      );
    }

    var sections = document.querySelectorAll('section, .reveal');
    if ('IntersectionObserver' in window) {
      var scrollObserver = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              entry.target.classList.add('is-visible');
              if (entry.target.classList.contains('reveal')) {
                entry.target.classList.add('visible');
              }
              scrollObserver.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.1 }
      );

      sections.forEach(function (sec) {
        if (!sec.classList.contains('scroll-reveal') && !sec.classList.contains('reveal')) {
          sec.classList.add('scroll-reveal');
        }
        scrollObserver.observe(sec);
      });
    } else {
      sections.forEach(function (sec) {
        sec.classList.add('is-visible');
        if (sec.classList.contains('reveal')) {
          sec.classList.add('visible');
        }
      });
    }
  }

  function onReady() {
    initSiteUI();
    ensureOverlay();
    handleInitialEntry();
  }

  document.addEventListener('click', handleDocumentClick);

  window.addEventListener('pageshow', function (e) {
    closeMenu();
    document.documentElement.classList.remove('zl-entering');

    if (e.persisted) {
      // Restored from browser bfcache (Back / Forward)
      clearTimers();
      isNavigating = false;
      consumeStoredOrigin();

      var overlay = ensureOverlay();
      if (
        overlay &&
        (overlay.classList.contains('is-covered') || overlay.classList.contains('is-visible'))
      ) {
        playRevealFromCovered(lastOriginXPct, lastOriginYPct);
      } else {
        resetOverlayImmediate();
      }
      return;
    }

    if (!hasHandledInitialEntry && document.readyState !== 'loading') {
      handleInitialEntry();
    }
  });

  window.addEventListener('pagehide', function (e) {
    clearTimers();
    isNavigating = false;
    closeMenu();
    document.documentElement.classList.remove('zl-entering');

    if (!e.persisted) {
      resetOverlayImmediate();
    }
  });

  window.addEventListener('popstate', function () {
    closeMenu();
    if (
      isNavigating ||
      (overlayEl && overlayEl.classList.contains('is-visible')) ||
      document.documentElement.classList.contains('zl-entering')
    ) {
      resetOverlayImmediate();
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onReady);
  } else {
    onReady();
  }
})();
