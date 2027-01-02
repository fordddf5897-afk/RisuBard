'use strict';
// 보관함 화면의 "그림·카드로 봇 찾기", 실제 브라우저:
//   그림 파일(크기·형식이 달라도) → 그 표지의 봇, 봇 카드 PNG(그림 + 카드 글) / CHARX(압축 안의 카드와 아이콘) / JSON → 내용이 같은·비슷한 봇,
//   비슷한 것이 없을 때의 안내, 읽을 수 없는 파일, 화면에 끌어다 놓기, "목록에서 보기",
//   다른 탭의 웹 그림을 끌어다 놓기(주소만 온다: 브라우저가 직접, 안 되면 서버가 받아 온다), 찾은 봇을 목록에서 자동으로 고르기.
//   그리고 스크롤 막대를 누른 것으로 끌어서 고르기가 시작되지 않는지(파이어폭스에서 생기던 일).
// 사용: node page-lookalike.cjs <base> <root> [가짜 사이트 포트]   (서버는 BANGJU_ARCHIVE_SETTLE=now BANGJU_LOOK_FETCH_LOCAL=1, seed2 자료 12개)
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os');
const puppeteer = require('puppeteer-core');
const fflate = require('fflate');
const { client, serverHash } = require('./h.cjs');
const { pattern, cardPng } = require('./pictures.cjs');
const crypto = require('node:crypto');
const { startPictureSite } = require('./picture-site.cjs');
const { withText } = require('./pictures.cjs');
const [base, , sitePort = '7993'] = process.argv.slice(2);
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
    await page.evaluateOnNewDocument(() => { try { if (!localStorage.getItem('bangju.pickedTop')) { localStorage.setItem('bangju.pickedTop', '0'); localStorage.setItem('bangju.panel', 'all'); localStorage.setItem('bangju.sort', 'size'); localStorage.setItem('bangju.folderView', '0'); } } catch {} });
    await page.setViewport({ width: 1300, height: 1000, deviceScaleFactor: 1 });
    await page.goto(`${base}/bangju/archive`, { waitUntil: 'domcontentloaded' });
    await page.type('#password', 'test1234');
    await page.click('#loginButton');
    await page.waitForFunction(() => document.querySelectorAll('#list .row, #list .tile').length > 0, { timeout: 15000 });
    const text = sel => page.$eval(`#${sel}`, item => item.textContent.replace(/\s+/g, ' ').trim());
    const visible = sel => page.$eval(`#${sel}`, item => !item.classList.contains('hidden') && getComputedStyle(item).display !== 'none');
    const press = sel => page.evaluate(wanted => document.querySelector(wanted).click(), sel);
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
    await page.evaluate(() => document.querySelector('#lookList .find .jump').click());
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

    // --- the bots found are picked in the list (the box in the window is ticked at first). Picks belong to one tab:
    // those of the tab in view are picked; the other tab's get a button.
    const pickedNow = () => page.$$eval('#list .row.picked .name', items => items.map(item => item.textContent).sort().join(','));
    const tabNow = () => page.$eval('.tabs [aria-selected="true"], .tabs .on, .tabs [aria-pressed="true"]', item => item.id).catch(() => '');
    const pickNote = () => page.$eval('#lookPickNote', item => item.textContent.replace(/\s+/g, ' ').trim());
    const dropFiles = files => page.evaluate(list => {
        const bytes = encoded => Uint8Array.from(atob(encoded), letter => letter.charCodeAt(0));
        const carried = new DataTransfer();
        for (const [name, type, encoded] of list) carried.items.add(new File([bytes(encoded)], name, { type }));
        document.body.dispatchEvent(new DragEvent('dragover', { dataTransfer: carried, bubbles: true, cancelable: true }));
        document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: carried, bubbles: true, cancelable: true }));
    }, files);
    const twoPng = (await pattern(2, 200, 200)).toString('base64');
    await press('#tabArchived');
    await sleep(400);
    await press('#selectNone');
    await dropFiles([['one.jpg', 'image/jpeg', sameJpg.toString('base64')], ['two.png', 'image/png', twoPng]]);
    await page.waitForFunction(() => document.getElementById('lookDialog').open, { timeout: 10000 });
    await until(async () => (await pickNote()).startsWith('보관함 탭에서'));
    ok('found bots of the tab in view are picked in the list; the other tab\'s get a button', (await pickNote()) === '보관함 탭에서 1개를 골랐습니다. 창을 닫으면 목록에 골라져 있습니다. 쓰는 것 탭의 1개 고르기 (지금 탭에서 고른 1개는 풀립니다) 지금 고른 1개 모두 풀기'
        && (await pickedNow()) === 'Bot 0003' && await page.$eval('#lookAuto', box => box.checked), `${await pickNote()} / ${await pickedNow()}`);
    await press('#lookPickNote button[data-pick-tab="active"]');
    await sleep(400);
    ok('the button goes to the other tab and picks its found bots', (await pickedNow()) === 'Bot 0006' && (await pickNote()) === '쓰는 것 탭에서 1개를 골랐습니다. 창을 닫으면 목록에 골라져 있습니다. 보관함 탭의 1개 고르기 (지금 탭에서 고른 1개는 풀립니다) 지금 고른 1개 모두 풀기'
        && await page.$eval('#tabActive', item => item.getAttribute('aria-selected') === 'true' || item.classList.contains('on') || item.getAttribute('aria-pressed') === 'true'), `${await pickedNow()} / ${await pickNote()}`);
    await press('#lookCancel');
    await sleep(300);
    // from the tab that has none of them: the page goes to the tab that has, and picks there
    await press('#selectNone');
    await dropFiles([['one.jpg', 'image/jpeg', sameJpg.toString('base64')]]);
    await page.waitForFunction(() => document.getElementById('lookDialog').open, { timeout: 10000 });
    await until(async () => (await pickNote()).startsWith('보관함 탭에서'));
    ok('when the found bots are all in the other tab, the page goes there and picks them', (await pickedNow()) === 'Bot 0003' && (await pickNote()) === '보관함 탭에서 1개를 골랐습니다. 창을 닫으면 목록에 골라져 있습니다. 지금 고른 1개 모두 풀기', `${await pickedNow()} / ${await pickNote()}`);
    await press('#lookCancel');
    await sleep(300);
    // with the box unticked nothing is picked; the buttons are still offered
    await press('#selectNone');
    await press('#lookChip');
    await page.waitForFunction(() => document.getElementById('lookDialog').open);
    await press('#lookAuto');
    await (await page.$('#lookFile')).uploadFile(paths.same);
    await until(async () => (await text('lookStatus')).startsWith('"same.jpg" (그림)와 같거나') && (await pickNote()) !== '');
    ok('with "자동으로 고르기" unticked nothing is picked, and the choice is remembered', (await pickedNow()) === '' && (await pickNote()) === '보관함 탭의 1개 고르기' && await page.evaluate(() => localStorage.getItem('bangju.lookAuto')) === '0',
        `${await pickedNow()} / ${await pickNote()}`);
    await press('#lookAuto');
    await press('#lookCancel');
    await sleep(300);

    // --- each bot found comes with what is known about it: the two maker ids (or "없음", so that what is missing shows), dates, chats, size, tokens
    const factsOf = name => page.$$eval('#lookList .find', (items, wanted) => {
        const row = items.find(item => item.querySelector('b').textContent === wanted);
        return row ? [...row.querySelectorAll('small.facts')].map(line => line.textContent.replace(/\s+/g, ' ').trim()) : [];
    }, name);
    await press('#selectNone');
    await dropFiles([['one.jpg', 'image/jpeg', sameJpg.toString('base64')]]);
    await page.waitForFunction(() => document.getElementById('lookDialog').open, { timeout: 10000 });
    await until(async () => (await pickNote()).startsWith('보관함 탭에서'));
    const facts = await factsOf('Bot 0003');
    ok('a bot found is shown with its maker ids (here none yet, said so) and its other facts: when it changed, its chats, its size, its tokens', facts.length === 2 && facts[0] === 'Realm 아이디 없음 · 커뮤 아이디 없음'
        && /수정 \d+\. \d+\. \d+\./.test(facts[1]) && /채팅 \d+개/.test(facts[1]) && /\d+\.\d+MB/.test(facts[1]) && /[\d.]+k? 토큰 · 에셋 \d+장/.test(facts[1])
        && await page.$eval('#lookList .find .cover', cover => cover.offsetWidth === 64), facts.join(' || '));

    // --- picks are kept and added to (the second box of the window, ticked at first): pictures are put in one after another to gather
    //     a maker's bots, and the ids are then written for all of them at once
    const cardB64 = fs.readFileSync(paths.cardPng).toString('base64');   // its picture is Bot 0006's (in use), its card text Bot 0002's (kept)
    const firstPick = [await pickedNow(), await pickNote()];
    await dropFiles([['card.png', 'image/png', cardB64]]);               // the next one, dropped while the window is still open
    await until(async () => (await pickNote()).startsWith('보관함 탭에서 1개를 더'));
    ok('the next picture adds what it finds to what was picked before; the other tab\'s bot is offered with a warning that going there lets the picks go',
        firstPick[0] === 'Bot 0003' && (await pickedNow()) === 'Bot 0002,Bot 0003' && await page.$eval('#lookAdd', box => box.checked)
        && (await pickNote()) === '보관함 탭에서 1개를 더 골랐습니다(지금 고른 것 2개). 창을 닫으면 목록에 골라져 있습니다. 쓰는 것 탭의 1개 고르기 (지금 탭에서 고른 2개는 풀립니다) 지금 고른 2개 모두 풀기',
        `${firstPick.join(' / ')} → ${await pickedNow()} / ${await pickNote()}`);
    await dropFiles([['one.jpg', 'image/jpeg', sameJpg.toString('base64')]]);
    await until(async () => (await pickNote()).startsWith('보관함 탭에서 찾은'));
    ok('a picture whose bot is already picked changes nothing, and says so', (await pickedNow()) === 'Bot 0002,Bot 0003'
        && (await pickNote()) === '보관함 탭에서 찾은 1개는 이미 골라져 있습니다(지금 고른 것 2개). 창을 닫으면 목록에 골라져 있습니다. 지금 고른 2개 모두 풀기', `${await pickedNow()} / ${await pickNote()}`);
    await dropFiles([['two.png', 'image/png', twoPng]]);                  // found in the other tab only (Bot 0006, in use)
    await until(async () => (await pickNote()).startsWith('쓰는 것 탭의 1개 고르기'));
    ok('a bot found only in the other tab, while bots are picked here: the page stays where it is (going there would let the picks go) and offers the button', (await pickedNow()) === 'Bot 0002,Bot 0003'
        && await page.$eval('#tabArchived', item => item.getAttribute('aria-selected') === 'true') && (await pickNote()) === '쓰는 것 탭의 1개 고르기 (지금 탭에서 고른 2개는 풀립니다) 지금 고른 2개 모두 풀기', `${await pickedNow()} / ${await pickNote()}`);
    await press('#lookCancel');
    await sleep(300);
    ok('with the window closed the gathered bots are still picked, ready to be edited together', (await pickedNow()) === 'Bot 0002,Bot 0003' && (await text('selected')).includes('2개 고름'), `${await pickedNow()} / ${await text('selected')}`);
    await dropFiles([['one.jpg', 'image/jpeg', sameJpg.toString('base64')]]);
    await page.waitForFunction(() => document.getElementById('lookDialog').open, { timeout: 10000 });
    await until(async () => (await pickNote()).startsWith('보관함 탭에서 찾은'));
    await press('#lookUnpick');
    await sleep(300);
    ok('"모두 풀기" lets every pick go without closing the window (to start on the next maker)', (await pickedNow()) === '' && (await pickNote()) === '고른 것을 모두 풀었습니다.', `${await pickedNow()} / ${await pickNote()}`);
    // the box unticked: each picture's finds take the place of the picks, as before; the choice is remembered
    await press('#lookAdd');
    await dropFiles([['one.jpg', 'image/jpeg', sameJpg.toString('base64')]]);
    await until(async () => (await pickNote()).startsWith('보관함 탭에서 1개를 골랐습니다'));
    await dropFiles([['card.png', 'image/png', cardB64]]);
    await until(async () => (await pickNote()).includes('쓰는 것 탭의 1개 고르기'));
    ok('with "계속 더하기" unticked each picture\'s finds take the place of the earlier picks, and the choice is remembered', (await pickedNow()) === 'Bot 0002'
        && (await pickNote()) === '보관함 탭에서 1개를 골랐습니다. 창을 닫으면 목록에 골라져 있습니다. 쓰는 것 탭의 1개 고르기 (지금 탭에서 고른 1개는 풀립니다) 지금 고른 1개 모두 풀기'
        && await page.evaluate(() => localStorage.getItem('bangju.lookAdd')) === '0', `${await pickedNow()} / ${await pickNote()}`);
    await press('#lookAdd');
    await press('#lookCancel');
    await sleep(300);
    await press('#selectNone');

    // --- a picture dragged over from a web page in another tab: no file comes, only its address
    // (the browser and the server both start fetching at once and the first whole answer is used; "byServer" tells the server's request apart)
    const byServer = req => /Bangju/.test(req.headers['user-agent'] || '');
    // a big bot card as the app writes it: the picture (Bot 0006's cover), then assets (9MB), then the card text (Bot 0002's) at the very end
    const MB = 1024 * 1024;
    const filler = bytes => crypto.randomBytes(Math.ceil(bytes * 3 / 4)).toString('base64').slice(0, bytes);
    let bigCard = await pattern(2, 300, 300);
    for (let n = 1; n <= 3; n++) bigCard = withText(bigCard, `chara-ext-asset_:${n}`, filler(3 * MB));
    bigCard = withText(bigCard, 'ccv3', Buffer.from(JSON.stringify({ spec: 'chara_card_v3', spec_version: '3.0', data: cardData(stored('Bot 0002'), { name: '에셋이 많은 봇' }) }), 'utf8').toString('base64'));
    const site = await startPictureSite(sitePort, {
        '/open.jpg': { bytes: sameJpg, type: 'image/jpeg', cors: true, wait: req => byServer(req) ? 1500 : 0 },   // the browser may read it, and gets it first
        '/closed.jpg': { bytes: sameJpg, type: 'image/jpeg' },                                                    // other sites' pages may not read it: the server has to fetch it
        '/moved.jpg': { to: '/closed.jpg?moved=1' },
        '/page.png': { bytes: Buffer.from('<html>not a picture</html>'), type: 'text/html' },
        '/big.png': { bytes: bigCard },
        '/big-open.png': { bytes: bigCard, cors: true, refuse: byServer },                                         // only the browser can get this one
        '/slow.jpg': { bytes: await pattern(3, 200, 200, '.jpg'), type: 'image/jpeg', wait: () => 2500 },
    });
    const asked = { get length() { return site.asked.length; }, set length(value) { site.asked.length = value; }, includes: url => site.asked.some(one => one.url === url), join: (by = ',') => site.asked.map(one => one.url).join(by) };
    const sentOf = url => site.asked.filter(one => one.url === url).reduce((sum, one) => sum + one.sent, 0);
    const took = () => text('lookTook');
    const from = site.origin;
    const dropWeb = (html, list) => page.evaluate((markup, addresses) => {
        const carried = new DataTransfer();
        if (markup) carried.setData('text/html', markup);
        if (addresses) carried.setData('text/uri-list', addresses);
        const over = new DragEvent('dragover', { dataTransfer: carried, bubbles: true, cancelable: true });
        document.body.dispatchEvent(over);
        document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: carried, bubbles: true, cancelable: true }));
        return over.defaultPrevented;
    }, html, list);
    await press('#selectNone');
    const accepted = await dropWeb(`<a href="${from}/some/page"><img alt="x" src="${from}/closed.jpg?a=1&amp;b=2"></a>`, `${from}/some/page`);
    await page.waitForFunction(() => document.getElementById('lookDialog').open, { timeout: 10000 });
    await until(async () => (await text('lookStatus')).startsWith('"closed.jpg" (그림)와 같거나'));
    ok('a picture dragged from a web page is fetched (through the server when its site does not let the browser read it) and looked for; the found bot is picked', accepted === true
        && (await text('lookStatus')) === '"closed.jpg" (그림)와 같거나 비슷한 봇 1개.' && (await found()).join(' | ') === 'Bot 0003 @ 보관함 — 그림이 거의 같음' && (await pickedNow()) === 'Bot 0003'
        && asked.includes('/closed.jpg?a=1&b=2') && /^받는 데 \d+\.\d초\(서버가 받음, \d+KB\) · 비교하는 데 \d+\.\d초\.$/.test(await took()),
        `${await text('lookStatus')} / ${(await found()).join(' | ')} / ${await pickedNow()} / ${asked.join(' ')} / ${await took()}`);
    await press('#lookCancel');
    await sleep(300);
    asked.length = 0;
    await dropWeb('', `${from}/open.jpg`);
    await page.waitForFunction(() => document.getElementById('lookDialog').open, { timeout: 10000 });
    await until(async () => (await text('lookStatus')).startsWith('"open.jpg" (그림)와 같거나'));
    ok('where the site lets the browser read the picture, the browser\'s own download is used when it is the first to finish (only the address ends in a picture\'s name)', (await found()).join(' | ') === 'Bot 0003 @ 보관함 — 그림이 거의 같음'
        && (await took()).startsWith('받는 데 ') && (await took()).includes('(이 브라우저가 직접 받음, '), `${asked.join(' ')} / ${await took()}`);
    await press('#lookCancel');
    await sleep(300);
    await dropWeb(`<img src="${from}/moved.jpg">`, `${from}/moved.jpg`);
    await page.waitForFunction(() => document.getElementById('lookDialog').open, { timeout: 10000 });
    await until(async () => (await text('lookStatus')).startsWith('"moved.jpg" (그림)와 같거나'));
    ok('a picture that the site hands on to another address is followed', (await found()).join(' | ') === 'Bot 0003 @ 보관함 — 그림이 거의 같음' && asked.includes('/closed.jpg?moved=1'), asked.join(' '));
    await press('#lookCancel');
    await sleep(300);
    await dropWeb(`<img src="${from}/page.png">`, `${from}/page.png`);
    await page.waitForFunction(() => document.getElementById('lookDialog').open, { timeout: 10000 });
    await until(async () => (await text('lookStatus')).startsWith('끌어다 놓은 그림을 받아 오지 못했습니다'));
    ok('what is at the address is no picture: said so, with what to do instead', (await text('lookStatus')) === '끌어다 놓은 그림을 받아 오지 못했습니다: 그 주소에 있는 것이 그림이 아닙니다. 그림을 저장한 뒤 그 파일을 넣어 주세요.', await text('lookStatus'));
    await press('#lookCancel');
    await sleep(300);
    await dropWeb(`<img src="${from}/gone.jpg">`, `${from}/gone.jpg`);
    await page.waitForFunction(() => document.getElementById('lookDialog').open, { timeout: 10000 });
    await until(async () => (await text('lookStatus')).startsWith('끌어다 놓은 그림을 받아 오지 못했습니다'));
    ok('a picture the site does not give: said so', (await text('lookStatus')).startsWith('끌어다 놓은 그림을 받아 오지 못했습니다: 그 사이트가 그림을 내주지 않았습니다'), await text('lookStatus'));
    await press('#lookCancel');
    await sleep(300);
    // a big bot card (assets inside): only the picture and the card text are fetched, not the assets, so it is over at once
    asked.length = 0;
    await press('#selectNone');
    await dropWeb(`<img src="${from}/big.png">`, `${from}/big.png`);
    await page.waitForFunction(() => document.getElementById('lookDialog').open, { timeout: 10000 });
    await until(async () => (await text('lookStatus')).startsWith('"big.png" (봇 카드(PNG))와 같거나') && (await took()) !== '');
    const bigLines = (await found()).join(' | ');
    ok('a big bot card dragged from a web page: its picture and its card text are both compared', bigLines.includes('Bot 0006 @ 쓰는 것 — 그림이 거의 같음') && bigLines.includes('Bot 0002 @ 보관함 — 내용이 거의 같음 100%'), `${await text('lookStatus')} / ${bigLines}`);
    ok('and only a small part of the file was fetched (the picture, then the end of the file for the card text); the window says so', bigCard.length > 9 * MB && sentOf('/big.png') < 3 * MB
        && (await took()).includes('(서버가 받음, ') && (await took()).endsWith(`파일이 커서(전체 ${(bigCard.length / MB).toFixed(2)}MB) 그림과 카드 글만 받았습니다(에셋은 받지 않음).`),
        `sent ${(sentOf('/big.png') / MB).toFixed(2)}MB of ${(bigCard.length / MB).toFixed(2)}MB / ${await took()}`);
    await press('#lookCancel');
    await sleep(300);
    // the same card where only the browser can fetch: the browser also stops once the picture is in; the card text (at the end of the file) is not fetched, and that is said
    asked.length = 0;
    await dropWeb(`<img src="${from}/big-open.png">`, `${from}/big-open.png`);
    await page.waitForFunction(() => document.getElementById('lookDialog').open, { timeout: 10000 });
    await until(async () => (await text('lookStatus')).startsWith('"big-open.png" (그림)와 같거나') && (await took()) !== '');
    ok('a big card that only the browser can fetch: the browser stops once the picture is in, the picture is compared, and the window says the card text was not', (await found()).join(' | ') === 'Bot 0006 @ 쓰는 것 — 그림이 거의 같음'
        && sentOf('/big-open.png') < 3 * MB && (await took()).includes('(이 브라우저가 직접 받음, ') && (await took()).endsWith('그림 부분만 받았습니다. 카드 글은 받지 못해 그림만 비교했습니다(글까지 비교하려면 파일을 내려받아 넣어 주세요).'),
        `${(await found()).join(' | ')} / sent ${(sentOf('/big-open.png') / MB).toFixed(2)}MB / ${await took()}`);
    await press('#lookCancel');
    await sleep(300);
    // another picture dropped while one is still being fetched: the first is given up, the second is shown
    await dropWeb(`<img src="${from}/slow.jpg">`, `${from}/slow.jpg`);
    await page.waitForFunction(() => document.getElementById('lookDialog').open, { timeout: 10000 });
    await sleep(1200);
    const waiting = await text('lookStatus');
    await dropWeb(`<img src="${from}/closed.jpg">`, `${from}/closed.jpg`);
    await until(async () => (await text('lookStatus')).startsWith('"closed.jpg" (그림)와 같거나'));
    await sleep(2200);
    ok('while a picture is being fetched the window counts the seconds; a picture dropped meanwhile takes its place', /^끌어다 놓은 그림을 받아 오는 중입니다… \d초$/.test(waiting)
        && (await text('lookStatus')) === '"closed.jpg" (그림)와 같거나 비슷한 봇 1개.' && (await found()).join(' | ') === 'Bot 0003 @ 보관함 — 그림이 거의 같음', `${waiting} → ${await text('lookStatus')}`);
    await press('#lookCancel');
    await sleep(300);
    await dropWeb('<a href="x">a link, no picture</a>', `${from}/some/page`);
    await sleep(600);
    ok('a link that is no picture dragged onto the page opens nothing', !(await page.$eval('#lookDialog', dialog => dialog.open)));
    // something of this very page dragged about (one of its own pictures or links) is not a picture brought from elsewhere.
    // (The page marks what is dragged from it; what comes from another tab has no such mark.)
    const own = await page.evaluate(address => {
        const fresh = () => { const data = new DataTransfer(); data.setData('text/uri-list', address); data.setData('text/html', `<img src="${address}">`); return data; };
        const source = document.querySelector('#list .row') || document.body;
        const carried = fresh();
        source.dispatchEvent(new DragEvent('dragstart', { dataTransfer: carried, bubbles: true, cancelable: true }));
        const during = new DragEvent('dragover', { dataTransfer: carried, bubbles: true, cancelable: true });
        document.body.dispatchEvent(during);
        document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: carried, bubbles: true, cancelable: true }));
        const opened = document.getElementById('lookDialog').open;
        // no "dragend" ever comes for that drag (as happens when what was dragged is gone from the page): a picture from elsewhere is still taken
        const after = new DragEvent('dragover', { dataTransfer: fresh(), bubbles: true, cancelable: true });
        document.body.dispatchEvent(after);
        return { marked: [...carried.types].includes('application/x-bangju-own'), during: during.defaultPrevented, opened, after: after.defaultPrevented };
    }, `${from}/open.jpg`);
    ok('a drag that began inside this page is left alone; one from elsewhere is taken even if the page never heard that the earlier drag ended', own.marked && own.during === false && own.opened === false && own.after === true, JSON.stringify(own));

    // --- a picture from elsewhere is always taken by the page, also when the search cannot start right now.
    // (Left to the browser, the picture would be opened: the page is left, or a new tab opens.)
    // Requests are held back here to keep the page busy for a while.
    const held = { path: '', ms: 0, released: 0 };
    const holdBack = async request => {
        if (held.path && request.method() === 'POST' && request.url().endsWith(held.path)) { await sleep(held.ms); held.released = Date.now(); }
        return request.continue();
    };
    await page.setRequestInterception(true);
    page.on('request', holdBack);
    const tabBefore = await page.evaluate(() => (document.querySelector('.tabs [aria-selected="true"]') || {}).id || '');
    // while a cell of the table is being saved (a second or two on a NAS): the search starts all the same — it only reads
    await press('#tabArchived');
    await sleep(400);
    await press('#viewTable');
    await page.waitForFunction(() => document.querySelector('#list tr.row input[data-kind="realm"]'), { timeout: 10000 });
    held.path = '/api/bangju/archive/makers/edit';
    held.ms = 2500;
    held.released = 0;
    const realmCell = () => page.evaluateHandle(() => [...document.querySelectorAll('#list tr.row')].find(row => row.querySelector('.name').textContent === 'Bot 0003').querySelector('input[data-kind="realm"]'));
    await page.evaluate(input => { input.value = 'someone'; input.dispatchEvent(new Event('change')); }, await realmCell());
    await sleep(300);
    const duringSave = await dropWeb(`<img src="${from}/closed.jpg">`, `${from}/closed.jpg`);
    await until(async () => (await page.$eval('#lookDialog', dialog => dialog.open)) && (await text('lookStatus')).startsWith('"closed.jpg" (그림)와 같거나'), 2000);
    const foundDuringSave = [await text('lookStatus'), held.released === 0];
    ok('dropped while a cell is being saved: taken, and looked for at once (the result is there before the save is over)', duringSave === true && foundDuringSave[0] === '"closed.jpg" (그림)와 같거나 비슷한 봇 1개.' && foundDuringSave[1] === true,
        `${duringSave} / ${foundDuringSave.join(' / ')}`);
    await until(() => held.released > 0, 6000);
    await sleep(600);
    ok('and the cell is saved all the same', (await page.evaluate(input => input.value + (input.classList.contains('saving') ? ' (saving)' : ''), await realmCell())) === 'someone');
    await press('#lookCancel');
    await sleep(300);
    // while something longer is under way (here: "다시 확인" held back): taken, and looked for as soon as that is over
    held.path = '/api/bangju/archive/recheck';
    held.ms = 2000;
    held.released = 0;
    await press('#recheckButton');
    await sleep(300);
    const duringWork = await dropWeb(`<img src="${from}/closed.jpg">`, `${from}/closed.jpg`);
    await sleep(500);
    const waitingNote = [await page.$eval('#lookDialog', dialog => dialog.open), await text('editNote'), held.released === 0];
    await until(async () => (await page.$eval('#lookDialog', dialog => dialog.open)) && (await text('lookStatus')).startsWith('"closed.jpg" (그림)와 같거나'), 15000);
    ok('dropped while something else is under way: taken, the page says it will look once that is over, and it does', duringWork === true && waitingNote[0] === false && waitingNote[1] === '하던 작업이 끝나면 바로 찾습니다…' && waitingNote[2] === true
        && held.released > 0 && (await text('lookStatus')) === '"closed.jpg" (그림)와 같거나 비슷한 봇 1개.', `${duringWork} / ${waitingNote.join(' / ')} / ${await text('lookStatus')}`);
    ok('the bot found now shows the id that was just written for it', (await factsOf('Bot 0003'))[0] === 'Realm 아이디 someone · 커뮤 아이디 없음'
        && await page.$eval('#lookList .find small.facts.ids .has', part => part.textContent) === 'Realm 아이디 someone', (await factsOf('Bot 0003')).join(' || '));
    await press('#lookCancel');
    await sleep(300);
    held.path = '';
    page.off('request', holdBack);
    await page.setRequestInterception(false);
    await press('#viewCards');
    if (tabBefore) await press('#' + tabBefore);
    await sleep(500);
    // while another window of the page is open: taken (not opened by the browser), not looked for, and the page says why
    await page.evaluate(() => document.getElementById('catalogDialog').showModal());
    const duringWindow = await dropWeb(`<img src="${from}/closed.jpg">`, `${from}/closed.jpg`);
    await sleep(500);
    ok('dropped while another window is open: taken, nothing is started, and the page says to close that window first', duringWindow === true && !(await page.$eval('#lookDialog', dialog => dialog.open))
        && (await text('editNote')) === '다른 창이 열려 있어 그림으로 찾기를 시작하지 못했습니다. 그 창을 닫은 뒤 그림을 다시 놓아 주세요.', `${duringWindow} / ${await text('editNote')}`);
    await page.evaluate(() => document.getElementById('catalogDialog').close());
    await sleep(200);
    await site.close();
    await press('#selectNone');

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
