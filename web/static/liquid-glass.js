/* Liquid Glass — vanilla port of rdev/liquid-glass-react (MIT).
   Adds a refracting backdrop layer to the site's glass surfaces. */
(function () {
  'use strict';
  if (window.__clvLiquidGlass) return;
  window.__clvLiquidGlass = true;

  var MAP = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAgAAZABkAAD/2wCEAAQDAwMDAwQDAwQGBAMEBgcFBAQFBwgHBwcHBwgLCAkJCQkICwsMDAwMDAsNDQ4ODQ0SEhISEhQUFBQUFBQUFBQBBQUFCAgIEAsLEBQODg4UFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFP/CABEIAQABAAMBEQACEQEDEQH/xAAxAAEBAQEBAQAAAAAAAAAAAAADAgQIAQYBAQEBAQEBAQAAAAAAAAAAAAMCBAEACAf/2gAMAwEAAhADEAAAAPjPor6kOgOiKhKgKhKgOhKhOhKxKgKhOgKhKhKgKxOhKhOgKhKhKgKwKhKgKgKwG841nns9J/nn2KVCdCdCVAVCVCVAdCVCdiVAVidCVAVCVAdiVCVCdAVCVCVAVCVAVAViVZxsBrPPY6R/NvsY6E6ErEqAqE6ErAqE6E7E7ErA0ErArAqAqEuiVAXRLol0S6J0JUBWBUI0BXnG88djpH81+xjoToSoSoCoTsSoYQTsTsTQSsCsCsCsCsCoC6A0JeAuiXSLwn0SoioCoCoBsBrPFH0j+a/Yx0J0JUJUJ2BUMIR2MIRoBoJIBXnJAK840BUA0BdAegXhLpF4S8R+IuiVgVANAV546fSH5r9jHRHQFQlYxYnZQgnYwhQokgEgEmckzjecazlYD3OPQHoD0S8JcI/EXiPxF0SoSvONBFF0j+a/YxdI7EqA6KLGEKEKEGFI0AlA0AUzimYbzjecazjWce5w6BdEeCXhPhFwz8R+MuiVgVAdF0j+a/Yp0RUJ0MWUIUWUIUKUIJqBoArnJM4pmBMw3nCsw1mCs4+AegPBLxHwi4Z8KPGXSPojYH0ukfzX7FOiKhiyiylDiylDhBNRNQJAJcwpnBMopmC84XlCswdzj3OPQHwlwS8R8M+HHDPxl0ioDoukfzT7GOhOyiimzmzhDlShBNBNBJc4rmFMwJlBMwXlC82esoVmHucOgXgHxH4j4Zyccg/GfiOiKh6R/NPsY6GLOKObOUObOUI0KEAlEkzimYFygmUEyheXPeULzZ6yhWce5x8BeEuGfCj0HyI5EdM/EdD0h+a/Yx0U0cUflxNnNnCHCCdgSiSZgTMK5c6ZQvLnTLnvJnvKFZgrMHc5dAeiXijhn445E8g/RHTPpdI/mn2KdlFR5RzcTUTZxZwglYGgCmcEzAuUEyZ0y57yZ0yZ7yheUKzh3OPc5dEvEfij0RyI9E+iPGfT6T/NPsQ6OKiKmajy4ijmyOyKwNAFM4JlBMudMmdMue8mdMme8me8wVmGsw0A9A+kfjjxx6J9EememfT6W/MvsMqOamKiamKmKOKM7ErErAUzAmYLyZ0y50yZ0yZkyZ7yBeULzBeYazl0T6R9KPRPYj0T2J9B9Ppj8x+wjo4qY7M9iKmKg6MrIrErALzBeYEyZ0y50yZkyZ7x50yheXPeUbzjWcqA6I+lHYnsT6J7E9iOx0z+YfYBUc1MdmexHZjsHRlRBRDYBecEzZ7yAmXNeTOmTOmPOmXOmULyjeYbzlYnQxRx057E9mexPYij6a/L/r86OOzPpjsR6Y7B9MqIaILDPYZ7zZ0y57y50yZ0x5kyAmXPeUEyjeYUznQnYnRTUTUT2JqJ7EUfTn5d9fFRx2Z9EdmPTHjLsF0h6I2OegzXmzJmzplz3lzJjzpkBMudMoplBM5JnOwOyiimzmomomonsHRdO/l318VFHYj0x6I9McgumXiHpDQ56DPebMmbNebMmXMmQEy50yguQEzCmYkA7GLGEKaObibiaOKOKPp38s+vCsj7EeiPTHIP0Hwx6ReMKDP0M95895syZ815cy5c6ZQTKCZRXMKZiQDQYQYsps5uJs5qIsjounvyz68KyLpx4z9Mcg+GXoLxl4g6IUGes+a8+e82ZM2dMuZMoJmBcwrlJM5IBoMKMoUWc2c3E0cWRUXT/wCV/XQ2R0RdiPQfDPkFwy9BeIOiHQz0Ges+e82dM2ZM2dMwLmBcwpmJc5qBoMIUIUoU2c2cWZ0R0PT/AOV/XQ2RUJdM+wfDL0Hwy5A+EfEHQz0AUGe8+dM2e82dcwJnFcwrnJc5IEKUIMIUoUWc2cWRUJ0PT/5V9dFYjZFRF0z8ZeM+QPDLxD4Q6OfoBQhefPeYEz50ziucUzCoEuclCEKFGUKEKLOLI7E6EqHqD8o+uhsRsisSoi6ZeM+QPiHhj0R8IUIdALALzgmcEzimcVAlzioGomgyhQgwhRZHZFQHQlQ9Qfk/10NiVkNiNiVGXiPxj4x8Q9IfCFCPRCwC84oA3nFQFM5KBKJIMKEIUWRoUUJWJUJ0BUPUH5L9dDZFYigjYjZHRF0x8Q9IvEHRHojQjQhecUAUAkEkziomgGgkoxZGgxZFQFQlYnQHRdPfj/10KCSCKESCNiVkViPSLpD0h6I0Q0I0A2IoBWBIJIBKBIJoJIJ2R2J0JWBUJ0JUB0XTv479dFZDYiglYigkhEgjZFQjRFQjRFQjQigFYigHYigmgEgmglYlYnQlQlYlQHQlQnQ9P/kf1yVkNiNCNkNiVENiNiViNEViNkVCVgKCViViViSCViSCVgdCViVCViVCdgVCVCdD1D+U/XBWQ2I0I2Q2JUQ2I0JWQ0I2JUQ2JUI2JUI2J0JWJWJWA2R0BWJ0I2JUJ2BUJUJ0P//EABkQAQEBAQEBAAAAAAAAAAAAAAECABEDEP/aAAgBAQABAgB1atWrVq1atWrVq1atWrVq1atWrVq1atWrVq+OrVq1atWrVq1atWrVq1atWrVq1atWrVq1atXxVppppppdWrVq1atWrVq1NNNNNNNNNNNPVWmmmmms6tWrVq1atWpppppppppppppp6q0000uc51atWrVq1ammmmmmmmmmmmmt1Vpppc5znVq1atWrVqaaaaaaaaaaaaaeqtNLnOc51atWrVq1ammmmmmmmmmmmmnqrS5znOc6tWrVq16222mmmmmmlVppp6tKuc5znOrVq1a9TbbbbTTTTTSq000qtLnOc5zq1atWrW0222200000qqqtKqrnOc5zq1atTbbbbbbbbTTTSqqqqqq5znOc6tTTTbbbbbbbbTTTSqqqqrlVznOctNNNtttttttttNNNNKqqqrqznKqrTTTTbbbbbbbbbTTTSqqqqrqznOc5aaaabbbbbbbbbaaaaVVVVVdWc5znVq1NNttttttttttNNKqqqqudWc5znVq16tbbbbbbbbbbTTSqqqq5XVnOc6tWrVrb1tttttttttNNKqqqqrWrK5VWmmm2230bbbbbbaaaXOc5zlVa1KuVVppptttt9G22222mmlzlVznK6tWVVWmmmm2222222222mlznOc5znLWppVVWmmm22222229bTWrOc5znOcq1qaaVpWmm222222229erVqznOc5znKtatStK0rTbTTbbbberXr1as5znOc5aVpppppWlabaabbbb1ta9WrVnOc5znU0rTTTTTTTTTbTTbbbTWvVq1as5znOdTTStNNNNNNNNNtNNtttN6tWvVq1ZznOrU00rTTTTTTTTTTTTTbTWvVq1atWrOc6tTTTStNNNNNNNNNNtNNtNa9WrVq1Z1Z1NNNNNK1q1NNNNNNNNNNNtNatWrVq1atWrU00000rWrVq1atWrVq1alaaa1atWrVq1NNNammmmla1atWrVq1aterVq16tWrVnVqa1NK1qaaaVX/xAAWEAADAAAAAAAAAAAAAAAAAAAhgJD/2gAIAQEAAz8AaExf/8QAGhEBAQEBAQEBAAAAAAAAAAAAAQISEQADEP/aAAgBAgEBAgDx48ePHjx48ePHjx48ePHjx48ePHjx48ePHj86IiIiIiInjx48ePHjx48IiIiIj0oooooooooRERER73ve60UUUUUUVrWiiiiiihERERER73ve97ooooorRWiiiiihKERERER73ve973RRRRWtFFFFFFCIiIiIiPe973ve60UUVrRRRRRRQiIlCIiI973ve973pRRWiiiiiiiiiiiiiiihEe973ve973RRWtFFFFFFFFFFFFFFFFFFa13ve973WitaKKKKKKKKKKKKKKKKKK1rWtd1rutFa1oooooooooooosssooorWta1rWta1rRRRRRRRRRRZZZZZZZZZWta1rWta1rRRRRRRRRZZZZZZZZZZZZe9a1rWta1rWitaKLLLLLLLLLLLLLLLLL3rWta1rWtFbLLLLLLLLLLLLLLLLLLLL3vWta1rWita1ssssssss+hZZZZZZZZe961rWta0Vre97LLLLLLLLLLLPoWWWWWXrWta1oorWta3ssss+hZZZZ9Cyyyyyyyyiita1orWta1ve9llllllllllllllllFFa0VorWta1ve9llllllllllllllllllFFFaK1rWta1rWiyyyyyyyyyyyyiiiiiiitFFa1rWta1oosoosssssoooosoooorRRRWta1rWta0UUUUUWUUUUUUUUUUUVoooorWta1rWtaKKKKKKmiiiiiiiiiiiiiiitd73ve61oSiiipoqaKKKKKKKKKK0UUUVrve973vREREZoSihEooooorRRRRWtd73ve9EREREREoSiiiiitFllllla73ve9ERERERESiiiiiitH0PoWWWWVrXe96IiIiMoiJRRRRRRWjwlFFllllFFd6IiIiIlCUUUUUUUUUePHjx48ePCIiIiIiIiUUUUUUUUUUUePHjx48ePHjx48ePHjx48IiUUUUUUJRRRX//xAAWEQADAAAAAAAAAAAAAAAAAAABYJD/2gAIAQIBAz8AtEV7/8QAFxEBAQEBAAAAAAAAAAAAAAAAAAECEP/aAAgBAwEBAgCtNNNNNNNNNNNNNNNNNNNNNNNNNNNNNcrTTTTTTTTTTTTTTTTTTTTTTTTTTTTTXKrTTTTTTTU000000000000000000001FVpppppqampqaaaaaaaaaaaaaaaaaaaa5Vaaaaampqampqammmmmmmmmmmlaaaaaaiq0001NTU1NTU1NTTTTTTTTTTSqqtNNNcqtNNSyzU1LNTU1NTTTTTTTTTSqqq001ytNLLLLNTU1NTU1NTbbbTTTTTSqqq001ytNLLLLLNTU1NTU3NttttNNNNNKqq001KrSyyyyyzU1NTU3Nzc02220000qqqqrSqqyyyyyzU1NTU3Nzc3NttttNNNKqqqqqqssssss1NTU3Nzc3NzbbbbTTTSqqqqqqrLLLLLNTU1Nzc3Nzc22220000qqqqqqqqssss1NTU3Nzc3NzbbbbbTTSqqqqqqqqqqzU1NTc3Nzc3Nzbc22000qqqqqqqqqqqtTU3Nzc3Nzc3NtzbTTSqqqqrKqqqqqtNNzc23Nzc3Nzc3NTU1KqqqrKqqqqqtNNNNttzc3Nzc3NzU1NLLLLLKqqqqqqqq0022223Nzc3NzU1NSyyyyyyqqqqqqqrTTbbbbc3Nzc3NTU1LLLLLLKsqqqqqqrTTTTbbbc3Nzc1NTUsssssssqqqqqqrTTTTTbbbTc3NTU1NTUsssssqqqqqqqq0000222023NTU1NTUsssssqqqqqqqq000000003NTU1NTU1LLLLLNKrTSqqqqtNNNNNNtNNTU1NSzUssss00qq0qqqqrTTTTTTTTTU1NTUs1LLLNNNKrTTTSqqq00000000001NTU1LNTU0000qtNNNKqqqtNNNNNNNNTU1NTUs1NNNNNKss1NNNK00qtK0000001NNTU0s000000qq000001NKrStNNNNK1NNNNStNNNNNKqtNNNNNNNK0000000rU0000rTTTTTSq00000rTTTTTTTTTTTTTTTTStNNNNKr/xAAUEQEAAAAAAAAAAAAAAAAAAACg/9oACAEDAQM/AAAf/9k=';
  var FILTER_ID = 'clv-lg-filter';
  var coarse = window.matchMedia('(max-width: 700px), (pointer: coarse)').matches;
  var MAX = coarse ? 12 : 24;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var observer = null;
  var mutationObserver = null;
  var enhancedCount = 0;
  var stopped = false;
  var seen = typeof WeakSet === 'function' ? new WeakSet() : null;
  var meta = typeof WeakMap === 'function' ? new WeakMap() : null;

  var DESKTOP = [
    ['.topbar', 14, 160],
    ['.capsule-nav', 12, 150],
    ['.auth.card', 11, 150],
    ['.chat-card', 11, 150],
    ['.modal-box', 11, 150],
    ['.detail-card', 11, 150],
    ['.post-card', 10, 145],
    ['.food-card', 10, 145]
  ];
  var MOBILE = [
    ['.topbar', 12, 150],
    ['.capsule-nav', 11, 145],
    ['.modal-box', 11, 145],
    ['.auth.card', 11, 145],
    ['.chat-card', 11, 145],
    ['.detail-card', 11, 145]
  ];

  function addFilter() {
    if (document.getElementById(FILTER_ID)) return;
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
    svg.innerHTML = '<defs><filter id="' + FILTER_ID + '" x="-35%" y="-35%" width="170%" height="170%" color-interpolation-filters="sRGB">' +
      '<feImage x="0" y="0" width="100%" height="100%" result="DISPLACEMENT_MAP" href="' + MAP + '" preserveAspectRatio="xMidYMid slice"/>' +
      '<feColorMatrix in="DISPLACEMENT_MAP" type="matrix" values="0.3 0.3 0.3 0 0  0.3 0.3 0.3 0 0  0.3 0.3 0.3 0 0  0 0 0 1 0" result="EDGE_INTENSITY"/>' +
      '<feComponentTransfer in="EDGE_INTENSITY" result="EDGE_MASK"><feFuncA type="discrete" tableValues="0 0.1 1"/></feComponentTransfer>' +
      '<feOffset in="SourceGraphic" dx="0" dy="0" result="CENTER_ORIGINAL"/>' +
      '<feDisplacementMap in="SourceGraphic" in2="DISPLACEMENT_MAP" scale="-70" xChannelSelector="R" yChannelSelector="B" result="RED_DISPLACED"/>' +
      '<feColorMatrix in="RED_DISPLACED" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="RED_CHANNEL"/>' +
      '<feDisplacementMap in="SourceGraphic" in2="DISPLACEMENT_MAP" scale="-77" xChannelSelector="R" yChannelSelector="B" result="GREEN_DISPLACED"/>' +
      '<feColorMatrix in="GREEN_DISPLACED" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="GREEN_CHANNEL"/>' +
      '<feDisplacementMap in="SourceGraphic" in2="DISPLACEMENT_MAP" scale="-84" xChannelSelector="R" yChannelSelector="B" result="BLUE_DISPLACED"/>' +
      '<feColorMatrix in="BLUE_DISPLACED" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="BLUE_CHANNEL"/>' +
      '<feBlend in="GREEN_CHANNEL" in2="BLUE_CHANNEL" mode="screen" result="GB_COMBINED"/>' +
      '<feBlend in="RED_CHANNEL" in2="GB_COMBINED" mode="screen" result="RGB_COMBINED"/>' +
      '<feGaussianBlur in="RGB_COMBINED" stdDeviation="0.3" result="ABERRATED_BLURRED"/>' +
      '<feComposite in="ABERRATED_BLURRED" in2="EDGE_MASK" operator="in" result="EDGE_ABERRATION"/>' +
      '<feComponentTransfer in="EDGE_MASK" result="INVERTED_MASK"><feFuncA type="table" tableValues="1 0"/></feComponentTransfer>' +
      '<feComposite in="CENTER_ORIGINAL" in2="INVERTED_MASK" operator="in" result="CENTER_CLEAN"/>' +
      '<feComposite in="EDGE_ABERRATION" in2="CENTER_CLEAN" operator="over"/>' +
      '</filter></defs>';
    (document.body || document.documentElement).appendChild(svg);
  }

  function attachPointer(el) {
    if (reduce) return;
    var raf = 0, px = 0, py = 0, pending = false;
    function apply() {
      raf = 0;
      if (!pending) return;
      pending = false;
      var r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      var x = (px - (r.left + r.width / 2)) / r.width * 100;
      var y = (py - (r.top + r.height / 2)) / r.height * 100;
      el.style.setProperty('--lg-angle', (135 + x * 1.2).toFixed(1) + 'deg');
      el.style.setProperty('--lg-a', (0.10 + Math.min(0.18, Math.abs(x) * 0.006)).toFixed(3));
      el.style.setProperty('--lg-b', (0.28 + Math.min(0.24, Math.abs(x) * 0.008)).toFixed(3));
    }
    el.addEventListener('pointermove', function (e) {
      px = e.clientX;
      py = e.clientY;
      pending = true;
      if (!raf) raf = requestAnimationFrame(apply);
    }, { passive: true });
    el.addEventListener('pointerleave', function () {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      pending = false;
      px = 0;
      py = 0;
      el.style.removeProperty('--lg-angle');
      el.style.removeProperty('--lg-a');
      el.style.removeProperty('--lg-b');
    }, { passive: true });
  }

  function isPending(el) {
    return seen ? seen.has(el) : el.dataset.clvLgSeen === '1';
  }

  function markPending(el, blur, sat) {
    if (seen) seen.add(el);
    else el.dataset.clvLgSeen = '1';
    if (meta) meta.set(el, [blur, sat]);
    else {
      el.dataset.clvLgBlur = blur;
      el.dataset.clvLgSat = sat;
    }
  }

  function pendingParams(el) {
    if (meta) return meta.get(el) || [0, 0];
    return [Number(el.dataset.clvLgBlur) || 0, Number(el.dataset.clvLgSat) || 0];
  }

  function enhance(el, blur, sat) {
    if (!el || el.dataset.clvLg === '1' || enhancedCount >= MAX) return false;
    el.dataset.clvLg = '1';
    enhancedCount++;
    el.classList.add('lg-host');
    el.style.setProperty('--lg-blur', blur + 'px');
    el.style.setProperty('--lg-sat', sat + '%');
    el.style.setProperty('background-color', 'transparent', 'important');
    el.style.setProperty('background-image', 'none', 'important');
    el.style.setProperty('backdrop-filter', 'none', 'important');
    el.style.setProperty('-webkit-backdrop-filter', 'none', 'important');
    var layer = document.createElement('span');
    layer.className = 'lg-layer';
    var warp = document.createElement('span');
    warp.className = 'lg-warp';
    var shine = document.createElement('span');
    shine.className = 'lg-shine';
    layer.appendChild(warp);
    layer.appendChild(shine);
    el.insertBefore(layer, el.firstChild);
    attachPointer(el);
    return true;
  }

  function stopWatching() {
    if (stopped) return;
    stopped = true;
    if (observer) { observer.disconnect(); observer = null; }
    if (mutationObserver) { mutationObserver.disconnect(); mutationObserver = null; }
  }

  function onIntersect(entries) {
    for (var i = 0; i < entries.length; i++) {
      var entry = entries[i];
      if (!entry.isIntersecting) continue;
      var el = entry.target;
      if (observer) observer.unobserve(el);
      if (el.dataset.clvLg === '1') continue;
      if (stopped || enhancedCount >= MAX) { stopWatching(); return; }
      var params = pendingParams(el);
      enhance(el, params[0], params[1]);
      if (enhancedCount >= MAX) { stopWatching(); return; }
    }
  }

  // 观察所有尚未增强/尚未观察的候选；真正 enhance 延迟到进入视口附近
  function observeCandidates() {
    var targets = coarse ? MOBILE : DESKTOP;
    for (var i = 0; i < targets.length; i++) {
      var nodes = document.querySelectorAll(targets[i][0]);
      for (var j = 0; j < nodes.length; j++) {
        var node = nodes[j];
        if (node.dataset.clvLg === '1' || isPending(node)) continue;
        markPending(node, targets[i][1], targets[i][2]);
        observer.observe(node);
      }
    }
  }

  // IntersectionObserver 不可用时的原扫描逻辑（同样尊重 MAX）
  function scanDirect() {
    var targets = coarse ? MOBILE : DESKTOP;
    for (var i = 0; i < targets.length && enhancedCount < MAX; i++) {
      var nodes = document.querySelectorAll(targets[i][0]);
      for (var j = 0; j < nodes.length && enhancedCount < MAX; j++) {
        if (nodes[j].dataset.clvLg === '1') continue;
        enhance(nodes[j], targets[i][1], targets[i][2]);
      }
    }
    if (enhancedCount >= MAX) stopWatching();
  }

  function scan() {
    if (stopped) return;
    if (enhancedCount >= MAX) { stopWatching(); return; }
    if (observer) observeCandidates();
    else scanDirect();
  }

  function scheduleScan() {
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(scan, { timeout: 1500 });
    } else {
      setTimeout(scan, 250);
    }
  }

  function start() {
    addFilter();
    enhancedCount = document.querySelectorAll('.lg-host').length;
    if (typeof window.IntersectionObserver === 'function') {
      observer = new IntersectionObserver(onIntersect, { rootMargin: '200px' });
    }
    scheduleScan();
    try {
      if (window.CLV && window.CLV.hooks && window.CLV.hooks.afterRender) {
        window.CLV.hooks.afterRender.push(scan);
      }
    } catch (e) { /* ignore */ }
    var pending = 0;
    if (document.body) {
      mutationObserver = new MutationObserver(function () {
        if (stopped) return;
        clearTimeout(pending);
        pending = setTimeout(scan, 350);
      });
      mutationObserver.observe(document.body, { childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
