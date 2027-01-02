/* ClearLove 个人主页：名片编辑、头像裁剪、绑定邮箱验证码 */
(function () {
  'use strict';

  var CLV = (window.CLV = window.CLV || {});
  CLV.pages = CLV.pages || {};
  if (CLV.pages.profile) return;

  var core = CLV.core;

  function initCardEditor() {
    var openBtn = document.getElementById('card-edit');
    var modal = document.getElementById('card-modal');
    if (!openBtn || !modal) return;
    var card = document.getElementById('profile-card');
    var titleEl = document.getElementById('profile-title');
    var bioEl = document.getElementById('profile-bio');
    var titleInput = document.getElementById('card-title-input');
    var bioInput = document.getElementById('card-bio-input');
    var styles = document.getElementById('card-styles');
    var status = document.getElementById('card-status');
    var closeBtn = document.getElementById('card-close');
    var timer = null;
    var coverEl = card ? card.querySelector('.profile-cover') : null;
    var coverPreview = document.getElementById('card-cover-preview');
    var coverEmpty = document.getElementById('card-cover-empty');
    var coverPick = document.getElementById('card-cover-pick');
    var coverInput = document.getElementById('card-cover-input');
    var coverRemove = document.getElementById('card-cover-remove');

    var modalCtrl = CLV.modal ? CLV.modal.bind(modal, {
      initialFocus: titleInput || closeBtn,
      onRequestClose: function () { close(); }
    }) : null;

    function setCover(url) {
      if (coverEl) coverEl.style.backgroundImage = url ? "url('" + url + "')" : '';
      if (coverPreview) coverPreview.style.backgroundImage = url ? "url('" + url + "')" : '';
      if (coverEmpty) coverEmpty.hidden = !!url;
      if (coverRemove) coverRemove.hidden = !url;
    }

    if (coverPick && coverInput) {
      coverPick.addEventListener('click', function () { coverInput.click(); });
      coverInput.addEventListener('change', function () {
        var file = coverInput.files && coverInput.files[0];
        if (!file) return;
        if (!/^image\/(jpeg|png|gif|webp)$/.test(file.type || '')) {
          CLV.toast(window.CLV.tr('请选择 JPG / PNG / GIF / WebP 图片'));
          coverInput.value = '';
          return;
        }
        if (file.size > 10 * 1024 * 1024) {
          CLV.toast(window.CLV.tr('封面图片不能超过 10MB'));
          coverInput.value = '';
          return;
        }
        var fd = new FormData();
        fd.append('cover', file, file.name || 'cover.jpg');
        coverPick.disabled = true;
        CLV.api('/api/card/cover', { method: 'POST', body: fd }).then(function (r) {
          coverPick.disabled = false;
          coverInput.value = '';
          if (!r || !r.ok) {
            CLV.toast((r && r.msg) || window.CLV.tr('封面上传失败'));
            return;
          }
          setCover(r.cover);
          CLV.toast(window.CLV.tr('封面已更新'));
        }).catch(function () {
          coverPick.disabled = false;
          coverInput.value = '';
          CLV.toast(window.CLV.tr('网络异常，请稍后重试'));
        });
      });
    }
    if (coverRemove) {
      coverRemove.addEventListener('click', function () {
        coverRemove.disabled = true;
        CLV.api('/api/card/cover/remove', { method: 'POST' }).then(function (r) {
          coverRemove.disabled = false;
          if (!r || !r.ok) {
            CLV.toast((r && r.msg) || window.CLV.tr('移除失败'));
            return;
          }
          setCover('');
          CLV.toast(window.CLV.tr('封面已移除'));
        }).catch(function () {
          coverRemove.disabled = false;
          CLV.toast(window.CLV.tr('网络异常，请稍后重试'));
        });
      });
    }

    function close() {
      if (modalCtrl) modalCtrl.close();
      else {
        modal.hidden = true;
        document.body.classList.remove('modal-open');
      }
    }
    function open() {
      if (status) status.textContent = window.CLV.tr('修改后立即生效，自动保存');
      if (modalCtrl) modalCtrl.open();
      else {
        modal.hidden = false;
        document.body.classList.add('modal-open');
      }
    }
    function selectedStyle() {
      var b = styles ? styles.querySelector('button.active') : null;
      return b ? b.getAttribute('data-style') : 'aurora';
    }

    function applyLive() {
      var title = titleInput ? titleInput.value : '';
      var bio = bioInput ? bioInput.value : '';
      if (card) card.setAttribute('data-style', selectedStyle());
      if (titleEl) {
        titleEl.textContent = title;
        titleEl.hidden = !title.trim();
      }
      if (bioEl) {
        bioEl.textContent = bio;
        bioEl.hidden = !bio.trim();
      }
    }

    function persist() {
      clearTimeout(timer);
      timer = setTimeout(function () {
        if (status) status.textContent = window.CLV.tr('保存中…');
        CLV.api('/api/card', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: titleInput ? titleInput.value.trim() : '',
            bio: bioInput ? bioInput.value.trim() : '',
            style: selectedStyle()
          })
        }).then(function (r) {
          if (!status) return;
          status.textContent = (r && r.ok) ? window.CLV.tr('已保存') : ((r && r.msg) || window.CLV.tr('保存失败'));
        }).catch(function () {
          if (status) status.textContent = window.CLV.tr('保存失败');
        });
      }, 400);
    }

    openBtn.addEventListener('click', open);
    if (closeBtn) closeBtn.addEventListener('click', close);
    modal.addEventListener('click', function (ev) {
      if (ev.target === modal || ev.target.hasAttribute('data-card-close')) close();
    });
    if (styles) {
      styles.addEventListener('click', function (ev) {
        var b = ev.target.closest('button[data-style]');
        if (!b) return;
        var btns = styles.querySelectorAll('button');
        for (var i = 0; i < btns.length; i++) {
          var on = btns[i] === b;
          btns[i].classList.toggle('active', on);
          btns[i].setAttribute('aria-pressed', on ? 'true' : 'false');
        }
        applyLive();
        persist();
      });
    }
    if (titleInput) {
      titleInput.addEventListener('input', function () {
        applyLive();
        persist();
      });
    }
    if (bioInput) {
      bioInput.addEventListener('input', function () {
        applyLive();
        persist();
      });
    }
  }

  function initAvatarEditor() {
    var pick = document.getElementById('avatar-pick');
    var input = document.getElementById('avatar-input');
    var modal = document.getElementById('avatar-modal');
    var stage = document.getElementById('avatar-stage');
    var canvas = document.getElementById('avatar-canvas');
    if (!pick || !input || !modal || !stage || !canvas) return;

    var ctx = canvas.getContext('2d');
    var VIEW = canvas.width;
    var OUTPUT = 256;
    var zoom = document.getElementById('avatar-zoom');
    var saveBtn = document.getElementById('avatar-save');
    var cancelBtn = document.getElementById('avatar-cancel');

    var img = null;
    var scale = 1, minScale = 1, ox = 0, oy = 0;
    var dragging = false, startX = 0, startY = 0, startOx = 0, startOy = 0;
    var objURL = '';

    var modalCtrl = CLV.modal ? CLV.modal.bind(modal, {
      initialFocus: saveBtn,
      onRequestClose: function () { close(); }
    }) : null;

    function clamp() {
      var w = img.naturalWidth * scale, h = img.naturalHeight * scale;
      ox = w <= VIEW ? (VIEW - w) / 2 : Math.min(0, Math.max(VIEW - w, ox));
      oy = h <= VIEW ? (VIEW - h) / 2 : Math.min(0, Math.max(VIEW - h, oy));
    }

    function draw() {
      if (!img) return;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.clearRect(0, 0, VIEW, VIEW);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, VIEW, VIEW);
      ctx.drawImage(img, ox, oy, img.naturalWidth * scale, img.naturalHeight * scale);
    }

    function setScale(next, ax, ay) {
      if (!img) return;
      next = Math.min(minScale * 3, Math.max(minScale, next));
      var k = next / scale;
      ox = ax - (ax - ox) * k;
      oy = ay - (ay - oy) * k;
      scale = next;
      clamp();
      draw();
      if (zoom) zoom.value = String(Math.round((scale / minScale - 1) * 50));
    }

    function open(file) {
      if (!/^image\/(jpeg|png|gif|webp)$/.test(file.type || '')) {
        CLV.toast(window.CLV.tr('请选择 JPG / PNG / GIF / WebP 图片'));
        input.value = '';
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        CLV.toast(window.CLV.tr('头像图片不能超过 10MB'));
        input.value = '';
        return;
      }
      if (objURL) URL.revokeObjectURL(objURL);
      objURL = URL.createObjectURL(file);
      var im = new Image();
      im.onload = function () {
        img = im;
        minScale = Math.max(VIEW / im.naturalWidth, VIEW / im.naturalHeight);
        scale = minScale;
        ox = (VIEW - im.naturalWidth * scale) / 2;
        oy = (VIEW - im.naturalHeight * scale) / 2;
        if (zoom) zoom.value = '0';
        draw();
        if (modalCtrl) modalCtrl.open();
        else {
          modal.hidden = false;
          document.body.classList.add('modal-open');
        }
        if (saveBtn) saveBtn.focus();
      };
      im.onerror = function () { CLV.toast(window.CLV.tr('图片读取失败，请换一张试试')); input.value = ''; };
      im.src = objURL;
    }

    function close() {
      if (modalCtrl) modalCtrl.close();
      else {
        modal.hidden = true;
        document.body.classList.remove('modal-open');
      }
      input.value = '';
      img = null;
      if (objURL) { URL.revokeObjectURL(objURL); objURL = ''; }
    }

    function applyAvatar(url) {
      var cur = document.getElementById('avatar-current');
      if (cur) {
        if (cur.tagName === 'IMG') {
          cur.src = url;
        } else {
          var big = core.el('img', 'avatar big');
          big.id = 'avatar-current';
          big.src = url;
          big.alt = cur.textContent || '';
          big.loading = 'lazy';
          big.decoding = 'async';
          cur.parentNode.replaceChild(big, cur);
        }
      }
      var cards = document.querySelectorAll('.masonry .post-card .card-head .avatar');
      for (var i = 0; i < cards.length; i++) {
        var node = cards[i];
        if (node.tagName === 'IMG') { node.src = url; continue; }
        var ni = core.el('img', 'avatar');
        ni.src = url;
        ni.alt = node.textContent || '';
        ni.loading = 'lazy';
        ni.decoding = 'async';
        node.parentNode.replaceChild(ni, node);
      }
      var headerAvatar = document.querySelector('.pulse-avatar img');
      if (headerAvatar) headerAvatar.src = url;
      var meta = document.querySelector('meta[name="clv-user-avatar"]');
      if (meta) meta.setAttribute('content', url);
    }

    pick.addEventListener('click', function () { input.click(); });
    var quick = document.getElementById('avatar-quick');
    if (quick) quick.addEventListener('click', function () { input.click(); });
    input.addEventListener('change', function () {
      if (input.files && input.files[0]) open(input.files[0]);
    });
    if (cancelBtn) cancelBtn.addEventListener('click', close);
    modal.addEventListener('click', function (ev) { if (ev.target === modal) close(); });

    var dragRaf = 0, dragX = 0, dragY = 0, dragPending = false;
    function applyDrag() {
      dragRaf = 0;
      if (!dragging || !img || !dragPending) return;
      dragPending = false;
      var rect = stage.getBoundingClientRect();
      var k = VIEW / Math.max(1, rect.width);
      ox = startOx + (dragX - startX) * k;
      oy = startOy + (dragY - startY) * k;
      clamp();
      draw();
    }
    stage.addEventListener('pointerdown', function (ev) {
      if (!img) return;
      if (dragRaf) { cancelAnimationFrame(dragRaf); dragRaf = 0; }
      dragPending = false;
      dragging = true;
      stage.classList.add('dragging');
      startX = ev.clientX; startY = ev.clientY;
      startOx = ox; startOy = oy;
      if (stage.setPointerCapture) {
        try { stage.setPointerCapture(ev.pointerId); } catch (e) { }
      }
      ev.preventDefault();
    });
    stage.addEventListener('pointermove', function (ev) {
      if (!dragging || !img) return;
      dragX = ev.clientX; dragY = ev.clientY;
      dragPending = true;
      if (!dragRaf) dragRaf = requestAnimationFrame(applyDrag);
    }, { passive: true });
    function endDrag() {
      if (!dragging) return;
      if (dragRaf) { cancelAnimationFrame(dragRaf); dragRaf = 0; }
      if (dragPending) applyDrag();
      dragging = false;
      stage.classList.remove('dragging');
    }
    stage.addEventListener('pointerup', endDrag);
    stage.addEventListener('pointercancel', endDrag);
    stage.addEventListener('lostpointercapture', endDrag);

    stage.addEventListener('wheel', function (ev) {
      if (!img) return;
      ev.preventDefault();
      var rect = stage.getBoundingClientRect();
      var ax = (ev.clientX - rect.left) * (VIEW / rect.width);
      var ay = (ev.clientY - rect.top) * (VIEW / rect.height);
      setScale(scale * Math.exp(-ev.deltaY * 0.0015), ax, ay);
    }, { passive: false });

    if (zoom) {
      zoom.addEventListener('input', function () {
        if (!img) return;
        var v = parseInt(zoom.value, 10) || 0;
        setScale(minScale * (1 + v / 50), VIEW / 2, VIEW / 2);
      });
    }

    stage.addEventListener('dblclick', function () {
      if (!img) return;
      scale = minScale;
      ox = (VIEW - img.naturalWidth * scale) / 2;
      oy = (VIEW - img.naturalHeight * scale) / 2;
      if (zoom) zoom.value = '0';
      draw();
    });

    if (saveBtn) {
      saveBtn.addEventListener('click', function () {
        if (!img) return;
        var out = document.createElement('canvas');
        out.width = out.height = OUTPUT;
        out.getContext('2d').drawImage(canvas, 0, 0, VIEW, VIEW, 0, 0, OUTPUT, OUTPUT);
        saveBtn.disabled = true;
        out.toBlob(function (blob) {
          if (!blob) {
            saveBtn.disabled = false;
            CLV.toast(window.CLV.tr('裁剪失败，请重试'));
            return;
          }
          var fd = new FormData();
          fd.append('avatar', blob, 'avatar.jpg');
          CLV.api('/profile/avatar', { method: 'POST', body: fd }).then(function (r) {
            saveBtn.disabled = false;
            if (!r || !r.ok) {
              CLV.toast((r && r.msg) || window.CLV.tr('上传失败，请稍后重试'));
              return;
            }
            applyAvatar(r.avatar);
            close();
            CLV.toast(window.CLV.tr('头像已更新'));
          }).catch(function () {
            saveBtn.disabled = false;
            CLV.toast(window.CLV.tr('网络异常，请稍后重试'));
          });
        }, 'image/jpeg', 0.92);
      });
    }
  }

  function initBindEmail() {
    var btn = document.getElementById('bind-email-send');
    var input = document.getElementById('bind-email-input');
    if (!btn || !input) return;
    var status = document.getElementById('bind-email-status');
    var original = btn.textContent || window.CLV.tr('发送验证码');
    var timer = null;

    function setStatus(msg, kind) {
      if (!status) {
        if (msg && kind === 'err') CLV.toast(msg);
        return;
      }
      status.textContent = msg || '';
      status.classList.remove('is-ok', 'is-err');
      if (kind) status.classList.add('is-' + kind);
    }

    function startCooldown(seconds) {
      var left = seconds;
      btn.disabled = true;
      btn.textContent = left + window.CLV.tr(' 秒后重发');
      timer = setInterval(function () {
        left--;
        if (left <= 0) {
          clearInterval(timer);
          timer = null;
          btn.disabled = false;
          btn.textContent = original;
          return;
        }
        btn.textContent = left + window.CLV.tr(' 秒后重发');
      }, 1000);
    }

    btn.addEventListener('click', function () {
      if (btn.disabled) return;
      var email = (input.value || '').trim();
      if (!email) {
        setStatus(window.CLV.tr('请先填写邮箱'), 'err');
        input.focus();
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        setStatus(window.CLV.tr('邮箱格式不正确，请检查后重试'), 'err');
        input.focus();
        return;
      }
      btn.disabled = true;
      setStatus(window.CLV.tr('正在发送验证码…'));
      var fd = new FormData();
      fd.append('email', email);
      CLV.api('/profile/email/code', { method: 'POST', body: fd }).then(function (r) {
        if (!r || !r.ok) {
          setStatus((r && r.msg) || window.CLV.tr('发送失败'), 'err');
          btn.disabled = false;
          return;
        }
        setStatus(r.msg || window.CLV.tr('验证码已发送，请查收邮箱'), 'ok');
        startCooldown(60);
      }).catch(function () {
        setStatus(window.CLV.tr('发送失败，请检查网络后重试'), 'err');
        btn.disabled = false;
      });
    });
  }

  CLV.pages.profile = {
    initCardEditor: initCardEditor,
    initAvatarEditor: initAvatarEditor,
    initBindEmail: initBindEmail
  };
  CLV.registerInit('initCardEditor', initCardEditor);
  CLV.registerInit('initAvatarEditor', initAvatarEditor);
  CLV.registerInit('initBindEmail', initBindEmail);
})();
