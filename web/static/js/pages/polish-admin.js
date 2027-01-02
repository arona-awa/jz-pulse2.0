(function () {
  'use strict';
  var form = document.getElementById('polish-settings');
  if (!form) return;
  var test = document.getElementById('polish-test');
  var result = document.getElementById('polish-result');
  var busy = false;

  async function send(check) {
    if (busy) return;
    busy = true;
    var body = new URLSearchParams(new FormData(form));
    var controls = Array.from(form.elements);
    controls.forEach(function (el) { el.disabled = true; });
    result.className = 'muted';
    result.textContent = check ? window.CLV.tr('正在检查连接…') : window.CLV.tr('正在保存…');
    try {
      var data = await window.CLV.api(check ? '/admin/ai/test' : '/admin/ai', { method: 'POST', body: body });
      if (!data.ok) {
        result.className = 'form-err';
        result.textContent = data.msg || window.CLV.tr('操作失败，请重试');
        return;
      }
      result.className = 'form-ok';
      result.textContent = check ? window.CLV.tr('连接成功，模型已正常响应。') : window.CLV.tr('润色设置已保存。');
      if (!check) {
        form.elements.key.value = '';
        form.elements.key.placeholder = data.hasKey ? window.CLV.tr('已设置，留空保留当前密钥') : window.CLV.tr('请输入 API Key');
        form.elements.clear.checked = false;
      }
    } catch (err) {
      result.className = 'form-err';
      result.textContent = window.CLV.tr('网络连接失败，请重试');
    } finally {
      controls.forEach(function (el) { el.disabled = false; });
      busy = false;
    }
  }

  form.addEventListener('input', function () { result.textContent = ''; });
  test.addEventListener('click', function () { send(true); });
  form.addEventListener('submit', function (event) { event.preventDefault(); send(false); });
})();
