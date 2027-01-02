/* ClearLove 投币支持：原 app.js 投币弹层，复用 modal 的锁/焦点/Esc 与 motion 降级 */
(function () {
  'use strict';

  var CLV = (window.CLV = window.CLV || {});
  CLV.ui = CLV.ui || {};
  if (CLV.ui.tip) return;

  function coinIconSrc(tipped) {
    var file = tipped ? 'coin-red.svg' : 'coin.svg';
    return '/static/' + file + '?v=' + ((window.CLV && window.CLV.version) || '');
  }

  function isTippedAuthor(userID) {
    var n = Number(userID) || 0;
    return !!n && (window.CLV && (window.CLV.tippedAuthors || []).indexOf(n) >= 0);
  }

  function markCoinTipped(node) {
    if (!node) return;
    node.classList.add('is-tipped');
    node.removeAttribute('data-tip');
    node.title = window.CLV.tr('已支持过该作者');
    node.setAttribute('aria-label', window.CLV.tr('已支持过该作者'));
    var img = node.querySelector('img');
    if (img) img.src = coinIconSrc(true);
  }

  function initTip() {
    var modal = document.getElementById('tip-modal');
    if (!modal) return;
    var balanceText = document.getElementById('tip-balance-text');
    var stage = document.getElementById('tip-stage');
    var lightning = document.getElementById('tip-lightning');
    var carousel = modal.querySelector('.tip-carousel');
    var likeBox = document.getElementById('tip-like');
    var msg = document.getElementById('tip-msg');
    var options = Array.prototype.slice.call(modal.querySelectorAll('.tip-option'));
    var selected = 1;
    var busy = false;
    var FX_MS = 460; // 与 CSS --clv-duration-slow(420ms) 对齐并留 40ms 余量
    var targetPost = 0;
    var targetUser = 0;
    var balanceTenths = Number(window.CLV && window.CLV.coinBalance) || 0;
    var tracking = false;
    var startX = 0, startY = 0;

    var modalCtrl = CLV.modal ? CLV.modal.bind(modal, {
      bodyClass: 'tip-open',
      initialFocus: stage,
      delay: 30,
      canClose: function () { return !busy; },
      onRequestClose: function () { closeTip(); }
    }) : null;

    function fmtCoins(t) {
      t = Number(t) || 0;
      return t % 10 === 0 ? String(t / 10) : (t / 10).toFixed(1);
    }
    function renderBalance() {
      if (balanceText) balanceText.textContent = fmtCoins(balanceTenths);
      if (window.CLV) window.CLV.coinBalance = balanceTenths;
    }
    function renderSelection() {
      var wrap = modal.querySelector('.tip-options');
      if (wrap) {
        wrap.classList.toggle('is-coin-1', selected === 1);
        wrap.classList.toggle('is-coin-2', selected === 2);
      }
      options.forEach(function (o) {
        var on = Number(o.dataset.coins) === selected;
        o.classList.toggle('is-selected', on);
        o.setAttribute('aria-pressed', on ? 'true' : 'false');
        o.classList.toggle('is-unaffordable', balanceTenths < Number(o.dataset.coins) * 10);
      });
    }
    function alignSelection() {
      if (stage) stage.style.setProperty('--tip-target-x', '50%');
      if (lightning) lightning.style.left = '50%';
    }
    function setSelected(n) {
      if (n !== 1 && n !== 2) return;
      selected = n;
      renderSelection();
      requestAnimationFrame(alignSelection);
    }
    function setMsg(text, isError) {
      if (!msg) return;
      msg.textContent = text || '';
      msg.classList.toggle('is-error', !!isError);
    }
    function openTip(postID, userID) {
      if (!window.CLV || !window.CLV.userID) {
        window.location.href = '/user?next=' + encodeURIComponent(window.location.pathname + window.location.search);
        return;
      }
      if (!postID || !userID || Number(userID) === Number(window.CLV.userID)) return;
      targetPost = postID;
      targetUser = userID;
      busy = false;
      setSelected(1);
      if (likeBox) likeBox.checked = false;
      if (stage) stage.classList.remove('is-tossing');
      clearLightning();
      setMsg('');
      balanceTenths = Number(window.CLV.coinBalance) || 0;
      renderBalance();
      if (modalCtrl) modalCtrl.open();
      else {
        modal.hidden = false;
        document.body.classList.add('tip-open');
        setTimeout(function () { try { if (stage) stage.focus(); } catch (e) { } }, 30);
      }
      requestAnimationFrame(alignSelection);
      CLV.api('/api/v1/coins').then(function (r) {
        if (r && r.ok && typeof r.balance_tenths === 'number') {
          balanceTenths = r.balance_tenths;
          renderBalance();
          renderSelection();
        }
      });
    }
    function closeTip() {
      if (busy) return;
      if (modalCtrl) modalCtrl.close();
      else {
        modal.hidden = true;
        document.body.classList.remove('tip-open');
      }
      if (stage) stage.classList.remove('is-tossing');
      clearLightning();
      setMsg('');
    }
    function clearLightning() {
      if (!lightning) return;
      lightning.classList.remove('is-active');
      lightning.innerHTML = '';
    }
    function spawnEffect() {
      if (CLV.motion && typeof CLV.motion.ok === 'function' && !CLV.motion.ok()) return;
      if (!stage) return;
      stage.classList.add('is-tossing');
      var selectedCard = modal.querySelector('.tip-option[data-coins="' + selected + '"]');
      if (selectedCard) {
        selectedCard.classList.add('is-hit');
        setTimeout(function () { selectedCard.classList.remove('is-hit'); }, FX_MS);
      }
      if (lightning) {
        lightning.innerHTML = '';
        lightning.classList.add('is-active');
        var NS = 'http://www.w3.org/2000/svg';
        var svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('viewBox', '0 0 300 300');
        svg.setAttribute('class', 'tip-arc-svg');
        for (var i = 0; i < 8; i++) {
          var angle = (i * 45 + Math.random() * 24) * Math.PI / 180;
          var startR = 68;
          var pts = [[150 + Math.cos(angle) * startR, 150 + Math.sin(angle) * startR]];
          var r = startR;
          for (var k = 1; k <= 4; k++) {
            r += 17 + Math.random() * 20;
            var a = angle + (Math.random() - .5) * .42;
            pts.push([150 + Math.cos(a) * r, 150 + Math.sin(a) * r]);
          }
          var d = 'M' + pts.map(function (pt) { return pt[0].toFixed(1) + ' ' + pt[1].toFixed(1); }).join(' L');
          var glow = document.createElementNS(NS, 'path');
          glow.setAttribute('d', d); glow.setAttribute('class', 'tip-arc-glow');
          var core = document.createElementNS(NS, 'path');
          core.setAttribute('d', d); core.setAttribute('class', 'tip-arc-core');
          svg.appendChild(glow); svg.appendChild(core);
          if (i % 2 === 0) {
            var start = pts[2];
            var ba = angle + (Math.random() > .5 ? .8 : -.8);
            var bd = 'M' + start[0].toFixed(1) + ' ' + start[1].toFixed(1) +
              ' L' + (start[0] + Math.cos(ba) * 32).toFixed(1) + ' ' + (start[1] + Math.sin(ba) * 32).toFixed(1) +
              ' L' + (start[0] + Math.cos(ba + .2) * 58).toFixed(1) + ' ' + (start[1] + Math.sin(ba + .2) * 58).toFixed(1);
            var branch = document.createElementNS(NS, 'path');
            branch.setAttribute('d', bd); branch.setAttribute('class', 'tip-arc-core');
            svg.appendChild(branch);
          }
        }
        lightning.appendChild(svg);
        setTimeout(function () {
          if (lightning) { lightning.classList.remove('is-active'); lightning.innerHTML = ''; }
        }, FX_MS);
      }
      for (var j = 0; j < 4; j++) {
        var coin = document.createElement('img');
        coin.className = 'tip-coin-pop';
        coin.src = '/static/coin.svg?v=' + ((window.CLV && window.CLV.version) || '');
        coin.alt = '';
        coin.decoding = 'async';
        coin.style.left = (45 + Math.random() * 10) + '%';
        coin.style.top = '27%';
        coin.style.setProperty('--dx', (Math.random() * 120 - 60).toFixed(0) + 'px');
        coin.style.setProperty('--dy', (-50 - Math.random() * 55).toFixed(0) + 'px');
        stage.appendChild(coin);
        (function (node) { setTimeout(function () { if (node.parentNode) node.remove(); }, FX_MS); })(coin);
      }
      setTimeout(function () { stage.classList.remove('is-tossing'); }, FX_MS);
    }
    function submitTip() {
      if (busy) return;
      var cost = selected * 10;
      if (balanceTenths < cost) {
        setMsg(window.CLV.tr('硬币不足，每天会自动获得 1 枚硬币，漏天访问会补齐'), true);
        return;
      }
      busy = true;
      setMsg(window.CLV.tr('投币中...'));
      spawnEffect();
      CLV.api('/api/v1/posts/' + targetPost + '/tip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ coins: selected, with_like: !!(likeBox && likeBox.checked) })
      }).then(function (r) {
        if (!r || !r.ok) {
          busy = false;
          var errMsg = (r && r.msg) || window.CLV.tr('投币失败，请稍后再试');
          setMsg(errMsg, true);
          if (errMsg.indexOf(window.CLV.tr('已经支持过')) >= 0) disableTipAuthor(targetUser);
          return;
        }
        balanceTenths = r.balance_tenths;
        renderBalance();
        renderSelection();
        var xp = Number(r.sender_xp) || 0;
        setMsg(window.CLV.tr('投币成功') + (xp > 0 ? window.CLV.tr('，获得 ') + xp + window.CLV.tr(' 经验') : window.CLV.tr('（今日投币经验已达上限）')));
        document.querySelectorAll('.coin-count[data-post="' + targetPost + '"]').forEach(function (node) {
          node.textContent = r.post_coins;
        });
        disableTipAuthor(targetUser);
        if (r.liked) {
          var likeBtn = document.querySelector('.like-btn[data-id="' + targetPost + '"]');
          if (likeBtn) {
            var count = likeBtn.querySelector('.like-count');
            if (count) count.textContent = r.likes;
            likeBtn.classList.add('liked');
          }
        }
        var reduce = CLV.motion && typeof CLV.motion.ok === 'function' && !CLV.motion.ok();
        setTimeout(function () {
          busy = false;
          closeTip();
        }, reduce ? 0 : FX_MS);
      }).catch(function () {
        busy = false;
        setMsg(window.CLV.tr('网络异常，请稍后再试'), true);
      });
    }

    options.forEach(function (o) {
      o.addEventListener('click', function () { setSelected(Number(o.dataset.coins)); });
    });
    modal.querySelectorAll('[data-tip-nav]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setSelected(Number(btn.dataset.tipNav) < 0 ? 1 : 2);
      });
    });
    modal.querySelectorAll('[data-tip-close]').forEach(function (node) {
      node.addEventListener('click', closeTip);
    });
    if (stage) {
      stage.addEventListener('keydown', function (e) {
        if ((e.key === 'Enter' || e.key === ' ') && !modal.hidden) {
          e.preventDefault();
          submitTip();
        }
      });
    }
    var cStartX = 0, cTracking = false;
    if (carousel) {
      carousel.addEventListener('pointerdown', function (e) {
        if (e.button !== undefined && e.button !== 0) return;
        cTracking = true;
        cStartX = e.clientX;
      });
      carousel.addEventListener('pointerup', function (e) {
        if (!cTracking) return;
        cTracking = false;
        var dx = e.clientX - cStartX;
        if (Math.abs(dx) > 34) setSelected(dx > 0 ? 1 : 2);
      });
      carousel.addEventListener('pointercancel', function () { cTracking = false; });
    }
    if (stage) {
      stage.addEventListener('pointerdown', function (e) {
        if (e.button !== undefined && e.button !== 0) return;
        tracking = true;
        startX = e.clientX;
        startY = e.clientY;
      });
      stage.addEventListener('pointerup', function (e) {
        if (!tracking) return;
        tracking = false;
        var dx = e.clientX - startX;
        var dy = e.clientY - startY;
        if (dy < -38 && Math.abs(dy) > Math.abs(dx)) {
          submitTip();
        } else if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
          setSelected(dx > 0 ? 1 : 2);
        } else if (Math.abs(dx) < 9 && Math.abs(dy) < 9) {
          submitTip();
        }
      });
      stage.addEventListener('pointercancel', function () { tracking = false; });
    }
    document.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-tip]');
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      openTip(btn.dataset.post, btn.dataset.user);
    });
    function disableTipAuthor(userID) {
      var n = Number(userID);
      if (!n) return;
      var list = window.CLV.tippedAuthors = window.CLV.tippedAuthors || [];
      if (list.indexOf(n) < 0) list.push(n);
      document.querySelectorAll('.coin-btn[data-user="' + n + '"], .coin-stat[data-user="' + n + '"]')
        .forEach(markCoinTipped);
    }
    (window.CLV.tippedAuthors || []).forEach(function (id) { disableTipAuthor(id); });
    window.addEventListener('resize', alignSelection);
    renderBalance();
    renderSelection();
  }

  CLV.tip = {
    coinIconSrc: coinIconSrc,
    isTippedAuthor: isTippedAuthor,
    markCoinTipped: markCoinTipped
  };
  CLV.ui.tip = { init: initTip, coinIconSrc: coinIconSrc, isTippedAuthor: isTippedAuthor };
  CLV.registerInit('initTip', initTip);
})();
