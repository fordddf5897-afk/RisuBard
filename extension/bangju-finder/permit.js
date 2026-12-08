// 방주 그림 찾기 — 그림 서버를 읽어도 되는지 묻는 작은 창.
let origins = [];
try { origins = JSON.parse(new URLSearchParams(location.search).get('origins') || '[]').filter(item => typeof item === 'string' && /^https?:\/\/[^/]+\/\*$/.test(item)); } catch {}
const hosts = document.getElementById('hosts');
for (const origin of origins) { const line = document.createElement('li'); line.textContent = origin.replace(/\/\*$/, ''); hosts.append(line); }
const state = document.getElementById('state');
document.getElementById('allow').addEventListener('click', async () => {
  if (!origins.length) { window.close(); return; }
  try {
    const allowed = await chrome.permissions.request({ origins });
    if (allowed) { state.textContent = '허용했습니다. 그림을 고르던 페이지에서 "방주에서 찾기"를 다시 눌러 주세요.'; setTimeout(() => window.close(), 1500); }
    else state.textContent = '허용하지 않았습니다.';
  } catch (error) { state.textContent = '허용을 묻지 못했습니다: ' + error.message; }
});
document.getElementById('deny').addEventListener('click', () => window.close());
