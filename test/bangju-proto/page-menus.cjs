'use strict';
// 보관함 화면의 단추 정리, 실제 브라우저(처음 온 사람이 보는 그대로: 아무 설정 없이).
//   위쪽: 폴더·태그·정렬·옵션 네 단추. 처음에는 다 접혀 있고, 누르면 그 항목이 펼쳐지고(한 번에 하나), 다시 누르면 접힌다.
//         단추에 지금 고른 값이 적힌다. 펼쳐 둔 것은 브라우저에 기억된다. 봇을 끄는 동안에는 폴더 칸이 잠깐 펼쳐진다.
//   아래쪽: 고른 봇에 하는 일이 묶음(고치기, 더 보기)으로 모였다. 묶음 단추를 누르면 위로 펼쳐지고, 안의 단추를 누르거나
//         다른 곳을 누르거나 Esc를 누르면 접힌다. 쓸 수 있는 것이 하나뿐인 묶음은 그 단추가 바로 보인다.
// (다른 화면 시험들은 'bangju.panel' = 'all'로 예전처럼 다 펼쳐 놓고 본다. 접힌 화면의 동작은 여기서 본다.)
// 사용: node page-menus.cjs <base>   (서버는 BANGJU_ARCHIVE_SETTLE=now, seed2 자료 12개)
const puppeteer = require('puppeteer-core');
const { client, serverHash } = require('./h.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (check, ms = 15000) => { const end = Date.now() + ms; for (;;) { const got = await check(); if (got) return got; if (Date.now() > end) return got; await sleep(150); } };

(async () => {
    let tab = await client(base).login();
    // some bots get tags, so there are tag chips
    const read = await tab.readDb();
    const at = name => read.db.characters.findIndex(c => c.name === name);
    await tab.patchDb(['Bot 0001', 'Bot 0002', 'Bot 0003'].map((name, index) => ({ op: 'add', path: `/characters/${at(name)}/tags`, value: index < 2 ? ['판타지', '완결'] : ['판타지'] })), serverHash(read.db));
    // (the server writes a changed bot to its file a few seconds later; the list reads the files)
    let list = await until(async () => { const got = (await tab.get('/api/bangju/archive')).json; return got.active.filter(c => (c.tags || []).includes('판타지')).length === 3 ? got : null; }, 30000);
    const byName = name => list.active.find(c => c.name === name).id;
    await tab.post('/api/bangju/archive/move', { ids: ['Bot 0001', 'Bot 0002', 'Bot 0003', 'Bot 0004', 'Bot 0005', 'Bot 0006'].map(byName), direction: 'archive' });
    tab = await client(base).login();
    list = (await tab.get('/api/bangju/archive')).json;
    // one kept bot goes to the bin, so the bin has something
    await tab.post('/api/bangju/archive/trash', { ids: [list.archived.find(c => c.name === 'Bot 0006').id] });

    // A desk screen: the test browser is told that it has a mouse (dragging is offered only then).
    const MOUSE = '--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4';
    const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', MOUSE] });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    page.on('dialog', dialog => dialog.accept());
    // only the folder tiles are switched off (so the folders are chips, the plain list): the buttons are as a newcomer finds them
    await page.evaluateOnNewDocument(() => { try { if (!localStorage.getItem('bangju.folderView')) localStorage.setItem('bangju.folderView', '0'); } catch {} });
    await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
    const enter = async () => {
        await page.goto(`${base}/bangju/archive`, { waitUntil: 'domcontentloaded' });
        await page.type('#password', 'test1234');
        await page.click('#loginButton');
        await page.waitForFunction(() => document.querySelectorAll('#list .row, #list .tile').length > 0, { timeout: 15000 });
        await sleep(300);
    };
    await enter();
    // what a person can see: the element is laid out and not hidden by a closed parent
    const seen = selector => page.$$eval(selector, items => items.filter(item => item.getClientRects().length > 0 && getComputedStyle(item).visibility !== 'hidden').length);
    const panels = () => page.$$eval('.panel[data-panel]', items => items.filter(item => item.getClientRects().length > 0).map(item => item.dataset.panel).join(','));
    const expanded = () => page.$$eval('.menu-button', items => items.filter(item => item.getAttribute('aria-expanded') === 'true').map(item => item.dataset.panel).join(','));
    const label = id => page.$eval(`#${id}`, item => item.textContent.replace(/\s+/g, ' ').trim());
    const names = () => page.$$eval('#list .row .name', items => items.map(item => item.textContent).join(','));
    const dock = () => page.$$eval('.dock .inner button', items => items.filter(item => item.getClientRects().length > 0 && !item.closest('.top')).map(item => item.textContent.trim() + (item.disabled ? '(잠김)' : '')).join(' | '));
    const pickedCount = () => page.$$eval('#list .row.picked', items => items.length);
    const pick = name => page.evaluate(wanted => { const row = [...document.querySelectorAll('#list .row')].find(one => one.querySelector('.name').textContent === wanted); row.querySelector('input[type=checkbox]').click(); }, name);
    const groupOpen = id => page.$eval(`#${id} .group-menu`, menu => menu.getClientRects().length > 0 && !menu.classList.contains('hidden'));

    // --- the four buttons
    ok('at first the four buttons are there and nothing is unfolded: no folder, tag, sort or option chips in sight', (await seen('.menu-button')) === 4 && (await panels()) === '' && (await expanded()) === ''
        && (await seen('#sortChips .chip')) === 0 && (await seen('.chips-row.tools .chip')) === 0 && (await seen('#viewTable')) === 1,
        `${await seen('.menu-button')} / ${await panels()} / ${await seen('#sortChips .chip')}`);
    ok('the buttons read 폴더, 태그, 정렬(with the sort in use), 옵션', (await label('menuFolder')) === '폴더' && (await label('menuTag')) === '태그' && (await label('menuSort')) === '정렬용량' && (await label('menuTools')) === '옵션',
        [await label('menuFolder'), await label('menuTag'), await label('menuSort'), await label('menuTools')].join(' | '));
    await page.click('#menuSort');
    ok('pressing 정렬 unfolds the sort chips', (await panels()) === 'sort' && (await expanded()) === 'sort' && (await seen('#sortChips .chip')) >= 9, `${await panels()} / ${await seen('#sortChips .chip')}`);
    await page.click('#sortChips .chip[data-sort="name"]');
    await sleep(300);
    ok('choosing a sort sorts the list, shows on the button, and leaves the chips open', (await names()) === 'Bot 0007,Bot 0008,Bot 0009,Bot 0010,Bot 0011,Bot 0012' && (await label('menuSort')) === '정렬이름' && (await panels()) === 'sort',
        `${await names()} / ${await label('menuSort')}`);
    await page.click('#tabArchived');
    await sleep(400);
    await page.click('#menuFolder');
    ok('pressing another button folds the first and unfolds its own (one at a time)', (await panels()) === 'folder' && (await expanded()) === 'folder' && (await seen('#sortChips .chip')) === 0 && (await seen('#folderChips .chip')) >= 2,
        `${await panels()} / ${await seen('#folderChips .chip')}`);
    await page.click('#folderChips .chip[data-folder=""]');
    await sleep(300);
    ok('choosing a folder shows its name on the button', (await label('menuFolder')) === '폴더폴더 없음', await label('menuFolder'));
    await page.click('#folderChips .chip[data-folder="*"]');
    await sleep(300);
    await page.click('#menuFolder');
    ok('pressing the open button again folds it; "전체" is not written on the button', (await panels()) === '' && (await expanded()) === '' && (await label('menuFolder')) === '폴더', `${await panels()} / ${await label('menuFolder')}`);
    await page.click('#menuTag');
    const firstTag = await page.$eval('#tagChips .chip[data-tag]', chip => chip.dataset.tag);
    await page.click('#tagChips .chip[data-tag]');
    await sleep(300);
    const filtered = await page.$$eval('#list .row', items => items.length);
    await page.click('#menuTag');
    ok('a chosen tag stays on the button after its chips are folded away', firstTag === '판타지' && (await label('menuTag')) === '태그#판타지' && (await panels()) === '' && filtered === 3 && filtered === (await page.$$eval('#list .row', items => items.length)),
        `${await label('menuTag')} / ${filtered}`);
    await page.click('#menuTag');
    await page.click(`#tagChips .chip[data-tag="${firstTag}"]`);
    await sleep(300);
    // the options: the tools are inside
    await page.click('#menuTools');
    ok('옵션 holds the tools: filling in makers, picking, finding by picture, the list to save', (await panels()) === 'tools' && (await seen('#moveTagChip')) === 1 && (await seen('#selectAll')) === 1 && (await seen('#lookChip')) === 1 && (await seen('#catalogChip')) === 1 && (await seen('#showCovers')) === 1,
        `${await panels()} / ${await seen('#moveTagChip')}${await seen('#selectAll')}${await seen('#lookChip')}${await seen('#catalogChip')}`);
    await page.click('#selectAll');
    await sleep(300);
    ok('a tool pressed there works (찾은 것 모두 고르기)', (await pickedCount()) === 5, String(await pickedCount()));
    // pressing the empty part of the unfolded box is not pressing empty ground: the picks stay
    const box = await (await page.$('#panelTools')).boundingBox();
    await page.mouse.click(box.x + box.width - 6, box.y + box.height - 4);
    await sleep(200);
    ok('pressing the empty part of an unfolded box lets nothing go', (await pickedCount()) === 5, String(await pickedCount()));

    // --- the bar at the bottom (kept bots, five picked)
    ok('kept bots: 고치기 is a group, the rest are plain buttons', (await dock()) === '고치기 ▾ | 비슷한 봇 찾기 | 휴지통으로 | 고른 것 불러오기', await dock());
    await page.click('#groupEdit .group-button');
    ok('pressing 고치기 unfolds its buttons above it', (await groupOpen('groupEdit')) && (await dock()) === '고치기 ▾ | 태그 고치기 | 만든 사람 | 폴더 바꾸기 | 비슷한 봇 찾기 | 휴지통으로 | 고른 것 불러오기', await dock());
    await page.keyboard.press('Escape');
    await sleep(200);
    ok('Esc folds the group and lets the picks be', !(await groupOpen('groupEdit')) && (await pickedCount()) === 5, `${await groupOpen('groupEdit')} ${await pickedCount()}`);
    await page.click('#groupEdit .group-button');
    await page.mouse.click(640, 520);
    await sleep(200);
    ok('pressing somewhere else only folds the group: the picks stay, nothing else is pressed', !(await groupOpen('groupEdit')) && (await pickedCount()) === 5, `${await groupOpen('groupEdit')} ${await pickedCount()}`);
    // and the next press works as usual
    await sleep(800);
    await page.click('#groupEdit .group-button');
    await page.click('#tagsButton');
    await page.waitForFunction(() => document.getElementById('tagsDialog').open, { timeout: 8000 });
    ok('a button in the group does its work, and the group folds', !(await groupOpen('groupEdit')) && await page.$eval('#tagsDialog', dialog => dialog.open));
    await page.$eval('#tagsDialog', dialog => dialog.close());
    await sleep(300);
    // the table adds 이름 번역 to the group
    await page.click('#viewTable');
    await sleep(500);
    await page.click('#groupEdit .group-button');
    ok('in the table, 고치기 also holds 이름 번역', (await dock()).startsWith('고치기 ▾ | 태그 고치기 | 만든 사람 | 폴더 바꾸기 | 이름 번역 | '), await dock());
    await page.keyboard.press('Escape');
    await page.click('#viewCards');
    await sleep(400);
    await page.$eval('#selectNone', button => button.click());
    await sleep(200);
    ok('with nothing picked the buttons wait', (await dock()) === '고치기 ▾(잠김) | 비슷한 봇 찾기(잠김) | 휴지통으로(잠김) | 고른 것 불러오기(잠김)', await dock());

    // --- bots in use: one thing to change (so no group), two things under 더 보기
    await page.click('#tabActive');
    await sleep(400);
    await pick('Bot 0007');
    ok('bots in use: 폴더 바꾸기 stands alone, 더 보기 is a group', (await dock()) === '폴더 바꾸기 | 더 보기 ▾ | 고른 것 보관하기', await dock());
    await page.click('#groupMore .group-button');
    ok('더 보기 holds 비슷한 봇 찾기 and 고른 것만 남기기', (await dock()) === '폴더 바꾸기 | 더 보기 ▾ | 비슷한 봇 찾기 | 고른 것만 남기기 | 고른 것 보관하기', await dock());
    await page.keyboard.press('Escape');
    await sleep(200);
    // --- dragging a bot: the folders must be there to drop on
    await page.click('#tabArchived');
    await sleep(400);
    const before = await panels();
    await page.evaluate(() => { const row = document.querySelector('#list .row'); row.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: new DataTransfer() })); });
    await sleep(200);
    const during = await panels();
    await page.evaluate(() => { const row = document.querySelector('#list .row'); row.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: new DataTransfer() })); });
    await sleep(200);
    ok('while a bot is dragged the folder chips are unfolded to drop on, and afterwards the box is as it was', before === 'tools' && during === 'folder' && (await panels()) === 'tools', `${before} → ${during} → ${await panels()}`);

    // --- the bin
    await page.$eval('#tabTrash', button => button.click());
    await page.waitForFunction(() => document.querySelectorAll('#list .row').length === 1, { timeout: 8000 });
    await page.evaluate(() => document.querySelector('#list .row').click());
    await sleep(300);
    ok('the bin: only what can be done there', (await dock()) === '완전히 지우기 | 되살리기', await dock());
    ok('in the bin 옵션 holds "휴지통 비우기", and 폴더 says there are no folders', (await seen('#emptyTrash')) === 1 && await (async () => { await page.click('#menuFolder'); return (await label('folderPanelNote')) === '휴지통에는 폴더가 없습니다.'; })(), await label('folderPanelNote'));

    // --- what was unfolded is remembered by the browser
    await page.click('#menuSort');
    await enter();
    ok('the box that was open is open again the next time the page is opened', (await panels()) === 'sort' && (await expanded()) === 'sort' && (await label('menuSort')) === '정렬용량', `${await panels()} / ${await label('menuSort')}`);

    // --- a phone: the bar at the bottom stays low
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    await page.$eval('#tabArchived', button => button.click());
    await sleep(500);
    await page.evaluate(() => document.querySelector('#list .row').click());
    await sleep(300);
    const low = await page.evaluate(() => ({ dock: Math.round(document.querySelector('.dock').getBoundingClientRect().height), bar: Math.round(document.getElementById('menuBar').getBoundingClientRect().height), wide: document.documentElement.scrollWidth <= innerWidth + 1 }));
    ok('on a phone the bar at the bottom is low, the four buttons fit, and nothing sticks out sideways', low.dock <= 170 && low.bar <= 96 && low.wide, JSON.stringify(low));
    ok('no script errors', errors.length === 0, errors.join(' | '));
    await browser.close();
})().catch(e => { console.error('TEST CRASHED', e); process.exit(1); });
