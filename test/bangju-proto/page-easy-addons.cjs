'use strict';
// 간편 모드의 옆 창(모듈 · 플러그인), 봇에 모듈 묶기, 봇 ↔ 모듈 만들기, 윗줄 단추 자리 — 실제 브라우저와 실제 앱(dist를 먼저 지어 둬야 한다).
//   · 홈의 옵션 → 모듈·플러그인: 설정 화면으로 넘어가지 않고 옆 창이 열리는지. 홈에서는 "전체" 스위치만 있는지
//   · 모듈 "전체" 스위치: 앱의 전체 켜짐 목록(enabledModules)이 바뀌고 서버에 저장되는지, 줄에 "켜짐 · 전체"가 적히는지
//   · 검색, 켜진 것만, 줄을 펼치면 설명과 "작품으로 만들기"(MCP 모듈은 못 만든다고 나오는지)
//   · 플러그인 스위치: 앱의 켜짐 값(plugin.enabled)이 바뀌고 서버에 저장되는지
//   · "자세한 관리 열기": 앱의 원래 관리 화면이 열리는지
//   · 작품 화면: "모듈 묶기" → "이 봇" 스위치가 그 봇의 모듈 목록(character.modules)을 바꾸는지, 단추에 "묶인 모듈 N개"가 적히는지
//   · "모듈로 만들기": 물어본 뒤 모듈이 하나 늘고(설명·첫 메시지는 표시된 로어북 항목으로), 봇은 그대로인지
//   · "작품으로 만들기": 물어본 뒤 작품이 하나 늘고, 모듈은 그대로인지. 표시가 없는 모듈이면 설명·첫 메시지는 비어 있는지
//   · 대화 화면의 ☰ 메뉴: 모듈·플러그인 줄이 있고, 누르면 같은 옆 창이 목록으로 바뀌고(넓어지고), 돌아가기가 되는지
//   · 간편 모드 설정의 "윗줄 단추 자리 → 왼쪽": 대화 화면·작품 화면·홈의 단추가 왼쪽으로 오고, 옆 창도 왼쪽에서 나오고, 기억되는지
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

    // --- 홈: 옵션 → 모듈
    await press('[data-easy-menu="tools"]');
    await sleep(250);
    await press('[data-easy-home-modules]');
    await until(() => page.$('[data-easy-addons="modules"]'), 6000);
    const homeSide = await side();
    const tabs = await page.$$eval('[data-easy-addons-tab]', list => list.map(item => item.textContent.trim() + (item.getAttribute('aria-selected') === 'true' ? '*' : '')).join(' | '));
    ok('"모듈" in the options opens a side panel on the right; the easy home stays (no settings screen)', !!homeSide && homeSide.side === 'right' && homeSide.right === homeSide.window && homeSide.width > 380 && !!(await page.$('[data-easy-shell]')) && !(await page.$('.settings-page')), JSON.stringify(homeSide));
    ok('the panel has two tabs with their counts', tabs === '모듈 3* | 플러그인 2', tabs);
    const homeRows = await page.$$eval('[data-easy-module]', list => list.map(item => item.querySelector('.font-semibold').textContent.trim() + ':' + item.querySelector('[data-easy-module-ways]').textContent.trim() + ':' + (item.querySelector('[data-easy-module-bot]') ? 'bot' : 'nobot')).join(' | '));
    ok('on the home every module has only the "전체" switch (no bot is chosen), and all are off', homeRows === '세계관 모듈:꺼짐:nobot | 문체 모듈:꺼짐:nobot | 도구 모듈:꺼짐:nobot'
        && (await page.$eval('[data-easy-addons-note]', item => item.textContent)).includes('봇 하나에만 켜려면'), homeRows);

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
    ok('Esc closes the side panel', !(await page.$('[data-easy-side]')));
    await press('[data-easy-home-plugins]');
    await until(() => page.$('[data-easy-addons="plugins"]'), 6000);
    ok('"플러그인" in the options opens the same panel on the plugin tab', (await page.$$eval('[data-easy-addons-tab]', list => list.find(item => item.getAttribute('aria-selected') === 'true').dataset.easyAddonsTab)) === 'plugins');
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
    await until(() => page.$('[data-easy-menu-modules]'), 6000);
    const menuSide = await side();
    const menuLines = await page.evaluate(() => ['modules', 'plugins'].map(name => document.querySelector(`[data-easy-menu-${name}]`).textContent.replace(/\s+/g, ' ').trim()).join(' | '));
    ok('the chat menu has the lines 모듈 and 플러그인, each with how many are on', menuLines === '모듈2개 켬 | 플러그인1개 켬' && menuSide.width <= 330, `${menuLines} ${JSON.stringify(menuSide)}`);
    await press('[data-easy-menu-modules]');
    await until(() => page.$('[data-easy-addons="modules"]'), 6000);
    const inMenu = await side();
    const chatWays = [await ways('m-style'), await ways('m-world')].join(' | ');
    ok('pressing 모듈 turns the same side panel into the list (wider), with the switches for this bot', inMenu.side === 'right' && inMenu.width > 380 && !!(await page.$('[data-easy-addons-back]')) && chatWays === '켜짐 · 이 봇 | 켜짐 · 전체' && !!(await page.$(`${row('m-style')} [data-easy-module-bot]`)), `${JSON.stringify(inMenu)} ${chatWays}`);
    await press('[data-easy-addons-back]');
    await sleep(250);
    ok('the arrow goes back to the menu', !!(await page.$('[data-easy-menu-modules]')) && !(await page.$('[data-easy-addons]')) && (await side()).width <= 330);
    await press('[data-easy-menu-plugins]');
    await until(() => page.$('[data-easy-addons="plugins"]'), 6000);
    ok('pressing 플러그인 opens the list on the plugin tab', (await page.$$eval('[data-easy-plugin]', list => list.length)) === 2);
    await press('[data-easy-addons-close]');
    await sleep(250);
    ok('closing the list closes the side panel, and the menu starts from its first page next time', !(await page.$('[data-easy-side]')));
    await press('[data-easy-chat-menu]');
    await until(() => page.$('[data-easy-menu-modules]'), 6000);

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
    await until(() => page.$('[data-easy-menu-modules]'), 6000);
    const leftSide = await side();
    ok('the side panel comes out of the left too', leftSide.side === 'left' && leftSide.left === 0, JSON.stringify(leftSide));
    await page.keyboard.press('Escape');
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

    const last = await db();
    ok('at the end the app\'s values are what was chosen on the screen, and nothing else changed', last.enabledModules.join() === 'm-world' && last.plugins.map(p => p.enabled).join() === 'true,false' && (last.characters.find(c => c.name === 'Bot 0001').modules || []).join() === 'm-style' && last.modules.length === 4,
        JSON.stringify({ enabled: last.enabledModules, plugins: last.plugins.map(p => p.enabled), tied: last.characters.find(c => c.name === 'Bot 0001').modules, modules: last.modules.length }));
    ok('no script errors', errors.length === 0, errors.join(' | '));
    await browser.close();
})().catch(e => { console.error('TEST CRASHED', e); process.exit(1); });
