// 방주 그림 찾기 — 설정 화면. 방주 주소를 이 브라우저에 저장하고, 그 주소의 화면에 들어가도 된다는 허용을 받는다.
const box = document.getElementById('base');
const state = document.getElementById('state');
chrome.storage.local.get('bangjuBase').then(kept => { if (kept.bangjuBase) box.value = kept.bangjuBase; });
document.getElementById('save').addEventListener('click', async () => {
  let url;
  try { url = new URL(box.value.trim()); } catch { state.textContent = '주소를 읽을 수 없습니다. http:// 또는 https://로 시작하게 적어 주세요.'; return; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') { state.textContent = 'http:// 또는 https://로 시작하는 주소만 됩니다.'; return; }
  // 허용은 버튼을 누른 바로 그때에만 물을 수 있다(브라우저의 규칙).
  let allowed = false;
  try { allowed = await chrome.permissions.request({ origins: [url.protocol + '//' + url.hostname + '/*'] }); } catch (error) { state.textContent = '허용을 묻지 못했습니다: ' + error.message; return; }
  if (!allowed) { state.textContent = '허용하지 않아서 저장하지 않았습니다. 이 확장이 보관함 화면에 그림을 넣으려면 그 주소에 대한 허용이 필요합니다.'; return; }
  await chrome.storage.local.set({ bangjuBase: url.origin });
  box.value = url.origin;
  state.textContent = '저장했습니다: ' + url.origin;
});
