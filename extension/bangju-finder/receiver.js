// 방주 그림 찾기 — 방주 보관함 화면 안에서 그림을 받아 "끌어다 놓기"로 넘기는 부분.
// 보관함 화면은 파일을 끌어다 놓으면 '그림·카드로 봇 찾기'를 시작한다. 여기서는 받은 그림으로 그 놓기를 그대로 일으킨다.
// 보관함 화면의 코드나 저장된 자료에는 손대지 않는다.
(() => {
  if (window.__bangjuReceiver) return;
  window.__bangjuReceiver = true;
  let pieces = [];   // 그림마다 받은 조각들
  let files = [];
  const fromBase64 = text => { const raw = atob(text); const bytes = new Uint8Array(raw.length); for (let at = 0; at < raw.length; at++) bytes[at] = raw.charCodeAt(at); return bytes; };
  const ready = () => { const main = document.getElementById('main'); return Boolean(main && !main.classList.contains('hidden')); };
  chrome.runtime.onMessage.addListener((message, sender, answer) => {
    if (!message || !message.bangju) return;
    try {
      if (message.bangju === 'begin') { pieces = []; files = []; answer({ ok: true }); }
      else if (message.bangju === 'piece') { (pieces[message.at] ||= []).push(fromBase64(message.data)); answer({ ok: true }); }
      else if (message.bangju === 'file') {
        files[message.at] = new File(pieces[message.at] || [], message.name || '그림', { type: message.type || '' });
        pieces[message.at] = null;
        answer({ ok: true });
      } else if (message.bangju === 'drop') {
        if (!ready()) { answer({ waiting: true }); return; }
        const list = files.filter(Boolean);
        if (!list.length) { answer({ dropped: 0, why: '받은 그림이 없음' }); return; }
        const transfer = new DataTransfer();
        for (const file of list) transfer.items.add(file);
        const init = { bubbles: true, cancelable: true, composed: true, dataTransfer: transfer };
        document.body.dispatchEvent(new DragEvent('dragover', init));
        document.body.dispatchEvent(new DragEvent('drop', init));
        files = [];
        answer({ dropped: list.length });
      }
    } catch (error) { answer({ dropped: 0, why: String(error && error.message || error) }); }
  });
})();
