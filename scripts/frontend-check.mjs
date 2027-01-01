#!/usr/bin/env node
/* ===================================================================
   frontend-check.mjs · 零依赖前端静态检查（仅 Node 内置模块）
   运行：node scripts/frontend-check.mjs
   退出码：0 全部通过 / 1 存在失败项
   Batch 2：分层 CSS / 移动优先 / 触控 / hover 守卫 / 对比度 / 焦点 / 状态与动效
   =================================================================== */

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(ROOT, 'web');
const STATIC_DIR = join(WEB, 'static');
const CSS_DIR = join(STATIC_DIR, 'css');
const TEMPLATE_DIR = join(WEB, 'templates');

const failures = [];
let passed = 0;

function section(title) {
  console.log(`\n── ${title}`);
}

function check(label, ok, detail = '') {
  if (ok) {
    passed++;
    console.log(`  ✓ ${label}${detail ? ` — ${detail}` : ''}`);
  } else {
    failures.push({ label, detail });
    console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

function read(rel) {
  return readFileSync(join(ROOT, rel), 'utf8');
}

function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, (m) => '\n'.repeat((m.match(/\n/g) || []).length));
}

function norm(value) {
  return String(value).replace(/\s+/g, ' ').trim();
}

function parseCssVars(css) {
  const clean = stripCssComments(css);
  const vars = new Map();
  const re = /--([a-zA-Z0-9_-]+)\s*:\s*([^;{}]+);/g;
  for (const m of clean.matchAll(re)) vars.set(`--${m[1]}`, norm(m[2]));
  return vars;
}

function extractRuleBlock(css, selectorPattern) {
  const re = new RegExp(`${selectorPattern}\\s*\\{([^{}]*)\\}`, 'm');
  const m = stripCssComments(css).match(re);
  return m ? m[1] : null;
}

// -------------------------------------------------------------------
// CSS 规则解析（含 @media 上下文；忽略 @keyframes 内部）
// -------------------------------------------------------------------
function splitSelectors(sel) {
  const parts = [];
  let buf = '';
  let depth = 0;
  for (const ch of sel) {
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(buf.trim());
      buf = '';
    } else buf += ch;
  }
  if (buf.trim()) parts.push(buf.trim());
  return parts.filter(Boolean);
}

function parseCssRules(css) {
  const s = stripCssComments(css);
  const rules = [];
  const ctx = [];
  let i = 0;
  let buf = '';
  const n = s.length;
  while (i < n) {
    const c = s[i];
    if (c === '}') {
      if (ctx.length) ctx.pop();
      buf = '';
      i++;
      continue;
    }
    if (c === '{') {
      const pre = norm(buf);
      if (pre.startsWith('@')) {
        const name = (pre.split(/\s+/)[0] || '').toLowerCase();
        const kind = name.includes('keyframes') ? 'keyframes' : (name === '@media' ? 'media' : 'other');
        ctx.push({ kind, pre });
        buf = '';
        i++;
        continue;
      }
      let j = i + 1;
      let depth = 1;
      while (j < n && depth > 0) {
        if (s[j] === '{') depth++;
        else if (s[j] === '}') depth--;
        j++;
      }
      const decls = s.slice(i + 1, j - 1);
      if (!ctx.some((x) => x.kind === 'keyframes')) {
        rules.push({
          selector: pre,
          decls,
          media: ctx.filter((x) => x.kind === 'media').map((x) => x.pre),
        });
      }
      i = j;
      buf = '';
      continue;
    }
    if (c === ';' && !buf.trim()) {
      i++;
      continue;
    }
    buf += c;
    i++;
  }
  return rules;
}

// -------------------------------------------------------------------
// 颜色与对比度（支持 hex / rgb(a) / var() 解析与半透明叠底）
// -------------------------------------------------------------------
function parseColor(value) {
  let v = String(value).trim();
  const hex = v.match(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/);
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: 1,
    };
  }
  const rgba = v.match(/^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/i);
  if (rgba) {
    return { r: +rgba[1], g: +rgba[2], b: +rgba[3], a: rgba[4] == null ? 1 : +rgba[4] };
  }
  return null;
}

function resolveValue(value, vars, depth = 0) {
  if (depth > 10) return String(value).trim();
  const v = String(value).trim();
  const bare = v.match(/^--[a-zA-Z0-9-]+$/);
  if (bare) {
    const next = vars.get(v);
    return next !== undefined ? resolveValue(next, vars, depth + 1) : '';
  }
  const m = v.match(/^var\(\s*(--[a-zA-Z0-9-]+)\s*(?:,\s*([^)]+))?\)$/);
  if (!m) return v;
  const next = vars.get(m[1]);
  if (next !== undefined) return resolveValue(next, vars, depth + 1);
  return m[2] ? resolveValue(m[2], vars, depth + 1) : '';
}

function resolveColor(value, vars) {
  return parseColor(resolveValue(value, vars));
}

function blend(fg, bg) {
  const a = fg.a == null ? 1 : fg.a;
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
    a: 1,
  };
}

function luminance(rgb) {
  const [r, g, b] = ['r', 'g', 'b'].map((k) => rgb[k] / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRgb(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

function contrastRaw(a, b) {
  const ca = typeof a === 'string' ? parseColor(a) : a;
  const cb = typeof b === 'string' ? parseColor(b) : b;
  if (!ca || !cb) return null;
  return contrastRgb(ca, cb);
}

// fg/bg 可以是 token 值（var/hex/rgba）；bg 半透明时叠在 base 上
function contrastVals(fgValue, bgValue, vars, baseValue = '#ffffff') {
  const f = resolveColor(fgValue, vars);
  const b = resolveColor(bgValue, vars);
  const base = resolveColor(baseValue, vars);
  if (!f || !b || !base) return null;
  const bg = b.a < 1 ? blend(b, base) : b;
  const fg = f.a < 1 ? blend(f, bg) : f;
  return contrastRgb(fg, bg);
}

function ratioText(r) {
  return `${r.toFixed(2)}:1`;
}

// -------------------------------------------------------------------
// 0. 读取分层 CSS 与规则
// -------------------------------------------------------------------
const LAYERS = ['base', 'layout', 'components', 'pages', 'admin'];
const layerCss = {};
const layerRules = {};
for (const l of LAYERS) {
  layerCss[l] = read(`web/static/css/${l}.css`);
  layerRules[l] = parseCssRules(layerCss[l]);
}
const allLayerRules = LAYERS.flatMap((l) => layerRules[l]);

function selectorIncludes(rule, sel) {
  return splitSelectors(rule.selector).includes(sel);
}

function declsFor(sel, { layer = null, mediaRe = null } = {}) {
  const out = [];
  for (const [l, rules] of Object.entries(layerRules)) {
    if (layer && l !== layer) continue;
    for (const r of rules) {
      if (!selectorIncludes(r, sel)) continue;
      if (mediaRe && !r.media.some((m) => mediaRe.test(m))) continue;
      out.push(r.decls);
    }
  }
  return out.join('\n');
}

function hasDecl(sel, re, opts) {
  return re.test(declsFor(sel, opts));
}

// -------------------------------------------------------------------
// 1. 必需文件
// -------------------------------------------------------------------
section('必需文件');
const REQUIRED_FILES = [
  'PRODUCT.md',
  'DESIGN.md',
  'scripts/frontend-check.mjs',
  'web/static/css/tokens.css',
  'web/static/css/themes.css',
  ...LAYERS.map((f) => `web/static/css/${f}.css`),
  'web/static/theme-default.css',
  'web/static/fonts/space-grotesk-latin-var.woff2',
  'web/static/fonts/OFL-SpaceGrotesk.txt',
  'web/static/app.css',
  'web/static/liquid-glass.css',
  'web/templates/layout.html',
  'web/templates/admin_layout.html',
];
for (const file of REQUIRED_FILES) check(file, existsSync(join(ROOT, file)));
for (const l of LAYERS) check(`分层文件 ${l}.css 非空`, layerCss[l].trim().length > 200, `${layerCss[l].split('\n').length} 行`);

// -------------------------------------------------------------------
// 2. tokens.css 必需变量与基础值
// -------------------------------------------------------------------
section('tokens.css');
const tokensCss = read('web/static/css/tokens.css');
const tokens = parseCssVars(tokensCss);

const REQUIRED_TOKENS = [
  '--clv-accent', '--clv-accent-2', '--clv-accent-soft', '--clv-bg', '--clv-bg-image',
  '--clv-card', '--clv-text', '--clv-muted', '--clv-border', '--clv-line', '--clv-soft',
  '--clv-text-2', '--clv-accent-text', '--clv-on-accent', '--clv-warn-text', '--clv-danger-text',
  '--clv-radius', '--clv-radius-sm', '--clv-shadow', '--clv-font', '--clv-font-display', '--clv-font-scale',
  '--clv-guest-bg',
  '--clv-accent-hover', '--clv-accent-soft-strong', '--clv-bg-alt', '--clv-card-2',
  '--clv-border-strong', '--clv-border-subtle', '--clv-coral', '--clv-coral-text', '--clv-coral-soft',
  '--clv-surface-raised', '--clv-surface-sunken', '--clv-surface-overlay',
  '--clv-text-link', '--clv-text-inverse', '--clv-border-focus',
  '--clv-atmos-glow-1', '--clv-atmos-glow-2', '--clv-atmos-glow-3', '--clv-atmos-grid', '--clv-atmos-grid-size',
  '--clv-radius-3xl', '--clv-radius-card', '--clv-radius-control',
  '--clv-shadow-card', '--clv-shadow-float', '--clv-shadow-pop',
  '--clv-glow-accent', '--clv-glow-accent-strong', '--clv-glow-coral',
  '--clv-duration-ambient', '--clv-duration-ambient-slow', '--clv-motion-ambient', '--clv-motion-ambient-slow',
  '--clv-overlay-soft',
  '--clv-chip-bg', '--clv-chip-color', '--clv-chip-hover-bg', '--clv-chip-border',
  '--clv-chip-active-bg', '--clv-chip-active-color', '--clv-chip-active-border',
  '--clv-chip-toggle-color', '--clv-chip-toggle-hover-color',
  '--clv-star-empty', '--clv-star-active',
  '--clv-surface', '--clv-surface-alt', '--clv-text-primary', '--clv-text-secondary',
  '--clv-text-muted', '--clv-border-default', '--clv-gradient-accent',
  '--clv-success', '--clv-success-soft', '--clv-success-text',
  '--clv-warning', '--clv-warning-soft',
  '--clv-danger', '--clv-danger-soft',
  '--clv-info', '--clv-info-soft', '--clv-info-text',
  '--clv-radius-xs', '--clv-radius-md', '--clv-radius-lg', '--clv-radius-xl',
  '--clv-radius-2xl', '--clv-radius-pill',
  '--clv-shadow-xs', '--clv-shadow-sm', '--clv-shadow-md', '--clv-shadow-lg', '--clv-shadow-xl',
  '--clv-font-mono',
  '--clv-font-size-2xs', '--clv-font-size-xs', '--clv-font-size-sm', '--clv-font-size-base',
  '--clv-font-size-md', '--clv-font-size-lg', '--clv-font-size-xl', '--clv-font-size-2xl',
  '--clv-font-size-3xl', '--clv-font-size-4xl', '--clv-font-size-5xl',
  '--clv-font-weight-regular', '--clv-font-weight-medium', '--clv-font-weight-semibold',
  '--clv-font-weight-bold',
  '--clv-leading-tight', '--clv-leading-snug', '--clv-leading-normal', '--clv-leading-relaxed',
  '--clv-leading-loose',
  '--clv-tracking-tight', '--clv-tracking-normal', '--clv-tracking-wide', '--clv-tracking-caps',
  ...['0', '0-5', '1', '1-5', '2', '2-5', '3', '3-5', '4', '4-5', '5', '6', '7', '8', '10', '12', '16']
    .map((s) => `--clv-space-${s}`),
  '--clv-z-below', '--clv-z-base', '--clv-z-raised', '--clv-z-sticky', '--clv-z-fab',
  '--clv-z-capsule', '--clv-z-sidebar', '--clv-z-modal', '--clv-z-scan',
  '--clv-z-avatar-modal', '--clv-z-splash', '--clv-z-skip-link', '--clv-z-toast',
  '--clv-duration-fast', '--clv-duration-base', '--clv-duration-medium', '--clv-duration-slow',
  '--clv-ease-standard', '--clv-ease-in-out', '--clv-ease-linear',
  '--clv-motion-fast', '--clv-motion-base', '--clv-motion-medium', '--clv-motion-slow',
  '--clv-focus-ring-width', '--clv-focus-ring-offset', '--clv-focus-ring-color', '--clv-focus-ring',
  '--clv-overlay', '--clv-overlay-strong', '--clv-overlay-heavy',
  '--clv-breakpoint-mobile-max', '--clv-breakpoint-tablet-min', '--clv-breakpoint-tablet-max',
  '--clv-breakpoint-desktop-min',
  '--clv-touch-target', '--clv-touch-target-dense',
];

const missingTokens = REQUIRED_TOKENS.filter((name) => !tokens.has(name));
check(
  `包含全部必需变量（${REQUIRED_TOKENS.length} 个）`,
  missingTokens.length === 0,
  missingTokens.length ? `缺少: ${missingTokens.join(', ')}` : `${REQUIRED_TOKENS.length}/${REQUIRED_TOKENS.length}`,
);

const paletteCount = [...tokens.keys()].filter((k) => k.startsWith('--clv-palette-')).length;
check('primitive 色板已定义（>= 20 个）', paletteCount >= 20, `${paletteCount} 个`);

const valueExpectations = [
  ['--clv-accent', '#4f5bff'],
  ['--clv-accent-hover', '#3f4be6'],
  ['--clv-accent-2', '#6d52ff'],
  ['--clv-accent-text', '#3641c9'],
  ['--clv-on-accent', '#ffffff'],
  ['--clv-bg', '#f4f6ff'],
  ['--clv-bg-alt', '#edf1ff'],
  ['--clv-card', '#ffffff'],
  ['--clv-card-2', '#fafbff'],
  ['--clv-text', '#11152f'],
  ['--clv-text-2', '#3f4665'],
  ['--clv-muted', '#5a6180'],
  ['--clv-border', '#e2e6f5'],
  ['--clv-border-strong', '#cfd6ef'],
  ['--clv-coral', '#ff6b6b'],
  ['--clv-coral-text', '#c93b4b'],
  ['--clv-coral-soft', '#fff2f2'],
  ['--clv-chip-bg', '#eef1fb'],
  ['--clv-chip-color', '#1c2240'],
  ['--clv-chip-active-bg', '#e8ebff'],
  ['--clv-chip-active-border', '#4f5bff'],
  ['--clv-chip-toggle-color', '#5a6180'],
  ['--clv-star-empty', '#8a90a8'],
  ['--clv-star-active', '#c26a00'],
  ['--clv-radius', '16px'],
  ['--clv-radius-sm', '10px'],
  ['--clv-focus-ring-width', '2px'],
  ['--clv-touch-target', '44px'],
  ['--clv-touch-target-dense', '36px'],
  ['--clv-ease-standard', 'cubic-bezier(0.22, 1, 0.36, 1)'],
  ['--clv-breakpoint-mobile-max', '640px'],
  ['--clv-breakpoint-tablet-min', '641px'],
  ['--clv-breakpoint-tablet-max', '1024px'],
  ['--clv-breakpoint-desktop-min', '1025px'],
  ['--clv-guest-bg', '#ffffff'],
  ['--clv-chip-active-color', 'var(--clv-accent-text)'],
  ['--clv-atmos-grid-size', '44px'],
];
const wrongValues = valueExpectations
  .filter(([name, expected]) => tokens.get(name) !== expected)
  .map(([name, expected]) => `${name} 期望 ${expected}，实际 ${tokens.get(name) ?? '缺失'}`);
check('关键令牌值符合规范', wrongValues.length === 0, wrongValues.join('; ') || 'accent/bg/radius/motion/breakpoints/chip/star');

// 方向 A：字体栈首位 Space Grotesk + 中文系统回退
const fontStack = tokens.get('--clv-font') || '';
const displayStack = tokens.get('--clv-font-display') || '';
check(
  '--clv-font 首位为 "Space Grotesk" 并保留中文系统回退',
  /^"Space Grotesk",/.test(fontStack) && /PingFang SC/.test(fontStack) && /Microsoft YaHei/.test(fontStack) && /sans-serif$/.test(fontStack),
  fontStack.slice(0, 48) + '…',
);
check(
  '--clv-font-display 首位为 "Space Grotesk" 并保留中文系统回退',
  /^"Space Grotesk",/.test(displayStack) && /PingFang SC/.test(displayStack) && /Noto Sans CJK SC/.test(displayStack),
  displayStack.slice(0, 48) + '…',
);

// 方向 A：旧粉紫/旧中性默认值不再作为默认主色/背景/文字/星色
const LEGACY_DEFAULT_HEX = /#ff7ba9|#8f7bff|#b83a63|#f6f7fb|#23262f|#5f6674|#8a8f9c|#f5b301|#141821/i;
const legacyDefaultNames = ['--clv-accent', '--clv-accent-2', '--clv-accent-text', '--clv-bg', '--clv-card', '--clv-text', '--clv-text-2', '--clv-muted', '--clv-on-accent', '--clv-border', '--clv-star-empty', '--clv-star-active'];
const legacyDefaults = legacyDefaultNames.filter((n) => LEGACY_DEFAULT_HEX.test(tokens.get(n) || ''));
check(
  '旧粉紫默认值不再作为默认主色/背景/文字/星色',
  legacyDefaults.length === 0,
  legacyDefaults.length ? legacyDefaults.map((n) => `${n}=${tokens.get(n)}`).join('; ') : `${legacyDefaultNames.length} 个默认令牌均为方向 A 新值`,
);
check(
  'tokens.css 源码不再含旧粉紫默认值（#ff7ba9 / #8f7bff / #b83a63 / #f6f7fb / #23262f / #5f6674 / #8a8f9c）',
  !LEGACY_DEFAULT_HEX.test(stripCssComments(tokensCss)),
  (stripCssComments(tokensCss).match(LEGACY_DEFAULT_HEX) || []).join(', ') || '0 处',
);

const tokenDefs = [...stripCssComments(tokensCss).matchAll(/(--clv-[a-zA-Z0-9-]+)\s*:/g)].map((m) => m[1]);
const dupTokens = [...new Set(tokenDefs.filter((t, i) => tokenDefs.indexOf(t) !== i))];
check('tokens.css 无重复令牌定义', dupTokens.length === 0, dupTokens.join(', ') || `${tokenDefs.length} 个定义`);
check('tokens.css 不包含主题选择器', !/data-clv-theme/.test(stripCssComments(tokensCss)));

const lightMuted = tokens.get('--clv-muted');
const lightBg = tokens.get('--clv-bg');
const lightCard = tokens.get('--clv-card');
const mutedWhite = contrastRaw(lightMuted, '#ffffff');
const mutedBg = contrastRaw(lightMuted, lightBg);
const mutedCard = contrastRaw(lightMuted, lightCard);
check(
  '默认 --clv-muted 与背景对比 ≥ 4.5:1',
  mutedWhite != null && mutedBg != null && mutedCard != null && mutedWhite >= 4.5 && mutedBg >= 4.5 && mutedCard >= 4.5,
  `muted=${lightMuted}，对白 ${ratioText(mutedWhite ?? 0)}，对 bg ${ratioText(mutedBg ?? 0)}，对 card ${ratioText(mutedCard ?? 0)}`,
);

// -------------------------------------------------------------------
// 3. theme-default.css 与 tokens 一致
// -------------------------------------------------------------------
section('theme-default.css');
const themeDefaultCss = read('web/static/theme-default.css');
const themeDefault = parseCssVars(themeDefaultCss);
const tdMuted = themeDefault.get('--clv-muted');
check('--clv-muted 不再回退为 #8a8f9c', tdMuted !== '#8a8f9c' && tdMuted === lightMuted, `theme-default=${tdMuted}，tokens=${lightMuted}`);

const tdConflicts = [];
for (const [name, value] of themeDefault) {
  if (!tokens.has(name)) tdConflicts.push(`${name} 未在 tokens.css 声明`);
  else if (tokens.get(name) !== value) tdConflicts.push(`${name}: theme-default=${value} ≠ tokens=${tokens.get(name)}`);
}
check('所有变量与 tokens.css 一致且无冲突', tdConflicts.length === 0, tdConflicts.join('; ') || `${themeDefault.size} 个兼容变量`);
check(
  '使用零优先级 :where(:root)，不覆盖 tokens.css 默认值',
  /:where\(\s*:root\s*\)\s*\{/.test(stripCssComments(themeDefaultCss)),
);

// -------------------------------------------------------------------
// 4. themes.css 覆盖（7 主题 + auto 深色）
// -------------------------------------------------------------------
section('themes.css');
const themesCss = read('web/static/css/themes.css');
const darkBlock = extractRuleBlock(themesCss, 'html\\[data-clv-theme="dark"\\]');
const autoDarkBlock = extractRuleBlock(themesCss, '@media\\s*\\(prefers-color-scheme:\\s*dark\\)\\s*\\{\\s*html\\[data-clv-theme="auto"\\]');
check('包含 dark 变量块', darkBlock != null);
check('包含 @media prefers-color-scheme: dark 下的 auto 变量块', autoDarkBlock != null);

const darkVars = darkBlock ? parseCssVars(darkBlock) : new Map();
const autoDarkVars = autoDarkBlock ? parseCssVars(autoDarkBlock) : new Map();
const darkAll = new Map([...tokens, ...darkVars]);
const autoDarkAll = new Map([...tokens, ...autoDarkVars]);

if (darkBlock && autoDarkBlock) {
  const mismatch = [];
  for (const name of new Set([...darkVars.keys(), ...autoDarkVars.keys()])) {
    if (darkVars.get(name) !== autoDarkVars.get(name)) {
      mismatch.push(`${name}: dark=${darkVars.get(name) ?? '缺失'} ≠ auto=${autoDarkVars.get(name) ?? '缺失'}`);
    }
  }
  check('dark 与 auto 深色变量完全一致', mismatch.length === 0, mismatch.join('; ') || `${darkVars.size} 个变量`);
  check('dark / auto 均设置 color-scheme: dark', /color-scheme\s*:\s*dark/.test(darkBlock) && /color-scheme\s*:\s*dark/.test(autoDarkBlock));
  const dm = contrastVals('--clv-muted', '--clv-card', darkAll, '--clv-card');
  const dmbg = contrastVals('--clv-muted', '--clv-bg', darkAll, '--clv-bg');
  check(
    '深色 --clv-muted 对比 ≥ 4.5:1',
    dm != null && dmbg != null && dm >= 4.5 && dmbg >= 4.5,
    `muted=${darkVars.get('--clv-muted')}，对 card ${ratioText(dm ?? 0)}，对 bg ${ratioText(dmbg ?? 0)}`,
  );
  const darkNeeds = ['--clv-success-text', '--clv-warn-text', '--clv-danger-text', '--clv-info-text'];
  check('深色语义文本色齐全', darkNeeds.every((n) => darkVars.has(n)), darkNeeds.join(', '));
  check(
    'dark 与 auto 深色均包含 chip / star / guest 变量',
    ['--clv-chip-bg', '--clv-chip-color', '--clv-chip-hover-bg', '--clv-chip-active-bg', '--clv-chip-active-color', '--clv-chip-toggle-color', '--clv-star-empty', '--clv-star-active', '--clv-guest-bg']
      .every((n) => darkVars.has(n) && autoDarkVars.has(n)),
  );

  // 方向 A 深色锚点（墨蓝底 + 长春花蓝 accent + 墨色 on-accent）
  const darkExpect = [
    ['--clv-bg', '#0a0e20'], ['--clv-bg-alt', '#0f1530'], ['--clv-card', '#121830'], ['--clv-card-2', '#191f3d'],
    ['--clv-text', '#e9edff'], ['--clv-text-2', '#c3caea'], ['--clv-muted', '#98a2c7'],
    ['--clv-border', '#242c52'], ['--clv-border-strong', '#343d68'], ['--clv-border-subtle', '#1b2244'],
    ['--clv-accent', '#7c8aff'], ['--clv-accent-hover', '#93a0ff'], ['--clv-accent-2', '#a18cff'],
    ['--clv-accent-soft', 'rgba(124, 138, 255, .18)'], ['--clv-accent-text', '#b6c0ff'], ['--clv-on-accent', '#0a0e20'],
    ['--clv-coral', '#ff8e8e'], ['--clv-coral-text', '#ffa0a0'], ['--clv-coral-soft', 'rgba(255, 142, 142, .14)'],
    ['--clv-chip-bg', '#1a2142'], ['--clv-chip-color', '#e9edff'], ['--clv-chip-hover-bg', '#232b52'],
    ['--clv-chip-active-bg', '#1e2650'], ['--clv-chip-active-color', '#b6c0ff'], ['--clv-chip-active-border', '#7c8aff'],
    ['--clv-chip-toggle-color', '#98a2c7'], ['--clv-chip-toggle-hover-color', '#e9edff'],
    ['--clv-star-empty', '#7a83a8'], ['--clv-star-active', '#f6b24a'],
  ];
  const darkWrong = darkExpect.filter(([n, v]) => darkVars.get(n) !== v).map(([n, v]) => `${n} 期望 ${v}，实际 ${darkVars.get(n) ?? '缺失'}`);
  check(
    '深色锚点令牌符合方向 A（bg/card/text/accent/coral/chip/star）',
    darkWrong.length === 0,
    darkWrong.join('; ') || `${darkExpect.length} 项`,
  );
  const darkExtraNeed = [
    '--clv-atmos-glow-1', '--clv-atmos-glow-2', '--clv-atmos-glow-3', '--clv-atmos-grid',
    '--clv-accent-soft-strong', '--clv-overlay', '--clv-overlay-soft', '--clv-overlay-strong', '--clv-overlay-heavy',
    '--clv-shadow', '--clv-shadow-card', '--clv-shadow-float', '--clv-shadow-pop',
    '--clv-glow-accent', '--clv-glow-accent-strong', '--clv-glow-coral',
    '--clv-success', '--clv-success-soft', '--clv-success-text', '--clv-warning', '--clv-warning-soft',
    '--clv-danger', '--clv-danger-soft', '--clv-info', '--clv-info-soft', '--clv-info-text',
  ];
  const darkExtraMissing = darkExtraNeed.filter((n) => !darkVars.has(n));
  check(
    '深色覆盖氛围/发光/overlay/状态等新语义令牌',
    darkExtraMissing.length === 0,
    darkExtraMissing.join(', ') || `${darkExtraNeed.length} 项`,
  );
}

const PRESETS = ['sakura', 'mint', 'ocean', 'violet', 'sunset'];
const presetVars = {};
const presetNeed = [
  '--clv-accent', '--clv-accent-hover', '--clv-accent-2', '--clv-accent-soft', '--clv-accent-soft-strong',
  '--clv-accent-text', '--clv-on-accent', '--clv-bg', '--clv-bg-alt', '--clv-card', '--clv-card-2',
  '--clv-text', '--clv-text-2', '--clv-muted', '--clv-border', '--clv-border-strong',
  '--clv-chip-bg', '--clv-chip-color', '--clv-chip-hover-bg', '--clv-chip-active-bg', '--clv-chip-active-color',
  '--clv-chip-active-border', '--clv-chip-toggle-color', '--clv-chip-toggle-hover-color',
  '--clv-star-empty', '--clv-star-active', '--clv-shadow', '--clv-atmos-glow-1', '--clv-atmos-grid',
];
const presetPairs = [
  ['muted/card', '--clv-muted', '--clv-card', 4.5],
  ['muted/bg', '--clv-muted', '--clv-bg', 4.5],
  ['muted/surface-alt', '--clv-muted', '--clv-bg-alt', 4.5],
  ['text/card', '--clv-text', '--clv-card', 4.5],
  ['text-2/card', '--clv-text-2', '--clv-card', 4.5],
  ['accent-text/card', '--clv-accent-text', '--clv-card', 4.5],
  ['accent-text/bg', '--clv-accent-text', '--clv-bg', 4.5],
  ['on-accent/accent', '--clv-on-accent', '--clv-accent', 4.5],
  ['on-accent/accent-2', '--clv-on-accent', '--clv-accent-2', 4.5],
  ['on-accent/accent-hover', '--clv-on-accent', '--clv-accent-hover', 4.5],
  ['chip 字/chip 底', '--clv-chip-color', '--clv-chip-bg', 4.5],
  ['激活 chip', '--clv-chip-active-color', '--clv-chip-active-bg', 4.5],
  ['chip-toggle/card', '--clv-chip-toggle-color', '--clv-card', 4.5],
  ['chip-toggle/chip-bg', '--clv-chip-toggle-color', '--clv-chip-bg', 4.5],
  ['star-empty/card', '--clv-star-empty', '--clv-card', 3],
  ['star-active/card', '--clv-star-active', '--clv-card', 3],
];
for (const preset of PRESETS) {
  const block = extractRuleBlock(themesCss, `html\\[data-clv-theme="${preset}"\\]`);
  if (!block) {
    check(`预设 ${preset}`, false, '缺少变量块');
    continue;
  }
  const vars = parseCssVars(block);
  presetVars[preset] = vars;
  const missing = presetNeed.filter((n) => !vars.has(n));
  const merged = new Map([...tokens, ...vars]);
  const failed = [];
  for (const [label, fg, bg, min] of presetPairs) {
    const r = contrastVals(fg, bg, merged, '--clv-card');
    if (r == null || r < min) failed.push(`${label} ${ratioText(r ?? 0)} < ${min}`);
  }
  check(
    `预设 ${preset} 完整浅色皮肤且对比度全部达标`,
    missing.length === 0 && failed.length === 0,
    missing.length ? `缺少 ${missing.join(', ')}` : failed.length ? failed.join('; ') : `${presetNeed.length} 个变量 / ${presetPairs.length} 对比对`,
  );
}
check(
  '未在 themes.css 中把 --clv-muted 设为旧值 #8a8f9c',
  !/--clv-muted\s*:\s*#8a8f9c/i.test(stripCssComments(themesCss)),
);
check(
  'themes.css 只通过变量驱动 chip/star（无重复组件级 !important 覆盖）',
  !/html\[data-clv-theme="(?:dark|auto)"\]\s+\.chip\.chip\s*\{/.test(stripCssComments(themesCss)),
);
const LEGACY_THEME_HEX = /#ff7ba9|#8f7bff|#b83a63|#ffa9c9|#93a0b4|#0f141b|#1a212c|#2b3542|#f6f7fb|#23262f|#5f6674|#8a8f9c|#ff6fa5|#9b7bff|#2fbf9b|#4a9df8|#ff8a5b/i;
check(
  'themes.css 不再含旧粉紫/旧深色/旧预设主色默认值',
  !LEGACY_THEME_HEX.test(stripCssComments(themesCss)),
  (stripCssComments(themesCss).match(LEGACY_THEME_HEX) || []).join(', ') || '0 处',
);
check(
  'theme-default.css 不再含旧粉紫默认值',
  !LEGACY_DEFAULT_HEX.test(stripCssComments(themeDefaultCss)),
  (stripCssComments(themeDefaultCss).match(LEGACY_DEFAULT_HEX) || []).join(', ') || '0 处',
);

// -------------------------------------------------------------------
// 4.1 方向 A 基础层：自托管字体 / 字体 preload / 氛围背景 / 基础排版
// -------------------------------------------------------------------
section('方向 A 基础层（Space Grotesk · 氛围 · 排版）');
const A1_FONT_REL = 'web/static/fonts/space-grotesk-latin-var.woff2';
const A1_OFL_REL = 'web/static/fonts/OFL-SpaceGrotesk.txt';
const a1FontPath = join(ROOT, A1_FONT_REL);
const a1FontBuf = existsSync(a1FontPath) ? readFileSync(a1FontPath) : null;
const a1FontMagic = a1FontBuf ? a1FontBuf.subarray(0, 4).toString('latin1') : '';
check(
  'Space Grotesk woff2 已入库（合法 wOF2 头、体积 > 10KB）',
  a1FontBuf != null && a1FontBuf.length > 10000 && a1FontMagic === 'wOF2',
  a1FontBuf ? `${a1FontBuf.length} bytes，头=${JSON.stringify(a1FontMagic)}` : '缺失',
);
const a1OflText = existsSync(join(ROOT, A1_OFL_REL)) ? readFileSync(join(ROOT, A1_OFL_REL), 'utf8') : '';
check(
  'OFL 许可随字体入库（SIL Open Font License 1.1 + Space Grotesk）',
  /SIL Open Font License/i.test(a1OflText) && /Version 1\.1/.test(a1OflText) && /Space Grotesk/i.test(a1OflText),
  `${a1OflText.length} bytes`,
);
const a1BaseCss = stripCssComments(layerCss.base);
const a1FontFace = (a1BaseCss.match(/@font-face\s*\{([^}]*)\}/) || [])[1] || '';
check(
  'base.css 顶部 @font-face：Space Grotesk / 400 700 / woff2 / swap / latin unicode-range',
  /font-family:\s*"Space Grotesk"/.test(a1FontFace) &&
    /src:\s*url\("\/static\/fonts\/space-grotesk-latin-var\.woff2\?v=1"\)\s*format\("woff2"\)/.test(a1FontFace) &&
    /font-weight:\s*400 700/.test(a1FontFace) &&
    /font-display:\s*swap/.test(a1FontFace) &&
    /unicode-range:\s*U\+0000-00FF/i.test(a1FontFace),
);
check('@font-face 仅在 base.css 声明', /@font-face/.test(layerCss.base) && ['tokens', 'themes', 'layout', 'components', 'pages', 'admin'].every((l) => !/@font-face/.test(layerCss[l])));

const A1_PRELOAD = '<link rel="preload" href="/static/fonts/space-grotesk-latin-var.woff2?v=1" as="font" type="font/woff2" crossorigin>';
const a1LayoutHtml = read('web/templates/layout.html');
const a1AdminHtml = read('web/templates/admin_layout.html');
check(
  'layout.html 与 admin_layout.html 均添加 Space Grotesk preload',
  a1LayoutHtml.includes(A1_PRELOAD) && a1AdminHtml.includes(A1_PRELOAD),
  `layout=${(a1LayoutHtml.match(/rel="preload"[^>]*space-grotesk[^>]*>/g) || []).length}，admin=${(a1AdminHtml.match(/rel="preload"[^>]*space-grotesk[^>]*>/g) || []).length}`,
);
check(
  'preload 位于 <head> 且早于首个样式表',
  a1LayoutHtml.indexOf(A1_PRELOAD) > 0 && a1LayoutHtml.indexOf(A1_PRELOAD) < a1LayoutHtml.indexOf('/static/css/tokens.css') &&
    a1AdminHtml.indexOf(A1_PRELOAD) > 0 && a1AdminHtml.indexOf(A1_PRELOAD) < a1AdminHtml.indexOf('/static/css/tokens.css'),
);
const a1CssAll = [tokensCss, themesCss, themeDefaultCss, ...Object.values(layerCss)].join('\n');
check(
  '无外部字体 CDN（fonts.googleapis / fonts.gstatic 均不出现）',
  !/fonts\.(?:googleapis|gstatic)\.com/i.test(a1CssAll + a1LayoutHtml + a1AdminHtml),
);

// 氛围层
check(
  '氛围层固定低层且不拦截点击（body::before/::after · fixed · z-below · pointer-events:none）',
  hasDecl('body::before', /position:\s*fixed/, { layer: 'base' }) &&
    hasDecl('body::before', /z-index:\s*var\(--clv-z-below\)/, { layer: 'base' }) &&
    hasDecl('body::before', /pointer-events:\s*none/, { layer: 'base' }) &&
    hasDecl('body::after', /position:\s*fixed/, { layer: 'base' }) &&
    hasDecl('body::after', /z-index:\s*var\(--clv-z-below\)/, { layer: 'base' }) &&
    hasDecl('body::after', /pointer-events:\s*none/, { layer: 'base' }),
);
check(
  '浅色氛围含蓝/紫/珊瑚径向光晕 + 极细网格',
  (a1BaseCss.match(/radial-gradient\(/g) || []).length >= 3 &&
    /var\(--clv-atmos-glow-1\)/.test(a1BaseCss) &&
    /var\(--clv-atmos-glow-2\)/.test(a1BaseCss) &&
    /var\(--clv-atmos-glow-3\)/.test(a1BaseCss) &&
    /var\(--clv-atmos-grid\)/.test(a1BaseCss) &&
    /--clv-atmos-grid-size/.test(a1BaseCss),
);
check(
  '降噪版关闭氛围漂移动画（静态低对比微光；26s/32s 令牌保留兼容）',
  /body::before\s*\{[^}]*animation:\s*none/.test(a1BaseCss) &&
    /body::after\s*\{[^}]*animation:\s*none/.test(a1BaseCss) &&
    !/@keyframes\s+clv-atmos-drift/.test(a1BaseCss) &&
    !/@keyframes\s+clv-atmos-breathe/.test(a1BaseCss) &&
    tokens.get('--clv-duration-ambient') === '26s' &&
    tokens.get('--clv-duration-ambient-slow') === '32s',
);
check(
  'body.has-site-bg 隐藏氛围层；访客页（guest-plain）保留晨雾氛围',
  /body\.has-site-bg::before[\s\S]{0,120}?display:\s*none/.test(a1BaseCss) &&
    !/body\.guest-plain::before/.test(a1BaseCss) &&
    hasDecl('body.guest-plain', /var\(--clv-guest-bg\)/, { layer: 'base' }),
);
check(
  '移动端 ≤640px 关闭氛围动画并降低网格不透明度',
  /@media\s*\(max-width:\s*640px\)\s*\{\s*body::before,\s*body::after\s*\{\s*animation:\s*none/.test(a1BaseCss) &&
    /@media\s*\(max-width:\s*640px\)\s*\{[\s\S]*?body::after\s*\{\s*opacity:/.test(a1BaseCss),
);
check(
  'reduced-motion 显式关闭氛围动画',
  hasDecl('body::before', /animation:\s*none\s*!important/, { layer: 'base', mediaRe: /prefers-reduced-motion:\s*reduce/ }) &&
    hasDecl('body::after', /animation:\s*none\s*!important/, { layer: 'base', mediaRe: /prefers-reduced-motion:\s*reduce/ }),
);
check(
  'body 防横向溢出（overflow-x: clip，仅 body 不创建滚动容器）',
  hasDecl('body', /overflow-x:\s*clip/, { layer: 'base' }),
);

// 基础排版
check('body 使用 --clv-font', hasDecl('body', /font-family:\s*var\(--clv-font\)/, { layer: 'base' }));
check(
  '标题 / 品牌 / 数字使用 --clv-font-display',
  /h1,\s*h2,\s*h3,\s*h4,\s*h5,\s*h6,\s*\n?\.brand,\s*\.page-title,\s*\.stat-num/.test(a1BaseCss) &&
    /font-family:\s*var\(--clv-font-display\)/.test(a1BaseCss) &&
    /\.stat-num,\s*\.coin-count,\s*\.like-count\s*\{\s*font-variant-numeric:\s*tabular-nums/.test(a1BaseCss),
);
check(
  '::selection 使用 accent / on-accent',
  /::selection\s*\{\s*background:\s*var\(--clv-accent\);\s*color:\s*var\(--clv-on-accent\);/.test(a1BaseCss),
);
check(
  '细滚动条 token 化（scrollbar-width / border-strong / webkit 8px）',
  /scrollbar-width:\s*thin/.test(a1BaseCss) &&
    /scrollbar-color:\s*var\(--clv-border-strong\)\s+transparent/.test(a1BaseCss) &&
    /::-webkit-scrollbar\s*\{\s*width:\s*8px;\s*height:\s*8px;/.test(a1BaseCss) &&
    /::-webkit-scrollbar-thumb\s*\{[^}]*var\(--clv-border-strong\)/.test(a1BaseCss),
);
check(
  '焦点环颜色跟随 --clv-accent-text（新 #3641c9 / 深 #b6c0ff）',
  tokens.get('--clv-focus-ring-color') === 'var(--clv-accent-text)' &&
    tokens.get('--clv-focus-ring') === 'var(--clv-focus-ring-width) solid var(--clv-focus-ring-color)',
);
check(
  'tokens 氛围/氛围动效令牌齐全且值为方向 A',
  ['--clv-atmos-glow-1', '--clv-atmos-glow-2', '--clv-atmos-glow-3', '--clv-atmos-grid', '--clv-atmos-grid-size'].every((n) => tokens.has(n)) &&
    tokens.get('--clv-atmos-grid-size') === '44px' &&
    tokens.get('--clv-motion-ambient') === 'var(--clv-duration-ambient) var(--clv-ease-in-out)' &&
    tokens.get('--clv-motion-ambient-slow') === 'var(--clv-duration-ambient-slow) var(--clv-ease-in-out)',
);

// -------------------------------------------------------------------
// 5. 模板 CSS 顺序、admin 属性、静态引用
// -------------------------------------------------------------------
section('模板加载顺序与属性');
const layoutHtml = read('web/templates/layout.html');
const adminLayoutHtml = read('web/templates/admin_layout.html');

function indexOfOrNull(text, needle) {
  const i = text.indexOf(needle);
  return i < 0 ? null : i;
}

const layoutOrder = [
  ['tokens.css', indexOfOrNull(layoutHtml, '/static/css/tokens.css')],
  ['themes.css', indexOfOrNull(layoutHtml, '/static/css/themes.css')],
  ['base.css', indexOfOrNull(layoutHtml, '/static/css/base.css')],
  ['layout.css', indexOfOrNull(layoutHtml, '/static/css/layout.css')],
  ['components.css', indexOfOrNull(layoutHtml, '/static/css/components.css')],
  ['pages.css', indexOfOrNull(layoutHtml, '/static/css/pages.css')],
  ['liquid-glass.css', indexOfOrNull(layoutHtml, '/static/liquid-glass.css')],
  ['/theme.css', indexOfOrNull(layoutHtml, 'href="/theme.css')],
];
const missingOrder = layoutOrder.filter(([, i]) => i == null).map(([n]) => n);
let ordered = missingOrder.length === 0;
if (ordered) {
  for (let i = 1; i < layoutOrder.length; i++) {
    if (!(layoutOrder[i - 1][1] < layoutOrder[i][1])) ordered = false;
  }
}
check('layout.html 顺序 tokens → themes → base → layout → components → pages → liquid-glass → /theme.css', ordered, missingOrder.length ? `缺少 ${missingOrder.join(', ')}` : layoutOrder.map(([n]) => n).join(' → '));

const headEndIdx = indexOfOrNull(layoutHtml, '{{.head_end}}');
const pagesIdx = indexOfOrNull(layoutHtml, '/static/css/pages.css');
const liquidIdx = indexOfOrNull(layoutHtml, '/static/liquid-glass.css');
check('layout 保留 {{.head_end}} 且位于 pages 之后、liquid-glass 之前', headEndIdx != null && pagesIdx != null && liquidIdx != null && pagesIdx < headEndIdx && headEndIdx < liquidIdx);

const layoutStyles = [...layoutHtml.matchAll(/<link\s+rel="stylesheet"\s+href="([^"]+)"/g)].map((m) => m[1]);
check('前台不加载 app.css', !layoutStyles.some((h) => /\/static\/app\.css/.test(h)), layoutStyles.join(', '));
check('前台全部样式表带 ?v={{.assetVer}}', layoutStyles.length > 0 && layoutStyles.every((h) => h.endsWith('?v={{.assetVer}}')));
const lastStylesheet = layoutStyles[layoutStyles.length - 1] || '';
check('/theme.css 是 layout.html 最后一个样式表', lastStylesheet.startsWith('/theme.css'), lastStylesheet || '未找到样式表');

const adminOrder = [
  ['tokens.css', indexOfOrNull(adminLayoutHtml, '/static/css/tokens.css')],
  ['themes.css', indexOfOrNull(adminLayoutHtml, '/static/css/themes.css')],
  ['base.css', indexOfOrNull(adminLayoutHtml, '/static/css/base.css')],
  ['layout.css', indexOfOrNull(adminLayoutHtml, '/static/css/layout.css')],
  ['components.css', indexOfOrNull(adminLayoutHtml, '/static/css/components.css')],
  ['pages.css', indexOfOrNull(adminLayoutHtml, '/static/css/pages.css')],
  ['admin.css', indexOfOrNull(adminLayoutHtml, '/static/css/admin.css')],
];
const adminOrdered =
  adminOrder.every(([, i]) => i != null) &&
  adminOrder.every(([, i], idx) => idx === 0 || adminOrder[idx - 1][1] < i);
check('admin_layout.html 顺序 tokens → themes → base → layout → components → pages → admin', adminOrdered, adminOrder.map(([n]) => n).join(' → '));
const adminStyles = [...adminLayoutHtml.matchAll(/<link\s+rel="stylesheet"\s+href="([^"]+)"/g)].map((m) => m[1]);
check('后台不加载 app.css 且全部样式表带 ?v={{.assetVer}}', !adminStyles.some((h) => /\/static\/app\.css/.test(h)) && adminStyles.every((h) => h.endsWith('?v={{.assetVer}}')));
const adminCssIdx = indexOfOrNull(adminLayoutHtml, '/static/css/admin.css');
const adminHeadEndIdx = indexOfOrNull(adminLayoutHtml, '{{.admin_head_end}}');
check('admin 保留 {{.admin_head_end}} 且位于 admin.css 之后', adminCssIdx != null && adminHeadEndIdx != null && adminCssIdx < adminHeadEndIdx);
check('layout/admin 均启用 viewport-fit=cover', /viewport-fit=cover/.test(layoutHtml) && /viewport-fit=cover/.test(adminLayoutHtml));
check(
  'admin 不再固定 data-clv-theme="light"',
  !/data-clv-theme="light"/.test(adminLayoutHtml),
  (adminLayoutHtml.match(/<html[^>]*>/) || [''])[0].slice(0, 120),
);
check('admin 使用 data-clv-theme="auto"（或 dark）', /<html[^>]*data-clv-theme="(auto|dark)"/.test(adminLayoutHtml));
check(
  'layout 保留服务端主题与字号缩放属性',
  /data-clv-theme="\{\{\.prefs\.Theme\}\}"/.test(layoutHtml) && /--clv-font-scale:\s*\{\{\.prefs\.FontScale\}\}%/.test(layoutHtml),
);

let staticRefs = new Map();
for (const file of readdirSync(TEMPLATE_DIR).filter((f) => f.endsWith('.html'))) {
  const content = readFileSync(join(TEMPLATE_DIR, file), 'utf8');
  for (const m of content.matchAll(/(?:href|src)="(\/static\/[^"?#]+)/g)) staticRefs.set(m[1], file);
}
const missingAssets = [];
for (const [url, file] of staticRefs) {
  const rel = url.replace(/^\/static\//, '');
  const full = join(STATIC_DIR, rel);
  if (!existsSync(full) || !statSync(full).isFile()) missingAssets.push(`${url}（${file}）`);
}
check(
  `模板引用的 /static 资源全部存在（${staticRefs.size} 个）`,
  missingAssets.length === 0,
  missingAssets.join(', ') || [...staticRefs.keys()].sort().join(', '),
);

const mainGo = read('main.go');
check('动态路由 /theme.css 已注册', /GET \/theme\.css/.test(mainGo));
check('动态路由 /favicon.svg 已注册', /GET \/favicon\.svg/.test(mainGo));

// -------------------------------------------------------------------
// 6. {{define}} 唯一性与关键页面块
// -------------------------------------------------------------------
section('模板定义与关键块');
const defines = new Map();
const duplicates = [];
for (const file of readdirSync(TEMPLATE_DIR).filter((f) => f.endsWith('.html'))) {
  const content = readFileSync(join(TEMPLATE_DIR, file), 'utf8');
  for (const m of content.matchAll(/\{\{\s*define\s+"([^"]+)"\s*\}\}/g)) {
    if (defines.has(m[1])) duplicates.push(`${m[1]}（${defines.get(m[1])} 与 ${file}）`);
    else defines.set(m[1], file);
  }
}
check(`{{define}} 名称全局唯一（${defines.size} 个）`, duplicates.length === 0, duplicates.join('; ') || '无重复');

const REQUIRED_DEFINES = [
  'layout.html', 'admin_layout.html',
  'pg_index', 'pg_detail', 'pg_compose', 'pg_settings', 'pg_login',
  'pg_admin_login', 'pg_dashboard', 'pg_admin_settings', 'pg_admin_posts',
  'pg_terms', 'pg_privacy', 'pg_manual', 'pg_chat', 'pg_food', 'pg_install', 'tip_modal',
];
const missingDefines = REQUIRED_DEFINES.filter((n) => !defines.has(n));
check('关键模板定义仍存在', missingDefines.length === 0, missingDefines.join(', ') || REQUIRED_DEFINES.length + ' 个');

const layoutBlocks = [
  '{{define "layout.html"}}',
  'window.CLV=window.CLV||{hooks:{cardHtml:[],cardEl:[],afterRender:[]}}',
  '<main class="container" id="main-content">',
  '{{pageContent .Page .}}',
  'class="topbar"',
  'class="capsule-wrap"',
  'id="site-splash"',
  'data-page="{{.Page}}"',
  '<script src="/static/js/core/utils.js?v={{.assetVer}}" defer></script>',
  '<script src="/static/js/ui/actions.js?v={{.assetVer}}" defer></script>',
  '<script src="/static/js/main.js?v={{.assetVer}}" defer></script>',
  '<script src="/static/liquid-glass.js?v={{.assetVer}}" defer></script>',
];
const missingLayoutBlocks = layoutBlocks.filter((s) => !layoutHtml.includes(s));
check('layout.html 关键块/脚本完整', missingLayoutBlocks.length === 0, missingLayoutBlocks.join(' | ') || `${layoutBlocks.length} 项`);

const adminBlocks = [
  '{{define "admin_layout.html"}}',
  'window.CLV=window.CLV||{hooks:{cardHtml:[],cardEl:[],afterRender:[]}}',
  'class="sidebar"',
  'class="admin-top"',
  'class="admin-main"',
  '{{pageContent .Page .}}',
  'data-page="{{.Page}}"',
  '<script src="/static/js/core/utils.js?v={{.assetVer}}" defer></script>',
  '<script src="/static/js/ui/actions.js?v={{.assetVer}}" defer></script>',
  '<script src="/static/js/pages/admin.js?v={{.assetVer}}" defer></script>',
  '<script src="/static/js/main.js?v={{.assetVer}}" defer></script>',
];
const missingAdminBlocks = adminBlocks.filter((s) => !adminLayoutHtml.includes(s));
check('admin_layout.html 关键块/脚本完整', missingAdminBlocks.length === 0, missingAdminBlocks.join(' | ') || `${adminBlocks.length} 项`);

// -------------------------------------------------------------------
// 6.1 模板组件化、语义与无障碍标记（Batch 3）
// -------------------------------------------------------------------
section('模板组件化与无障碍（Batch 3）');

const templateFiles = readdirSync(TEMPLATE_DIR).filter((f) => f.endsWith('.html'));
const templateSources = new Map(templateFiles.map((f) => [f, readFileSync(join(TEMPLATE_DIR, f), 'utf8')]));
const allTemplates = [...templateSources.values()].join('\n');
const frontHtml = templateSources.get('front.html') || '';
const partialsHtml = templateSources.get('partials.html') || '';

const csrfDefCount = [...allTemplates.matchAll(/\{\{define "csrf_field"\}\}/g)].length;
const prefsDefCount = [...allTemplates.matchAll(/\{\{define "prefs_controls"\}\}/g)].length;
check(
  'partials.html 存在且 csrf_field / prefs_controls 唯一定义',
  partialsHtml.length > 0 && csrfDefCount === 1 && prefsDefCount === 1,
  `csrf_field ${csrfDefCount} / prefs_controls ${prefsDefCount}`,
);
check(
  'csrf_field 保留隐藏域结构',
  partialsHtml.includes('{{define "csrf_field"}}<input type="hidden" name="_csrf" value="{{.}}">{{end}}'),
);

const bareCsrf = [];
for (const [f, src] of templateSources) {
  if (f === 'partials.html') continue;
  for (const m of src.matchAll(/<input[^>]*name="_csrf"[^>]*>/g)) bareCsrf.push(`${f}: ${m[0].slice(0, 72)}`);
}
const csrfCalls = [...allTemplates.matchAll(/\{\{template "csrf_field" ([^}]+)\}\}/g)].map((m) => m[1].trim());
const csrfDot = csrfCalls.filter((x) => x === '.csrf').length;
const csrfDollar = csrfCalls.filter((x) => x === '$.csrf').length;
check('核心模板无裸 name="_csrf"（仅 partials.html 定义）', bareCsrf.length === 0, bareCsrf.slice(0, 3).join(' | ') || '全部走 partial');
check(
  'csrf_field 调用共 62 处（.csrf 36 / $.csrf 26）',
  csrfCalls.length === 62 && csrfDot === 36 && csrfDollar === 26,
  `${csrfCalls.length} 处（.csrf ${csrfDot} / $.csrf ${csrfDollar}）`,
);

const prefsIds = ['pref-email-post', 'pref-email-comment', 'pref-lang', 'notify-enable', 'notify-status', 'prefs-bg-preview', 'prefs-bg-pick', 'prefs-bg-reset', 'prefs-bg-input', 'prefs-bg-status', 'prefs-font', 'prefs-font-value'];
const missingPrefsIds = prefsIds.filter((id) => !partialsHtml.includes(`id="${id}"`));
check(
  'prefs_controls 保留全部原有 ID 与控件',
  missingPrefsIds.length === 0 && partialsHtml.includes('data-group="theme"') && partialsHtml.includes('data-group="columns"'),
  missingPrefsIds.join(', ') || `${prefsIds.length} 个 ID；theme/columns 分组保留`,
);
check(
  'prefs_controls 按 .Page 保留语言文案差异（profile: English (beta)）',
  partialsHtml.includes('{{if eq .Page "pg_profile"}}English (beta){{else}}English{{end}}') &&
    partialsHtml.includes('{{if eq .prefs.Lang "en"}}selected{{end}}') &&
    partialsHtml.includes('{{if eq .prefs.EmailNewPost 1}}checked{{end}}') &&
    partialsHtml.includes('{{if eq .prefs.Columns 1}}'),
);

function defineBlocksOf(src) {
  const re = /\{\{define "([^"]+)"\}\}/g;
  const marks = [...src.matchAll(re)];
  const out = new Map();
  for (let i = 0; i < marks.length; i++) {
    const start = marks[i].index + marks[i][0].length;
    const end = i + 1 < marks.length ? marks[i + 1].index : src.length;
    out.set(marks[i][1], src.slice(start, end));
  }
  return out;
}

const blockBodies = new Map();
for (const [f, src] of templateSources) {
  for (const [name, body] of defineBlocksOf(src)) blockBodies.set(name, { file: f, body });
}
const pgBlocks = [...blockBodies.entries()].filter(([n]) => n.startsWith('pg_'));
check('保留全部 53 个 pg_* 页面块', pgBlocks.length === 53, `${pgBlocks.length} 个`);

const profileBody = (blockBodies.get('pg_profile') || {}).body || '';
const settingsBody = (blockBodies.get('pg_settings') || {}).body || '';
const prefsCallCount = (frontHtml.match(/\{\{template "prefs_controls" \.\}\}/g) || []).length;
check(
  'pg_profile 设置弹窗与 pg_settings 均调用 prefs_controls（无重复内联）',
  prefsCallCount === 2 &&
    profileBody.includes('{{template "prefs_controls" .}}') &&
    settingsBody.includes('{{template "prefs_controls" .}}') &&
    !profileBody.includes('id="pref-lang"') &&
    !settingsBody.includes('id="pref-lang"') &&
    !profileBody.includes('data-group="theme"') &&
    !settingsBody.includes('data-group="theme"'),
  `调用 ${prefsCallCount} 处`,
);

const badH1 = pgBlocks
  .filter(([, { body }]) => (body.match(/<h1[\s>]/g) || []).length !== 1)
  .map(([n, { body }]) => `${n}=${(body.match(/<h1[\s>]/g) || []).length}`);
check('每个 pg_* 页面块恰有一个 <h1>（无 h1 页面全部补齐）', badH1.length === 0, badH1.join(', ') || `${pgBlocks.length} 页均为 1 个 h1`);

const dialogTargets = [
  ['captcha-modal', 'captcha-title', 'front.html'],
  ['admin-verify-modal', 'admin-verify-title', 'front.html'],
  ['donate-modal', 'donate-title', 'admin_layout.html'],
  ['prefs-modal', 'prefs-title', 'front.html'],
  ['card-modal', 'card-title', 'front.html'],
  ['avatar-modal', 'avatar-title', 'front.html'],
  ['tip-modal', 'tip-title', 'coin.html'],
];
const badDialogs = [];
for (const [modalId, titleId, file] of dialogTargets) {
  const src = templateSources.get(file) || '';
  const at = src.indexOf(`id="${modalId}"`);
  if (at < 0) {
    badDialogs.push(`${modalId} 缺失`);
    continue;
  }
  const chunk = src.slice(at, at + 2400);
  for (const needle of ['role="dialog"', 'aria-modal="true"', `aria-labelledby="${titleId}"`, `id="${titleId}"`]) {
    if (!chunk.includes(needle)) badDialogs.push(`${modalId} 缺 ${needle}`);
  }
}
check(
  `关键弹层 role=dialog / aria-modal / aria-labelledby（${dialogTargets.length} 个）`,
  badDialogs.length === 0,
  badDialogs.join('; ') || 'captcha / admin-verify / donate / prefs / card / avatar / tip',
);

const captchaBoxTag = (frontHtml.match(/<div[^>]*id="captcha-box"[^>]*>/) || [''])[0];
check(
  '#captcha-box 具备 role=button / tabindex=0 / aria-label=刷新验证码',
  ['role="button"', 'tabindex="0"', 'aria-label="刷新验证码"'].every((a) => captchaBoxTag.includes(a)),
  captchaBoxTag.slice(0, 130),
);

const requiredLabels = ['评论昵称', '评论内容', '验证码', '评价内容', '私信内容', '学校名称', '搜索插件', '插件形态', '搜索评论', '搜索审计日志'];
const missingLabels = requiredLabels.filter((l) => !allTemplates.includes(`aria-label="${l}"`));
const schoolLabeled = [...frontHtml.matchAll(/<input[^>]*name="school"[^>]*aria-label="学校名称"[^>]*>/g)].length;
check(
  '关键表单控件具备可访问名称（任务清单逐项覆盖）',
  missingLabels.length === 0 && schoolLabeled === 2,
  missingLabels.length ? `缺少 ${missingLabels.join(', ')}` : `10 类标签；学校输入 ${schoolLabeled} 处`,
);

const unnamedControls = [];
for (const [f, src] of templateSources) {
  const labelFor = new Set([...src.matchAll(/<label\b[^>]*\bfor="([^"]+)"/g)].map((m) => m[1]));
  for (const m of src.matchAll(/<(input|select|textarea)\b[^>]*>/g)) {
    const tag = m[0];
    if (/type="hidden"/i.test(tag) || /\bhidden\b/i.test(tag)) continue;
    if (/aria-label(?:ledby)?=/i.test(tag)) continue;
    const id = (tag.match(/\bid="([^"]+)"/) || [])[1];
    if (id && labelFor.has(id)) continue;
    const before = src.slice(0, m.index);
    if (before.lastIndexOf('<label') > before.lastIndexOf('</label>')) continue;
    unnamedControls.push(`${f}:${src.slice(0, m.index).split('\n').length}`);
  }
}
check(
  '模板中可见表单控件均有可访问名称（无遗漏）',
  unnamedControls.length === 0,
  unnamedControls.slice(0, 5).join(', ') || '0 个缺失',
);

const prefsOptionTags = [...partialsHtml.matchAll(/<div class="prefs-options"([^>]*)>/g)].map((m) => m[1]);
const prefsPressed = [...partialsHtml.matchAll(/aria-pressed="\{\{if eq \.prefs\.(?:Theme|Columns) [^}]+\}\}true\{\{else\}\}false\{\{end\}\}"/g)].length;
check(
  'prefs_controls: .prefs-options 带 role=group + aria-label，按钮带初始 aria-pressed',
  prefsOptionTags.length === 2 && prefsOptionTags.every((a) => a.includes('role="group"') && /aria-label="[^"]+"/.test(a)) && prefsPressed === 11,
  `${prefsOptionTags.length} 组；${prefsPressed} 个按钮`,
);

const cardStylesTag = (frontHtml.match(/<div[^>]*id="card-styles"[^>]*>/) || [''])[0];
const cardPressed = [...frontHtml.matchAll(/aria-pressed="\{\{if eq \.card\.Style "[a-z]+"\}\}true\{\{else\}\}false\{\{end\}\}"/g)].length;
check(
  '名片样式组带 role=group + aria-label，6 个按钮带初始 aria-pressed',
  cardStylesTag.includes('role="group"') && cardStylesTag.includes('aria-label="名片配色"') && cardPressed === 6,
  `${cardPressed} 个按钮`,
);

const starTag = (frontHtml.match(/<div[^>]*class="star-input"[^>]*>/) || [''])[0];
const starPressed = [...frontHtml.matchAll(/aria-pressed="\{\{if ge \.place\.MyScore [1-5]\}\}true\{\{else\}\}false\{\{end\}\}"/g)].length;
check(
  '星级评分组带 role=group + aria-label，5 个按钮带初始 aria-pressed',
  starTag.includes('role="group"') && starTag.includes('aria-label="评分"') && starPressed === 5,
  `${starPressed} 个按钮`,
);

check(
  'admin_layout 提供 skip-link → #admin-main，sidebar 带 aria-label',
  /<a class="skip-link" href="#admin-main">[^<]+<\/a>/.test(adminLayoutHtml) &&
    /<aside[^>]*class="sidebar"[^>]*id="sidebar"[^>]*aria-label="管理导航"/.test(adminLayoutHtml) &&
    /<main[^>]*class="admin-main"[^>]*id="admin-main"/.test(adminLayoutHtml),
);
check(
  '#side-toggle 声明 aria-controls="sidebar" / aria-expanded="false"',
  /id="side-toggle"[^>]*aria-controls="sidebar"[^>]*aria-expanded="false"/.test(adminLayoutHtml),
);

const currentLinks = (layoutHtml.match(/aria-current="page"/g) || []).length;
check('胶囊导航当前页声明 aria-current="page"（4 个入口）', currentLinks === 4, `${currentLinks} 处`);

function unwrappedTables(src) {
  const stack = [];
  const bad = [];
  let count = 0;
  for (const m of src.matchAll(/<(\/?)(div|table)\b[^>]*>/gi)) {
    const closing = m[1] === '/';
    const tag = m[2].toLowerCase();
    if (!closing) {
      if (tag === 'div') {
        stack.push({ tag: 'div', text: m[0] });
      } else {
        count++;
        if (!stack.some((d) => d.tag === 'div' && /class="[^"]*\b(?:table-scroll|doc-table-wrap)\b[^"]*"/.test(d.text))) bad.push(m[0].slice(0, 70));
        stack.push({ tag: 'table', text: m[0] });
      }
    } else {
      const isTable = tag === 'table';
      let i = stack.length - 1;
      while (i >= 0 && (stack[i].tag === 'table') !== isTable) i--;
      if (i >= 0) stack.length = i;
    }
  }
  return { bad, count };
}
const tableAudit = { bad: [], count: 0 };
for (const [f, src] of templateSources) {
  const r = unwrappedTables(src);
  tableAudit.count += r.count;
  for (const b of r.bad) tableAudit.bad.push(`${f}: ${b}`);
}
check(
  `所有表格均被 .table-scroll 或 .doc-table-wrap 包裹（${tableAudit.count} 个）`,
  tableAudit.bad.length === 0 && tableAudit.count === 22,
  tableAudit.bad.slice(0, 3).join(' | ') || `${tableAudit.count} 个表格`,
);
const legalHtml = templateSources.get('legal.html') || '';
check(
  'legal.html 5 个表格全部使用 .doc-table-wrap',
  (legalHtml.match(/<div class="doc-table-wrap">/g) || []).length === 5 && (legalHtml.match(/<table\b/g) || []).length === 5,
);

const captionCount = (allTemplates.match(/<caption class="sr-only">[^<]+<\/caption>/g) || []).length;
check(`所有表格均带 sr-only caption（${captionCount}/${tableAudit.count}）`, captionCount === tableAudit.count && captionCount > 0);

const theadAudit = { bad: [], count: 0 };
for (const m of allTemplates.matchAll(/<thead>[\s\S]*?<\/thead>/g)) {
  for (const th of m[0].matchAll(/<th\b[^>]*>/g)) {
    theadAudit.count++;
    if (!/scope="col"/.test(th[0])) theadAudit.bad.push(th[0].slice(0, 50));
  }
}
const allTh = (allTemplates.match(/<th(?=[\s>])/g) || []).length;
const scopedTh = (allTemplates.match(/<th scope="(?:col|row)"/g) || []).length;
check(
  '表头语义：thead 的 th 均 scope="col"，全部 th 均带 scope',
  theadAudit.bad.length === 0 && theadAudit.count > 0 && allTh === scopedTh,
  theadAudit.bad.slice(0, 3).join(' | ') || `thead ${theadAudit.count} 个；全部 ${scopedTh}/${allTh}`,
);
const kvTable = (templateSources.get('admin.html')?.match(/<table class="kv-table">[\s\S]*?<\/table>/) || [''])[0];
check(
  '后台 .kv-table 行表头带 scope="row"',
  kvTable.length > 0 && /<th scope="row">/.test(kvTable) && !/<th(?![^>]*scope=)/.test(kvTable),
);

const REQUIRED_SLOTS = ['head_end', 'body_end', 'header_html', 'footer_html', 'compose_after', 'detail_actions_after', 'detail_after', 'comments_after', 'profile_after', 'admin_head_end', 'admin_body_end', 'admin_sidebar_after', 'admin_dashboard_after', 'admin_settings_after'];
const missingSlots = REQUIRED_SLOTS.filter((s) => !allTemplates.includes(`{{.${s}}}`) && !allTemplates.includes(`{{$.${s}}}`));
check(`插件 slots 全部保留（${REQUIRED_SLOTS.length} 个）`, missingSlots.length === 0, missingSlots.join(', ') || REQUIRED_SLOTS.join(', '));
check('关键 define 仍存在（layout.html / admin_layout.html / tip_modal）', ['layout.html', 'admin_layout.html', 'tip_modal'].every((n) => defines.has(n)));
check(`Batch 3 后模板静态资源引用仍全部存在（${staticRefs.size} 个）`, missingAssets.length === 0, missingAssets.join(', ') || '含 partials.html');

// -------------------------------------------------------------------
// 7. 分层结构 / app.css 兼容入口 / 主题层清理
// -------------------------------------------------------------------
section('CSS 分层与兼容入口');
const appCss = read('web/static/app.css');
const appNoComments = stripCssComments(appCss);
const appImports = [...appNoComments.matchAll(/@import\s+url\(\s*["']?([^"')]+)["']?\s*\)\s*;/g)].map((m) => m[1]);
const appRest = appNoComments.replace(/@import\s+url\(\s*["']?([^"')]+)["']?\s*\)\s*;/g, '').trim();
const expectedImports = ['css/tokens.css', 'css/themes.css', 'css/base.css', 'css/layout.css', 'css/components.css', 'css/pages.css', 'css/admin.css'];
check('app.css 仅包含 @import（兼容入口）', appRest === '', appRest.slice(0, 80) || `${appImports.length} 个 @import`);
check('app.css 按 tokens→themes→base→layout→components→pages→admin 导入', JSON.stringify(appImports) === JSON.stringify(expectedImports), appImports.join(' → '));

const rootInLayers = LAYERS.filter((l) => /:root\s*\{/.test(stripCssComments(layerCss[l])));
const themeInLayers = LAYERS.filter((l) => /data-clv-theme/.test(stripCssComments(layerCss[l])));
const importInLayers = LAYERS.filter((l) => /@import\b/.test(stripCssComments(layerCss[l])));
check('分层文件不再声明 :root 令牌', rootInLayers.length === 0, rootInLayers.join(', ') || '无');
check('分层文件不再包含 data-clv-theme 主题覆盖', themeInLayers.length === 0, themeInLayers.join(', ') || '无');
check('分层文件不包含 @import', importInLayers.length === 0, importInLayers.join(', ') || '无');
check(
  '所有 CSS 中 --clv-muted 均未使用旧值 #8a8f9c',
  [tokensCss, themeDefaultCss, themesCss, ...Object.values(layerCss)].every((css) => !/--clv-muted\s*:\s*#8a8f9c/i.test(stripCssComments(css))),
);
check(
  '分层 CSS 没有把后台固定为浅色的高优先级覆盖',
  !/html\s+\.admin-body\s+\.card\.card/.test(layerCss.admin) &&
    !/html\s+\.admin-body\s+input[^{]*\{[^}]*background:\s*#fff\s*!important/i.test(layerCss.admin),
);
check('admin.css 后台表头已 token 化', /html\s+\.admin-body\s+\.table\s+th\s*\{[^}]*background:\s*var\(--clv-bg\)/.test(stripCssComments(layerCss.admin)));

// -------------------------------------------------------------------
// 8. 对比度审计（浅色 / 深色 / auto 深色 / 5 预设 / 组件语义对）
// -------------------------------------------------------------------
section('对比度审计（token 与组件语义）');
function ck(label, fg, bg, vars, min, base = '#ffffff') {
  const r = contrastVals(fg, bg, vars, base);
  check(label, r != null && r >= min, r == null ? `无法解析 ${fg} / ${bg}` : `${ratioText(r)} (${fg} / ${bg})`);
}

ck('浅色 text / card ≥4.5', '--clv-text', '--clv-card', tokens, 4.5, '--clv-card');
ck('浅色 text-2 / card ≥4.5', '--clv-text-2', '--clv-card', tokens, 4.5, '--clv-card');
ck('浅色 text-2 / bg ≥4.5', '--clv-text-2', '--clv-bg', tokens, 4.5, '--clv-bg');
ck('浅色 accent-text / card ≥4.5', '--clv-accent-text', '--clv-card', tokens, 4.5, '--clv-card');
ck('浅色 accent-text / bg ≥4.5', '--clv-accent-text', '--clv-bg', tokens, 4.5, '--clv-bg');
ck('浅色 on-accent / accent ≥4.5', '--clv-on-accent', '--clv-accent', tokens, 4.5);
ck('浅色 on-accent / accent-2 ≥4.5', '--clv-on-accent', '--clv-accent-2', tokens, 4.5);
ck('浅色 success-text / success-soft ≥4.5', '--clv-success-text', '--clv-success-soft', tokens, 4.5);
ck('浅色 warn-text / warning-soft ≥4.5', '--clv-warn-text', '--clv-warning-soft', tokens, 4.5);
ck('浅色 danger-text / danger-soft ≥4.5', '--clv-danger-text', '--clv-danger-soft', tokens, 4.5);
ck('浅色 info-text / info-soft ≥4.5', '--clv-info-text', '--clv-info-soft', tokens, 4.5);
ck('浅色 chip 字 / chip 底 ≥4.5', '--clv-chip-color', '--clv-chip-bg', tokens, 4.5);
ck('浅色 chip 激活字 / 激活底 ≥4.5', '--clv-chip-active-color', '--clv-chip-active-bg', tokens, 4.5);
ck('浅色 chip-toggle 字 / card ≥4.5', '--clv-chip-toggle-color', '--clv-card', tokens, 4.5, '--clv-card');
ck('浅色评分星未选 / card ≥3', '--clv-star-empty', '--clv-card', tokens, 3, '--clv-card');
ck('浅色评分星已选 / card ≥3', '--clv-star-active', '--clv-card', tokens, 3, '--clv-card');
check('浅色 --clv-guest-bg 保持 #ffffff', tokens.get('--clv-guest-bg') === '#ffffff');
ck('浅色 text / bg ≥4.5', '--clv-text', '--clv-bg', tokens, 4.5, '--clv-bg');
ck('浅色 text-2 / surface-alt ≥4.5', '--clv-text-2', '--clv-bg-alt', tokens, 4.5, '--clv-bg-alt');
ck('浅色 muted / card ≥4.5', '--clv-muted', '--clv-card', tokens, 4.5, '--clv-card');
ck('浅色 muted / bg ≥4.5', '--clv-muted', '--clv-bg', tokens, 4.5, '--clv-bg');
ck('浅色 muted / surface-alt ≥4.5', '--clv-muted', '--clv-bg-alt', tokens, 4.5, '--clv-bg-alt');
ck('浅色 accent-text / surface-alt ≥4.5', '--clv-accent-text', '--clv-bg-alt', tokens, 4.5, '--clv-bg-alt');
ck('浅色 on-accent / accent-hover ≥4.5', '--clv-on-accent', '--clv-accent-hover', tokens, 4.5);
ck('浅色 coral-text / card ≥4.5', '--clv-coral-text', '--clv-card', tokens, 4.5, '--clv-card');
ck('浅色 coral-text / coral-soft ≥4.5', '--clv-coral-text', '--clv-coral-soft', tokens, 4.5, '--clv-card');
ck('浅色 chip-toggle 字 / chip-bg ≥4.5', '--clv-chip-toggle-color', '--clv-chip-bg', tokens, 4.5);

ck('深色 text / card ≥4.5', '--clv-text', '--clv-card', darkAll, 4.5, '--clv-card');
ck('深色 text-2 / card ≥4.5', '--clv-text-2', '--clv-card', darkAll, 4.5, '--clv-card');
ck('深色 accent-text / card ≥4.5', '--clv-accent-text', '--clv-card', darkAll, 4.5, '--clv-card');
ck('深色 accent-text / bg ≥4.5', '--clv-accent-text', '--clv-bg', darkAll, 4.5, '--clv-bg');
ck('深色 success-text / success-soft ≥4.5', '--clv-success-text', '--clv-success-soft', darkAll, 4.5, '--clv-card');
ck('深色 warn-text / warning-soft ≥4.5', '--clv-warn-text', '--clv-warning-soft', darkAll, 4.5, '--clv-card');
ck('深色 danger-text / danger-soft ≥4.5', '--clv-danger-text', '--clv-danger-soft', darkAll, 4.5, '--clv-card');
ck('深色 info-text / info-soft ≥4.5', '--clv-info-text', '--clv-info-soft', darkAll, 4.5, '--clv-card');
ck('深色 on-accent / accent ≥4.5', '--clv-on-accent', '--clv-accent', darkAll, 4.5);
ck('深色 chip 字 / chip 底 ≥4.5', '--clv-chip-color', '--clv-chip-bg', darkAll, 4.5);
ck('深色 chip 激活字 / 激活底 ≥4.5', '--clv-chip-active-color', '--clv-chip-active-bg', darkAll, 4.5);
ck('深色 chip-toggle 字 / card ≥4.5', '--clv-chip-toggle-color', '--clv-card', darkAll, 4.5, '--clv-card');
ck('深色评分星未选 / card ≥3', '--clv-star-empty', '--clv-card', darkAll, 3, '--clv-card');
ck('深色评分星已选 / card ≥3', '--clv-star-active', '--clv-card', darkAll, 3, '--clv-card');
ck('深色焦点环 / card ≥3', '--clv-accent-text', '--clv-card', darkAll, 3, '--clv-card');
const darkGuest = resolveValue('--clv-guest-bg', darkAll);
const darkBg = resolveValue('--clv-bg', darkAll);
check('深色 --clv-guest-bg 跟随 --clv-bg（不再白底）', darkGuest === darkBg && darkGuest !== '#ffffff', `${darkGuest} === ${darkBg}`);
ck('深色 text / bg ≥4.5', '--clv-text', '--clv-bg', darkAll, 4.5, '--clv-bg');
ck('深色 text-2 / surface-alt ≥4.5', '--clv-text-2', '--clv-bg-alt', darkAll, 4.5, '--clv-bg-alt');
ck('深色 muted / bg ≥4.5', '--clv-muted', '--clv-bg', darkAll, 4.5, '--clv-bg');
ck('深色 muted / surface-alt ≥4.5', '--clv-muted', '--clv-bg-alt', darkAll, 4.5, '--clv-bg-alt');
ck('深色 accent-text / surface-alt ≥4.5', '--clv-accent-text', '--clv-bg-alt', darkAll, 4.5, '--clv-bg-alt');
ck('深色 on-accent / accent-2 ≥4.5', '--clv-on-accent', '--clv-accent-2', darkAll, 4.5);
ck('深色 on-accent / accent-hover ≥4.5', '--clv-on-accent', '--clv-accent-hover', darkAll, 4.5);
ck('深色 coral-text / card ≥4.5', '--clv-coral-text', '--clv-card', darkAll, 4.5, '--clv-card');
ck('深色 coral-text / coral-soft ≥4.5', '--clv-coral-text', '--clv-coral-soft', darkAll, 4.5, '--clv-card');
ck('深色 chip-toggle 字 / chip-bg ≥4.5', '--clv-chip-toggle-color', '--clv-chip-bg', darkAll, 4.5, '--clv-card');
const autoGuest = resolveValue('--clv-guest-bg', autoDarkAll);
check('auto 深色 --clv-guest-bg 同样跟随 --clv-bg', autoGuest !== '#ffffff' && autoGuest === resolveValue('--clv-bg', autoDarkAll), autoGuest);

// auto 深色完整对比度套件（与 dark 同值，但独立校验 auto 变量块解析结果）
const autoThemeChecks = [
  ['text / card', '--clv-text', '--clv-card', 4.5, '--clv-card'],
  ['text / bg', '--clv-text', '--clv-bg', 4.5, '--clv-bg'],
  ['text-2 / card', '--clv-text-2', '--clv-card', 4.5, '--clv-card'],
  ['muted / card', '--clv-muted', '--clv-card', 4.5, '--clv-card'],
  ['muted / bg', '--clv-muted', '--clv-bg', 4.5, '--clv-bg'],
  ['muted / surface-alt', '--clv-muted', '--clv-bg-alt', 4.5, '--clv-bg-alt'],
  ['accent-text / card', '--clv-accent-text', '--clv-card', 4.5, '--clv-card'],
  ['accent-text / bg', '--clv-accent-text', '--clv-bg', 4.5, '--clv-bg'],
  ['on-accent / accent', '--clv-on-accent', '--clv-accent', 4.5, '--clv-card'],
  ['on-accent / accent-2', '--clv-on-accent', '--clv-accent-2', 4.5, '--clv-card'],
  ['on-accent / accent-hover', '--clv-on-accent', '--clv-accent-hover', 4.5, '--clv-card'],
  ['chip 字 / chip 底', '--clv-chip-color', '--clv-chip-bg', 4.5, '--clv-card'],
  ['激活 chip', '--clv-chip-active-color', '--clv-chip-active-bg', 4.5, '--clv-card'],
  ['chip-toggle / card', '--clv-chip-toggle-color', '--clv-card', 4.5, '--clv-card'],
  ['star-empty / card', '--clv-star-empty', '--clv-card', 3, '--clv-card'],
  ['star-active / card', '--clv-star-active', '--clv-card', 3, '--clv-card'],
  ['success-text / success-soft', '--clv-success-text', '--clv-success-soft', 4.5, '--clv-card'],
  ['warn-text / warning-soft', '--clv-warn-text', '--clv-warning-soft', 4.5, '--clv-card'],
  ['danger-text / danger-soft', '--clv-danger-text', '--clv-danger-soft', 4.5, '--clv-card'],
  ['info-text / info-soft', '--clv-info-text', '--clv-info-soft', 4.5, '--clv-card'],
  ['coral-text / card', '--clv-coral-text', '--clv-card', 4.5, '--clv-card'],
  ['coral-text / coral-soft', '--clv-coral-text', '--clv-coral-soft', 4.5, '--clv-card'],
  ['focus ring / card', '--clv-accent-text', '--clv-card', 3, '--clv-card'],
];
for (const [label, fg, bg, min, base] of autoThemeChecks) ck(`auto 深色 ${label} ≥${min}`, fg, bg, autoDarkAll, min, base);

for (const preset of Object.keys(presetVars)) {
  const merged = new Map([...tokens, ...presetVars[preset]]);
  const rMuted = contrastVals('--clv-muted', '--clv-bg', merged, '--clv-bg');
  const rAccent = contrastVals('--clv-accent-text', '--clv-bg', merged, '--clv-bg');
  const rA1 = contrastVals('--clv-on-accent', '--clv-accent', merged, '--clv-card');
  const rA2 = contrastVals('--clv-on-accent', '--clv-accent-2', merged, '--clv-card');
  check(
    `预设 ${preset}：muted/accent-text/on-accent 对比达标`,
    [rMuted, rAccent, rA1, rA2].every((r) => r != null && r >= 4.5),
    `muted ${ratioText(rMuted ?? 0)}，accent-text ${ratioText(rAccent ?? 0)}，on-accent/accent ${ratioText(rA1 ?? 0)}，on-accent/accent-2 ${ratioText(rA2 ?? 0)}`,
  );
}

// 组件语义令牌使用（防止回退到已修复的字面量）
const semanticChecks = [
  ['.skip-link', 'var(--clv-on-accent)', 'skip-link 使用 on-accent（7.32:1）'],
  ['.skip-link', 'var(--clv-accent)', 'skip-link 品牌底使用令牌'],
  ['.nav-badge', 'var(--clv-on-accent)', 'nav-badge 使用 on-accent（7.32:1）'],
  ['.avatar.avatar-login', 'var(--clv-card)', 'avatar-login 随主题表面色'],
  ['.avatar.avatar-login', 'font-size: 11px', 'avatar-login 字号 ≥11px'],
  ['.form-err', 'var(--clv-danger-text)', 'form-err 使用危险 AA 文本色'],
  ['.form-err', 'var(--clv-danger-soft)', 'form-err 使用危险柔和底'],
  ['.form-ok', 'var(--clv-success-text)', 'form-ok 使用成功 AA 文本色'],
  ['.form-ok', 'var(--clv-success-soft)', 'form-ok 使用成功柔和底'],
  ['.chip.chip.active', 'var(--clv-chip-active-color)', 'chip 激活使用语义令牌（浅 4.98 / 深 6.72）'],
  ['.chip.chip.active', 'var(--clv-chip-active-bg)', 'chip 激活底使用语义令牌'],
  ['.chip.chip', 'var(--clv-chip-color)', 'chip 字使用语义令牌'],
  ['.mini-btn.danger', 'var(--clv-danger-text)', 'mini-btn.danger 文本使用令牌'],
  ['.plugin-config-arrow', 'var(--clv-muted)', 'plugin-config-arrow 使用 muted（5.77:1）'],
  ['.tag.ok', 'var(--clv-success-text)', 'tag.ok 使用成功文本令牌'],
  ['.tag.warn', 'var(--clv-warn-text)', 'tag.warn 使用警告文本令牌'],
  ['.tag.danger', 'var(--clv-danger-text)', 'tag.danger 使用危险文本令牌'],
  ['.method.get', 'var(--clv-success-text)', 'method.get 使用成功令牌'],
  ['.method.post', 'var(--clv-info-text)', 'method.post 使用信息令牌'],
  ['.stars-fg', 'var(--clv-star-active)', '评分星已选使用 star-active（5.02:1）'],
  ['.star-input button', 'var(--clv-star-empty)', '星级输入未选使用 star-empty（3.24:1）'],
  ['.star-input button.active', 'var(--clv-star-active)', '星级输入已选使用 star-active'],
  ['.scan-stat.ok b', 'var(--clv-success-text)', '扫描状态成功文本令牌'],
  ['.scan-stat.warn b', 'var(--clv-warn-text)', '扫描状态警告文本令牌'],
  ['.scan-stat.danger b', 'var(--clv-danger-text)', '扫描状态危险文本令牌'],
  ['.scan-stat b', 'var(--clv-accent-text)', '扫描统计数字使用 accent-text'],
  ['.msg-row.mine', 'var(--clv-accent-soft)', '站内信自己气泡使用主题令牌（不再 #ffe3ec）'],
  ['.task-reward', 'var(--clv-accent-text)', '任务奖励使用 accent-text'],
  ['.help-paper a', 'var(--clv-accent-text)', '帮助文档链接使用 accent-text'],
  ['.help-paper code', 'var(--clv-accent-text)', '帮助文档行内代码使用 accent-text'],
  ['.status-badge.ok', 'var(--clv-success-text)', 'status-badge.ok 使用状态令牌'],
  ['.status-badge.warn', 'var(--clv-warn-text)', 'status-badge.warn 使用状态令牌'],
  ['.about-app-download', 'var(--clv-on-accent)', 'about-app-download 使用 on-accent'],
  ['.btn-primary', 'var(--clv-on-accent)', 'btn-primary 使用 on-accent'],
  ['.avatar', 'var(--clv-on-accent)', 'avatar 使用 on-accent'],
  ['.fab', 'var(--clv-on-accent)', 'fab 使用 on-accent'],
  ['.step-dot.active', 'var(--clv-on-accent)', 'step-dot.active 使用 on-accent'],
  ['.chat-msg.mine .chat-bubble', 'var(--clv-on-accent)', '聊天气泡（自己）使用 on-accent'],
  ['.chat-send', 'var(--clv-on-accent)', 'chat-send 使用 on-accent'],
  ['.prefs-options button.active', 'var(--clv-on-accent)', 'prefs 激活按钮使用 on-accent'],
  ['.food-tags input:checked + span', 'var(--clv-on-accent)', 'food-tags 选中使用 on-accent'],
  ['.capsule-item.is-active', 'var(--clv-on-accent)', '胶囊激活项使用 on-accent'],
  ['.side-nav a.active', 'var(--clv-on-accent)', '后台侧栏激活项使用 on-accent'],
  ['.chip.chip.active', 'var(--clv-chip-active-color)', 'chip 激活覆盖不被墨色 !important 压过'],
  ['#bind-email-status.is-ok', 'var(--clv-success-text)', '邮箱绑定成功使用状态令牌'],
];
for (const [sel, needle, label] of semanticChecks) {
  check(label, declsFor(sel).includes(needle), `选择器 ${sel}`);
}
check('chip hover 不被强制成 on-accent（深色下保持 chip 字色）', !declsFor('.chip.chip:hover').includes('var(--clv-on-accent)'));
check('mini-btn.danger 边框不再写死 #f3d4d9', !/\.mini-btn\.danger\s*\{[^}]*#f3d4d9/.test(stripCssComments(layerCss.components)));
check('tip-sheet 不再固定浅底 #fff8ea', !/#fff8ea/.test(stripCssComments(layerCss.components)));
check('tip-sheet 改用语义底色并保留 dvh 回退', hasDecl('.tip-sheet', /var\(--clv-card\)/) && hasDecl('.tip-sheet', /100dvh/));
check('tip-option-label 增加深色胶囊（白字对砖 ≥12:1）', hasDecl('.tip-option-label', /rgba\(20,\s*15,\s*12,\s*\.72\)/));
check('guest-plain 使用 --clv-guest-bg，不再写死白底', hasDecl('body.guest-plain', /var\(--clv-guest-bg\)/) && !/body\.guest-plain\s*\{[^}]*background\s*:\s*#fff/.test(stripCssComments(layerCss.base)));
check('about-app-download small 不再用透明度削弱 on-accent 对比', !/\.about-app-download small\s*\{[^}]*opacity:\s*\.?[0-9]/i.test(stripCssComments(layerCss.pages + layerCss.components)) || /\.about-app-download small\s*\{[^}]*opacity:\s*1\b/i.test(stripCssComments(layerCss.pages)));
check('深色 / auto 深色帮助文档玻璃表面降低高光（保障 muted/accent-text 对比）', /html\[data-clv-theme="dark"\]\s+\.help-paper\s*\{/.test(themesCss) && /html\[data-clv-theme="auto"\]\s+\.help-paper\s*\{/.test(themesCss));

// -------------------------------------------------------------------
// 9. 焦点与键盘
// -------------------------------------------------------------------
section('焦点与可访问性');
const outlineBad = [];
for (const l of LAYERS) {
  const clean = stripCssComments(layerCss[l]);
  const re = /\boutline\s*:\s*(?:0|none)\b/g;
  let m;
  while ((m = re.exec(clean))) outlineBad.push(`${l}: ${clean.slice(Math.max(0, m.index - 30), m.index + 25).replace(/\s+/g, ' ')}`);
}
check('分层 CSS 无未替代的 outline:0 / outline:none', outlineBad.length === 0, outlineBad.slice(0, 3).join(' | ') || '无');
const focusRules = layerRules.base.filter((r) => r.selector.includes(':focus-visible'));
check(
  'base.css 强制可见焦点环（!important + 主题色 + 覆盖 a/button/input/select/textarea/summary）',
  focusRules.some((r) => r.decls.includes('!important') && r.decls.includes('var(--clv-focus-ring') && ['a', 'button', 'input', 'select', 'textarea', 'summary'].every((t) => r.selector.includes(t))),
);
check('搜索框有 focus-within 焦点提示', declsFor('.nav-search:focus-within').includes('--clv-focus-ring-color'));
check('搜索输入用 .nav-search input[type="search"] 压过通用 input 规则（高度/内边距不被撑大）', declsFor('.nav-search input[type="search"]').includes('var(--clv-touch-target-dense)') && declsFor('.nav-search input[type="search"]', { mediaRe: /pointer:\s*coarse/ }).includes('min-height: 42px'));
check('#prefs-font:focus-visible 焦点可见（滑块）', declsFor('#prefs-font:focus-visible').includes('outline-offset'));
check('.food-tags 隐藏输入有 :focus-visible + span 焦点环', layerCss.base.includes('.food-tags input:focus-visible + span'));
check('.media-item 隐藏勾选有 :has(input:focus-visible) 焦点环', layerCss.pages.includes('.media-item:has(input:focus-visible)'));

// -------------------------------------------------------------------
// 10. hover 守卫 / 触控
// -------------------------------------------------------------------
section('hover 守卫与触控目标');
const hoverFiles = {
  ...Object.fromEntries(LAYERS.map((l) => [`css/${l}.css`, layerCss[l]])),
  'css/themes.css': themesCss,
  'theme-default.css': themeDefaultCss,
  'liquid-glass.css': read('web/static/liquid-glass.css'),
};
let hoverRuleCount = 0;
const unguarded = [];
for (const [name, css] of Object.entries(hoverFiles)) {
  for (const r of parseCssRules(css)) {
    if (!r.selector.includes(':hover')) continue;
    hoverRuleCount++;
    const guarded = r.media.some((m) => /hover\s*:\s*hover/.test(m) && /pointer\s*:\s*fine/.test(m));
    if (!guarded) unguarded.push(`${name}: ${r.selector.slice(0, 70)}`);
  }
}
check('所有 :hover 规则均包在 @media (hover: hover) and (pointer: fine) 内', unguarded.length === 0 && hoverRuleCount >= 60, unguarded.slice(0, 4).join(' | ') || `${hoverRuleCount} 条 hover 规则；${hoverFiles['css/base.css'].includes('prefers-reduced-motion: reduce') ? '含 reduced 覆盖' : ''}`);
check('layers 中存在 hover-capable 守卫媒体查询', /@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)/.test(Object.values(layerCss).join('\n')));

const coarseRules = [];
for (const [l, rules] of Object.entries(layerRules)) {
  for (const r of rules) {
    if (r.media.some((m) => /pointer\s*:\s*coarse/.test(m))) coarseRules.push({ l, ...r });
  }
}
const coarseSelectors = new Set();
for (const r of coarseRules) for (const s of splitSelectors(r.selector)) coarseSelectors.add(s);
const REQUIRED_COARSE = [
  '.nav-search', '.nav-search button', '.chip', '.chip-toggle', '.btn', '.icon-btn', '.prefs-close',
  '.mini-btn', '.mini-select', '.notice-close', '.media-remove', '.chat-preview-remove', '.star-input button',
  '.reply-btn', '.chat-more', '.tip-nav', '.tip-close', '.topnav a', '.act', '.view-all', '.avatar-quick',
  '.avatar-link', '.nav-msg', '.chat-file-btn', '#chat-text', '.food-tags span', '.capsule-item', '.help-back',
  '.side-nav a', '.side-foot a', '.oauth-btn', '.plugin-config-head', '.skip-link', '.about-site',
];
const missingCoarse = REQUIRED_COARSE.filter((s) => !coarseSelectors.has(s));
check(
  `@media (pointer: coarse) 覆盖关键交互控件（${REQUIRED_COARSE.length} 项）`,
  coarseRules.length > 0 && missingCoarse.length === 0,
  missingCoarse.join(', ') || `${coarseRules.length} 条 coarse 规则`,
);
check(
  'coarse 块使用 44px 令牌（--clv-touch-target），桌面下限使用 36px（--clv-touch-target-dense）',
  coarseRules.some((r) => r.decls.includes('var(--clv-touch-target)')) && /\.chip\b[^{]*\{[^}]*var\(--clv-touch-target-dense\)/.test(layerCss.pages),
);
const hotSelectors = ['.notice-close::after', '.prefs-close::after', '.media-remove::after', '.chat-preview-remove::after', '.tip-close::after', '.tip-nav::after'];
check('小图标 ::after 热区（36px / coarse 44px）已定义', hotSelectors.every((s) => coarseSelectors.has(s) || layerCss.pages.includes(s)) && layerCss.pages.includes('width: var(--clv-touch-target-dense)'));
check('共享最终触控块位于 pages.css 末尾（后置之，防被压回）', layerCss.pages.lastIndexOf('Batch 2 · 共享最终覆盖') > layerCss.pages.lastIndexOf('.food-tags input:checked + span'));

// -------------------------------------------------------------------
// 11. 三端响应式 / 安全区 / dvh / 溢出
// -------------------------------------------------------------------
section('响应式 · 安全区 · dvh · 溢出');
const TABLET = /min-width:\s*641px/;
const DESKTOP = /min-width:\s*1025px/;
const SMALL = /max-width:\s*560px/;
check('.masonry 手机 1 列 / 平板 2 列 / PC 3 列', hasDecl('.masonry', /columns:\s*1\s*;/) && hasDecl('.masonry', /columns:\s*2\s*;/, { mediaRe: TABLET }) && hasDecl('.masonry', /columns:\s*3\s*;/, { mediaRe: DESKTOP }));
check('.masonry 不再沿用 columns:4 260px 固定写法', !/columns:\s*4\b/.test(stripCssComments(layerCss.components)));
check('.food-grid 手机 1 列 / 平板 2 列 / PC 3 列', hasDecl('.food-grid', /grid-template-columns:\s*1fr\s*;/) && hasDecl('.food-grid', /repeat\(2,\s*minmax\(0,\s*1fr\)\)/, { mediaRe: TABLET }) && hasDecl('.food-grid', /repeat\(3,\s*minmax\(0,\s*1fr\)\)/, { mediaRe: DESKTOP }));
check('.food-grid 基样式不再固定 3 列', !/^\.food-grid\s*\{[^}]*repeat\(3/sm.test(stripCssComments(layerCss.pages)));
check('.container 有 641 / 1025 断点适配', hasDecl('.container', /padding/, { mediaRe: TABLET }) && hasDecl('.container', /padding/, { mediaRe: DESKTOP }));
check('.topbar 有 641 / 1025 断点适配', hasDecl('.topbar', /padding/, { mediaRe: TABLET }) && hasDecl('.topbar', /padding/, { mediaRe: DESKTOP }));
check('.grid2 / .grid2-cards 手机 1 列、≥641 2 列', hasDecl('.grid2', /grid-template-columns:\s*1fr\s*;/) && hasDecl('.grid2', /1fr 1fr/, { mediaRe: TABLET }) && hasDecl('.grid2-cards', /1fr 1fr/, { mediaRe: TABLET }));
check('.chat-card 有 641 断点', hasDecl('.chat-card', /height:/, { mediaRe: TABLET }));
check('.chat-msg-body 手机 82% / ≥641 78%', hasDecl('.chat-msg-body', /max-width:\s*82%/, { mediaRe: null }) && hasDecl('.chat-msg-body', /max-width:\s*min\(78%,\s*560px\)/, { mediaRe: TABLET }));
check('.help-paper 手机 padding 22px 18px（移动优先）', hasDecl('.help-paper', /padding:\s*22px 18px/));
check('.help-paper 有 ≥641 断点', hasDecl('.help-paper', /padding:\s*36px 40px/, { mediaRe: TABLET }));
check('.doc-card / .detail-card 有 ≥641 断点', hasDecl('.doc-card', /padding/, { mediaRe: TABLET }) && hasDecl('.detail-card', /padding/, { mediaRe: TABLET }));
check('遗留 900/700 断点已清理（仅保留 ≤560/≤380/≤340 等小屏微调）', !/@media\s*\(max-width:\s*(?:900|700)px\)/.test(Object.values(layerCss).join('\n')));
check('小屏微调保留且已注释：≤380 / ≤340（layout）与 ≤560（pages）', /@media\s*\(max-width:\s*380px\)/.test(layerCss.layout) && /@media\s*\(max-width:\s*340px\)/.test(layerCss.layout) && /@media\s*\(max-width:\s*560px\)/.test(layerCss.pages));

// 后台抽屉
check('后台侧栏基样式（≤1024）隐藏且不可交互', hasDecl('.sidebar', /translateX\(-100%\)/, { layer: 'admin' }) && hasDecl('.sidebar', /visibility:\s*hidden/, { layer: 'admin' }) && hasDecl('.sidebar', /pointer-events:\s*none/, { layer: 'admin' }));
check('后台侧栏 .open 可见可交互', hasDecl('.sidebar.open', /visibility:\s*visible/, { layer: 'admin' }) && hasDecl('.sidebar.open', /pointer-events:\s*auto/, { layer: 'admin' }));
check('后台 ≥1025 侧栏常驻并隐藏 #side-toggle', hasDecl('.sidebar', /visibility:\s*visible/, { layer: 'admin', mediaRe: DESKTOP }) && hasDecl('#side-toggle', /display:\s*none/, { layer: 'admin', mediaRe: DESKTOP }));
check('后台主内容在 ≥1025 让出 216px', hasDecl('.admin-main', /margin-left:\s*216px/, { layer: 'admin', mediaRe: DESKTOP }) && hasDecl('.admin-top', /margin-left:\s*216px/, { layer: 'admin', mediaRe: DESKTOP }));

// 安全区
const allLayerCss = Object.values(layerCss).join('\n');
check('topbar/container/admin 使用左右安全区', hasDecl('.topbar', /safe-area-inset-left/) && hasDecl('.topbar', /safe-area-inset-right/) && hasDecl('.container', /safe-area-inset-left/) && hasDecl('.admin-top', /safe-area-inset-left/) && hasDecl('.admin-main', /safe-area-inset-right/));
check('胶囊导航底部留白使用 safe-area-inset-bottom', hasDecl('body.has-capsule-nav', /padding-bottom:\s*calc\([^)]*safe-area-inset-bottom/) && hasDecl('.capsule-wrap', /bottom:\s*calc\([^)]*safe-area-inset-bottom/) && hasDecl('body.has-capsule-nav .fab', /bottom:\s*calc\([^)]*safe-area-inset-bottom/));
check('fab / modal / sidebar 使用安全区', hasDecl('.fab', /safe-area-inset-bottom/) && hasDecl('.modal', /safe-area-inset-bottom/) && hasDecl('.sidebar', /safe-area-inset-top/, { layer: 'admin' }));
check('安全区环境变量在分层 CSS 中广泛使用', (allLayerCss.match(/env\(safe-area-inset-/g) || []).length >= 20, `${(allLayerCss.match(/env\(safe-area-inset-/g) || []).length} 处`);

// 100vh → dvh
const noDvh = [];
for (const r of allLayerRules) {
  if (/\b100vh\b/.test(r.decls) && !/100dvh/.test(r.decls)) noDvh.push(r.selector.slice(0, 60));
}
check('无 100vh 无 100dvh 回退的弹层残留', noDvh.length === 0, noDvh.slice(0, 4).join(' | ') || '全部成对');
check('.modal-box 有 max-height + overflow-y（100dvh）', hasDecl('.modal-box', /max-height:/) && hasDecl('.modal-box', /overflow-y:\s*auto/) && hasDecl('.modal-box', /100dvh/));
check('.prefs-box / .card-edit-box / .avatar-dialog 有 dvh 与滚动', ['.prefs-box', '.card-edit-box', '.avatar-dialog'].every((s) => hasDecl(s, /100dvh/) && hasDecl(s, /overflow-y:\s*auto/)));
check('.admin-login-wrap 使用 100vh + 100dvh 回退', hasDecl('.admin-login-wrap', /100vh/) && hasDecl('.admin-login-wrap', /100dvh/));
check('.tip-sheet 使用 100dvh 回退并带底部安全区', hasDecl('.tip-sheet', /100dvh/) && layerCss.components.includes('safe-area-inset-bottom'));

// 横向溢出
check('.table-scroll / .doc-table-wrap 可横向滚动', hasDecl('.table-scroll', /overflow-x:\s*auto/) && hasDecl('.table-scroll', /max-width:\s*100%/) && hasDecl('.doc-table-wrap', /overflow-x:\s*auto/) && hasDecl('.doc-table-wrap', /max-width:\s*100%/));
check('.table-card 限制 max-width', hasDecl('.table-card', /max-width:\s*100%/));
check('前台也用到的 table/page-title/form-ok/admin-verify-box 位于共享 components.css', ['.table', '.table-scroll', '.table-card', '.page-title', '.form-ok', '.admin-verify-box'].every((sel) => declsFor(sel, { layer: 'components' }).length > 0), '共享层已加载');
check('.help-paper 表格自身可横向滚动', hasDecl('.help-paper table', /overflow-x:\s*auto/) && hasDecl('.help-paper table', /display:\s*block/));
check('长文本换行：body / 聊天 / 评论 / 帮助 使用 overflow-wrap', (allLayerCss.match(/overflow-wrap:\s*anywhere/g) || []).length >= 6 && /overflow-wrap:\s*break-word/.test(layerCss.base));

// -------------------------------------------------------------------
// 12. 状态与动效准备
// -------------------------------------------------------------------
section('状态与动效');
const stateSelectors = ['.skeleton', '[aria-busy="true"]', '.toast-region', '.toast', '.empty-state', '.error-state', '.reveal'];
const missingStates = stateSelectors.filter((s) => !selectorIncludes({ selector: s }, s) && !layerCss.base.includes(`${s} {`) && !layerCss.base.includes(`${s},`) && !layerCss.base.includes(`${s}\n`));
for (const s of stateSelectors) {
  const ok = layerRules.base.some((r) => selectorIncludes(r, s));
  check(`base.css 提供 ${s} 状态样式`, ok);
}
check('存在 skeleton keyframes（clv-skeleton）', /@keyframes\s+clv-skeleton/.test(layerCss.base));
check('toast 使用反色高对比（--clv-text 底 / --clv-bg 字）', hasDecl('.toast', /background:\s*var\(--clv-text\)/) && hasDecl('.toast', /color:\s*var\(--clv-bg\)/));
check('toast-region 避开胶囊 + 底部安全区', hasDecl('.toast-region', /safe-area-inset-bottom/) && hasDecl('.toast-region', /--clv-z-toast/));
check('存在 reduced-motion 降低动效块', /@media\s*\(prefers-reduced-motion:\s*reduce\)/.test(layerCss.base));
check('reduced-motion 覆盖新增 hover/active/reveal/skeleton', hasDecl('.skeleton', /animation:\s*none/, { mediaRe: /prefers-reduced-motion:\s*reduce/ }) && hasDecl('.reveal', /transform:\s*none/, { mediaRe: /prefers-reduced-motion:\s*reduce/ }) && hasDecl('.post-card:hover', /transform:\s*none/, { mediaRe: /prefers-reduced-motion:\s*reduce/ }) && hasDecl('.btn:active', /transform:\s*none/, { mediaRe: /prefers-reduced-motion:\s*reduce/ }));
check('存在 :active 按压反馈（no-preference）', layerCss.pages.includes('@media (prefers-reduced-motion: no-preference)') && layerRules.pages.some((r) => r.media.some((m) => /no-preference/.test(m)) && r.selector.includes(':active')));
check('本批过渡使用 motion/duration/ease 令牌', (allLayerCss.match(/transition:[^;]*var\(--clv-(?:motion|duration|ease)/g) || []).length >= 12 && (allLayerCss.match(/var\(--clv-ease-standard\)/g) || []).length >= 6);

// -------------------------------------------------------------------
// 12.1 JS 架构分层与通用 hooks（Batch 4）
// -------------------------------------------------------------------
section('JS 架构分层与通用 hooks（Batch 4）');

const JS_DIR = join(STATIC_DIR, 'js');
const JS_FILES = [
  'core/utils.js', 'core/api.js', 'core/theme.js', 'core/motion.js',
  'ui/toast.js', 'ui/modal.js', 'ui/actions.js', 'ui/tip.js', 'ui/capsule.js',
  'pages/feed.js', 'pages/post.js', 'pages/compose.js', 'pages/profile.js',
  'pages/settings.js', 'pages/food.js', 'pages/admin.js', 'pages/misc.js',
  'main.js',
];
const missingJsModules = JS_FILES.filter((rel) => !existsSync(join(JS_DIR, rel)));
check(
  `JS 模块文件齐全（${JS_FILES.length} 个）`,
  missingJsModules.length === 0,
  missingJsModules.join(', ') || 'core / ui / pages / main',
);

function listJsFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listJsFiles(full));
    else if (entry.isFile() && entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

const syntaxTargets = [
  ...listJsFiles(JS_DIR).sort(),
  join(STATIC_DIR, 'chat.js'),
  join(STATIC_DIR, 'app.js'),
];
for (const file of syntaxTargets) {
  const rel = file.slice(ROOT.length + 1).replace(/\\/g, '/');
  const res = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  check(`node --check ${rel}`, res.status === 0, res.status === 0 ? '语法有效' : (res.stderr || '').trim().split('\n')[0]);
}

const jsText = Object.fromEntries(JS_FILES.map((rel) => [rel, read(`web/static/js/${rel}`)]));
const chatJs = read('web/static/chat.js');
const appJs = read('web/static/app.js');
const allJsText = [...Object.values(jsText), chatJs, appJs].join('\n');
const moduleText = Object.values(jsText).join('\n');
const utilsJs = jsText['core/utils.js'];
const apiJs = jsText['core/api.js'];
const themeJs = jsText['core/theme.js'];
const motionJs = jsText['core/motion.js'];
const toastJs = jsText['ui/toast.js'];
const modalJs = jsText['ui/modal.js'];
const actionsJs = jsText['ui/actions.js'];
const tipJs = jsText['ui/tip.js'];
const capsuleJs = jsText['ui/capsule.js'];
const feedJs = jsText['pages/feed.js'];
const postJs = jsText['pages/post.js'];
const composeJs = jsText['pages/compose.js'];
const profileJs = jsText['pages/profile.js'];
const settingsJs = jsText['pages/settings.js'];
const foodJs = jsText['pages/food.js'];
const adminJs = jsText['pages/admin.js'];
const miscJs = jsText['pages/misc.js'];
const mainJs = jsText['main.js'];

const badIife = [...JS_FILES, 'chat.js', 'app.js'].filter((rel) => {
  const src = rel === 'chat.js' ? chatJs : (rel === 'app.js' ? appJs : jsText[rel]);
  return !/\(function\s*\(\)/.test(src) || !src.includes('window.CLV');
});
check('所有脚本采用 IIFE + window.CLV 命名空间', badIife.length === 0, badIife.join(', ') || '20 个脚本');

const contractNeed = [
  'CLV.core', 'CLV.el', 'CLV.fingerprint', 'CLV.hooks.cardHtml', 'CLV.hooks.cardEl',
  'CLV.hooks.afterRender', 'CLV.version', 'CLV.csrf', 'CLV.userID', 'CLV.coinBalance',
  'CLV.tippedAuthors', 'CLV.toast', 'CLV.api = api',
];
const missingContract = contractNeed.filter((needle) => !moduleText.includes(needle));
check(
  'CLV 契约导出完整（api/el/toast/fingerprint/hooks/version/csrf/userID/coinBalance/tippedAuthors）',
  missingContract.length === 0,
  missingContract.join(', ') || `${contractNeed.length} 项`,
);

check(
  'CLV.api 保留 CSRF/指纹/FormData 与非 JSON/302 会话提示',
  ['X-CSRF-Token', 'X-Fingerprint', 'X-Requested-With', '服务器返回了非 JSON 响应', '登录状态已失效，请刷新页面后重试']
    .every((s) => apiJs.includes(s)) && !/Content-Type/i.test(apiJs),
);

check(
  'CLV.hooks 的 cardHtml/cardEl/afterRender 语义保留',
  ['hooks.cardHtml', 'hooks.cardEl', 'hooks.afterRender', 'clv-plugin-card-extra']
    .every((s) => feedJs.includes(s)),
);

check(
  'toast 使用可访问非阻塞区域 + 队列/自动消失/点击关闭',
  toastJs.includes("className = 'toast-region'") &&
    toastJs.includes("'role', 'status'") &&
    toastJs.includes("'aria-live', 'polite'") &&
    toastJs.includes('queue') &&
    toastJs.includes('setTimeout') &&
    toastJs.includes("addEventListener('click'"),
);
check('全部 JS 不再使用 alert()', !/\balert\s*\(/.test(allJsText));

check(
  'modal 提供焦点陷阱/Tab/Esc/焦点恢复',
  ['function trapFocus', "ev.key === 'Tab'", "ev.key === 'Escape'", 'function restoreFocus', 'function focusables']
    .every((s) => modalJs.includes(s)),
);
check(
  'modal 提供引用计数滚动锁与 inert 背景',
  ['function lockScroll', 'function unlockScroll', 'locks[bodyClass]', "setAttribute('inert'", 'function applyTopInert']
    .every((s) => modalJs.includes(s)),
);
check(
  'captcha/admin-verify/card/prefs/avatar/donate/tip 接入 CLV.modal',
  [composeJs, profileJs, settingsJs, adminJs, tipJs].every((src) => src.includes('CLV.modal')),
);

check(
  'theme 监听系统主题变化并同步 data-clv-cz-mode（含旧 addListener）',
  themeJs.includes("prefers-color-scheme: dark") &&
    themeJs.includes("addEventListener('change'") &&
    themeJs.includes('addListener') &&
    themeJs.includes('data-clv-cz-mode'),
);
check(
  'motion 提供实时 reduced-motion、onChange 与 reveal IntersectionObserver',
  motionJs.includes("prefers-reduced-motion: reduce") &&
    motionJs.includes('IntersectionObserver') &&
    motionJs.includes('function onChange') &&
    motionJs.includes('function reveal') &&
    motionJs.includes('function ok'),
);
check(
  'reveal 无 JS 兜底可见',
  layoutHtml.includes('.reveal{opacity:1!important;transform:none!important}') &&
    adminLayoutHtml.includes('.reveal{opacity:1!important;transform:none!important}'),
);

check(
  '分段控件点击同步 aria-pressed（prefs/card/star）',
  [settingsJs, profileJs, foodJs].every((src) => src.includes("setAttribute('aria-pressed'")),
);
check(
  'reduced-motion 覆盖 chat/capsule/splash/tip',
  chatJs.includes('CLV.motion') &&
    capsuleJs.includes('CLV.motion') &&
    miscJs.includes('CLV.motion') &&
    tipJs.includes('CLV.motion'),
);
check(
  'reduced-motion 下 capsule 立即导航、tip 结算不被跳过',
  capsuleJs.includes('window.location.href = a.href') &&
    tipJs.includes('busy = false') &&
    tipJs.includes('closeTip()') &&
    tipJs.includes('reduce ? 0 : FX_MS') &&
    /var FX_MS = 460/.test(tipJs),
);
check(
  '评论/聊天“加载更早”有加载中…、aria-busy 与失败恢复',
  postJs.includes('加载中…') && postJs.includes('aria-busy') &&
    chatJs.includes('加载中…') && chatJs.includes('aria-busy') &&
    chatJs.includes('moreHTML'),
);
check(
  '验证码盒子支持 Enter/Space 刷新（主验证码 + food-captcha-box）',
  composeJs.includes("captchaBox.addEventListener('keydown'") &&
    foodJs.includes("box.addEventListener('keydown'") &&
    foodJs.includes("e.key === 'Enter'"),
);
const foodCaptchaTag = (frontHtml.match(/<div[^>]*id="food-captcha-box"[^>]*>/) || [''])[0];
check(
  '#food-captcha-box 具备 role=button / tabindex=0 / aria-label=刷新验证码',
  ['role="button"', 'tabindex="0"', 'aria-label="刷新验证码"'].every((a) => foodCaptchaTag.includes(a)),
  foodCaptchaTag.slice(0, 130),
);
check(
  '后台侧栏同步 aria-expanded，支持 Esc/外点/焦点与桌面判定',
  adminJs.includes("setAttribute('aria-expanded'") &&
    adminJs.includes("'Escape'") &&
    adminJs.includes('function closeSide') &&
    adminJs.includes('function isDesktop'),
);
check(
  'data-confirm 全局委托在所有布局加载',
  actionsJs.includes('form[data-confirm]') &&
    actionsJs.includes("document.addEventListener('submit'") &&
    layoutHtml.includes('/static/js/ui/actions.js') &&
    adminLayoutHtml.includes('/static/js/ui/actions.js'),
);
check(
  'window 全局函数保留（dismissNotice/openDonate/closeDonate）',
  miscJs.includes('window.dismissNotice') &&
    adminJs.includes('window.openDonate') &&
    adminJs.includes('window.closeDonate'),
);

const INIT_OWNERS = {
  initSplash: 'pages/misc.js',
  initTip: 'ui/tip.js',
  initAppRecommend: 'pages/misc.js',
  initNotice: 'pages/misc.js',
  initMasonry: 'pages/feed.js',
  initCommentForm: 'pages/post.js',
  initCompose: 'pages/compose.js',
  initSendCode: 'pages/misc.js',
  initBindEmail: 'pages/profile.js',
  initInstall: 'pages/misc.js',
  initPatrol: 'pages/admin.js',
  initAdmin: 'pages/admin.js',
  initMigrate: 'pages/admin.js',
  initTopicBar: 'pages/feed.js',
  initAvatarEditor: 'pages/profile.js',
  initPrefs: 'pages/settings.js',
  initCardEditor: 'pages/profile.js',
  initFoodImagePreview: 'pages/food.js',
  initFoodCaptcha: 'pages/food.js',
  initFoodRating: 'pages/food.js',
  initPWA: 'pages/misc.js',
};
const missingInitOwners = Object.entries(INIT_OWNERS)
  .filter(([name, file]) => !jsText[file] || !jsText[file].includes(`registerInit('${name}'`));
check(
  '原有 21 个 init 全部有归属并注册',
  Object.keys(INIT_OWNERS).length === 21 && missingInitOwners.length === 0,
  missingInitOwners.map(([n, f]) => `${n}→${f}`).join(', ') || '21/21',
);
const NEW_INITS = {
  initTheme: 'core/theme.js',
  initMotion: 'core/motion.js',
  initActions: 'ui/actions.js',
  initCapsule: 'ui/capsule.js',
  initSelfUpdate: 'pages/admin.js',
};
const missingNewInits = Object.entries(NEW_INITS)
  .filter(([name, file]) => !jsText[file] || !jsText[file].includes(`registerInit('${name}'`));
check(
  '新增 init（theme/motion/actions/capsule/self-update）已注册',
  missingNewInits.length === 0,
  missingNewInits.map(([n, f]) => `${n}→${f}`).join(', ') || `${Object.keys(NEW_INITS).length} 项`,
);
check(
  'main.js 在 DOMContentLoaded/ready 运行注册 init 并设置 __modularLoaded',
  mainJs.includes('DOMContentLoaded') && mainJs.includes('readyState') &&
    mainJs.includes('CLV._inits') && mainJs.includes('__modularLoaded'),
);
check(
  'app.js 为小兼容 shim（不保留旧逻辑，按顺序加载模块）',
  statSync(join(STATIC_DIR, 'app.js')).size < 5000 &&
    appJs.includes('__modularLoaded') &&
    appJs.includes("'/static/js/'") &&
    appJs.includes("'main.js'") &&
    !appJs.includes('function initMasonry'),
  `${statSync(join(STATIC_DIR, 'app.js')).size} bytes`,
);
check(
  'chat.js 复用 CLV.api/CLV.core 且无重复 fetch/CSRF 实现',
  chatJs.includes('CLV.api(') &&
    chatJs.includes('CLV.core') &&
    chatJs.includes('core.formatTime') &&
    !/fetch\s*\(/.test(chatJs) &&
    !chatJs.includes('fetchJSON'),
);

const orderedByIndex = (text, needles) => {
  let prev = -1;
  for (const needle of needles) {
    const idx = text.indexOf(needle);
    if (idx < 0 || idx <= prev) return false;
    prev = idx;
  }
  return true;
};
const coreOrder = ['core/utils.js', 'core/api.js', 'core/theme.js', 'core/motion.js'];
const uiOrder = ['ui/toast.js', 'ui/modal.js', 'ui/actions.js', 'ui/tip.js', 'ui/capsule.js'];
check(
  'layout 按 core → ui → misc → main 顺序加载且无 app.js',
  orderedByIndex(layoutHtml, [...coreOrder, ...uiOrder, 'pages/misc.js', 'main.js'].map((x) => `/static/js/${x}`)) &&
    !layoutHtml.includes('/static/app.js'),
);
const layoutScriptTags = [...layoutHtml.matchAll(/<script\s+src="([^"]+)"([^>]*)>/g)];
check(
  'layout 外部脚本均为 defer 且带 ?v={{.assetVer}}',
  layoutScriptTags.length >= 12 &&
    layoutScriptTags.every((m) => /\bdefer\b/.test(m[2]) && m[1].endsWith('?v={{.assetVer}}')),
  `${layoutScriptTags.length} 个脚本`,
);
const layoutMap = [
  ['pg_index → feed', '{{if eq .Page "pg_index"}}<script src="/static/js/pages/feed.js?v={{.assetVer}}" defer></script>{{end}}'],
  ['pg_detail → post', '{{if eq .Page "pg_detail"}}<script src="/static/js/pages/post.js?v={{.assetVer}}" defer></script>{{end}}'],
  ['pg_compose/pg_edit → compose', '{{if or (eq .Page "pg_compose") (eq .Page "pg_edit")}}<script src="/static/js/pages/compose.js?v={{.assetVer}}" defer></script>{{end}}'],
  ['pg_profile → profile', '{{if eq .Page "pg_profile"}}<script src="/static/js/pages/profile.js?v={{.assetVer}}" defer></script>'],
  ['pg_profile → settings', '{{if eq .Page "pg_profile"}}<script src="/static/js/pages/profile.js?v={{.assetVer}}" defer></script>\n<script src="/static/js/pages/settings.js?v={{.assetVer}}" defer></script>{{end}}'],
  ['pg_settings → settings', '{{if eq .Page "pg_settings"}}<script src="/static/js/pages/settings.js?v={{.assetVer}}" defer></script>{{end}}'],
  ['pg_food* → food', '{{if or (eq .Page "pg_food") (eq .Page "pg_food_new") (eq .Page "pg_food_detail")}}<script src="/static/js/pages/food.js?v={{.assetVer}}" defer></script>{{end}}'],
  ['pg_chat → chat.js', '{{if eq .Page "pg_chat"}}<script src="/static/chat.js?v={{.assetVer}}" defer></script>{{end}}'],
];
for (const [label, needle] of layoutMap) check(`条件脚本映射：${label}`, layoutHtml.includes(needle));
check(
  'layout/admin body 带 data-page="{{.Page}}"',
  /<body[^>]*data-page="\{\{\.Page\}\}"/.test(layoutHtml) &&
    /<body[^>]*data-page="\{\{\.Page\}\}"/.test(adminLayoutHtml),
);
check(
  'front.html 移除 chat.js 标签（由 layout 条件加载并保留 URL）',
  !frontHtml.includes('/static/chat.js') &&
    layoutHtml.includes('{{if eq .Page "pg_chat"}}<script src="/static/chat.js?v={{.assetVer}}" defer></script>{{end}}'),
);
check(
  'layout 胶囊内联脚本迁入 capsule.js',
  !layoutHtml.includes('clvCapsuleIdx') && capsuleJs.includes('clvCapsuleIdx'),
);
check(
  'admin.html 内联 self-update 迁入 admin.js（保留 confirm/禁用/CSRF/刷新）',
  !templateSources.get('admin.html').includes('/admin/update/apply') &&
    adminJs.includes('initSelfUpdate') &&
    adminJs.includes('/admin/update/apply') &&
    adminJs.includes('confirm(') &&
    adminJs.includes('btn.disabled = true') &&
    adminJs.includes('location.reload()'),
);

const adminOrderNeed = [...coreOrder, ...uiOrder.slice(0, 3), 'pages/admin.js', 'main.js']
  .map((x) => `/static/js/${x}`);
check(
  'admin_layout 按 core → ui(toast/modal/actions) → admin → main 加载',
  orderedByIndex(adminLayoutHtml, adminOrderNeed) && !adminLayoutHtml.includes('/static/app.js'),
);
check(
  'admin_layout 不加载 tip/capsule/misc 与 app.js',
  !adminLayoutHtml.includes('/static/js/ui/tip.js') &&
    !adminLayoutHtml.includes('/static/js/ui/capsule.js') &&
    !adminLayoutHtml.includes('/static/js/pages/misc.js') &&
    !adminLayoutHtml.includes('/static/app.js'),
);
const adminScriptTags = [...adminLayoutHtml.matchAll(/<script\s+src="([^"]+)"([^>]*)>/g)];
check(
  'admin_layout 外部脚本均为 defer 且带 ?v={{.assetVer}}',
  adminScriptTags.length === 9 &&
    adminScriptTags.every((m) => /\bdefer\b/.test(m[2]) && m[1].endsWith('?v={{.assetVer}}')),
  `${adminScriptTags.length} 个脚本`,
);

// -------------------------------------------------------------------
// 12.5 Batch 5：加载/空/错误态与无障碍状态收口
// -------------------------------------------------------------------
section('加载/空/错误态与无障碍状态收口（Batch 5）');

const tagById = (html, id) => (html.match(new RegExp(`<[^>]*\\bid="${id}"[^>]*>`)) || [''])[0];
const tagsWithId = (html, id) => html.match(new RegExp(`<[^>]*\\bid="${id}"[^>]*>`, 'g')) || [];

check(
  'Feed 首次加载注入 4 个骨架卡片，首次请求完成（成功/空/失败）立即移除',
  feedJs.includes('SKELETON_CARDS = 4') &&
    feedJs.includes('feed-skeleton-card') &&
    feedJs.includes("card.setAttribute('aria-hidden', 'true')") &&
    feedJs.includes('skeleton sk-line') &&
    feedJs.includes('skeleton sk-media') &&
    feedJs.includes('box.appendChild(frag)') &&
    feedJs.includes("box.querySelectorAll('.feed-skeleton-card')") &&
    feedJs.includes('if (last === 0) showSkeleton()') &&
    (feedJs.match(/clearSkeleton\(\);/g) || []).length >= 3,
);
check(
  'Feed 加载中对 #masonry 设置 aria-busy，请求结束移除',
  feedJs.includes("box.setAttribute('aria-busy', 'true')") &&
    feedJs.includes("box.removeAttribute('aria-busy')") &&
    feedJs.includes('setMasonryBusy(true)') &&
    feedJs.includes('setMasonryBusy(false)'),
);
const componentsNorm = norm(layerCss.components);
check(
  'components.css 提供最小 token 化 Feed 骨架样式（复用 .skeleton）',
  /\.feed-skeleton-card\s*\{/.test(layerCss.components) &&
    /\.feed-skeleton-card\s+\.sk-line\s*\{/.test(layerCss.components) &&
    /\.feed-skeleton-card\s+\.sk-line\.sk-title\s*\{/.test(layerCss.components) &&
    /\.feed-skeleton-card\s+\.sk-media\s*\{/.test(layerCss.components) &&
    componentsNorm.includes('@media (prefers-reduced-motion: reduce) { .feed-skeleton-card .skeleton { animation: none;'),
  '含 reduce-motion 关闭动画',
);
check(
  'Feed 保留原有 loading/retry/empty/到底文案与重试键盘行为',
  ['加载中...', '加载失败，点击重试', '网络异常，点击重试', '已经到底啦', '还没有帖子，点击右下角发布第一条']
    .every((t) => feedJs.includes(t)) &&
    feedJs.includes("state.setAttribute('role', 'button')") &&
    feedJs.includes('state.tabIndex = 0') &&
    feedJs.includes("e.key === 'Enter' || e.key === ' '"),
);

const loadStateTag = tagById(frontHtml, 'load-state');
check(
  '#load-state 具备 aria-live="polite"（JS 保留 role=status 与重试 role=button）',
  loadStateTag.includes('aria-live="polite"') &&
    feedJs.includes("state.setAttribute('role', 'status')") &&
    feedJs.includes("state.setAttribute('role', 'button')"),
  loadStateTag.slice(0, 90),
);

const statusTagSpecs = [
  ['front.html', 'prefs-status', 2],
  ['front.html', 'card-status', 1],
  ['front.html', 'bind-email-status', 1],
  ['front.html', 'food-rate-status', 1],
  ['front.html', 'comment-reply-tip', 1],
  ['partials.html', 'notify-status', 1],
  ['partials.html', 'prefs-bg-status', 1],
  ['admin.html', 'self-update-msg', 1],
  ['admin.html', 'migrate-ok', 1],
];
for (const [file, id, n] of statusTagSpecs) {
  const tags = tagsWithId(templateSources.get(file) || '', id);
  check(
    `状态节点 #${id} 带 role="status" + aria-live="polite"（${file}）`,
    tags.length === n && tags.every((t) => t.includes('role="status"') && t.includes('aria-live="polite"')),
    `${tags.length}/${n}`,
  );
}

const alertTagSpecs = [
  ['front.html', 'captcha-err'],
  ['front.html', 'admin-verify-err'],
  ['front.html', 'compose-err'],
  ['front.html', 'chat-err'],
  ['admin.html', 'migrate-err'],
];
for (const [file, id] of alertTagSpecs) {
  const tag = tagById(templateSources.get(file) || '', id);
  check(`错误节点 #${id} 带 role="alert"（${file}）`, tag.includes('role="alert"'), tag.slice(0, 80));
}
const editableTpl = ['front.html', 'admin.html', 'admin_extra.html', 'partials.html', 'layout.html', 'admin_layout.html']
  .map((f) => templateSources.get(f) || '').join('\n');
const idFormErrs = [...editableTpl.matchAll(/<p[^>]*class="[^"]*\bform-err\b[^"]*"[^>]*>/g)]
  .map((m) => m[0]).filter((t) => /\bid="/.test(t));
check(
  '可编辑模板内带 id 的 .form-err 动态错误节点全部带 role="alert"',
  idFormErrs.length >= 5 && idFormErrs.every((t) => t.includes('role="alert"')),
  `${idFormErrs.length} 个`,
);
check(
  '聊天/必吃榜表单服务端错误节点补 role="alert"，预览 <img> 带透明占位 src',
  (editableTpl.match(/<p class="form-err" role="alert">/g) || []).length >= 2 &&
    tagById(frontHtml, 'chat-preview-img').includes('src="data:image/gif;base64,') &&
    tagById(frontHtml, 'food-image-preview-img').includes('src="data:image/gif;base64,'),
);

const fnSlice = (name) => (adminJs.match(new RegExp(`function ${name}\\(\\)[\\s\\S]*?\\n  \\}\\n`)) || [''])[0];
const selfUpdateFn = fnSlice('initSelfUpdate');
const migrateFn = fnSlice('initMigrate');
const patrolFn = fnSlice('initPatrol');
const initAdminFn = fnSlice('initAdmin');
check(
  'self-update 使用 CLV.api（无裸 fetch / r.json），保留 confirm、禁用、3 秒刷新与连接中断提示',
  selfUpdateFn.includes("CLV.api('/admin/update/apply'") &&
    !/\bfetch\s*\(/.test(adminJs) &&
    !selfUpdateFn.includes('.json()') &&
    selfUpdateFn.includes('confirm(') &&
    selfUpdateFn.includes('location.reload()') &&
    selfUpdateFn.includes('3000') &&
    selfUpdateFn.includes('连接中断') &&
    selfUpdateFn.includes('正在下载并校验新版本') &&
    selfUpdateFn.includes('3 秒后自动刷新'),
  `${selfUpdateFn.length} chars`,
);
check(
  'self-update 按钮运行期间 aria-busy，成功移除、失败恢复可用',
  selfUpdateFn.includes("btn.setAttribute('aria-busy', 'true')") &&
    (selfUpdateFn.match(/btn\.removeAttribute\('aria-busy'\)/g) || []).length >= 2 &&
    selfUpdateFn.includes('btn.disabled = false'),
);
check(
  '后台初始化给 .side-nav a.active 与 .side-foot a.active 补 aria-current="page"',
  initAdminFn.includes('.side-nav a.active, .side-foot a.active') &&
    initAdminFn.includes("setAttribute('aria-current', 'page')"),
);
const migrateProgressTag = tagById(templateSources.get('admin.html') || '', 'migrate-progress');
check(
  '#migrate-progress 具备 role="progressbar" + aria-valuemin/max/now',
  migrateProgressTag.includes('role="progressbar"') &&
    migrateProgressTag.includes('aria-valuemin="0"') &&
    migrateProgressTag.includes('aria-valuemax="100"') &&
    migrateProgressTag.includes('aria-valuenow="0"'),
  migrateProgressTag.slice(0, 110),
);
check(
  'migrate 上传/轮询期间 aria-busy，idleBtn/失败/完成清除，setBar 同步 aria-valuenow',
  migrateFn.includes('function setBtnBusy') &&
    migrateFn.includes('setBtnBusy(true)') &&
    migrateFn.includes('function idleBtn() { if (btn) { btn.disabled = false; setBtnBusy(false);') &&
    migrateFn.includes("bar.setAttribute('aria-valuenow'") &&
    migrateFn.includes('xhr.upload.onprogress') &&
    migrateFn.includes('上传中...') &&
    migrateFn.includes('迁移中...') &&
    migrateFn.includes('开始迁移'),
  `${migrateFn.length} chars`,
);
check(
  'patrol 运行期间 overlay/按钮 aria-busy，完成或隐藏时清理',
  patrolFn.includes('function setBusy(on)') &&
    patrolFn.includes("overlay.setAttribute('aria-busy', 'true')") &&
    patrolFn.includes("overlay.removeAttribute('aria-busy')") &&
    patrolFn.includes("if (btn) btn.setAttribute('aria-busy', 'true')") &&
    patrolFn.includes('function finish(p) {\n      setBusy(false);') &&
    patrolFn.includes('setBusy(true);'),
  `${patrolFn.length} chars`,
);
check(
  'compose 提交流程为确认/发布按钮补 aria-busy 并在结束恢复时清除',
  composeJs.includes("confirmBtn.setAttribute('aria-busy', 'true')") &&
    composeJs.includes("submitBtn.setAttribute('aria-busy', 'true')") &&
    composeJs.includes("confirmBtn.removeAttribute('aria-busy')") &&
    composeJs.includes("submitBtn.removeAttribute('aria-busy')") &&
    composeJs.includes('发布中...'),
);
check(
  'chat 轮询连续失败显示“网络异常，正在重试…”，成功只清除轮询错误、不覆盖发送/加载错误',
  chatJs.includes('网络异常，正在重试…') &&
    chatJs.includes('pollFails') &&
    chatJs.includes('pollErrorShown') &&
    chatJs.includes('function clearPollError') &&
    chatJs.includes('function notePollFailure') &&
    chatJs.includes('clearPollError();') &&
    chatJs.includes('notePollFailure();') &&
    chatJs.includes('pollFails < 2'),
);
check(
  '评论/聊天“加载更早”仍保留 加载中… / aria-busy / 恢复（未回退）',
  postJs.includes('加载中…') && postJs.includes('aria-busy') &&
    chatJs.includes('加载中…') && chatJs.includes('aria-busy') && chatJs.includes('moreHTML'),
);
check('全部 JS 仍无 alert()（Batch 5 复核）', !/\balert\s*\(/.test(allJsText));

// -------------------------------------------------------------------
// 12.6 Batch 6：动效收敛、reduced-motion 与死代码清理
// -------------------------------------------------------------------
section('动效收敛、reduced-motion 与死代码清理（Batch 6）');

const b6ExpectedTokens = {
  '--clv-duration-page': '240ms',
  '--clv-duration-exit': '140ms',
  '--clv-stagger-step': '28ms',
  '--clv-motion-page': 'var(--clv-duration-page) var(--clv-ease-standard)',
  '--clv-motion-exit': 'var(--clv-duration-exit) var(--clv-ease-standard)',
  '--clv-duration-loop-fast': '720ms',
  '--clv-duration-loop': '1200ms',
  '--clv-duration-loop-slow': '1600ms',
  '--clv-duration-loop-slower': '2400ms',
};
const b6WrongTokens = Object.entries(b6ExpectedTokens)
  .filter(([name, expected]) => tokens.get(name) !== expected)
  .map(([name, expected]) => `${name} 期望 ${expected}，实际 ${tokens.get(name) ?? '缺失'}`);
check(
  'Batch 6 动效令牌（页面/退出/错峰/功能循环）值正确',
  b6WrongTokens.length === 0,
  b6WrongTokens.join('; ') || `${Object.keys(b6ExpectedTokens).length} 个`,
);

const b6CleanCss = stripCssComments(allLayerCss);
const b6BounceCount = (b6CleanCss.match(/cubic-bezier\(/g) || []).length;
const b6RawEaseCount = (b6CleanCss.match(/(^|[\s,])ease(?:-in-out|-out|-in)?(?=[\s,;])/g) || []).length;
check(
  '分层 CSS 无 bounce 缓动 / 裸 ease（统一 standard / in-out / linear token）',
  b6BounceCount === 0 && b6RawEaseCount === 0,
  `cubic-bezier ${b6BounceCount} 处，裸 ease ${b6RawEaseCount} 处`,
);

const b6RawTimes = [];
for (const m of b6CleanCss.matchAll(/(^|[^\w-])(\d*\.?\d+)(ms|s)(?![\w-])/g)) {
  const val = Number(m[2]);
  if (val === 0 || (m[3] === 'ms' && Math.abs(val - 0.01) < 1e-9)) continue;
  b6RawTimes.push(m[0].trim());
}
check(
  '分层 CSS 无残留 raw 时间值（0s 与 reduced 的 .01ms 除外）',
  b6RawTimes.length === 0,
  b6RawTimes.slice(0, 5).join(' | ') || '0 处',
);

const b6WillChange = [...b6CleanCss.matchAll(/will-change\s*:\s*([^;]+)/g)].map((m) => m[1].trim());
check(
  '无 will-change:left（如保留仅允许 transform）',
  b6WillChange.every((v) => v === 'transform'),
  b6WillChange.join('; ') || '无 will-change',
);
check('无 transition: all', !/transition\s*:\s*all\b/.test(b6CleanCss));

const b6DurationMs = (name) => {
  const raw = tokens.get(name);
  if (!raw) return NaN;
  const m = String(raw).match(/^([\d.]+)(ms|s)$/);
  if (!m) return NaN;
  return m[2] === 's' ? Number(m[1]) * 1000 : Number(m[1]);
};
const b6Transitions = allLayerRules.flatMap((r) =>
  [...r.decls.matchAll(/transition\s*:\s*([^;]+)/g)].map((m) => ({ selector: r.selector, value: m[1] })),
);
const b6BadTransitions = [];
for (const t of b6Transitions) {
  if (/^\s*none\b/.test(t.value)) continue;
  if (/--clv-duration-loop|--clv-motion-loop/.test(t.value)) {
    b6BadTransitions.push(`loop token @ ${t.selector}`);
    continue;
  }
  for (const m of t.value.matchAll(/var\(--clv-(motion|duration)-([a-z-]+)\)/g)) {
    const tokenName = `--clv-duration-${m[2]}`;
    const ms = b6DurationMs(tokenName);
    if (!Number.isFinite(ms) || ms > 500) b6BadTransitions.push(`${tokenName} @ ${t.selector}`);
  }
}
check(
  `交互过渡均 token 化且 ≤500ms（${b6Transitions.length} 条 transition）`,
  b6BadTransitions.length === 0,
  b6BadTransitions.slice(0, 4).join(' | ') || '全部 ≤500ms',
);

const b6FunctionalLoops = [
  '.skeleton::after', '.load-state.is-loading::before', '.scan-card::after',
  '.scan-bar > span::after', '.scan-bar > span.indeterminate', '.dots i',
  '.ring-fg.spin', '.scan-sweep', '.chat-send.is-sending svg', '.splash-progress i',
];
const b6LoopAnims = allLayerRules.flatMap((r) =>
  [...r.decls.matchAll(/animation\s*:\s*([^;]+)/g)]
    .filter((m) => /--clv-duration-loop/.test(m[1]))
    .map((m) => ({ selector: r.selector, value: m[1] })),
);
const b6LoopBad = b6LoopAnims.filter((a) => !b6FunctionalLoops.some((s) => a.selector.includes(s)));
check(
  '功能性无限循环使用 loop token 且仅限允许清单（reduced 下禁用）',
  b6LoopAnims.length >= 8 && b6LoopBad.length === 0,
  b6LoopBad.map((a) => a.selector).join(' | ') || `${b6LoopAnims.length} 条`,
);

const b6IsAmbientSelector = (selector) => splitSelectors(selector).every((part) => /^body::(?:before|after)$/.test(part));
const b6AmbientAnims = allLayerRules.flatMap((r) =>
  [...r.decls.matchAll(/animation\s*:\s*([^;]+)/g)]
    .filter((m) => !/^\s*none\b/.test(m[1]) && /--clv-(?:motion|duration)-ambient/.test(m[1]))
    .map((m) => ({ selector: r.selector, value: m[1] })),
);
const b6AmbientBad = b6AmbientAnims.filter((a) => !b6IsAmbientSelector(a.selector));
const b6AmbientDurations = b6AmbientAnims.map((a) => {
  if (/--clv-motion-ambient-slow/.test(a.value)) return b6DurationMs('--clv-duration-ambient-slow');
  if (/--clv-motion-ambient/.test(a.value)) return b6DurationMs('--clv-duration-ambient');
  if (/--clv-duration-ambient-slow/.test(a.value)) return b6DurationMs('--clv-duration-ambient-slow');
  return b6DurationMs('--clv-duration-ambient');
});
check(
  '降噪版无环境长时动画（ambient 动画数量为 0）',
  b6AmbientAnims.length === 0,
  b6AmbientAnims.length ? `仍有 ${b6AmbientAnims.length} 处` : '0 处',
);
const b6LongAnimations = allLayerRules.flatMap((r) =>
  [...r.decls.matchAll(/animation\s*:\s*([^;]+)/g)]
    .filter((m) => !/^\s*none\b/.test(m[1]) && !/--clv-duration-loop/.test(m[1]) && !/--clv-(?:motion|duration)-ambient/.test(m[1]))
    .flatMap((m) => {
      const bad = [];
      for (const v of m[1].matchAll(/var\(--clv-(motion|duration)-([a-z-]+)\)/g)) {
        const ms = b6DurationMs(`--clv-duration-${v[2]}`);
        if (!Number.isFinite(ms) || ms > 500) bad.push(`${r.selector} → ${ms}ms`);
      }
      return bad;
    }),
);
check('非循环交互动画时长均 ≤500ms（氛围动画由 ambient 令牌单独校验）', b6LongAnimations.length === 0, b6LongAnimations.slice(0, 4).join(' | ') || '全部 ≤500ms');

const b6PageRules = layerRules.base.filter((r) => /animation\s*:\s*clv-page-enter/.test(r.decls));
check(
  '页面进入：240ms + opacity/translateY(6px)，仅在 no-preference 启用',
  /@keyframes\s+clv-page-enter\s*\{[\s\S]*?opacity:\s*0[\s\S]*?transform:\s*translateY\(6px\)/.test(b6CleanCss) &&
    b6PageRules.length >= 1 &&
    b6PageRules.every((r) => r.media.some((m) => /prefers-reduced-motion:\s*no-preference/.test(m)) && /var\(--clv-motion-page\)/.test(r.decls)),
);
check(
  'reduced-motion 关闭页面进入与卡片错峰',
  layerRules.base.some((r) => r.media.some((m) => /prefers-reduced-motion:\s*reduce/.test(m)) &&
    /main\.container\s*>\s*\*/.test(r.selector) && /animation:\s*none/.test(r.decls)) &&
    hasDecl('.post-card.is-entering', /animation:\s*none/, { mediaRe: /prefers-reduced-motion:\s*reduce/ }),
);

const b6StaggerTotal = b6DurationMs('--clv-duration-medium') + 5 * b6DurationMs('--clv-stagger-step');
check(
  'Feed 卡片错峰：最多 6 档 × 28ms，总时长 100–500ms',
  /@keyframes\s+clv-card-stagger/.test(b6CleanCss) &&
    /\.post-card\.is-entering\s*\{[^}]*animation:\s*clv-card-stagger\s+var\(--clv-motion-medium\)\s+backwards/.test(b6CleanCss) &&
    /animation-delay:\s*calc\(var\(--clv-stagger-index[^}]*var\(--clv-stagger-step\)/.test(b6CleanCss) &&
    b6StaggerTotal >= 100 && b6StaggerTotal <= 500,
  `${b6StaggerTotal}ms`,
);
check(
  'Feed JS 对每批新增卡片加 is-entering（最多 6 档、可动才播、animationend/超时清理）',
  feedJs.includes('function staggerCards') &&
    feedJs.includes("classList.add('is-entering')") &&
    feedJs.includes("setProperty('--stagger-index'") &&
    feedJs.includes('Math.min(i, 5)') &&
    feedJs.includes('animationend') &&
    feedJs.includes('staggerCards(added)') &&
    feedJs.includes('CLV.motion.ok'),
);

const b6ModalCss = stripCssComments(layerCss.components);
check(
  '弹层入场：overlay fade + dialog translateY/scale，标准缓动 token',
  /@keyframes\s+clv-overlay-in/.test(b6CleanCss) &&
    /@keyframes\s+clv-dialog-in/.test(b6CleanCss) &&
    /\.tip-sheet\s*\{[^}]*animation:\s*tip-sheet-in\s+var\(--clv-motion-medium\)/.test(b6ModalCss) &&
    /\.scan-card\s*\{[^}]*animation:\s*scanPop\s+var\(--clv-motion-medium\)/.test(b6ModalCss),
);
check(
  '四类弹层具备 .is-closing 退出样式（opacity / transform）',
  hasDecl('.modal.is-closing .modal-mask', /opacity:\s*0/) &&
    hasDecl('.modal.is-closing .modal-box', /opacity:\s*0/) &&
    hasDecl('.modal.is-closing .modal-box', /transform:\s*translateY/) &&
    hasDecl('.avatar-modal.is-closing', /opacity:\s*0/) &&
    hasDecl('.avatar-modal.is-closing .avatar-dialog', /transform:\s*translateY/) &&
    hasDecl('.tip-modal.is-closing .tip-backdrop', /opacity:\s*0/) &&
    hasDecl('.tip-modal.is-closing .tip-sheet', /transform:\s*translateY/) &&
    hasDecl('.scan-overlay.is-closing .scan-mask', /opacity:\s*0/) &&
    hasDecl('.scan-overlay.is-closing .scan-card', /transform:\s*translateY/),
);
check(
  '弹层退出使用 140ms 退出 token + reduced 禁用',
  hasDecl('.modal-mask', /var\(--clv-motion-exit\)/) &&
    hasDecl('.modal-box', /var\(--clv-motion-exit\)/) &&
    hasDecl('.modal-mask', /animation:\s*none/, { mediaRe: /prefers-reduced-motion:\s*reduce/ }) &&
    hasDecl('.tip-sheet', /animation:\s*none/, { mediaRe: /prefers-reduced-motion:\s*reduce/ }),
);
check(
  'modal.js 退出阶段：is-closing、140ms 兜底、transitionend、防重复、disableExit、焦点/锁保持',
  modalJs.includes("classList.add('is-closing')") &&
    modalJs.includes('EXIT_MS = 140') &&
    modalJs.includes('EXIT_FALLBACK_MS') &&
    modalJs.includes("addEventListener('transitionend'") &&
    modalJs.includes('disableExit') &&
    modalJs.includes('prefersReduced') &&
    modalJs.includes('record.closing') &&
    modalJs.includes('function finishClose') &&
    modalJs.includes('function beginExit') &&
    modalJs.includes('clearInert(record)') &&
    modalJs.includes('unlockScroll(record.bodyClass)') &&
    modalJs.includes('applyTopInert()') &&
    modalJs.includes('restoreFocus(record.trigger)'),
);
check(
  'tip 结算与 busy 防关闭保留（装饰动画/关闭计时 460ms ≤500ms，reduced 立即）',
  tipJs.includes('canClose: function () { return !busy; }') &&
    tipJs.includes('busy = false') &&
    tipJs.includes('closeTip()') &&
    tipJs.includes('var FX_MS = 460') &&
    tipJs.includes('reduce ? 0 : FX_MS') &&
    tipJs.includes("stage.classList.remove('is-tossing')"),
);

const b6RevealHidden = layerRules.base.filter((r) =>
  splitSelectors(r.selector).some((s) => /(^|\s)\.reveal(\.|$|\s)/.test(s)) && /opacity:\s*0(?:\.0+)?\s*;/.test(r.decls),
);
check(
  'reveal 隐藏规则全部受 html.clv-motion 门控（无 JS / 无 IO / reduced 时始终可见）',
  b6RevealHidden.length >= 1 && b6RevealHidden.every((r) => r.selector.includes('html.clv-motion')),
  `${b6RevealHidden.length} 条隐藏规则`,
);
check(
  'motion.js 仅在 ok + IO 时加 html.clv-motion；实时 reduced 移除并显示全部；首屏立即可见',
  motionJs.includes("classList.add('clv-motion')") &&
    motionJs.includes("classList.remove('clv-motion')") &&
    motionJs.includes('function disableReveal') &&
    motionJs.includes('function enableReveal') &&
    motionJs.includes('revealAll()') &&
    motionJs.includes('getBoundingClientRect') &&
    motionJs.includes('onChange(function (allow)') &&
    motionJs.includes('observer.disconnect()'),
);
const b6RevealClasses = [...(frontHtml + '\n' + legalHtml).matchAll(/class="([^"]*\breveal\b[^"]*)"/g)].map((m) => m[1]);
const b6RevealForbidden = b6RevealClasses.filter((c) =>
  /\b(?:modal|avatar-modal|tip-modal|scan-overlay|masonry|chat-page|chat-card|chat-list|compose|auth|comment-form|msg-form|settings-page)\b/.test(c),
);
check(
  '滚动进场仅用于安全内容块（food/about/legal/help），不用于弹窗/表单/聊天/masonry 容器',
  frontHtml.includes('food-card reveal') &&
    frontHtml.includes('about-card card reveal') &&
    legalHtml.includes('doc-section reveal') &&
    legalHtml.includes('help-qa reveal') &&
    b6RevealForbidden.length === 0,
  `${b6RevealClasses.length} 个 reveal 类`,
);

const b6DeadKeyframes = [
  'tip-girl-hit', 'tip-brick-hit', 'tip-stage-flash', 'tip-option-hit',
  'tip-brick-impact', 'tip-arc-flash', 'tip-bolt-flash',
];
const b6DeadClasses = [
  'tip-stage-brick', 'tip-stage-coins', 'tip-bolt-layer', 'tip-drag-hint', 'tip-cancel',
  'tip-btn', 'tip-balance', 'tip-arc', 'chat-live', 'chat-live-dot', 'about-manual',
  'doc-table', 'collapsed',
];
const b6StaticText = [b6CleanCss, ...templateSources.values(), ...Object.values(jsText), chatJs, appJs].join('\n');
const b6DeadLeft = [];
for (const name of [...b6DeadKeyframes, ...b6DeadClasses]) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(^|[^a-zA-Z0-9_-])${escaped}(?![a-zA-Z0-9_-])`);
  if (re.test(b6StaticText)) b6DeadLeft.push(name);
}
check(
  '7 个死 keyframes 与 13 个未引用旧类已删除且无模板/JS/CSS 引用',
  b6DeadLeft.length === 0,
  b6DeadLeft.join(', ') || '0 处残留',
);
const b6ScanFiles = [join(ROOT, 'main.go')];
function b6Walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) b6Walk(full);
    else if (entry.isFile() && /\.(?:go|html|js|css|mjs|json)$/.test(entry.name)) b6ScanFiles.push(full);
  }
}
for (const dir of [join(ROOT, 'internal'), join(ROOT, 'plugins'), WEB]) b6Walk(dir);
const b6RepoText = b6ScanFiles.map((f) => readFileSync(f, 'utf8')).join('\n');
const b6RepoDead = [...b6DeadKeyframes, ...b6DeadClasses].filter((name) => {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-zA-Z0-9_-])${escaped}(?![a-zA-Z0-9_-])`).test(b6RepoText);
});
check(
  `死 keyframes/旧类在 Go/plugins/web 全仓无引用（${b6ScanFiles.length} 个文件）`,
  b6RepoDead.length === 0,
  b6RepoDead.join(', ') || '0 处残留',
);
check(
  '保留项未被误删（doc-table-wrap / clv-mp-* / dina-jz-logo.jpg）',
  b6CleanCss.includes('.doc-table-wrap') &&
    /\.clv-mp-/.test(b6CleanCss) &&
    existsSync(join(STATIC_DIR, 'dina-jz-logo.jpg')),
);

check(
  'capsule 点击延迟 300ms → 180ms，reduced 立即导航，跨页颜色恢复同步 180ms',
  capsuleJs.includes('window.location.href = a.href; }, 180)') &&
    capsuleJs.includes('active.style.color = \'\'; }, 180)') &&
    !capsuleJs.includes('window.location.href = a.href; }, 300)') &&
    !capsuleJs.includes('active.style.color = \'\'; }, 380)') &&
    capsuleJs.includes('if (reduceNow)'),
);
check(
  'capsule 指示器使用 180ms 标准 token（width 例外已记录），无 will-change',
  hasDecl('.capsule-indicator', /var\(--clv-motion-base\)/) &&
    !/will-change/.test(stripCssComments(layerCss.layout)) &&
    read('DESIGN.md').includes('宽度过渡'),
);

const b6LiquidGlass = read('web/static/liquid-glass.js');
check(
  'liquid-glass 负载下降：桌面 MAX 24 / coarse・窄屏 MAX 12，reduced 不启用指针追踪',
  b6LiquidGlass.includes('var MAX = coarse ? 12 : 24;') &&
    b6LiquidGlass.includes('(max-width: 700px), (pointer: coarse)') &&
    b6LiquidGlass.includes('if (reduce) return;') &&
    !b6LiquidGlass.includes('MAX = 40'),
);
check(
  'reduced-motion 覆盖新增页面/错峰/弹层/扫描/循环动画',
  hasDecl('.post-card.is-entering', /animation:\s*none/, { mediaRe: /prefers-reduced-motion:\s*reduce/ }) &&
    hasDecl('.modal-mask', /transition:\s*none/, { mediaRe: /prefers-reduced-motion:\s*reduce/ }) &&
    hasDecl('.scan-card::after', /animation:\s*none/, { mediaRe: /prefers-reduced-motion:\s*reduce/ }) &&
    hasDecl('.chat-send.is-sending svg', /animation:\s*none/, { mediaRe: /prefers-reduced-motion:\s*reduce/ }) &&
    hasDecl('.tip-coin-pop', /animation:\s*none/, { mediaRe: /prefers-reduced-motion:\s*reduce/ }) &&
    hasDecl('.scan-bar > span.indeterminate', /transform:/, { mediaRe: /prefers-reduced-motion:\s*reduce/ }),
);

// -------------------------------------------------------------------
// 12.1 Batch A2 · 壳层 / 共享组件 / 首页信息流 + 侧栏
// -------------------------------------------------------------------
section('Batch A2 壳层与首页');
const a2LayoutCss = stripCssComments(layerCss.layout);
const a2ComponentsCss = stripCssComments(layerCss.components);
const a2PagesCss = stripCssComments(layerCss.pages);
const a2BaseCss = stripCssComments(layerCss.base);
const a2LiquidCss = read('web/static/liquid-glass.css');
const a2BrandTag = (layoutHtml.match(/<a class="brand"[^>]*>[\s\S]*?<\/a>/) || [''])[0];
check(
  '顶栏品牌含圆角方形白底徽章（新版 DINA logo，favicon-192）+ 站点名文本，保留 class="brand" href="/"',
  /<a class="brand" href="\/">/.test(a2BrandTag) &&
    /class="brand-mark"/.test(a2BrandTag) &&
    /\/static\/favicon-192x192\.png\?v=\{\{\.assetVer\}\}/.test(a2BrandTag) &&
    /class="brand-name">\{\{\.site\}\}<\/span>/.test(a2BrandTag) &&
    /width="32" height="32"/.test(a2BrandTag),
);
check(
  '顶栏内层容器 .topbar-inner 与胶囊搜索表单保留',
  layoutHtml.includes('class="topbar-inner"') &&
    /<form class="nav-search" action="\/search" method="get" role="search">/.test(layoutHtml) &&
    /\.topbar-inner\s*\{[^}]*max-width:\s*1100px/.test(a2LayoutCss) &&
    /\.brand-mark\s*\{[^}]*width:\s*32px;[^}]*height:\s*32px;[^}]*border-radius:\s*9px;[^}]*object-fit:\s*contain/.test(a2LayoutCss) &&
    /\.brand-mark\s*\{[^}]*padding:\s*3px;[^}]*background:\s*#fff/.test(a2LayoutCss),
);
check(
  '顶栏 sticky 近实心浅色条（轻微 blur 8px + 细底边 + 无重阴影）',
  hasDecl('.topbar', /position:\s*sticky/, { layer: 'layout' }) &&
    /\.topbar\s*\{[^}]*backdrop-filter:\s*blur\(8px\)/.test(a2LayoutCss) &&
    /\.topbar\s*\{[^}]*border-bottom:\s*1px solid var\(--clv-border\)/.test(a2LayoutCss) &&
    /\.topbar\s*\{[^}]*box-shadow:\s*none/.test(a2LayoutCss) &&
    /\.topbar\s*\{[^}]*color-mix\(in srgb,\s*var\(--clv-card\)\s*94%/.test(a2LayoutCss),
);
check(
  '移动端顶栏两行重排（首行品牌+入口 / 次行全宽搜索）且保留登录/注册/私信入口',
  /@media\s*\(max-width:\s*640px\)\s*\{[\s\S]*?\.topbar-inner\s*\{[^}]*flex-wrap:\s*wrap/.test(a2LayoutCss) &&
    /\.nav-search\s*\{[^}]*order:\s*3;[^}]*flex:\s*1 0 100%/.test(a2LayoutCss) &&
    !/\.guest-btn\s*\{[^}]*display:\s*none/.test(a2LayoutCss) &&
    !/\.nav-msg-guest\s*\{[^}]*display:\s*none/.test(a2LayoutCss) &&
    layoutHtml.includes('class="btn btn-ghost guest-btn" href="/login"') &&
    layoutHtml.includes('class="btn btn-primary guest-btn" href="/register"') &&
    layoutHtml.includes('class="nav-msg nav-msg-guest" href="/messages"'),
);
check(
  '搜索框胶囊化 + 蓝紫 focus 光环 + 图标按钮',
  /\.nav-search\s*\{[^}]*border-radius:\s*999px/.test(a2LayoutCss) &&
    /\.nav-search\s*\{[^}]*height:\s*40px/.test(a2LayoutCss) &&
    hasDecl('.nav-search:focus-within', /var\(--clv-focus-ring-color\)/, { layer: 'layout' }) &&
    /\.nav-search:focus-within\s*\{[^}]*var\(--clv-accent-soft-strong\)/.test(a2LayoutCss),
);
check(
  '未读徽标改为珊瑚点缀（on-accent 对 coral-text ≥4.5）',
  /\.nav-badge\s*\{[^}]*background:\s*var\(--clv-coral-text\)/.test(a2LayoutCss) &&
    /\.nav-badge\s*\{[^}]*color:\s*var\(--clv-on-accent\)/.test(a2LayoutCss),
);
check(
  '公告 / App 推荐条 / 页脚平面化，公告关闭按钮 44px',
  /\.notice-bar\s*\{[^}]*background:\s*var\(--clv-card\);[^}]*border-radius:\s*14px;[^}]*box-shadow:\s*none/.test(a2LayoutCss) &&
    /\.notice-close\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px/.test(a2LayoutCss) &&
    /\.app-recommend\s*\{[^}]*border-radius:\s*18px;[^}]*background:\s*var\(--clv-card\);[^}]*box-shadow:\s*none/.test(a2LayoutCss) &&
    /\.site-footer\s*\{[^}]*max-width:\s*1100px/.test(a2LayoutCss) &&
    layoutHtml.includes('class="notice-icon"') &&
    layoutHtml.includes('class="site-footer-inner"'),
);
check(
  '胶囊导航近实心悬浮 + 扁平激活药丸；FAB 扁平主色 + 按压反馈（无发光/强渐变）',
  /\.capsule-nav\s*\{[^}]*backdrop-filter:\s*blur\(10px\)/.test(a2LayoutCss) &&
    /\.capsule-nav\s*\{[^}]*background:\s*color-mix\(in srgb,\s*var\(--clv-card\)\s*94%/.test(a2LayoutCss) &&
    /\.capsule-indicator\s*\{[^}]*background-color:\s*var\(--clv-accent\);[^}]*background-image:\s*none/.test(a2LayoutCss) &&
    /\.fab\s*\{[^}]*background-color:\s*var\(--clv-accent\);[^}]*background-image:\s*none/.test(a2LayoutCss) &&
    /\.fab:active\s*\{[^}]*transform:\s*scale\(\.96\)/.test(a2LayoutCss) &&
    !/#ff7ba9|255,\s*123,\s*169/i.test(a2LayoutCss),
);
check(
  '开屏保留 #site-splash/role=img/img + splash.webp，氛围渐变 + wordmark + 循环加载条',
  /<div id="site-splash" role="img" aria-label="\{\{\.site\}\} 开屏">/.test(layoutHtml) &&
    /<img src="\/static\/splash\.webp\?v=\{\{\.assetVer\}\}" alt=""/.test(layoutHtml) &&
    layoutHtml.includes('class="splash-wordmark"') &&
    layoutHtml.includes('class="splash-progress"') &&
    /#site-splash\s*\{[^}]*radial-gradient\([^)]*var\(--clv-atmos-glow-1\)/.test(a2LayoutCss) &&
    /#site-splash\s*\{[^}]*var\(--clv-bg\);/.test(a2LayoutCss) &&
    !/#site-splash\s*\{[^}]*background:\s*#fff/.test(a2LayoutCss) &&
    /\.splash-progress i\s*\{[^}]*var\(--clv-duration-loop\)/.test(a2LayoutCss),
);
check(
  'theme-color 更新为方向 A 浅/深底色（旧粉 #ff7ba9 清零）',
  layoutHtml.includes('name="theme-color" content="#f4f6ff"') &&
    layoutHtml.includes('name="theme-color" content="#0a0e20"') &&
    !layoutHtml.includes('#ff7ba9'),
);
check(
  '共享按钮体系平面主色/soft/icon，主按钮 hover 仅变深（无渐变/发光/位移）',
  /\.btn\s*\{[^}]*min-height:\s*42px;[^}]*border-radius:\s*12px/.test(a2ComponentsCss) &&
    /\.btn-primary\s*\{[^}]*background-color:\s*var\(--clv-accent\);[^}]*background-image:\s*none;/.test(a2ComponentsCss) &&
    /\.btn-soft\s*\{[^}]*var\(--clv-accent-soft\)/.test(a2ComponentsCss) &&
    /\.icon-btn\s*\{[^}]*width:\s*40px;[^}]*height:\s*40px/.test(a2ComponentsCss) &&
    /\.btn-primary:hover\s*\{[^}]*filter:\s*none;[^}]*background-color:\s*var\(--clv-accent-hover\)/.test(a2ComponentsCss) &&
    /\.btn:hover\s*\{[^}]*transform:\s*none/.test(a2ComponentsCss) &&
    !/\.btn-primary::after/.test(a2ComponentsCss),
);
check(
  '表单/上传统一新表面（44px 输入、focus 光环、disabled、select 箭头、drop-zone）',
  /input\[type=text\][^{]*\{[^}]*min-height:\s*44px;[^}]*border-radius:\s*12px/.test(a2ComponentsCss) &&
    /input:focus,\s*select:focus,\s*textarea:focus\s*\{[^}]*box-shadow:\s*0 0 0 3px var\(--clv-accent-soft-strong\)/.test(a2ComponentsCss) &&
    /input:disabled,\s*select:disabled,\s*textarea:disabled\s*\{[^}]*cursor:\s*not-allowed/.test(a2ComponentsCss) &&
    /select:not\(\.mini-select\)\s*\{[^}]*appearance:\s*none/.test(a2ComponentsCss) &&
    /\.drop-zone\s*\{[^}]*border-radius:\s*18px/.test(a2ComponentsCss),
);
check(
  '卡片/弹窗/浮层/表格/分页/偏好统一 12–20 圆角，主卡片 14px 平面化',
  /\.card\s*\{[^}]*border-radius:\s*14px;[^}]*box-shadow:\s*var\(--clv-shadow-card\)/.test(a2ComponentsCss) &&
    /\.modal-box\s*\{[^}]*border-radius:\s*20px/.test(a2ComponentsCss) &&
    /\.avatar-dialog\s*\{[^}]*border-radius:\s*20px/.test(a2ComponentsCss) &&
    /\.toast\s*\{[^}]*border-radius:\s*14px/.test(a2ComponentsCss) &&
    /\.table-card\s*\{[^}]*border-radius:\s*14px/.test(a2ComponentsCss) &&
    /\.progress\s*\{[^}]*border-radius:\s*999px/.test(a2ComponentsCss) &&
    /\.pager a\s*\{[^}]*border-radius:\s*999px/.test(a2ComponentsCss) &&
    /\.prefs-options button\s*\{[^}]*border-radius:\s*12px/.test(a2ComponentsCss),
);
check(
  '信息流卡片：14px 圆角/15.5px·1.7 正文/蓝 soft 话题/珊瑚已赞与已投币/中性评论预览，hover 不抬升',
  /\.post-card\s*\{[^}]*border-radius:\s*14px/.test(a2ComponentsCss) &&
    /\.post-card \.content\s*\{[^}]*font-size:\s*15\.5px;[^}]*line-height:\s*1\.7/.test(a2ComponentsCss) &&
    /\.post-card \.chip\s*\{[\s\S]*?background:\s*var\(--clv-accent-soft\) !important;[\s\S]*?color:\s*var\(--clv-accent-text\) !important;/.test(a2ComponentsCss) &&
    /\.post-card \.act\.liked\s*\{[^}]*var\(--clv-coral-text\)/.test(a2ComponentsCss) &&
    /\.post-card \.act\.coin-btn\.is-tipped[\s\S]{0,200}?var\(--clv-coral-text\)/.test(a2ComponentsCss) &&
    /\.post-card \.preview-comments\s*\{[^}]*background:\s*var\(--clv-bg-alt\)/.test(a2ComponentsCss) &&
    /\.feed-skeleton-card\s*\{[^}]*background:\s*var\(--clv-card\)/.test(a2ComponentsCss) &&
    /\.empty-state\s*\{[^}]*background:\s*var\(--clv-card-2\)/.test(a2ComponentsCss) &&
    /\.post-card:hover\s*\{[^}]*transform:\s*none;[^}]*box-shadow:\s*var\(--clv-shadow-card\)/.test(a2ComponentsCss),
);
check(
  'liquid-glass 降噪为近实心浅/深色并关闭反光（.lg-shine opacity:0），保持 .topbar sticky',
  /\.lg-host\.lg-host\.lg-host\.lg-host\s*\{[^}]*isolation:\s*isolate/.test(a2LiquidCss) &&
    !/\.lg-host\.lg-host\.lg-host\.lg-host\s*\{[^}]*position:\s*relative/.test(a2LiquidCss) &&
    /\.lg-host\.lg-host\.lg-host\.lg-host:not\(\.topbar\)\s*\{[^}]*position:\s*relative/.test(a2LiquidCss) &&
    /background:\s*rgba\(255,\s*255,\s*255,\s*0\.92\)/.test(a2LiquidCss) &&
    /background:\s*rgba\(14,\s*19,\s*38,\s*0\.92\)/.test(a2LiquidCss) &&
    /\.lg-host > \.lg-layer > \.lg-shine\s*\{[^}]*opacity:\s*0;/.test(a2LiquidCss),
);
const a2HomeBlock = frontHtml.slice(frontHtml.indexOf('{{define "pg_index"}}'), frontHtml.indexOf('{{define "pg_detail"}}'));
check(
  '首页结构：.home-layout > .home-main + aside.home-side；现有 topic/masonry/load-state/sentinel/h1 全部保留',
  a2HomeBlock.includes('class="home-layout"') &&
    a2HomeBlock.includes('class="home-main"') &&
    /<aside class="home-side" aria-label="社区侧栏">/.test(a2HomeBlock) &&
    /<h1 class="sr-only">首页<\/h1>/.test(a2HomeBlock) &&
    a2HomeBlock.includes('class="topic-bar" data-total="{{len .topics}}"') &&
    a2HomeBlock.includes('id="topic-chips"') &&
    a2HomeBlock.includes('id="topic-toggle"') &&
    a2HomeBlock.includes('id="masonry"') &&
    a2HomeBlock.includes('data-topic="{{.topic}}"') &&
    a2HomeBlock.includes('id="load-state"') &&
    a2HomeBlock.includes('id="sentinel"'),
);
check(
  '侧栏：热门话题用 .topicsTop（无话题省略）+ 6 个快捷入口 + 品牌/站点卡（无虚构统计）',
  /\{\{if \.topicsTop\}\}[\s\S]*?class="side-topic"[\s\S]*?\{\{end\}\}/.test(a2HomeBlock) &&
    (a2HomeBlock.match(/class="side-topic"/g) || []).length === 1 &&
    !/id="topic-chips"/.test(a2HomeBlock.slice(a2HomeBlock.indexOf('<aside'))) &&
    ['/food', '/tasks', '/chat', '/schools', '/manual', '/about'].every((h) => a2HomeBlock.includes(`href="${h}"`)) &&
    a2HomeBlock.includes('热门话题') && a2HomeBlock.includes('快捷入口') &&
    a2HomeBlock.includes('{{.site}}') && a2HomeBlock.includes('校园社区') &&
    a2HomeBlock.includes('v{{.clvVersion}}') && a2HomeBlock.includes('DINA-jz') &&
    !/\d[\d,.]*\s*(?:位|名|个|条)?\s*(?:用户|同学|帖子|成员)/.test(a2HomeBlock),
);
check(
  '首页布局：1120px / 两列 minmax(0,1fr)+280px / gap 28px，主列 ≤800px，容器 1168px',
  /\.home-layout\s*\{[^}]*max-width:\s*1120px/.test(a2PagesCss) &&
    /\.home-main\s*\{[^}]*max-width:\s*800px/.test(a2PagesCss) &&
    /@media\s*\(min-width:\s*1025px\)\s*\{[\s\S]*?\.home-layout\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+280px;\s*gap:\s*28px/.test(a2PagesCss) &&
    /body\[data-page="pg_index"\] \.container\s*\{[^}]*max-width:\s*1168px/.test(a2LayoutCss),
);
check(
  '侧栏 ≤1024 隐藏、≥1025 显示且 sticky（顶栏高度 + 16px + safe-area）',
  /\.home-side\s*\{\s*display:\s*none;\s*\}/.test(a2PagesCss) &&
    /@media\s*\(min-width:\s*1025px\)\s*\{[\s\S]*?\.home-side\s*\{[^}]*display:\s*flex[^}]*position:\s*sticky;\s*top:\s*calc\(78px \+ env\(safe-area-inset-top\)\)/.test(a2PagesCss),
);
check(
  '侧栏卡片 14px 平面化 / 快捷入口 44px / 品牌卡改普通浅色卡（无渐变发光）',
  /\.side-card\s*\{[^}]*border-radius:\s*14px;[^}]*box-shadow:\s*none/.test(a2PagesCss) &&
    !/\.side-title[^}]*text-transform:\s*uppercase/.test(a2PagesCss) &&
    !/\.side-title::(?:before|after)/.test(a2PagesCss) &&
    /\.side-link\s*\{[^}]*min-height:\s*44px/.test(a2PagesCss) &&
    /\.side-card\.side-brand-card\s*\{[^}]*background-color:\s*var\(--clv-card\);[^}]*background-image:\s*none;[^}]*color:\s*var\(--clv-text\)/.test(a2PagesCss) &&
    /\.side-brand-meta[\s\S]{0,500}?color:\s*var\(--clv-muted\)/.test(a2PagesCss),
);
check(
  '桌面侧栏限高独立滚动（快捷入口/品牌卡在矮屏可滚动到达），热门话题限高内滚',
  /\.home-side\s*\{[^}]*max-height:\s*calc\(100dvh - 94px - env\(safe-area-inset-top\)\);[^}]*overflow-y:\s*auto;[^}]*overscroll-behavior:\s*contain/.test(a2PagesCss) &&
    /\.side-topics-list\s*\{[^}]*max-height:\s*238px;[^}]*overflow-y:\s*auto/.test(a2PagesCss) &&
    /\.home-side\s*\{[^}]*gap:\s*12px/.test(a2PagesCss),
);
check(
  '音乐插件避让（布局）：面板锚定胶囊/FAB 上方并预留 safe-area；手机按钮移至左下',
  /body\.has-capsule-nav \.clv-mpf\s*\{[^}]*top:\s*auto !important/.test(a2LayoutCss) &&
    /body\.has-capsule-nav \.clv-mpf\s*\{[^}]*bottom:\s*calc\(172px \+ env\(safe-area-inset-bottom\)\) !important/.test(a2LayoutCss) &&
    /body\.has-capsule-nav \.clv-mp-fab\s*\{[^}]*left:\s*calc\(12px \+ env\(safe-area-inset-left\)\) !important/.test(a2LayoutCss) &&
    /body\.has-capsule-nav \.clv-mp-fab\s*\{[^}]*bottom:\s*calc\(92px \+ env\(safe-area-inset-bottom\)\) !important/.test(a2LayoutCss) &&
    /@media\s*\(min-width:\s*641px\)\s*\{[\s\S]*?body\.has-capsule-nav \.clv-mp-fab\s*\{[^}]*top:\s*calc\(68px \+ env\(safe-area-inset-top\)\) !important/.test(a2LayoutCss) &&
    /@media\s*\(min-width:\s*641px\)\s*\{[\s\S]*?body\.has-capsule-nav \.clv-mpf\s*\{[^}]*bottom:\s*calc\(160px \+ env\(safe-area-inset-bottom\)\) !important/.test(a2LayoutCss) &&
    /body\.has-capsule-nav \.clv-mpfail\s*\{[^}]*bottom:\s*calc\(160px \+ env\(safe-area-inset-bottom\)\) !important/.test(a2LayoutCss),
);
check(
  'A2 可编辑外壳/共享/首页文件旧粉紫默认值清零',
  !/#ff7ba9|#ff5d8f|255,\s*123,\s*169|#ffe3ec/i.test([a2LayoutCss, a2ComponentsCss, a2PagesCss, a2BaseCss, a2LiquidCss, layoutHtml, a2HomeBlock].join('\n')),
);
check(
  '访客首页保留氛围并输出 body.guest-plain（不再隐藏 body::before/after）',
  layoutHtml.includes('{{if not .user}} guest-plain{{end}}') &&
    !/body\.guest-plain::before/.test(a2BaseCss) &&
    /body\.guest-plain\s*\{[^}]*background-color:\s*var\(--clv-guest-bg\) !important/.test(a2BaseCss),
);
const a2PrimaryRatios = [
  contrastVals('--clv-on-accent', '--clv-accent', tokens),
  contrastVals('--clv-on-accent', '--clv-accent-2', tokens),
  contrastVals('--clv-on-accent', '--clv-accent', darkAll),
  contrastVals('--clv-on-accent', '--clv-accent-2', darkAll),
];
check(
  '主按钮 / 胶囊激活 / 侧栏品牌卡渐变端点 ≥4.5（浅 / 深）',
  a2PrimaryRatios.every((r) => r != null && r >= 4.5),
  a2PrimaryRatios.map((r) => ratioText(r ?? 0)).join(' / '),
);
ck('浅色 on-accent / coral-text（未读徽标）≥4.5', '--clv-on-accent', '--clv-coral-text', tokens, 4.5);
ck('深色 on-accent / coral-text（未读徽标）≥4.5', '--clv-on-accent', '--clv-coral-text', darkAll, 4.5);
ck('浅色 accent-text / accent-soft（card 底）≥4.5', '--clv-accent-text', '--clv-accent-soft', tokens, 4.5, '--clv-card');
ck('深色 accent-text / accent-soft（card 底）≥4.5', '--clv-accent-text', '--clv-accent-soft', darkAll, 4.5, '--clv-card');
ck('浅色 text-2 / accent-soft（card 底）≥4.5', '--clv-text-2', '--clv-accent-soft', tokens, 4.5, '--clv-card');
ck('深色 text-2 / accent-soft（card 底）≥4.5', '--clv-text-2', '--clv-accent-soft', darkAll, 4.5, '--clv-card');
ck('浅色顶栏/胶囊近实心（card 94%）muted ≥4.5', '--clv-muted', 'rgba(255,255,255,0.94)', tokens, 4.5, '--clv-bg');
ck('深色顶栏/胶囊近实心（card 94%）muted ≥4.5', '--clv-muted', 'rgba(18,24,48,0.94)', darkAll, 4.5, '--clv-bg');
ck('浅色 liquid-glass 近实心（白 92%）muted ≥4.5', '--clv-muted', 'rgba(255,255,255,0.92)', tokens, 4.5, '--clv-bg');
ck('深色 liquid-glass 近实心（墨蓝 92%）muted ≥4.5', '--clv-muted', 'rgba(14,19,38,0.92)', darkAll, 4.5, '--clv-bg');
ck('浅色 danger-text / card（危险按钮）≥4.5', '--clv-danger-text', '--clv-card', tokens, 4.5, '--clv-card');
ck('深色 danger-text / card（危险按钮）≥4.5', '--clv-danger-text', '--clv-card', darkAll, 4.5, '--clv-card');
const a2HoverReduced = [
  hasDecl('.side-card:hover', /transform:\s*none/, { layer: 'pages', mediaRe: /prefers-reduced-motion:\s*reduce/ }),
  hasDecl('.btn:hover', /transform:\s*none/, { layer: 'base', mediaRe: /prefers-reduced-motion:\s*reduce/ }),
  hasDecl('.btn-primary:hover', /transform:\s*none/, { layer: 'base', mediaRe: /prefers-reduced-motion:\s*reduce/ }),
  hasDecl('.brand:hover .brand-mark', /transform:\s*none/, { layer: 'layout', mediaRe: /prefers-reduced-motion:\s*reduce/ }),
  hasDecl('.splash-progress i', /animation:\s*none/, { layer: 'layout', mediaRe: /prefers-reduced-motion:\s*reduce/ }),
];
check('A2 新 hover/按压/开屏加载条在 reduced-motion 下关闭位移与动画', a2HoverReduced.every(Boolean));

// -------------------------------------------------------------------
// 13. 文档一致性与产品文件
// -------------------------------------------------------------------
section('文档与规范一致性');
const designMd = read('DESIGN.md');
const missingInDesign = [...tokens.keys()].filter((name) => !designMd.includes(name));
check(
  'DESIGN.md 记录了 tokens.css 的全部变量',
  missingInDesign.length === 0,
  missingInDesign.length ? `未记录: ${missingInDesign.join(', ')}` : `${tokens.size} 个`,
);

const designMarkers = [
  'WCAG', '4.5:1', 'prefers-reduced-motion', 'cubic-bezier(0.22, 1, 0.36, 1)',
  '640px', '641px', '1024px', '1025px', '44px', 'data-clv-theme="auto"',
  '后台', '主题', '加载', '空', '错误', '组件清单',
  'hover: hover', 'pointer: fine', 'pointer: coarse', '100dvh', 'safe-area-inset-bottom',
  'skeleton', 'toast', 'focus-visible', '--clv-chip', '--clv-star', 'base.css', 'layout.css',
  'components.css', 'pages.css', 'admin.css', '2.4',
];
const missingMarkers = designMarkers.filter((s) => !designMd.includes(s));
check('DESIGN.md 覆盖分层/断点/触控/hover/安全区/动效/状态约定', missingMarkers.length === 0, missingMarkers.join(', ') || `${designMarkers.length} 项`);

const batch5DesignMarkers = ['Batch 5', '#load-state', 'aria-live', 'aria-current', '#migrate-progress', '网络异常，正在重试…', 'feed-skeleton-card'];
const missingBatch5 = batch5DesignMarkers.filter((m) => !designMd.includes(m));
check(
  'DESIGN.md 记录 Batch 5 状态/ARIA 收口约定',
  missingBatch5.length === 0,
  missingBatch5.join(', ') || `${batch5DesignMarkers.length} 项`,
);

const a1DesignMarkers = ['Periwinkle Pulse', 'Space Grotesk', 'OFL', 'latin', '--clv-font-display', '--clv-coral-text', '--clv-glow-accent', 'body::before/::after', '26s', '32s'];
const missingA1 = a1DesignMarkers.filter((m) => !designMd.includes(m));
check('DESIGN.md 记录方向 A 字体/色板/氛围规范', missingA1.length === 0, missingA1.join(', ') || `${a1DesignMarkers.length} 项`);

const productMd = read('PRODUCT.md');
check('PRODUCT.md 含 schema 标记', productMd.includes('<!-- impeccable:product-schema 1 -->'));
check('PRODUCT.md 含 Platform web', /^## Platform\s*\n+\s*web\s*$/m.test(productMd));

// -------------------------------------------------------------------
// 13. v2.5.0 · 新版 DINA 标志与版本
// -------------------------------------------------------------------
section('v2.5.0 新版 DINA 标志与版本');
const v250PngSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
function v250IsRgbaPng(file) {
  const buf = readFileSync(join(STATIC_DIR, file));
  return buf.length > 64 && buf.subarray(0, 8).equals(v250PngSig) && buf[25] === 6;
}
const v250Assets = [
  'logo-dina.png', 'favicon-192x192.png', 'favicon-32x32.png', 'favicon-16x16.png',
  'favicon.ico', 'apple-touch-icon.png', 'dina-jz-logo.jpg', 'dina-jz-logo-horizontal.png',
];
check(
  '新版 DINA 标志资源齐全且透明主标/favicon 为 RGBA PNG',
  v250Assets.every((f) => existsSync(join(STATIC_DIR, f)) && statSync(join(STATIC_DIR, f)).size > 0) &&
    existsSync(join(ROOT, 'assets', 'dina-jz-logo-github.png')) &&
    v250IsRgbaPng('logo-dina.png') && v250IsRgbaPng('favicon-192x192.png') &&
    v250IsRgbaPng('favicon-32x32.png') && v250IsRgbaPng('favicon-16x16.png'),
);
const v250Front = read('web/templates/front.html');
check(
  '关于页使用新版方形 DINA 主标（logo-dina.png / 1024×1024），不再引用旧横向标',
  /<img class="about-logo" src="\/static\/logo-dina\.png\?v=\{\{\.assetVer\}\}"/.test(v250Front) &&
    /class="about-logo"[^>]*width="1024" height="1024"/.test(v250Front) &&
    !v250Front.includes('dina-jz-logo-horizontal.png'),
);
check(
  '品牌徽章统一为圆角方形白底 + contain（顶栏/侧栏/登录/后台/App 推荐）',
  /\.brand-mark\s*\{[^}]*border-radius:\s*9px;[^}]*object-fit:\s*contain/.test(a2LayoutCss) &&
    /\.app-recommend-icon\s*\{[^}]*object-fit:\s*contain/.test(a2LayoutCss) &&
    /\.side-brand-mark img\s*\{[^}]*object-fit:\s*contain/.test(read('web/static/css/pages.css')) &&
    /\.auth-mark img\s*\{[^}]*object-fit:\s*contain/.test(read('web/static/css/pages.css')) &&
    /\.side-brand-mark img\s*\{[^}]*object-fit:\s*contain/.test(read('web/static/css/admin.css')) &&
    /\.admin-auth-mark img\s*\{[^}]*object-fit:\s*contain/.test(read('web/static/css/admin.css')),
);
const v250Config = read('internal/config/config.go');
const v250Readme = read('README.md');
const v250Product = read('PRODUCT.md');
check(
  '站点版本统一更新为 v2.5.0（config / README / PRODUCT），Android 仍为 1.0.4',
  /const Version = "2\.5\.0"/.test(v250Config) &&
    v250Readme.includes('当前版本：v2.5.0 · Android App 1.0.4') &&
    v250Product.includes('版本：站点 v2.5.0；Android App 1.0.4'),
);
const v250PublicGo = read('internal/handlers/public.go');
const v250FrontGo = read('internal/handlers/front.go');
const v250MiscJs = read('web/static/js/pages/misc.js');
check(
  'PWA manifest 使用新主题色与带版本图标（不再含旧粉 #ff7ba9 / 旧底 #f6f7fb）',
  /"background_color":\s+"#f4f6ff"/.test(v250PublicGo) &&
    /"theme_color":\s+"#4f5bff"/.test(v250PublicGo) &&
    /"src": "\/static\/favicon-192x192\.png\?v=" \+ av/.test(v250PublicGo) &&
    /"src": "\/static\/favicon-32x32\.png\?v=" \+ av/.test(v250PublicGo) &&
    !v250PublicGo.includes('#ff7ba9') && !v250PublicGo.includes('#f6f7fb') &&
    layoutHtml.includes('<link rel="manifest" href="/manifest.webmanifest?v={{.assetVer}}">'),
);
check(
  'Service Worker / 前台通知 / favicon 重定向均使用版本化图标，旧粉色内联 SVG 已移除',
  v250PublicGo.includes("const ICON = '/static/favicon-192x192.png?v=__ASSET_VER__';") &&
    v250PublicGo.includes('strings.ReplaceAll(serviceWorkerJS, "__ASSET_VER__", AssetVersion)') &&
    v250MiscJs.includes('link[rel="icon"][sizes="192x192"]') &&
    v250FrontGo.includes('assetQuery("/static/favicon.ico")') &&
    v250FrontGo.includes('assetQuery("/static/favicon-32x32.png")') &&
    !v250FrontGo.includes('#ff7ba9'),
);
check(
  '移动端话题条不再撑破首页（.topic-bar min-width:0/max-width:100%）',
  /\.topic-bar\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%/.test(read('web/static/css/components.css')),
);
check(
  '后台 head 使用版本化新图标（不再引用 /favicon.svg）',
  !read('web/templates/admin_layout.html').includes('/favicon.svg') &&
    /<link rel="icon" href="\/static\/favicon\.ico\?v=\{\{\.assetVer\}\}"/.test(read('web/templates/admin_layout.html')) &&
    /<link rel="apple-touch-icon" sizes="180x180" href="\/static\/apple-touch-icon\.png\?v=\{\{\.assetVer\}\}"/.test(read('web/templates/admin_layout.html')),
);
check(
  '字体 preload 与 @font-face 同用 ?v=1（避免重复下载/裸路径缓存）',
  layoutHtml.includes('/static/fonts/space-grotesk-latin-var.woff2?v=1') &&
    read('web/templates/admin_layout.html').includes('/static/fonts/space-grotesk-latin-var.woff2?v=1') &&
    /src:\s*url\("\/static\/fonts\/space-grotesk-latin-var\.woff2\?v=1"\)/.test(a2BaseCss),
);
check(
  'Update Notes 与 DESIGN.md 记录 v2.5.0 视觉焕新与新版 DINA 标志',
  read('Update Notes.md').includes('v2.5.0 视觉焕新') &&
    designMd.includes('v2.5.0 标志资产') &&
    designMd.includes('logo-dina.png') &&
    designMd.includes('新版 DINA 标志'),
);

// -------------------------------------------------------------------
// 14. v2.5.0 视觉降噪修订（calm pass）
// -------------------------------------------------------------------
section('v2.5.0 视觉降噪修订');
const calmCssAll = ['web/static/css/tokens.css', 'web/static/css/themes.css', 'web/static/css/base.css',
  'web/static/css/layout.css', 'web/static/css/components.css', 'web/static/css/pages.css',
  'web/static/css/admin.css', 'web/static/liquid-glass.css', 'web/static/theme-default.css']
  .map(read).join('\n');
check(
  '全站不再使用 accent→accent-2 强渐变（32+ 处已收平为主色）',
  !/linear-gradient\(135deg,\s*var\(--clv-accent\),\s*var\(--clv-accent-2\)\)/.test(calmCssAll) &&
    /--clv-gradient-accent:\s*linear-gradient\(135deg,\s*var\(--clv-accent\),\s*var\(--clv-accent\)\)/.test(read('web/static/css/tokens.css')),
);
check(
  '降噪阴影/发光令牌收紧（glow 不再是大范围彩色投影）',
  /--clv-glow-accent:\s*0 1px 2px rgba\(16, 24, 40, \.06\)/.test(read('web/static/css/tokens.css')) &&
    /--clv-shadow-card:\s*0 1px 2px rgba\(16, 24, 40, \.04\)/.test(read('web/static/css/tokens.css')) &&
    /--clv-atmos-grid:\s*rgba\(79, 91, 255, 0\)/.test(read('web/static/css/tokens.css')) &&
    /--clv-atmos-glow-1:\s*rgba\(79, 91, 255, \.06\)/.test(read('web/static/css/tokens.css')),
);
check(
  '后台侧栏/顶栏/统计卡/表头收平（无径向光晕、无 hover 抬升、状态数字统一墨色）',
  /\.side-nav a\.active\s*\{[^}]*background-color:\s*var\(--clv-accent\);[^}]*background-image:\s*none;[^}]*box-shadow:\s*none/.test(read('web/static/css/admin.css')) &&
    /\.admin-top\s*\{[^}]*backdrop-filter:\s*blur\(8px\)/.test(read('web/static/css/admin.css')) &&
    /\.admin-body \.stat--accent,[\s\S]{0,200}?background-image:\s*none/.test(read('web/static/css/admin.css')) &&
    !/linear-gradient\(180deg, color-mix\(in srgb, var\(--clv-accent-soft\)/.test(read('web/static/css/admin.css')),
);

// -------------------------------------------------------------------
// 汇总
// -------------------------------------------------------------------
console.log('\n════════════════════════════════════');
console.log(`检查完成：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) {
  console.log('失败项：');
  for (const f of failures) console.log(`  - ${f.label}${f.detail ? ` — ${f.detail}` : ''}`);
}
console.log(failures.length ? 'RESULT: FAIL' : 'RESULT: PASS');
process.exitCode = failures.length ? 1 : 0;
