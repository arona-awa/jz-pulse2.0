/* ClearLove 前台通用：开屏、公告、App 推荐、安装向导、注册验证码与 PWA 通知 */
(function () {
  'use strict';

  var CLV = (window.CLV = window.CLV || {});
  CLV.pages = CLV.pages || {};
  if (CLV.pages.misc) return;

  function initSplash() {
    var splash = document.getElementById('site-splash');
    if (!splash) return;
    if (document.documentElement.classList.contains('splash-skip')) {
      splash.remove();
      return;
    }
    document.body.classList.add('splash-on');
    try { sessionStorage.setItem('clv_splash_seen', '1'); } catch (e) { }
    var allowMotion = !CLV.motion || typeof CLV.motion.ok !== 'function' || CLV.motion.ok();
    if (!allowMotion) {
      document.body.classList.remove('splash-on');
      if (splash.parentNode) splash.remove();
      return;
    }
    setTimeout(function () {
      splash.classList.add('is-hiding');
      document.body.classList.remove('splash-on');
      setTimeout(function () {
        if (splash.parentNode) splash.remove();
      }, 500);
    }, 1500);
  }

  window.dismissNotice = function () {
    var bar = document.getElementById('notice-bar');
    if (!bar) return;
    try {
      localStorage.setItem('clv_notice_' + bar.dataset.nid + '_' + new Date().toDateString(), '1');
    } catch (e) { }
    bar.remove();
  };

  function initAppRecommend() {
    var box = document.getElementById('app-recommend');
    if (!box) return;
    var key = 'clv_app_recommend_until';
    var until = 0;
    try { until = Number(localStorage.getItem(key)) || 0; } catch (e) { }
    if (until > Date.now()) return;
    box.hidden = false;
    var close = box.querySelector('[data-app-dismiss]');
    if (close) {
      close.addEventListener('click', function () {
        try { localStorage.setItem(key, String(Date.now() + 30 * 24 * 60 * 60 * 1000)); } catch (e) { }
        box.hidden = true;
      });
    }
  }

  function initNotice() {
    var bar = document.getElementById('notice-bar');
    if (!bar) return;
    var key = 'clv_notice_' + bar.dataset.nid + '_' + new Date().toDateString();
    var seen = false;
    try { seen = localStorage.getItem(key) === '1'; } catch (e) { }
    if (seen) bar.remove();
  }

  function initSendCode() {
    var password = document.querySelector('.auth-entry input[autocomplete="new-password"]');
    if (password && window.TextEncoder) {
      password.addEventListener('input', function () {
        password.setCustomValidity(new TextEncoder().encode(password.value).length > 72 ? window.CLV.tr('密码最多 72 字节，请缩短后重试') : '');
      });
    }
    var btn = document.getElementById('send-code');
    if (!btn) return;
    var feedback = document.createElement('div');
    feedback.className = 'code-feedback';
    feedback.setAttribute('role', 'status');
    btn.closest('label').after(feedback);
    function failed(message) {
      feedback.textContent = message;
      btn.disabled = false;
      btn.textContent = window.CLV.tr('发送验证码');
    }
    btn.addEventListener('click', function () {
      var emailInput = btn.form.elements.email;
      if (!emailInput || !emailInput.reportValidity()) return;
      var fd = new FormData();
      fd.append('email', emailInput.value);
      btn.disabled = true;
      btn.textContent = window.CLV.tr('发送中…');
      feedback.textContent = '';
      CLV.api('/api/register-code', { method: 'POST', body: fd }).then(function (r) {
        if (!r || !r.ok) {
          failed((r && r.msg) || window.CLV.tr('发送失败，请重试'));
          return;
        }
        feedback.textContent = window.CLV.tr('请查看收件箱或垃圾邮件，验证码 10 分钟内有效。已注册请直接登录。');
        if (document.activeElement === btn || document.activeElement === document.body) btn.form.elements.code.focus();
        var left = 60;
        btn.textContent = left + window.CLV.tr(' 秒后重发');
        var timer = setInterval(function () {
          left--;
          btn.textContent = left + window.CLV.tr(' 秒后重发');
          if (left <= 0) {
            clearInterval(timer);
            btn.disabled = false;
            btn.textContent = window.CLV.tr('发送验证码');
          }
        }, 1000);
      }).catch(function () { failed(window.CLV.tr("网络异常，请重试")); });
    });
  }

  function initInstall() {
    var form = document.getElementById('install-form');
    if (!form) return;
    var step = 1;
    var dots = form.querySelectorAll('.step-dot');
    var sections = form.querySelectorAll('.install-step');
    var prev = document.getElementById('install-prev');
    var next = document.getElementById('install-next');
    var submit = document.getElementById('install-submit');
    var errBox = document.getElementById('install-err');

    var mysqlFields = document.getElementById('mysql-fields');
    form.querySelectorAll('input[name=db_type]').forEach(function (radio) {
      radio.addEventListener('change', function () {
        mysqlFields.hidden = form.querySelector('input[name=db_type]:checked').value !== 'mysql';
      });
    });

    function render() {
      sections.forEach(function (s) { s.hidden = Number(s.dataset.step) !== step; });
      dots.forEach(function (d) { d.classList.toggle('active', Number(d.dataset.step) <= step); });
      prev.hidden = step === 1;
      next.hidden = step === 3;
      submit.classList.toggle('btn-primary', step === 3);
      submit.classList.toggle('btn-ghost', step !== 3);
      errBox.hidden = true;
    }

    function validate(s) {
      if (s === 1 && form.querySelector('input[name=db_type]:checked').value === 'mysql') {
        var need = ['mysql_host', 'mysql_port', 'mysql_name', 'mysql_user'];
        for (var i = 0; i < need.length; i++) {
          if (!form.querySelector('[name=' + need[i] + ']').value.trim()) {
            errBox.textContent = window.CLV.tr('请完整填写 MySQL 连接信息');
            errBox.hidden = false;
            return false;
          }
        }
      }
      if (s === 2 && !form.querySelector('[name=site_name]').value.trim()) {
        errBox.textContent = window.CLV.tr('请填写网站名称');
        errBox.hidden = false;
        return false;
      }
      return true;
    }

    next.addEventListener('click', function () {
      if (!validate(step)) return;
      step = Math.min(3, step + 1);
      render();
    });
    prev.addEventListener('click', function () {
      step = Math.max(1, step - 1);
      render();
    });

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (!validate(1)) { step = 1; render(); return; }
      if (!validate(2)) { step = 2; render(); return; }
      step = 3;
      render();
      var user = form.querySelector('[name=admin_user]').value.trim();
      var pass = form.querySelector('[name=admin_pass]').value;
      if (user.length < 3 || pass.length < 6) {
        errBox.textContent = window.CLV.tr('管理员用户名至少 3 位、密码至少 6 位');
        errBox.hidden = false;
        return;
      }
      submit.disabled = true;
      submit.textContent = window.CLV.tr('安装中...');
      fetch('/install', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Requested-With': 'XMLHttpRequest', 'X-CSRF-Token': CLV.csrf || '' },
        body: new URLSearchParams(new FormData(form)).toString()
      }).then(function (r) { return r.json(); }).then(function (r) {
        if (r && r.ok) { window.location.href = r.redirect || '/'; return; }
        errBox.textContent = (r && r.msg) || window.CLV.tr('安装失败，请检查填写内容');
        errBox.hidden = false;
        submit.disabled = false;
        submit.textContent = window.CLV.tr('完成安装');
      }).catch(function () {
        errBox.textContent = window.CLV.tr('网络异常，请稍后重试');
        errBox.hidden = false;
        submit.disabled = false;
        submit.textContent = window.CLV.tr('完成安装');
      });
    });
    render();
  }

  var eventCursor = 0, eventTimer = null;
  function stopEventPolling() {
    if (eventTimer) { clearTimeout(eventTimer); eventTimer = null; }
  }
  function startEventPolling() {
    if (eventTimer) return;
    CLV.api('/api/v1/events?latest=1').then(function (r) {
      if (r && r.ok) eventCursor = r.cursor || 0;
      var tick = function () {
        if (localStorage.getItem('clv_notify') !== '1' || Notification.permission !== 'granted') {
          stopEventPolling();
          return;
        }
        CLV.api('/api/v1/events?after=' + eventCursor + '&limit=20').then(function (res) {
          if (!res || !res.ok) return;
          (res.events || []).forEach(function (ev) {
            if (!ev || !ev.id) return;
            eventCursor = Math.max(eventCursor, ev.id);
            if (localStorage.getItem('clv_notify') !== '1' || Notification.permission !== 'granted') return;
            var title = { comment: window.CLV.tr('新评论'), mention: window.CLV.tr('有人提到了你'), message: window.CLV.tr('新私信'), like: window.CLV.tr('新点赞'), tip: window.CLV.tr('收到投币'), post: window.CLV.tr('新帖子') }[ev.type] || window.CLV.tr('新消息');
            var body = (ev.actor ? ev.actor + '：' : '') + (ev.excerpt || '');
            try {
              var n = new Notification(title, { body: body, icon: '/static/favicon-192x192.png', tag: 'clv-' + ev.id });
              n.onclick = function () {
                window.focus();
                var url = ev.type === 'message' ? '/messages' : (ev.post_id ? '/post/' + ev.post_id : '/');
                window.location.href = url;
              };
            } catch (e) { }
          });
          if (res.cursor) eventCursor = Math.max(eventCursor, res.cursor);
        });
        eventTimer = setTimeout(tick, 60000);
      };
      tick();
    });
  }

  function initPWA() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(function () { });
    }
    var btn = document.getElementById('notify-enable');
    var status = document.getElementById('notify-status');
    if (!btn || !('Notification' in window) || !window.CLV.userID) return;
    function render() {
      if (!status) return;
      if (localStorage.getItem('clv_notify') === '1' && Notification.permission === 'granted') {
        status.textContent = window.CLV.tr('浏览器通知已开启（页面打开时生效）');
        btn.textContent = window.CLV.tr('关闭浏览器通知');
      } else {
        status.textContent = window.CLV.tr('开启后，新评论、@提醒和私信会通过系统通知提示');
        btn.textContent = window.CLV.tr('开启浏览器通知');
      }
    }
    btn.addEventListener('click', function () {
      if (localStorage.getItem('clv_notify') === '1') {
        localStorage.removeItem('clv_notify');
        stopEventPolling();
        render();
        return;
      }
      Notification.requestPermission().then(function (p) {
        if (p === 'granted') {
          localStorage.setItem('clv_notify', '1');
          startEventPolling();
        }
        render();
      });
    });
    if (localStorage.getItem('clv_notify') === '1' && Notification.permission === 'granted') startEventPolling();
    render();
  }

  CLV.pages.misc = {
    initSplash: initSplash,
    initAppRecommend: initAppRecommend,
    initNotice: initNotice,
    initSendCode: initSendCode,
    initInstall: initInstall,
    initPWA: initPWA
  };
  CLV.registerInit('initSplash', initSplash);
  CLV.registerInit('initAppRecommend', initAppRecommend);
  CLV.registerInit('initNotice', initNotice);
  CLV.registerInit('initSendCode', initSendCode);
  CLV.registerInit('initInstall', initInstall);
  CLV.registerInit('initPWA', initPWA);
})();

(function () {
  function openSection() {
    const section = document.getElementById(location.hash.slice(1));
    if (section && section.matches('details.hub-fold')) {
      section.open = true;
      section.scrollIntoView({block:'start'});
    }
  }
  window.addEventListener('hashchange', openSection);
  document.querySelectorAll('a[href="#settings"]').forEach(link => {
    link.addEventListener('click', () => {
      if (location.hash === '#settings') openSection();
    });
  });
  openSection();
})();

var guestLang = document.querySelector('.hub-side > .language-picker #pref-lang');
if (guestLang) guestLang.onchange = function () {
  document.cookie = 'clv_lang=' + guestLang.value + '; Max-Age=31536000; Path=/; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '');
  location.reload();
};
