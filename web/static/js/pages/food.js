/* ClearLove 必吃榜：图片预览、验证码键盘刷新与星级评分 */
(function () {
  'use strict';

  var CLV = (window.CLV = window.CLV || {});
  CLV.pages = CLV.pages || {};
  if (CLV.pages.food) return;

  function initFoodImagePreview() {
    var input = document.getElementById('food-image-input');
    var wrap = document.getElementById('food-image-preview');
    var img = document.getElementById('food-image-preview-img');
    if (!input || !wrap || !img) return;
    var lastURL = null;
    input.addEventListener('change', function () {
      var file = input.files && input.files[0];
      if (lastURL) { URL.revokeObjectURL(lastURL); lastURL = null; }
      if (!file) {
        wrap.hidden = true;
        img.removeAttribute('src');
        return;
      }
      lastURL = URL.createObjectURL(file);
      img.src = lastURL;
      wrap.hidden = false;
    });
  }

  function initFoodCaptcha() {
    var box = document.getElementById('food-captcha-box');
    if (!box) return;
    var idInput = document.getElementById('food-captcha-id');
    function load() {
      CLV.api('/api/captcha').then(function (r) {
        if (!r || !r.id) return;
        box.innerHTML = r.svg;
        if (idInput) idInput.value = r.id;
      });
    }
    box.addEventListener('click', load);
    box.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        load();
      }
    });
    load();
  }

  function initFoodRating() {
    var wrap = document.querySelector('.star-input[data-place]');
    if (!wrap) return;
    var place = wrap.getAttribute('data-place');
    var buttons = wrap.querySelectorAll('button[data-score]');
    var status = document.getElementById('food-rate-status');
    var avgVal = document.getElementById('food-avg-value');
    var avgFill = document.getElementById('food-avg-fill');
    var avgCount = document.getElementById('food-avg-count');
    var avgStars = document.getElementById('food-avg-stars');
    var my = parseInt(wrap.getAttribute('data-my'), 10) || 0;

    function mark(n) {
      for (var i = 0; i < buttons.length; i++) {
        var s = parseInt(buttons[i].getAttribute('data-score'), 10);
        var on = s <= n;
        buttons[i].classList.toggle('active', on);
        buttons[i].setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    }
    mark(my);

    for (var i = 0; i < buttons.length; i++) {
      buttons[i].addEventListener('click', function () {
        var score = parseInt(this.getAttribute('data-score'), 10);
        CLV.api('/api/food/' + place + '/rate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ score: score })
        }).then(function (r) {
          if (!r || !r.ok) {
            CLV.toast((r && r.msg) || window.CLV.tr('评分失败'));
            return;
          }
          my = score;
          mark(my);
          var avg = Number(r.avg) || 0;
          if (avgVal) avgVal.textContent = avg.toFixed(1);
          if (avgCount) avgCount.textContent = String(r.count || 0);
          if (avgFill) avgFill.style.width = Math.max(0, Math.min(100, avg / 5 * 100)) + '%';
          if (avgStars) avgStars.setAttribute('aria-label', avg.toFixed(1) + window.CLV.tr(' 分'));
          if (status) status.textContent = window.CLV.tr('你的评分：') + my + window.CLV.tr(' 星');
        }).catch(function () { CLV.toast(window.CLV.tr('网络异常，请稍后重试')); });
      });
    }
  }

  function initFoodFilter() {
    var bar = document.getElementById('food-filter-bar');
    var grid = document.getElementById('food-grid');
    if (!bar || !grid) return;
    var tabs = bar.querySelectorAll('button[data-food-tag]');
    var cards = grid.querySelectorAll('.food-card[data-tag]');
    var empty = document.getElementById('food-filter-empty');
    var resetBtn = document.getElementById('food-filter-reset');
    var totalEl = document.getElementById('food-total');
    if (!tabs.length) return;

    function apply(tag) {
      var visible = 0;
      for (var i = 0; i < tabs.length; i++) {
        var on = (tabs[i].getAttribute('data-food-tag') || '') === tag;
        tabs[i].classList.toggle('active', on);
        tabs[i].setAttribute('aria-selected', on ? 'true' : 'false');
        tabs[i].setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      for (var j = 0; j < cards.length; j++) {
        var match = !tag || cards[j].getAttribute('data-tag') === tag;
        cards[j].hidden = !match;
        if (match) visible++;
      }
      if (empty) empty.hidden = visible > 0;
      if (totalEl) totalEl.textContent = visible + window.CLV.tr(' 家店铺');
    }

    for (var k = 0; k < tabs.length; k++) {
      tabs[k].addEventListener('click', function () {
        apply(this.getAttribute('data-food-tag') || '');
      });
    }
    if (resetBtn) {
      resetBtn.addEventListener('click', function () { apply(''); });
    }
  }

  CLV.pages.food = {
    initFoodImagePreview: initFoodImagePreview,
    initFoodCaptcha: initFoodCaptcha,
    initFoodRating: initFoodRating,
    initFoodFilter: initFoodFilter
  };
  CLV.registerInit('initFoodImagePreview', initFoodImagePreview);
  CLV.registerInit('initFoodCaptcha', initFoodCaptcha);
  CLV.registerInit('initFoodRating', initFoodRating);
  CLV.registerInit('initFoodFilter', initFoodFilter);
})();
