/* ClearLove 主题同步：auto 跟随系统变化并通知玻璃主题插件 */
(function () {
  'use strict';

  var CLV = (window.CLV = window.CLV || {});
  if (CLV.theme) return;

  var mql = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function syncThemeAttrs() {
    var root = document.documentElement;
    var t = root.getAttribute('data-clv-theme') || 'dark';
    var dark = t === 'dark' || (t === 'auto' && !!(mql && mql.matches));
    root.setAttribute('data-clv-cz-mode', dark ? 'dark' : 'light');
  }

  function initTheme() {
    syncThemeAttrs();
  }

  if (mql) {
    if (typeof mql.addEventListener === 'function') mql.addEventListener('change', syncThemeAttrs);
    else if (typeof mql.addListener === 'function') mql.addListener(syncThemeAttrs);
  }

  CLV.theme = {
    syncThemeAttrs: syncThemeAttrs,
    initTheme: initTheme,
    media: mql
  };
  CLV.syncThemeAttrs = syncThemeAttrs;

  CLV.registerInit('initTheme', initTheme);
  syncThemeAttrs();
})();
