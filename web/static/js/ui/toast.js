/* ClearLove 非阻塞提示：可访问区域、队列、上限、自动消失与点击关闭 */
(function () {
  'use strict';

  var CLV = (window.CLV = window.CLV || {});
  CLV.ui = CLV.ui || {};
  if (CLV.ui.toast) return;

  var MAX_VISIBLE = 3;
  var DURATION = 4200;
  var LEAVE_MS = 180;
  var queue = [];
  var active = [];
  var region = null;

  function ensureRegion() {
    if (region && region.parentNode) return region;
    region = document.createElement('div');
    region.className = 'toast-region';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    region.setAttribute('aria-atomic', 'false');
    (document.body || document.documentElement).appendChild(region);
    return region;
  }

  function removeNode(node) {
    if (node && node.parentNode) node.parentNode.removeChild(node);
  }

  function dismissNode(node) {
    if (!node || node.__clvLeaving) return;
    node.__clvLeaving = true;
    if (node.__clvTimer) {
      clearTimeout(node.__clvTimer);
      node.__clvTimer = null;
    }
    var idx = active.indexOf(node);
    if (idx >= 0) active.splice(idx, 1);
    node.classList.add('is-leaving');
    var reduce = CLV.motion && typeof CLV.motion.ok === 'function' && !CLV.motion.ok();
    setTimeout(function () {
      removeNode(node);
      drain();
    }, reduce ? 0 : LEAVE_MS);
  }

  function createToast(item) {
    var node = document.createElement('div');
    node.className = 'toast';
    node.setAttribute('role', 'status');
    node.textContent = item.text;
    node.addEventListener('click', function () { dismissNode(node); });
    ensureRegion().appendChild(node);
    active.push(node);
    node.__clvTimer = setTimeout(function () { dismissNode(node); }, item.duration || DURATION);
  }

  function drain() {
    ensureRegion();
    while (active.length < MAX_VISIBLE && queue.length) createToast(queue.shift());
  }

  function toast(msg, opts) {
    if (msg === undefined || msg === null || msg === '') return null;
    opts = opts || {};
    if (queue.length >= 20) queue.shift();
    queue.push({ text: String(msg), duration: Number(opts.duration) || DURATION });
    drain();
    return true;
  }

  toast.dismissAll = function () {
    var nodes = active.slice();
    for (var i = 0; i < nodes.length; i++) dismissNode(nodes[i]);
    queue.length = 0;
  };

  CLV.ui.toast = toast;
  CLV.toast = toast;
})();
