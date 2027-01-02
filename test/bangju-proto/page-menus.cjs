'use strict';
// 보관함 화면의 버튼 정리, 실제 브라우저(처음 온 사람이 보는 그대로: 아무 설정 없이).
//   위쪽: 폴더·태그·정렬·옵션 네 버튼. 처음에는 다 접혀 있고, 누르면 그 항목이 펼쳐지고(한 번에 하나), 다시 누르면 접힌다.
//         버튼에 지금 고른 값이 적힌다. 펼쳐 둔 것은 브라우저에 기억된다. 봇을 끄는 동안에는 폴더 칸이 잠깐 펼쳐진다.
//   아래쪽: 고른 봇에 하는 일이 묶음(고치기, 더 보기)으로 모였다. 묶음 버튼을 누르면 위로 펼쳐지고, 안의 버튼을 누르거나
//         다른 곳을 누르거나 Esc를 누르면 접힌다. 쓸 수 있는 것이 하나뿐인 묶음은 그 버튼이 바로 보인다.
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
    // (the list is drawn anew when the server has read all the bots: once it has, nothing is redrawn under a press any more)
    await until(async () => (await tab.get('/api/bangju/archive/twins')).json?.pending === 0, 60000);
    const enter = async () => {
        const read = page.waitForResponse(answer => answer.url().includes('/api/bangju/archive/twins') && answer.ok(), { timeout: 60000 });
        await page.goto(`${base}/bangju/archive`, { waitUntil: 'domcontentloaded' });
        await page.type('#password', 'test1234');
        await page.click('#loginButton');
        await page.waitForFunction(() => document.querySelectorAll('#list .row, #list .tile').length > 0, { timeout: 30000 });
        await read;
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
        && (await seen('#sortChips .chip')) === 0 && (await seen('#panelTools .chip')) === 0 && (await seen('#viewTable')) === 1,
        `${await seen('.menu-button')} / ${await panels()} / ${await seen('#sortChips .chip')}`);
    ok('the buttons read 폴더, 태그, 정렬(with the sort in use and its direction), 옵션; the list opens sorted by name', (await label('menuFolder')) === '폴더' && (await label('menuTag')) === '태그' && (await label('menuSort')) === '정렬이름 ▲' && (await label('menuTools')) === '옵션'
        && (await names()) === 'Bot 0007,Bot 0008,Bot 0009,Bot 0010,Bot 0011,Bot 0012', [await label('menuFolder'), await label('menuTag'), await label('menuSort'), await label('menuTools'), await names()].join(' | '));
    await page.click('#menuSort');
    ok('pressing 정렬 unfolds the sort chips', (await panels()) === 'sort' && (await expanded()) === 'sort' && (await seen('#sortChips .chip')) >= 9, `${await panels()} / ${await seen('#sortChips .chip')}`);
    const sortChips = () => page.$$eval('#sortChips .chip', items => items.map(item => item.textContent + (item.classList.contains('on') ? '*' : '')).join(' | '));
    ok('the sorts come in the order they are used most, the one in use wears an arrow, and there is no separate button to flip', (await sortChips()) === '이름 ▲* | 폴더별 | Realm별 | 커뮤별 | 비슷한 것끼리 | 최근 대화 | 최근 추가 | 최근 수정 | 용량 | 토큰 | 에셋'
        && !(await page.$('#sortFlip')), await sortChips());
    await page.click('#sortChips .chip[data-sort="name"]');
    await sleep(300);
    ok('pressing the sort in use once more turns it upside down; the arrow and the button show it; the chips stay open', (await names()) === 'Bot 0012,Bot 0011,Bot 0010,Bot 0009,Bot 0008,Bot 0007' && (await label('menuSort')) === '정렬이름 ▼'
        && (await sortChips()).startsWith('이름 ▼* | ') && (await panels()) === 'sort', `${await names()} / ${await label('menuSort')}`);
    await page.click('#sortChips .chip[data-sort="name"]');
    await sleep(300);
    ok('and once more turns it back', (await names()) === 'Bot 0007,Bot 0008,Bot 0009,Bot 0010,Bot 0011,Bot 0012' && (await label('menuSort')) === '정렬이름 ▲', `${await names()} / ${await label('menuSort')}`);
    await page.click('#sortChips .chip[data-sort="size"]');
    await sleep(300);
    ok('another sort starts with its usual end first (size: the largest)', (await label('menuSort')) === '정렬용량 ▼' && (await sortChips()).includes('| 용량 ▼* |') && (await page.$eval('#sortChips .chip.on', chip => chip.title)).startsWith('지금 큰 것부터.'), await label('menuSort'));
    await page.click('#sortChips .chip[data-sort="size"]');
    await sleep(300);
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
    const optionRows = () => page.$$eval('#panelTools .opt-row', rows => rows.filter(row => row.getClientRects().length > 0).map(row => row.querySelector('.opt-label').textContent + ': ' + [...row.children].filter(item => !item.classList.contains('opt-label') && item.getClientRects().length > 0).map(item => (item.id || item.querySelector('[id]')?.id || '')).join(',')).join(' / '));
    ok('옵션 holds the tools in rows by kind; the four ways of filling in makers are behind one button', (await panels()) === 'tools'
        && (await optionRows()) === '고르기: selectAll,selectNone,topCount / 도구: fillChip,lookChip,catalogChip / 보기: showCovers' && (await seen('#moveTagChip')) === 0,
        `${await panels()} / ${await optionRows()}`);
    await page.click('#fillChip');
    await page.waitForFunction(() => document.getElementById('fillDialog').open, { timeout: 8000 });
    const ways = await page.$$eval('#fillList .fill-row', rows => rows.filter(row => row.getClientRects().length > 0).map(row => row.querySelector('button').id + ':' + (row.querySelector('.note').textContent.length > 10 ? '설명' : '')).join(','));
    ok('"만든 사람 채우기" opens a window with the ways that can be used now, each with a line of explanation', ways === 'moveTagChip:설명,nameFindChip:설명', ways);
    await page.click('#moveTagChip');
    await page.waitForFunction(() => document.getElementById('moveTagDialog').open, { timeout: 8000 });
    ok('choosing a way closes that window and opens the way\'s own', !(await page.$eval('#fillDialog', dialog => dialog.open)) && await page.$eval('#moveTagDialog', dialog => dialog.open));
    await page.$eval('#moveTagDialog', dialog => dialog.close());
    await sleep(300);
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
    // the table fits the window: its columns narrow as the window narrows, so nothing is cut off. Only when the window is narrower than
    // the table can get does a bar to slide it appear, and that bar floats just above the bottom bar. "칸 고르기" leaves columns out.
    const sheet = () => page.evaluate(() => {
        const wrap = document.querySelector('#list .sheet-wrap');
        const bar = document.getElementById('sheetBar');
        const edge = wrap.getBoundingClientRect().right;
        const heads = [...document.querySelectorAll('#list thead th[data-col]')].filter(cell => cell.getClientRects().length > 0);
        const row = document.querySelector('#list tr.row');
        const cells = [...row.children].filter(cell => cell.getClientRects().length > 0);
        const name = row.querySelector('td.title').getBoundingClientRect();
        const width = key => { const cell = heads.find(head => head.dataset.col === key); return cell ? Math.round(cell.getBoundingClientRect().width) : 0; };
        // cells whose words must be whole: numbers and dates (the others may wrap onto a second line)
        const whole = cells.filter(cell => ['tokens', 'assets', 'size', 'added', 'changed'].includes(cell.dataset.col)).every(cell => cell.scrollWidth <= cell.clientWidth + 1);
        const barBox = bar.getBoundingClientRect();
        return { wrap: wrap.clientWidth, table: wrap.scrollWidth, bar: bar.getClientRects().length > 0, heads: heads.map(cell => cell.dataset.col).join(','),
            inside: [...heads, ...cells].every(cell => cell.getBoundingClientRect().right <= edge + 1), whole, button: Boolean(row.querySelector('.zoom')) && row.querySelector('.zoom').getBoundingClientRect().right <= edge + 1,
            nameWidth: width('name'), aliasWidth: width('alias'), nameLeft: Math.round(name.left - wrap.getBoundingClientRect().left), scrolled: wrap.scrollLeft, window: innerWidth,
            gap: Math.round(document.querySelector('.dock').getBoundingClientRect().top - barBox.bottom), over: barBox.top < wrap.getBoundingClientRect().bottom - 20 };
    });
    const ALL = 'name,alias,realm,community,folder,tags,tokens,assets,size,chats,added,changed';
    await page.setViewport({ width: 1700, height: 900, deviceScaleFactor: 1 });
    await sleep(400);
    const wideSheet = await sheet();
    ok('on a wide window the table takes the whole width, every column is in sight, and there is nothing to slide', wideSheet.wrap > 1500 && wideSheet.table === wideSheet.wrap && !wideSheet.bar && wideSheet.inside
        && wideSheet.heads === ALL, JSON.stringify(wideSheet));
    await page.setViewport({ width: 1117, height: 900, deviceScaleFactor: 1 });
    await sleep(400);
    const smaller = await sheet();
    ok('on a smaller window (1117 wide) the columns narrow with it: every column and the button at the end are still inside the window, numbers and dates are whole, nothing to slide', smaller.table === smaller.wrap && !smaller.bar
        && smaller.inside && smaller.button && smaller.whole && smaller.heads === ALL && smaller.nameWidth < wideSheet.nameWidth && smaller.aliasWidth < wideSheet.aliasWidth, JSON.stringify(smaller));
    await page.click('#picSize button[data-size="m"]');
    await sleep(500);
    const middle = await sheet();
    ok('the same with middle-sized pictures', middle.table === middle.wrap && !middle.bar && middle.inside && middle.button && middle.whole, JSON.stringify(middle));
    // without pictures ("표지 보기" off) the picture column is gone and the others still line up under their headings
    await page.$eval('#showCovers', box => box.click());
    await sleep(600);
    const plain = await sheet();
    const lined = await page.evaluate(() => {
        const row = document.querySelector('#list tr.row');
        return [...document.querySelectorAll('#list thead th[data-col]')].filter(cell => cell.getClientRects().length > 0)
            .every(head => { const cell = row.querySelector(`td[data-col="${head.dataset.col}"]`); return cell && Math.abs(cell.getBoundingClientRect().left - head.getBoundingClientRect().left) < 1 && Math.abs(cell.getBoundingClientRect().width - head.getBoundingClientRect().width) < 1; })
            && !document.querySelector('#list td.pic').getClientRects().length;
    });
    ok('without pictures the picture column is gone, the table still fits, and every cell sits under its heading', plain.table === plain.wrap && !plain.bar && plain.inside && lined && plain.nameWidth > middle.nameWidth, `${JSON.stringify(plain)} lined ${lined}`);
    await page.$eval('#showCovers', box => box.click());
    await sleep(500);
    await page.click('#picSize button[data-size="s"]');
    await page.setViewport({ width: 950, height: 900, deviceScaleFactor: 1 });
    await sleep(500);
    const small = await sheet();
    ok('and still at 950 wide', small.table === small.wrap && !small.bar && small.inside && small.button && small.whole && small.heads === ALL, JSON.stringify(small));
    // narrower than the table can get: the columns stay at their narrowest and a bar to slide appears. With a list longer than the window
    // the bar is not at the far end of the table but floats just above the bottom bar.
    await page.setViewport({ width: 800, height: 640, deviceScaleFactor: 1 });
    await page.click('#picSize button[data-size="l"]');   // big pictures: tall rows, so the list is longer than the window
    await sleep(600);
    // (the head of the table near the top of the window, its end below the bottom bar)
    await page.evaluate(() => scrollTo(0, scrollY + document.getElementById('list').getBoundingClientRect().top - 80));
    await sleep(300);
    const narrow = await sheet();
    await page.evaluate(() => { const bar = document.getElementById('sheetBar'); bar.scrollLeft = 300; bar.dispatchEvent(new Event('scroll')); });
    await sleep(300);
    const slid = await sheet();
    ok('on a window narrower than the table can get, a bar to slide the table floats just above the bottom bar (over the table, not at its far end); sliding it moves the table, and the name stays at the left',
        narrow.table > narrow.wrap + 50 && narrow.bar && narrow.gap >= 0 && narrow.gap <= 12 && narrow.over && slid.scrolled > 50 && slid.nameLeft === 0, `${JSON.stringify(narrow)} → ${JSON.stringify(slid)}`);
    // the bottom bar changes its height (a bot is picked: buttons take the place of the hint): the bar to slide follows
    const dockBefore = await page.$eval('.dock', dock => dock.offsetHeight);
    await page.evaluate(() => document.querySelector('#list tr.row input[type=checkbox]').click());
    await sleep(500);
    await page.evaluate(() => scrollTo(0, scrollY + document.getElementById('list').getBoundingClientRect().top - 80));
    await sleep(300);
    const followed = await sheet();
    followed.dock = [dockBefore, await page.$eval('.dock', dock => dock.offsetHeight)];
    await page.$eval('#selectNone', button => button.click());
    await sleep(300);
    ok('when the bottom bar changes its height the sliding bar keeps just above it', followed.bar && followed.gap >= 0 && followed.gap <= 12, JSON.stringify(followed));
    await page.click('#picSize button[data-size="s"]');
    await page.setViewport({ width: 800, height: 900, deviceScaleFactor: 1 });
    await sleep(400);
    await page.click('#columnsButton');
    await page.click('#columnsMenu input[data-col="assets"]');
    await page.click('#columnsMenu input[data-col="added"]');
    await page.click('#columnsMenu input[data-col="chats"]');
    await sleep(300);
    const fewer = await sheet();
    ok('"칸 고르기" leaves the unticked columns out (the name cannot be left out), says how many, and the browser remembers; with fewer columns the table fits this narrow window again', fewer.heads === 'name,alias,realm,community,folder,tags,tokens,size,changed' && fewer.table < narrow.table && fewer.table === fewer.wrap && !fewer.bar
        && (await page.$eval('#columnsButton', button => button.textContent)) === '칸 고르기 · 3개 뺌' && !(await page.$('#columnsMenu input[data-col="name"]'))
        && await page.evaluate(() => localStorage.getItem('bangju.sheetHide')) === 'assets,added,chats', `${JSON.stringify(fewer)}`);
    await page.mouse.click(300, 600);
    await sleep(200);
    ok('pressing elsewhere closes the chooser', (await seen('#columnsMenu')) === 0);
    await page.click('#columnsButton');
    for (const key of ['assets', 'added', 'chats']) await page.click(`#columnsMenu input[data-col="${key}"]`);
    await page.keyboard.press('Escape');
    await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
    await sleep(300);
    await page.click('#viewCards');
    await sleep(400);
    ok('with cards the column chooser is away and the page is its usual width', (await seen('#columnsButton')) === 0 && await page.evaluate(() => document.querySelector('.page').getBoundingClientRect().width <= 1152));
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
    ok('the box that was open is open again the next time the page is opened, and so are the sort and its direction', (await panels()) === 'sort' && (await expanded()) === 'sort' && (await label('menuSort')) === '정렬용량 ▲'
        && await page.evaluate(() => localStorage.getItem('bangju.sort')) === 'size-', `${await panels()} / ${await label('menuSort')}`);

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
