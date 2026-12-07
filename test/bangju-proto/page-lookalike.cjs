'use strict';
// 보관함 화면의 "그림·카드로 봇 찾기", 실제 브라우저:
//   그림 파일(크기·형식이 달라도) → 그 표지의 봇, 봇 카드 PNG(그림 + 카드 글) / CHARX(압축 안의 카드와 아이콘) / JSON → 내용이 같은·비슷한 봇,
//   비슷한 것이 없을 때의 안내, 읽을 수 없는 파일, 화면에 끌어다 놓기, "목록에서 보기".
//   그리고 스크롤 막대를 누른 것으로 끌어서 고르기가 시작되지 않는지(파이어폭스에서 생기던 일).
// 사용: node page-lookalike.cjs <base> <root>   (서버는 BANGJU_ARCHIVE_SETTLE=now, seed2 자료 12개)
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os');
const puppeteer = require('puppeteer-core');
const fflate = require('fflate');
const { client, serverHash } = require('./h.cjs');
const { pattern, cardPng } = require('./pictures.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (check, ms = 30000) => { const end = Date.now() + ms; for (;;) { const got = await check(); if (got) return got; if (Date.now() > end) return got; await sleep(150); } };
// words unlike those of another seed (the numbers run differently too, so that two texts share next to nothing)
const textOf = (seed, words, run = 7919) => Array.from({ length: words }, (_, k) => `${seed}${(k * run + 13) % 100003}`).join(' ');
(async () => {
    const tab = await client(base).login();
    const read = await tab.readDb();
    const at = name => read.db.characters.findIndex(c => c.name === name);
    await tab.writeKey('assets/bot3.png', await pattern(1, 600, 800));
    await tab.writeKey('assets/bot6.png', await pattern(2, 500, 500));
    const texts = { 'Bot 0002': textOf('둘째', 600, 7919), 'Bot 0004': textOf('넷째', 700, 104729), 'Bot 0005': textOf('다섯째', 650, 15485863) };
    await tab.patchDb(Object.entries(texts).map(([name, value]) => ({ op: 'replace', path: `/characters/${at(name)}/desc`, value })), serverHash(read.db));
    let list = (await tab.get('/api/bangju/archive')).json;
    await tab.post('/api/bangju/archive/move', { ids: ['Bot 0001', 'Bot 0002', 'Bot 0003', 'Bot 0004', 'Bot 0005'].map(name => list.active.find(c => c.name === name).id), direction: 'archive' });
    // (the server reads every bot once before texts can be compared)
    await until(async () => (await tab.get('/api/bangju/archive/twins')).json.pending === 0);
    // a card as other programs write it (V2 / V3), from a bot as the app keeps it
    const stored = name => ({ ...read.db.characters[at(name)], desc: texts[name] });
    const cardData = (bot, more = {}) => ({
        name: bot.name, description: bot.desc, personality: bot.personality || '', scenario: bot.scenario || '', first_mes: bot.firstMessage || '', mes_example: bot.exampleMessage || '',
        system_prompt: bot.systemPrompt || '', post_history_instructions: bot.postHistoryInstructions || '', creator_notes: '', tags: [], ...more,
    });
    const files = fs.mkdtempSync(path.join(os.tmpdir(), 'bangju-look-'));
    const put = (name, bytes) => { const file = path.join(files, name); fs.writeFileSync(file, bytes); return file; };
    const sameJpg = await pattern(1, 150, 200, '.jpg', { Q: 45 });
    const paths = {
        same: put('same.jpg', sameJpg),
        // a PNG card: the picture is Bot 0006's cover, the card inside is Bot 0002's text under another name
        cardPng: put('card.png', cardPng(await pattern(2, 300, 300), { spec: 'chara_card_v2', spec_version: '2.0', data: cardData(stored('Bot 0002'), { name: '이름을 바꾼 봇' }) })),
        // a CHARX: the card inside is Bot 0004 with more text and a lorebook, its icon is Bot 0003's cover
        charx: put('card.charx', Buffer.from(fflate.zipSync({
            'card.json': [Buffer.from(JSON.stringify({ spec: 'chara_card_v3', spec_version: '3.0', data: cardData(stored('Bot 0004'), {
                description: texts['Bot 0004'] + ' ' + textOf('덧붙임', 90, 32452843), assets: [{ type: 'icon', uri: 'embeded://assets/icon/image/1.png', name: 'main', ext: 'png' }],
                character_book: { entries: [{ keys: ['x'], content: textOf('로어', 60, 49979687) }] },
            }) })), { level: 6 }],
            'assets/icon/image/1.png': [await pattern(1, 256, 340), { level: 0 }],
        }))),
        json: put('card.json', Buffer.from(JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0', data: cardData(stored('Bot 0005'), { name: 'Bot 0005 (복사본)' }) }))),
        other: put('other.png', await pattern(3, 300, 300)),
        note: put('note.txt', Buffer.from('그림도 카드도 아닌 글')),
    };

    const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('dialog', dialog => dialog.accept());
    await page.evaluateOnNewDocument(() => { try { if (!localStorage.getItem('bangju.pickedTop')) { localStorage.setItem('bangju.pickedTop', '0'); localStorage.setItem('bangju.panel', 'all'); localStorage.setItem('bangju.folderView', '0'); } } catch {} });
    await page.setViewport({ width: 1300, height: 1000, deviceScaleFactor: 1 });
    await page.goto(`${base}/bangju/archive`, { waitUntil: 'domcontentloaded' });
    await page.type('#password', 'test1234');
    await page.click('#loginButton');
    await page.waitForFunction(() => document.querySelectorAll('#list .row, #list .tile').length > 0, { timeout: 15000 });
    const text = sel => page.$eval(`#${sel}`, item => item.textContent.replace(/\s+/g, ' ').trim());
    const visible = sel => page.$eval(`#${sel}`, item => !item.classList.contains('hidden') && getComputedStyle(item).display !== 'none');
    const press = sel => page.$eval(sel, item => item.click());
    const open = sel => page.$eval(`#${sel}`, box => box.open);
    const rows = () => page.$$eval('#list .row .name', items => items.map(item => item.textContent).sort().join(','));
    const found = () => page.$$eval('#lookList .find', items => items.map(item => item.querySelector('b').textContent + ' @ ' + item.querySelector('small').textContent));
    const give = async file => {
        const input = await page.$('#lookFile');
        await input.uploadFile(file);
        const name = path.basename(file);
        await until(async () => { const said = await text('lookStatus'); return said.includes(name) && !said.includes('읽는 중') && !said.includes('준비를 하는 중'); });
        return { said: await text('lookStatus'), lines: await found() };
    };
    const lineOf = (result, name) => result.lines.find(line => line.startsWith(name + ' @ ')) || '';

    ok('the page offers to find a bot by a picture or a card', await visible('lookChip') && (await text('lookChip')) === '그림·카드로 봇 찾기');
    await press('#lookChip');
    await page.waitForFunction(() => document.getElementById('lookDialog').open);

    const same = await give(paths.same);
    ok('a picture (smaller, another format) finds the bot whose cover it is, and says where that bot is', same.lines.length === 1 && lineOf(same, 'Bot 0003') === 'Bot 0003 @ 보관함 — 그림이 거의 같음'
        && same.said === '"same.jpg" (그림)와 같거나 비슷한 봇 1개.', `${same.said} / ${same.lines.join(' | ')}`);
    const png = await give(paths.cardPng);
    ok('a PNG bot card is compared both ways: its picture, and the card text kept inside it (whatever the card is called)', png.lines.length === 2 && lineOf(png, 'Bot 0006') === 'Bot 0006 @ 쓰는 것 — 그림이 거의 같음'
        && lineOf(png, 'Bot 0002') === 'Bot 0002 @ 보관함 — 내용이 거의 같음 100%' && png.said.startsWith('"card.png" (봇 카드(PNG))와 같거나 비슷한 봇 2개'), `${png.said} / ${png.lines.join(' | ')}`);
    const charx = await give(paths.charx);
    const fourth = lineOf(charx, 'Bot 0004');
    ok('a CHARX is opened here: the card inside finds the bot with (mostly) that text and that name, its icon finds the bot with that cover', charx.lines.length === 2 && lineOf(charx, 'Bot 0003') === 'Bot 0003 @ 보관함 — 그림이 거의 같음'
        && /^Bot 0004 @ 보관함 — 내용이 (비슷함|거의 같음) \d+% · 이름이 같음$/.test(fourth) && charx.said.startsWith('"card.charx" (봇 카드(CHARX))'), `${charx.said} / ${charx.lines.join(' | ')}`);
    const json = await give(paths.json);
    ok('a card as JSON is compared by its text and name', json.lines.length === 1 && lineOf(json, 'Bot 0005') === 'Bot 0005 @ 보관함 — 내용이 거의 같음 100% · 이름이 같음', `${json.said} / ${json.lines.join(' | ')}`);
    const other = await give(paths.other);
    ok('a picture no bot has: the page says so, and shows the nearest covers as "may be another picture"', other.said.includes('표지가 비슷한 봇은 없어서, 가장 가까운 것을 보여 줍니다') && other.lines.length === 2
        && other.lines.every(line => line.endsWith('그림이 가장 가까움(다른 그림일 수 있음)')), `${other.said} / ${other.lines.join(' | ')}`);
    const note = await give(paths.note);
    ok('a file that is neither is refused with a plain sentence', note.said.startsWith('이 파일은 읽지 못했습니다.') && note.lines.length === 0, note.said);

    // --- "목록에서 보기": to the bot's tab, narrowed to it
    await give(paths.json);
    await page.$eval('#lookList .find .jump', button => button.click());
    await page.waitForFunction(() => !document.getElementById('lookDialog').open && document.querySelectorAll('#list .row').length === 1, { timeout: 15000 });
    ok('"목록에서 보기" closes the window and shows that bot in its tab', (await rows()) === 'Bot 0005' && await page.$eval('#search', box => box.value) === 'Bot 0005' && await page.$eval('#tabArchived', b => b.getAttribute('aria-selected') === 'true' || b.classList.contains('active')),
        `${await rows()} / ${await page.$eval('#search', box => box.value)}`);
    await page.$eval('#search', box => { box.value = ''; box.dispatchEvent(new Event('input')); });
    await sleep(400);

    // --- a file dropped anywhere on the page
    await page.evaluate(async (encoded) => {
        const bytes = Uint8Array.from(atob(encoded), letter => letter.charCodeAt(0));
        const carried = new DataTransfer();
        carried.items.add(new File([bytes], 'dropped.jpg', { type: 'image/jpeg' }));
        document.body.dispatchEvent(new DragEvent('dragover', { dataTransfer: carried, bubbles: true, cancelable: true }));
        document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: carried, bubbles: true, cancelable: true }));
    }, sameJpg.toString('base64'));
    await page.waitForFunction(() => document.getElementById('lookDialog').open, { timeout: 10000 });
    await until(async () => (await text('lookStatus')).startsWith('"dropped.jpg" (그림)와'));
    ok('a file dropped on the page opens the window and is looked for at once', (await found()).join() === 'Bot 0003 @ 보관함 — 그림이 거의 같음', `${await text('lookStatus')} / ${(await found()).join(' | ')}`);
    await press('#lookCancel');
    await sleep(300);

    // --- several files at once: each gets its own heading, in the order given; one that cannot be read does not stop the rest
    const heads = () => page.$$eval('#lookList .look-head', items => items.map(item => item.textContent.replace(/\s+/g, ' ').trim()));
    await press('#lookChip');
    await page.waitForFunction(() => document.getElementById('lookDialog').open);
    await (await page.$('#lookFile')).uploadFile(paths.same, paths.cardPng, paths.other, paths.note);
    await until(async () => (await text('lookStatus')).startsWith('넣은 것 4개'));
    await until(async () => (await text('lookWait')) === '');
    const manyHeads = await heads();
    ok('several files at once: each is looked for and listed under its own heading, and the count of each kind is said', (await text('lookStatus')) === '넣은 것 4개: 같거나 비슷한 봇이 있는 것 2개, 없는 것 1개, 읽지 못한 것 1개.'
        && manyHeads.length === 4 && manyHeads[0] === '"same.jpg" (그림) — 같거나 비슷한 봇 1개' && manyHeads[1] === '"card.png" (봇 카드(PNG)) — 같거나 비슷한 봇 2개'
        && manyHeads[2] === '"other.png" (그림) — 비슷한 봇 없음 (갖고 있지 않은 봇으로 보입니다)' && manyHeads[3].startsWith('"note.txt" — 이 파일은 읽지 못했습니다.')
        && (await found()).join(' | ') === 'Bot 0003 @ 보관함 — 그림이 거의 같음 | Bot 0006 @ 쓰는 것 — 그림이 거의 같음 | Bot 0002 @ 보관함 — 내용이 거의 같음 100%',
        `${await text('lookStatus')} / ${manyHeads.join(' | ')} / ${(await found()).join(' | ')}`);
    await press('#lookCancel');
    await sleep(300);
    // several files dropped on the page at once
    await page.evaluate(async (first, second) => {
        const bytes = encoded => Uint8Array.from(atob(encoded), letter => letter.charCodeAt(0));
        const carried = new DataTransfer();
        carried.items.add(new File([bytes(first)], 'one.jpg', { type: 'image/jpeg' }));
        carried.items.add(new File([bytes(second)], 'two.png', { type: 'image/png' }));
        document.body.dispatchEvent(new DragEvent('dragover', { dataTransfer: carried, bubbles: true, cancelable: true }));
        document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: carried, bubbles: true, cancelable: true }));
    }, sameJpg.toString('base64'), (await pattern(2, 200, 200)).toString('base64'));
    await page.waitForFunction(() => document.getElementById('lookDialog').open, { timeout: 10000 });
    await until(async () => (await text('lookStatus')).startsWith('넣은 것 2개'));
    ok('several files dropped at once are all looked for', (await heads()).join(' | ') === '"one.jpg" (그림) — 같거나 비슷한 봇 1개 | "two.png" (그림) — 같거나 비슷한 봇 1개'
        && (await found()).join(' | ') === 'Bot 0003 @ 보관함 — 그림이 거의 같음 | Bot 0006 @ 쓰는 것 — 그림이 거의 같음', `${await text('lookStatus')} / ${(await heads()).join(' | ')} / ${(await found()).join(' | ')}`);
    await press('#lookCancel');
    await sleep(300);

    // --- from bots one already has (no file): pick bots, "비슷한 봇 찾기". A bot in use gets the text of a kept bot first,
    // another one a text nobody else has (the other seeded bots share most of their text).
    const fresh = await client(base).login();
    const now = await fresh.readDb();
    const spot = name => now.db.characters.findIndex(c => c.name === name);
    const patched = await fresh.patchDb([
        { op: 'replace', path: `/characters/${spot('Bot 0007')}/desc`, value: texts['Bot 0002'] },
        { op: 'replace', path: `/characters/${spot('Bot 0008')}/desc`, value: textOf('여덟째', 640, 86028121) },
    ], serverHash(now.db));
    ok('(the two bots in use were given their new texts)', patched.status === 200 && spot('Bot 0007') >= 0 && spot('Bot 0008') >= 0, `${patched.status} ${spot('Bot 0007')} ${spot('Bot 0008')}`);
    const seen = (await fresh.get('/api/bangju/archive')).json;
    const idOf = (where, name) => seen[where].find(c => c.name === name).id;
    // (the server reads the changed bots again before their texts can be compared)
    await until(async () => {
        const got = (await fresh.post('/api/bangju/archive/look', { items: [{ bot: { tab: 'active', id: idOf('active', 'Bot 0007') } }, { bot: { tab: 'active', id: idOf('active', 'Bot 0008') } }] })).json;
        return !got.reading && got.answers[0].cards.length === 1 && got.answers[0].cards[0].id === idOf('archived', 'Bot 0002') && got.answers[1].cards.length === 0;
    });
    await press('#tabActive');
    await sleep(400);
    ok('with nothing picked, the button waits', await page.$eval('#lookPickedButton', button => button.disabled && !button.classList.contains('hidden')));
    const pick = name => page.evaluate(wanted => { const row = [...document.querySelectorAll('#list .row')].find(one => one.querySelector('.name').textContent === wanted); row.querySelector('input[type=checkbox]').click(); }, name);
    await pick('Bot 0007');
    await press('#lookPickedButton');
    await page.waitForFunction(() => document.getElementById('lookDialog').open, { timeout: 10000 });
    await until(async () => (await text('lookStatus')).startsWith('"Bot 0007" (쓰는 봇)과 같거나') && (await text('lookWait')) === '');
    ok('a picked bot in use is looked for without any file: the kept bot with the same text is found, the bot itself is not listed', (await text('lookStatus')) === '"Bot 0007" (쓰는 봇)과 같거나 비슷한 다른 봇 1개.'
        && /^Bot 0002 @ 보관함 — 내용이 거의 같음 \d+%$/.test((await found()).join(' | ')), `${await text('lookStatus')} / ${(await found()).join(' | ')}`);
    await press('#lookCancel');
    await sleep(300);
    await pick('Bot 0008');
    await press('#lookPickedButton');
    await page.waitForFunction(() => document.getElementById('lookDialog').open, { timeout: 10000 });
    await until(async () => (await text('lookStatus')).startsWith('넣은 것 2개') && (await text('lookWait')) === '');
    ok('two picked bots: each under its own heading; one that has no look-alike says so', (await text('lookStatus')) === '넣은 것 2개: 같거나 비슷한 봇이 있는 것 1개, 없는 것 1개.'
        && (await heads()).slice().sort().join(' | ') === '"Bot 0007" (쓰는 봇) — 같거나 비슷한 다른 봇 1개 | "Bot 0008" (쓰는 봇) — 비슷한 다른 봇 없음 (표지가 없어 글만 견줌)', `${await text('lookStatus')} / ${(await heads()).join(' | ')}`);
    await press('#lookCancel');
    await sleep(300);
    await press('#selectNone');
    await press('#tabArchived');
    await sleep(400);

    // --- pressing a scroll bar is not pressing empty ground (Firefox reports the mouse to the page while a scroll bar is dragged)
    const dragged = await page.evaluate(() => {
        const root = document.documentElement;
        const fire = (type, x, y, target) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'mouse', button: 0, buttons: 1, clientX: x, clientY: y }));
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
        const ground = document.querySelector('main') || document.body;  // and real ground still starts the rectangle
        fire('pointerdown', 6, 300, ground);
        fire('pointermove', 80, 420, document.body);
        result.ground = Boolean(document.querySelector('.marquee'));
        fire('pointerup', 80, 420, document.body);
        // a release the page never heard of (let go outside the window): moving afterwards, with no button held, picks nothing
        const loose = (type, x, y, target) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'mouse', button: 0, buttons: type === 'pointerdown' ? 1 : 0, clientX: x, clientY: y }));
        document.getElementById('selectNone').click();
        loose('pointerdown', 6, 300, ground);
        loose('pointermove', 400, 700, document.body);
        loose('pointermove', 500, 900, document.body);
        result.loose = Boolean(document.querySelector('.marquee'));
        result.loosePicked = document.querySelectorAll('#list .row.picked').length;
        return result;
    });
    ok('dragging a scroll bar does not start picking by rectangle; dragging on empty ground still does', dragged.beside === false && dragged.over === false && dragged.picked === 0 && dragged.ground === true, JSON.stringify(dragged));
    ok('moving the mouse with no button held never picks (a release the page missed)', dragged.loose === false && dragged.loosePicked === 0, JSON.stringify(dragged));
    await press('#selectNone');
    ok('no script errors', errors.length === 0, errors.join(' | '));
    await browser.close();
    fs.rmSync(files, { recursive: true, force: true });
})().catch(e => { console.error('TEST CRASHED', e); process.exit(1); });
