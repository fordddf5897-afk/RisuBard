// 방주 그림 찾기 — 웹 페이지 위에서 그림을 고르는 화면.
// 확장 버튼을 누른 탭에만 들어간다. 그림을 눌러 고르고(다시 누르면 풀림), 아래 줄의 "방주에서 찾기"를 누른다.
// 이 화면이 사이트에 보내는 것은 없다. 고른 그림의 주소만 확장의 뒤쪽(background.js)에 넘긴다.
(() => {
  if (window.__bangjuPicker) { window.__bangjuPicker.toggle(); return; }
  const MOST = 50;
  const picked = new Set();
  let on = false, busy = false, host = null, root = null, port = null;
  const PICTURE_LINK = /\.(png|jpe?g|webp|gif|avif|bmp)(\?|#|$)/i;

  const pageStyle = document.createElement('style');
  pageStyle.textContent = 'html.bangju-picking img { cursor: copy !important; }\n'
    + 'img.bangju-picked { outline: 4px solid #5b8cff !important; outline-offset: -4px !important; filter: brightness(.78) !important; }';

  const shown = image => { const box = image.getBoundingClientRect(); return box.width >= 40 && box.height >= 40; };
  function imageAt(event) {
    for (const element of document.elementsFromPoint(event.clientX, event.clientY)) {
      if (host && (element === host || host.contains(element))) return null;
      if (element.tagName === 'IMG' && shown(element)) return element;
    }
    return null;
  }
  function addressOf(image) {
    const link = image.closest('a[href]');
    if (root.getElementById('original').checked && link && PICTURE_LINK.test(link.href)) return link.href;   // 작은 그림이 원본으로 이어져 있으면 원본
    return image.currentSrc || image.src || '';
  }
  function nameOf(address, at) {
    try {
      const last = decodeURIComponent(new URL(address).pathname.split('/').filter(Boolean).pop() || '');
      if (last) return last.slice(-80);
    } catch {}
    return '그림-' + (at + 1);
  }
  function draw(note) {
    for (const image of [...picked]) if (!image.isConnected) picked.delete(image);
    root.getElementById('count').textContent = picked.size ? picked.size + '장 고름' : '그림을 눌러 고르세요';
    root.getElementById('send').disabled = busy || !picked.size;
    root.getElementById('all').disabled = busy;
    root.getElementById('none').disabled = busy || !picked.size;
    if (note !== undefined) { const box = root.getElementById('note'); box.textContent = note; box.hidden = !note; }
  }
  function pick(image, state) {
    const next = state === undefined ? !picked.has(image) : state;
    if (next && !picked.has(image) && picked.size >= MOST) { draw('한 번에 ' + MOST + '장까지 고릅니다.'); return; }
    if (next) picked.add(image); else picked.delete(image);
    image.classList.toggle('bangju-picked', next);
  }
  function onClick(event) {
    if (!on || busy) return;
    const image = imageAt(event);
    if (!image) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    pick(image);
    draw('');
  }
  function pickAll() {
    // 아이콘·작은 얼굴 그림은 빼고, 화면에 어느 정도 크기로 보이는 그림만
    const list = [...document.images].filter(image => image.naturalWidth >= 150 && image.naturalHeight >= 150 && (() => { const box = image.getBoundingClientRect(); return box.width >= 80 && box.height >= 80; })());
    for (const image of list) { if (picked.size >= MOST) break; pick(image, true); }
    draw(list.length > MOST ? '그림이 ' + list.length + '장이라 앞의 ' + MOST + '장만 골랐습니다.' : (list.length ? '' : '고를 만한 크기의 그림이 이 페이지에 없습니다.'));
  }
  function clear() { for (const image of [...picked]) pick(image, false); draw(''); }

  function send() {
    if (busy || !picked.size) return;
    const seen = new Set(); const items = []; let skipped = 0;
    for (const image of picked) {
      const address = addressOf(image);
      if (!/^https?:/i.test(address)) { skipped++; continue; }   // 페이지 안에서만 사는 그림(blob:, data:)은 밖에서 받을 수 없다
      if (seen.has(address)) continue;
      seen.add(address);
      items.push({ url: address, name: nameOf(address, items.length) });
    }
    if (!items.length) { draw('고른 그림에는 받아 올 주소가 없습니다.'); return; }
    busy = true;
    draw('시작합니다…' + (skipped ? ' (주소가 없는 그림 ' + skipped + '장은 뺐습니다)' : ''));
    try {
      port = chrome.runtime.connect({ name: 'bangju-pick' });
    } catch {
      busy = false;
      draw('확장이 새로 고쳐졌습니다. 이 페이지를 새로 고친 뒤 다시 눌러 주세요.');
      return;
    }
    port.onMessage.addListener(message => {
      if (!message || message.type !== 'state') return;
      if (message.done) {
        busy = false;
        try { port.disconnect(); } catch {}
        port = null;
        if (message.sent) for (const image of [...picked]) pick(image, false);
      }
      draw(message.text || '');
    });
    port.onDisconnect.addListener(() => { if (busy) { busy = false; draw('확장과의 연결이 끊겼습니다. 다시 눌러 주세요.'); } });
    port.postMessage({ type: 'find', items });
  }

  function open() {
    if (on) return;
    on = true;
    document.head.append(pageStyle);
    document.documentElement.classList.add('bangju-picking');
    host = document.createElement('div');
    host.id = 'bangju-picker-host';
    host.style.cssText = 'all: initial; position: fixed; left: 0; right: 0; bottom: 0; z-index: 2147483647;';
    root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 0 auto 12px; width: fit-content; max-width: calc(100vw - 24px); box-sizing: border-box; padding: 10px 14px;
          font: 14px/1.4 system-ui, -apple-system, 'Segoe UI', 'Malgun Gothic', sans-serif; color: #e8eaf2; background: #23263a; border: 1px solid #4a4f6b; border-radius: 14px; box-shadow: 0 10px 30px rgba(0, 0, 0, .45); }
        b { font-weight: 700; }
        #count { min-width: 9em; }
        button { font: inherit; color: inherit; background: #2f3350; border: 1px solid #4a4f6b; border-radius: 999px; padding: 6px 13px; cursor: pointer; }
        button:hover:not(:disabled) { border-color: #8a90b5; }
        button:disabled { opacity: .5; cursor: default; }
        #send { background: #5b8cff; border-color: #5b8cff; color: #fff; font-weight: 700; }
        label { display: inline-flex; align-items: center; gap: 5px; font-size: 13px; color: #b9bdd3; cursor: pointer; }
        #note { flex: 1 1 100%; font-size: 13px; color: #ffd98a; }
      </style>
      <div class="bar" role="group" aria-label="방주 그림 찾기">
        <b>방주 그림 찾기</b>
        <span id="count"></span>
        <button type="button" id="all" title="이 페이지에서 어느 정도 크기가 되는 그림을 모두 고릅니다(50장까지)">이 페이지 전부</button>
        <button type="button" id="none">모두 풀기</button>
        <label title="작은 그림이 원본 그림 파일로 이어져 있으면 원본을 받습니다"><input type="checkbox" id="original" checked>링크된 원본 우선</label>
        <button type="button" id="send">방주에서 찾기</button>
        <button type="button" id="close" title="고르기를 끝냅니다">닫기</button>
        <div id="note" role="status" hidden></div>
      </div>`;
    root.getElementById('all').addEventListener('click', pickAll);
    root.getElementById('none').addEventListener('click', clear);
    root.getElementById('send').addEventListener('click', send);
    root.getElementById('close').addEventListener('click', close);
    document.documentElement.append(host);
    document.addEventListener('click', onClick, true);
    draw('');
  }
  function close() {
    if (!on) return;
    on = false;
    document.removeEventListener('click', onClick, true);
    for (const image of [...picked]) pick(image, false);
    document.documentElement.classList.remove('bangju-picking');
    pageStyle.remove();
    if (port) { try { port.disconnect(); } catch {} port = null; }
    busy = false;
    host.remove();
    host = null; root = null;
  }
  window.__bangjuPicker = { toggle: () => (on ? close() : open()) };
  open();
})();
