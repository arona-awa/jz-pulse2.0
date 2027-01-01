/* ClearLove 弹层基础：焦点陷阱、Esc、焦点恢复、inert 背景与引用计数滚动锁 */
(function () {
  'use strict';

  var CLV = (window.CLV = window.CLV || {});
  CLV.ui = CLV.ui || {};
  if (CLV.modal) return;

  var FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), ' +
    'select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  var EXIT_MS = 140;
  var EXIT_FALLBACK_MS = EXIT_MS + 60;
  var stack = [];
  var locks = Object.create(null);

  function findRecord(modal) {
    for (var i = 0; i < stack.length; i++) {
      if (stack[i].modal === modal) return stack[i];
    }
    return null;
  }

  function prefersReduced() {
    if (CLV.motion && typeof CLV.motion.ok === 'function') return !CLV.motion.ok();
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function exitTargets(modal) {
    var out = [];
    if (modal.classList && modal.classList.contains('avatar-modal')) out.push(modal);
    var selectors = ['.modal-mask', '.modal-box', '.avatar-dialog', '.tip-backdrop', '.tip-sheet', '.scan-mask', '.scan-card'];
    for (var i = 0; i < selectors.length; i++) {
      var nodes = modal.querySelectorAll(selectors[i]);
      for (var j = 0; j < nodes.length; j++) {
        if (out.indexOf(nodes[j]) < 0) out.push(nodes[j]);
      }
    }
    return out;
  }

  function clearExit(record) {
    if (!record) return;
    if (record.exitTimer) {
      clearTimeout(record.exitTimer);
      record.exitTimer = null;
    }
    if (record.exitCleanup) {
      record.exitCleanup();
      record.exitCleanup = null;
    }
  }

  function lockScroll(bodyClass) {
    bodyClass = bodyClass || 'modal-open';
    locks[bodyClass] = (locks[bodyClass] || 0) + 1;
    if (document.body) document.body.classList.add(bodyClass);
  }

  function unlockScroll(bodyClass) {
    bodyClass = bodyClass || 'modal-open';
    if (!locks[bodyClass]) return;
    locks[bodyClass]--;
    if (locks[bodyClass] <= 0) {
      delete locks[bodyClass];
      if (document.body) document.body.classList.remove(bodyClass);
    }
  }

  function focusables(root) {
    if (!root) return [];
    var nodes = root.querySelectorAll(FOCUSABLE);
    var out = [];
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      if (node.disabled || node.hidden) continue;
      if (node.closest && node.closest('[hidden]')) continue;
      if (node.getAttribute('aria-hidden') === 'true') continue;
      if (node.getClientRects && node.getClientRects().length === 0) continue;
      out.push(node);
    }
    return out;
  }

  function trapFocus(root, ev) {
    var items = focusables(root);
    if (!items.length) {
      ev.preventDefault();
      return;
    }
    var first = items[0];
    var last = items[items.length - 1];
    var active = document.activeElement;
    if (!root.contains(active)) {
      ev.preventDefault();
      (ev.shiftKey ? last : first).focus();
      return;
    }
    if (ev.shiftKey && active === first) {
      ev.preventDefault();
      last.focus();
    } else if (!ev.shiftKey && active === last) {
      ev.preventDefault();
      first.focus();
    }
  }

  function restoreFocus(trigger) {
    if (!trigger || !document.contains(trigger)) return;
    if (trigger.disabled || (trigger.getClientRects && trigger.getClientRects().length === 0)) return;
    try { trigger.focus({ preventScroll: true }); }
    catch (e) { try { trigger.focus(); } catch (e2) { } }
  }

  function clearInert(record) {
    if (!record || !record.inerted) return;
    for (var i = 0; i < record.inerted.length; i++) {
      var item = record.inerted[i];
      if (!item.el) continue;
      if (item.had) item.el.setAttribute('inert', '');
      else item.el.removeAttribute('inert');
    }
    record.inerted = [];
  }

  function applyTopInert() {
    for (var i = 0; i < stack.length; i++) clearInert(stack[i]);
    if (!stack.length) return;
    var top = stack[stack.length - 1];
    var modal = top.modal;
    var saved = [];
    var node = modal;
    while (node && node.parentElement && node.parentElement !== document.documentElement) {
      var parent = node.parentElement;
      var children = parent.children;
      for (var j = 0; j < children.length; j++) {
        var child = children[j];
        if (child === node || child.tagName === 'SCRIPT') continue;
        if (child.classList && child.classList.contains('toast-region')) continue;
        if (child.contains(modal) || modal.contains(child)) continue;
        saved.push({ el: child, had: child.hasAttribute('inert') });
        child.setAttribute('inert', '');
      }
      node = parent;
    }
    top.inerted = saved;
  }

  function initialTarget(record) {
    var target = record.options.initialFocus;
    if (typeof target === 'function') target = target(record.modal);
    if (typeof target === 'string') target = record.modal.querySelector(target);
    if (!target) {
      var items = focusables(record.modal);
      target = items[0] || record.modal.querySelector('[role="dialog"]') || record.modal;
    }
    return target;
  }

  function isFocusableTarget(target) {
    if (!target) return false;
    return /^(A|BUTTON|INPUT|SELECT|TEXTAREA|IFRAME|SUMMARY)$/.test(target.tagName || '') ||
      target.hasAttribute('tabindex') || !!target.isContentEditable;
  }

  function focusInitial(record) {
    if (!record || !findRecord(record.modal)) return;
    var target = initialTarget(record);
    if (!target) return;
    if (!isFocusableTarget(target)) target.setAttribute('tabindex', '-1');
    var focus = function () {
      if (!findRecord(record.modal)) return;
      try { target.focus({ preventScroll: true }); }
      catch (e) { try { target.focus(); } catch (e2) { } }
    };
    var delay = Math.max(0, Number(record.options.delay) || 0);
    if (delay) setTimeout(focus, delay);
    else if (window.requestAnimationFrame) requestAnimationFrame(focus);
    else setTimeout(focus, 0);
  }

  function finishClose(record, modal) {
    if (!record || !findRecord(modal)) return;
    clearExit(record);
    record.closing = false;
    modal.hidden = true;
    modal.classList.remove('is-closing');
    var idx = stack.indexOf(record);
    if (idx < 0) return;
    var wasTop = idx === stack.length - 1;
    stack.splice(idx, 1);
    clearInert(record);
    unlockScroll(record.bodyClass);
    applyTopInert();
    if (wasTop) {
      if (stack.length) focusInitial(stack[stack.length - 1]);
      else restoreFocus(record.trigger);
    }
    if (typeof record.options.onClosed === 'function') {
      try { record.options.onClosed(modal); } catch (e) { }
    }
  }

  function beginExit(record, modal) {
    record.closing = true;
    var targets = exitTargets(modal);
    var done = false;
    function finish() {
      if (done) return;
      done = true;
      finishClose(record, modal);
    }
    function onEnd(ev) {
      if (ev.target !== this) return;
      finish();
    }
    for (var i = 0; i < targets.length; i++) targets[i].addEventListener('transitionend', onEnd);
    record.exitCleanup = function () {
      for (var j = 0; j < targets.length; j++) targets[j].removeEventListener('transitionend', onEnd);
    };
    record.exitTimer = setTimeout(finish, EXIT_FALLBACK_MS);
    modal.classList.add('is-closing');
  }

  function open(modal, options) {
    if (!modal) return false;
    var existing = findRecord(modal);
    if (existing) {
      if (existing.closing) {
        clearExit(existing);
        existing.closing = false;
        modal.classList.remove('is-closing');
      }
      return true;
    }
    options = options || {};
    var active = document.activeElement;
    var record = {
      modal: modal,
      options: options,
      trigger: active && active !== document.body ? active : null,
      bodyClass: options.bodyClass || 'modal-open',
      inerted: []
    };
    modal.hidden = false;
    modal.classList.remove('is-closing');
    stack.push(record);
    lockScroll(record.bodyClass);
    applyTopInert();
    if (typeof options.onOpen === 'function') {
      try { options.onOpen(modal); } catch (e) { }
    }
    focusInitial(record);
    return true;
  }

  function requestClose(record) {
    if (!record || record.closing) return;
    if (typeof record.options.canClose === 'function' && !record.options.canClose(record.modal)) return;
    if (typeof record.options.onRequestClose === 'function') {
      try { record.options.onRequestClose(record.modal); } catch (e) { }
      return;
    }
    close(record.modal);
  }

  function close(modal, options) {
    if (!modal) return false;
    var idx = -1;
    for (var i = 0; i < stack.length; i++) {
      if (stack[i].modal === modal) { idx = i; break; }
    }
    if (idx < 0) {
      modal.hidden = true;
      modal.classList.remove('is-closing');
      return false;
    }
    var record = stack[idx];
    if (record.closing) return false;
    options = options || {};
    if (!options.force && typeof record.options.canClose === 'function' && !record.options.canClose(modal)) return false;

    var noExit = options.disableExit || record.options.disableExit || prefersReduced();
    if (!noExit) {
      beginExit(record, modal);
      return true;
    }
    finishClose(record, modal);
    return true;
  }

  function bind(modal, options) {
    if (!modal) return null;
    options = options || {};
    return {
      open: function (openOpts) {
        var merged = {};
        for (var k in options) {
          if (Object.prototype.hasOwnProperty.call(options, k)) merged[k] = options[k];
        }
        openOpts = openOpts || {};
        for (var j in openOpts) {
          if (Object.prototype.hasOwnProperty.call(openOpts, j)) merged[j] = openOpts[j];
        }
        return open(modal, merged);
      },
      close: function (closeOpts) { return close(modal, closeOpts); },
      isOpen: function () { return !modal.hidden; }
    };
  }

  document.addEventListener('keydown', function (ev) {
    if (!stack.length) return;
    var top = stack[stack.length - 1];
    if (ev.key === 'Escape' || ev.key === 'Esc') {
      if (ev.defaultPrevented) return;
      ev.preventDefault();
      requestClose(top);
      return;
    }
    if (ev.key === 'Tab') trapFocus(top.modal, ev);
  });

  CLV.modal = {
    open: open,
    close: close,
    bind: bind,
    lockScroll: lockScroll,
    unlockScroll: unlockScroll,
    trapFocus: trapFocus,
    restoreFocus: restoreFocus,
    focusables: focusables
  };
  CLV.ui.modal = CLV.modal;
})();
