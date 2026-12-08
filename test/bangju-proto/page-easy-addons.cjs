'use strict';
// 간편 모드의 옆 창(모듈 · 플러그인), 가장자리의 손잡이, 여러 개 고르기와 지우기, 봇에 모듈 묶기, 봇 ↔ 모듈 만들기, 윗줄 단추 자리
// — 실제 브라우저와 실제 앱(dist를 먼저 지어 둬야 한다).
//   · 손잡이: 화면 가장자리 가운데에 있고, 누르면 옆 창이 밀려 나오는지. 위아래로 끌면 옮겨지고(창은 안 열림) 자리를 기억하는지.
//     홈·작품 화면·대화 화면 모두에 있는지. 홈의 옵션과 대화 메뉴에는 이제 모듈·플러그인이 없는지
//   · 모듈 "전체" 스위치: 앱의 전체 켜짐 목록(enabledModules)이 바뀌고 서버에 저장되는지, 줄에 "켜짐 · 전체"가 적히는지
//   · 여러 개 고르기: 네모를 누르면 골라지고, Shift로 사이가 다 골라지고, 마우스로 누른 채 끌면 지나간 줄이 골라지는지(풀리는지).
//     아래 줄의 "전체 켜기/끄기", "이 봇에 묶기/풀기", 플러그인 "켜기/끄기"가 한꺼번에 되는지. "지우기"가 물어본 뒤 지우는지
//   · 검색, 켜진 것만, 줄을 펼치면 설명과 "작품으로 만들기"(MCP 모듈은 못 만든다고 나오는지)
//   · 플러그인 스위치: 앱의 켜짐 값(plugin.enabled)이 바뀌고 서버에 저장되는지
//   · "자세한 관리 열기": 앱의 원래 관리 화면이 열리는지
//   · 작품 화면: "모듈 묶기" → "이 봇" 스위치가 그 봇의 모듈 목록(character.modules)을 바꾸는지, 단추에 "묶인 모듈 N개"가 적히는지
//   · "모듈로 만들기": 물어본 뒤 모듈이 하나 늘고(설명·첫 메시지는 표시된 로어북 항목으로), 봇은 그대로인지
//   · "작품으로 만들기": 물어본 뒤 작품이 하나 늘고, 모듈은 그대로인지. 표시가 없는 모듈이면 설명·첫 메시지는 비어 있는지
//   · 간편 모드 설정의 "윗줄 단추 자리 → 왼쪽": 대화 화면·작품 화면·홈의 단추와 손잡이가 왼쪽으로 오고, 옆 창도 왼쪽에서 나오고, 기억되는지
// 사용: node page-easy-addons.cjs <base> <root>   (서버는 BANGJU_ARCHIVE_SETTLE=now, seed2 자료 12개)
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
    const plugin = (name, displayName) => ({ name, displayName, script: `//@name ${name}\n//@api 3.0\n`, arguments: {}, realArg: {}, version: '3.0', customLink: [], argMeta: {}, enabled: false, versionOfPlugin: '1.2.0' });
    const at = read.db.characters.findIndex(c => c.name === 'Bot 0001');
    const patched = await api.patchDb([
        { op: 'add', path: '/modules', value: modules },
        { op: 'add', path: '/plugins', value: [plugin('test-plugin-a', '시험 플러그인 A'), plugin('test-plugin-b', '')] },
        { op: 'add', path: '/enabledModules', value: [] },
        { op: 'add', path: `/characters/${at}/desc`, value: '숲에 사는 봇의 설명' },
        { op: 'add', path: `/characters/${at}/firstMessage`, value: '안녕, 여행자.' },
    ], serverHash(read.db));
    ok('modules, plugins and a described bot are put in for the test', patched.status === 200, `status ${patched.status} ${patched.text || ''}`);
    // (one signed-in reader for the whole test: signing in again and again is refused after a while)
    const db = async () => (await api.readDb()).db;

    const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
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
    ok('pressing the box of a row picks it: a bar appears with the count and what can be done (on the home: for every bot, and delete)', (await pickedKeys()) === 'm-world' && (await bulkText()) === '1개 고름 / 전체 켜기 | 전체 끄기 | 지우기', await bulkText());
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
    await flip('[data-easy-plugin="test-plugin-a"] [data-easy-plugin-switch]');
    const pluginsOn = await plugins();
    const savedPlugin = await until(async () => { const now = await db(); return now.plugins?.[0]?.enabled === true && now.plugins?.[1]?.enabled === false ? now : null; }, 15000);
    ok('the plugins are listed by their shown name (or their name), each with its state and version', pluginsBefore === '시험 플러그인 A:꺼짐 · v1.2.0 | test-plugin-b:꺼짐 · v1.2.0', pluginsBefore);
    ok('a plugin\'s switch turns it on: the row says so and the app\'s own value is saved on the server (the other plugin is untouched)', pluginsOn.startsWith('시험 플러그인 A:켜짐') && pluginsOn.includes('test-plugin-b:꺼짐') && !!savedPlugin, `${pluginsOn} / ${savedPlugin ? 'saved' : 'not saved'}`);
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
    ok('picked plugins are switched off and on in one go', pluginBar === '2개 고름 / 켜기 | 끄기 | 지우기' && !!bothOff && !!bothOn && !!backToOne, pluginBar);
    await press('[data-easy-addons-manage]');
    const manage = await until(async () => !(await page.$('[data-easy-shell]')) && !!(await page.$('.settings-page')), 10000);
    ok('"자세한 관리 열기" goes to the app\'s own management screen', manage === true);
    ok('the app opens again (back on the easy home)', await open());
    await sleep(600);

    // --- 작품 화면: 이 봇에 묶기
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
    ok('on a work\'s page the handle\'s panel is about that bot: the picked modules are tied to it, or untied, in one go', botBar === '2개 고름 / 전체 켜기 | 전체 끄기 | 이 봇에 묶기 | 이 봇에서 풀기 | 지우기' && !!tiedMany && !!untiedMany, botBar);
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
    await press('[data-easy-addons-close]');
    await sleep(200);

    // --- 대화 화면: ☰ 메뉴 안에서
    await page.evaluate(() => [...document.querySelectorAll('button')].find(button => button.textContent.includes('새로운 대화 시작')).click());
    await until(() => page.$('[data-easy-chat] [data-easy-chat-menu]'), 20000);
    await sleep(600);
    const chatTop = await page.evaluate(() => { const box = document.querySelector('[data-easy-chat] [data-easy-top-actions]'); const rect = box.getBoundingClientRect(); return { side: box.dataset.easyTopActions, right: Math.round(rect.right), window: window.innerWidth }; });
    ok('in the chat the buttons of the top row are at the right end (as before)', chatTop.side === 'right' && chatTop.right > chatTop.window - 20, JSON.stringify(chatTop));
    await press('[data-easy-chat-menu]');
    await until(() => page.$('[data-easy-side]'), 6000);
    await sleep(350);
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

    // --- 윗줄 단추 자리: 왼쪽
    await page.evaluate(() => [...document.querySelectorAll('[data-easy-side] button')].find(button => button.textContent.includes('간편 모드 설정')).click());
    await until(() => page.$('[data-easy-top-buttons-choice="left"]'), 8000);
    const choiceBefore = await page.$$eval('[data-easy-top-buttons-choice]', list => list.map(item => item.textContent.trim() + (item.getAttribute('aria-pressed') === 'true' ? '*' : '')).join(' | '));
    await press('[data-easy-top-buttons-choice="left"]');
    await sleep(250);
    const choiceAfter = await page.$$eval('[data-easy-top-buttons-choice]', list => list.map(item => item.textContent.trim() + (item.getAttribute('aria-pressed') === 'true' ? '*' : '')).join(' | '));
    ok('the easy mode settings have "윗줄 단추 자리" (오른쪽 at first), and 왼쪽 can be chosen', choiceBefore === '오른쪽* | 왼쪽' && choiceAfter === '오른쪽 | 왼쪽*', `${choiceBefore} -> ${choiceAfter}`);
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
    await press('[data-easy-addons-close]');

    const last = await db();
    ok('at the end the app\'s values are what was chosen on the screen, and nothing else changed', last.enabledModules.join() === 'm-world' && last.plugins.map(p => p.enabled).join() === 'true' && (last.characters.find(c => c.name === 'Bot 0001').modules || []).join() === 'm-style' && last.modules.length === 2,
        JSON.stringify({ enabled: last.enabledModules, plugins: last.plugins.map(p => p.enabled), tied: last.characters.find(c => c.name === 'Bot 0001').modules, modules: last.modules.length }));
    ok('no script errors', errors.length === 0, errors.join(' | '));
    await browser.close();
})().catch(e => { console.error('TEST CRASHED', e); process.exit(1); });
