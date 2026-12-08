'use strict';
// 보관함 표: 칸 폭을 손으로 바꾸기, 그리고 표 보기에서 맨 위 줄의 폭. 실제 브라우저.
//   머리칸의 오른쪽 경계(손잡이)를 잡고 끌면 그 칸의 폭이 바뀐다. 다른 칸은 남은 폭을 나눠 갖고, 표는 창 안에 그대로 들어온다.
//   끌어 놓은 폭은 이 브라우저에 기억된다(다시 열어도 그대로). 경계를 두 번 누르면 그 칸은 자동 폭으로 돌아간다.
//   합이 창보다 넓어지면 칸이 찌그러지지 않고 표가 창보다 넓어진다(옆으로 미는 막대가 나온다).
//   "칸 고르기"에 "너비 모두 처음으로"가 생긴다(손으로 정한 칸이 있을 때만).
//   손잡이를 끌거나 눌러도 정렬은 바뀌지 않는다.
//   표 보기에서는 맨 위 줄(제목·검색)과 아래 작업 줄도 목록과 같은 폭을 쓴다. 카드·목록 보기에서는 예전처럼 가운데에 모인다.
// 사용: node page-colwidth.cjs <base>   (서버는 BANGJU_ARCHIVE_SETTLE=now, seed2 자료 12개)
const puppeteer = require('puppeteer-core');
const { client } = require('./h.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
    let tab = await client(base).login();
    let list = (await tab.get('/api/bangju/archive')).json;
    await tab.post('/api/bangju/archive/move', { ids: list.active.slice(0, 8).map(c => c.id), direction: 'archive' });

    const MOUSE = '--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4';
    const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', MOUSE] });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    await page.evaluateOnNewDocument(() => { try { if (!localStorage.getItem('bangju.folderView')) localStorage.setItem('bangju.folderView', '0'); if (!localStorage.getItem('bangju.panel')) localStorage.setItem('bangju.panel', 'all'); } catch {} });
    await page.setViewport({ width: 1500, height: 1150, deviceScaleFactor: 1 });
    const open = async () => {
        await page.goto(`${base}/bangju/archive`, { waitUntil: 'domcontentloaded' });
        if (await page.$eval('#password', box => box.getClientRects().length > 0).catch(() => false)) { await page.type('#password', 'test1234'); await page.click('#loginButton'); }
        await page.waitForFunction(() => document.querySelectorAll('#list .row, #list .tile').length > 0, { timeout: 15000 });
        await page.$eval('#tabArchived', button => button.click());
        await sleep(400);
        await page.$eval('#viewTable', button => button.click());
        await page.waitForFunction(() => document.querySelector('#list tr.row') && document.querySelector('#list colgroup col'), { timeout: 8000 });
        await sleep(300);
    };
    const shape = () => page.evaluate(() => {
        const wrap = document.querySelector('#list .sheet-wrap');
        const cols = {};
        for (const col of document.querySelectorAll('#list colgroup col')) cols[col.dataset.for] = parseFloat(col.style.width);
        const shown = {};
        for (const cell of document.querySelectorAll('#list thead th[data-col]')) if (cell.getClientRects().length) shown[cell.dataset.col] = Math.round(cell.getBoundingClientRect().width);
        return { room: wrap.clientWidth, table: wrap.scrollWidth, cols, shown, bar: !document.getElementById('sheetBar').classList.contains('hidden'),
            set: [...document.querySelectorAll('#list thead th.set')].filter(cell => cell.getClientRects().length).map(cell => cell.dataset.col), sort: document.getElementById('sort').value,
            kept: localStorage.getItem('bangju.sheetWidths') };
    });
    const gripAt = key => page.evaluate(name => { const box = document.querySelector('#list thead .grip[data-grip="' + name + '"]').getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2 }; }, key);
    const drag = async (key, by) => {
        const from = await gripAt(key);
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        for (let step = 1; step <= 6; step++) await page.mouse.move(from.x + by * step / 6, from.y + 2);
        const during = await shape();
        await page.mouse.up();
        await sleep(150);
        return during;
    };

    await open();
    const first = await shape();
    ok('at first no width is set by hand, and the table fills the window exactly', first.set.length === 0 && first.kept === null && first.table === first.room && !first.bar, JSON.stringify({ room: first.room, table: first.table, kept: first.kept }));
    ok('every text column has a grip on its right edge', await page.evaluate(() => [...document.querySelectorAll('#list thead th[data-col]')].every(cell => cell.querySelector('.grip'))) && await page.evaluate(() => !document.querySelector('#list thead th.check .grip, #list thead th.pic .grip, #list thead th.zoom-col .grip')));

    // --- 끌어서 넓히기 ---
    const during = await drag('alias', 120);
    const wider = await shape();
    ok('dragging the grip to the right makes that column wider by that much', Math.abs(wider.cols.alias - (first.cols.alias + 120)) <= 1 && Math.abs(wider.shown.alias - wider.cols.alias) <= 1, `before ${first.cols.alias} after ${wider.cols.alias} shown ${wider.shown.alias}`);
    ok('the width follows the pointer while it is dragged (before the button is let go)', Math.abs(during.cols.alias - (first.cols.alias + 120)) <= 1, String(during.cols.alias));
    ok('the other columns share what is left, so the table still fits the window', wider.table === wider.room && !wider.bar && wider.cols.name < first.cols.name, JSON.stringify({ room: wider.room, table: wider.table, name: [first.cols.name, wider.cols.name] }));
    ok('the column is marked as set by hand, and the width is remembered in this browser', wider.set.join() === 'alias' && JSON.parse(wider.kept).alias === wider.cols.alias, JSON.stringify({ set: wider.set, kept: wider.kept }));
    ok('dragging a grip does not change the sorting', wider.sort === first.sort, `${first.sort} -> ${wider.sort}`);

    // --- 끌어서 좁히기: 아주 좁게 끌어도 바닥 폭에서 멈춘다 ---
    await drag('folder', -600);
    const narrow = await shape();
    ok('a column can be dragged narrower, down to a floor', narrow.cols.folder === 36 && narrow.set.includes('folder'), String(narrow.cols.folder));

    // --- 다시 열어도 그대로 ---
    await open();
    const again = await shape();
    ok('after the page is opened again the widths are as they were left', again.cols.alias === wider.cols.alias && again.cols.folder === 36 && again.set.sort().join() === 'alias,folder', JSON.stringify(again.cols));

    // --- 창보다 넓어지면: 찌그러지지 않고 옆으로 민다 ---
    await drag('name', 1400);
    const over = await shape();
    ok('when the widths add up to more than the window, the table grows wider than the window and the slide bar appears', over.table > over.room + 100 && over.bar && over.cols.alias === wider.cols.alias, JSON.stringify({ room: over.room, table: over.table, bar: over.bar }));
    ok('the columns that were not set by hand stay at their narrowest and are not crushed below it', over.cols.tokens >= 50 && over.cols.realm >= 60 && over.cols.size >= 66, JSON.stringify(over.cols));

    // --- 창 크기를 바꿔도 손으로 정한 폭은 그대로 ---
    await page.setViewport({ width: 1900, height: 1150, deviceScaleFactor: 1 });
    await sleep(400);
    const big = await shape();
    ok('when the window changes size the hand-set widths stay, and the rest follow the window', big.cols.alias === wider.cols.alias && big.cols.folder === 36 && big.cols.name === over.cols.name && big.room > over.room, JSON.stringify({ room: big.room, alias: big.cols.alias, name: big.cols.name }));

    // --- 두 번 누르면 그 칸만 자동으로 ---
    const at = await gripAt('name');
    await page.mouse.click(at.x, at.y, { clickCount: 1 });
    await page.mouse.click(at.x, at.y, { clickCount: 2 });
    await sleep(200);
    const back = await shape();
    ok('a double click on the grip gives that column back to the automatic width (the others stay)', !back.set.includes('name') && back.set.sort().join() === 'alias,folder' && back.table === back.room && !back.bar && !('name' in JSON.parse(back.kept)), JSON.stringify({ set: back.set, room: back.room, table: back.table, kept: back.kept }));
    ok('a double click on a grip does not change the sorting either', back.sort === first.sort, back.sort);

    // --- 칸 고르기: 너비 모두 처음으로 ---
    await page.click('#columnsButton');
    await sleep(150);
    const menu = await page.evaluate(() => ({ note: document.getElementById('widthsNote').textContent, reset: Boolean(document.getElementById('widthsReset')) }));
    ok('the column menu says how many columns were set by hand and offers to reset them', menu.reset && menu.note.includes('2개'), JSON.stringify(menu));
    await page.click('#widthsReset');
    await sleep(200);
    const clean = await shape();
    const after = await page.evaluate(() => ({ note: document.getElementById('widthsNote').textContent, reset: Boolean(document.getElementById('widthsReset')) }));
    ok('"너비 모두 처음으로" clears every hand-set width, and the button goes away', clean.set.length === 0 && clean.kept === null && clean.table === clean.room && !after.reset && after.note.includes('끌면'), JSON.stringify({ set: clean.set, kept: clean.kept, after }));
    await page.keyboard.press('Escape');

    // --- 감춘 칸이 있어도 ---
    await page.evaluate(() => { localStorage.setItem('bangju.sheetHide', 'tokens,assets'); localStorage.setItem('bangju.sheetWidths', JSON.stringify({ tokens: 300, tags: 260, nothing: 99, realm: 'x' })); });
    await open();
    const hidden = await shape();
    ok('a width kept for a hidden column takes no room, a broken or unknown entry is ignored', hidden.cols.tags === 260 && !('tokens' in hidden.cols) && hidden.table === hidden.room && hidden.set.join() === 'tags', JSON.stringify({ cols: hidden.cols, set: hidden.set }));
    await page.evaluate(() => { localStorage.removeItem('bangju.sheetHide'); localStorage.removeItem('bangju.sheetWidths'); });

    // --- 맨 위 줄의 폭 ---
    await page.setViewport({ width: 2400, height: 1150, deviceScaleFactor: 1 });
    await open();
    const spans = () => page.evaluate(() => {
        const wide = element => { const box = element.getBoundingClientRect(); return { left: Math.round(box.left), right: Math.round(box.right) }; };
        return { list: wide(document.getElementById('list')), rows: [...document.querySelectorAll('header.top .top-row')].filter(row => row.getClientRects().length).map(wide), search: wide(document.querySelector('header.top input[type=search]')), window: window.innerWidth };
    });
    const table = await spans();
    ok('in the table view the top rows are as wide as the list (a wide window does not leave the title and the search box narrow in the middle)',
        table.rows.length > 0 && table.rows.every(row => row.left === 0 && row.right === table.window) && Math.abs(table.search.left - table.list.left) <= 1 && table.search.right > table.window - 400, JSON.stringify(table));
    await page.evaluate(() => document.querySelector('#list tr.row input[type=checkbox]').click());
    await sleep(300);
    const dock = await page.evaluate(() => { const box = document.querySelector('.dock .inner').getBoundingClientRect(); return { left: Math.round(box.left), right: Math.round(box.right), window: window.innerWidth }; });
    ok('the bar at the bottom follows the same width in the table view', dock.left <= 20 && dock.right >= dock.window - 20, JSON.stringify(dock));
    await page.evaluate(() => document.querySelector('#list tr.row input[type=checkbox]').click());
    await page.$eval('#viewCards', button => button.click());
    await sleep(400);
    const cards = await spans();
    ok('in the card view everything stays gathered in the middle as before', cards.rows.every(row => row.right - row.left === 1152) && cards.list.right - cards.list.left <= 1152, JSON.stringify(cards));

    // --- 손가락으로도 ---
    await page.setViewport({ width: 1500, height: 1150, deviceScaleFactor: 1 });
    await page.$eval('#viewTable', button => button.click());
    await page.waitForFunction(() => document.querySelector('#list colgroup col'), { timeout: 8000 });
    await sleep(300);
    const before = await shape();
    const moved = await page.evaluate(() => {
        const grip = document.querySelector('#list thead .grip[data-grip="community"]');
        const box = grip.getBoundingClientRect();
        const send = (type, x) => grip.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: box.top + 4, button: 0 }));
        send('pointerdown', box.left + 4);
        send('pointermove', box.left + 44);
        send('pointermove', box.left + 84);
        send('pointerup', box.left + 84);
        return getComputedStyle(grip).touchAction;
    });
    const touched = await shape();
    ok('a finger can drag a grip too (the grip does not scroll the page while it is dragged)', moved === 'none' && Math.abs(touched.cols.community - (before.cols.community + 80)) <= 1 && touched.set.includes('community'), JSON.stringify({ moved, before: before.cols.community, after: touched.cols.community }));
    // a drag that the browser cancels leaves the width as it was
    const cancelled = await page.evaluate(() => {
        const grip = document.querySelector('#list thead .grip[data-grip="realm"]');
        const box = grip.getBoundingClientRect();
        const send = (type, x) => grip.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 8, pointerType: 'touch', isPrimary: true, clientX: x, clientY: box.top + 4, button: 0 }));
        send('pointerdown', box.left + 4);
        send('pointermove', box.left + 64);
        send('pointercancel', box.left + 64);
        return localStorage.getItem('bangju.sheetWidths');
    });
    const kept = await shape();
    ok('a drag that is cancelled leaves the column as it was', !kept.set.includes('realm') && kept.cols.realm === touched.cols.realm && !('realm' in JSON.parse(cancelled)), JSON.stringify({ set: kept.set, realm: [touched.cols.realm, kept.cols.realm] }));

    ok('no script errors', errors.length === 0, errors.join(' | '));
    await browser.close();
})().catch(e => { console.error('TEST CRASHED', e); process.exit(1); });
