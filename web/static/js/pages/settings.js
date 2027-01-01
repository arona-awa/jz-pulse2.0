/* ClearLove 偏好设置：主题/列数/字号/语言/背景图与 aria-pressed 同步 */
(function () {
  'use strict';

  var CLV = (window.CLV = window.CLV || {});
  CLV.pages = CLV.pages || {};
  if (CLV.pages.settings) return;

  function initPrefs() {
    var openBtn = document.getElementById('prefs-open');
    var modal = document.getElementById('prefs-modal');
    var page = document.getElementById('prefs-page');
    if (!modal && !page) return;
    var scope = page || modal;
    var root = document.documentElement;
    var closeBtn = document.getElementById('prefs-close');
    var font = document.getElementById('prefs-font');
    var fontVal = document.getElementById('prefs-font-value');
    var emailPost = document.getElementById('pref-email-post');
    var emailComment = document.getElementById('pref-email-comment');
    var langSel = document.getElementById('pref-lang');
    var status = document.getElementById('prefs-status');
    var timer = null, fontRaf = 0, pendingSize = 0;

    var modalCtrl = modal && CLV.modal ? CLV.modal.bind(modal, {
      initialFocus: closeBtn || scope.querySelector('.prefs-options button'),
      onRequestClose: function () { close(); }
    }) : null;

    function curTheme() { return root.getAttribute('data-clv-theme') || 'dark'; }
    function curCols() { return root.getAttribute('data-clv-cols') || '1'; }
    function curFont() {
      if (font && font.value) return parseInt(font.value, 10) || 100;
      var z = getComputedStyle(root).getPropertyValue('--clv-font-scale').trim();
      return parseInt(z, 10) || 100;
    }
    function setStatus(t) { if (status) status.textContent = t; }

    function mark() {
      var groups = scope.querySelectorAll('.prefs-options');
      for (var i = 0; i < groups.length; i++) {
        var g = groups[i];
        var name = g.getAttribute('data-group');
        var want = name === 'theme' ? curTheme() : curCols();
        var btns = g.querySelectorAll('button');
        for (var j = 0; j < btns.length; j++) {
          var on = btns[j].getAttribute('data-value') === want;
          btns[j].classList.toggle('active', on);
          btns[j].setAttribute('aria-pressed', on ? 'true' : 'false');
        }
      }
      if (font) font.value = String(curFont());
      if (fontVal) fontVal.textContent = curFont() + '%';
    }

    function apply(theme, cols, size) {
      root.setAttribute('data-clv-theme', theme);
      root.setAttribute('data-clv-cols', cols);
      root.style.setProperty('--clv-font-scale', size + '%');
      if (fontVal) fontVal.textContent = size + '%';
      if (CLV.theme && typeof CLV.theme.syncThemeAttrs === 'function') CLV.theme.syncThemeAttrs();
    }

    function persist() {
      clearTimeout(timer);
      timer = setTimeout(function () {
        setStatus('保存中…');
        CLV.api('/api/prefs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            theme: curTheme(),
            columns: parseInt(curCols(), 10),
            font_scale: curFont(),
            email_new_post: emailPost && emailPost.checked ? 1 : 0,
            email_comment: emailComment && emailComment.checked ? 1 : 0,
            lang: langSel ? langSel.value : 'zh'
          })
        }).then(function (r) {
          if (r && r.ok) setStatus('已保存');
          else setStatus((r && r.msg) || '保存失败');
        }).catch(function () { setStatus('保存失败'); });
      }, 300);
    }

    function open() {
      if (!modal) return;
      mark();
      setStatus('设置会自动保存');
      if (modalCtrl) modalCtrl.open();
      else {
        modal.hidden = false;
        document.body.classList.add('modal-open');
      }
    }
    function close() {
      if (!modal) return;
      if (modalCtrl) modalCtrl.close();
      else {
        modal.hidden = true;
        document.body.classList.remove('modal-open');
      }
    }

    if (openBtn && modal) openBtn.addEventListener('click', open);
    var accountCard = document.getElementById('card-edit');
    var accountAvatar = document.getElementById('avatar-pick');
    if (accountCard) accountCard.addEventListener('click', close);
    if (accountAvatar) accountAvatar.addEventListener('click', close);
    if (closeBtn) closeBtn.addEventListener('click', close);
    if (modal) {
      modal.addEventListener('click', function (ev) {
        if (ev.target === modal || ev.target.hasAttribute('data-prefs-close')) close();
      });
    }

    scope.addEventListener('click', function (ev) {
      var b = ev.target.closest('.prefs-options button');
      if (!b) return;
      var parent = b.parentNode;
      var btns = parent.querySelectorAll('button');
      for (var i = 0; i < btns.length; i++) {
        var on = btns[i] === b;
        btns[i].classList.toggle('active', on);
        btns[i].setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      var group = parent.getAttribute('data-group');
      if (group === 'theme') apply(b.getAttribute('data-value'), curCols(), curFont());
      else apply(curTheme(), b.getAttribute('data-value'), curFont());
      persist();
    });

    if (font) {
      font.addEventListener('input', function () {
        var size = parseInt(font.value, 10) || 100;
        pendingSize = size;
        if (fontVal) fontVal.textContent = size + '%';
        if (!fontRaf) {
          fontRaf = requestAnimationFrame(function () {
            fontRaf = 0;
            root.style.setProperty('--clv-font-scale', pendingSize + '%');
          });
        }
        persist();
      });
      font.addEventListener('change', function () {
        var size = parseInt(font.value, 10) || 100;
        root.style.setProperty('--clv-font-scale', size + '%');
        if (fontVal) fontVal.textContent = size + '%';
        persist();
      });
    }
    [emailPost, emailComment].forEach(function (node) {
      if (node) node.addEventListener('change', persist);
    });
    if (langSel) {
      langSel.addEventListener('change', function () {
        persist();
        setTimeout(function () { location.reload(); }, 500);
      });
    }

    var bgPick = document.getElementById('prefs-bg-pick');
    var bgInput = document.getElementById('prefs-bg-input');
    var bgReset = document.getElementById('prefs-bg-reset');
    var bgStatus = document.getElementById('prefs-bg-status');
    function setBgStatus(t) { if (bgStatus) bgStatus.textContent = t; }
    if (bgPick && bgInput) {
      bgPick.addEventListener('click', function () { bgInput.click(); });
      bgInput.addEventListener('change', function () {
        var f = bgInput.files && bgInput.files[0];
        if (!f) return;
        if (f.size > 10 * 1024 * 1024) { setBgStatus('图片不能超过 10MB'); bgInput.value = ''; return; }
        var fd = new FormData();
        fd.append('bg', f);
        setBgStatus('上传中…');
        bgPick.disabled = true;
        CLV.api('/api/v1/me/background', { method: 'POST', body: fd }).then(function (r) {
          bgPick.disabled = false;
          if (r && r.ok) { setBgStatus('已保存，正在刷新…'); location.reload(); }
          else { setBgStatus((r && r.msg) || '上传失败'); bgInput.value = ''; }
        }).catch(function () { bgPick.disabled = false; setBgStatus('上传失败'); });
      });
    }
    if (bgReset) {
      bgReset.addEventListener('click', function () {
        if (!window.confirm('恢复为站点背景？')) return;
        CLV.api('/api/v1/me/background/delete', { method: 'POST' }).then(function (r) {
          if (r && r.ok) location.reload();
          else setBgStatus((r && r.msg) || '操作失败');
        }).catch(function () { setBgStatus('操作失败'); });
      });
    }
    mark();
    if (page) setStatus('设置会自动保存');

    if (location.hash === '#card' || location.hash === '#avatar') {
      setTimeout(function () {
        var b = document.getElementById(location.hash === '#card' ? 'card-edit' : 'avatar-pick');
        if (b) b.click();
      }, 150);
    }
  }

  CLV.pages.settings = { initPrefs: initPrefs };
  CLV.registerInit('initPrefs', initPrefs);
})();
