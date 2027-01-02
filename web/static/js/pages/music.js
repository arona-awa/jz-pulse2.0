(function () {
  'use strict';
  const byId = id => document.getElementById('mu-' + id);
  const form = byId('upload');
  if (form) {
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const status = form.querySelector('[role=status]');
      const submit = form.querySelector('button');
      if (submit.disabled) return;
      if (form.elements.track.files[0].size > 40 * 1024 * 1024) {
        status.textContent = '单曲不能超过 40 MB';
        return;
      }
      submit.disabled = true;
      status.textContent = '正在上传并转码，请稍候…';
      try {
        const result = await CLV.api(form.action, {method:'POST', body:new FormData(form)});
        if (!result.ok) throw Error(result.msg || '上传失败');
        status.textContent = '已加入歌曲库';
        form.reset();
        location.reload();
      } catch (err) {
        status.textContent = err.message;
        submit.disabled = false;
      }
    });
    return;
  }

  const root = document.querySelector('.mu');
  const songs = Array.from(byId('list').querySelectorAll('.mu-track'));
  const audio = byId('audio'), seek = byId('seek'), state = byId('state');
  const toggle = byId('toggle'), mine = byId('saved');
  const clock = n => Math.floor(n / 60) + ':' + String(Math.floor(n % 60)).padStart(2, '0');
  let current, fromMine = false, request, objectURL, dragging = false;

  function paint() {
    mine.replaceChildren();
    songs.forEach(row => {
      row.classList.toggle('is-playing', row === current);
      const button = row.querySelector('.mu-save');
      const saved = row.dataset.saved === 'true';
      button.textContent = saved ? '✓' : '＋';
      button.setAttribute('aria-pressed', String(saved));
      button.title = saved ? '从歌单移除' : '加入歌单';
      button.setAttribute('aria-label', button.title + ' · ' + row.querySelector('b').textContent);
      if (saved) {
        const copy = row.cloneNode(true);
        copy.hidden = false;
        copy.querySelector('.mu-save').textContent = '−';
        mine.appendChild(copy);
      }
    });
    byId('count').textContent = mine.childElementCount;
    byId('prompt').hidden = mine.childElementCount !== 0;
  }

  function showControls() {
    const playing = !audio.paused;
    root.classList.toggle('is-playing', playing);
    toggle.setAttribute('aria-label', playing ? '暂停' : '播放');
    toggle.querySelector('path').setAttribute('d', playing ? 'M5 4h5v16H5zm9 0h5v16h-5z' : 'M6 3v18l15-9z');
  }
  function play() {
    audio.play().catch(err => {
      if (err.name !== 'AbortError') state.textContent = err.name === 'NotAllowedError' ? '请点击播放' : '无法播放，请检查浏览器的 Opus 支持';
    });
  }
  function stopLoading() {
    if (request) request.abort();
    if (objectURL) URL.revokeObjectURL(objectURL);
    objectURL = null;
  }
  async function select(row, personal) {
    stopLoading();
    const controller = request = new AbortController();
    current = row;
    fromMine = personal;
    dragging = false;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    byId('title').textContent = row.querySelector('b').textContent;
    byId('artist').textContent = row.querySelector('.mu-info small').textContent;
    seek.value = 0;
    seek.max = row.dataset.seconds;
    seek.disabled = false;
    toggle.disabled = true;
    byId('now').textContent = '0:00';
    byId('length').textContent = clock(seek.max);
    state.textContent = '整首加载中…';
    paint();

    // Prefer one complete local Blob. Failed downloads can start and seek via HTTP Range.
    const url = '/music/audio/' + row.dataset.id;
    const timer = setTimeout(() => { if (controller === request) state.textContent = '正在下载整首歌曲，可先拖动进度'; }, 3500);
    try {
      const response = await fetch(url, {signal:controller.signal});
      if (!response.ok) throw Error();
      const blob = await response.blob();
      if (controller !== request) return;
      audio.src = objectURL = URL.createObjectURL(blob);
    } catch (_) {
      if (controller !== request) return;
      audio.src = url;
    } finally {
      clearTimeout(timer);
    }
    toggle.disabled = false;
    state.textContent = '准备播放';
    play();
  }
  function step(direction) {
    let queue = fromMine ? songs.filter(row => row.dataset.saved === 'true') : songs.filter(row => !row.hidden);
    if (!queue.length) { queue = songs; fromMine = false; }
    const index = queue.indexOf(current);
    select(queue[index < 0 ? 0 : (index + direction + queue.length) % queue.length], fromMine);
  }
  audio.onloadedmetadata = () => {
    if (Number.isFinite(audio.duration)) {
      seek.max = audio.duration;
      byId('length').textContent = clock(audio.duration);
    }
    if (+seek.value > 0) audio.currentTime = +seek.value;
  };
  audio.ontimeupdate = () => {
    if (!dragging && audio.readyState) {
      seek.value = audio.currentTime;
      byId('now').textContent = clock(audio.currentTime);
    }
  };
  seek.oninput = () => {
    dragging = true;
    byId('now').textContent = clock(seek.value);
  };
  seek.onchange = () => {
    dragging = false;
    if (audio.readyState) audio.currentTime = +seek.value;
  };
  audio.onplaying = () => { showControls(); state.textContent = objectURL ? '播放中 · 已完整加载' : '播放中'; };
  audio.onpause = () => { showControls(); if (audio.hasAttribute('src')) state.textContent = '已暂停'; };
  audio.onwaiting = () => { state.textContent = '缓冲中…'; };
  audio.onerror = () => { state.textContent = '播放失败，请重试或更换浏览器'; showControls(); };
  audio.onended = () => step(1);
  toggle.onclick = () => !current ? select(songs[0], false) : audio.paused ? play() : audio.pause();
  byId('prev').onclick = () => step(-1);
  byId('next').onclick = () => step(1);
  byId('search').oninput = event => {
    const keyword = event.target.value.toLowerCase().trim();
    songs.forEach(row => { row.hidden = !row.querySelector('.mu-info').textContent.toLowerCase().includes(keyword); });
    byId('missing').hidden = songs.some(row => !row.hidden);
  };
  root.addEventListener('click', async event => {
    const target = event.target.closest('.mu-track');
    if (!target) return;
    const row = songs.find(item => item.dataset.id === target.dataset.id);
    if (event.target.closest('.mu-song')) {
      select(row, mine.contains(target));
      return;
    }
    if (!event.target.closest('.mu-save') || row.dataset.busy) return;
    if (root.dataset.member !== 'yes') { location.href = '/login?next=/music'; return; }
    row.dataset.busy = '1';
    const add = row.dataset.saved !== 'true';
    try {
      const result = await CLV.api('/music/playlist/' + row.dataset.id + (add ? '/add' : '/remove'), {method:'POST'});
      if (!result.ok) throw Error(result.msg || '歌单更新失败');
      row.dataset.saved = String(add);
      paint();
    } catch (err) {
      state.textContent = err.message;
    } finally {
      delete row.dataset.busy;
    }
  });
  songs.forEach(row => { row.querySelector('.mu-duration').textContent = clock(row.dataset.seconds); });
  if (songs.length) root.querySelectorAll('.mu-controls button').forEach(button => { button.disabled = false; });
  paint();
})();
