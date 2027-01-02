'use strict';
// 보관함 화면에서 고르고 옮기기(실제 브라우저, 마우스가 있는 화면):
// 폴더 타일과 폴더 안으로 들어가기, 고른 것 위로, Shift+누르기, 끌어서 고르기, Ctrl+A / Esc / Ctrl+X → Ctrl+V,
// 봇을 끌어 폴더에 놓기, 최근 추가·토큰·비슷한 것끼리 정렬, 토큰과 에셋 표시,
// 앱 폴더 이름 바꾸기·지우기, 쓰는 봇을 폴더로 옮기기, 휴지통(지우기, 되살리기, 완전히 지우기), 휴대폰 화면.
// 뒤로가기·앞으로가기(브라우저 버튼, 마우스 옆 버튼): 폴더 안 → 폴더 밖 → 앞서 보던 탭, 열린 창 닫기, 새로고침해도 보던 자리.
// 사용: node page-manage.cjs <base> <root> [사진 폴더]   (서버는 BANGJU_ARCHIVE_SETTLE=now, seed2 자료 12개)
const fs = require('node:fs'); const path = require('node:path');
const puppeteer = require('puppeteer-core');
const { client, serverHash } = require('./h.cjs');
const [base, root, shots] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (check, ms = 10000) => { const end = Date.now() + ms; for (;;) { const got = await check(); if (got) return got; if (Date.now() > end) return got; await sleep(150); } };
// A text of its own for a bot: long enough to compare, and unlike the text of any other bot.
const textOf = (seed, words) => Array.from({ length: words }, (_, k) => `${seed}${(k * 7919 + 13) % 100003}`).join(' ');
(async () => {
    let tab = await client(base).login();
    let read = await tab.readDb();
    const at = name => read.db.characters.findIndex(c => c.name === name);
    const cha = name => read.db.characters[at(name)].chaId;
    const fresh = async () => { tab = await client(base).login(); read = await tab.readDb(); return read.db; };
    const all = read.db.characters.map(c => c.chaId);
    const first = ['Bot 0002', 'Bot 0003', 'Bot 0005', 'Bot 0006'].map(cha);
    const second = [cha('Bot 0004')];
    const shared = textOf('같은글', 400);
    const ops = [
        // two bots with the same text under other names, a near copy, and one unlike the others (the longest)
        { op: 'replace', path: `/characters/${at('Bot 0007')}/desc`, value: shared },
        { op: 'replace', path: `/characters/${at('Bot 0008')}/desc`, value: shared },
        { op: 'replace', path: `/characters/${at('Bot 0009')}/desc`, value: shared + ' ' + textOf('덧붙임', 30) },
        { op: 'replace', path: `/characters/${at('Bot 0010')}/desc`, value: textOf('혼자', 3000) },
        { op: 'replace', path: `/characters/${at('Bot 0011')}/desc`, value: textOf('쓰는봇', 200) },
        { op: 'replace', path: `/characters/${at('Bot 0005')}/desc`, value: textOf('다섯', 800) },
        { op: 'replace', path: `/characters/${at('Bot 0006')}/desc`, value: textOf('여섯', 600) },
        { op: 'replace', path: '/characterOrder', value: [
            { name: '자주 쓰는 것', data: first, color: 'default', id: 'folder-1' },
            { name: '모음', data: second, color: 'default', id: 'folder-2' },
            ...all.filter(id => !first.includes(id) && !second.includes(id)),
        ] },
    ];
    // the date each card was made (what "최근 추가" goes by)
    [['Bot 0007', 1000], ['Bot 0008', 3000], ['Bot 0009', 2000], ['Bot 0010', 4000], ['Bot 0005', 500], ['Bot 0006', 600]]
        .forEach(([name, time]) => ops.push({ op: 'add', path: `/characters/${at(name)}/creation_date`, value: 1700000000000 + time }));
    await tab.patchDb(ops, serverHash(read.db));
    let list = (await tab.get('/api/bangju/archive')).json;
    const idOf = name => list.active.concat(list.archived, list.trash || []).find(c => c.name === name).id;
    const kept = ['Bot 0005', 'Bot 0006', 'Bot 0007', 'Bot 0008', 'Bot 0009', 'Bot 0010'];
    await tab.post('/api/bangju/archive/move', { ids: kept.map(idOf), direction: 'archive' });
    const serverList = async () => { list = (await tab.get('/api/bangju/archive')).json; return list; };
    const folderOf = name => { const item = list.active.concat(list.archived).find(c => c.name === name); return item ? (item.folderId || '') : null; };
    await serverList();

    // A desk screen: the test browser is told that it has a mouse (dragging is offered only then).
    const MOUSE = '--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4';
    const launch = extra => puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', ...extra] });
    let browser = await launch([MOUSE]);
    let page = await browser.newPage();
    const errors = [];
    const asked = [];
    const watch = () => {
        page.on('pageerror', e => errors.push(String(e)));
        page.on('dialog', dialog => { asked.push(dialog.message().replace(/\s+/g, ' ')); dialog.accept(); });
    };
    watch();
    // tall enough that every card of this small list is on the screen (a real mouse cannot press what is off it)
    await page.setViewport({ width: 1280, height: 1700, deviceScaleFactor: 1 });
    // The server takes 10 sign-ins in 30 seconds, and this test signs in often: when it is told to wait, it waits and presses again.
    const signIn = async () => {
        await page.type('#password', 'test1234');
        for (let attempt = 0; ; attempt++) {
            await page.click('#loginButton');
            const outcome = await (await page.waitForFunction(() => (document.querySelectorAll('#list .row, #list .tile').length > 0 ? 'in' : (document.getElementById('loginError').textContent ? 'refused' : false)), { timeout: 15000 })).jsonValue();
            if (outcome === 'in') return;
            const said = await page.$eval('#loginError', item => item.textContent);
            if (attempt >= 5 || !said.includes('너무 많아')) throw new Error('the page did not open: ' + said);
            await sleep(8000);
        }
    };
    const open = async () => {
        await page.goto(`${base}/bangju/archive`, { waitUntil: 'domcontentloaded' });
        await signIn();
    };
    const shot = async name => { if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) }); };
    const text = id => page.$eval(`#${id}`, item => item.textContent.replace(/\s+/g, ' ').trim());
    const visible = id => page.$eval(`#${id}`, item => !item.classList.contains('hidden') && getComputedStyle(item).display !== 'none');
    const press = selector => page.evaluate(wanted => document.querySelector(wanted).click(), selector);
    const names = () => page.$$eval('#list .row .name', items => items.map(item => item.textContent).join(','));
    const pickedNames = () => page.$$eval('#list .row.picked .name', items => items.map(item => item.textContent).join(','));
    const heads = () => page.$$eval('#list .group', items => items.map(item => item.textContent).join(' | '));
    const tiles = () => page.$$eval('#list .tile', items => items.map(item => item.querySelector('span').textContent + (item.querySelector('i') ? ' ' + item.querySelector('i').textContent : '') + (item.classList.contains('made') ? '(made)' : '')).join(' | '));
    const crumbs = () => page.$eval('#list .crumbs', box => [...box.children].map(item => item.textContent.trim()).join(' ')).catch(() => '');
    const pressed = id => page.$eval(`#${id}`, item => item.getAttribute('aria-pressed'));
    const tile = name => page.$$eval('#list .tile', (items, wanted) => { const found = items.find(item => item.querySelector('span').textContent === wanted); if (!found) return false; found.click(); return true; }, name);
    // where a card is on the screen: the middle of its cover
    const spot = name => page.$$eval('#list .row', (rows, wanted) => { const row = rows.find(item => item.querySelector('.name').textContent === wanted); const box = row.querySelector('.cover').getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2, left: box.left, top: box.top, right: box.right, bottom: box.bottom }; }, name);
    const click = async (name, keys = []) => {
        const where = await spot(name);
        for (const key of keys) await page.keyboard.down(key);
        await page.mouse.click(where.x, where.y);
        for (const key of keys.reverse()) await page.keyboard.up(key);
        await sleep(120);
    };
    const chord = async key => { await page.keyboard.down('Control'); await page.keyboard.press(key); await page.keyboard.up('Control'); await sleep(150); };
    const sortBy = async value => { await page.select('#sort', value); await page.$eval('#sort', box => box.dispatchEvent(new Event('change'))); await sleep(200); };
    // act(what): does something that sends a change to the server, and waits until the page has shown the outcome and read the list again
    const act = async what => {
        await page.$eval('#editNote', note => { note.textContent = ''; });
        const answer = await what();
        await until(async () => { const note = await text('editNote'); return note && !note.includes('중입니다'); }, 15000);
        await sleep(500);
        return answer;
    };
    // dragging a card onto something, the way the browser tells the page about it
    const dragTo = (name, target) => page.evaluate((wanted, selector) => {
        const row = [...document.querySelectorAll('#list .row')].find(item => item.querySelector('.name').textContent === wanted);
        const goal = typeof selector === 'string' && selector.startsWith('tile:')
            ? [...document.querySelectorAll('#list .tile')].find(item => item.querySelector('span').textContent === selector.slice(5))
            : document.querySelector(selector);
        const carried = new DataTransfer();
        row.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: carried }));
        const over = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: carried });
        goal.dispatchEvent(over);
        const lit = goal.classList.contains('drop');
        goal.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: carried }));
        row.dispatchEvent(new DragEvent('dragend', { bubbles: true }));
        return { draggable: row.draggable, accepted: over.defaultPrevented, lit };
    }, name, target);

    await open();
    await press('#tabArchived');
    // the values the new sorts need are read by the server in the background
    await until(async () => (await page.$$eval('#list .row .extra', items => items.filter(item => item.textContent).length)) === 4, 20000);

    // --- folders as tiles, and going inside
    ok('the folder screen and "picked on top" are on from the start, and the folder chips give way to tiles', (await pressed('folderViewToggle')) === 'true' && (await pressed('pickedTopToggle')) === 'true'
        && !(await visible('folderChips')), `${await pressed('folderViewToggle')} ${await pressed('pickedTopToggle')}`);
    ok('at the top: a tile for a new folder and one for each folder with its count, then only the bots outside folders', (await tiles()) === '새 폴더 | 자주 쓰는 것 2 | 모음 0'
        && (await names()).split(',').sort().join(',') === 'Bot 0007,Bot 0008,Bot 0009,Bot 0010', `${await tiles()} / ${await names()}`);
    await shot('m1-tiles');
    await tile('자주 쓰는 것');
    ok('pressing a tile goes inside the folder: "← 전체", the folder name and count, its bots, and the button that renames or deletes it', (await crumbs()) === '← 전체 자주 쓰는 것 2개 이름 바꾸기 · 지우기'
        && (await names()).split(',').sort().join(',') === 'Bot 0005,Bot 0006' && (await tiles()) === '', `${await crumbs()} / ${await names()}`);
    await press('#folderBack');
    ok('"← 전체" comes back out', (await tiles()).startsWith('새 폴더') && (await names()).split(',').length === 4, await tiles());
    await page.type('#search', '0005');
    ok('while searching, bots inside folders are found too (the tiles step aside)', (await names()) === 'Bot 0005' && (await tiles()) === '', `${await names()} / ${await tiles()}`);
    await page.$eval('#search', box => { box.value = ''; box.dispatchEvent(new Event('input')); });

    // --- back and forward: the browser's buttons, the side buttons of a mouse, the back of a phone
    const back = async () => { await page.evaluate(() => history.back()); await sleep(400); };
    const forward = async () => { await page.evaluate(() => history.forward()); await sleep(400); };
    const standing = () => page.evaluate(() => location.pathname + ' ' + ['tabActive', 'tabArchived', 'tabTrash'].filter(id => document.getElementById(id).getAttribute('aria-selected') === 'true').join()
        + (document.getElementById('main').classList.contains('hidden') ? ' (logged out)' : ''));
    const viewerOpen = () => page.$eval('#viewer', box => box.open);
    const zoom = async () => { await page.evaluate(() => document.querySelector('#list .row .zoom').click()); await page.waitForFunction(() => document.getElementById('viewer').open); await sleep(150); };
    await tile('자주 쓰는 것');
    await back();
    ok('going back from inside a folder comes out to the whole list; the page is not left', (await tiles()).startsWith('새 폴더 | 자주 쓰는 것 2') && (await crumbs()) === '' && (await standing()) === '/bangju/archive tabArchived', `${await tiles()} / ${await standing()}`);
    await forward();
    ok('going forward goes inside the folder again', (await crumbs()).startsWith('← 전체 자주 쓰는 것 2개') && (await tiles()) === '', await crumbs());
    await press('#folderBack'); await sleep(400);
    const out1 = await tiles();
    await forward();
    ok('"← 전체" is that same step back (forward goes inside again)', out1.startsWith('새 폴더') && (await crumbs()).startsWith('← 전체 자주 쓰는 것 2개'), `${out1} / ${await crumbs()}`);
    await zoom();
    await back();
    ok('with a window open, going back closes the window and stays in the folder', !(await viewerOpen()) && (await crumbs()).startsWith('← 전체 자주 쓰는 것 2개') && (await standing()) === '/bangju/archive tabArchived', `${await viewerOpen()} / ${await crumbs()}`);
    await zoom();
    await press('#viewerClose'); await sleep(400);
    await back();
    ok('a window closed with its own button leaves no step behind: the next back comes out of the folder', !(await viewerOpen()) && (await crumbs()) === '' && (await tiles()).startsWith('새 폴더'), `${await crumbs()} / ${await tiles()}`);
    await forward(); await forward();
    ok('forward never opens a window that was closed: it goes inside the folder and stops there', !(await viewerOpen()) && (await crumbs()).startsWith('← 전체 자주 쓰는 것 2개'), `${await viewerOpen()} / ${await crumbs()}`);
    // the page opened again (F5): the same tab and folder
    await page.reload({ waitUntil: 'domcontentloaded' });
    await signIn();
    await sleep(300);
    ok('after a reload the same tab and folder are shown', (await standing()) === '/bangju/archive tabArchived' && (await crumbs()).startsWith('← 전체 자주 쓰는 것 2개'), `${await standing()} / ${await crumbs()}`);
    await back();
    const outside = await tiles();
    await back();
    ok('back again returns to the tab seen before ("쓰는 것"), still on the page', outside.startsWith('새 폴더') && (await standing()) === '/bangju/archive tabActive', `${outside} / ${await standing()}`);
    await forward();
    ok('and forward comes back to "보관함"', (await standing()) === '/bangju/archive tabArchived' && (await tiles()).startsWith('새 폴더 | 자주 쓰는 것 2'), `${await standing()} / ${await tiles()}`);
    await until(async () => (await page.$$eval('#list .row .extra', items => items.filter(item => item.textContent).length)) === 4, 20000);

    // --- picked on top
    await sortBy('name');
    ok('by name', (await names()) === 'Bot 0007,Bot 0008,Bot 0009,Bot 0010', await names());
    await click('Bot 0009');
    ok('a picked bot comes up to the top under "고른 것", the others follow under "나머지"', (await names()) === 'Bot 0009,Bot 0007,Bot 0008,Bot 0010' && (await heads()) === '고른 것 · 1개 | 나머지 · 3개'
        && (await pickedNames()) === 'Bot 0009' && (await text('selected')).startsWith('1개 고름'), `${await names()} / ${await heads()} / ${await text('selected')}`);
    await shot('m2-picked-on-top');
    await click('Bot 0009');
    ok('letting it go puts it back where it was', (await names()) === 'Bot 0007,Bot 0008,Bot 0009,Bot 0010' && (await heads()) === '' && (await pickedNames()) === '', `${await names()} / ${await heads()}`);
    await press('#pickedTopToggle');
    await click('Bot 0009');
    ok('with "고른 것 위로" off a picked bot stays in its place', (await pressed('pickedTopToggle')) === 'false' && (await names()) === 'Bot 0007,Bot 0008,Bot 0009,Bot 0010' && (await pickedNames()) === 'Bot 0009', await names());
    await click('Bot 0009');
    await press('#pickedTopToggle');
    ok('the switch is remembered in this browser', await page.evaluate(() => localStorage.getItem('bangju.pickedTop')) === '1' && (await pressed('pickedTopToggle')) === 'true');

    // --- Shift+click, Ctrl+A, Esc
    await click('Bot 0007');
    await click('Bot 0009', ['Shift']);
    ok('Shift+click picks from the bot pressed before to this one', (await pickedNames()) === 'Bot 0007,Bot 0008,Bot 0009' && (await heads()) === '고른 것 · 3개 | 나머지 · 1개', `${await pickedNames()} / ${await heads()}`);
    await page.keyboard.press('Escape'); await sleep(150);
    ok('Esc lets everything go', (await pickedNames()) === '' && (await text('selected')) === '불러오거나 고칠 봇을 고르세요', await text('selected'));
    await chord('a');
    ok('Ctrl+A picks every bot shown', (await pickedNames()).split(',').length === 4 && (await text('selected')).startsWith('4개 고름'), await text('selected'));
    await page.keyboard.press('Escape'); await sleep(150);

    // --- dragging a box over the cards
    const a = await spot('Bot 0007'); const b = await spot('Bot 0008');
    await page.mouse.move(a.left - 30, a.top + 20);
    await page.mouse.down();
    await page.mouse.move(a.x, a.y, { steps: 4 });
    await page.mouse.move(b.x, b.y + 30, { steps: 4 });
    const during = await page.evaluate(() => ({ box: Boolean(document.querySelector('.marquee')), picked: [...document.querySelectorAll('#list .row.picked .name')].map(item => item.textContent).join(',') }));
    await shot('m3-marquee');
    await page.mouse.up(); await sleep(200);
    ok('dragging from an empty place draws a box, and the cards it touches are picked', during.box && during.picked === 'Bot 0007,Bot 0008' && (await pickedNames()) === 'Bot 0007,Bot 0008'
        && !(await page.$('.marquee')) && (await heads()) === '고른 것 · 2개 | 나머지 · 2개', `${JSON.stringify(during)} / ${await pickedNames()} / ${await heads()}`);
    // Ctrl + drag adds to what is picked
    const c = await spot('Bot 0010');
    await page.keyboard.down('Control');
    await page.mouse.move(c.right + 20, c.top + 20); await page.mouse.down(); await page.mouse.move(c.x, c.y, { steps: 4 }); await page.mouse.up();
    await page.keyboard.up('Control'); await sleep(200);
    ok('Ctrl + dragging adds to the picked bots', (await pickedNames()).split(',').sort().join(',') === 'Bot 0007,Bot 0008,Bot 0010', await pickedNames());
    const free = await spot('Bot 0009');
    await page.mouse.click(free.right + 300, free.y); await sleep(200);
    ok('pressing an empty place lets everything go', (await pickedNames()) === '' && (await heads()) === '', await pickedNames());

    // --- pressing a scroll bar is not pressing empty ground (Firefox reports the mouse to the page while a scroll bar is dragged),
    // and moving the mouse with no button held never picks (a release the page did not hear of)
    const barred = await page.evaluate(() => {
        const root = document.documentElement;
        const fire = (type, x, y, target, buttons = 1) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'mouse', button: 0, buttons, clientX: x, clientY: y }));
        const result = {};
        fire('pointerdown', root.clientWidth + 6, 200, root);          // a scroll bar that takes room: beyond the page's width
        fire('pointermove', 300, 600, document.body);
        result.beside = Boolean(document.querySelector('.marquee'));
        fire('pointerup', 300, 600, document.body);
        fire('pointerdown', root.clientWidth - 4, 220, root);          // a scroll bar laid over the page: the page is told its root was pressed
        fire('pointermove', 280, 640, document.body);
        result.over = Boolean(document.querySelector('.marquee'));
        fire('pointerup', 280, 640, document.body);
        result.picked = document.querySelectorAll('#list .row.picked').length;
        const ground = document.querySelector('main') || document.body;  // real ground still starts the rectangle
        fire('pointerdown', 6, 300, ground);
        fire('pointermove', 80, 420, document.body);
        result.ground = Boolean(document.querySelector('.marquee'));
        fire('pointerup', 80, 420, document.body);
        document.getElementById('selectNone').click();
        fire('pointerdown', 6, 300, ground);                             // pressed, and the release is never heard of
        fire('pointermove', 400, 700, document.body, 0);
        fire('pointermove', 500, 900, document.body, 0);
        result.loose = Boolean(document.querySelector('.marquee'));
        result.loosePicked = document.querySelectorAll('#list .row.picked').length;
        return result;
    });
    ok('dragging a scroll bar does not start picking by rectangle; dragging on empty ground still does', barred.beside === false && barred.over === false && barred.picked === 0 && barred.ground === true, JSON.stringify(barred));
    ok('moving the mouse with no button held never picks (a release the page missed)', barred.loose === false && barred.loosePicked === 0, JSON.stringify(barred));
    await sleep(200);

    // --- (g57) dragging over the notes and the version at the bottom picks their words (to be copied), not bots
    const overWords = async selector => {
        const at = await page.evaluate(what => {
            const node = document.querySelector(what);
            node.scrollIntoView({ block: 'center' });
            getSelection().removeAllRanges();
            const range = document.createRange(); range.selectNodeContents(node);
            const line = [...range.getClientRects()].find(rect => rect.width > 60);
            return { x: line.left, y: line.top + line.height / 2, wide: line.width };
        }, selector);
        await page.mouse.move(at.x + 2, at.y); await page.mouse.down();
        await page.mouse.move(at.x + 40, at.y, { steps: 4 }); await page.mouse.move(at.x + Math.min(at.wide - 2, 200), at.y, { steps: 4 });
        const seen = await page.evaluate(() => ({ words: String(getSelection()).trim(), box: Boolean(document.querySelector('.marquee')) }));
        await page.mouse.up(); await sleep(150);
        return { ...seen, kept: await page.evaluate(() => String(getSelection()).trim()), picked: await pickedNames() };
    };
    const version = await overWords('#version');
    const note = await overWords('p.note.foot');
    ok('dragging over the version and over a note picks the words, and no bot', /코드 [0-9a-f]{4}/.test(version.kept) && !version.box && version.picked === '' && note.kept.length > 8 && !note.box && note.picked === '', JSON.stringify({ version, note }));
    await page.evaluate(() => { getSelection().removeAllRanges(); window.scrollTo(0, 0); });
    await sleep(200);

    // --- Ctrl+X, then Ctrl+V inside a folder
    await click('Bot 0007'); await click('Bot 0008');
    await chord('x');
    const cut = await page.$$eval('#list .row.cut .name', items => items.map(item => item.textContent).sort().join(','));
    ok('Ctrl+X marks the picked bots as cut and says what to do next', cut === 'Bot 0007,Bot 0008' && (await text('selected')).endsWith('2개 잘라 둠') && (await text('editNote')).includes('Ctrl+V'), `${cut} / ${await text('selected')} / ${await text('editNote')}`);
    await shot('m4-cut');
    await tile('모음');
    await act(() => chord('v'));
    await serverList();
    ok('Ctrl+V inside a folder moves them there (for kept bots: the folder they come back into)', folderOf('Bot 0007') === 'folder-2' && folderOf('Bot 0008') === 'folder-2'
        && (await names()).split(',').sort().join(',') === 'Bot 0007,Bot 0008' && (await crumbs()).startsWith('← 전체 모음 2개') && (await text('editNote')).startsWith('들어갈 폴더 "모음": 바뀐 봇 2개'),
        `${folderOf('Bot 0007')} ${folderOf('Bot 0008')} / ${await names()} / ${await crumbs()} / ${await text('editNote')}`);
    ok('this can be undone like any folder change', await visible('undoButton'));
    await page.keyboard.press('Escape'); await sleep(150);

    // --- dragging a card onto a folder tile, and out again onto "← 전체"
    const out = await act(() => dragTo('Bot 0007', '#folderBack'));
    await serverList();
    ok('dragging a card onto "← 전체" takes it out of the folder', out.draggable && out.accepted && out.lit && folderOf('Bot 0007') === '' && (await names()) === 'Bot 0008', `${JSON.stringify(out)} / ${folderOf('Bot 0007')} / ${await names()}`);
    await press('#folderBack');
    await click('Bot 0009'); await click('Bot 0010');
    const into = await act(() => dragTo('Bot 0009', 'tile:자주 쓰는 것'));
    await serverList();
    ok('dragging one of the picked cards onto a folder tile moves all the picked ones', into.accepted && into.lit && folderOf('Bot 0009') === 'folder-1' && folderOf('Bot 0010') === 'folder-1'
        && (await tiles()) === '새 폴더 | 자주 쓰는 것 4 | 모음 1' && (await names()) === 'Bot 0007', `${JSON.stringify(into)} / ${await tiles()} / ${await names()}`);
    await page.keyboard.press('Escape'); await sleep(150);

    // --- the new sorts, tokens and extra pictures (seen without the folder screen: every bot in one list)
    await press('#folderViewToggle');
    ok('with the folder screen off the list is whole again and the folder chips are back', (await pressed('folderViewToggle')) === 'false' && (await tiles()) === '' && (await names()).split(',').length === 6
        && await visible('folderChips') && await page.evaluate(() => localStorage.getItem('bangju.folderView')) === '0', `${await names()}`);
    await sortBy('added');
    ok('"최근 추가" goes by the date the card was made, newest first', (await names()) === 'Bot 0010,Bot 0008,Bot 0009,Bot 0007,Bot 0006,Bot 0005' && (await page.$eval('#sortChips .chip.on', chip => chip.textContent + ' / ' + chip.title)).startsWith('최근 추가 ▼ / 지금 최근에 추가한 것부터.'), `${await names()}`);
    await press('#sortChips .chip.on'); await sleep(150);
    ok('and can be turned round', (await names()) === 'Bot 0005,Bot 0006,Bot 0007,Bot 0009,Bot 0008,Bot 0010', await names());
    await press('#sortChips .chip.on');
    await sortBy('tokens');
    const extras = await page.$$eval('#list .row', rows => Object.fromEntries(rows.map(row => [row.querySelector('.name').textContent, row.querySelector('.extra').textContent])));
    const tokens = name => { const found = /^([\d.]+)(k?) 토큰/.exec(extras[name] || ''); return found ? Number(found[1]) * (found[2] ? 1000 : 1) : -1; };
    ok('"토큰" puts the bot with the most text first', (await names()) === 'Bot 0010,Bot 0005,Bot 0006,Bot 0009,Bot 0007,Bot 0008' && tokens('Bot 0010') > tokens('Bot 0005') && tokens('Bot 0005') > tokens('Bot 0006')
        && tokens('Bot 0006') > tokens('Bot 0009') && tokens('Bot 0009') > tokens('Bot 0007') && tokens('Bot 0007') === tokens('Bot 0008') && tokens('Bot 0007') > 0,
        `${await names()} / ${JSON.stringify(extras)}`);
    ok('each card says about how many tokens it is and whether it has extra pictures', / 토큰 · 에셋 1장$/.test(extras['Bot 0009']) && / 토큰 · 에셋 없음$/.test(extras['Bot 0010']) && / 토큰 · 에셋 1장$/.test(extras['Bot 0006']),
        JSON.stringify(extras));
    await sortBy('similar');
    ok('"비슷한 것끼리" brings bots with the same or nearly the same text together, whatever their names', (await names()).startsWith('Bot 0007,Bot 0008,Bot 0009,') && (await heads()) === '비슷한 봇 묶음 · 3개하나만 남기고 고르기 | 비슷한 봇이 없는 것 · 3개',
        `${await names()} / ${await heads()}`);
    await shot('m5-similar');
    await sortBy('name');
    await press('#folderViewToggle');
    await sortBy('similar');
    ok('with the folder screen on, "비슷한 것끼리" still shows the bots of every folder in one list (the tiles step aside) and says so', (await tiles()) === '' && (await names()).startsWith('Bot 0007,Bot 0008,Bot 0009,')
        && (await names()).split(',').length === 6 && (await heads()) === '비슷한 봇 묶음 · 3개하나만 남기고 고르기 | 비슷한 봇이 없는 것 · 3개' && (await text('sortNote')).startsWith('비슷한 것끼리는 폴더와 상관없이 모든 봇을 한 목록으로'),
        `${await tiles()} / ${await names()} / ${await heads()} / ${await text('sortNote')}`);
    await click('Bot 0007');
    await chord('x'); await chord('v');
    ok('there is nowhere to paste in that one list: nothing moves and the page says where to go', (await text('editNote')).startsWith('지금은 모든 폴더의 봇을 한 목록으로 보는 중이라 붙일 곳이 없습니다.') && (await text('selected')).endsWith('1개 잘라 둠'), `${await text('editNote')} / ${await text('selected')}`);
    await page.keyboard.press('Escape'); await sleep(150);
    await page.keyboard.press('Escape'); await sleep(150);
    await sortBy('name');
    ok('another sort brings the folder screen back', (await tiles()) === '새 폴더 | 자주 쓰는 것 4 | 모음 1' && !(await visible('sortNote')) && (await pickedNames()) === '', `${await tiles()} / ${await pickedNames()}`);

    // --- an app folder renamed and deleted from here
    await tile('모음');
    await press('#folderEdit');
    await page.waitForFunction(() => document.getElementById('editFolderDialog').open);
    ok('the folder window says that this is a folder of the app and what changing it does', (await text('editFolderNote')).startsWith('앱의 폴더입니다. 쓰는 봇 1개, 이 폴더로 돌아올 보관 봇 1개.') && (await text('editFolderNote')).includes('"서버의 최신 내용으로 다시 불러오기"를 누르면 됩니다')
        && await page.$eval('#editFolderName', box => box.value) === '모음', await text('editFolderNote'));
    await page.$eval('#editFolderName', box => { box.value = '모아 둔 것'; });
    await press('#editFolderApply');
    await until(async () => (await crumbs()).startsWith('← 전체 모아 둔 것'));
    let db = await fresh();
    ok('renaming it here renames the folder in the app', db.characterOrder.find(item => item.id === 'folder-2')?.name === '모아 둔 것' && (await crumbs()).startsWith('← 전체 모아 둔 것 1개')
        && (await text('editNote')) === '폴더 이름을 "모아 둔 것"로 바꿨습니다.', `${JSON.stringify(db.characterOrder.filter(item => typeof item !== 'string').map(item => item.name))} / ${await crumbs()} / ${await text('editNote')}`);
    await press('#folderEdit');
    await page.waitForFunction(() => document.getElementById('editFolderDialog').open);
    asked.length = 0;
    await press('#editFolderDelete');
    await until(async () => (await tiles()) === '새 폴더 | 자주 쓰는 것 4');
    db = await fresh(); await serverList();
    await sleep(500);
    const afterDelete = await page.evaluate(() => JSON.stringify({ folder: history.state.folder, entered: history.state.entered, windows: history.state.windows }));
    ok('the step into the deleted folder is dropped: the page stands on the whole list, in the list of visits too', afterDelete === '{"folder":"*","entered":false,"windows":0}', afterDelete);
    ok('deleting it here asks first, removes the folder from the app and leaves its bots outside folders', asked.length === 1 && asked[0].includes('폴더 "모아 둔 것"를 지울까요?') && asked[0].includes('쓰는 봇 1개는 폴더 밖으로') && asked[0].includes('봇은 지워지지 않습니다')
        && !db.characterOrder.some(item => item.id === 'folder-2') && db.characterOrder.includes(cha('Bot 0004')) && (await tiles()) === '새 폴더 | 자주 쓰는 것 4' && folderOf('Bot 0008') === ''
        && (await text('editNote')) === '폴더 "모아 둔 것"를 지웠습니다. 그 안의 봇 2개는 폴더 없음이 됐습니다.',
        `${asked.join(' / ')} / ${await tiles()} / ${folderOf('Bot 0008')} / ${await text('editNote')}`);

    // --- bots in use: into a folder from here
    await press('#tabActive');
    await sortBy('name');
    ok('"쓰는 것" has the same folder screen', (await tiles()) === '새 폴더 | 자주 쓰는 것 2' && (await names()) === 'Bot 0001,Bot 0004,Bot 0011,Bot 0012', `${await tiles()} / ${await names()}`);
    await click('Bot 0011');
    ok('a bot in use can be put into a folder here; tags and the trash are for kept bots', await visible('folderButton') && !(await visible('tagsButton')) && !(await visible('trashButton')) && await visible('keepOnlyButton'));
    await press('#folderButton');
    await page.waitForFunction(() => document.getElementById('folderDialog').open);
    ok('the folder window says that the folder list of the app changes', (await text('folderNote')).startsWith('고른 쓰는 봇 1개를 옮길 폴더를 고릅니다.') && (await text('folderNote')).includes('"다른 탭이나 기기에서 사용되어 저장이 중단되었습니다" 창이 뜹니다'), await text('folderNote'));
    await page.select('#folderChoice', 'folder-1');
    await act(() => press('#folderApply'));
    db = await fresh(); await serverList();
    // (the folder of this made-up data still lists the bots that were kept away; the app drops such names when it opens)
    const inFirst = () => db.characterOrder.find(item => item.id === 'folder-1').data.map(id => db.characters.find(c => c.chaId === id)?.name).filter(Boolean).join(',');
    ok('the bot is in that folder in the app, after the bots that were there', inFirst() === 'Bot 0002,Bot 0003,Bot 0011' && folderOf('Bot 0011') === 'folder-1'
        && (await tiles()) === '새 폴더 | 자주 쓰는 것 3' && (await text('editNote')).startsWith('폴더 "자주 쓰는 것"로 옮김: 바뀐 봇 1개'),
        `${inFirst()} / ${folderOf('Bot 0011')} / ${await tiles()} / ${await text('editNote')}`);
    await page.keyboard.press('Escape'); await sleep(150);
    await click('Bot 0012');
    await chord('x');
    await tile('자주 쓰는 것');
    await act(() => chord('v'));
    db = await fresh(); await serverList();
    ok('Ctrl+X and Ctrl+V do the same for a bot in use', db.characterOrder.find(item => item.id === 'folder-1').data.at(-1) === cha('Bot 0012') && (await names()).split(',').sort().join(',') === 'Bot 0002,Bot 0003,Bot 0011,Bot 0012',
        `${await names()} / ${await text('editNote')}`);
    const loose = await act(() => dragTo('Bot 0012', '#folderBack'));
    db = await fresh();
    ok('and dragging it onto "← 전체" takes it out again (it stays right after its folder, as in the app)', loose.accepted && db.characterOrder[db.characterOrder.findIndex(item => item.id === 'folder-1') + 1] === cha('Bot 0012')
        && !db.characterOrder.find(item => item.id === 'folder-1').data.includes(cha('Bot 0012')), JSON.stringify(loose));
    ok('none of this changed which bots exist', db.characters.length === 6 && list.archived.length === 6, `${db.characters.length} / ${list.archived.length}`);
    await press('#folderBack');
    await page.keyboard.press('Escape'); await sleep(150);

    // --- the trash
    await press('#tabArchived');
    await sortBy('name');
    ok('no trash tab while the trash is empty', !(await visible('tabTrash')));
    await click('Bot 0007'); await click('Bot 0008');
    asked.length = 0;
    await press('#trashButton');
    await until(async () => (await text('tabTrash')) === '휴지통 2');
    await serverList();
    const trashRoot = path.join(root, 'risubard', 'bangju-archive', 'trash', 'characters');
    ok('"휴지통으로" asks first and moves the picked kept bots into the trash', asked.length === 1 && asked[0].includes('2개를 휴지통으로 옮길까요?') && asked[0].includes('되살릴 수 있습니다') && list.archived.length === 4 && list.trash.length === 2
        && fs.readdirSync(trashRoot).length === 2 && (await text('tabArchived')) === '보관함 4' && await visible('tabTrash') && (await text('editNote')) === '휴지통으로 옮김: 2개',
        `${asked.join(' / ')} / ${list.archived.length} ${list.trash.length} / ${await text('editNote')}`);
    await press('#tabTrash');
    ok('the trash tab lists them with the day they were deleted; there are no folders or tags to change here', (await names()).split(',').sort().join(',') === 'Bot 0007,Bot 0008' && /지운 날 /.test(await page.$eval('#list .row .when', item => item.textContent))
        && (await tiles()) === '' && !(await visible('tagsButton')) && !(await visible('folderButton')) && !(await visible('trashButton')) && await visible('purgeButton') && await visible('emptyTrash')
        && (await text('moveButton')) === '되살리기' && !(await visible('folderViewToggle')), `${await names()} / ${await text('moveButton')}`);
    await shot('m6-trash');
    await click('Bot 0007');
    await press('#moveButton');
    await until(async () => (await text('tabTrash')) === '휴지통 1');
    await serverList();
    ok('"되살리기" brings a bot back into the archive as it was', list.archived.some(item => item.name === 'Bot 0007') && list.trash.length === 1 && (await text('tabArchived')) === '보관함 5' && (await text('editNote')) === '되살림: 1개',
        `${list.archived.length} ${list.trash.length} / ${await text('editNote')}`);
    await click('Bot 0008');
    asked.length = 0;
    await press('#purgeButton');
    await until(async () => !(await serverList()).trash.length);
    await until(async () => (await text('editNote')) === '완전히 지움: 1개');
    ok('"완전히 지우기" asks first, says that it cannot be undone, and removes the bot for good', asked.length === 1 && asked[0].includes('1개를 완전히 지울까요?') && asked[0].includes('되돌릴 수 없습니다') && list.trash.length === 0 && list.archived.length === 5
        && fs.readdirSync(trashRoot).length === 0 && (await text('editNote')) === '완전히 지움: 1개', `${asked.join(' / ')} / ${await text('editNote')}`);
    await press('#tabArchived');
    ok('with the trash empty its tab is gone again', !(await visible('tabTrash')) && (await text('tabArchived')) === '보관함 5');
    // the Delete key, then "휴지통 비우기"
    await press('#folderViewToggle');
    await click('Bot 0005');
    asked.length = 0;
    await page.keyboard.press('Delete');
    await until(async () => (await text('tabTrash')) === '휴지통 1');
    await press('#tabTrash');
    await press('#emptyTrash');
    await until(async () => !(await serverList()).trash.length);
    ok('the Delete key sends the picked kept bots to the trash, and "휴지통 비우기" empties it', asked.length === 2 && asked[0].includes('휴지통으로 옮길까요?') && asked[1].includes('휴지통의 봇 1개를 완전히 지울까요?') && list.archived.length === 4,
        `${asked.join(' / ')} / ${list.archived.length}`);
    db = await fresh();
    ok('the bots in use were not touched by any of it', db.characters.length === 6);
    ok('no errors on the page (desk)', errors.length === 0, errors.join(' | '));
    await browser.close();

    // --- a phone: no mouse, so no dragging; the same things are done by tapping and with the buttons
    browser = await launch([]);
    page = await browser.newPage();
    watch();
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await open();
    await press('#tabArchived');
    const phone = await page.evaluate(() => ({
        drag: [...document.querySelectorAll('#list .row')].some(row => row.draggable),
        bar: getComputedStyle(document.querySelector('.sortbar')).flexWrap,
        tiles: (() => { const items = [...document.querySelectorAll('#list .tile')]; const tops = items.map(item => Math.round(item.getBoundingClientRect().top)); return tops.filter(value => value === tops[0]).length; })(),
        wide: document.documentElement.scrollWidth <= window.innerWidth,
    }));
    ok('on a phone the cards are not draggable, the sort row stays one line, the tiles are two in a row and nothing sticks out sideways', !phone.drag && phone.bar === 'nowrap' && phone.tiles === 2 && phone.wide, JSON.stringify(phone));
    await tile('자주 쓰는 것');
    const tapped = await page.evaluate(() => { const row = document.querySelector('#list .row'); row.click(); return row.querySelector('.name').textContent; });
    await sleep(200);
    ok('tapping a tile goes inside and tapping a card picks it', (await crumbs()).startsWith('← 전체 자주 쓰는 것') && (await pickedNames()) === tapped && await visible('folderButton') && await visible('trashButton'), `${await crumbs()} / ${await pickedNames()}`);
    await shot('m7-phone');
    await page.evaluate(() => history.back()); await sleep(400);
    ok('the back of the phone comes out of the folder too (the picked card stays picked)', (await crumbs()) === '' && (await tiles()).startsWith('새 폴더') && await page.evaluate(() => location.pathname) === '/bangju/archive'
        && (await text('selected')).startsWith('1개 고름'), `${await crumbs()} / ${await tiles()} / ${await text('selected')}`);
    ok('no errors on the page (phone)', errors.length === 0, errors.join(' | '));
    await browser.close();
})().catch(e => { console.error('TEST CRASHED', e); process.exit(1); });
