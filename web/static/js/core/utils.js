/* ClearLove 前端核心工具：CLV 命名空间、DOM 辅助、指纹与格式化 */
(function () {
  'use strict';

  var CLV = (window.CLV = window.CLV || {});
  CLV.tr = function (text) {
    var key = text.trim();
    if (!CLV.messages || !Object.prototype.hasOwnProperty.call(CLV.messages, key)) return text;
    return text.replace(key, function () { return CLV.messages[key]; });
  };
  if (CLV.core && CLV.core.el) return;

  var metaCsrf = document.querySelector('meta[name=csrf]');
  var metaVersion = document.querySelector('meta[name="clv-version"]');
  var CSRF = (metaCsrf && metaCsrf.content) || CLV.csrf || '';
  var VERSION = (metaVersion && metaVersion.content) || CLV.version || '';

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }

  function qs(sel, root) {
    return (root || document).querySelector(sel);
  }

  function qsa(sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  }

  function svgIcon(path, size) {
    var s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="' + (size || 16) +
      '" height="' + (size || 16) + '" fill="none" stroke="currentColor" stroke-width="2">' + path + '</svg>';
    var span = document.createElement('span');
    span.innerHTML = s;
    return span.firstChild;
  }

  function avatarEl(name, url, extraClass) {
    var klass = 'avatar' + (extraClass ? ' ' + extraClass : '');
    if (url) {
      var img = el('img', klass);
      img.src = url;
      img.alt = name || '';
      img.loading = 'lazy';
      img.decoding = 'async';
      return img;
    }
    return el('span', klass, (name || '匿')[0]);
  }

  var ICONS = {
    heart: '<path d="M12 21s-8-5.2-8-10.4C4 7 6.2 5 8.8 5c1.6 0 2.7.8 3.2 1.7C12.5 5.8 13.6 5 15.2 5 17.8 5 20 7 20 10.6 20 15.8 12 21 12 21z"/>',
    comment: '<path d="M21 12a8 8 0 1 1-3.2-6.4L21 4l-1 4.4c.6 1.1 1 2.3 1 3.6z"/>'
  };

  var _fp = null;
  function fingerprint() {
    if (_fp) return _fp;
    try {
      var parts = [
        navigator.userAgent, navigator.language, screen.width + 'x' + screen.height,
        screen.colorDepth, new Date().getTimezoneOffset()
      ];
      var c = document.createElement('canvas');
      c.width = 200; c.height = 40;
      var ctx = c.getContext('2d');
      ctx.textBaseline = 'top';
      ctx.font = '14px Arial';
      ctx.fillStyle = '#f60';
      ctx.fillRect(0, 0, 100, 20);
      ctx.fillStyle = '#069';
      ctx.fillText('ClearLove', 2, 15);
      parts.push(c.toDataURL());
      var str = parts.join('|'), h = 5381;
      for (var i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
      _fp = 'fp' + (h >>> 0).toString(16);
    } catch (e) {
      _fp = 'fp' + Math.random().toString(16).slice(2);
    }
    return _fp;
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function formatTime(raw, options) {
    if (!raw) return '';
    var d = new Date(raw);
    if (isNaN(d.getTime())) return String(raw);
    var hm = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    if (options && options.sameDay) {
      var now = new Date();
      var sameDay = d.getFullYear() === now.getFullYear() &&
        d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
      return sameDay ? hm : pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + hm;
    }
    return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + hm;
  }

  function timeText(raw) {
    return formatTime(raw);
  }

  CLV.core = {
    el: el,
    qs: qs,
    qsa: qsa,
    svgIcon: svgIcon,
    avatarEl: avatarEl,
    fingerprint: fingerprint,
    formatTime: formatTime,
    timeText: timeText,
    pad2: pad2,
    icons: ICONS
  };

  CLV.el = el;
  CLV.fingerprint = fingerprint;
  CLV.version = VERSION;
  CLV.csrf = CSRF;
  CLV.userID = CLV.userID || 0;
  CLV.coinBalance = CLV.coinBalance || 0;
  CLV.tippedAuthors = CLV.tippedAuthors || [];
  CLV.hooks = CLV.hooks || {};
  CLV.hooks.cardHtml = CLV.hooks.cardHtml || [];
  CLV.hooks.cardEl = CLV.hooks.cardEl || [];
  CLV.hooks.afterRender = CLV.hooks.afterRender || [];
  CLV._inits = CLV._inits || [];

  if (typeof CLV.registerInit !== 'function') {
    CLV.registerInit = function (name, fn) {
      var list = CLV._inits || (CLV._inits = []);
      for (var i = 0; i < list.length; i++) {
        if (list[i].name === name) return;
      }
      list.push({ name: name, fn: fn });
    };
  }
})();
