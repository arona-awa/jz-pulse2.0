/* ClearLove 统一请求层：CSRF / 指纹 / FormData / 非 JSON 与会话过期处理 */
(function () {
  'use strict';

  var CLV = (window.CLV = window.CLV || {});
  if (CLV.__apiLoaded) return;

  function api(url, opts) {
    opts = opts || {};
    var headers = Object.assign({
      'X-CSRF-Token': CLV.csrf || '',
      'X-Fingerprint': typeof CLV.fingerprint === 'function' ? CLV.fingerprint() : '',
      'X-Requested-With': 'XMLHttpRequest'
    }, opts.headers || {});

    var init = {};
    for (var k in opts) {
      if (Object.prototype.hasOwnProperty.call(opts, k)) init[k] = opts[k];
    }
    init.headers = headers;

    return fetch(url, init).then(function (r) {
      return r.text().then(function (t) {
        if (!t) return { ok: r.ok };
        try {
          return JSON.parse(t);
        } catch (e) {
          // 会话过期时后端可能 302 到登录页，fetch 跟随并返回 200 HTML。
          return {
            ok: false,
            status: r.status,
            msg: (r.redirected || r.status === 401 || r.status === 403)
              ? '登录状态已失效，请刷新页面后重试' : '服务器返回了非 JSON 响应'
          };
        }
      });
    });
  }

  CLV.__apiLoaded = true;
  CLV.api = api;
  CLV.core = CLV.core || {};
  CLV.core.api = api;
})();
