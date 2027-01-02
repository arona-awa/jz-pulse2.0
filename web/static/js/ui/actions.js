/* ClearLove 全局操作委托：data-confirm、点赞/举报/收藏/关注 */
(function () {
  'use strict';

  var CLV = (window.CLV = window.CLV || {});
  CLV.ui = CLV.ui || {};
  if (CLV.ui.actions) return;

  function handleClick(ev) {
    var like = ev.target.closest('.like-btn');
    if (like) {
      ev.preventDefault();
      if (like.disabled) return;
      like.disabled = true;
      var id = like.dataset.id;
      CLV.api('/api/v1/posts/' + id + '/like', { method: 'POST' })
        .then(function (r) {
          if (!r || !r.ok) { CLV.toast((r && r.msg) || window.CLV.tr('操作失败')); return; }
          var span = like.querySelector('.like-count');
          if (span) span.textContent = r.likes;
          like.classList.toggle('liked', !!r.liked);
        })
        .catch(function () { CLV.toast(window.CLV.tr('网络异常，请稍后重试')); })
        .then(function () { like.disabled = false; });
      return;
    }

    var rep = ev.target.closest('.report-btn');
    if (rep) {
      ev.preventDefault();
      var reason = prompt(window.CLV.tr('请填写举报理由（例如：广告、辱骂、违规内容）'));
      if (!reason) return;
      var fd = new FormData();
      fd.append('post_id', rep.dataset.id);
      fd.append('reason', reason);
      CLV.api('/api/v1/reports', { method: 'POST', body: fd }).then(function (r) {
        CLV.toast((r && r.msg) || (r.ok ? window.CLV.tr('举报已提交') : window.CLV.tr('举报失败')));
      });
      return;
    }

    var fav = ev.target.closest('.fav-btn');
    if (fav) {
      ev.preventDefault();
      if (fav.disabled) return;
      fav.disabled = true;
      CLV.api('/api/v1/posts/' + fav.dataset.id + '/favorite', { method: 'POST' })
        .then(function (r) {
          if (!r || !r.ok) { CLV.toast((r && r.msg) || window.CLV.tr('操作失败')); return; }
          fav.classList.toggle('is-fav', !!r.favorited);
          fav.setAttribute('aria-pressed', r.favorited ? 'true' : 'false');
          var c = fav.querySelector('.fav-count');
          if (c) c.textContent = r.favorites;
        })
        .catch(function () { CLV.toast(window.CLV.tr('网络异常，请稍后重试')); })
        .then(function () { fav.disabled = false; });
      return;
    }

    var follow = ev.target.closest('#follow-btn');
    if (follow) {
      ev.preventDefault();
      if (follow.disabled) return;
      follow.disabled = true;
      CLV.api('/api/v1/users/' + follow.dataset.id + '/follow', { method: 'POST' })
        .then(function (r) {
          if (!r || !r.ok) { CLV.toast((r && r.msg) || window.CLV.tr('操作失败')); return; }
          follow.classList.toggle('is-following', !!r.following);
          follow.textContent = r.following ? window.CLV.tr('已关注') : window.CLV.tr('+ 关注');
          follow.setAttribute('aria-pressed', r.following ? 'true' : 'false');
        })
        .catch(function () { CLV.toast(window.CLV.tr('网络异常，请稍后重试')); })
        .then(function () { follow.disabled = false; });
    }
  }

  function handleSubmit(ev) {
    var form = ev.target;
    if (!form || !form.matches || !form.matches('form[data-confirm]')) return;
    var msg = form.getAttribute('data-confirm') || '';
    if (!window.confirm(msg)) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  }

  function initActions() {
    if (document.__clvActionsBound) return;
    document.__clvActionsBound = true;
    document.addEventListener('click', handleClick);
    document.addEventListener('submit', handleSubmit, true);
  }

  CLV.ui.actions = { init: initActions, handleClick: handleClick, handleSubmit: handleSubmit };
  CLV.registerInit('initActions', initActions);
})();
