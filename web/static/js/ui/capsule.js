/* ClearLove 胶囊导航：滑块定位、跨页滑动与 reduced-motion 立即导航 */
(function () {
  'use strict';

  var CLV = (window.CLV = window.CLV || {});
  CLV.ui = CLV.ui || {};
  if (CLV.ui.capsule) return;

  function initCapsule() {
    var wrap = document.querySelector('.capsule-wrap');
    var nav = document.querySelector('.capsule-nav');
    if (!nav || !wrap) return;
    var ind = nav.querySelector('.capsule-indicator');
    var items = Array.prototype.slice.call(nav.querySelectorAll('.capsule-item'));
    var active = nav.querySelector('.capsule-item.is-active');
    if (!ind || !items.length) return;
    var activeIdx = active ? items.indexOf(active) : -1;
    var reduce = !!(CLV.motion && typeof CLV.motion.ok === 'function' && !CLV.motion.ok());

    function place(node, animate) {
      if (!node) return;
      ind.style.transition = animate ? '' : 'none';
      ind.style.transform = 'translate3d(' + node.offsetLeft + 'px, 0, 0)';
      ind.style.width = node.offsetWidth + 'px';
      if (!animate) {
        void ind.offsetWidth;
        ind.style.transition = '';
      }
    }

    var from = -1;
    try { from = parseInt(sessionStorage.getItem('clvCapsuleIdx'), 10); } catch (e) { }
    if (activeIdx < 0) {
      ind.style.opacity = '0';
    } else if (!reduce && from >= 0 && from < items.length && from !== activeIdx) {
      active.style.color = 'var(--clv-muted)';
      place(items[from], false);
      ind.style.opacity = '1';
      requestAnimationFrame(function () {
        requestAnimationFrame(function () { place(items[activeIdx], true); });
      });
      setTimeout(function () { active.style.color = ''; }, 180);
      try { sessionStorage.setItem('clvCapsuleIdx', String(activeIdx)); } catch (e) { }
    } else {
      place(items[activeIdx], false);
      ind.style.opacity = '1';
      try { sessionStorage.setItem('clvCapsuleIdx', String(activeIdx)); } catch (e) { }
    }

    function fit() {
      var overflow = nav.scrollWidth > nav.clientWidth + 1;
      wrap.classList.toggle('is-scrollable', overflow);
      if (overflow && active) {
        var nr = nav.getBoundingClientRect(), ar = active.getBoundingClientRect();
        var delta = (ar.left - nr.left) - (nav.clientWidth - ar.width) / 2;
        if (Math.abs(delta) >= 1) nav.scrollLeft += delta;
      }
      if (activeIdx >= 0) place(items[activeIdx], false);
    }
    fit();
    var timer;
    window.addEventListener('resize', function () {
      clearTimeout(timer);
      timer = setTimeout(fit, 120);
    });

    var going = false;
    window.addEventListener('pageshow', function (event) {
      if (!event.persisted) return;
      going = false;
      if (leaving) leaving.cancel();
      place(active, false);
    });
    var leaving;
    nav.addEventListener('click', function (e) {
      if (going) return;
      var a = e.target && e.target.closest ? e.target.closest('.capsule-item') : null;
      if (!a || a.classList.contains('is-active')) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      var idx = items.indexOf(a);
      if (idx < 0) return;
      e.preventDefault();
      going = true;
      var reduceNow = !!(CLV.motion && typeof CLV.motion.ok === 'function' && !CLV.motion.ok());
      if (!reduceNow && (a.pathname === '/music' || location.pathname === '/music')) {
        var main = document.getElementById('main-content');
        if (main && main.animate) leaving = main.animate([{opacity:1}, {opacity:0.2, transform:'translateY(-5px)'}], {duration:180, fill:'forwards'});
      }
      place(items[idx], !reduceNow);
      try { sessionStorage.setItem('clvCapsuleIdx', String(idx)); } catch (err) { }
      if (reduceNow) {
        window.location.href = a.href;
        return;
      }
      setTimeout(function () { window.location.href = a.href; }, 180);
    }, { passive: false });
  }

  CLV.ui.capsule = { init: initCapsule };
  CLV.registerInit('initCapsule', initCapsule);
})();

// Direct visits use the parent link rendered by the server. For a drill-down
// from a known list, restore that exact history entry and its scroll position.
(function () {
  const link = document.querySelector('.nav-return');
  if (!link || !window.navigation || !navigation.currentEntry) return;
  const previous = navigation.entries()[navigation.currentEntry.index - 1];
  if (!previous || !previous.url) return;
  const from = new URL(previous.url);
  if (from.origin !== location.origin || from.pathname === location.pathname) return;
  const page = document.body.dataset.page;
  const list = /^(?:\/|\/(?:user|search|favorites|tasks|messages|food|about|schools|manual|music|chat)|\/topic\/[^/]+|\/u\/\d+|\/post\/\d+)$/;
  const contextual = ['pg_detail','pg_profile','pg_compose','pg_music','pg_search','pg_terms','pg_privacy','pg_child_privacy','pg_manual','pg_schools','pg_poll','pg_about'];
  if (!list.test(from.pathname) || (link.pathname !== from.pathname && !contextual.includes(page))) return;
  link.href = from.href;
  link.addEventListener('click', function (event) {
    if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (navigation.entries()[navigation.currentEntry.index - 1]?.key !== previous.key) return;
    event.preventDefault();
    history.back();
  });
})();
