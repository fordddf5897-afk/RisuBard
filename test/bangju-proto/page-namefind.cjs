'use strict';
// 보관함 화면의 "이름으로 Realm에서 찾기", 실제 브라우저(Realm은 가짜 응답):
//   Realm 번호가 없고 Realm 아이디가 빈 보관 봇만 대상, 누르기 전에는 아무것도 나가지 않음, 이름이 완전히 같은 작품만 후보,
//   설명까지 같으면 "거의 확실"로 미리 체크, 이름만 같으면 체크 없이 보여 주기만, 같은 이름이 여러 사람 것이면 건너뜀,
//   체크한 것만 적기, 넘긴 봇 기억, 로그인·주소를 안 보내는지.
// 사용: node page-namefind.cjs <base> <root>   (서버는 BANGJU_ARCHIVE_SETTLE=now, seed2 자료 12개)
const fs = require('node:fs'); const path = require('node:path');
const puppeteer = require('puppeteer-core');
const { client, serverHash } = require('./h.cjs');
const [base, root] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (check, ms = 20000) => { const end = Date.now() + ms; for (;;) { const got = await check(); if (got) return got; if (Date.now() > end) return got; await sleep(150); } };
(async () => {
    const tab = await client(base).login();
    const read = await tab.readDb();
    const at = name => read.db.characters.findIndex(c => c.name === name);
    const noteA = '이 작품은 Realm에 올린 것과 같은 설명을 가진 봇입니다. 설명 A';
    const noteH = '여덟째 봇의 제작자 노트입니다. Realm의 설명과 앞부분이 같습니다.';
    await tab.patchDb([
        { op: 'add', path: `/characters/${at('Bot 0001')}/creatorNotes`, value: `  ${noteA}\n` },
        { op: 'add', path: `/characters/${at('Bot 0002')}/creatorNotes`, value: '전혀 다른 설명을 가진 둘째 봇의 제작자 노트입니다.' },
        { op: 'add', path: `/characters/${at('Bot 0008')}/creatorNotes`, value: noteH + ' 그리고 뒤에 더 긴 글이 이어집니다.' },
        { op: 'add', path: `/characters/${at('Bot 0006')}/extentions`, value: { bangjuMakers: { realm: '이미있음' } } },
        { op: 'add', path: `/characters/${at('Bot 0007')}/extentions`, value: { risuRealmImportId: 'realm-7' } },
    ], serverHash(read.db));
    let list = (await tab.get('/api/bangju/archive')).json;
    const names = ['Bot 0001', 'Bot 0002', 'Bot 0003', 'Bot 0004', 'Bot 0005', 'Bot 0006', 'Bot 0007', 'Bot 0008', 'Bot 0009'];
    await tab.post('/api/bangju/archive/move', { ids: names.map(name => list.active.find(c => c.name === name).id), direction: 'archive' });
    list = (await tab.get('/api/bangju/archive')).json;
    const id = name => list.archived.find(c => c.name === name).id;
    const card = name => JSON.parse(fs.readFileSync(path.join(root, 'risubard/bangju-archive/characters', id(name), 'metadata.json'), 'utf8'));
    const realmOf = name => card(name).extentions?.bangjuMakers?.realm || '-';

    // what the stand-in for Realm answers, by the name searched for and by "adult works too" (nsfw)
    const entry = (name, author, desc, more = {}) => ({ id: `id-${author}`, name, desc, authorname: author, img: `pic/${author}.png`, tags: [], download: '10', type: 'normal', ...more });
    const realm = (name, nsfw) => {
        if (name === 'Bot 0001') return [entry('Bot 0001', 'author_a', noteA), entry('Bot 0001 외전', 'someone', '다른 작품')];
        if (name === 'Bot 0002') return { cards: [entry('Bot 0002', 'author_b', 'Realm에 적힌 설명은 봇의 것과 다릅니다. 길이는 충분합니다.')] };
        if (name === 'Bot 0003') return [entry('Bot 0003', 'x1', '첫째 사람의 작품 설명입니다. 길이는 충분합니다.'), entry('Bot 0003', 'x2', '둘째 사람의 작품 설명입니다. 길이는 충분합니다.')];
        if (name === 'Bot 0004') return [entry('Bot 0004 v2', 'near', '이름이 비슷하지만 같지 않습니다.'), entry('Bot 00040', 'near2', '이것도 다릅니다.')];
        if (name === 'Bot 0005') return nsfw ? [] : [entry('Bot 0005', 'author_e', '전체 이용가 목록에만 나오는 작품입니다.')];
        if (name === 'Bot 0008') return [entry('Bot 0008', 'other_h', '같은 이름의 다른 사람 작품입니다. 설명이 다릅니다.'), entry('Bot 0008', 'author_h', noteH)];
        if (name === 'Bot 0009') return [entry('BOT   0009', 'author_i', '대소문자와 띄어쓰기만 다른 이름입니다.', { authorname: undefined, creatorName: 'author_i' })];
        return [];
    };

    const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('dialog', dialog => dialog.accept());
    await page.evaluateOnNewDocument(() => { try { if (!localStorage.getItem('bangju.pickedTop')) { localStorage.setItem('bangju.pickedTop', '0'); localStorage.setItem('bangju.panel', 'all'); localStorage.setItem('bangju.sort', 'size'); localStorage.setItem('bangju.folderView', '0'); } } catch {} });
    const asked = [];
    let refuse = false;   // the stand-in for Realm answers every search with an error
    let turnedAway = false;   // this server turns the question away (RisuBard 1.1: no sign-in cookie)
    await page.setRequestInterception(true);
    page.on('request', request => {
        const url = request.url();
        if (url.includes('/hub-proxy/resource/')) return request.respond({ status: 404, contentType: 'text/plain', body: '' });
        const hit = url.match(/\/hub-proxy\/realm\/(.+)$/);
        if (!hit) return request.continue();
        const said = decodeURIComponent(hit[1]);
        const name = (said.match(/^search==(.*) __shared&&page==0&&nsfw==(true|false)&&sort==recommended&&web==other$/) || [])[1];
        const nsfw = said.includes('nsfw==true');
        asked.push({ said, name, nsfw, headers: request.headers() });
        if (turnedAway) return request.respond({ status: 401, contentType: 'text/plain', body: '' });
        if (refuse) return request.respond({ status: 503, contentType: 'text/plain', body: 'unavailable' });
        return request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(realm(name, nsfw)) });
    });
    await page.setViewport({ width: 1400, height: 1400, deviceScaleFactor: 1 });
    await page.goto(`${base}/bangju/archive`, { waitUntil: 'domcontentloaded' });
    await page.type('#password', 'test1234');
    await page.click('#loginButton');
    await page.waitForFunction(() => document.querySelectorAll('#list .row, #list .tile').length > 0, { timeout: 15000 });
    const text = sel => page.$eval(`#${sel}`, item => item.textContent.replace(/\s+/g, ' ').trim());
    const visible = sel => page.$eval(`#${sel}`, item => !item.classList.contains('hidden') && getComputedStyle(item).display !== 'none');
    const press = sel => page.evaluate(wanted => document.querySelector(wanted).click(), sel);
    const open = sel => page.$eval(`#${sel}`, box => box.open);
    const done = words => until(async () => (await text('editNote')).includes(words));
    // the lines of the window: [bot, checked?, mark, by, link] for a found one, the whole sentence for a skipped one
    const finds = () => page.$$eval('#nameFindList .find', items => items.map(item => (item.classList.contains('skip') ? item.textContent.trim()
        : [item.querySelector('b').textContent, item.querySelector('input').checked ? 'checked' : 'open', item.querySelector('small').textContent.slice(0, 5), item.querySelectorAll('b')[1].textContent, item.querySelector('a').href + ' ' + item.querySelector('a').rel].join(' | '))));
    const tick = name => page.$$eval('#nameFindList .find', (items, wanted) => { const row = items.find(item => !item.classList.contains('skip') && item.querySelector('b').textContent === wanted); row.querySelector('input').click(); }, name);

    await press('#tabArchived');
    await until(() => visible('nameFindChip'));
    ok('bots with no Realm number and no Realm id are counted on a chip (not one that has a Realm id, nor one with a Realm number)', (await text('nameFindChip')) === '이름으로 Realm에서 찾기 7개', await text('nameFindChip'));

    // --- the terms first, then the window; nothing goes out before "찾기"
    await press('#nameFindChip');
    await page.waitForFunction(() => document.getElementById('tosDialog').open);
    await press('#tosAccept');
    await page.waitForFunction(() => document.getElementById('nameFindDialog').open);
    await sleep(400);
    ok('after the terms are accepted the window opens, and nothing has gone to Realm yet', asked.length === 0 && (await text('nameFindStatus')).startsWith('찾을 봇 7개.') && (await text('nameFindStatus')).includes('누르기 전에는 아무것도 나가지 않습니다')
        && (await text('nameFindStart')) === '7개 찾기' && await page.$eval('#nameFindApply', b => b.disabled), `${asked.length} / ${await text('nameFindStatus')} / ${await text('nameFindStart')}`);
    await press('#nameFindStart');
    await until(async () => (await text('nameFindStatus')).startsWith('이번에 찾아 본 봇 7개'), 40000);
    const lines = await finds();
    const status = await text('nameFindStatus');
    ok('each bot is searched by its name; only works with exactly the same name count', status === '이번에 찾아 본 봇 7개: 후보를 찾은 봇 5개, Realm에서 못 찾은 봇 1개, 같은 이름이 여럿이라 건너뛴 봇 1개. 체크한 것만 적습니다.'
        && lines.length === 6 && [...new Set(asked.map(item => item.name))].sort().join() === 'Bot 0001,Bot 0002,Bot 0003,Bot 0004,Bot 0005,Bot 0008,Bot 0009', `${status} / ${lines.length} / ${[...new Set(asked.map(item => item.name))].sort().join()}`);
    const lineOf = name => lines.find(line => line.startsWith(name + ' ')) || '';
    ok('name and description both the same: marked "거의 확실" and ticked beforehand, with a link to the work on Realm', lineOf('Bot 0001') === 'Bot 0001 | checked | 거의 확실 | by author_a | https://realm.risuai.net/character/id-author_a noopener noreferrer', lineOf('Bot 0001'));
    ok('only the name the same: shown, not ticked', lineOf('Bot 0002') === 'Bot 0002 | open | 이름만 같 | by author_b | https://realm.risuai.net/character/id-author_b noopener noreferrer' && lineOf('Bot 0009').startsWith('Bot 0009 | open | 이름만 같 | by author_i'),
        `${lineOf('Bot 0002')} / ${lineOf('Bot 0009')}`);
    ok('the same name by several people: the one whose description matches is taken; with no such match the bot is skipped', lineOf('Bot 0008').startsWith('Bot 0008 | checked | 거의 확실 | by author_h')
        && lines.some(line => line.startsWith('Bot 0003 — 같은 이름의 작품이 Realm에 여러 사람 것으로 있어 건너뜁니다 (by x1, by x2)')) && !lines.some(line => line.startsWith('Bot 0004')), `${lineOf('Bot 0008')} / ${lines.find(line => line.startsWith('Bot 0003'))}`);
    const fifth = asked.filter(item => item.name === 'Bot 0005').map(item => item.nsfw).join();
    ok('a work that is only in the list for all ages is found with a second look', fifth === 'true,false' && lineOf('Bot 0005').startsWith('Bot 0005 | open | 이름만 같 | by author_e') && asked.filter(item => item.name === 'Bot 0001').length === 1, `${fifth} / ${lineOf('Bot 0005')}`);
    ok('only the name goes out to Realm (no login header, not this page\'s address; the sign-in cookie goes to this server only, which strips it)', asked.length > 0 && asked.every(item => item.name && !item.headers['risu-auth'] && !item.headers.referer && !item.headers.authorization),
        JSON.stringify(asked.slice(0, 2).map(item => [item.said, Object.keys(item.headers).filter(key => !key.startsWith('sec-'))])));
    ok('nothing is written yet', names.every(name => realmOf(name) === (name === 'Bot 0006' ? '이미있음' : '-')) && (await text('nameFindApply')) === '체크한 2개 적기');

    // --- only what is ticked is written
    await tick('Bot 0002');
    ok('ticking a line adds it to what will be written', (await text('nameFindApply')) === '체크한 3개 적기', await text('nameFindApply'));
    await press('#nameFindApply');
    await done('이름으로 찾아 채우기: Realm 아이디를 적은 봇 3개');
    await sleep(400);
    ok('"적기" writes the by-name of the ticked works, and no other bot', realmOf('Bot 0001') === 'author_a' && realmOf('Bot 0002') === 'author_b' && realmOf('Bot 0008') === 'author_h'
        && ['Bot 0003', 'Bot 0004', 'Bot 0005', 'Bot 0009'].every(name => realmOf(name) === '-') && realmOf('Bot 0006') === '이미있음' && !(await open('nameFindDialog')), names.map(name => `${name}=${realmOf(name)}`).join(' '));
    const skipped = await page.evaluate(() => JSON.parse(localStorage.getItem('bangju.nameFindSkipped') || '[]'));
    ok('the bots looked at and not written are remembered, so they are not searched again: the chip goes away', !(await visible('nameFindChip')) && skipped.length === 4
        && skipped.slice().sort().join() === ['Bot 0003', 'Bot 0004', 'Bot 0005', 'Bot 0009'].map(id).sort().join(), `${skipped.length}`);
    await press('#undoButton');
    await until(async () => realmOf('Bot 0001') === '-' && realmOf('Bot 0002') === '-' && realmOf('Bot 0008') === '-');
    await until(() => visible('nameFindChip'));
    ok('"방금 고친 것 되돌리기" takes the written names back (those bots can be searched again)', realmOf('Bot 0001') === '-' && (await text('nameFindChip')) === '이름으로 Realm에서 찾기 3개', await text('nameFindChip'));

    // --- the remembered bots can be brought back; picked bots narrow the search
    const before = asked.length;
    await press('#nameFindChip');
    await page.waitForFunction(() => document.getElementById('nameFindDialog').open);
    await press('#nameFindReset');
    await sleep(300);
    ok('"넘긴 봇 다시 찾기" makes them searchable again', (await text('nameFindStatus')).includes('찾을 봇 7개') && (await text('nameFindStart')) === '7개 찾기' && asked.length === before, await text('nameFindStatus'));
    await press('#nameFindCancel');
    await sleep(300);
    await page.$$eval('#list .row', items => { const row = items.find(item => item.querySelector('.name').textContent === 'Bot 0004'); row.querySelector('input[type=checkbox]').click(); });
    await sleep(300);
    ok('with bots picked, only those are searched', (await text('nameFindChip')) === '이름으로 Realm에서 찾기 1개', await text('nameFindChip'));
    await press('#nameFindChip');
    await page.waitForFunction(() => document.getElementById('nameFindDialog').open);
    await press('#nameFindStart');
    await until(async () => (await text('nameFindStatus')).startsWith('이번에 찾아 본 봇 1개'), 20000);
    ok('a bot Realm has no work of the same name for gets no line', (await finds()).length === 0 && (await text('nameFindStatus')).includes('Realm에서 못 찾은 봇 1개') && await page.$eval('#nameFindApply', b => b.disabled), await text('nameFindStatus'));
    await page.keyboard.press('Escape');
    await sleep(400);
    ok('closing the window (Esc) remembers that bot too', !(await open('nameFindDialog')) && (await page.evaluate(() => JSON.parse(localStorage.getItem('bangju.nameFindSkipped') || '[]'))).join() === id('Bot 0004'));
    // --- Realm refusing or failing is not "not found": the search stops, and those bots are not remembered as looked at
    await press('#selectNone');
    await page.evaluate(() => localStorage.removeItem('bangju.nameFindSkipped'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    if (await page.$('#password')) { await page.type('#password', 'test1234').catch(() => {}); await page.click('#loginButton').catch(() => {}); }
    await page.waitForFunction(() => document.querySelectorAll('#list .row, #list .tile').length > 0, { timeout: 15000 });
    await press('#tabArchived');
    await until(async () => (await visible('nameFindChip')) && (await text('nameFindChip')) === '이름으로 Realm에서 찾기 7개');
    refuse = true;
    const askedBefore = asked.length;
    await press('#nameFindChip');
    await page.waitForFunction(() => document.getElementById('nameFindDialog').open);
    await press('#nameFindStart');
    await until(async () => (await text('nameFindStatus')).startsWith('Realm이 답하지 않거나 거절해서 멈췄습니다'), 20000);
    await press('#nameFindCancel');
    await sleep(300);
    ok('when Realm refuses or fails, the search stops after three tries in a row and no bot is remembered as "not found"', asked.length - askedBefore === 3
        && (await page.evaluate(() => localStorage.getItem('bangju.nameFindSkipped') || '[]')) === '[]' && (await text('nameFindChip')) === '이름으로 Realm에서 찾기 7개', `${asked.length - askedBefore} / ${await page.evaluate(() => localStorage.getItem('bangju.nameFindSkipped'))} / ${await text('nameFindChip')}`);
    // --- this server turning the question away (no sign-in cookie in this browser) stops at once and says what to do
    refuse = false;
    turnedAway = true;
    const askedBeforeTurn = asked.length;
    await press('#nameFindChip');
    await page.waitForFunction(() => document.getElementById('nameFindDialog').open);
    await press('#nameFindStart');
    const turnedSaid = await until(async () => { const said = await text('nameFindStatus'); return said.startsWith('Realm에 묻지 못했습니다') ? said : ''; }, 20000);
    await press('#nameFindCancel');
    await sleep(300);
    ok('when this server turns the question away, the search stops at the first bot, says the browser must be signed in to the app, and remembers no bot as "not found"', !!turnedSaid && turnedSaid.includes('이 브라우저가 앱에 로그인돼 있어야 합니다')
        && turnedSaid.includes('"이 기기 기억하기"') && asked.length - askedBeforeTurn === 1 && (await page.evaluate(() => localStorage.getItem('bangju.nameFindSkipped') || '[]')) === '[]'
        && (await text('nameFindChip')) === '이름으로 Realm에서 찾기 7개', `${String(turnedSaid).slice(0, 70)} / asked ${asked.length - askedBeforeTurn} / ${await text('nameFindChip')}`);
    turnedAway = false;
    ok('no script errors', errors.length === 0, errors.join(' | '));
    await browser.close();
})().catch(e => { console.error('TEST CRASHED', e); process.exit(1); });
