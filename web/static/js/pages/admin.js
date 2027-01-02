/* ClearLove 后台：巡查、迁移、侧栏抽屉、self-update 与捐赠弹层 */
(function () {
  'use strict';

  var CLV = (window.CLV = window.CLV || {});
  CLV.pages = CLV.pages || {};
  if (CLV.pages.admin) return;

  var core = CLV.core;

  function initPatrol() {
    var overlay = document.getElementById('patrol-overlay');
    if (!overlay) return;
    var btn = document.getElementById('patrol-btn');
    var ring = document.getElementById('patrol-ring');
    var CIRC = 326.7;
    var timer = null;

    function setBusy(on) {
      if (on) {
        overlay.setAttribute('aria-busy', 'true');
        if (btn) btn.setAttribute('aria-busy', 'true');
      } else {
        overlay.removeAttribute('aria-busy');
        if (btn) btn.removeAttribute('aria-busy');
      }
    }

    function txt(id, v) { var e = document.getElementById(id); if (e) e.textContent = v; }

    function render(p, percent) {
      if (ring) ring.style.strokeDashoffset = String(CIRC * (1 - (percent || 0) / 100));
      txt('patrol-pct', percent || 0);
      txt('patrol-total', p.total || 0);
      txt('patrol-done', p.done || 0);
      txt('patrol-keep', p.kept || 0);
      txt('patrol-hide', p.hidden || 0);
      txt('patrol-del', p.deleted || 0);
      var bar = document.getElementById('patrol-bar');
      if (bar) bar.style.transform = 'scaleX(' + Math.max(0, Math.min(100, Number(percent) || 0)) / 100 + ')';
      var sub = document.getElementById('patrol-sub');
      if (sub) {
        sub.textContent = p.stage || window.CLV.tr('正在准备');
        if (p.running) {
          var d = core.el('span', 'dots');
          d.appendChild(core.el('i')); d.appendChild(core.el('i')); d.appendChild(core.el('i'));
          sub.appendChild(d);
        }
      }
      if (p.current && p.running) {
        var cur = document.getElementById('patrol-sub');
        if (cur) cur.title = window.CLV.tr('当前检查：') + p.current;
      }
    }

    function finish(p) {
      setBusy(false);
      var card = document.getElementById('patrol-card');
      if (card) card.classList.add('scan-done');
      txt('patrol-title', window.CLV.tr('巡查完成'));
      var sub = document.getElementById('patrol-sub');
      if (sub) sub.textContent = p.message || window.CLV.tr('本轮巡查已结束');
      var fin = document.getElementById('patrol-finish');
      if (fin) fin.hidden = false;
      if (timer) { clearInterval(timer); timer = null; }
      var hb = document.getElementById('patrol-hide-btn');
      if (hb) hb.hidden = true;
    }

    function poll() {
      if (document.hidden) return;
      CLV.api('/admin/reports/patrol/status').then(function (r) {
        if (!r || !r.ok || !r.progress) return;
        var p = r.progress;
        render(p, r.percent);
        if (!p.running) finish(p);
      });
    }

    function startPolling() {
      poll();
      if (timer) clearInterval(timer);
      timer = setInterval(poll, 1000);
    }

    function reset() {
      setBusy(true);
      var card = document.getElementById('patrol-card');
      if (card) card.classList.remove('scan-done');
      txt('patrol-title', window.CLV.tr('AI 智能巡查中'));
      var hb = document.getElementById('patrol-hide-btn');
      if (hb) hb.hidden = false;
      var fin = document.getElementById('patrol-finish');
      if (fin) fin.hidden = true;
      render({ total: 0, done: 0, running: true, stage: window.CLV.tr('正在启动巡查') }, 0);
    }

    var form = document.getElementById('patrol-form');
    if (form) {
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        if (btn) btn.disabled = true;
        reset();
        overlay.hidden = false;
        CLV.api('/admin/reports/patrol', { method: 'POST' }).then(function (r) {
          if (btn) btn.disabled = false;
          if (!r || !r.ok) {
            overlay.hidden = true;
            setBusy(false);
            CLV.toast((r && r.msg) || window.CLV.tr('巡查启动失败'));
            return;
          }
          startPolling();
        }, function () {
          if (btn) btn.disabled = false;
          overlay.hidden = true;
          setBusy(false);
          CLV.toast(window.CLV.tr('网络异常，请稍后重试'));
        });
      });
    }

    var hideBtn = document.getElementById('patrol-hide-btn');
    if (hideBtn) {
      hideBtn.addEventListener('click', function () { overlay.hidden = true; setBusy(false); });
    }
    var finBtn = document.getElementById('patrol-finish');
    if (finBtn) {
      finBtn.addEventListener('click', function () { window.location.reload(); });
    }

    if (overlay.dataset.running === '1') {
      overlay.hidden = false;
      setBusy(true);
      startPolling();
    }
  }

  var donateCtrl = null;

  function ensureDonateCtrl() {
    if (donateCtrl) return donateCtrl;
    var m = document.getElementById('donate-modal');
    if (!m || !CLV.modal) return null;
    donateCtrl = CLV.modal.bind(m, {
      initialFocus: function () { return m.querySelector('.modal-box button'); },
      onRequestClose: function () { window.closeDonate(); }
    });
    return donateCtrl;
  }

  window.openDonate = function () {
    var ctrl = ensureDonateCtrl();
    if (ctrl) ctrl.open();
  };
  window.closeDonate = function () {
    if (donateCtrl) {
      donateCtrl.close();
      return;
    }
    var m = document.getElementById('donate-modal');
    if (m) {
      m.hidden = true;
      document.body.classList.remove('modal-open');
    }
  };

  function initAdmin() {
    ensureDonateCtrl();
    var activeNav = document.querySelectorAll('.side-nav a.active, .side-foot a.active');
    for (var ai = 0; ai < activeNav.length; ai++) activeNav[ai].setAttribute('aria-current', 'page');
    var toggle = document.getElementById('side-toggle');
    var side = document.getElementById('sidebar');
    if (!toggle || !side) return;
    var desktopMql = window.matchMedia ? window.matchMedia('(min-width: 1025px)') : null;

    function isDesktop() { return !!(desktopMql && desktopMql.matches); }
    function links() {
      var all = side.querySelectorAll('a[href], button:not([disabled])');
      var out = [];
      for (var i = 0; i < all.length; i++) {
        if (all[i].getClientRects && all[i].getClientRects().length) out.push(all[i]);
      }
      return out;
    }
    function syncExpanded() {
      toggle.setAttribute('aria-expanded', side.classList.contains('open') && !isDesktop() ? 'true' : 'false');
    }
    function closeSide(restoreFocus) {
      var wasOpen = side.classList.contains('open');
      side.classList.remove('open');
      toggle.setAttribute('aria-expanded', 'false');
      if (wasOpen && restoreFocus) {
        try { toggle.focus({ preventScroll: true }); }
        catch (e) { try { toggle.focus(); } catch (e2) { } }
      }
    }
    function openSide() {
      if (isDesktop()) return;
      side.classList.add('open');
      toggle.setAttribute('aria-expanded', 'true');
      var items = links();
      if (items.length) {
        try { items[0].focus({ preventScroll: true }); }
        catch (e) { try { items[0].focus(); } catch (e2) { } }
      }
    }

    toggle.addEventListener('click', function () {
      if (side.classList.contains('open')) closeSide(false);
      else openSide();
    });

    document.addEventListener('click', function (ev) {
      if (isDesktop() || !side.classList.contains('open')) return;
      if (side.contains(ev.target) || toggle.contains(ev.target)) return;
      closeSide(false);
    });

    document.addEventListener('keydown', function (ev) {
      if (isDesktop() || !side.classList.contains('open')) return;
      if (ev.key === 'Escape' || ev.key === 'Esc') {
        ev.preventDefault();
        closeSide(true);
        return;
      }
      if (ev.key === 'Tab') {
        var items = links();
        if (!items.length) return;
        var first = items[0];
        var last = items[items.length - 1];
        if (!side.contains(document.activeElement)) {
          ev.preventDefault();
          (ev.shiftKey ? last : first).focus();
        } else if (ev.shiftKey && document.activeElement === first) {
          ev.preventDefault();
          last.focus();
        } else if (!ev.shiftKey && document.activeElement === last) {
          ev.preventDefault();
          first.focus();
        }
      }
    });

    if (desktopMql) {
      var onMediaChange = function () { if (isDesktop()) closeSide(false); };
      if (typeof desktopMql.addEventListener === 'function') desktopMql.addEventListener('change', onMediaChange);
      else if (typeof desktopMql.addListener === 'function') desktopMql.addListener(onMediaChange);
    }
    syncExpanded();
  }

  function initMigrate() {
    var form = document.getElementById('migrate-form');
    if (!form) return;
    var fileInput = document.getElementById('migrate-file');
    var btn = document.getElementById('migrate-start');
    var bar = document.getElementById('migrate-progress');
    var okBox = document.getElementById('migrate-ok');
    var errBox = document.getElementById('migrate-err');
    var resultCard = document.getElementById('migrate-result');
    var resultBody = document.getElementById('migrate-result-body');
    var timer = null;

    function setBar(pct) {
      if (!bar) return;
      var v = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
      bar.hidden = false;
      bar.setAttribute('aria-valuenow', String(v));
      var span = bar.firstElementChild;
      if (span) span.style.transform = 'scaleX(' + v / 100 + ')';
    }
    function hideBar() { if (bar) bar.hidden = true; }
    function setBtnBusy(on) {
      if (!btn) return;
      if (on) btn.setAttribute('aria-busy', 'true');
      else btn.removeAttribute('aria-busy');
    }
    function idleBtn() { if (btn) { btn.disabled = false; setBtnBusy(false); btn.textContent = window.CLV.tr('开始迁移'); } }
    function showErr(msg) {
      if (errBox) { errBox.textContent = msg; errBox.hidden = false; }
      if (okBox) okBox.hidden = true;
    }

    function renderStats(st, dry) {
      if (!resultCard || !resultBody) return;
      var rows = [
        [window.CLV.tr('数据来源'), st.source === 'mysqldump' ? window.CLV.tr('MySQL 导出文件') : window.CLV.tr('SQLite 数据库')],
        [window.CLV.tr('帖子'), st.posts], [window.CLV.tr('评论'), st.comments], [window.CLV.tr('话题'), st.topics],
        [window.CLV.tr('点赞补齐'), st.likes], [window.CLV.tr('媒体文件'), st.media],
        [window.CLV.tr('公告'), st.notices], [window.CLV.tr('用户'), st.users], [window.CLV.tr('管理员'), st.admins],
        [window.CLV.tr('封禁名单'), st.bans], [window.CLV.tr('举报'), st.reports],
        [window.CLV.tr('跳过（已存在）'), st.skipped], [window.CLV.tr('媒体文件缺失'), st.missing], [window.CLV.tr('关联失效已忽略'), st.no_post_ref]
      ];
      var html = '<table class="table"><tbody>';
      for (var i = 0; i < rows.length; i++) {
        html += '<tr><td>' + rows[i][0] + '</td><td><b>' + rows[i][1] + '</b></td></tr>';
      }
      html += '</tbody></table>';
      html += dry
        ? ('<p class="form-ok">' + window.CLV.tr("以上为试运行结果，未写入任何数据。确认无误后，取消勾选「试运行」再执行一次即可正式导入。") + '</p>')
        : ('<p class="form-ok">' + window.CLV.tr("迁移完成，刷新前台即可看到数据。若媒体文件缺失较多，请检查旧版 uploads 目录路径是否正确。") + '</p>');
      resultBody.innerHTML = html;
      resultCard.hidden = false;
    }

    function poll() {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', '/admin/migrate/status');
      xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
      xhr.onload = function () {
        var st = {};
        try { st = JSON.parse(xhr.responseText); } catch (e) { return; }
        if (st.running) { setBar(70); return; }
        if (timer) { clearInterval(timer); timer = null; }
        hideBar();
        idleBtn();
        if (st.err) { showErr(window.CLV.tr('迁移失败：') + st.err); return; }
        if (st.stats) {
          if (okBox) { okBox.textContent = st.dry_run ? window.CLV.tr('试运行完成') : window.CLV.tr('迁移执行完成'); okBox.hidden = false; }
          renderStats(st.stats, st.dry_run);
        }
      };
      xhr.send();
    }

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (errBox) errBox.hidden = true;
      if (okBox) okBox.hidden = true;
      if (fileInput && !fileInput.files.length) { showErr(window.CLV.tr('请选择旧版数据库文件')); return; }
      if (resultCard) resultCard.hidden = true;

      var fd = new FormData(form);
      var xhr = new XMLHttpRequest();
      xhr.open('POST', '/admin/migrate/start');
      xhr.setRequestHeader('X-CSRF-Token', CLV.csrf || '');
      xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
      if (btn) { btn.disabled = true; setBtnBusy(true); btn.textContent = window.CLV.tr('上传中...'); }
      xhr.upload.onprogress = function (e) {
        if (e.lengthComputable) setBar(Math.round(e.loaded / e.total * 100));
      };
      xhr.upload.onload = function () { if (btn) btn.textContent = window.CLV.tr('迁移中...'); };
      xhr.onload = function () {
        var r = {};
        try { r = JSON.parse(xhr.responseText); } catch (e) { }
        if (xhr.status !== 200 || !r.ok) {
          hideBar();
          idleBtn();
          showErr(r.msg || window.CLV.tr('启动迁移失败'));
          return;
        }
        setBar(70);
        if (timer) clearInterval(timer);
        timer = setInterval(poll, 1200);
        poll();
      };
      xhr.onerror = function () { hideBar(); idleBtn(); showErr(window.CLV.tr('网络异常，请稍后重试')); };
      xhr.send(fd);
    });
  }

  function initSelfUpdate() {
    var btn = document.getElementById('self-update-btn');
    if (!btn) return;
    var msg = document.getElementById('self-update-msg');

    btn.addEventListener('click', function () {
      if (!confirm('确定立即更新到最新版本吗？\\n更新过程中服务会短暂重启（原地换载，一般 1-2 秒）。')) return;
      btn.disabled = true;
      btn.setAttribute('aria-busy', 'true');
      msg.textContent = window.CLV.tr('正在下载并校验新版本，请勿关闭页面…');
      CLV.api('/admin/update/apply', { method: 'POST' })
        .then(function (res) {
          btn.removeAttribute('aria-busy');
          if (res && res.ok) {
            msg.textContent = (res.msg || window.CLV.tr('更新完成')) + window.CLV.tr('，3 秒后自动刷新…');
            setTimeout(function () { location.reload(); }, 3000);
          } else {
            msg.textContent = (res && res.msg) || window.CLV.tr('更新失败');
            btn.disabled = false;
          }
        })
        .catch(function () {
          btn.removeAttribute('aria-busy');
          msg.textContent = window.CLV.tr('连接中断：若由重启所致，说明更新可能已成功，请刷新页面查看版本');
          btn.disabled = false;
        });
    });
  }

  CLV.pages.admin = {
    initPatrol: initPatrol,
    initAdmin: initAdmin,
    initMigrate: initMigrate,
    initSelfUpdate: initSelfUpdate
  };
  CLV.registerInit('initPatrol', initPatrol);
  CLV.registerInit('initAdmin', initAdmin);
  CLV.registerInit('initMigrate', initMigrate);
  CLV.registerInit('initSelfUpdate', initSelfUpdate);
})();
