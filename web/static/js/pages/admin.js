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

    // 后台暗色 / 浅色一键切换（持久化到 localStorage，不改前台用户偏好）
    var themeBtn = document.getElementById('admin-theme-toggle');
    var themeLabel = document.getElementById('admin-theme-label');
    function isDarkNow() {
      var mode = document.documentElement.getAttribute('data-clv-cz-mode');
      if (mode === 'dark') return true;
      if (mode === 'light') return false;
      var t = document.documentElement.getAttribute('data-clv-theme');
      if (t === 'dark') return true;
      if (t === 'light') return false;
      return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    }
    function syncThemeBtn() {
      if (!themeBtn) return;
      var dark = isDarkNow();
      themeBtn.setAttribute('aria-pressed', dark ? 'true' : 'false');
      themeBtn.dataset.mode = dark ? 'dark' : 'light';
      if (themeLabel) themeLabel.textContent = window.CLV.tr(dark ? '浅色' : '深色');
    }
    if (themeBtn) {
      themeBtn.addEventListener('click', function () {
        var next = isDarkNow() ? 'light' : 'dark';
        document.documentElement.setAttribute('data-clv-theme', next);
        if (CLV.syncThemeAttrs) CLV.syncThemeAttrs();
        else document.documentElement.setAttribute('data-clv-cz-mode', next);
        try { localStorage.setItem('clv_admin_theme', next); } catch (e) { }
        syncThemeBtn();
      });
      syncThemeBtn();
    }

    // 桌面端侧栏宽度自由拖动调节（180px - 380px，双击重置为 216px，持久化到 localStorage）
    var resizer = document.getElementById('admin-side-resizer');
    if (resizer) {
      var MIN_W = 180, MAX_W = 380, DEF_W = 216;
      function setSideWidth(w, save) {
        var clamped = Math.max(MIN_W, Math.min(MAX_W, Math.round(w)));
        document.documentElement.style.setProperty('--admin-side-w', clamped + 'px');
        resizer.setAttribute('aria-valuenow', String(clamped));
        if (save) {
          try { localStorage.setItem('clv_admin_side_w', String(clamped)); } catch (e) { }
        }
        return clamped;
      }
      function currentSideWidth() {
        var raw = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--admin-side-w'), 10);
        return (raw >= MIN_W && raw <= MAX_W) ? raw : DEF_W;
      }
      resizer.setAttribute('aria-valuenow', String(currentSideWidth()));
      var dragging = false;
      resizer.addEventListener('pointerdown', function (ev) {
        if (!isDesktop() || ev.button !== 0) return;
        ev.preventDefault();
        dragging = true;
        document.body.classList.add('is-resizing-side');
        resizer.classList.add('is-active');
        if (resizer.setPointerCapture) {
          try { resizer.setPointerCapture(ev.pointerId); } catch (e) { }
        }
      });
      resizer.addEventListener('pointermove', function (ev) {
        if (!dragging) return;
        setSideWidth(ev.clientX, false);
      });
      function endResize(ev) {
        if (!dragging) return;
        dragging = false;
        document.body.classList.remove('is-resizing-side');
        resizer.classList.remove('is-active');
        setSideWidth(ev && typeof ev.clientX === 'number' ? ev.clientX : currentSideWidth(), true);
      }
      resizer.addEventListener('pointerup', endResize);
      resizer.addEventListener('pointercancel', endResize);
      resizer.addEventListener('dblclick', function () {
        if (!isDesktop()) return;
        setSideWidth(DEF_W, true);
      });
      resizer.addEventListener('keydown', function (ev) {
        if (!isDesktop()) return;
        if (ev.key === 'ArrowLeft') { ev.preventDefault(); setSideWidth(currentSideWidth() - 16, true); }
        else if (ev.key === 'ArrowRight') { ev.preventDefault(); setSideWidth(currentSideWidth() + 16, true); }
        else if (ev.key === 'Home') { ev.preventDefault(); setSideWidth(DEF_W, true); }
      });
    }

    // 面包屑：依据侧栏当前激活项与其分组自动回填顶栏位置
    var crumbCur = document.getElementById('admin-crumb-current');
    if (crumbCur) {
      var curLink = side.querySelector('.side-nav a.active') || side.querySelector('.side-foot a.active');
      if (curLink) {
        var grp = curLink.closest('.nav-group');
        var labelEl = curLink.querySelector('span');
        var pageLabel = (labelEl ? labelEl.textContent : curLink.textContent || '').trim();
        var grpLabel = grp ? (grp.getAttribute('data-group-label') || '') : '';
        crumbCur.textContent = grpLabel && grpLabel !== pageLabel ? (grpLabel + ' / ' + pageLabel) : pageLabel;
      } else {
        var h1 = document.querySelector('#admin-main h1.page-title');
        if (h1 && h1.textContent.trim()) crumbCur.textContent = h1.textContent.trim();
      }
    }

    // 侧栏菜单实时筛选 + Ctrl+K / Cmd+K 快速跳转 + 滚动位置记忆
    var filterInput = document.getElementById('admin-nav-filter');
    var navWrap = document.getElementById('admin-side-nav');
    var emptyTip = document.getElementById('admin-nav-empty');
    var quickBtn = document.getElementById('admin-quick-jump');
    if (navWrap) {
      var saveNavScroll = function () {
        try { sessionStorage.setItem('clv_admin_nav_scroll', String(navWrap.scrollTop)); } catch (e) { }
      };
      navWrap.addEventListener('scroll', saveNavScroll, { passive: true });
      navWrap.addEventListener('click', function (ev) {
        if (ev.target && ev.target.closest && ev.target.closest('a[href]')) saveNavScroll();
      });
    }
    function applyNavFilter() {
      if (!filterInput || !navWrap) return;
      var q = String(filterInput.value || '').trim().toLowerCase();
      var groups = navWrap.querySelectorAll('.nav-group');
      var totalVisible = 0;
      for (var gi = 0; gi < groups.length; gi++) {
        var g = groups[gi];
        var gLabel = (g.getAttribute('data-group-label') || '').toLowerCase();
        var items = g.querySelectorAll('a');
        var shown = 0;
        for (var ii = 0; ii < items.length; ii++) {
          var a = items[ii];
          var text = (a.textContent || '').toLowerCase();
          var href = (a.getAttribute('href') || '').toLowerCase();
          var match = !q || text.indexOf(q) >= 0 || gLabel.indexOf(q) >= 0 || href.indexOf(q) >= 0;
          a.hidden = !match;
          if (match) shown++;
        }
        g.hidden = shown === 0;
        totalVisible += shown;
      }
      if (emptyTip) emptyTip.hidden = totalVisible > 0;
    }
    function focusNavFilter() {
      if (!filterInput) return;
      if (!isDesktop() && !side.classList.contains('open')) openSide();
      try { filterInput.focus({ preventScroll: true }); } catch (e) { try { filterInput.focus(); } catch (e2) { } }
      filterInput.select();
    }
    if (filterInput) {
      filterInput.addEventListener('input', applyNavFilter);
      filterInput.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' && navWrap) {
          var firstVisible = navWrap.querySelector('a:not([hidden])');
          if (firstVisible) {
            ev.preventDefault();
            window.location.href = firstVisible.getAttribute('href');
          }
        } else if (ev.key === 'Escape' && filterInput.value) {
          ev.stopPropagation();
          filterInput.value = '';
          applyNavFilter();
        }
      });
    }
    if (quickBtn) {
      quickBtn.addEventListener('click', focusNavFilter);
    }
    document.addEventListener('keydown', function (ev) {
      if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && String(ev.key || '').toLowerCase() === 'k') {
        ev.preventDefault();
        focusNavFilter();
      }
    });

    // 网站设置页：分类标签筛选 + 未保存变更提示
    var tabBar = document.querySelector('[data-settings-tabs]');
    if (tabBar) {
      var tabs = tabBar.querySelectorAll('.admin-tab[data-tab]');
      var sections = document.querySelectorAll('[data-setting-section]');
      var saveBar = document.getElementById('admin-save-bar');
      var setForm = document.getElementById('admin-settings-form');
      var dirtyHint = document.getElementById('settings-dirty-hint');
      function selectTab(tab) {
        for (var ti = 0; ti < tabs.length; ti++) {
          var active = tabs[ti].getAttribute('data-tab') === tab;
          tabs[ti].classList.toggle('active', active);
          tabs[ti].setAttribute('aria-selected', active ? 'true' : 'false');
        }
        for (var si = 0; si < sections.length; si++) {
          var sec = sections[si].getAttribute('data-setting-section');
          sections[si].hidden = (tab !== 'all' && sec !== tab);
        }
        if (saveBar) {
          saveBar.hidden = (tab === 'team' || tab === 'themes');
        }
      }
      for (var bi = 0; bi < tabs.length; bi++) {
        tabs[bi].addEventListener('click', function () {
          selectTab(this.getAttribute('data-tab') || 'all');
        });
      }
      if (window.location.hash === '#developers') selectTab('team');
      else if (window.location.hash === '#oauth') selectTab('auth');
      if (setForm && saveBar) {
        var markDirty = function () {
          saveBar.classList.add('is-dirty');
          if (dirtyHint) dirtyHint.textContent = window.CLV.tr('有未保存的配置更改，请点击右侧「保存设置」生效');
        };
        setForm.addEventListener('input', markDirty);
        setForm.addEventListener('change', markDirty);
      }
    }

    // 仪表盘服务器资源环形仪表 + 实时走势图（每 5 秒轮询，切后台暂停）
    var metricsPanel = document.getElementById('server-metrics-panel');
    if (metricsPanel) {
      var RING_C = 213.63;
      function setGauge(prefix, pct, supported) {
        var box = document.getElementById('gauge-' + prefix);
        var ring = document.getElementById('m-' + prefix + '-ring');
        var val = document.getElementById('m-' + prefix + '-pct');
        if (!supported || pct < 0 || isNaN(pct)) {
          if (ring) ring.style.strokeDashoffset = String(RING_C);
          if (val) val.textContent = 'N/A';
          if (box) { box.classList.remove('is-warn', 'is-danger'); }
          return;
        }
        var p = Math.max(0, Math.min(100, Number(pct)));
        if (ring) ring.style.strokeDashoffset = String((RING_C * (1 - p / 100)).toFixed(2));
        if (val) val.textContent = p.toFixed(1) + '%';
        if (box) {
          box.classList.toggle('is-danger', p >= 90);
          box.classList.toggle('is-warn', p >= 80 && p < 90);
        }
      }
      function buildSparkPoints(arr) {
        if (!arr || !arr.length) return '';
        var list = arr.length === 1 ? [arr[0], arr[0]] : arr;
        var w = 320, topY = 12, botY = 100, span = botY - topY;
        var pts = [];
        for (var i = 0; i < list.length; i++) {
          var x = (i / (list.length - 1)) * w;
          var v = Math.max(0, Math.min(100, Number(list[i]) || 0));
          var y = botY - (v / 100) * span;
          pts.push(x.toFixed(1) + ',' + y.toFixed(1));
        }
        return pts.join(' ');
      }
      function renderHistory(cpuArr, memArr) {
        var cpuLine = document.getElementById('m-cpu-line');
        var cpuArea = document.getElementById('m-cpu-area');
        var memLine = document.getElementById('m-mem-line');
        var cPts = buildSparkPoints(cpuArr);
        if (cpuLine) cpuLine.setAttribute('points', cPts);
        if (cpuArea) cpuArea.setAttribute('points', cPts ? ('0,100 ' + cPts + ' 320,100') : '');
        if (memLine) memLine.setAttribute('points', buildSparkPoints(memArr));
      }
      function applyMetrics(m) {
        if (!m) return;
        setGauge('cpu', m.cpu_percent, m.cpu_supported);
        setGauge('mem', m.mem_percent, m.mem_supported);
        setGauge('disk', m.disk_percent, m.disk_supported);
        var el;
        if ((el = document.getElementById('m-cpu-sub')) && m.cpu_cores) el.textContent = m.cpu_cores + ' ' + window.CLV.tr('核心');
        if ((el = document.getElementById('m-mem-sub'))) el.textContent = m.mem_supported ? (m.mem_used + ' / ' + m.mem_total) : (window.CLV.tr('进程 ') + m.proc_mem);
        if ((el = document.getElementById('m-disk-sub')) && m.disk_supported) el.textContent = m.disk_used + ' / ' + m.disk_total;
        if ((el = document.getElementById('m-uptime')) && m.uptime) el.textContent = m.uptime;
        if ((el = document.getElementById('m-proc-mem')) && m.proc_mem) el.textContent = m.proc_mem;
        if ((el = document.getElementById('m-goroutines')) && typeof m.goroutines === 'number') el.textContent = String(m.goroutines);
        if ((el = document.getElementById('m-load')) && m.load_avg) el.textContent = m.load_avg;
        renderHistory(m.cpu_history || [], m.mem_history || []);
      }
      // 首屏立刻渲染服务端直出的环形进度
      var initCpu = parseFloat(metricsPanel.dataset.cpuPct);
      var initMem = parseFloat(metricsPanel.dataset.memPct);
      var initDisk = parseFloat(metricsPanel.dataset.diskPct);
      setGauge('cpu', initCpu, initCpu >= 0);
      setGauge('mem', initMem, initMem >= 0);
      setGauge('disk', initDisk, initDisk >= 0);

      function pollMetrics() {
        if (document.hidden || !CLV.api) return;
        CLV.api('/admin/api/metrics').then(function (r) {
          if (r && r.ok && r.metrics) applyMetrics(r.metrics);
        }, function () { });
      }
      pollMetrics();
      setInterval(pollMetrics, 5000);
    }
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
