/* ClearLove 模块调度：DOMContentLoaded/ready 时运行所有已注册 init */
(function () {
  'use strict';

  var CLV = (window.CLV = window.CLV || {});
  if (CLV.__mainLoaded) return;
  CLV.__mainLoaded = true;
  CLV.__modularLoaded = true;

  var ran = false;

  function run() {
    if (ran) return;
    ran = true;
    var list = CLV._inits || [];
    for (var i = 0; i < list.length; i++) {
      try {
        if (typeof list[i].fn === 'function') list[i].fn();
      } catch (e) {
        if (window.console && console.error) console.error('[CLV] init failed: ' + list[i].name, e);
      }
    }
    CLV.__initDone = true;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', run, { once: true });
  } else {
    run();
  }
})();
