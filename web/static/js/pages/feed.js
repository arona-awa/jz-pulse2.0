/* ClearLove 首页/话题页：瀑布流、无限滚动、预取、插件钩子与话题栏 */
(function () {
  'use strict';

  var CLV = (window.CLV = window.CLV || {});
  CLV.pages = CLV.pages || {};
  if (CLV.pages.feed) return;

  var core = CLV.core;
  var ICONS = core.icons;

  function coinSrc(tipped) {
    if (CLV.tip && CLV.tip.coinIconSrc) return CLV.tip.coinIconSrc(tipped);
    return '/static/' + (tipped ? 'coin-red.svg' : 'coin.svg') + '?v=' + (CLV.version || '');
  }

  function tippedAuthor(userID) {
    if (CLV.tip && CLV.tip.isTippedAuthor) return CLV.tip.isTippedAuthor(userID);
    var n = Number(userID) || 0;
    return !!n && (CLV.tippedAuthors || []).indexOf(n) >= 0;
  }

  function mediaEl(src, isVideo) {
    if (isVideo) {
      var v = core.el('video', 'video');
      v.src = src; v.controls = true; v.preload = 'metadata';
      return v;
    }
    var img = core.el('img', 'media');
    img.loading = 'lazy';
    img.decoding = 'async';
    img.alt = window.CLV.tr('帖子图片');
    img.src = src;
    return img;
  }

  function postPreview(p) {
    return p.isMarkdown ? stripMarkdown(p.content || '') : (p.content || '');
  }

  function stripMarkdown(s) {
    if (!s) return '';
    return String(s)
      .replace(/```[a-zA-Z0-9_-]*\n?([\s\S]*?)```/g, '$1')
      .replace(/\[([^\]]+)\]\((?:https?:\/\/|\/)[^)\s]+\)/g, '$1')
      .replace(/^\s{0,3}#{1,4}\s+/gm, '')
      .replace(/^\s{0,3}(?:---+|\*\*\*+|___+)\s*$/gm, '')
      .replace(/^\s{0,3}>\s?/gm, '')
      .replace(/^\s{0,3}(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s+)?/gm, '')
      .replace(/`([^`]+)`|\*\*([^*]+)\*\*|__([^_]+)__|~~([^~]+)~~|\*([^*\n]+)\*/g, function (_, a, b, c, d, e) {
        return a || b || c || d || e || '';
      })
      .replace(/\n{2,}/g, '\n')
      .trim();
  }

  function initStories(posts) {
    const strip = document.querySelector('.story-strip');
    if (!strip || strip.dataset.ready) return;
    strip.dataset.ready = 'true';
    const dots = document.querySelector('.story-dots');
    posts.filter(p => p.images && p.images.length).slice(0, 3).forEach(p => {
      const a = core.el('a', 'story-panel');
      a.href = '/post/' + p.id;
      a.appendChild(mediaEl(p.images[0], false));
      a.appendChild(core.el('span', '', postPreview(p) || p.nickname || CLV.tr('帖子详情')));
      strip.appendChild(a);
    });
    if (strip.children.length < 2) return;
    Array.from(strip.children).forEach((slide,i) => {
      const dot = core.el('button');
      dot.type = 'button';
      dot.setAttribute('aria-label', (i+1) + ' · ' + slide.textContent.slice(0,42));
      dot.setAttribute('aria-pressed', String(i === 0));
      dot.onclick = () => strip.scrollTo({left:i * strip.clientWidth, behavior:CLV.motion.ok() ? 'smooth':'auto'});
      dots.appendChild(dot);
    });
    strip.addEventListener('scroll', () => {
      const current = Math.round(strip.scrollLeft / strip.clientWidth);
      Array.from(dots.children).forEach((b,i) => b.setAttribute('aria-pressed',String(i === current)));
    },{passive:true});
  }

  function cardEl(p) {
    var art = core.el('article', 'card post-card');

    var head = core.el('div', 'card-head');
    var av = core.avatarEl(p.nickname, p.avatar);
    if (p.user_id) {
      var avLink = core.el('a', 'avatar-link');
      avLink.href = '/u/' + p.user_id;
      avLink.title = window.CLV.tr('查看主页');
      avLink.appendChild(av);
      head.appendChild(avLink);
    } else {
      head.appendChild(av);
    }
    var meta = core.el('div', 'meta');
    var nick;
    if (p.user_id) {
      nick = core.el('a', 'nickname', p.nickname || '匿名');
      nick.href = '/u/' + p.user_id;
    } else {
      nick = core.el('span', 'nickname', p.nickname || '匿名');
    }
    var nickRow = core.el('div', 'nick-row');
    nickRow.appendChild(nick);
    var levelNum = parseInt(p.level, 10) || 0;
    if (levelNum > 0) {
      nickRow.appendChild(core.el('span', 'level-badge lv' + levelNum, 'Lv' + levelNum));
    } else if (!p.user_id && (!p.nickname || p.nickname === '匿名')) {
      nickRow.appendChild(core.el('span', 'level-badge anon', '匿名'));
    }
    var badges = p.badges || [];
    for (var bi = 0; bi < badges.length; bi++) {
      nickRow.appendChild(core.el('span', 'post-badge', badges[bi]));
    }
    meta.appendChild(nickRow);
    var t = core.el('time', '', core.formatTime(p.created_at));
    meta.appendChild(t);
    head.appendChild(meta);
    art.appendChild(head);

    var link = core.el('a', 'card-link');
    link.href = '/post/' + p.id;
    if (p.topic) {
      var chip = core.el('span', 'chip', '# ' + p.topic);
      chip.style.marginBottom = '6px';
      link.appendChild(chip);
    }
    const plain = !(p.images && p.images.length || p.videos && p.videos.length);
    if (plain) {
      link.classList.add('note-cover');
      link.dataset.tint = String(p.id % 5);
    }
    link.appendChild(core.el('p', 'content', postPreview(p)));
    if (p.images && p.images.length) {
      var grid = core.el('div', 'media-grid media-' + Math.min(p.images.length, 4));
      grid.appendChild(mediaEl(p.images[0], false));
      link.appendChild(grid);
    }
    else if (p.videos && p.videos.length) {
      link.appendChild(mediaEl(p.videos[0], true));
    }
    const count = (p.images || []).length + (p.videos || []).length;
    if (count > 1) link.appendChild(core.el('span', 'media-total', '+' + (count - 1)));
    art.appendChild(link);

    var cmts = p.comments || [];
    if (cmts.length) {
      var box = core.el('div', 'preview-comments');
      for (var k = 0; k < cmts.length; k++) {
        var row = core.el('p');
        row.appendChild(core.el('span', 'pc-nick', (cmts[k].nickname || '匿名') + '：'));
        row.appendChild(document.createTextNode(cmts[k].content || ''));
        box.appendChild(row);
      }
      if (p.comment_count > cmts.length) {
        var all = core.el('a', 'view-all', window.CLV.tr('查看全部 ') + p.comment_count + window.CLV.tr(' 条评论'));
        all.href = '/post/' + p.id;
        box.appendChild(all);
      }
      art.appendChild(box);
    }

    var acts = core.el('div', 'card-actions');
    var like = core.el('button', 'act like-btn');
    like.type = 'button';
    like.dataset.id = p.id;
    like.appendChild(core.svgIcon(ICONS.heart, 17));
    like.appendChild(core.el('span', 'like-count', p.likes || 0));
    acts.appendChild(like);
    var cm = core.el('a', 'act');
    cm.href = link.href + '#comments';
    cm.setAttribute('aria-label', CLV.tr('评论'));
    cm.appendChild(core.svgIcon(ICONS.comment, 17));
    cm.appendChild(document.createTextNode(p.comment_count || 0));
    acts.appendChild(cm);
    var coinCount = Number(p.coins) || 0;
    var tipped = tippedAuthor(p.user_id);
    var canTip = window.CLV && window.CLV.userID && p.user_id && Number(p.user_id) !== Number(window.CLV.userID) && !tipped;
    var coinEl = canTip ? core.el('button', 'act coin-btn') : core.el('span', 'act coin-stat');
    if (canTip) {
      coinEl.type = 'button';
      coinEl.dataset.tip = '1';
      coinEl.dataset.post = p.id;
      coinEl.dataset.user = p.user_id;
      coinEl.title = window.CLV.tr('投币支持');
      coinEl.setAttribute('aria-label', window.CLV.tr('投币支持'));
    } else if (tipped) {
      coinEl.classList.add('is-tipped');
      coinEl.dataset.user = p.user_id;
      coinEl.title = window.CLV.tr('已支持过该作者');
      coinEl.setAttribute('aria-label', window.CLV.tr('已支持过该作者'));
    } else {
      coinEl.title = window.CLV.tr('帖子投币数');
    }
    var coinImg = core.el('img');
    coinImg.src = coinSrc(tipped);
    coinImg.alt = '';
    coinImg.decoding = 'async';
    coinEl.appendChild(coinImg);
    var coinNum = core.el('span', 'coin-count', coinCount);
    coinNum.dataset.post = p.id;
    coinEl.appendChild(coinNum);
    acts.appendChild(coinEl);
    art.appendChild(acts);

    art.addEventListener('click', function (ev) {
      if (ev.target.closest('button, a, video')) return;
      window.location.href = '/post/' + p.id;
    });
    applyCardHooks(art, p);
    return art;
  }

  function applyCardHooks(art, p) {
    var hooks = window.CLV && window.CLV.hooks;
    if (!hooks) return;
    (hooks.cardHtml || []).forEach(function (fn) {
      try {
        var extra = fn('', p);
        if (extra) {
          var box = core.el('div', 'clv-plugin-card-extra');
          box.innerHTML = extra;
          art.appendChild(box);
        }
      } catch (e) { }
    });
    (hooks.cardEl || []).forEach(function (fn) { try { fn(art, p); } catch (e) { } });
    (hooks.afterRender || []).forEach(function (fn) { try { fn(art, p); } catch (e) { } });
  }

  var SKELETON_CARDS = 4;

  function skeletonCard() {
    var card = core.el('div', 'card feed-skeleton-card');
    card.setAttribute('aria-hidden', 'true');
    card.appendChild(core.el('span', 'skeleton sk-line sk-title'));
    card.appendChild(core.el('span', 'skeleton sk-line'));
    card.appendChild(core.el('span', 'skeleton sk-media'));
    card.appendChild(core.el('span', 'skeleton sk-line sk-short'));
    return card;
  }

  function staggerCards(nodes) {
    if (!nodes || !nodes.length) return;
    if (CLV.motion && typeof CLV.motion.ok === 'function' && !CLV.motion.ok()) return;
    for (var i = 0; i < nodes.length; i++) {
      (function (node, index) {
        node.classList.add('is-entering');
        node.style.setProperty('--stagger-index', String(index));
        var done = false;
        function finish() {
          if (done) return;
          done = true;
          node.classList.remove('is-entering');
          node.style.removeProperty('--stagger-index');
          node.removeEventListener('animationend', onEnd);
        }
        function onEnd(ev) {
          if (ev.target !== node) return;
          finish();
        }
        node.addEventListener('animationend', onEnd);
        setTimeout(finish, 520);
      })(nodes[i], Math.min(i, 5));
    }
  }

  function initMasonry() {
    var box = document.getElementById('masonry');
    if (!box) return;
    var state = document.getElementById('load-state');
    var sentinel = document.getElementById('sentinel');
    var topic = box.dataset.topic || '';
    var last = 0, loading = false, done = false;
    var io = null;
    var PAGE = 10;
    var skeletonOn = false;

    function setMasonryBusy(on) {
      if (on) box.setAttribute('aria-busy', 'true');
      else box.removeAttribute('aria-busy');
    }

    function showSkeleton() {
      if (skeletonOn) return;
      skeletonOn = true;
      var frag = document.createDocumentFragment();
      for (var i = 0; i < SKELETON_CARDS; i++) frag.appendChild(skeletonCard());
      box.appendChild(frag);
    }

    function clearSkeleton() {
      if (!skeletonOn) return;
      skeletonOn = false;
      var nodes = box.querySelectorAll('.feed-skeleton-card');
      for (var i = 0; i < nodes.length; i++) nodes[i].parentNode.removeChild(nodes[i]);
    }

    function nearBottom() {
      return window.innerHeight + window.scrollY > document.body.offsetHeight - 500;
    }

    function kick() {
      if (io && sentinel && sentinel.parentNode) {
        io.unobserve(sentinel);
        io.observe(sentinel);
      } else if (!io && nearBottom()) {
        load();
      }
    }

    function finish(msg) {
      done = true;
      clearSkeleton();
      setMasonryBusy(false);
      state.classList.remove('is-loading', 'is-retry');
      state.removeAttribute('role');
      state.removeAttribute('tabindex');
      state.textContent = msg;
      if (sentinel) sentinel.remove();
      if (io) { io.disconnect(); io = null; }
    }

    function load() {
      if (loading || done) return;
      loading = true;
      setMasonryBusy(true);
      if (last === 0) showSkeleton();
      state.classList.remove('is-retry');
      state.classList.add('is-loading');
      state.setAttribute('role', 'status');
      state.removeAttribute('tabindex');
      state.textContent = window.CLV.tr('加载中...');
      var url = '/api/v1/posts?before=' + last + '&limit=' + PAGE + '&topic=' + encodeURIComponent(topic);
      var req;
      if (last === 0 && !topic && window.__clvFeedPrefetch) {
        var prefetched = window.__clvFeedPrefetch;
        window.__clvFeedPrefetch = null;
        req = Promise.resolve(prefetched).then(function (text) {
          var data = null;
          if (typeof text === 'string' && text) {
            try { data = JSON.parse(text); } catch (e) { data = null; }
          }
          if (data && typeof data === 'object' && ('ok' in data || Array.isArray(data.posts))) {
            return data;
          }
          return CLV.api(url);
        }, function () {
          return CLV.api(url);
        });
      } else {
        req = CLV.api(url);
      }
      req
        .then(function (r) {
          loading = false;
          clearSkeleton();
          setMasonryBusy(false);
          state.classList.remove('is-loading');
          if (!r || !r.ok) {
            state.classList.add('is-retry');
            state.setAttribute('role', 'button');
            state.tabIndex = 0;
            state.textContent = window.CLV.tr('加载失败，点击重试');
            return;
          }
          var posts = r.posts || [];
          if (!last) initStories(posts);
          var added = [];
          posts.forEach(function (p) {
            var card = cardEl(p);
            box.appendChild(card);
            added.push(card);
          });
          staggerCards(added);
          if (posts.length) last = posts[posts.length - 1].id;
          if (posts.length < PAGE) {
            finish(last ? window.CLV.tr('已经到底啦') : window.CLV.tr('暂无帖子'));
            return;
          }
          state.textContent = '';
          kick();
        })
        .catch(function () {
          loading = false;
          clearSkeleton();
          setMasonryBusy(false);
          state.classList.remove('is-loading');
          state.classList.add('is-retry');
          state.setAttribute('role', 'button');
          state.tabIndex = 0;
          state.textContent = window.CLV.tr('网络异常，点击重试');
        });
    }

    state.addEventListener('click', function () {
      if (state.classList.contains('is-retry') && !loading && !done) load();
    });
    state.addEventListener('keydown', function (e) {
      if ((e.key === 'Enter' || e.key === ' ') && state.classList.contains('is-retry')) {
        e.preventDefault();
        load();
      }
    });

    if (sentinel && 'IntersectionObserver' in window) {
      io = new IntersectionObserver(function (entries) {
        if (entries[0].isIntersecting) load();
      }, { rootMargin: '400px' });
      io.observe(sentinel);
    } else {
      window.addEventListener('scroll', function () { if (nearBottom()) load(); }, { passive: true });
    }
    load();
  }

  function initTopicBar() {
    var bar = document.querySelector('.topic-bar');
    var chips = document.getElementById('topic-chips');
    var toggle = document.getElementById('topic-toggle');
    if (!bar || !chips || !toggle) return;
    var total = parseInt(bar.getAttribute('data-total'), 10) || 0;
    var shown = chips.querySelectorAll('a.chip[data-topic]').length;
    var current = chips.querySelector('.active');
    if (current) chips.scrollLeft = Math.max(0, current.offsetLeft - chips.offsetLeft - 18);
    if (total <= shown) { toggle.hidden = true; return; }
    toggle.hidden = false;
    var label = toggle.querySelector('span');
    var expanded = false, loaded = false, loading = false;

    function addTopics(list) {
      var known = {};
      Array.prototype.forEach.call(chips.querySelectorAll('a.chip[data-topic]'), function (a) {
        known[a.getAttribute('data-topic')] = 1;
      });
      (list || []).forEach(function (t) {
        if (!t || !t.name || known[t.name]) return;
        var a = document.createElement('a');
        a.className = 'chip chip-extra';
        a.setAttribute('data-topic', t.name);
        a.href = '/topic/' + encodeURIComponent(t.name);
        a.textContent = '# ' + t.name;
        chips.appendChild(a);
        known[t.name] = 1;
      });
    }
    function load() {
      if (loaded || loading) return;
      loading = true;
      CLV.api('/api/v1/topics', {
        credentials: 'same-origin',
        headers: { 'Accept': 'application/json' }
      })
        .then(function (d) { if (d && d.topics) { addTopics(d.topics); loaded = true; } })
        .catch(function () { })
        .then(function () { loading = false; });
    }
    function expand() {
      expanded = true;
      chips.classList.add('expanded');
      toggle.setAttribute('aria-expanded', 'true');
      if (label) label.textContent = window.CLV.tr('收起');
      load();
    }
    function collapse() {
      expanded = false;
      chips.classList.remove('expanded');
      toggle.setAttribute('aria-expanded', 'false');
      if (label) label.textContent = window.CLV.tr('展开');
      chips.scrollLeft = 0;
    }
    toggle.addEventListener('click', function () { expanded ? collapse() : expand(); });

    chips.addEventListener('wheel', function (e) {
      if (expanded) return;
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      e.preventDefault();
      chips.scrollLeft += e.deltaY;
    }, { passive: false });

    var act = chips.querySelector('.chip.active');
    if (act) chips.scrollLeft = Math.max(0, act.offsetLeft - (chips.clientWidth - act.offsetWidth) / 2);
  }

  CLV.pages.feed = { cardEl: cardEl, applyCardHooks: applyCardHooks, initMasonry: initMasonry, initTopicBar: initTopicBar };
  CLV.registerInit('initMasonry', initMasonry);
  CLV.registerInit('initTopicBar', initTopicBar);
})();
