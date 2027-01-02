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
      field.dispatchEvent(new Event('clv-md-sync'));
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

  /* ---------------- 帖子富文本 / Markdown 双模式编辑器 ---------------- */
  function escHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeUrl(raw) {
    var u = String(raw || '').trim();
    if (!u) return '';
    if (u.charAt(0) === '/' && u.charAt(1) !== '/') return u;
    if (/^https?:\/\//i.test(u)) return u;
    return '';
  }

  function renderInlineMd(s) {
    var out = '';
    var i = 0;
    var n = s.length;
    while (i < n) {
      if (s[i] === '\\' && i + 1 < n && '\\*_~[]()>`#'.indexOf(s[i + 1]) >= 0) {
        out += escHtml(s[i + 1]);
        i += 2;
        continue;
      }
      if (s[i] === '`') {
        var cEnd = s.indexOf('`', i + 1);
        if (cEnd > i + 1) {
          out += '<code>' + escHtml(s.slice(i + 1, cEnd)) + '</code>';
          i = cEnd + 1;
          continue;
        }
      }
      if (s[i] === '[') {
        var cb = s.indexOf(']', i + 1);
        if (cb > i + 1 && s[cb + 1] === '(') {
          var cp = s.indexOf(')', cb + 2);
          if (cp > cb + 2) {
            var lbl = s.slice(i + 1, cb);
            var url = safeUrl(s.slice(cb + 2, cp));
            if (url) {
              out += '<a href="' + escHtml(url) + '" target="_blank" rel="noopener noreferrer">' + renderInlineMd(lbl) + '</a>';
            } else {
              out += renderInlineMd(lbl);
            }
            i = cp + 1;
            continue;
          }
        }
      }
      if (i + 1 < n && ((s[i] === '*' && s[i + 1] === '*') || (s[i] === '_' && s[i + 1] === '_'))) {
        var d2 = s.slice(i, i + 2);
        var bEnd = s.indexOf(d2, i + 2);
        if (bEnd > i + 2 && s.slice(i + 2, bEnd).trim()) {
          out += '<strong>' + renderInlineMd(s.slice(i + 2, bEnd)) + '</strong>';
          i = bEnd + 2;
          continue;
        }
      }
      if (i + 1 < n && s[i] === '~' && s[i + 1] === '~') {
        var sEnd = s.indexOf('~~', i + 2);
        if (sEnd > i + 2 && s.slice(i + 2, sEnd).trim()) {
          out += '<del>' + renderInlineMd(s.slice(i + 2, sEnd)) + '</del>';
          i = sEnd + 2;
          continue;
        }
      }
      if (s[i] === '*' && i + 1 < n && s[i + 1] !== '*' && s[i + 1] !== ' ') {
        var iEnd = -1;
        for (var j = i + 1; j < n; j++) {
          if (s[j] === '\\') { j++; continue; }
          if (s[j] === '*') {
            if (j + 1 < n && s[j + 1] === '*') { j++; continue; }
            iEnd = j;
            break;
          }
        }
        if (iEnd > i + 1 && s[iEnd - 1] !== ' ') {
          out += '<em>' + renderInlineMd(s.slice(i + 1, iEnd)) + '</em>';
          i = iEnd + 1;
          continue;
        }
      }
      out += escHtml(s[i]);
      i++;
    }
    return out;
  }

  function mdToHtml(src) {
    var text = String(src || '').replace(/\r\n?/g, '\n');
    if (!text.trim()) return '';
    var lines = text.split('\n');
    var out = '';
    var i = 0;
    while (i < lines.length) {
      var t = lines[i].trim();
      if (!t) { i++; continue; }
      var fm = t.match(/^```([a-zA-Z0-9_-]{0,24})\s*$/);
      if (fm) {
        i++;
        var code = [];
        while (i < lines.length && lines[i].trim() !== '```') { code.push(lines[i]); i++; }
        if (i < lines.length && lines[i].trim() === '```') i++;
        out += '<pre><code>' + escHtml(code.join('\n')) + '</code></pre>';
        continue;
      }
      var hm = t.match(/^(#{1,4})\s+(.+?)\s*#*$/);
      if (hm) {
        var lvl = Math.min(5, hm[1].length + 1);
        out += '<h' + lvl + '>' + renderInlineMd(hm[2]) + '</h' + lvl + '>';
        i++;
        continue;
      }
      if (/^(?:---+|\*\*\*+|___+)\s*$/.test(t)) {
        out += '<hr>';
        i++;
        continue;
      }
      if (t.charAt(0) === '>') {
        var ql = [];
        while (i < lines.length && lines[i].trim().charAt(0) === '>') {
          ql.push(lines[i].trim().replace(/^>\s?/, ''));
          i++;
        }
        out += '<blockquote>' + mdToHtml(ql.join('\n')) + '</blockquote>';
        continue;
      }
      if (/^[-*+]\s+/.test(t)) {
        out += '<ul>';
        while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
          out += '<li>' + renderInlineMd(lines[i].trim().replace(/^[-*+]\s+/, '')) + '</li>';
          i++;
        }
        out += '</ul>';
        continue;
      }
      if (/^\d+\.\s+/.test(t)) {
        out += '<ol>';
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          out += '<li>' + renderInlineMd(lines[i].trim().replace(/^\d+\.\s+/, '')) + '</li>';
          i++;
        }
        out += '</ol>';
        continue;
      }
      var pl = [];
      while (i < lines.length) {
        var lt = lines[i].trim();
        if (!lt || /^```/.test(lt) || /^(#{1,4})\s+/.test(lt) || /^(?:---+|\*\*\*+|___+)\s*$/.test(lt) ||
            lt.charAt(0) === '>' || /^[-*+]\s+/.test(lt) || /^\d+\.\s+/.test(lt)) break;
        pl.push(renderInlineMd(lines[i]));
        i++;
      }
      if (pl.length) out += '<p>' + pl.join('<br>') + '</p>';
    }
    return out;
  }

  function serializeInline(node) {
    if (node.nodeType === 3) return node.nodeValue.replace(/\u00a0/g, ' ');
    if (node.nodeType !== 1) return '';
    var tag = node.tagName.toUpperCase();
    if (tag === 'BR') return '\n';
    var inner = '';
    for (var i = 0; i < node.childNodes.length; i++) inner += serializeInline(node.childNodes[i]);
    if (tag === 'STRONG' || tag === 'B') return inner.trim() ? '**' + inner + '**' : inner;
    if (tag === 'EM' || tag === 'I') return inner.trim() ? '*' + inner + '*' : inner;
    if (tag === 'DEL' || tag === 'S' || tag === 'STRIKE') return inner.trim() ? '~~' + inner + '~~' : inner;
    if (tag === 'CODE') return inner ? '`' + inner.replace(/`/g, '') + '`' : '';
    if (tag === 'A') {
      var href = safeUrl(node.getAttribute('href') || '');
      return href ? '[' + (inner.trim() || href) + '](' + href + ')' : inner;
    }
    return inner;
  }

  function serializeBlocks(root) {
    var blocks = [];
    var inlineBuf = '';
    function flushInline() {
      var s = inlineBuf.replace(/\n+$/, '').replace(/^\n+/, '');
      if (s.trim()) blocks.push(s);
      inlineBuf = '';
    }
    for (var i = 0; i < root.childNodes.length; i++) {
      var n = root.childNodes[i];
      if (n.nodeType === 3) {
        inlineBuf += n.nodeValue.replace(/\u00a0/g, ' ');
        continue;
      }
      if (n.nodeType !== 1) continue;
      var tag = n.tagName.toUpperCase();
      if (tag === 'H1' || tag === 'H2' || tag === 'H3' || tag === 'H4' || tag === 'H5' || tag === 'H6') {
        flushInline();
        var level = tag === 'H1' || tag === 'H2' ? 1 : (tag === 'H3' ? 2 : (tag === 'H4' ? 3 : 4));
        var hText = serializeInline(n).replace(/\n+/g, ' ').trim();
        if (hText) blocks.push(new Array(level + 1).join('#') + ' ' + hText);
      } else if (tag === 'PRE') {
        flushInline();
        var cText = (n.textContent || '').replace(/\r\n?/g, '\n').replace(/\n$/, '');
        blocks.push('```\n' + cText + '\n```');
      } else if (tag === 'BLOCKQUOTE') {
        flushInline();
        var qText = serializeBlocks(n);
        if (qText) blocks.push(qText.split('\n').map(function (l) { return '> ' + l; }).join('\n'));
      } else if (tag === 'UL' || tag === 'OL') {
        flushInline();
        var items = [];
        var idx = 1;
        for (var j = 0; j < n.children.length; j++) {
          if (n.children[j].tagName.toUpperCase() !== 'LI') continue;
          var liText = serializeInline(n.children[j]).replace(/\n+$/, '').replace(/\n/g, ' ').trim();
          if (!liText) continue;
          items.push((tag === 'OL' ? (idx++) + '. ' : '- ') + liText);
        }
        if (items.length) blocks.push(items.join('\n'));
      } else if (tag === 'HR') {
        flushInline();
        blocks.push('---');
      } else if (tag === 'P' || tag === 'DIV') {
        flushInline();
        var hasBlockChild = false;
        for (var k = 0; k < n.children.length; k++) {
          var ct = n.children[k].tagName.toUpperCase();
          if (/^(P|DIV|UL|OL|BLOCKQUOTE|PRE|HR|H[1-6])$/.test(ct)) { hasBlockChild = true; break; }
        }
        if (hasBlockChild) {
          var nested = serializeBlocks(n);
          if (nested) blocks.push(nested);
        } else {
          var pText = serializeInline(n).replace(/\n+$/, '');
          if (pText.trim()) blocks.push(pText);
        }
      } else {
        inlineBuf += serializeInline(n);
      }
    }
    flushInline();
    return blocks.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  function initMarkdownEditors() {
    if (!document.querySelectorAll) return;
    var editors = document.querySelectorAll('[data-md-editor]');
    if (!editors.length) return;

    Array.prototype.forEach.call(editors, function (wrap) {
      var textarea = wrap.querySelector('textarea[name="content"]');
      var rich = wrap.querySelector('[data-md-rich]');
      var form = wrap.closest('form');
      var head = wrap.previousElementSibling;
      var toggle = head ? head.querySelector('.md-source-toggle') : null;
      var countEl = wrap.querySelector('[data-md-count]');
      var linkBar = wrap.querySelector('[data-md-linkbar]');
      var linkText = wrap.querySelector('[data-md-link-text]');
      var linkUrl = wrap.querySelector('[data-md-link-url]');
      var linkOk = wrap.querySelector('[data-md-link-ok]');
      var linkCancel = wrap.querySelector('[data-md-link-cancel]');
      var buttons = wrap.querySelectorAll('[data-md-cmd]');
      if (!textarea || !rich) return;

      var maxLen = parseInt(textarea.getAttribute('maxlength'), 10) || 3000;
      var sourceMode = !!(toggle && toggle.checked);
      var savedRange = null;
      var savedSel = null;

      function updateCount() {
        var len = Array.from(textarea.value || '').length;
        if (countEl) {
          countEl.textContent = len + '/' + maxLen;
          countEl.classList.toggle('over', len > maxLen);
        }
      }

      function syncRichToText() {
        textarea.value = serializeBlocks(rich);
        updateCount();
      }

      function syncTextToRich() {
        rich.innerHTML = mdToHtml(textarea.value);
        updateCount();
      }

      function applyMode(isSource, focus) {
        sourceMode = !!isSource;
        wrap.classList.toggle('is-source', sourceMode);
        if (sourceMode) {
          rich.hidden = true;
          textarea.hidden = false;
          textarea.setAttribute('required', '');
          if (focus) textarea.focus();
        } else {
          syncTextToRich();
          textarea.hidden = true;
          textarea.removeAttribute('required');
          rich.hidden = false;
          if (focus) rich.focus();
        }
        updateToolbarState();
      }

      function findBlockAncestor(node) {
        var cur = node && node.nodeType === 3 ? node.parentNode : node;
        while (cur && cur !== rich) {
          if (/^(P|DIV|H[1-6]|BLOCKQUOTE|LI|PRE)$/.test(cur.tagName)) return cur;
          cur = cur.parentNode;
        }
        return null;
      }

      function findInlineAncestor(node, tag) {
        var cur = node && node.nodeType === 3 ? node.parentNode : node;
        while (cur && cur !== rich) {
          if (cur.tagName === tag) return cur;
          cur = cur.parentNode;
        }
        return null;
      }

      function updateToolbarState() {
        if (sourceMode) {
          for (var i = 0; i < buttons.length; i++) {
            buttons[i].classList.remove('is-active');
            buttons[i].setAttribute('aria-pressed', 'false');
          }
          return;
        }
        var sel = window.getSelection ? window.getSelection() : null;
        var inRich = !!(sel && sel.rangeCount && rich.contains(sel.anchorNode));
        var blk = inRich ? findBlockAncestor(sel.anchorNode) : null;
        var state = {
          bold: inRich && document.queryCommandState && document.queryCommandState('bold'),
          italic: inRich && document.queryCommandState && document.queryCommandState('italic'),
          strike: inRich && document.queryCommandState && document.queryCommandState('strikeThrough'),
          ul: inRich && document.queryCommandState && document.queryCommandState('insertUnorderedList'),
          ol: inRich && document.queryCommandState && document.queryCommandState('insertOrderedList'),
          heading: !!(blk && /^H[2-5]$/.test(blk.tagName)),
          quote: !!(inRich && findInlineAncestor(sel.anchorNode, 'BLOCKQUOTE')),
          code: !!(inRich && findInlineAncestor(sel.anchorNode, 'CODE'))
        };
        for (var j = 0; j < buttons.length; j++) {
          var cmd = buttons[j].getAttribute('data-md-cmd');
          var on = !!state[cmd];
          buttons[j].classList.toggle('is-active', on);
          buttons[j].setAttribute('aria-pressed', on ? 'true' : 'false');
        }
      }

      function openLinkBar() {
        if (!linkBar) return;
        if (sourceMode) {
          savedSel = { start: textarea.selectionStart || 0, end: textarea.selectionEnd || 0 };
          var chosen = textarea.value.slice(savedSel.start, savedSel.end);
          if (linkText) linkText.value = chosen;
        } else {
          var sel = window.getSelection ? window.getSelection() : null;
          savedRange = (sel && sel.rangeCount && rich.contains(sel.anchorNode)) ? sel.getRangeAt(0).cloneRange() : null;
          if (linkText) linkText.value = savedRange ? savedRange.toString() : '';
        }
        if (linkUrl) linkUrl.value = '';
        linkBar.hidden = false;
        if (linkUrl) linkUrl.focus();
      }

      function closeLinkBar(refocus) {
        if (!linkBar) return;
        linkBar.hidden = true;
        if (refocus) (sourceMode ? textarea : rich).focus();
      }

      function commitLink() {
        var rawUrl = (linkUrl ? linkUrl.value : '').trim();
        if (!rawUrl) { closeLinkBar(true); return; }
        if (rawUrl.charAt(0) !== '/' && !/^https?:\/\//i.test(rawUrl)) {
          rawUrl = 'https://' + rawUrl;
        }
        var url = safeUrl(rawUrl);
        if (!url) {
          if (CLV.toast) CLV.toast(window.CLV.tr('请输入有效的 http(s) 链接地址'));
          return;
        }
        var label = (linkText ? linkText.value : '').trim() || url;
        closeLinkBar(false);
        if (sourceMode) {
          var s = savedSel ? savedSel.start : (textarea.selectionStart || 0);
          var e = savedSel ? savedSel.end : (textarea.selectionEnd || 0);
          var insert = '[' + label + '](' + url + ')';
          textarea.value = textarea.value.slice(0, s) + insert + textarea.value.slice(e);
          textarea.focus();
          textarea.setSelectionRange(s + insert.length, s + insert.length);
          updateCount();
        } else {
          rich.focus();
          var sel = window.getSelection();
          if (savedRange && sel) {
            sel.removeAllRanges();
            sel.addRange(savedRange);
          }
          var a = document.createElement('a');
          a.href = url;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.textContent = label;
          if (sel && sel.rangeCount) {
            var r = sel.getRangeAt(0);
            r.deleteContents();
            r.insertNode(a);
            r.setStartAfter(a);
            r.collapse(true);
            sel.removeAllRanges();
            sel.addRange(r);
          } else {
            rich.appendChild(a);
          }
          syncRichToText();
        }
      }

      function applySourceCmd(cmd) {
        if (textarea.readOnly) return;
        textarea.focus();
        var s = textarea.selectionStart || 0;
        var e = textarea.selectionEnd || 0;
        var val = textarea.value;
        var sel = val.slice(s, e);
        function wrapWith(before, after, ph) {
          var mid = sel || ph;
          textarea.value = val.slice(0, s) + before + mid + after + val.slice(e);
          textarea.setSelectionRange(s + before.length, s + before.length + mid.length);
        }
        function prefixLines(fn) {
          var lineStart = val.lastIndexOf('\n', Math.max(0, s - 1)) + 1;
          var lineEnd = val.indexOf('\n', e);
          if (lineEnd < 0) lineEnd = val.length;
          var chunk = val.slice(lineStart, lineEnd);
          var out = chunk.split('\n').map(fn).join('\n');
          textarea.value = val.slice(0, lineStart) + out + val.slice(lineEnd);
          textarea.setSelectionRange(lineStart, lineStart + out.length);
        }
        if (cmd === 'bold') wrapWith('**', '**', window.CLV.tr('加粗文字'));
        else if (cmd === 'italic') wrapWith('*', '*', window.CLV.tr('斜体文字'));
        else if (cmd === 'strike') wrapWith('~~', '~~', window.CLV.tr('删除线文字'));
        else if (cmd === 'code') wrapWith('`', '`', window.CLV.tr('代码'));
        else if (cmd === 'heading') prefixLines(function (l) { return /^#{1,4}\s+/.test(l) ? l.replace(/^#{1,4}\s+/, '') : '## ' + l; });
        else if (cmd === 'quote') prefixLines(function (l) { return /^>\s?/.test(l) ? l.replace(/^>\s?/, '') : '> ' + l; });
        else if (cmd === 'ul') prefixLines(function (l) { return /^[-*+]\s+/.test(l) ? l.replace(/^[-*+]\s+/, '') : '- ' + l; });
        else if (cmd === 'ol') prefixLines(function (l, idx) { return /^\d+\.\s+/.test(l) ? l.replace(/^\d+\.\s+/, '') : (idx + 1) + '. ' + l; });
        else if (cmd === 'codeblock') wrapWith('\n```\n', '\n```\n', window.CLV.tr('代码内容'));
        else if (cmd === 'hr') {
          var hrText = (s > 0 && val[s - 1] !== '\n' ? '\n\n' : '') + '---\n\n';
          textarea.value = val.slice(0, s) + hrText + val.slice(e);
          textarea.setSelectionRange(s + hrText.length, s + hrText.length);
        } else if (cmd === 'link') {
          openLinkBar();
          return;
        }
        updateCount();
      }

      function applyRichCmd(cmd) {
        if (textarea.readOnly) return;
        rich.focus();
        if (cmd === 'link') { openLinkBar(); return; }
        if (cmd === 'bold') document.execCommand('bold');
        else if (cmd === 'italic') document.execCommand('italic');
        else if (cmd === 'strike') document.execCommand('strikeThrough');
        else if (cmd === 'ul') document.execCommand('insertUnorderedList');
        else if (cmd === 'ol') document.execCommand('insertOrderedList');
        else if (cmd === 'heading') {
          var sel = window.getSelection();
          var blk = sel && sel.rangeCount ? findBlockAncestor(sel.anchorNode) : null;
          var nextTag = (blk && blk.tagName === 'H2') ? 'H3' : (blk && blk.tagName === 'H3' ? 'P' : 'H2');
          document.execCommand('formatBlock', false, '<' + nextTag + '>');
        } else if (cmd === 'quote') {
          var qSel = window.getSelection();
          var inQ = qSel && qSel.rangeCount && findInlineAncestor(qSel.anchorNode, 'BLOCKQUOTE');
          document.execCommand('formatBlock', false, inQ ? '<P>' : '<BLOCKQUOTE>');
        } else if (cmd === 'code') {
          var cSel = window.getSelection();
          if (cSel && cSel.rangeCount && rich.contains(cSel.anchorNode)) {
            var existingCode = findInlineAncestor(cSel.anchorNode, 'CODE');
            if (existingCode && (!existingCode.parentNode || existingCode.parentNode.tagName !== 'PRE')) {
              var tn = document.createTextNode(existingCode.textContent || '');
              existingCode.parentNode.replaceChild(tn, existingCode);
            } else {
              var r = cSel.getRangeAt(0);
              var codeEl = document.createElement('code');
              codeEl.textContent = r.toString() || window.CLV.tr('代码');
              r.deleteContents();
              r.insertNode(codeEl);
              r.setStartAfter(codeEl);
              r.collapse(true);
              cSel.removeAllRanges();
              cSel.addRange(r);
            }
          }
        } else if (cmd === 'codeblock') {
          var cbSel = window.getSelection();
          var chosenCode = cbSel && cbSel.rangeCount ? cbSel.toString() : '';
          var html = '<pre><code>' + escHtml(chosenCode || window.CLV.tr('代码内容')) + '</code></pre><p><br></p>';
          document.execCommand('insertHTML', false, html);
        } else if (cmd === 'hr') {
          document.execCommand('insertHTML', false, '<hr><p><br></p>');
        }
        syncRichToText();
        updateToolbarState();
      }

      for (var bi = 0; bi < buttons.length; bi++) {
        buttons[bi].addEventListener('mousedown', function (e) { e.preventDefault(); });
        buttons[bi].addEventListener('click', function () {
          var cmd = this.getAttribute('data-md-cmd');
          if (sourceMode) applySourceCmd(cmd);
          else applyRichCmd(cmd);
        });
      }

      if (linkOk) linkOk.addEventListener('click', commitLink);
      if (linkCancel) linkCancel.addEventListener('click', function () { closeLinkBar(true); });
      if (linkUrl) {
        linkUrl.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') { e.preventDefault(); commitLink(); }
          else if (e.key === 'Escape') { e.preventDefault(); closeLinkBar(true); }
        });
      }
      if (linkText) {
        linkText.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') { e.preventDefault(); commitLink(); }
          else if (e.key === 'Escape') { e.preventDefault(); closeLinkBar(true); }
        });
      }

      if (toggle) {
        toggle.addEventListener('change', function () {
          if (toggle.checked) {
            syncRichToText();
            applyMode(true, true);
          } else {
            applyMode(false, true);
          }
        });
      }

      rich.addEventListener('input', function () {
        syncRichToText();
        updateToolbarState();
      });

      rich.addEventListener('paste', function (e) {
        if (!e.clipboardData) return;
        e.preventDefault();
        var plain = e.clipboardData.getData('text/plain') || '';
        document.execCommand('insertText', false, plain);
        syncRichToText();
      });

      rich.addEventListener('keydown', function (e) {
        if ((e.ctrlKey || e.metaKey) && !e.altKey) {
          var k = e.key.toLowerCase();
          if (k === 'b') { e.preventDefault(); applyRichCmd('bold'); }
          else if (k === 'i') { e.preventDefault(); applyRichCmd('italic'); }
          else if (k === 'k') { e.preventDefault(); applyRichCmd('link'); }
        }
      });

      textarea.addEventListener('keydown', function (e) {
        if ((e.ctrlKey || e.metaKey) && !e.altKey) {
          var k = e.key.toLowerCase();
          if (k === 'b') { e.preventDefault(); applySourceCmd('bold'); }
          else if (k === 'i') { e.preventDefault(); applySourceCmd('italic'); }
          else if (k === 'k') { e.preventDefault(); applySourceCmd('link'); }
        }
      });

      textarea.addEventListener('input', updateCount);
      textarea.addEventListener('clv-md-sync', function () {
        rich.setAttribute('contenteditable', textarea.readOnly ? 'false' : 'true');
        wrap.classList.toggle('is-readonly', !!textarea.readOnly);
        if (!sourceMode) syncTextToRich();
        else updateCount();
      });

      document.addEventListener('selectionchange', function () {
        if (!sourceMode) updateToolbarState();
      });

      if (form) {
        form.addEventListener('submit', function (ev) {
          if (!sourceMode) syncRichToText();
          if (!textarea.value.trim() && form.id !== 'compose-form') {
            ev.preventDefault();
            if (CLV.toast) CLV.toast(window.CLV.tr('请填写内容'));
            (sourceMode ? textarea : rich).focus();
          }
        }, true);
      }

      applyMode(sourceMode, false);
    });
  }

  CLV.pages.compose = { initCompose: initCompose, initMarkdownEditors: initMarkdownEditors };
  CLV.registerInit('initCompose', initCompose);
  CLV.registerInit('initMarkdownEditors', initMarkdownEditors);
})();
