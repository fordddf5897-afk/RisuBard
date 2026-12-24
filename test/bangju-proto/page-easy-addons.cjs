'use strict';
// 간편 모드의 옆 창(모듈 · 플러그인), 가장자리의 손잡이, 여러 개 고르기와 지우기, 봇에 모듈 묶기, 봇 ↔ 모듈 만들기, 윗줄 버튼 자리
// — 실제 브라우저와 실제 앱(dist를 먼저 지어 둬야 한다).
//   · 손잡이: 화면 가장자리 가운데에 있고, 누르면 옆 창이 밀려 나오는지. 위아래로 끌면 옮겨지고(창은 안 열림) 자리를 기억하는지.
//     홈·작품 화면·대화 화면 모두에 있는지. 홈의 옵션과 대화 메뉴에는 이제 모듈·플러그인이 없는지
//   · 모듈 "전체" 스위치: 앱의 전체 켜짐 목록(enabledModules)이 바뀌고 서버에 저장되는지, 줄에 "켜짐 · 전체"가 적히는지
//   · 여러 개 고르기: 네모를 누르면 골라지고, Shift로 사이가 다 골라지고, 마우스로 누른 채 끌면 지나간 줄이 골라지는지(풀리는지).
//     아래 줄의 "전체 켜기/끄기", "이 봇에 묶기/풀기", 플러그인 "켜기/끄기"가 한꺼번에 되는지. "지우기"가 물어본 뒤 지우는지
//   · 검색, 켜진 것만, 줄을 펼치면 설명과 "작품으로 만들기"(MCP 모듈은 못 만든다고 나오는지)
//   · 플러그인 스위치: 앱의 켜짐 값(plugin.enabled)이 바뀌고 서버에 저장되는지
//   · "자세한 관리 열기": 앱의 원래 관리 화면이 열리는지
//   · 작품 화면: "모듈 묶기" → "이 봇" 스위치가 그 봇의 모듈 목록(character.modules)을 바꾸는지, 버튼에 "묶인 모듈 N개"가 적히는지
//   · "모듈로 만들기": 물어본 뒤 모듈이 하나 늘고(설명·첫 메시지는 표시된 로어북 항목으로), 봇은 그대로인지
//   · "작품으로 만들기": 물어본 뒤 작품이 하나 늘고, 모듈은 그대로인지. 표시가 없는 모듈이면 설명·첫 메시지는 비어 있는지
//   · 플러그인 보관함: "보관함으로"가 물어본 뒤 앱에서 빼고 서버에 맡기는지, 창의 "보관함"에 나오는지, "불러오기"가 글자 하나까지
//     그대로 돌려놓고 그 뒤에야 보관함에서 지우는지, 돌아온 플러그인이 다시 도는지, "영구 삭제"
//   · 간편 모드 설정의 "윗줄 버튼 자리 → 왼쪽": 대화 화면·작품 화면·홈의 버튼과 손잡이가 왼쪽으로 오고, 옆 창도 왼쪽에서 나오고, 기억되는지
// 사용: node page-easy-addons.cjs <base> <root>   (서버는 BANGJU_ARCHIVE_SETTLE=now, seed2 자료 12개)
const http = require('node:http');
const puppeteer = require('puppeteer-core');
const { client, serverHash } = require('./h.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(check, ms = 20000) { const end = Date.now() + ms; for (;;) { const value = await check(); if (value) return value; if (Date.now() > end) return value; await sleep(200); } }

(async () => {
    // --- 시험 자료: 모듈 셋(세계관: 로어북 2개, 문체: 정규식 1개, 바깥 도구 모듈), 플러그인 둘(꺼짐). 한 봇에는 설명과 첫 메시지를 적어 둔다.
    const api = await client(base).login();
    const read = await api.readDb();
    const lore = (comment, content) => ({ key: comment, comment, content, mode: 'normal', insertorder: 100, alwaysActive: false, secondkey: '', selective: false });
    const modules = [
        { name: '세계관 모듈', id: 'm-world', description: '숲과 탑의 세계.\n둘째 줄 설명.', lorebook: [lore('숲', '깊은 숲'), lore('탑', '높은 탑')], regex: [], trigger: [] },
        { name: '문체 모듈', id: 'm-style', description: '', lorebook: [], regex: [{ comment: 'r', in: 'a', out: 'b', type: 'editdisplay' }], trigger: [] },
        { name: '도구 모듈', id: 'm-mcp', description: '바깥 도구', mcp: { url: 'https://example.invalid/mcp' } },
    ];
    const plugin = (name, displayName, more = '', extra = {}) => ({ name, displayName, script: `//@name ${name}\n//@api 3.0\n${more}`, arguments: {}, realArg: {}, version: '3.0', customLink: [], argMeta: {}, enabled: false, versionOfPlugin: '1.2.0', ...extra });
    // plugin A puts a button into the classic home's side menu (a plugin used on the site, not inside a chat), and names where its updates are
    const homeButton = `risuai.registerButton({ name: '홈 도구', icon: '', iconType: 'none', location: 'hamburger', id: 'home-tool' }, () => { console.log('home-tool-pressed') })\n`;
    const updates = http.createServer((request, response) => {
        const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, OPTIONS' };
        if (request.method === 'OPTIONS') { response.writeHead(204, headers); response.end(); return; }
        response.writeHead(200, { ...headers, 'content-type': 'text/plain; charset=utf-8' });
        response.end('//@name test-plugin-a\n//@api 3.0\n//@version 9.9.9\n');
    });
    await new Promise(resolve => updates.listen(7998, resolve));
    const at = read.db.characters.findIndex(c => c.name === 'Bot 0001');
    const patched = await api.patchDb([
        { op: 'add', path: '/modules', value: modules },
        { op: 'add', path: '/plugins', value: [plugin('test-plugin-a', '시험 플러그인 A', homeButton, { updateURL: 'http://127.0.0.1:7998/a.js' }), plugin('test-plugin-b', '')] },
        { op: 'add', path: '/enabledModules', value: [] },
        { op: 'add', path: `/characters/${at}/desc`, value: '숲에 사는 봇의 설명' },
        { op: 'add', path: `/characters/${at}/firstMessage`, value: '안녕, 여행자.' },
        // a bot whose maker set a licence under which RisuBard does not offer exporting
        { op: 'add', path: `/characters/${read.db.characters.findIndex(c => c.name === 'Bot 0004')}/license`, value: 'CC BY-NC-ND 4.0' },
    ], serverHash(read.db));
    ok('modules, plugins and a described bot are put in for the test', patched.status === 200, `status ${patched.status} ${patched.text || ''}`);
    // (one signed-in reader for the whole test: signing in again and again is refused after a while)
    const db = async () => (await api.readDb()).db;

    const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
    const said = [];
    page.on('console', message => said.push(message.text()));
    page.on('dialog', dialog => dialog.accept().catch(() => {}));
    await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
    async function open() {
        await page.goto(`${base}/?easy`, { waitUntil: 'domcontentloaded' });
        const end = Date.now() + 90000;
        while (Date.now() < end) {
            if (await page.$('[data-easy-home]')) return true;
            if (await page.$('#alert-input')) { await page.type('#alert-input', 'test1234'); await page.keyboard.press('Enter'); await sleep(600); }
            await sleep(300);
        }
        return false;
    }
    const press = selector => page.$eval(selector, item => item.click());
    const row = id => `[data-easy-module="${id}"]`;
    const ways = id => page.$eval(`${row(id)} [data-easy-module-ways]`, item => item.textContent.replace(/\s+/g, ' ').trim());
    const flip = async selector => { await page.$eval(`${selector} button[role="switch"]`, item => item.click()); await sleep(250); };
    const side = () => page.evaluate(() => { const box = document.querySelector('[data-easy-side]'); if (!box) return null; const nav = box.querySelector('nav').getBoundingClientRect(); return { side: box.dataset.easySide, left: Math.round(nav.left), right: Math.round(nav.right), width: Math.round(nav.width), window: window.innerWidth }; });
    const asked = () => until(() => page.evaluate(() => { const box = document.querySelector('[role="alertdialog"], [role="dialog"]'); return box ? box.innerText.trim() : ''; }), 8000);
    const answerYes = () => page.evaluate(() => [...document.querySelectorAll('[role="alertdialog"] button, [role="dialog"] button')].find(button => /^(yes|예|네)$/i.test(button.textContent.trim()))?.click());

    ok('the app opens in easy mode', await open());
    await sleep(800);

    // --- 홈: 가장자리의 손잡이
    await press('[data-easy-menu="tools"]');
    await sleep(250);
    const tools = await page.$$eval('[data-easy-tools] > *', list => list.map(item => item.textContent.replace(/\s+/g, ' ').trim()).join(' | '));
    ok('the home\'s options no longer hold 모듈 and 플러그인 (the handle at the screen edge opens them)', !tools.includes('모듈') && !tools.includes('플러그인') && !(await page.$('[data-easy-home-modules]')), tools);
    const handleBox = () => page.$eval('[data-easy-addons-handle]', item => { const box = item.getBoundingClientRect(); return { side: item.dataset.easyAddonsHandle, left: Math.round(box.left), right: Math.round(box.right), middle: Math.round(box.top + box.height / 2), window: window.innerWidth, height: window.innerHeight }; });
    const handle = await handleBox();
    ok('a handle sits at the right edge of the screen, half way down', handle.side === 'right' && handle.right === handle.window && Math.abs(handle.middle - handle.height / 2) <= 2, JSON.stringify(handle));
    // dragging it up or down moves it (and does not open the panel); the place is remembered
    await page.mouse.move(handle.right - 8, handle.middle);
    await page.mouse.down();
    for (let step = 1; step <= 5; step++) await page.mouse.move(handle.right - 8, handle.middle + 40 * step);
    await page.mouse.up();
    await sleep(250);
    const moved = await handleBox();
    const keptY = await page.evaluate(() => JSON.parse(localStorage.getItem('risu-easy-mode:prefs:v1') || '{}').handleY);
    ok('the handle can be dragged up and down: it moves, the panel stays shut, and the place is remembered', Math.abs(moved.middle - (handle.middle + 200)) <= 3 && !(await page.$('[data-easy-side]')) && Math.abs(keptY - moved.middle / moved.height) < 0.01, JSON.stringify({ moved, keptY }));
    await page.mouse.click(moved.right - 8, moved.middle);
    await until(() => page.$('[data-easy-addons="modules"]'), 6000);
    await sleep(350);   // (it slides in)
    const homeSide = await side();
    const beside = await page.evaluate(() => {
        const shell = document.querySelector('[data-easy-shell]').getBoundingClientRect(); const nav = document.querySelector('[data-easy-side] nav').getBoundingClientRect();
        const behind = document.elementFromPoint(300, 420);
        return { shellRight: Math.round(shell.right), navLeft: Math.round(nav.left), docked: Boolean(document.querySelector('[data-easy-side-docked]')), behindIsScreen: Boolean(behind && behind.closest('[data-easy-shell]')), cards: document.querySelectorAll('[data-easy-work-card]').length };
    });
    ok('the panel stands beside the screen and covers nothing: the screen gets narrower by the panel\'s width, is not dimmed, and its works are still there to press', beside.docked && beside.shellRight === beside.navLeft && beside.behindIsScreen && beside.cards > 0, JSON.stringify(beside));
    const tabs = await page.$$eval('[data-easy-addons-tab]', list => list.map(item => item.textContent.trim() + (item.getAttribute('aria-selected') === 'true' ? '*' : '')).join(' | '));
    ok('pressing the handle slides the panel out of the right; the easy home stays (no settings screen), and the handle hides while the panel is open', !!homeSide && homeSide.side === 'right' && homeSide.right === homeSide.window && homeSide.width > 380 && !!(await page.$('[data-easy-shell]')) && !(await page.$('.settings-page')) && !(await page.$('[data-easy-addons-handle]')), JSON.stringify(homeSide));
    ok('the panel has two tabs with their counts', tabs === '모듈 3* | 플러그인 2', tabs);
    const homeRows = await page.$$eval('[data-easy-module]', list => list.map(item => item.querySelector('.font-semibold').textContent.trim() + ':' + item.querySelector('[data-easy-module-ways]').textContent.trim() + ':' + (item.querySelector('[data-easy-module-bot]') ? 'bot' : 'nobot')).join(' | '));
    ok('on the home every module has only the "전체" switch (no bot is chosen), and all are off', homeRows === '세계관 모듈:꺼짐:nobot | 문체 모듈:꺼짐:nobot | 도구 모듈:꺼짐:nobot'
        && (await page.$eval('[data-easy-addons-note]', item => item.textContent)).includes('봇 하나에만 켜려면'), homeRows);

    // --- 여러 개 고르기: 네모, Shift, 끌기
    const pickedKeys = () => page.$$eval('[data-easy-addon-picked="true"]', list => list.map(item => item.dataset.easyModule || item.dataset.easyPlugin).join());
    const boxOf = selector => page.$eval(`${selector} [data-easy-addon-box]`, item => { const box = item.getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2 }; });
    const boxAt = id => boxOf(row(id));
    const bulkText = () => page.evaluate(() => { const bar = document.querySelector('[data-easy-addons-bulk]'); return bar ? bar.querySelector('[data-easy-addons-picked]').textContent.trim() + ' / ' + [...bar.querySelectorAll('[data-easy-bulk]')].map(button => button.textContent.trim()).join(' | ') : ''; });
    ok('nothing is picked at first, and there is no bar of actions', (await pickedKeys()) === '' && (await bulkText()) === '');
    let spotAt = await boxAt('m-world');
    await page.mouse.click(spotAt.x, spotAt.y);
    await sleep(150);
    ok('pressing the box of a row picks it: a bar appears with the count and what can be done (on the home: for every bot, and delete)', (await pickedKeys()) === 'm-world' && (await bulkText()) === '1개 고름 / 전체 켜기 | 전체 끄기 | 보관함으로 | 폴더로 | 지우기', await bulkText());
    spotAt = await boxAt('m-mcp');
    await page.keyboard.down('Shift');
    await page.mouse.click(spotAt.x, spotAt.y);
    await page.keyboard.up('Shift');
    await sleep(150);
    ok('Shift and a press picks everything between the last pressed row and this one', (await pickedKeys()) === 'm-world,m-style,m-mcp' && (await bulkText()).startsWith('3개 고름'), await pickedKeys());
    await press('[data-easy-addons-unpick]');
    await sleep(150);
    // dragging: hold the button on a box and pass over other rows
    const from = await boxAt('m-world'); const mid = await boxAt('m-style'); const to = await boxAt('m-mcp');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(mid.x + 60, mid.y, { steps: 4 });
    await page.mouse.move(to.x + 60, to.y, { steps: 4 });
    await page.mouse.up();
    await sleep(150);
    const dragged = await pickedKeys();
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(mid.x + 60, mid.y, { steps: 4 });
    await page.mouse.up();
    await sleep(150);
    ok('holding the mouse button on a box and dragging over other rows picks them all; starting on a picked box unpicks the rows passed', dragged === 'm-world,m-style,m-mcp' && (await pickedKeys()) === 'm-mcp', `${dragged} -> ${await pickedKeys()}`);
    ok('dragging over the rows did not flip any switch or unfold any row', (await page.$$eval('[data-easy-module-on="true"]', list => list.length)) === 0 && !(await page.$('[data-easy-module-more]')));

    // --- 고른 것 놓기: 목록이 아닌 곳을 누르거나 Esc
    const spotOf = selector => page.$eval(selector, item => { const box = item.getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2 }; });
    let away = await spotOf('[data-easy-addons-note]');
    await page.mouse.click(away.x, away.y);
    await sleep(150);
    const afterBlank = await pickedKeys();
    away = await boxAt('m-world');
    await page.mouse.click(away.x, away.y);
    await sleep(120);
    away = await spotOf('[data-easy-addons-search]');
    await page.mouse.click(away.x, away.y);
    await sleep(150);
    const afterControl = await pickedKeys();
    await page.mouse.click(200, 30);   // the screen behind the panel
    await sleep(150);
    const afterScreen = await pickedKeys();
    ok('pressing somewhere that is not the list lets go of what was picked (an empty part of the panel, the screen behind); the panel\'s own search box does not', afterBlank === '' && afterControl === 'm-world' && afterScreen === '' && !!(await page.$('[data-easy-addons]')), `${afterBlank} / ${afterControl} / ${afterScreen}`);
    away = await boxAt('m-style');
    await page.mouse.click(away.x, away.y);
    await sleep(120);
    await page.keyboard.press('Escape');
    await sleep(200);
    ok('Esc lets go of what was picked first, and leaves the panel open', (await pickedKeys()) === '' && !!(await page.$('[data-easy-addons]')));

    // --- 폴더: 앱의 관리 화면이 쓰는 폴더 그대로
    const pressOption = text => page.evaluate(wanted => { const button = [...document.querySelectorAll('[role="alertdialog"] button, [role="dialog"] button')].find(item => item.textContent.trim() === wanted); if (button) button.click(); return Boolean(button); }, text);
    const folderOptions = () => page.$$eval('[data-easy-addons-folder] option', list => list.map(item => item.textContent.trim()).join(' | '));
    const foldersBefore = await folderOptions();
    for (const id of ['m-world', 'm-style']) { const spot = await boxAt(id); await page.mouse.click(spot.x, spot.y); await sleep(120); }
    await press('[data-easy-bulk="folder"]');
    const folderAsk = await asked();
    await pressOption('새 폴더 만들기');
    await until(() => page.$('#alert-input'), 6000);
    await page.type('#alert-input', '세계관들');
    await page.keyboard.press('Enter');
    const foldered = await until(async () => { const now = await db(); const state = now.collectionOrganizers && now.collectionOrganizers.modules; const made = state && state.folders.find(item => item.name === '세계관들'); return made && state.folderByItemId['m-world'] === made.id && state.folderByItemId['m-style'] === made.id && !state.folderByItemId['m-mcp'] ? state : null; }, 15000);
    ok('"폴더로" offers the folders, taking out of a folder and making a new one; a new folder is made and the picked modules go into it (the app\'s own folders, saved on the server)', foldersBefore === '폴더: 전체 (3) | 미분류 (3)' && folderAsk.includes('고른 2개를 넣을 폴더') && folderAsk.includes('폴더에서 빼기') && !!foldered, `${foldersBefore} / ${folderAsk.replace(/\s+/g, ' ').slice(0, 120)}`);
    await sleep(300);
    const foldersAfter = await folderOptions();
    const madeFolder = foldered ? foldered.folders.find(item => item.name === '세계관들').id : '';
    await page.select('[data-easy-addons-folder]', madeFolder);
    await sleep(250);
    const insideRows = await page.$$eval('[data-easy-module]', list => list.map(item => item.dataset.easyModule + ':' + (item.querySelector('[data-easy-addon-folder]')?.textContent.trim() || '')).join());
    await page.select('[data-easy-addons-folder]', '-');
    await sleep(250);
    const looseRows = await page.$$eval('[data-easy-module]', list => list.map(item => item.dataset.easyModule).join());
    await page.select('[data-easy-addons-folder]', '');
    await sleep(200);
    ok('the folder chooser counts the items of each folder and shows only that folder\'s; a row names its folder', foldersAfter === '폴더: 전체 (3) | 미분류 (1) | 세계관들 (2)' && insideRows === 'm-world:세계관들,m-style:세계관들' && looseRows === 'm-mcp', `${foldersAfter} / ${insideRows} / ${looseRows}`);
    const spotOut = await boxAt('m-style');
    await page.mouse.click(spotOut.x, spotOut.y);
    await sleep(120);
    await press('[data-easy-bulk="folder"]');
    const folderAsk2 = await asked();
    await pressOption('폴더에서 빼기 (미분류로)');
    const takenOut = await until(async () => { const now = await db(); const state = now.collectionOrganizers.modules; return !state.folderByItemId['m-style'] && state.folderByItemId['m-world'] === madeFolder ? state : null; }, 15000);
    ok('a picked module is taken out of its folder again (the folder and the other module in it stay); after a move nothing is picked any more', folderAsk2.includes('세계관들') && !!takenOut && (await pickedKeys()) === '');

    // the bar's buttons
    await press('[data-easy-addons-pick-all]');
    await sleep(150);
    await press('[data-easy-bulk="everywhere-on"]');
    const allOn = await until(async () => { const now = await db(); return (now.enabledModules || []).slice().sort().join() === 'm-mcp,m-style,m-world' ? now : null; }, 15000);
    await press('[data-easy-bulk="everywhere-off"]');
    const allOff = await until(async () => { const now = await db(); return (now.enabledModules || []).length === 0 ? now : null; }, 15000);
    ok('"보이는 것 모두 고르기" then "전체 켜기" turns them all on in one go, and "전체 끄기" off again (saved on the server)', !!allOn && !!allOff && (await pickedKeys()) === 'm-world,m-style,m-mcp');
    await press('[data-easy-addons-unpick]');
    await sleep(150);

    await flip(`${row('m-world')} [data-easy-module-everywhere]`);
    const onEverywhere = await ways('m-world');
    const savedOn = await until(async () => { const now = await db(); return (now.enabledModules || []).join() === 'm-world' ? now : null; }, 15000);
    ok('the "전체" switch turns the module on for every bot: the row says so and the app\'s own list is saved on the server', onEverywhere === '켜짐 · 전체' && !!savedOn, `${onEverywhere} / ${savedOn ? 'saved' : 'not saved'}`);

    await page.type('[data-easy-addons-search]', '문체');
    await sleep(250);
    const found = await page.$$eval('[data-easy-module]', list => list.length) + ' ' + await page.$eval('[data-easy-addons-count]', item => item.textContent.trim());
    await page.$eval('[data-easy-addons-search]', box => { box.value = ''; box.dispatchEvent(new Event('input', { bubbles: true })); });
    await press('[data-easy-addons-only-on]');
    await sleep(250);
    const onlyOn = await page.$$eval('[data-easy-module]', list => list.map(item => item.dataset.easyModule).join());
    await press('[data-easy-addons-only-on]');
    await sleep(200);
    ok('the search narrows the list, and "켜진 것만" shows the modules that are on', found === '1 3개 중 1개' && onlyOn === 'm-world', `${found} / ${onlyOn}`);

    await press(`${row('m-mcp')} [data-easy-module-open]`);
    await sleep(200);
    const mcp = await page.$eval('[data-easy-module-more]', box => ({ text: box.innerText.replace(/\s+/g, ' ').trim(), disabled: box.querySelector('[data-easy-module-to-bot]').disabled }));
    await press(`${row('m-world')} [data-easy-module-open]`);
    await sleep(200);
    const world = await page.$$eval('[data-easy-module-more]', list => list.map(box => ({ text: box.innerText.trim(), disabled: box.querySelector('[data-easy-module-to-bot]').disabled })));
    ok('a row unfolds to its description (one at a time); a module that connects to an outside tool cannot become a work', mcp.disabled && mcp.text.includes('작품으로 만들 수 없습니다') && world.length === 1 && world[0].text.includes('숲과 탑의 세계.\n둘째 줄 설명.') && !world[0].disabled, JSON.stringify({ mcp, world }));

    // --- 플러그인
    await press('[data-easy-addons-tab="plugins"]');
    await sleep(250);
    const plugins = () => page.$$eval('[data-easy-plugin]', list => list.map(item => item.querySelector('.font-semibold').textContent.trim() + ':' + item.querySelector('[data-easy-plugin-state]').textContent.replace(/\s+/g, ' ').trim()).join(' | '));
    const pluginsBefore = await plugins();
    const usesBefore = await page.$$eval('[data-easy-plugin-use]', list => list.map(item => item.textContent.trim()).join(' | '));
    // the same order chooser works for the plugins: the one put in last first; the biggest first with the size of its code after the version
    await page.select('[data-easy-addons-order]', 'new');
    await sleep(250);
    const pluginsNew = await plugins();
    await page.select('[data-easy-addons-order]', 'size');
    await sleep(250);
    const pluginsBySize = await plugins();
    await page.select('[data-easy-addons-order]', '');
    await sleep(250);
    ok('the plugins are put in order the same way; in order of size each row names the size of its code after the version', pluginsNew.startsWith('test-plugin-b:') && /^시험 플러그인 A:꺼짐 · API V3\.0 · v1\.2\.0 · \d+B \| test-plugin-b:꺼짐 · API V3\.0 · v1\.2\.0 · \d+B$/.test(pluginsBySize) && (await plugins()) === pluginsBefore,
        `${pluginsNew} / ${pluginsBySize}`);
    await flip('[data-easy-plugin="test-plugin-a"] [data-easy-plugin-switch]');
    const pluginsOn = await plugins();
    const savedPlugin = await until(async () => { const now = await db(); return now.plugins?.[0]?.enabled === true && now.plugins?.[1]?.enabled === false ? now : null; }, 15000);
    ok('the plugins are listed by their shown name (or their name), each with its state, API and version; no date is made up for a version that was already there', pluginsBefore === '시험 플러그인 A:꺼짐 · API V3.0 · v1.2.0 | test-plugin-b:꺼짐 · API V3.0 · v1.2.0' && usesBefore === '꺼져 있어 모름 | 꺼져 있어 모름', `${pluginsBefore} / ${usesBefore}`);
    ok('a plugin\'s switch turns it on: the row says so and the app\'s own value is saved on the server (the other plugin is untouched)', pluginsOn.startsWith('시험 플러그인 A:켜짐') && pluginsOn.includes('test-plugin-b:꺼짐') && !!savedPlugin, `${pluginsOn} / ${savedPlugin ? 'saved' : 'not saved'}`);
    // where a running plugin is used, and its home button
    const usedAt = await until(async () => { const text = await page.$eval('[data-easy-plugin="test-plugin-a"] [data-easy-plugin-use]', item => item.textContent.trim()); return text === '홈에서 씀' ? text : ''; }, 10000);
    await page.select('[data-easy-addons-use]', 'home');
    await sleep(250);
    const homeOnly = await page.$$eval('[data-easy-plugin]', list => list.map(item => item.dataset.easyPlugin).join());
    await page.select('[data-easy-addons-use]', 'other');
    await sleep(250);
    const otherOnly = await page.$$eval('[data-easy-plugin]', list => list.map(item => item.dataset.easyPlugin).join());
    await page.select('[data-easy-addons-use]', '');
    await sleep(200);
    ok('a running plugin that put a button into the home\'s side menu is marked "홈에서 씀", and the plugins can be narrowed by where they are used', usedAt === '홈에서 씀' && homeOnly === 'test-plugin-a' && otherOnly === 'test-plugin-b', `${usedAt} / ${homeOnly} / ${otherOnly}`);
    await press('[data-easy-plugin="test-plugin-a"] [data-easy-plugin-open]');
    await sleep(250);
    const runButtons = await page.$$eval('[data-easy-plugin-more] [data-easy-plugin-run]', list => list.map(item => item.textContent.trim()).join());
    // updates: the app's own check, for the plugins that name an address
    await press('[data-easy-plugin-check]');
    const newer = await until(async () => { const item = await page.$('[data-easy-plugin="test-plugin-a"] [data-easy-plugin-newer]'); return item ? page.$eval('[data-easy-plugin="test-plugin-a"] [data-easy-plugin-newer]', node => node.textContent.trim()) : ''; }, 15000);
    const updateButton = await page.$eval('[data-easy-plugin-more]', box => { const button = box.querySelector('[data-easy-plugin-update]'); return button ? button.textContent.replace(/\s+/g, ' ').trim() : ''; });
    ok('"업데이트 확인" asks the plugin\'s own address with the app\'s check: a newer version is named on the row, with a button to update to it', newer === '· 새 버전 v9.9.9' && updateButton === 'v9.9.9(으)로 업데이트', `${newer} / ${updateButton}`);
    await press('[data-easy-plugin="test-plugin-b"] [data-easy-plugin-open]');
    await sleep(250);
    const noAddress = await page.$eval('[data-easy-plugin-more]', box => box.innerText.replace(/\s+/g, ' ').trim());
    ok('a plugin without an update address says so (no button that would do nothing)', noAddress.includes('업데이트 주소가 없는 플러그인') && !(await page.$('[data-easy-plugin-more] [data-easy-plugin-check]')), noAddress.slice(0, 160));
    await press('[data-easy-plugin="test-plugin-a"] [data-easy-plugin-open]');
    await sleep(250);
    await press('[data-easy-plugin-run="home-tool"]');
    const pressed = await until(() => said.includes('home-tool-pressed'), 8000);
    ok('the plugin\'s home button is listed under the plugin and can be pressed from here (easy mode has no side menu of its own): the plugin\'s own code runs, and the panel gets out of the way', runButtons === '홈 도구' && pressed === true && !(await page.$('[data-easy-side]')), `${runButtons} / pressed ${pressed}`);
    await press('[data-easy-addons-handle]');
    await until(() => page.$('[data-easy-addons="plugins"]'), 6000);
    await sleep(350);

    await flip('[data-easy-plugin="test-plugin-b"] [data-easy-plugin-switch]');
    await flip('[data-easy-plugin="test-plugin-b"] [data-easy-plugin-switch]');
    const savedOff = await until(async () => { const now = await db(); return now.plugins?.[0]?.enabled === true && now.plugins?.[1]?.enabled === false && now.plugins.length === 2 ? now : null; }, 15000);
    ok('switching a plugin on and off again leaves it off, and no plugin is added or lost', !!savedOff && savedOff.plugins[1].script.includes('test-plugin-b'));

    await page.keyboard.press('Escape');
    await sleep(250);
    ok('Esc closes the side panel, and the handle is back', !(await page.$('[data-easy-side]')) && !!(await page.$('[data-easy-addons-handle]')));
    await press('[data-easy-addons-handle]');
    await until(() => page.$('[data-easy-addons="plugins"]'), 6000);
    ok('the handle opens the panel on the tab that was looked at last', (await page.$$eval('[data-easy-addons-tab]', list => list.find(item => item.getAttribute('aria-selected') === 'true').dataset.easyAddonsTab)) === 'plugins');
    // several plugins at once
    await press('[data-easy-addons-pick-all]');
    await sleep(150);
    const pluginBar = await bulkText();
    await press('[data-easy-bulk="plugins-off"]');
    const bothOff = await until(async () => { const now = await db(); return now.plugins.every(item => !item.enabled) ? now : null; }, 15000);
    await press('[data-easy-bulk="plugins-on"]');
    const bothOn = await until(async () => { const now = await db(); return now.plugins.every(item => item.enabled === true) ? now : null; }, 15000);
    await press('[data-easy-addons-unpick]');
    await flip('[data-easy-plugin="test-plugin-b"] [data-easy-plugin-switch]');
    const backToOne = await until(async () => { const now = await db(); return now.plugins.map(item => Boolean(item.enabled)).join() === 'true,false' ? now : null; }, 15000);
    ok('picked plugins are switched off and on in one go', pluginBar === '2개 고름 / 켜기 | 끄기 | 권한 | 보관함으로 | 폴더로 | 지우기' && !!bothOff && !!bothOn && !!backToOne, pluginBar);
    await press('[data-easy-addons-manage]');
    const manage = await until(async () => !(await page.$('[data-easy-shell]')) && !!(await page.$('.settings-page')), 10000);
    ok('"자세한 관리 열기" goes to the app\'s own management screen', manage === true);
    ok('the app opens again (back on the easy home)', await open());
    await sleep(600);

    // --- 작품 화면: 이 봇에 묶기
    await page.evaluate(() => [...document.querySelectorAll('[data-easy-work-card]')].find(card => card.textContent.includes('Bot 0001')).click());
    await until(() => page.$('[data-easy-detail]'), 8000);
    await sleep(400);
    // --- 작품 화면: 카드 내보내기 (모듈 묶기 앞). 파일은 RisuBard의 내보내기가 만든다.
    const chipRow = await page.$$eval('[data-easy-work-addons] > button', list => list.map(item => item.textContent.replace(/\s+/g, ' ').trim()).join(' | '));
    const exportTitle = await page.$eval('[data-easy-work-export]', item => `${item.disabled} / ${item.title}`);
    const botNow = async () => { const bot = (await db()).characters.find(c => c.name === 'Bot 0001'); return JSON.stringify({ ...bot, chats: (bot.chats || []).length }); };
    const botBeforeExport = await botNow();
    const orderBeforeExport = (await db()).characters.find(c => c.name === 'Bot 0001').lastInteraction;
    const fs = require('node:fs');
    const downloads = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'bangju-export-'));
    const session = await page.createCDPSession();
    await session.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads }).catch(() => session.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads }));
    const exportBox = () => page.evaluate(() => { const box = document.querySelector('[data-easy-work-export-box]'); return box ? { asks: box.querySelector('[data-easy-work-export-asks]').textContent.trim(), kinds: [...box.querySelectorAll('[data-easy-work-export-kind]')].map(item => item.querySelector('span').textContent.trim()), line: box.querySelector('[data-easy-work-export-line]')?.textContent.trim() || '' } : null; });
    const exportIdle = () => until(() => page.$$eval('[data-easy-work-export-kind]', list => list.length > 0 && list.every(item => !item.disabled)), 60000);
    await press('[data-easy-work-export]');
    const exportAsked = await until(exportBox, 8000);
    ok('the work\'s page has "카드 내보내기" right before "모듈 묶기", and it opens a box on the page that asks which kind of file (the kinds RisuBard\'s own window has, by short names) — without anything breaking', chipRow.startsWith('카드 내보내기 | 모듈 묶기') && exportTitle.startsWith('false / 이 작품을 캐릭터 카드 파일')
        && Boolean(exportAsked) && exportAsked.asks === '어떤 파일로 내보낼지 골라 주세요. 작품은 바뀌지 않습니다.'
        && exportAsked.kinds.join(' | ') === 'CHARX (권장) | CHARX-JPEG | PNG 카드 | JSON | JSON · 에셋 빼고 | PNG 카드 · 옛 V2 형식' && exportAsked.line === ''
        && !(await page.evaluate(() => [...document.querySelectorAll('[role="alertdialog"], [role="dialog"]')].length)) && errors.length === 0, `${chipRow} / ${exportTitle} / ${JSON.stringify(exportAsked)} / ${errors.join(' | ')}`);
    await press('[data-easy-work-export-close]');
    await until(async () => !(await exportBox()), 6000);
    await sleep(1200);
    ok('"닫기" exports nothing, and the button can be pressed again', fs.readdirSync(downloads).length === 0 && (await page.$eval('[data-easy-work-export]', item => item.disabled)) === false, fs.readdirSync(downloads).join(','));
    await press('[data-easy-work-export]');
    await until(exportBox, 8000);
    await press('[data-easy-work-export-kind="json"]');
    const exported = await until(() => { const files = fs.readdirSync(downloads).filter(name => name.endsWith('.json')); return files.length ? files[0] : ''; }, 30000);
    let card = null;
    try { card = JSON.parse(fs.readFileSync(require('node:path').join(downloads, exported), 'utf8')); } catch { /* told below */ }
    await exportIdle();
    await sleep(1500);
    const afterExport = (await db()).characters.find(c => c.name === 'Bot 0001');
    ok('choosing a kind gives the card as a file with the bot in it; the bot itself is not changed, not even its place in "최근 대화", and no character is left selected', Boolean(card) && card.data?.name === 'Bot 0001' && card.data?.description === '숲에 사는 봇의 설명'
        && (await botNow()) === botBeforeExport && afterExport.lastInteraction === orderBeforeExport && Boolean(await page.$('[data-easy-detail]')) && errors.length === 0,
        `${exported} / ${JSON.stringify(card || {}).slice(0, 160)} / ${afterExport.lastInteraction} vs ${orderBeforeExport} / ${errors.join(' | ')}`);
    await press('[data-easy-work-export-kind="charx"]');
    const charx = await until(() => { const files = fs.readdirSync(downloads).filter(name => name.endsWith('.charx')); return files.length ? files[0] : ''; }, 40000);
    await exportIdle();
    const charxBytes = charx ? fs.readFileSync(require('node:path').join(downloads, charx)) : Buffer.alloc(0);
    const charxLine = (await exportBox())?.line || '';
    ok('CHARX gives a .charx file (a zip) named after the bot, and the box says that it was handed to the browser', charx === 'Bot 0001.charx' && charxBytes.length > 200 && charxBytes.subarray(0, 2).toString() === 'PK'
        && charxLine.startsWith('"Bot 0001.charx" (') && charxLine.endsWith('을(를) 브라우저에 넘겼습니다. 브라우저의 다운로드 폴더에 있습니다.')
        && !(await page.evaluate(() => [...document.querySelectorAll('[role="alertdialog"], [role="dialog"]')].some(item => /Loading\.\.\./.test(item.textContent)))), `${charx} ${charxBytes.length} / ${charxLine}`);
    await press('[data-easy-work-export-close]');
    await sleep(300);

    // a bot under a licence that forbids it: the same rule as RisuBard's classic screen, which shows no export button for it.
    // (g37) The button is there, faded. Pressing it exports nothing and says why ON THE SCREEN. Until g36 it could not be pressed
    // and the reason was only in the text that appears when the pointer rests on it, so it looked like a dead button (2026-12-19, the user).
    await press('button[aria-label="뒤로"]');
    await until(() => page.$('[data-easy-work-card]'), 8000);
    await page.evaluate(() => [...document.querySelectorAll('[data-easy-work-card]')].find(card => card.textContent.includes('Bot 0004')).click());
    await until(() => page.$('[data-easy-work-export]'), 8000);
    await sleep(300);
    const REFUSED = '만든 사람이 건 라이선스(CC BY-NC-ND 4.0) 때문에 내보낼 수 없습니다. 기존 화면에서도 같은 규칙입니다.';
    const barredLook = () => page.$eval('[data-easy-work-export]', item => ({ disabled: item.disabled, marked: item.getAttribute('aria-disabled'), faded: getComputedStyle(item).opacity, title: item.title, open: item.getAttribute('aria-expanded') }));
    const whyShown = () => page.$eval('[data-easy-work-export-blocked]', item => item.textContent.trim()).catch(() => null);
    const barred = await barredLook();
    const whyBefore = await whyShown();
    await press('[data-easy-work-export]');
    await sleep(600);
    const whyAfter = await whyShown();
    const barredOpen = await barredLook();
    const boxWhenBarred = await exportBox();
    await press('[data-easy-work-export]');
    await sleep(400);
    ok('a bot whose maker set a licence that forbids exporting cannot be exported here either: the button is faded, pressing it opens no export box and shows the reason on the screen (pressing again puts the reason away)',
        barred.disabled === false && barred.marked === 'true' && barred.faded === '0.5' && barred.title === REFUSED && barred.open === 'false' && whyBefore === null
        && whyAfter === `${REFUSED} 작품에는 아무 문제가 없습니다.` && barredOpen.open === 'true' && !boxWhenBarred && (await whyShown()) === null,
        `${JSON.stringify(barred)} / ${whyBefore} / ${whyAfter} / ${JSON.stringify(boxWhenBarred)} / ${await whyShown()}`);
    await press('button[aria-label="뒤로"]');
    await until(() => page.$('[data-easy-work-card]'), 8000);
    await page.evaluate(() => [...document.querySelectorAll('[data-easy-work-card]')].find(card => card.textContent.includes('Bot 0001')).click());
    await until(() => page.$('[data-easy-detail]'), 8000);
    await sleep(400);

    const chipBefore = await page.$eval('[data-easy-work-modules]', item => item.textContent.replace(/\s+/g, ' ').trim());
    await press('[data-easy-work-modules]');
    await until(() => page.$('[data-easy-addons="modules"]'), 6000);
    const botNote = await page.$eval('[data-easy-addons-note]', item => item.textContent.replace(/\s+/g, ' ').trim());
    const botSwitches = await page.$$eval('[data-easy-module]', list => list.every(item => item.querySelector('[data-easy-module-everywhere]') && item.querySelector('[data-easy-module-bot]')));
    ok('on a work\'s page the panel offers both switches, and says which bot "이 봇" is', chipBefore === '모듈 묶기' && botSwitches && botNote.includes('Bot 0001') && (await ways('m-world')) === '켜짐 · 전체', `${chipBefore} / ${botNote}`);
    await flip(`${row('m-style')} [data-easy-module-bot]`);
    await flip(`${row('m-world')} [data-easy-module-bot]`);
    const tiedWays = [await ways('m-style'), await ways('m-world'), await ways('m-mcp')].join(' | ');
    const savedTie = await until(async () => { const now = await db(); const bot = now.characters.find(c => c.name === 'Bot 0001'); return (bot.modules || []).join() === 'm-style,m-world' ? now : null; }, 15000);
    ok('the "이 봇" switch ties the module to this bot: the row says through which ways it is on, and the bot\'s own list is saved on the server', tiedWays === '켜짐 · 이 봇 | 켜짐 · 전체 · 이 봇 | 꺼짐' && !!savedTie, `${tiedWays} / ${savedTie ? 'saved' : 'not saved'}`);
    ok('tying a module to one bot does not touch the list for every bot or the other bots', !!savedTie && savedTie.enabledModules.join() === 'm-world' && savedTie.characters.filter(c => (c.modules || []).length).length === 1);
    await flip(`${row('m-world')} [data-easy-module-bot]`);
    await press('[data-easy-addons-close]');
    await sleep(250);
    const chipAfter = await page.$eval('[data-easy-work-modules]', item => item.textContent.replace(/\s+/g, ' ').trim());
    ok('the work\'s page counts the modules tied to it', chipAfter === '묶인 모듈 1개', chipAfter);
    ok('the handle is on the work\'s page too', !!(await page.$('[data-easy-addons-handle]')));
    // several at once for this bot
    await press('[data-easy-addons-handle]');
    await until(() => page.$('[data-easy-addons]'), 6000);
    await press('[data-easy-addons-tab="modules"]');
    await sleep(350);
    for (const id of ['m-world', 'm-mcp']) { const spot = await boxAt(id); await page.mouse.click(spot.x, spot.y); await sleep(120); }
    const botBar = await bulkText();
    await press('[data-easy-bulk="bot-on"]');
    const tiedMany = await until(async () => { const now = await db(); return (now.characters.find(c => c.name === 'Bot 0001').modules || []).join() === 'm-style,m-world,m-mcp' ? now : null; }, 15000);
    await press('[data-easy-bulk="bot-off"]');
    const untiedMany = await until(async () => { const now = await db(); return (now.characters.find(c => c.name === 'Bot 0001').modules || []).join() === 'm-style' ? now : null; }, 15000);
    ok('on a work\'s page the handle\'s panel is about that bot: the picked modules are tied to it, or untied, in one go', botBar === '2개 고름 / 전체 켜기 | 전체 끄기 | 이 봇에 묶기 | 이 봇에서 풀기 | 보관함으로 | 폴더로 | 지우기' && !!tiedMany && !!untiedMany, botBar);
    await press('[data-easy-addons-close]');
    await sleep(250);

    // --- 모듈로 만들기
    const before = await db();
    await press('[data-easy-work-to-module]');
    const question = await asked();
    ok('"모듈로 만들기" first says what goes over and what stays', question.includes('"Bot 0001"') && question.includes('이 작품은 그대로 둡니다') && question.includes('항상 켜지는 로어북 항목') && question.includes('첫 메시지 1개') && question.includes('성격·시나리오·예시 대화'), question.replace(/\s+/g, ' ').slice(0, 300));
    await answerYes();
    const made = await until(async () => { const now = await db(); return now.modules.length === 4 ? now : null; }, 15000);
    const newModule = made && made.modules.find(m => !['m-world', 'm-style', 'm-mcp'].includes(m.id));
    const botThen = made && made.characters.find(c => c.name === 'Bot 0001');
    const botBefore = before.characters.find(c => c.name === 'Bot 0001');
    ok('a new module is made out of the bot: its description is an always-on lore entry, its first message a marked one, and it is off', !!newModule && newModule.name === 'Bot 0001'
        && newModule.lorebook.some(entry => entry.content === '@@indicator character_desc\n\n숲에 사는 봇의 설명' && entry.alwaysActive === true)
        && newModule.lorebook.some(entry => entry.content.startsWith('@@indicator character_first_message') && entry.content.includes('안녕, 여행자.'))
        && !made.enabledModules.includes(newModule.id), newModule ? JSON.stringify(newModule.lorebook.map(entry => entry.content.slice(0, 40))) : 'no module');
    ok('the bot itself is as it was (same description, first message and lore), and no bot was added', !!botThen && botThen.desc === botBefore.desc && botThen.firstMessage === botBefore.firstMessage
        && JSON.stringify(botThen.globalLore || []) === JSON.stringify(botBefore.globalLore || []) && made.characters.length === before.characters.length);

    // --- 작품으로 만들기
    await press('[data-easy-work-modules]');
    await until(() => page.$('[data-easy-addons="modules"]'), 6000);
    await press(`${row('m-world')} [data-easy-module-open]`);
    await sleep(200);
    await press('[data-easy-module-to-bot]');
    const question2 = await asked();
    ok('"작품으로 만들기" first says what goes over, and that the description and first message stay empty', question2.includes('"세계관 모듈"') && question2.includes('모듈은 그대로 둡니다') && question2.includes('로어북 2개') && question2.includes('설명: 모듈에 표시된 항목이 없어 비워 둡니다') && question2.includes('첫 메시지: 모듈에 표시된 항목이 없어 비워 둡니다'), question2.replace(/\s+/g, ' ').slice(0, 300));
    await answerYes();
    const born = await until(async () => { const now = await db(); return now.characters.length === before.characters.length + 1 ? now : null; }, 15000);
    const newBot = born && born.characters.find(c => c.name === '세계관 모듈');
    ok('a new work is made out of the module: its lore goes over, the description and first message are empty (nothing is made up)', !!newBot && newBot.globalLore.length === 2 && newBot.desc === '' && newBot.firstMessage === '' && newBot.creatorNotes.startsWith('숲과 탑의 세계.') && !!newBot.chaId, newBot ? JSON.stringify({ lore: newBot.globalLore.length, desc: newBot.desc, first: newBot.firstMessage }) : 'no bot');
    ok('the module itself is as it was, and the modules are still four', !!born && born.modules.length === 4 && born.modules.find(m => m.id === 'm-world').lorebook.map(entry => entry.content).join() === '깊은 숲,높은 탑', born ? JSON.stringify(born.modules.map(m => m.id + ':' + (m.lorebook || []).length)) : '');

    // --- 정렬: 기본(앱의 순서) · 이름 · 최근 추가 · 용량 큰 것. 모듈이 넷인 지금은 네 순서가 서로 다르다
    const bornModule = born.modules[3].id;
    const moduleOrder = () => page.$$eval('[data-easy-module]', list => list.map(item => item.dataset.easyModule).join());
    const sizesShown = () => page.$$eval('[data-easy-addon-size]', list => list.map(item => item.textContent.trim()));
    const inBytes = text => { const found = /^(\d+(?:\.\d)?)(B|KB|MB)$/.exec(text); return found ? Number(found[1]) * { B: 1, KB: 1024, MB: 1048576 }[found[2]] : NaN; };
    if (await page.$('[data-easy-addons-unpick]')) { await press('[data-easy-addons-unpick]'); await sleep(150); }
    const orderOptions = await page.$$eval('[data-easy-addons-order] option', list => list.map(item => item.textContent.trim()).join(' | '));
    const orderApp = await moduleOrder();
    const noSizesYet = (await sizesShown()).length;
    await page.select('[data-easy-addons-order]', 'new');
    await sleep(250);
    const orderNew = await moduleOrder();
    await page.select('[data-easy-addons-order]', 'size');
    await sleep(300);
    const orderSize = await moduleOrder();
    const sizeTexts = await sizesShown();
    const sizeNumbers = sizeTexts.map(inBytes);
    await page.select('[data-easy-addons-order]', 'name');
    await sleep(250);
    const orderName = await moduleOrder();
    ok('the list can be put in order: the app\'s own (as it was), by name, the one put in last first', orderOptions === '정렬: 기본 | 이름 | 최근 추가 | 용량 큰 것'
        && orderApp === `m-world,m-style,m-mcp,${bornModule}` && orderName === `m-mcp,m-style,m-world,${bornModule}` && orderNew === `${bornModule},m-mcp,m-style,m-world`,
        `${orderOptions} / ${orderApp} / ${orderName} / ${orderNew}`);
    ok('the biggest first: each row then names its size, the sizes go down the list, and it is not just the app\'s order', noSizesYet === 0 && sizeTexts.length === 4 && sizeNumbers.every((size, at) => size > 0 && (at === 0 || size <= sizeNumbers[at - 1]))
        && orderSize !== orderApp && orderSize.split(',').sort().join() === orderApp.split(',').sort().join() && orderSize.split(',')[0] === bornModule,
        `${orderSize} / ${sizeTexts.join()}`);
    // the button next to the chooser turns the chosen order round, says so in the chooser, and is remembered; the app's own order cannot be turned
    await press('[data-easy-addons-flip]');
    await sleep(250);
    const orderNameBack = await moduleOrder();
    const optionsBack = await page.$$eval('[data-easy-addons-order] option', list => list.map(item => item.textContent.trim()).join(' | '));
    const flipKept = await page.evaluate(() => localStorage.getItem('bangju.easy.addonOrderBackwards'));
    await page.select('[data-easy-addons-order]', 'size');
    await sleep(300);
    const sizeBack = (await sizesShown()).map(inBytes);
    await page.select('[data-easy-addons-order]', '');
    await sleep(250);
    const flipOffForApp = await page.$eval('[data-easy-addons-flip]', item => item.disabled) && (await moduleOrder()) === orderApp;
    await page.select('[data-easy-addons-order]', 'name');
    await sleep(250);
    await press('[data-easy-addons-flip]');
    await sleep(250);
    ok('the button next to the chooser turns the chosen order round (and the chooser names it so); it is remembered; the app\'s own order has no other way',
        orderNameBack === orderName.split(',').reverse().join() && optionsBack === '정렬: 기본 | 이름 거꾸로 | 오래된 추가 | 용량 작은 것' && flipKept === '1'
        && sizeBack.length === 4 && sizeBack.every((size, at) => at === 0 || size >= sizeBack[at - 1]) && flipOffForApp && (await moduleOrder()) === orderName
        && (await page.evaluate(() => localStorage.getItem('bangju.easy.addonOrderBackwards'))) === null, `${orderNameBack} / ${optionsBack} / ${flipKept} / ${sizeBack.join()}`);
    // with the list by name, Shift takes the rows between two presses as they are shown (in the app's order it would be all four)
    let orderSpot = await boxAt('m-world');
    await page.mouse.click(orderSpot.x, orderSpot.y);
    await sleep(120);
    orderSpot = await boxAt(bornModule);
    await page.keyboard.down('Shift');
    await page.mouse.click(orderSpot.x, orderSpot.y);
    await page.keyboard.up('Shift');
    await sleep(150);
    const rangeInOrder = await pickedKeys();
    await press('[data-easy-addons-unpick]');
    await sleep(150);
    ok('Shift takes the rows between two presses in the order they are shown', rangeInOrder === `m-world,${bornModule}`, rangeInOrder);
    // the order chosen is remembered: the panel shut and opened again is still by name
    await press('[data-easy-addons-close]');
    await sleep(250);
    await press('[data-easy-work-modules]');
    await until(() => page.$('[data-easy-addons="modules"]'), 6000);
    await sleep(200);
    const orderKept = await page.$eval('[data-easy-addons-order]', item => item.value);
    const orderKeptRows = await moduleOrder();
    await page.select('[data-easy-addons-order]', '');
    await sleep(250);
    ok('the order chosen is remembered when the panel is opened again, and "기본" brings the app\'s order back', orderKept === 'name' && orderKeptRows === orderName && (await moduleOrder()) === orderApp
        && (await page.evaluate(() => localStorage.getItem('bangju.easy.addonOrder'))) === null, `${orderKept} / ${orderKeptRows}`);

    await press('[data-easy-addons-close]');
    await sleep(200);

    // --- 대화 화면: ☰ 메뉴 안에서
    await page.evaluate(() => [...document.querySelectorAll('button')].find(button => button.textContent.includes('새로운 대화 시작')).click());
    await until(() => page.$('[data-easy-chat] [data-easy-chat-menu]'), 20000);
    await sleep(600);
    const chatTop = await page.evaluate(() => { const box = document.querySelector('[data-easy-chat] [data-easy-top-actions]'); const rect = box.getBoundingClientRect(); return { side: box.dataset.easyTopActions, right: Math.round(rect.right), window: window.innerWidth }; });
    ok('in the chat the buttons of the top row are at the right end (as before)', chatTop.side === 'right' && chatTop.right > chatTop.window - 20, JSON.stringify(chatTop));
    // 방주의 윗줄 버튼은 글자 버튼 "채팅창 관리"다(세 줄 아이콘이 아니다: 입력창 옆에 RisuBard의 세 줄 버튼이 따로 있어 헷갈렸다).
    const menuButton = await page.$eval('[data-easy-chat] header [data-easy-chat-menu]', item => ({ words: item.textContent.trim(), icons: item.querySelectorAll('svg').length, wide: Math.round(item.getBoundingClientRect().width) }));
    await press('[data-easy-chat-menu]');
    await until(() => page.$('[data-easy-side]'), 6000);
    await sleep(350);
    const menuWords = await page.evaluate(() => ({ title: document.querySelector('[data-easy-chat-menu-title]')?.textContent.trim(), chats: [...document.querySelectorAll('[data-easy-chat-menu-list] button')].map(item => item.textContent.trim()).find(words => words.startsWith('대화 목록')) }));
    ok('the chat\'s top row has a button with the words "채팅창 관리" (no three-line icon), and the panel it opens has the same name; the line that leads to the chat\'s model says so', menuButton.words === '채팅창 관리' && menuButton.icons === 0 && menuButton.wide > 60
        && menuWords.title === '채팅창 관리' && menuWords.chats === '대화 목록 · 모델 · 채팅 설정', `${JSON.stringify(menuButton)} / ${JSON.stringify(menuWords)}`);
    const menuSide = await side();
    ok('the chat menu has no lines for 모듈 and 플러그인 any more (a plain menu again)', !(await page.$('[data-easy-menu-modules]')) && !(await page.$('[data-easy-menu-plugins]')) && !(await page.$('[data-easy-addons]')) && menuSide.width <= 330, JSON.stringify(menuSide));
    await page.keyboard.press('Escape');
    await sleep(250);
    await press('[data-easy-addons-handle]');
    await until(() => page.$('[data-easy-addons]'), 6000);
    await press('[data-easy-addons-tab="modules"]');
    await sleep(350);
    const inChat = await side();
    const chatWays = [await ways('m-style'), await ways('m-world')].join(' | ');
    ok('in the chat the handle opens the same panel, with the switches for this bot', inChat.side === 'right' && inChat.width > 380 && chatWays === '켜짐 · 이 봇 | 켜짐 · 전체' && !!(await page.$(`${row('m-style')} [data-easy-module-bot]`)) && !(await page.$('[data-easy-addons-back]')), `${JSON.stringify(inChat)} ${chatWays}`);
    await press('[data-easy-addons-close]');
    await sleep(250);
    await press('[data-easy-chat-menu]');
    await until(() => page.$('[data-easy-side]'), 6000);

    // --- 윗줄 버튼 자리: 왼쪽
    await page.evaluate(() => [...document.querySelectorAll('[data-easy-side] button')].find(button => button.textContent.includes('간편 모드 설정')).click());
    await until(() => page.$('[data-easy-top-buttons-choice="left"]'), 8000);
    const choiceBefore = await page.$$eval('[data-easy-top-buttons-choice]', list => list.map(item => item.textContent.trim() + (item.getAttribute('aria-pressed') === 'true' ? '*' : '')).join(' | '));
    await press('[data-easy-top-buttons-choice="left"]');
    await sleep(250);
    const choiceAfter = await page.$$eval('[data-easy-top-buttons-choice]', list => list.map(item => item.textContent.trim() + (item.getAttribute('aria-pressed') === 'true' ? '*' : '')).join(' | '));
    ok('the easy mode settings have "윗줄 버튼 자리" (오른쪽 at first), and 왼쪽 can be chosen', choiceBefore === '오른쪽* | 왼쪽' && choiceAfter === '오른쪽 | 왼쪽*', `${choiceBefore} -> ${choiceAfter}`);
    await page.evaluate(() => document.querySelector('[data-easy-sheet] header button[aria-label="닫기"]').click());
    await sleep(300);
    const chatLeft = await page.evaluate(() => {
        const header = document.querySelector('[data-easy-chat] header');
        const menu = header.querySelector('[data-easy-chat-menu]').getBoundingClientRect();
        const back = header.querySelector('button[aria-label="뒤로"]').getBoundingClientRect();
        const name = header.querySelector('p.font-semibold').getBoundingClientRect();
        const corner = document.elementFromPoint(window.innerWidth - 60, 28);
        return { back: Math.round(back.left), menu: Math.round(menu.left), name: Math.round(name.left), cornerIsButton: Boolean(corner && corner.closest('button')), side: header.querySelector('[data-easy-top-actions]').dataset.easyTopActions };
    });
    ok('with 왼쪽, the chat\'s save and menu buttons sit right after the back button, before the name; nothing to press is left in the top right corner', chatLeft.side === 'left' && chatLeft.back < chatLeft.menu && chatLeft.menu < 120 && chatLeft.menu < chatLeft.name && !chatLeft.cornerIsButton, JSON.stringify(chatLeft));
    await press('[data-easy-chat-menu]');
    await until(() => page.$('[data-easy-side]'), 6000);
    await sleep(350);
    const leftSide = await side();
    ok('the side panel comes out of the left too', leftSide.side === 'left' && leftSide.left === 0, JSON.stringify(leftSide));
    await page.keyboard.press('Escape');
    await sleep(200);
    const handleLeft = await handleBox();
    await press('[data-easy-addons-handle]');
    await until(() => page.$('[data-easy-addons]'), 6000);
    await sleep(350);
    const addonsLeft = await side();
    ok('the handle moves to the left edge too (at the height it was dragged to), and its panel slides out of the left', handleLeft.side === 'left' && handleLeft.left === 0 && Math.abs(handleLeft.middle - moved.middle) <= 3 && addonsLeft.side === 'left' && addonsLeft.left === 0, JSON.stringify({ handleLeft, addonsLeft }));
    await press('[data-easy-addons-close]');
    await sleep(200);

    // back to the work's page and the home
    await page.$eval('[data-easy-chat] header button[aria-label="뒤로"]', item => item.click());
    await until(() => page.$('[data-easy-detail]'), 8000);
    await sleep(300);
    const detailLeft = await page.evaluate(() => { const box = document.querySelector('[data-easy-detail] [data-easy-top-actions]'); const settings = box.querySelector('[data-easy-work-settings]').getBoundingClientRect(); const back = document.querySelector('[data-easy-detail] header button[aria-label="뒤로"]').getBoundingClientRect(); return { side: box.dataset.easyTopActions, settings: Math.round(settings.left), back: Math.round(back.left) }; });
    ok('on the work\'s page 작품 설정 sits right after the back button', detailLeft.side === 'left' && detailLeft.back < detailLeft.settings && detailLeft.settings < 120, JSON.stringify(detailLeft));
    ok('the app opens again', await open());
    await sleep(600);
    const homeLeft = await page.evaluate(() => { const box = document.querySelector('[data-easy-home] [data-easy-top-actions]'); const rect = box.getBoundingClientRect(); const title = document.querySelector('[data-easy-home] h1').getBoundingClientRect(); return { side: box.dataset.easyTopActions, left: Math.round(rect.left), right: Math.round(rect.right), title: Math.round(title.left), window: window.innerWidth, kept: JSON.parse(localStorage.getItem('risu-easy-mode:prefs:v1') || '{}').topButtons }; });
    ok('the choice is remembered, and on the home 작품 추가 and the settings button sit next to the title', homeLeft.kept === 'left' && homeLeft.side === 'left' && homeLeft.title < homeLeft.left && homeLeft.right < homeLeft.window / 2, JSON.stringify(homeLeft));
    ok('the new work made from the module is on the home', (await page.$$eval('[data-easy-work-card] p.font-semibold', list => list.map(item => item.textContent.trim()))).includes('세계관 모듈'));

    // --- 플러그인 보관함: 맡겼다가 그대로 돌려받기
    await press('[data-easy-addons-handle]');
    await until(() => page.$('[data-easy-addons]'), 6000);
    await press('[data-easy-addons-tab="plugins"]');
    await sleep(400);
    const keptToggle = () => page.$eval('[data-easy-addons-kept-toggle]', item => item.textContent.replace(/\s+/g, ' ').trim());
    const toggleBefore = await until(async () => ((await keptToggle()) === '보관함 0' ? '보관함 0' : ''), 8000);
    const original = (await db()).plugins.find(item => item.name === 'test-plugin-a');
    const spotA = await boxOf('[data-easy-plugin="test-plugin-a"]');
    await page.mouse.click(spotA.x, spotA.y);
    await sleep(150);
    const barWithArchive = await bulkText();
    await press('[data-easy-bulk="archive"]');
    const archiveAsk = await asked();
    await answerYes();
    const archived = await until(async () => { const now = await db(); return now.plugins.length === 1 && now.plugins[0].name === 'test-plugin-b' ? now : null; }, 20000);
    const keptOnServer = await api.get('/api/bangju/addons?kind=plugins');
    ok('"보관함으로" asks first; then the plugin leaves the app (saved on the server) and is kept in the archive, with its state', barWithArchive === '1개 고름 / 켜기 | 끄기 | 권한 | 보관함으로 | 폴더로 | 지우기' && archiveAsk.includes('플러그인 1개를 보관함으로 옮깁니다') && archiveAsk.includes('1개는 지금 켜져 있습니다')
        && !!archived && keptOnServer.json.items.length === 1 && keptOnServer.json.items[0].name === 'test-plugin-a' && keptOnServer.json.items[0].enabled === true, `${barWithArchive} / ${archiveAsk.replace(/\s+/g, ' ').slice(0, 120)} / ${keptOnServer.text.slice(0, 160)}`);
    const toggleAfter = await until(async () => ((await keptToggle()) === '보관함 1' ? '보관함 1' : ''), 8000);
    await press('[data-easy-addons-kept-toggle]');
    await sleep(300);
    const keptRows = await page.$$eval('[data-easy-kept]', list => list.map(item => item.querySelector('.font-semibold').textContent.trim() + ' / ' + item.querySelector('[data-easy-kept-facts]').textContent.replace(/\s+/g, ' ').trim()).join(' | '));
    ok('the panel counts what is kept, and its 보관함 lists the plugin with its API, version, the day it was kept, its size and that it was on', toggleBefore === '보관함 0' && toggleAfter === '보관함 1' && keptRows.startsWith('시험 플러그인 A / API V3.0 · v1.2.0 · 보관 ') && keptRows.includes('켜져 있던 것') && !(await page.$('[data-easy-plugin]')), keptRows);
    await press('[data-easy-kept-restore]');
    const restored = await until(async () => { const now = await db(); return now.plugins.length === 2 ? now : null; }, 20000);
    const backRecord = restored && restored.plugins.find(item => item.name === 'test-plugin-a');
    const keptAfter = await until(async () => { const list = await api.get('/api/bangju/addons?kind=plugins'); return list.json.items.length === 0 ? list : null; }, 10000);
    ok('"불러오기" puts the plugin back exactly as it was (code, settings, on, version, update address), and the archive lets go of it only after that', !!backRecord && JSON.stringify(backRecord) === JSON.stringify(original) && !!keptAfter, backRecord ? JSON.stringify(backRecord).slice(0, 200) + ' /// ' + JSON.stringify(original).slice(0, 200) : 'not back');
    await press('[data-easy-addons-kept-toggle]');
    await sleep(300);
    const usedAgain = await until(async () => { const text = await page.$eval('[data-easy-plugin="test-plugin-a"] [data-easy-plugin-use]', item => item.textContent.trim()).catch(() => ''); return text === '홈에서 씀' ? text : ''; }, 10000);
    ok('back in the app it runs again (its home button is there), and the other plugin was never touched', usedAgain === '홈에서 씀' && restored.plugins.find(item => item.name === 'test-plugin-b').enabled === false);
    await press('[data-easy-addons-close]');
    await sleep(250);

    // --- 좁은 창(폰): 옆에 설 자리가 없으면 화면 위에 덮이고, 바깥을 누르면 닫힌다
    await page.setViewport({ width: 600, height: 800, deviceScaleFactor: 1 });
    await sleep(300);
    await press('[data-easy-addons-handle]');
    await until(() => page.$('[data-easy-addons]'), 6000);
    await sleep(350);
    const narrow = await page.evaluate(() => { const shell = document.querySelector('[data-easy-shell]').getBoundingClientRect(); return { docked: Boolean(document.querySelector('[data-easy-side-docked]')), shell: Math.round(shell.width), window: window.innerWidth }; });
    await page.mouse.click(590, 400);   // (the panel is at the left now: the setting above)
    await sleep(300);
    ok('in a narrow window the panel lies over the screen instead (the screen keeps its width), and pressing outside it closes it', !narrow.docked && narrow.shell === narrow.window && !(await page.$('[data-easy-side]')), JSON.stringify(narrow));
    await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
    await sleep(300);

    // --- 지우기: 물어본 뒤에, 앱의 지우기 그대로
    await press('[data-easy-addons-handle]');
    await until(() => page.$('[data-easy-addons]'), 6000);
    await press('[data-easy-addons-tab="modules"]');
    await sleep(350);
    const madeId = await page.$$eval('[data-easy-module]', list => list.find(item => item.querySelector('.font-semibold').textContent.trim() === 'Bot 0001').dataset.easyModule);
    for (const id of [madeId, 'm-mcp']) { const spot = await boxAt(id); await page.mouse.click(spot.x, spot.y); await sleep(120); }
    await press('[data-easy-bulk="delete"]');
    const deleteAsk = await asked();
    await answerYes();
    const fewer = await until(async () => { const now = await db(); return now.modules.length === 2 ? now : null; }, 15000);
    ok('"지우기" first says how many and which, and that it cannot be undone', deleteAsk.includes('모듈 2개를 지웁니다') && deleteAsk.includes('"Bot 0001"') && deleteAsk.includes('"도구 모듈"') && deleteAsk.includes('되돌릴 수 없습니다'), deleteAsk.replace(/\s+/g, ' ').slice(0, 200));
    ok('the picked modules are deleted from the app (saved on the server), the others and what is on stay, and nothing is picked any more', !!fewer && fewer.modules.map(m => m.id).join() === 'm-world,m-style' && fewer.enabledModules.join() === 'm-world' && (await pickedKeys()) === '' && (await page.$$eval('[data-easy-module]', list => list.length)) === 2,
        fewer ? JSON.stringify(fewer.modules.map(m => m.id)) : 'not saved');
    // a delete that is answered with "no" deletes nothing
    const spotStyle = await boxAt('m-style');
    await page.mouse.click(spotStyle.x, spotStyle.y);
    await sleep(120);
    await press('[data-easy-bulk="delete"]');
    const tiedAsk = await asked();
    await page.evaluate(() => [...document.querySelectorAll('[role="alertdialog"] button, [role="dialog"] button')].find(button => /^(no|아니오|아니요)$/i.test(button.textContent.trim()))?.click());
    await sleep(600);
    ok('before a module tied to a bot is deleted the question says so; answering no deletes nothing', tiedAsk.includes('묶어 둔 작품이 1개') && (await db()).modules.length === 2 && (await pickedKeys()) === 'm-style', tiedAsk.replace(/\s+/g, ' ').slice(0, 200));
    await press('[data-easy-addons-unpick]');
    await press('[data-easy-addons-tab="plugins"]');
    await sleep(250);
    const spotPlugin = await boxOf('[data-easy-plugin="test-plugin-b"]');
    await page.mouse.click(spotPlugin.x, spotPlugin.y);
    await sleep(120);
    await press('[data-easy-bulk="delete"]');
    const pluginAsk = await asked();
    await answerYes();
    const onePlugin = await until(async () => { const now = await db(); return now.plugins.length === 1 ? now : null; }, 15000);
    ok('a picked plugin is deleted the same way (asked first); the other plugin stays on', pluginAsk.includes('플러그인 1개를 지웁니다') && !!onePlugin && onePlugin.plugins[0].name === 'test-plugin-a' && onePlugin.plugins[0].enabled === true && (await page.$$eval('[data-easy-plugin]', list => list.length)) === 1, pluginAsk.replace(/\s+/g, ' ').slice(0, 160));
    // a kept plugin can be thrown away for good (asked first)
    const spotLast = await boxOf('[data-easy-plugin="test-plugin-a"]');
    await page.mouse.click(spotLast.x, spotLast.y);
    await sleep(150);
    await press('[data-easy-bulk="archive"]');
    await asked();
    await answerYes();
    await until(async () => (await db()).plugins.length === 0, 20000);
    await until(async () => ((await keptToggle()) === '보관함 1' ? true : false), 8000);
    await press('[data-easy-addons-kept-toggle]');
    await sleep(300);
    await press('[data-easy-kept-purge]');
    const purgeAsk = await asked();
    await answerYes();
    const emptied = await until(async () => { const list = await api.get('/api/bangju/addons?kind=plugins'); return list.json.items.length === 0 ? list : null; }, 10000);
    ok('"영구 삭제" asks first and then the kept plugin is gone for good (not in the app, not in the archive)', purgeAsk.includes('영구히 지웁니다') && purgeAsk.includes('되돌릴 수 없습니다') && !!emptied && (await db()).plugins.length === 0 && (await until(async () => (await page.$$eval('[data-easy-kept]', list => list.length)) === 0, 6000)) === true, purgeAsk.replace(/\s+/g, ' ').slice(0, 120));
    await press('[data-easy-addons-close]');

    const last = await db();
    ok('at the end the app\'s values are what was chosen on the screen, and nothing else changed', last.enabledModules.join() === 'm-world' && last.plugins.length === 0 && (last.characters.find(c => c.name === 'Bot 0001').modules || []).join() === 'm-style' && last.modules.length === 2,
        JSON.stringify({ enabled: last.enabledModules, plugins: last.plugins.map(p => p.enabled), tied: last.characters.find(c => c.name === 'Bot 0001').modules, modules: last.modules.length }));
    ok('no script errors', errors.length === 0, errors.join(' | '));
    await browser.close();
    updates.close();
})().catch(e => { console.error('TEST CRASHED', e); process.exit(1); });
