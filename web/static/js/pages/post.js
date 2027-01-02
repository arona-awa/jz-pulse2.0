/* ClearLove 帖子详情：评论提交、回复、加载更早评论 */
(function () {
  'use strict';

  var CLV = (window.CLV = window.CLV || {});
  CLV.pages = CLV.pages || {};
  if (CLV.pages.post) return;

  var core = CLV.core;

  function initCommentForm() {
    var form = document.getElementById('comment-form');
    if (!form) return;
    var list = document.getElementById('comment-list');
    var parentInput = document.getElementById('comment-parent');
    var replyTip = document.getElementById('comment-reply-tip');
    var totalEl = document.getElementById('comment-total');
    var moreBtn = document.getElementById('comment-more');

    function clearReply() {
      if (parentInput) parentInput.value = '0';
      if (replyTip) { replyTip.hidden = true; replyTip.textContent = ''; }
    }

    document.addEventListener('click', function (ev) {
      var rb = ev.target.closest('.reply-btn');
      if (!rb) return;
      if (parentInput) parentInput.value = rb.dataset.id || '0';
      if (replyTip) {
        replyTip.hidden = false;
        replyTip.textContent = window.CLV.tr('正在回复 @') + (rb.dataset.nick || '匿名') + window.CLV.tr('（再次点击其它回复可切换，提交后自动取消）');
      }
      var ta = form.querySelector('textarea[name=content]');
      if (ta) { ta.focus(); }
    });

    function commentNode(c, isReply) {
      var item = core.el('div', 'comment-item' + (isReply ? ' reply-item' : ''));
      if (c.id) item.dataset.id = c.id;
      item.appendChild(core.avatarEl(c.nickname, c.avatar, 'small'));
      var body = core.el('div', 'comment-body');
      var nick = core.el('span', 'nickname', c.nickname || '匿名');
      body.appendChild(nick);
      if (c.level) body.appendChild(core.el('span', 'level-badge lv' + c.level, 'Lv' + c.level));
      body.appendChild(core.el('p', '', c.content || ''));
      body.appendChild(core.el('time', '', core.formatTime(c.created_at)));
      var rb = core.el('button', 'reply-btn', window.CLV.tr('回复'));
      rb.type = 'button'; rb.dataset.id = c.id || ''; rb.dataset.nick = c.nickname || '';
      body.appendChild(rb);
      if (c.replies && c.replies.length) {
        var box = core.el('div', 'comment-replies');
        c.replies.forEach(function (r) { box.appendChild(commentNode(r, true)); });
        body.appendChild(box);
      }
      item.appendChild(body);
      return item;
    }

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var fd = new FormData(form);
      fd.append('post_id', form.dataset.post);
      var btn = form.querySelector('button[type=submit]');
      btn.disabled = true;
      var parentID = parentInput ? parentInput.value : '0';
      CLV.api('/api/v1/comments', { method: 'POST', body: fd }).then(function (r) {
        btn.disabled = false;
        if (!r || !r.ok) { CLV.toast((r && r.msg) || window.CLV.tr('评论失败')); return; }
        var empty = list.querySelector('.empty');
        if (empty) empty.remove();
        var node = commentNode({
          id: r.id, nickname: fd.get('nickname') || '匿名',
          content: fd.get('content') || '', created_at: new Date().toISOString(),
          parent_id: Number(parentID) || 0
        }, Number(parentID) > 0);
        if (Number(parentID) > 0) {
          var target = list.querySelector('.comment-item[data-id="' + parentID + '"] .comment-body');
          if (target) {
            var replies = target.querySelector('.comment-replies');
            if (!replies) { replies = core.el('div', 'comment-replies'); target.appendChild(replies); }
            replies.appendChild(node);
          } else {
            list.appendChild(node);
          }
        } else {
          list.appendChild(node);
        }
        if (totalEl) totalEl.textContent = String((parseInt(totalEl.textContent, 10) || 0) + 1);
        form.reset();
        clearReply();
      }).catch(function () { btn.disabled = false; CLV.toast(window.CLV.tr('网络异常，请稍后重试')); });
    });

    if (moreBtn && list) {
      moreBtn.addEventListener('click', function () {
        if (moreBtn.disabled) return;
        var cursor = moreBtn.dataset.cursor || '0';
        var original = moreBtn.textContent;
        moreBtn.disabled = true;
        moreBtn.setAttribute('aria-busy', 'true');
        moreBtn.textContent = window.CLV.tr('加载中…');
        function restore() {
          if (!moreBtn.isConnected) return;
          moreBtn.disabled = false;
          moreBtn.removeAttribute('aria-busy');
          moreBtn.textContent = original;
        }
        CLV.api('/api/v1/posts/' + list.dataset.post + '/comments?before=' + encodeURIComponent(cursor) + '&limit=20')
          .then(function (r) {
            if (!r || !r.ok) {
              CLV.toast((r && r.msg) || window.CLV.tr('加载失败'));
              restore();
              return;
            }
            var rows = r.comments || [];
            var frag = document.createDocumentFragment();
            rows.forEach(function (c) { frag.appendChild(commentNode(c, false)); });
            list.insertBefore(frag, list.firstChild);
            if (r.cursor) moreBtn.dataset.cursor = r.cursor;
            if (!r.cursor || rows.length === 0) {
              moreBtn.remove();
              return;
            }
            restore();
          }).catch(function () {
            CLV.toast(window.CLV.tr('网络异常'));
            restore();
          });
      });
    }
  }

  CLV.pages.post = { initCommentForm: initCommentForm };
  CLV.registerInit('initCommentForm', initCommentForm);
})();
