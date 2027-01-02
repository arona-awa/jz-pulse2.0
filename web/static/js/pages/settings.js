/* ClearLove 偏好设置：主题/列数/字号/语言/背景图与 aria-pressed 同步 */
(function () {
  'use strict';

  var CLV = (window.CLV = window.CLV || {});
  CLV.pages = CLV.pages || {};
  if (CLV.pages.settings) return;

  function initSettings(page) {
    const shell = document.getElementById('settings');
    if (!shell) return;
    const title = shell.querySelector('h2');
    const rootTitle = title.textContent;
    const back = shell.querySelector('.set-heading a');
    const links = Array.from(shell.querySelectorAll('.set-list a[href^="#settings/"]'));
    const compact = matchMedia('(max-width: 760px)');
    const names = new Map(links.map(a => [a.hash, a.textContent]));
    let current;
    function route(hash) {
      if (hash === '#account-bind') hash = '#settings/binding';
      const chapter = hash.startsWith('#manual-') && document.getElementById(hash.slice(1));
      if (chapter) hash = '#settings/manual';
      current = hash;
      const favorites = document.getElementById('favorites');
      const saved = hash === '#favorites';
      document.body.classList.toggle('in-favorites', saved);
      document.getElementById('posts').hidden = saved;
      favorites.hidden = !saved;
      const detail = names.has(hash);
      const open = hash === '#settings' || detail;
      const wasOpen = !shell.hidden;
      document.body.classList.toggle('in-settings', open);
      shell.hidden = !open;
      if (!open) {
        if (saved || hash === '#posts') {
          const panel = saved ? favorites : document.getElementById('posts');
          if (compact.matches || panel.getBoundingClientRect().top < 70) panel.scrollIntoView({block:'start'});
        }
        if (compact.matches && wasOpen && !hash) document.getElementById('profile-card').scrollIntoView();
        return;
      }
      const active = detail ? hash : links[0].hash;
      shell.classList.toggle('set-detail', detail);
      title.textContent = detail && compact.matches ? names.get(active) : rootTitle;
      back.href = detail && compact.matches ? '#settings' : '#profile-card';
      links.forEach(a => {
        if (a.hash === active && (detail || !compact.matches)) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
      });
      page.querySelectorAll('[data-pane]').forEach(el => { el.hidden = active !== '#settings/' + el.dataset.pane; });
      const status = document.getElementById('prefs-status');
      status.hidden = ['#settings/manual','#settings/binding','#settings/about','#settings/account','#settings/security','#settings/school'].includes(active);
      if (chapter) {
        chapter.scrollIntoView({block:'start'});
        return;
      }
      if (!compact.matches) {
        if (detail && shell.getBoundingClientRect().top < 70) shell.scrollIntoView({block:'start'});
        return;
      }
      window.scrollTo(0, 0);
      title.focus({preventScroll:true});
    }
    function summaries() {
      const colsToggle = document.getElementById('pref-cols-custom');
      const colsActive = page.querySelector('[data-group="columns"] [aria-pressed="true"]');
      const mdToggle = document.getElementById('pref-md-editor');
      const values = {
        language: document.querySelector('#pref-lang option:checked'),
        theme: page.querySelector('[data-group="theme"] [aria-pressed="true"]'),
        columns: (colsToggle && !colsToggle.checked) ? { textContent: window.CLV.tr('自适应') } : colsActive,
        font: document.getElementById('prefs-font-value'),
        editor: mdToggle ? { textContent: window.CLV.tr(mdToggle.checked ? '已启用' : '未启用') } : null
      };
      links.forEach(a => {
        const value = values[a.hash.split('/')[1]];
        if (!value) return;
        const label = a.querySelector('small') || a.appendChild(document.createElement('small'));
        label.textContent = value.textContent.trim();
      });
    }
    ['input','change','click'].forEach(event => page.addEventListener(event, summaries));
    // Desktop tabs share the profile header and do not move the viewport.
    const tabs = document.querySelectorAll('.space-bar a[href^="#"]');
    const shortcuts = document.querySelectorAll('.hub-links a[href="#settings/manual"], .hub-links a[href="#favorites"], #favorites a[href="#posts"]');
    [...tabs, ...links, ...shortcuts].forEach(link => link.addEventListener('click', event => {
      if (compact.matches || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      history.replaceState({...history.state, spaceTab:link.hash}, '', location.pathname + location.search);
      route(link.hash);
    }));
    window.addEventListener('hashchange', () => route(location.hash));
    compact.addEventListener('change', () => {
      if (compact.matches && !shell.hidden) history.replaceState(history.state, '', current);
      route(current);
    });
    summaries();
    route(location.hash || history.state?.spaceTab || '');
  }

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
    var colsToggle = document.getElementById('pref-cols-custom');
    var colsGroup = scope.querySelector('.prefs-options[data-group="columns"]');
    var mdEditor = document.getElementById('pref-md-editor');
    var langSel = document.getElementById('pref-lang');
    var status = document.getElementById('prefs-status');
    var timer = null, fontRaf = 0, pendingSize = 0;
    var lastCustomCols = '2';

    var modalCtrl = modal && CLV.modal ? CLV.modal.bind(modal, {
      initialFocus: closeBtn || scope.querySelector('.prefs-options button'),
      onRequestClose: function () { close(); }
    }) : null;

    function curTheme() { return root.getAttribute('data-clv-theme') || 'dark'; }
    function curCols() {
      var v = root.getAttribute('data-clv-cols');
      return v == null || v === '' ? '0' : v;
    }
    function curFont() {
      if (font && font.value) return parseInt(font.value, 10) || 100;
      var z = getComputedStyle(root).getPropertyValue('--clv-font-scale').trim();
      return parseInt(z, 10) || 100;
    }
    function setStatus(t) { if (status) status.textContent = t; }

    function mark() {
      var c = curCols();
      var customOn = c !== '0';
      if (customOn) lastCustomCols = c;
      if (colsToggle) colsToggle.checked = customOn;
      if (colsGroup) colsGroup.hidden = !customOn;
      var groups = scope.querySelectorAll('.prefs-options');
      for (var i = 0; i < groups.length; i++) {
        var g = groups[i];
        var name = g.getAttribute('data-group');
        var want = name === 'theme' ? curTheme() : c;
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

    var fields = Array.from(scope.querySelectorAll('[data-appearance]'));
    var pending = Promise.resolve(), revision = 0;
    function appearance() {
      var prefs = {};
      fields.forEach(function (field) { prefs[field.dataset.appearance] = field.value; });
      return prefs;
    }
    function preview() {
      fields.forEach(function (field) { root.dataset[field.dataset.appearance] = field.value; });
    }
    fields.forEach(function (field) {
      field.addEventListener('change', function () { preview(); persist(); });
    });
    if (colsToggle) {
      colsToggle.addEventListener('change', function () {
        var nextCols = colsToggle.checked ? (lastCustomCols || '2') : '0';
        apply(curTheme(), nextCols, curFont());
        mark();
        persist();
      });
    }
    var reset = document.getElementById('appearance-reset');
    if (reset) reset.onclick = function () {
      fields.forEach(function (field) { field.selectedIndex = 0; });
      font.value = 100;
      if (fontRaf) cancelAnimationFrame(fontRaf);
      fontRaf = 0;
      apply('dark', '0', 100);
      preview();
      mark();
      persist();
    };

    function persist() {
      var ticket = ++revision;
      clearTimeout(timer);
      timer = setTimeout(function () {
        setStatus(window.CLV.tr('保存中…'));
        pending = pending.then(function () { return CLV.api('/api/prefs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            appearance: appearance(),
            theme: curTheme(),
            columns: parseInt(curCols(), 10),
            font_scale: curFont(),
            email_new_post: emailPost && emailPost.checked ? 1 : 0,
            email_comment: emailComment && emailComment.checked ? 1 : 0,
            markdown_editor: mdEditor && mdEditor.checked ? 1 : 0,
            lang: langSel ? langSel.value : 'zh'
          })
        }); }).then(function (r) {
          if (ticket !== revision) return;
          if (!r || !r.ok) { setStatus((r && r.msg) || window.CLV.tr('保存失败')); return; }
          setStatus(window.CLV.tr('已保存'));
          if (r.prefs.lang !== root.lang.split('-')[0]) {
            if (matchMedia('(max-width: 760px)').matches) history.replaceState(null, '', '#settings');
            location.reload();
          }
        }).catch(function () { if (ticket === revision) setStatus(window.CLV.tr('保存失败')); });
      }, 220);
    }

    function open() {
      if (!modal) return;
      mark();
      setStatus(window.CLV.tr('设置会自动保存'));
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
    [emailPost, emailComment, mdEditor].forEach(function (node) {
      if (node) node.addEventListener('change', persist);
    });
    if (langSel) langSel.addEventListener('change', persist);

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
        if (f.size > 10 * 1024 * 1024) { setBgStatus(window.CLV.tr('图片不能超过 10MB')); bgInput.value = ''; return; }
        var fd = new FormData();
        fd.append('bg', f);
        setBgStatus(window.CLV.tr('上传中…'));
        bgPick.disabled = true;
        CLV.api('/api/v1/me/background', { method: 'POST', body: fd }).then(function (r) {
          bgPick.disabled = false;
          if (r && r.ok) { setBgStatus(window.CLV.tr('已保存，正在刷新…')); location.reload(); }
          else { setBgStatus((r && r.msg) || window.CLV.tr('上传失败')); bgInput.value = ''; }
        }).catch(function () { bgPick.disabled = false; setBgStatus(window.CLV.tr('上传失败')); });
      });
    }
    if (bgReset) {
      bgReset.addEventListener('click', function () {
        if (!window.confirm(window.CLV.tr('恢复为站点背景？'))) return;
        CLV.api('/api/v1/me/background/delete', { method: 'POST' }).then(function (r) {
          if (r && r.ok) location.reload();
          else setBgStatus((r && r.msg) || window.CLV.tr('操作失败'));
        }).catch(function () { setBgStatus(window.CLV.tr('操作失败')); });
      });
    }
    mark();
    if (page) setStatus(window.CLV.tr('设置会自动保存'));

    if (page) initSettings(page);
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
