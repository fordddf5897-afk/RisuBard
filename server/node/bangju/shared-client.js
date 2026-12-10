// 방주 화면들(보관함, 무엇이 큰가, 업데이트)이 같이 쓰는 것:
//   1. "이 기기 기억하기": 비밀번호를 한 번 넣은 브라우저에서 한동안 다시 묻지 않기
//   2. 업데이트 화면을 새 화면으로 가지 않고 팝업 창으로 띄우기
// 서버 쪽 설명은 shared-routes.cjs에 있다. 여기에는 비밀이 들어 있지 않다.
(() => {
  'use strict';
  const FLAG = 'bangju.rememberDevice';         // '1': 이 브라우저에서 "이 기기 기억하기"를 켰다
  const RENEWED = 'bangju.rememberRenewedAt';   // 로그인 쿠키를 마지막으로 받은 때
  const DAY = 24 * 60 * 60 * 1000;
  const stored = key => { try { return localStorage.getItem(key); } catch { return null; } };
  const store = (key, value) => { try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch {} };
  const state = { remembered: false, entered: false };

  // 앱이 새로 열릴 때 쓰는 길과 같다: 이 브라우저의 로그인 쿠키가 살아 있으면 서버가 로그인표를 내준다. 아니면 null.
  async function tokenFromCookie() {
    try {
      const response = await fetch('/api/test_auth', { cache: 'no-store', credentials: 'same-origin' });
      const json = await response.json();
      return json && json.status === 'success' && typeof json.token === 'string' && json.token ? json.token : null;
    } catch { return null; }
  }
  // 로그인 쿠키를 받는다(앱이 로그인한 뒤에 하는 것과 같은 요청). 7일 동안 살고, 다시 받으면 그때부터 7일이다.
  async function keepDevice(token) {
    try {
      const response = await fetch('/api/session', { method: 'POST', headers: { 'risu-auth': token }, credentials: 'same-origin' });
      if (!response.ok) return false;
      store(FLAG, '1');
      store(RENEWED, String(Date.now()));
      state.remembered = true;
      return true;
    } catch { return false; }
  }
  // 이 브라우저의 로그인 쿠키를 지운다. 그 뒤에는 방주 화면도 앱도 비밀번호를 다시 묻는다.
  async function forgetDevice() {
    let done = false;
    try { done = (await fetch('/api/bangju/forget-device', { method: 'POST', credentials: 'same-origin' })).ok; } catch {}
    if (done) { store(FLAG, null); store(RENEWED, null); state.remembered = false; }
    return done;
  }

  function showForget() {
    let button = document.getElementById('forgetDevice');
    if (!button) {
      const header = document.querySelector('header .top-row') || document.querySelector('header');
      if (!header) return;
      button = document.createElement('button');
      button.type = 'button';
      button.id = 'forgetDevice';
      button.className = 'small';
      button.textContent = '이 기기 기억 지우기';
      button.title = '이 브라우저가 비밀번호 없이 들어오게 해 주는 로그인 기억을 지웁니다. 그 뒤에는 방주 화면도 앱도 비밀번호를 다시 묻습니다.';
      button.addEventListener('click', async () => {
        if (!window.confirm('이 브라우저의 로그인 기억을 지웁니다.\n\n다음부터 이 브라우저에서는 방주 화면도 앱도 비밀번호를 묻습니다. 지금 열려 있는 화면은 그대로 쓸 수 있습니다.\n\n지울까요?')) return;
        button.disabled = true;
        const done = await forgetDevice();
        button.disabled = false;
        if (done) { button.classList.add('hidden'); button.hidden = true; }
        else window.alert('지우지 못했습니다. 잠시 뒤에 다시 눌러 주세요.');
      });
      header.append(button);
    }
    button.hidden = !state.remembered;
    button.classList.toggle('hidden', !state.remembered);
  }

  // 업데이트 화면 안에 떠 있을 때(팝업): 띄운 쪽(앱이나 방주 화면)이 자기 로그인표를 건네준다.
  const embedded = new URLSearchParams(location.search).has('in') && window.parent !== window;

  /**
   * 로그인 상자에 "이 기기 기억하기"를 달고, 기억된 브라우저면 비밀번호 없이 들어간다.
   *   enter(token): 그 화면이 로그인표를 받아 들어가는 일. 실패하면 던진다.
   * 화면은 비밀번호로 들어간 뒤 afterLogin(token)을 부른다.
   */
  function attachLogin({ enter }) {
    const box = document.getElementById('login');
    if (box && !document.getElementById('rememberDevice')) {
      const label = document.createElement('label');
      label.className = 'note';
      label.style.display = 'block';
      label.style.marginTop = '8px';
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.id = 'rememberDevice';
      check.checked = stored(FLAG) === '1';
      label.append(check, ' 이 기기 기억하기');
      const note = document.createElement('div');
      note.className = 'note';
      note.id = 'rememberNote';
      note.textContent = '켜면 이 브라우저에서는 7일 동안 비밀번호를 다시 묻지 않습니다(들어올 때마다 다시 7일). 앱도 이 브라우저에서 비밀번호 없이 열립니다. 내 기기에서만 켜세요.';
      box.append(label, note);
    }
    const tryEnter = async (token, renew) => {
      if (state.entered || !token) return false;
      state.entered = true;
      try { await enter(token); } catch { state.entered = false; return false; }
      if (renew) {
        // 쿠키로 들어왔다: 이 브라우저는 기억되어 있다. "기억하기"를 켠 브라우저면 하루에 한 번 쿠키를 새로 받아 7일을 다시 센다.
        state.remembered = true;
        if (stored(FLAG) === '1' && Date.now() - (Number(stored(RENEWED)) || 0) > DAY) await keepDevice(token);
        if (!embedded) showForget();
      }
      return true;
    };
    if (embedded) {
      document.body.classList.add('embedded');
      window.addEventListener('message', event => {
        if (event.origin !== location.origin || event.source !== window.parent || !event.data || event.data.type !== 'bangju-auth') return;
        if (typeof event.data.token === 'string') void tryEnter(event.data.token, false);
      });
      try { window.parent.postMessage({ type: 'bangju-update-ready' }, location.origin); } catch {}
    }
    void tokenFromCookie().then(token => tryEnter(token, true));
    return {
      // 비밀번호로 들어간 뒤: "이 기기 기억하기"가 켜져 있으면 로그인 쿠키를 받는다.
      async afterLogin(token) {
        state.entered = true;
        const check = document.getElementById('rememberDevice');
        if (check && check.checked) { await keepDevice(token); showForget(); }
        else store(FLAG, null);
      },
    };
  }

  /**
   * 업데이트 화면을 팝업 창으로 띄운다. getToken(): 지금 화면의 로그인표(없으면 null. 그러면 팝업 안에서 비밀번호를 묻는다).
   */
  function openUpdatePopup(getToken) {
    let dialog = document.getElementById('bangjuUpdatePopup');
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'bangjuUpdatePopup';
      dialog.style.cssText = 'width:min(960px,96vw);height:88vh;padding:0;border:1px solid #8884;border-radius:10px;overflow:hidden;';
      const bar = document.createElement('div');
      bar.style.cssText = 'display:flex;align-items:center;gap:12px;padding:8px 12px;border-bottom:1px solid #8884;';
      const title = document.createElement('b');
      title.textContent = '방주 업데이트';
      title.style.flex = '1';
      const tab = document.createElement('a');
      tab.href = '/bangju/update';
      tab.target = '_blank';
      tab.rel = 'noopener';
      tab.textContent = '새 탭에서 열기';
      const close = document.createElement('button');
      close.type = 'button';
      close.id = 'bangjuUpdatePopupClose';
      close.className = 'small';
      close.textContent = '닫기';
      close.addEventListener('click', () => dialog.close());
      bar.append(title, tab, close);
      const frame = document.createElement('iframe');
      frame.id = 'bangjuUpdateFrame';
      frame.title = '방주 업데이트';
      // (바탕은 칠하지 않는다: 안의 화면이 자기 색 구성에 맞는 바탕을 직접 칠한다)
      frame.style.cssText = 'width:100%;height:calc(88vh - 46px);border:0;display:block;';
      dialog.append(bar, frame);
      document.body.append(dialog);
      window.addEventListener('message', event => {
        if (event.origin !== location.origin || event.source !== frame.contentWindow || !event.data || event.data.type !== 'bangju-update-ready') return;
        const token = dialog.bangjuToken ? dialog.bangjuToken() : null;
        frame.contentWindow.postMessage({ type: 'bangju-auth', token: typeof token === 'string' ? token : null }, location.origin);
      });
      // 닫으면 안의 화면도 내려놓는다(다시 열 때 새로 읽는다).
      dialog.addEventListener('close', () => { frame.src = 'about:blank'; });
    }
    dialog.bangjuToken = getToken;
    document.getElementById('bangjuUpdateFrame').src = '/bangju/update?in=page';
    if (!dialog.open) dialog.showModal();
  }
  // 화면의 "업데이트" 링크: 그냥 누르면 팝업으로, Ctrl·Shift·가운데 버튼으로 누르면 원래대로 새 탭·새 창으로.
  function popupUpdateLinks(getToken) {
    for (const link of document.querySelectorAll('a[href="/bangju/update"]')) {
      link.addEventListener('click', event => {
        if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        openUpdatePopup(getToken);
      });
    }
  }

  window.bangjuShared = { attachLogin, openUpdatePopup, popupUpdateLinks, forgetDevice, embedded };
})();
