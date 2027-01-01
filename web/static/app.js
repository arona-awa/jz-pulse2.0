/* ClearLove 兼容入口：仅按顺序加载模块；新的模板直接引用模块，不需要本文件 */
(function () {
  'use strict';

  var CLV = (window.CLV = window.CLV || {});
  if (CLV.__modularLoaded) return;

  var version = CLV.version || ((document.querySelector('meta[name="clv-version"]') || {}).content || '');
  var files = [
    'core/utils.js', 'core/api.js', 'core/theme.js', 'core/motion.js',
    'ui/toast.js', 'ui/modal.js', 'ui/actions.js', 'ui/tip.js', 'ui/capsule.js',
    'pages/feed.js', 'pages/post.js', 'pages/compose.js', 'pages/profile.js',
    'pages/settings.js', 'pages/food.js', 'pages/admin.js', 'pages/misc.js',
    'main.js'
  ];
  var index = 0;

  function next() {
    if (CLV.__modularLoaded) return;
    if (index >= files.length) return;
    var s = document.createElement('script');
    s.src = '/static/js/' + files[index++] + '?v=' + encodeURIComponent(version);
    s.async = false;
    s.onload = next;
    s.onerror = next;
    (document.head || document.documentElement).appendChild(s);
  }

  next();
})();
