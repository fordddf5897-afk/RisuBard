// 방주 그림 찾기 — 뒤에서 일하는 부분.
//   1) 확장 단추를 누르면 그 탭에 고르는 화면(picker.js)을 띄운다.
//   2) "방주에서 찾기"를 누르면: 고른 그림을 이 브라우저가 직접 받아서(사이트에 로그인한 그대로),
//      열려 있는 방주 보관함 화면에 "파일 여러 개를 끌어다 놓은 것"과 똑같이 넣는다.
// 이 확장은 방주의 비밀번호나 로그인 정보를 갖지 않는다. 방주 서버에 직접 요청하지도 않는다:
// 그림은 이미 로그인된 보관함 화면에 건네고, 그 뒤의 일(찾기)은 보관함 화면이 한다.
const MOST = 50;                       // 보관함의 찾기 창이 한 번에 보는 수
const MOST_BYTES = 25 * 1024 * 1024;   // 그림 하나의 가장 큰 크기(보관함 화면과 같은 값)
const PIECE = 192 * 1024;              // 보관함 화면으로 건넬 때 한 번에 보내는 양(바이트)
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

chrome.action.onClicked.addListener(async tab => {
  if (!tab || !tab.id) return;
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['picker.js'] });
    await chrome.action.setTitle({ tabId: tab.id, title: '방주에서 찾을 그림 고르기' });
  } catch {
    // 브라우저의 자체 화면(설정, 새 탭, 웹 스토어)처럼 확장이 들어갈 수 없는 곳
    try { await chrome.action.setBadgeText({ tabId: tab.id, text: '×' }); await chrome.action.setTitle({ tabId: tab.id, title: '이 페이지에서는 그림을 고를 수 없습니다' }); } catch {}
  }
});

chrome.runtime.onConnect.addListener(port => {
  if (port.name !== 'bangju-pick') return;
  let live = true;
  port.onDisconnect.addListener(() => { live = false; });
  const say = (text, more = {}) => { if (live) { try { port.postMessage({ type: 'state', text, ...more }); } catch { live = false; } } };
  port.onMessage.addListener(message => {
    if (!message || message.type !== 'find' || !Array.isArray(message.items)) return;
    find(message.items, say, port.sender && port.sender.tab).catch(error => say('하다가 멈췄습니다: ' + (error && error.message || error), { done: true, failed: true }));
  });
});

// 주소 → 허용을 물을 때 쓰는 꼴(포트는 뺀다: 브라우저의 허용은 호스트 단위다)
const originPattern = address => { const url = new URL(address); return url.protocol + '//' + url.hostname + '/*'; };

async function grab(address) {
  let last = '';
  // 먼저 로그인 정보를 실어서, 안 되면 빼고(누구에게나 열린 그림 서버는 로그인 정보를 실으면 거절한다)
  for (const credentials of ['include', 'omit']) {
    try {
      const response = await fetch(address, { credentials });
      if (!response.ok) return { ok: false, why: '서버가 ' + response.status + '로 답함' };
      const size = Number(response.headers.get('content-length')) || 0;
      if (size > MOST_BYTES) return { ok: false, why: '너무 큼(25MB 넘음)' };
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length > MOST_BYTES) return { ok: false, why: '너무 큼(25MB 넘음)' };
      if (!bytes.length) return { ok: false, why: '빈 파일' };
      return { ok: true, bytes, type: (response.headers.get('content-type') || '').split(';')[0].trim() };
    } catch (error) { last = String(error && error.message || error); }
  }
  // 두 번 다 요청 자체가 막힘: 그 그림 서버를 읽어도 된다는 허용이 없거나, 서버에 닿지 않는다.
  return { ok: false, blocked: true, why: last };
}

function toBase64(bytes) {
  let text = '';
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(at, at + 0x8000));
  return btoa(text);
}

async function archiveTab(base) {
  const wanted = new URL(base);
  let tabs = [];
  try { tabs = await chrome.tabs.query({ url: wanted.protocol + '//' + wanted.hostname + '/bangju/archive*' }); } catch { tabs = []; }
  // 같은 기계의 다른 포트(예: 시험용 사본)에 열린 보관함은 고르지 않는다
  const open = tabs.find(tab => { try { return new URL(tab.url).origin === wanted.origin; } catch { return false; } });
  if (open) return { tab: open, opened: false };
  const tab = await chrome.tabs.create({ url: wanted.origin + '/bangju/archive', active: false });
  for (let turn = 0; turn < 60; turn++) {
    const now = await chrome.tabs.get(tab.id);
    if (now.status === 'complete') return { tab: now, opened: true };
    await sleep(500);
  }
  return { tab, opened: true };
}

async function find(items, say, fromTab) {
  const { bangjuBase } = await chrome.storage.local.get('bangjuBase');
  if (!bangjuBase) {
    say('방주 주소가 아직 없습니다. 방금 열린 설정 화면에 주소를 적고 저장한 뒤, 다시 눌러 주세요.', { done: true, failed: true });
    chrome.runtime.openOptionsPage();
    return;
  }
  if (!(await chrome.permissions.contains({ origins: [originPattern(bangjuBase)] }))) {
    say('방주 주소에 대한 허용이 없습니다. 방금 열린 설정 화면에서 "저장"을 다시 눌러 허용해 주세요.', { done: true, failed: true });
    chrome.runtime.openOptionsPage();
    return;
  }
  const list = items.slice(0, MOST);
  const over = items.length - list.length;

  // 1) 그림 받기
  const files = [], failed = [], blocked = new Set();
  for (const [at, item] of list.entries()) {
    say('그림 받는 중 ' + (at + 1) + '/' + list.length);
    const got = await grab(item.url);
    if (got.ok) files.push({ name: item.name, type: got.type, bytes: got.bytes });
    else if (got.blocked) { blocked.add(originPattern(item.url)); failed.push(item.name + ' (읽을 수 없음)'); }
    else failed.push(item.name + ' (' + got.why + ')');
  }
  if (blocked.size) {
    const ask = [...blocked];
    const need = [];
    for (const origin of ask) if (!(await chrome.permissions.contains({ origins: [origin] }))) need.push(origin);
    if (need.length) {
      // 허용은 확장의 화면에서 단추를 눌러야만 물을 수 있다: 작은 창을 띄우고, 허용한 뒤 다시 누르게 한다.
      await chrome.windows.create({ url: chrome.runtime.getURL('permit.html') + '?origins=' + encodeURIComponent(JSON.stringify(need)), type: 'popup', width: 480, height: 360 });
      say('그림 서버(' + need.map(origin => new URL(origin.replace('/*', '/')).hostname).join(', ') + ')의 그림을 읽어도 된다는 허용이 한 번 필요합니다. 방금 뜬 작은 창에서 "허용"을 누른 뒤, "방주에서 찾기"를 다시 눌러 주세요.', { done: true, failed: true });
      return;
    }
  }
  if (!files.length) {
    say('받은 그림이 없습니다. ' + failed.join(', '), { done: true, failed: true });
    return;
  }

  // 2) 보관함 화면 찾기(없으면 연다)
  say('방주 보관함 화면을 찾는 중');
  const { tab, opened } = await archiveTab(bangjuBase);
  try { await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['receiver.js'] }); }
  catch (error) { say('보관함 화면에 닿지 못했습니다(' + (error && error.message || error) + '). 방주 주소가 맞는지 설정 화면에서 확인해 주세요.', { done: true, failed: true }); return; }

  // 3) 건네기: 조각조각 보내고, 다 보낸 뒤 "놓기"를 시킨다
  await chrome.tabs.sendMessage(tab.id, { bangju: 'begin' });
  for (const [at, file] of files.entries()) {
    say('보관함 화면으로 보내는 중 ' + (at + 1) + '/' + files.length);
    for (let from = 0; from < file.bytes.length; from += PIECE) {
      await chrome.tabs.sendMessage(tab.id, { bangju: 'piece', at, data: toBase64(file.bytes.subarray(from, from + PIECE)) });
    }
    await chrome.tabs.sendMessage(tab.id, { bangju: 'file', at, name: file.name, type: file.type });
  }
  let answer = null;
  for (let turn = 0; turn < 90; turn++) {
    answer = await chrome.tabs.sendMessage(tab.id, { bangju: 'drop' });
    if (!answer || !answer.waiting) break;
    if (turn === 0) { try { await chrome.tabs.update(tab.id, { active: true }); await chrome.windows.update(tab.windowId, { focused: true }); } catch {} }
    say(opened ? '보관함 화면을 열었습니다. 거기서 비밀번호를 넣고 들어가면 바로 그림을 넣습니다.' : '보관함 화면에 아직 들어가지 않았습니다. 들어가면(비밀번호) 바로 그림을 넣습니다.');
    await sleep(2000);
  }
  if (!answer || !answer.dropped) {
    say('보관함 화면에 넣지 못했습니다' + (answer && answer.why ? ': ' + answer.why : '') + '. 보관함 화면에 들어간 뒤 다시 눌러 주세요.', { done: true, failed: true });
    return;
  }
  try { await chrome.tabs.update(tab.id, { active: true }); await chrome.windows.update(tab.windowId, { focused: true }); } catch {}
  say('보관함 화면에 ' + answer.dropped + '장을 넣었습니다.'
    + (failed.length ? ' 받지 못한 것 ' + failed.length + '장: ' + failed.join(', ') + '.' : '')
    + (over > 0 ? ' 한 번에 ' + MOST + '장까지 넣습니다. 나머지 ' + over + '장은 따로 넣어 주세요.' : ''), { done: true, sent: answer.dropped });
}
