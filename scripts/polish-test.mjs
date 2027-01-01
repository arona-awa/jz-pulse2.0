// Run with node --test scripts/polish-test.mjs. No requests leave the process.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

test('发帖润色可撤销、保留、拒绝迟到响应并在失败时恢复', async () => {
  const ids = ['compose-form', 'compose-text', 'compose-submit', 'polish-start', 'polish-progress',
    'polish-save', 'polish-cancel', 'polish-note'];
  const nodes = new Map(ids.map(id => [id, {
    dataset: {}, maxLength: 3000, value: '', textContent: '', hidden: true,
    addEventListener(type, fn) { this[type] = fn; },
    setAttribute() {}, focus() {}, setSelectionRange() {},
    dispatchEvent(event) { this[event.type]?.(); }
  }]));
  const [form, field, submit, start, progress, save, cancel] = [...nodes.values()];
  const pending = [];
  const CLV = {
    registerInit(name, fn) { fn(); },
    api(path, opts) {
      assert.equal(path, '/compose/polish');
      assert.deepEqual(JSON.parse(opts.body), { text: field.value });
      return new Promise(resolve => pending.push(resolve));
    }
  };
  const code = readFileSync(new URL('../web/static/js/pages/compose.js', import.meta.url), 'utf8');
  vm.runInNewContext(code, {
    document: { getElementById: id => nodes.get(id) },
    window: { CLV, addEventListener() {} }, AbortController, setTimeout, clearTimeout, Event
  });
  await start.click();
  assert.equal(pending.length, 0);
  const original = '  今天\n风很大 🌬️  ';
  field.value = original;
  const old = start.click();
  assert.ok(field.readOnly && submit.disabled && !progress.hidden);
  cancel.click();
  assert.equal(field.value, original);
  const next = start.click();
  pending.shift()({ ok: true, text: '迟到的结果' });
  await old;
  assert.equal(field.value, original);
  pending.shift()({ ok: true, text: '今天风很大。' });
  await next;
  assert.equal(field.value, '今天风很大。');
  assert.ok(!save.hidden && !cancel.hidden && progress.hidden && submit.disabled);
  form.submit({ preventDefault() {} });
  cancel.click();
  assert.equal(field.value, original);
  assert.ok(!submit.disabled && !field.readOnly);
  const accepted = start.click();
  pending.shift()({ ok: true, text: '今天的风很大。' });
  await accepted;
  save.click();
  assert.equal(field.value, '今天的风很大。');
  assert.ok(!submit.disabled && !field.readOnly);
  const failed = start.click();
  pending.shift()({ ok: false, msg: '测试失败' });
  await failed;
  assert.equal(field.value, '今天的风很大。');
  assert.ok(!submit.disabled && !field.readOnly);
});
