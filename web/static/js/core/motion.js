/* ClearLove 动效偏好与 reveal：实时 reduced-motion、html.clv-motion 门控与 IntersectionObserver 渐进显示 */
(function () {
  'use strict';

  var CLV = (window.CLV = window.CLV || {});
  if (CLV.motion) return;

  var mql = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var observer = null;
  var rootEl = document.documentElement;

  function ok() {
    return rootEl.dataset.motion !== 'reduce' && !(mql && mql.matches);
  }

  function supportsObserver() {
    return 'IntersectionObserver' in window;
  }

  function onChange(fn, immediate) {
    if (typeof fn !== 'function') return function () {};
    var handler = function () { fn(ok()); };
    if (mql) {
      if (typeof mql.addEventListener === 'function') mql.addEventListener('change', handler);
      else if (typeof mql.addListener === 'function') mql.addListener(handler);
    }
    if (immediate) handler();
    return function () {
      if (!mql) return;
      if (typeof mql.removeEventListener === 'function') mql.removeEventListener('change', handler);
      else if (typeof mql.removeListener === 'function') mql.removeListener(handler);
    };
  }

  function markVisible(node) {
    if (!node) return;
    node.classList.add('is-visible');
    if (observer) observer.unobserve(node);
  }

  function revealAll() {
    var nodes = document.querySelectorAll('.reveal');
    for (var i = 0; i < nodes.length; i++) markVisible(nodes[i]);
  }

  function inViewport(node) {
    if (!node || typeof node.getBoundingClientRect !== 'function') return true;
    var rect = node.getBoundingClientRect();
    var h = window.innerHeight || document.documentElement.clientHeight || 0;
    return rect.top < h && rect.bottom > 0;
  }

  function disableReveal() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    rootEl.classList.remove('clv-motion');
    revealAll();
  }

  function enableReveal() {
    if (!ok() || !supportsObserver()) {
      disableReveal();
      return;
    }
    rootEl.classList.add('clv-motion');
    reveal();
  }

  function reveal(scopeRoot) {
    var scope = scopeRoot && scopeRoot.querySelectorAll ? scopeRoot : document;
    var nodes = scope.querySelectorAll('.reveal:not(.is-visible):not(.is-revealed)');
    if (!nodes.length) return;
    if (!ok() || !supportsObserver()) {
      for (var i = 0; i < nodes.length; i++) nodes[i].classList.add('is-visible');
      return;
    }
    if (!observer) {
      observer = new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) {
          if (entries[i].isIntersecting) markVisible(entries[i].target);
        }
      }, { rootMargin: '0px 0px -8% 0px', threshold: 0.05 });
    }
    for (var j = 0; j < nodes.length; j++) {
      if (inViewport(nodes[j])) {
        nodes[j].classList.add('is-visible');
      } else {
        observer.observe(nodes[j]);
      }
    }
  }

  function initMotion() {
    enableReveal();
  }

  onChange(function (allow) {
    if (!allow) disableReveal();
    else enableReveal();
  });

  CLV.motion = {
    ok: ok,
    onChange: onChange,
    reveal: reveal,
    initMotion: initMotion,
    media: mql
  };

  CLV.registerInit('initMotion', initMotion);
})();
