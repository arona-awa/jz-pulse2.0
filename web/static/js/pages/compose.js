/* ClearLove 发帖：媒体上传预览、验证码、管理员验证与 AI 预审 */
(function () {
  'use strict';

  var CLV = (window.CLV = window.CLV || {});
  CLV.pages = CLV.pages || {};
  if (CLV.pages.compose) return;

  var core = CLV.core;

  function loadCaptcha() {
    var box = document.getElementById('captcha-box');
    if (!box) return;
    CLV.api('/api/captcha').then(function (r) {
      if (!r || !r.id) return;
      box.innerHTML = r.svg;
      box.dataset.id = r.id;
    });
  }

  function initAiScan() {
    var overlay = document.getElementById('ai-scan');
    if (!overlay) return null;
    var sub = document.getElementById('ai-scan-sub');
    var steps = [window.CLV.tr('正在提取内容特征'), window.CLV.tr('正在比对社区守则'), window.CLV.tr('AI 正在给出审核结论'), window.CLV.tr('即将完成')];
    var idx = 0, timer = null;
    return {
      show: function () {
        idx = 0;
        if (sub) sub.textContent = steps[0];
        overlay.hidden = false;
        if (timer) clearInterval(timer);
        timer = setInterval(function () {
          idx = Math.min(idx + 1, steps.length - 1);
          if (sub) sub.textContent = steps[idx];
        }, 2200);
      },
      hide: function () {
        if (timer) { clearInterval(timer); timer = null; }
        overlay.hidden = true;
      }
    };
  }

  function initPolish(submit) {
    var start = document.getElementById('polish-start');
    if (!start) return;
    var field = document.getElementById('compose-text');
    var save = document.getElementById('polish-save');
    var cancel = document.getElementById('polish-cancel');
    var progress = document.getElementById('polish-progress');
    var note = document.getElementById('polish-note');
    var initialHint = note.textContent;
    var draft = null;
    var request = null;

    function display(phase, message) {
      field.readOnly = submit.disabled = phase !== 'edit';
      field.setAttribute('aria-busy', String(phase === 'busy'));
      start.hidden = phase !== 'edit';
      progress.hidden = phase !== 'busy';
      save.hidden = phase !== 'review';
      cancel.hidden = phase === 'edit';
      note.textContent = message;
    }

    function finish(keep, message) {
      if (!draft) return;
      if (request) request.abort();
      request = null;
      if (!keep) {
        field.value = draft.value;
        field.setSelectionRange(draft.begin, draft.end);
        field.scrollTop = draft.scroll;
      }
      draft = null;
      field.dispatchEvent(new Event('input', { bubbles: true }));
      display('edit', message);
      field.focus({ preventScroll: true });
    }

    start.addEventListener('click', async function () {
      if (draft || submit.disabled) return;
      if (!field.value.trim()) {
        note.textContent = window.CLV.tr('先写一点内容，再使用 AI 润色。');
        field.focus();
        return;
      }
      draft = { value: field.value, begin: field.selectionStart, end: field.selectionEnd, scroll: field.scrollTop };
      var active = new AbortController();
      request = active;
      display('busy', window.CLV.tr('AI 正在润色正文，可以随时取消。'));
      cancel.focus({ preventScroll: true });
      var timer = setTimeout(function () { active.abort(); }, 80000);
      try {
        var data = await CLV.api('/compose/polish', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          signal: active.signal, body: JSON.stringify({ text: draft.value })
        });
        if (request !== active) return;
        request = null;
        if (!data.ok || typeof data.text !== 'string' || !data.text.trim() || data.text.length > field.maxLength) {
          finish(false, data.msg || window.CLV.tr('没有获取到完整结果，已保留原文。'));
          return;
        }
        field.value = data.text;
        field.scrollTop = 0;
        display('review', window.CLV.tr('润色完成。保存内容可继续编辑，取消可恢复原文。'));
        save.focus({ preventScroll: true });
      } catch (err) {
        if (request === active) finish(false, window.CLV.tr('润色超时或网络异常，已保留原文。'));
      } finally {
        clearTimeout(timer);
      }
    });
    save.addEventListener('click', function () {
      if (!request) finish(true, window.CLV.tr('已保留润色内容，帖子尚未发布。'));
    });
    cancel.addEventListener('click', function () { finish(false, window.CLV.tr('已恢复原文。')); });
    field.addEventListener('input', function () { if (!draft) note.textContent = initialHint; });
    window.addEventListener('pagehide', function () { if (draft) finish(false, initialHint); });
  }

  function initCompose() {
    var form = document.getElementById('compose-form');
    if (!form) return;
    var aiScan = initAiScan();
    var errBox = document.getElementById('compose-err');
    function showErr(msg) {
      if (errBox) { errBox.textContent = msg; errBox.hidden = false; }
      else CLV.toast(msg);
    }

    var adminNicks = (form.dataset.adminNicks || '').split(',').map(function (s) {
      return s.trim().toLowerCase();
    }).filter(function (s) { return s; });
    var adminAuth = { user: '', pass: '' };

    function isReservedNick(name) {
      return adminNicks.indexOf(String(name || '').trim().toLowerCase()) >= 0;
    }

    var dropZone = document.getElementById('drop-zone');
    var input = document.getElementById('media-input');
    var previews = document.getElementById('media-previews');
    var maxImages = Number(dropZone && dropZone.dataset.maxImages) || 15;
    var maxVideos = Number(dropZone && dropZone.dataset.maxVideos) || 3;
    var MAX_IMG = 10 * 1024 * 1024, MAX_VID = 70 * 1024 * 1024;
    var selected = [];

    function humanSize(n) {
      if (n >= 1048576) return (n / 1048576).toFixed(1) + 'MB';
      return Math.max(1, Math.round(n / 1024)) + 'KB';
    }
    function countType(t) {
      var n = 0;
      for (var i = 0; i < selected.length; i++) if (selected[i].type === t) n++;
      return n;
    }
    function renderPreviews() {
      if (!previews) return;
      previews.innerHTML = '';
      selected.forEach(function (it, idx) {
        var item = core.el('div', 'media-thumb');
        if (it.type === 'image') {
          var im = core.el('img');
          im.src = it.url;
          im.alt = it.file.name;
          im.decoding = 'async';
          item.appendChild(im);
        } else {
          item.appendChild(core.el('div', 'media-file-icon', window.CLV.tr('视频')));
        }
        var rm = core.el('button', 'media-remove', '×');
        rm.type = 'button';
        rm.title = window.CLV.tr('移除');
        rm.addEventListener('click', function () { removeAt(idx); });
        item.appendChild(rm);
        item.appendChild(core.el('span', 'media-name', it.file.name));
        item.appendChild(core.el('span', 'media-size', humanSize(it.file.size)));
        previews.appendChild(item);
      });
    }
    function removeAt(idx) {
      var it = selected[idx];
      if (it && it.url) URL.revokeObjectURL(it.url);
      selected.splice(idx, 1);
      renderPreviews();
    }
    function addFiles(files) {
      var errs = [];
      Array.prototype.slice.call(files).forEach(function (f) {
        var isImg = /^image\//.test(f.type);
        var isVid = /^video\//.test(f.type);
        if (!isImg && !isVid) { errs.push(f.name + window.CLV.tr('：不支持的格式')); return; }
        if (isImg) {
          if (f.size > MAX_IMG) { errs.push(f.name + window.CLV.tr('：图片不能超过 10MB')); return; }
          if (countType('image') >= maxImages) { errs.push(window.CLV.tr('图片最多 ') + maxImages + window.CLV.tr(' 张')); return; }
        } else {
          if (f.size > MAX_VID) { errs.push(f.name + window.CLV.tr('：视频不能超过 70MB')); return; }
          if (countType('video') >= maxVideos) { errs.push(window.CLV.tr('视频最多 ') + maxVideos + window.CLV.tr(' 个')); return; }
        }
        selected.push({ file: f, url: isImg ? URL.createObjectURL(f) : '', type: isImg ? 'image' : 'video' });
      });
      renderPreviews();
      if (errs.length) showErr(errs.join('；'));
    }

    if (dropZone && input) {
      dropZone.addEventListener('click', function () { input.click(); });
      dropZone.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); }
      });
      input.addEventListener('change', function () { addFiles(input.files); input.value = ''; });
      ['dragenter', 'dragover'].forEach(function (t) {
        dropZone.addEventListener(t, function (e) {
          e.preventDefault(); e.stopPropagation(); dropZone.classList.add('dragover');
        });
      });
      ['dragleave', 'drop'].forEach(function (t) {
        dropZone.addEventListener(t, function (e) {
          e.preventDefault(); e.stopPropagation(); dropZone.classList.remove('dragover');
        });
      });
      dropZone.addEventListener('drop', function (e) {
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
      });
      ['dragover', 'drop'].forEach(function (t) {
        document.addEventListener(t, function (e) { if (!dropZone.contains(e.target)) e.preventDefault(); });
      });
    }

    var modal = document.getElementById('captcha-modal');
    var codeInput = document.getElementById('captcha-code');
    var captchaBox = document.getElementById('captcha-box');
    var captchaErr = document.getElementById('captcha-err');
    var confirmBtn = document.getElementById('captcha-confirm');
    var cancelBtn = document.getElementById('captcha-cancel');
    var submitBtn = document.getElementById('compose-submit');
    initPolish(submitBtn);

    var captchaCtrl = modal && CLV.modal ? CLV.modal.bind(modal, {
      initialFocus: codeInput,
      delay: 50,
      onRequestClose: function () { closeCaptcha(); }
    }) : null;

    function openCaptcha() {
      if (!modal) return;
      if (captchaErr) captchaErr.hidden = true;
      if (codeInput) codeInput.value = '';
      loadCaptcha();
      if (captchaCtrl) captchaCtrl.open();
      else {
        modal.hidden = false;
        if (codeInput) setTimeout(function () { codeInput.focus(); }, 50);
      }
    }
    function closeCaptcha() {
      if (!modal) return;
      if (captchaCtrl) captchaCtrl.close();
      else modal.hidden = true;
    }
    function resetBtns() {
      if (confirmBtn) { confirmBtn.disabled = false; confirmBtn.removeAttribute('aria-busy'); confirmBtn.textContent = window.CLV.tr('确认发布'); }
      if (submitBtn) { submitBtn.disabled = false; submitBtn.removeAttribute('aria-busy'); submitBtn.textContent = window.CLV.tr('发布'); }
      var bar = document.getElementById('upload-progress');
      if (bar) {
        bar.hidden = true;
        var span = bar.firstElementChild;
        if (span) span.style.transform = 'scaleX(0)';
      }
    }

    if (captchaBox) {
      captchaBox.addEventListener('click', loadCaptcha);
      captchaBox.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          loadCaptcha();
        }
      });
    }
    if (cancelBtn) cancelBtn.addEventListener('click', closeCaptcha);
    if (modal) {
      var mask = modal.querySelector('.modal-mask');
      if (mask) mask.addEventListener('click', closeCaptcha);
    }
    if (codeInput) {
      codeInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); if (confirmBtn) confirmBtn.click(); }
      });
    }

    var avModal = document.getElementById('admin-verify-modal');
    var avNick = document.getElementById('admin-verify-nick');
    var avUser = document.getElementById('admin-user');
    var avPass = document.getElementById('admin-pass');
    var avErr = document.getElementById('admin-verify-err');
    var avOk = document.getElementById('admin-verify-ok');
    var avCancel = document.getElementById('admin-verify-cancel');

    var avCtrl = avModal && CLV.modal ? CLV.modal.bind(avModal, {
      initialFocus: avUser,
      delay: 50,
      onRequestClose: function () { closeAdminVerify(); }
    }) : null;

    function closeAdminVerify() {
      if (!avModal) return;
      if (avCtrl) avCtrl.close();
      else avModal.hidden = true;
    }

    function openAdminVerify(nick) {
      if (!avModal) return;
      if (avNick) avNick.textContent = nick;
      if (avErr) avErr.hidden = true;
      if (avUser) avUser.value = '';
      if (avPass) avPass.value = '';
      if (avCtrl) avCtrl.open();
      else {
        avModal.hidden = false;
        if (avUser) setTimeout(function () { avUser.focus(); }, 50);
      }
    }

    if (avCancel) avCancel.addEventListener('click', closeAdminVerify);
    if (avModal) {
      var avMask = avModal.querySelector('.modal-mask');
      if (avMask) avMask.addEventListener('click', closeAdminVerify);
    }
    if (avPass) {
      avPass.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); if (avOk) avOk.click(); }
      });
    }
    if (avOk) {
      avOk.addEventListener('click', function () {
        var u = (avUser ? avUser.value : '').trim();
        var p = avPass ? avPass.value : '';
        if (!u || !p) {
          if (avErr) { avErr.textContent = window.CLV.tr('请输入后台账号与密码'); avErr.hidden = false; }
          return;
        }
        adminAuth = { user: u, pass: p };
        closeAdminVerify();
        openCaptcha();
      });
    }

    function doSubmit(code) {
      if (captchaErr) captchaErr.hidden = true;
      if (errBox) errBox.hidden = true;
      if (confirmBtn) { confirmBtn.disabled = true; confirmBtn.setAttribute('aria-busy', 'true'); confirmBtn.textContent = window.CLV.tr('发布中...'); }
      if (submitBtn) { submitBtn.disabled = true; submitBtn.setAttribute('aria-busy', 'true'); submitBtn.textContent = window.CLV.tr('发布中...'); }

      var fd = new FormData(form);
      selected.forEach(function (it) {
        fd.append(it.type === 'video' ? 'videos' : 'images', it.file, it.file.name);
      });
      fd.set('captcha_id', captchaBox ? (captchaBox.dataset.id || '') : '');
      fd.set('captcha_code', code);
      fd.set('fingerprint', CLV.fingerprint());
      fd.set('admin_user', adminAuth.user || '');
      fd.set('admin_pass', adminAuth.pass || '');

      var xhr = new XMLHttpRequest();
      xhr.open('POST', '/compose');
      xhr.setRequestHeader('X-CSRF-Token', CLV.csrf || '');
      xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
      xhr.upload.onprogress = function (e) {
        if (!e.lengthComputable) return;
        var pct = Math.round(e.loaded / e.total * 100);
        var bar = document.getElementById('upload-progress');
        if (bar) {
          bar.hidden = false;
          var span = bar.firstElementChild;
          if (span) span.style.transform = 'scaleX(' + (pct / 100).toFixed(3) + ')';
        }
      };
      xhr.upload.onload = function () { closeCaptcha(); if (aiScan) aiScan.show(); };
      xhr.onload = function () {
        if (aiScan) aiScan.hide();
        resetBtns();
        var r = {};
        try { r = JSON.parse(xhr.responseText); } catch (e) { }
        if (xhr.status === 200 && r.ok) {
          window.location.href = r.redirect || '/';
          return;
        }
        closeCaptcha();
        showErr(r.msg || window.CLV.tr('发布失败，请稍后重试'));
      };
      xhr.onerror = function () {
        if (aiScan) aiScan.hide();
        resetBtns();
        closeCaptcha();
        showErr(window.CLV.tr('网络异常，请稍后重试'));
      };
      xhr.send(fd);
    }

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (submitBtn && submitBtn.disabled) return;
      if (errBox) errBox.hidden = true;
      var content = form.querySelector('[name=content]');
      if (content && !content.value.trim()) { showErr(window.CLV.tr('请填写内容')); return; }
      adminAuth = { user: '', pass: '' };
      var nickInput = form.querySelector('[name=nickname]');
      var nick = nickInput ? nickInput.value : '';
      if (isReservedNick(nick)) {
        openAdminVerify(String(nick).trim() || '匿名');
        return;
      }
      openCaptcha();
    });

    if (confirmBtn) {
      confirmBtn.addEventListener('click', function () {
        var code = (codeInput ? codeInput.value : '').trim();
        if (!/^\d{4}$/.test(code)) {
          if (captchaErr) { captchaErr.textContent = window.CLV.tr('请输入 4 位数字验证码'); captchaErr.hidden = false; }
          return;
        }
        doSubmit(code);
      });
    }
  }

  CLV.pages.compose = { initCompose: initCompose };
  CLV.registerInit('initCompose', initCompose);
})();
