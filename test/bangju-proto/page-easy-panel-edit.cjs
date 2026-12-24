'use strict';
// 모듈 수정이 팝업이 아니라 옆 창 안에서 열리는지(g47)를 실제 앱에서 본다: 목록의 자리와 검색이 그대로인지, 다섯 탭이 다 보이는지, 고친 것이 저장되는지,
// 같은 주소의 다른 포트에 있는 서버(원본과 복사본)를 같은 브라우저에서 열어도 그림이 깨지지 않는지(g48), 그림 뷰어와 로어북 편집기를 연 채로 Esc가 맨 앞의 것만 닫는지, 큰 창으로 보기, 옆 창을 닫으면 같이 닫히는지, 폰.
// 사용: node page-easy-panel-edit.cjs <base> <root>   (seed2.cjs로 봇 12개를 만들어 둔 서버에서)
const http = require('node:http');
const { client, serverHash } = require('./h.cjs');
const { pattern } = require('./pictures.cjs');
const { appPage, until, sleep } = require('./app-page.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };

(async () => {
    const api = await client(base).login();
    const got = await api.readDb(); const hash = serverHash(got.db);
    await api.writeKey('assets/dress.png', await pattern(1, 400, 400));
    const lore = key => ({ key, secondkey: '', insertorder: 100, comment: key, content: `${key} 이야기`, mode: 'normal', alwaysActive: false, selective: false });
    const modules = [...Array.from({ length: 40 }, (_, i) => ({ id: `x${i}`, name: `다른 모듈 ${i}`, description: '' })), { id: 'm1', name: '옷장 모듈', description: '옷', lorebook: [lore('항구'), lore('등대')], regex: [], trigger: [], assets: [['드레스', 'assets/dress.png', 'png']] }];
    const status = (await api.patchDb([{ op: 'add', path: '/modules', value: modules }, { op: 'add', path: '/language', value: 'ko' }], hash)).status;
    const app = await appPage(base);
    const { page, press, errors } = app;
    ok('the app opens', status === 200 && await app.open());
    const toModules = async () => { await app.openPanel(); await press('[data-easy-addons-tab="modules"]'); await until(() => page.$('[data-easy-addon-key]'), 8000); };
    const list = () => page.$eval('[data-easy-addons-list]', box => Math.round(box.scrollTop));
    const editor = () => page.$('[data-easy-side] [data-easy-panel-page] [data-easy-module-edit="panel"]');
    const tab = async words => { await page.evaluate(want => [...document.querySelectorAll('[data-easy-module-edit] [role="tab"]')].find(item => item.textContent.trim() === want).click(), words); await sleep(400); };
    const openRow = async () => { if (!(await page.$('[data-easy-module="m1"] ~ [data-easy-module-more] [data-easy-module-edit-open], [data-easy-module-edit-open]'))) { await press('[data-easy-addon-key="m1"] [data-easy-module-open]'); await until(() => page.$('[data-easy-module-edit-open]'), 5000); } await press('[data-easy-module-edit-open]'); return until(editor, 8000); };

    await toModules();
    // down to the last one
    await page.evaluate(async () => { const box = document.querySelector('[data-easy-addons-list]'); for (let i = 0; i < 30; i++) { box.scrollTop = box.scrollHeight; await new Promise(done => setTimeout(done, 80)); } });
    await until(() => page.$('[data-easy-addon-key="m1"]'), 5000);
    await press('[data-easy-addon-key="m1"] [data-easy-module-open]'); await sleep(300);
    const before = await list();
    ok('수정 opens in the side panel, over the list; no window covers the screen', Boolean(await openRow()) && !(await page.$('[data-easy-module-edit-window], [data-easy-sheet]')) && await page.$eval('[data-easy-shell]', item => item.getBoundingClientRect().width) > 700 && before > 300, `scroll ${before}`);
    const tabs = await page.evaluate(() => { const panel = document.querySelector('[data-easy-panel-page]').getBoundingClientRect(); return [...document.querySelectorAll('[data-easy-module-edit] [role="tab"]')].map(item => { const at = item.getBoundingClientRect(); return `${item.textContent.trim()}${at.left >= panel.left && at.right <= panel.right ? '' : ' (밖)'}`; }).join(); });
    ok('all five tabs of the app\'s editor are in sight', tabs === '기본 정보,로어북,정규식 스크립트,트리거 스크립트,추가 에셋', tabs);
    await page.$eval('[data-easy-module-edit] input[type="text"]', box => { box.focus(); box.select(); }); await page.keyboard.type('새 옷장');
    ok('what is typed is saved, and the head follows', await until(async () => (await api.readDb()).db.modules.find(item => item.id === 'm1').name === '새 옷장', 20000) && (await app.text('[data-easy-panel-page] h2')) === '모듈 수정: 새 옷장');

    // ---- 원본과 복사본을 같이 열기: 브라우저는 쿠키를 포트로 나누지 않는다. 다른 포트의 서버가 자기 로그인 쿠키를 준다(고치기 전의 이름과 고친 뒤의 이름)
    const neighbour = http.createServer((_, answer) => { answer.setHeader('Set-Cookie', ['risu-session', `risu-session-${neighbour.address().port}`].map(name => `${name}=${'ab'.repeat(32)}; HttpOnly; SameSite=Strict; Max-Age=604800; Path=/`)); answer.end('the other one'); });
    await new Promise(done => neighbour.listen(0, '127.0.0.1', done));
    const beside = await app.browser.newPage(); await beside.goto(`http://${new URL(base).hostname}:${neighbour.address().port}/`); await beside.close(); neighbour.close();
    await page.bringToFront();
    // ---- 위에 뜨는 것들과 Esc
    await tab('추가 에셋');
    await page.evaluate(() => [...document.querySelectorAll('[data-easy-module-edit] button')].find(item => /에셋 뷰어/.test(item.textContent)).click());
    const viewer = await until(() => page.$('.fixed.inset-0.z-50 .grid button img'), 8000);
    const drawn = await until(() => page.$eval('.fixed.inset-0.z-50 .grid button img', item => item.complete && item.naturalWidth > 1), 8000);
    ok('a server on another port of the same address was opened in this browser: the pictures here still come', drawn);
    const cell = await page.$eval('.fixed.inset-0.z-50 .grid button', item => { const at = item.getBoundingClientRect(); return item.contains(document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2)); }).catch(() => false);
    await page.keyboard.press('Escape'); await until(async () => !(await page.$('.fixed.inset-0.z-50 .grid')), 5000); await sleep(200);
    ok('the picture viewer opens over it and can be pressed; Esc shuts the viewer only', Boolean(viewer) && cell && Boolean(await editor()));
    await tab('로어북');
    await page.$eval('[data-lorebook-workspace-open]', item => item.click());
    const book = await until(() => page.$('.risu-modal-overlay'), 8000); await sleep(500);
    await page.keyboard.press('Escape'); await until(async () => !(await page.$('.risu-modal-overlay')), 5000); await sleep(200);
    ok('the lorebook editor too: Esc shuts it only', Boolean(book) && Boolean(await editor()));
    await page.keyboard.press('Escape'); await sleep(300);
    ok('the next Esc goes back to the list, where it was left', !(await editor()) && Boolean(await page.$('[data-easy-side]')) && Math.abs(await list() - before) < 3, `${before} → ${await list()}`);

    // ---- 큰 창으로
    await openRow(); await press('[data-easy-module-edit-wide]');
    const wide = await until(() => page.$('[data-easy-module-edit-window] [data-easy-module-edit="window"]'), 5000);
    ok('큰 창으로 shows the same in the middle of the screen', Boolean(wide) && !(await editor()));
    await press('[data-easy-module-edit-window] header button'); await sleep(300);
    await openRow();
    ok('the next one opens in the panel again', Boolean(await editor()) && !(await page.$('[data-easy-module-edit-window]')));
    await press('[data-easy-panel-back]'); await sleep(200);
    await openRow();
    await page.evaluate(() => { const close = document.querySelector('[data-easy-addons-close]'); close.click(); });
    await until(async () => !(await page.$('[data-easy-side]')), 5000);
    await app.openPanel(); await sleep(400);
    ok('shut with the panel, it is not there when the panel is opened again', !(await editor()) && Boolean(await page.$('[data-easy-addon-key]')));

    // ---- 폰
    await app.shut();
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await app.open(); await toModules();
    await page.type('[data-easy-addons-search]', '새 옷장'); await sleep(300);
    await openRow();
    const fits = await page.evaluate(() => { const panel = document.querySelector('[data-easy-panel-page]').getBoundingClientRect(); return [...document.querySelectorAll('[data-easy-module-edit] input, [data-easy-module-edit] textarea, [data-easy-module-edit] [role="tab"], [data-easy-module-edit-wide]')].filter(item => item.offsetParent && !item.classList.contains('sr-only')).every(item => { const at = item.getBoundingClientRect(); return at.left >= panel.left - 1 && at.right <= panel.right + 1; }); });
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    await press('[data-easy-panel-back]'); await sleep(300);
    ok('on a phone it fits, and ← goes back to the search as it was', fits && !(await editor()) && await page.$eval('[data-easy-addons-search]', box => box.value) === '새 옷장');
    ok('no page errors', errors.length === 0, errors.join(' | '));
    await app.browser.close();
})().catch(error => { console.error('CRASHED', error); process.exit(1); });
