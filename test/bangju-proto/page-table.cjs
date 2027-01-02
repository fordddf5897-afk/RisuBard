'use strict';
// 보관함 화면의 둘째 묶음, 실제 브라우저:
//   표 보기(한 줄에 봇 하나, 머리글로 정렬, Realm·커뮤 칸에 바로 적기, 칸의 ✎로 그 봇 하나만 태그·폴더 고치기),
//   비슷한 봇 묶음에서 하나만 남기고 고르기(중복 정리), Realm 아이디 채우기(Realm 번호로만, 약관 동의가 있을 때만),
//   "태그 → 만든 사람" 버튼의 자리, 목록·그림 내려받기.
// 사용: node page-table.cjs <base> <root>   (서버는 BANGJU_ARCHIVE_SETTLE=now, seed2 자료 12개)
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os');
const puppeteer = require('puppeteer-core');
const fflate = require('fflate');
const { client, serverHash } = require('./h.cjs');
const [base, root] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (check, ms = 15000) => { const end = Date.now() + ms; for (;;) { const got = await check(); if (got) return got; if (Date.now() > end) return got; await sleep(150); } };
const textOf = (seed, words) => Array.from({ length: words }, (_, k) => `${seed}${(k * 7919 + 13) % 100003}`).join(' ');
(async () => {
    const tab = await client(base).login();
    const read = await tab.readDb();
    const at = name => read.db.characters.findIndex(c => c.name === name);
    const chaId = name => read.db.characters[at(name)].chaId;
    const shared = textOf('같은글', 400);
    const added = Date.UTC(2026, 2, 14, 3);
    await tab.patchDb([
        { op: 'add', path: `/characters/${at('Bot 0001')}/tags`, value: ['판타지', '일상'] },
        { op: 'add', path: `/characters/${at('Bot 0001')}/extentions`, value: { risuRealmImportId: 'realm-1' } },
        { op: 'add', path: `/characters/${at('Bot 0001')}/creation_date`, value: added },
        { op: 'add', path: `/characters/${at('Bot 0002')}/extentions`, value: { risuRealmImportId: 'realm-2' } },
        { op: 'add', path: `/characters/${at('Bot 0003')}/extentions`, value: { bangjuMakers: { community: 'gildong' } } },
        { op: 'add', path: `/characters/${at('Bot 0004')}/extentions`, value: { risuRealmImportId: 'realm-4', bangjuMakers: { realm: '이미있음' } } },
        // three bots with the same or nearly the same text (one group of similar bots)
        { op: 'replace', path: `/characters/${at('Bot 0005')}/desc`, value: shared },
        { op: 'replace', path: `/characters/${at('Bot 0006')}/desc`, value: shared },
        { op: 'replace', path: `/characters/${at('Bot 0007')}/desc`, value: shared + ' ' + textOf('덧붙임', 30) },
        { op: 'replace', path: `/characters/${at('Bot 0008')}/desc`, value: textOf('혼자', 900) },
        // the others are unlike each other
        ...[['Bot 0001', '하나'], ['Bot 0002', '두울'], ['Bot 0003', '세엣'], ['Bot 0004', '네엣']].map(([name, seed], n) => ({ op: 'replace', path: `/characters/${at(name)}/desc`, value: textOf(seed, 500 + n * 150) })),
        { op: 'add', path: `/characters/${at('Bot 0010')}/extentions`, value: { bangjuMakers: { community: '쓰는봇커뮤' } } },
        { op: 'replace', path: '/characterOrder', value: [
            { name: '모음', data: [chaId('Bot 0003'), chaId('Bot 0009')], color: 'default', id: 'folder-1' },
            ...read.db.characters.map(c => c.chaId).filter(id => id !== chaId('Bot 0003') && id !== chaId('Bot 0009')),
        ] },
    ], serverHash(read.db));
    let list = (await tab.get('/api/bangju/archive')).json;
    const names = ['Bot 0001', 'Bot 0002', 'Bot 0003', 'Bot 0004', 'Bot 0005', 'Bot 0006', 'Bot 0007', 'Bot 0008'];
    await tab.post('/api/bangju/archive/move', { ids: names.map(name => list.active.find(c => c.name === name).id), direction: 'archive' });
    const serverList = async () => { list = (await tab.get('/api/bangju/archive')).json; return list; };
    await serverList();
    const id = name => list.archived.find(c => c.name === name).id;
    const card = name => JSON.parse(fs.readFileSync(path.join(root, 'risubard/bangju-archive/characters', id(name), 'metadata.json'), 'utf8'));
    const makers = name => JSON.stringify(card(name).extentions?.bangjuMakers || {});

    const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('dialog', dialog => dialog.accept());
    await page.evaluateOnNewDocument(() => {
        try { if (!localStorage.getItem('bangju.pickedTop')) localStorage.setItem('bangju.pickedTop', '0'); localStorage.setItem('bangju.panel', 'all'); localStorage.setItem('bangju.sort', 'size'); } catch {}
        // the name the page gives the file it hands to the browser (headless Chrome here saves it under a name of its own)
        window.savedAs = [];
        const click = HTMLAnchorElement.prototype.click;
        HTMLAnchorElement.prototype.click = function () { if (this.download) window.savedAs.push(this.download); return click.call(this); };
    });
    // Realm stands in here: one bot is known there, one is gone. What the page sends is kept to look at.
    const asked = [];
    // hub: 'fake' = Realm stands in; 'refuse' = this server turns the question away; 'server' = the question really goes to this
    // server (with a target it refuses after the sign-in check, so that nothing leaves this machine) and its answer is kept.
    let hub = 'fake';
    const serverSaid = [];
    page.on('response', response => { if (hub === 'server' && /\/hub-proxy\/hub\/info\//.test(response.url())) serverSaid.push(response.status()); });
    await page.setRequestInterception(true);
    page.on('request', request => {
        const url = request.url();
        const hit = url.match(/\/hub-proxy\/hub\/info\/([^/?]+)$/);
        if (!hit) return request.continue();
        if (hub === 'refuse') return request.respond({ status: 401, contentType: 'text/plain', body: '' });
        if (hub === 'server') return request.continue({ headers: { ...request.headers(), 'x-risu-node-path': encodeURIComponent('https://not-the-hub.invalid/x') } });
        asked.push({ id: decodeURIComponent(hit[1]), headers: request.headers() });
        if (hit[1] === 'realm-1') return request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'realm-1', name: 'x', authorname: 'by_kim', creatorName: '다른이름' }) });
        return request.respond({ status: 404, contentType: 'text/plain', body: 'not found' });
    });
    const downloads = fs.mkdtempSync(path.join(os.tmpdir(), 'bangju-dl-'));
    const cdp = await page.createCDPSession();
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
    await page.setViewport({ width: 1500, height: 1500, deviceScaleFactor: 1 });
    await page.goto(`${base}/bangju/archive`, { waitUntil: 'domcontentloaded' });
    await page.type('#password', 'test1234');
    await page.click('#loginButton');
    await page.waitForFunction(() => document.querySelectorAll('#list .row, #list .tile').length > 0, { timeout: 15000 });
    const text = sel => page.$eval(`#${sel}`, item => item.textContent.replace(/\s+/g, ' ').trim());
    const visible = sel => page.$eval(`#${sel}`, item => !item.classList.contains('hidden') && getComputedStyle(item).display !== 'none');
    const press = sel => page.evaluate(wanted => document.querySelector(wanted).click(), sel);
    const open = sel => page.$eval(`#${sel}`, box => box.open);
    const rows = () => page.$$eval('#list .row .name', items => items.map(item => item.textContent).join(','));
    const done = words => until(async () => (await text('editNote')).includes(words));
    // one cell of the table by the bot's name and the column's place (0 = the checkbox)
    const cellText = (name, column) => page.$$eval('#list tr.row', (items, wanted, at) => { const row = items.find(item => item.querySelector('.name').textContent === wanted); const cell = row && row.children[at >= 3 ? at + 1 : at]; return cell ? cell.textContent.trim() : null; }, name, column);   // (the 번역 이름 column came in after the name: the columns behind it moved one over)
    const cellValue = (name, kind) => page.$$eval('#list tr.row', (items, wanted, which) => { const row = items.find(item => item.querySelector('.name').textContent === wanted); const input = row && row.querySelector(`input[data-kind="${which}"]`); return input ? input.value : null; }, name, kind);
    const cellHandle = async (name, selector) => (await page.evaluateHandle((wanted, which) => [...document.querySelectorAll('#list tr.row')].find(item => item.querySelector('.name').textContent === wanted).querySelector(which), name, selector)).asElement();
    const write = async (name, kind, value, key = 'Enter') => {
        const input = await cellHandle(name, `input[data-kind="${kind}"]`);
        await input.click();
        await page.evaluate(box => box.select(), input);
        await page.keyboard.press('Backspace');
        if (value) await page.keyboard.type(value);
        await page.keyboard.press(key);
    };
    const pickedNames = () => page.$$eval('#list .row.picked .name', items => items.map(item => item.textContent).join(','));

    await press('#tabArchived');
    await until(async () => (await page.evaluate(() => document.querySelectorAll('#list .row').length)) > 0);
    // --- where things are
    // (the four ways of filling in makers are gathered behind one button, "만든 사람 채우기": "태그 → 만든 사람" is the first of them)
    const chips = await page.$$eval('#panelTools .opt-row:not(.hidden) > *', items => items.filter(item => !item.classList.contains('hidden') && item.id).map(item => item.id));
    const ways = await page.$$eval('#fillList button', items => items.map(item => item.id));
    ok('"만든 사람 채우기" is among the tools in the archive tab, and "태그 → 만든 사람" is the first way in it', chips.includes('fillChip') && ways[0] === 'moveTagChip', `${chips.join()} / ${ways.join()}`);
    await until(async () => (await visible('realmFillChip')), 20000);
    ok('bots that carry a Realm number and no Realm id are counted on a chip (a bot that has one already is not)', (await text('realmFillChip')) === 'Realm 아이디 채우기 2개', await text('realmFillChip'));

    // --- the table
    await press('#viewTable');
    await page.waitForFunction(() => document.querySelectorAll('#list tr.row').length === 8, { timeout: 15000 });
    const heads = await page.$$eval('#list thead th', items => items.map(item => item.textContent.trim()).filter(Boolean).join(' | '));
    ok('the table has one line per bot and a column per value; the column it is sorted by is marked', heads === '이름 | 번역 이름 | Realm 아이디 | 커뮤 아이디 | 폴더 | 태그 | 토큰 | 에셋 | 용량 ▼ | 채팅 · 마지막 대화 | 추가한 날짜 | 수정 날짜'
        && await page.$eval('#viewTable', b => b.getAttribute('aria-pressed')) === 'true', heads);
    ok('it lists the bots of every folder (no folder tiles; the folder is a column) and the folder screen switch steps aside', (await page.$$eval('#list .tile', items => items.length)) === 0
        && (await cellText('Bot 0003', 5)).startsWith('모음') && !(await visible('folderViewToggle')) && await page.evaluate(() => localStorage.getItem('bangju.view')) === 'table', await cellText('Bot 0003', 5));
    const day = time => new Date(time).toLocaleDateString('ko-KR', { year: '2-digit', month: 'numeric', day: 'numeric' });
    await until(async () => (await cellText('Bot 0001', 11)) !== '');
    ok('the values are there: makers, tags, tokens, the day it was added and the day its file last changed', (await cellValue('Bot 0003', 'community')) === 'gildong' && (await cellValue('Bot 0004', 'realm')) === '이미있음'
        && (await cellText('Bot 0001', 6)).startsWith('판타지, 일상') && /\d/.test(await cellText('Bot 0001', 7)) && (await cellText('Bot 0001', 11)) === day(added) && (await cellText('Bot 0001', 12)) === day(Date.now()),
        `${await cellText('Bot 0001', 6)} / ${await cellText('Bot 0001', 7)} / ${await cellText('Bot 0001', 11)} / ${await cellText('Bot 0001', 12)}`);

    // --- sorting by the asset column (it was the one number column that could not be sorted by)
    // the asset count is the ninth cell of a line (after the checkbox cell): the same place cellText(name, 8) reads
    const assetCells = () => page.$$eval('#list tr.row', items => items.map(item => item.children[9] ? item.children[9].textContent.trim() : ''));
    const headOf = column => page.$eval(`#list thead th button[data-column="${column}"]`, button => button.textContent.trim());
    await until(async () => (await assetCells()).every(value => value !== ''));
    // (a real press of the pointer on the words of the head, not a scripted click: the handle for the column's width used to lie over the words of a number column)
    const underPointer = await page.$eval('#list thead th button[data-column="assets"]', button => { const box = button.getBoundingClientRect(); const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2); return hit === button ? 'button' : hit ? hit.className : ''; });
    await page.click('#list thead th button[data-column="assets"]');
    await until(async () => (await headOf('assets')) === '에셋 ▼');
    const assetsDown = await assetCells();
    ok('the words of a number column\'s head are what the pointer presses (not the handle for the column\'s width)', underPointer === 'button', underPointer);
    ok('pressing the head of the asset column sorts by it, most assets first, and the head and the sort chip say so', (await headOf('assets')) === '에셋 ▼' && assetsDown.join() === [...assetsDown].sort((a, b) => b - a).join() && new Set(assetsDown).size > 1
        && await page.$eval('#sort', select => select.value) === 'assets' && (await page.$eval('#sortChips .chip.on', chip => chip.textContent)) === '에셋 ▼' && await page.evaluate(() => localStorage.getItem('bangju.sort')) === 'assets', `${await headOf('assets')} / ${assetsDown.join()}`);
    await press('#list thead th button[data-column="assets"]');
    const assetsUp = await assetCells();
    ok('pressing it once more turns it round (fewest first), and it is remembered that way', (await headOf('assets')) === '에셋 ▲' && assetsUp.join() === [...assetsDown].reverse().join() && await page.evaluate(() => localStorage.getItem('bangju.sort')) === 'assets-', `${await headOf('assets')} / ${assetsUp.join()}`);
    await press('#list thead th button[data-column="size"]');
    await until(async () => (await headOf('size')) === '용량 ▼');

    // --- writing in a cell
    await write('Bot 0005', 'realm', 'realm_lee');
    await done('Bot 0005 — Realm 아이디 "realm_lee": 적었습니다.');
    ok('typing in a Realm cell and pressing Enter writes that one bot', makers('Bot 0005') === '{"realm":"realm_lee"}' && makers('Bot 0006') === '{}' && await visible('undoButton'), `${makers('Bot 0005')} / ${await text('editNote')}`);
    ok('what was written is offered when typing in the other cells', (await page.$$eval('#knownRealm option', items => items.map(item => item.value).join())) === '이미있음,realm_lee'
        || (await page.$$eval('#knownRealm option', items => items.map(item => item.value).sort().join())) === ['realm_lee', '이미있음'].sort().join(), await page.$$eval('#knownRealm option', items => items.map(item => item.value).join()));
    await write('Bot 0006', 'community', '커뮤 길동');
    await done('Bot 0006 — 커뮤 아이디 "커뮤 길동": 적었습니다.');
    await write('Bot 0006', 'realm', 'zzz', 'Escape');
    await sleep(300);
    ok('the other cell works the same; Esc leaves the cell as it was and writes nothing', makers('Bot 0006') === '{"community":"커뮤 길동"}' && (await cellValue('Bot 0006', 'realm')) === '', `${makers('Bot 0006')} / ${await cellValue('Bot 0006', 'realm')}`);
    await write('Bot 0005', 'realm', '');
    await done('Bot 0005 — Realm 아이디 비움: 적었습니다.');
    ok('emptying a cell takes the value off the bot', makers('Bot 0005') === '{}' && (await cellValue('Bot 0005', 'realm')) === '', makers('Bot 0005'));
    await press('#undoButton');
    await until(async () => makers('Bot 0005') === '{"realm":"realm_lee"}');
    await until(async () => (await cellValue('Bot 0005', 'realm')) === 'realm_lee');
    ok('"방금 고친 것 되돌리기" takes the last cell back', makers('Bot 0005') === '{"realm":"realm_lee"}' && (await cellValue('Bot 0005', 'realm')) === 'realm_lee', `${makers('Bot 0005')} / ${await cellValue('Bot 0005', 'realm')}`);

    // --- picking and sorting
    await (await cellHandle('Bot 0001', 'td:nth-child(9)')).click();
    await page.keyboard.down('Shift');
    await (await cellHandle('Bot 0002', 'td:nth-child(9)')).click();
    await page.keyboard.up('Shift');
    await sleep(200);
    const pickedBefore = await pickedNames();
    ok('a click on a line picks it (not on a cell being written), Shift+click picks the range', pickedBefore.split(',').length >= 2 && pickedBefore.includes('Bot 0001') && pickedBefore.includes('Bot 0002') && (await text('selected')).includes('개 고름'), `${pickedBefore} / ${await text('selected')}`);
    await press('#selectNone');
    await press('#list thead button[data-column="name"]');
    await sleep(200);
    const byName = await rows();
    await press('#list thead button[data-column="name"]');
    await sleep(200);
    ok('a click on a heading sorts by that column, a second click turns it over', byName === names.join(',') && (await rows()) === [...names].reverse().join(',') && await page.$eval('#sort', box => box.value) === 'name', `${byName} / ${await rows()}`);
    await press('#list thead button[data-column="changed"]');
    // (the server reads a changed file again within a few seconds; the table follows when the values arrive)
    await until(async () => (await rows()).startsWith('Bot 0005,Bot 0006'), 12000);
    ok('"수정 날짜" puts the bot whose file changed last on top', (await rows()).startsWith('Bot 0005,Bot 0006') && await page.$eval('#sort', box => box.value) === 'changed' && (await page.$eval('#sortChips .chip.on', chip => chip.title)).startsWith('지금 최근에 바뀐 것부터.'), `${await rows()}`);
    await press('#list thead button[data-column="name"]');
    await press('#list thead button[data-column="name"]');
    await sleep(200);

    // --- the pencil in a cell works on that one bot, whatever is picked
    await (await cellHandle('Bot 0001', 'td:nth-child(9)')).click();
    await (await cellHandle('Bot 0002', 'td:nth-child(9)')).click();
    await (await cellHandle('Bot 0007', 'td:nth-child(8) .pen')).click();
    await page.waitForFunction(() => document.getElementById('tagsDialog').open);
    ok('the pencil in the tag cell opens the tag window for that one bot', (await text('tagsNote')).startsWith('고른 보관 봇 1개'), await text('tagsNote'));
    await page.type('#tagsInput', '새태그');
    await press('#tagsApply');
    await done('태그 넣기 [새태그]: 바뀐 봇 1개');
    await sleep(400);
    ok('only that bot got the tag, and what was picked stays picked', JSON.stringify(card('Bot 0007').tags || []) === '["새태그"]' && !(card('Bot 0001').tags || []).includes('새태그') && !(card('Bot 0002').tags || []).includes('새태그')
        && (await pickedNames()) === 'Bot 0001,Bot 0002' && (await cellText('Bot 0007', 6)).startsWith('새태그'), `${JSON.stringify(card('Bot 0007').tags)} / ${await pickedNames()} / ${await cellText('Bot 0007', 6)}`);
    await (await cellHandle('Bot 0008', 'td:nth-child(7) .pen')).click();
    await page.waitForFunction(() => document.getElementById('folderDialog').open);
    await page.select('#folderChoice', 'folder-1');
    await press('#folderApply');
    await done('들어갈 폴더 정하기');
    await sleep(400);
    await serverList();
    const folderOf = name => list.archived.find(c => c.name === name).folderId || '';
    ok('the pencil in the folder cell moves that one bot', folderOf('Bot 0008') === 'folder-1' && folderOf('Bot 0001') === '' && folderOf('Bot 0002') === '' && (await cellText('Bot 0008', 5)).startsWith('모음') && (await pickedNames()) === 'Bot 0001,Bot 0002',
        `${folderOf('Bot 0008')}/${folderOf('Bot 0001')} ${await cellText('Bot 0008', 5)} / ${await pickedNames()}`);
    await press('#selectNone');

    // --- duplicates: similar bots side by side, all but one of a group picked with one button
    ok('the button for all groups is only there while similar bots are grouped', !(await visible('sparesChip')));
    await page.select('#sort', 'similar');
    await page.$eval('#sort', box => box.dispatchEvent(new Event('change')));
    await until(async () => (await page.$$eval('#list tr.group', items => items.length)) === 2);
    const groups = await page.$$eval('#list tr.group', items => items.map(item => item.textContent.trim()).join(' | '));
    ok('"비슷한 것끼리" in the table: the group of similar bots has a button on its heading', groups === '비슷한 봇 묶음 · 3개하나만 남기고 고르기 | 비슷한 봇이 없는 것 · 5개' && (await rows()).startsWith('Bot 0005,Bot 0006,Bot 0007,') && await visible('sparesChip'), `${groups} / ${await rows()}`);
    await press('#list tr.group .group-pick');
    await done('비슷한 봇 묶음 1개에서 2개를 골랐습니다');
    ok('it picks all of the group but the bot talked to last, and only picks', (await pickedNames()) === 'Bot 0005,Bot 0006' && (await text('editNote')).includes('"휴지통으로"를 누르면') && (await serverList()).archived.length === 8,
        `${await pickedNames()} / ${await text('editNote')}`);
    await press('#selectNone');
    await press('#sparesChip');
    await done('비슷한 봇 묶음 1개에서 2개를 골랐습니다');
    ok('the chip does the same for every group at once', (await pickedNames()) === 'Bot 0005,Bot 0006', await pickedNames());

    // --- the download
    await press('#catalogChip');
    await page.waitForFunction(() => document.getElementById('catalogDialog').open);
    ok('the download window offers the whole tab or what is picked (what is picked first, when something is)', (await text('catalogAll')) === '보관함 전체 8개' && (await text('catalogPicked')) === '고른 것만 2개'
        && await page.$eval('#catalogPicked', b => b.getAttribute('aria-pressed')) === 'true' && (await text('catalogNote')) === '봇 2개를 담습니다.', `${await text('catalogAll')} / ${await text('catalogPicked')} / ${await text('catalogNote')}`);
    await press('#catalogApply');
    await done('목록·그림을 내려받았습니다: 봇 2개');
    const file = await until(() => fs.readdirSync(downloads).find(name => !name.endsWith('.crdownload')), 30000);
    await sleep(500);
    const savedAs = (await page.evaluate(() => window.savedAs)).join();
    const packed = file ? fflate.unzipSync(new Uint8Array(fs.readFileSync(path.join(downloads, file)))) : {};
    const lines = packed['목록.csv'] ? fflate.strFromU8(packed['목록.csv']).split('\r\n').filter(Boolean) : [];
    ok('one zip comes down, named for the tab and the day, with the picked bots in it', /^방주-보관함-\d{4}-\d\d-\d\d\.zip$/.test(savedAs) && lines.length === 3 && lines[1].startsWith('"Bot 0005","realm_lee"') && lines[2].startsWith('"Bot 0006","","커뮤 길동"')
        && Object.keys(packed).includes('그림/Bot 0005 - realm_lee.txt') && Object.keys(packed).includes('그림/Bot 0006 - 커뮤 길동.png') && !(await open('catalogDialog')), `${savedAs} (${file}) / ${lines.slice(1).join(' / ').slice(0, 200)} / ${Object.keys(packed).join(' | ')}`);
    await press('#selectNone');

    // --- Realm ids by the Realm number
    await press('#realmFillChip');
    await page.waitForFunction(() => document.getElementById('tosDialog').open);
    const termsLink = await page.$eval('#tosLink', link => `${link.href} ${link.target} ${link.rel}`);
    ok('without the terms of use accepted in this browser, the page asks for them right there (with the terms to read) before anything goes to Realm', asked.length === 0
        && termsLink === 'https://sv.risuai.xyz/hub/tos _blank noopener noreferrer', `${asked.length} / ${termsLink}`);
    await press('#tosDecline');
    await sleep(200);
    ok('declining leaves everything as it was', !(await open('tosDialog')) && asked.length === 0 && (await text('editNote')).startsWith('약관에 동의하지 않아 Realm에 묻지 않았습니다')
        && await page.evaluate(() => localStorage.getItem('tos2')) !== 'true' && await visible('realmFillChip'), `${asked.length} / ${await text('editNote')}`);
    await press('#realmFillChip');
    await page.waitForFunction(() => document.getElementById('tosDialog').open);
    await press('#tosAccept');
    await done('Realm 아이디 채우기: 채운 봇 1개');
    ok('accepting is remembered where the app keeps it (so neither asks again), and the filling goes on by itself', await page.evaluate(() => localStorage.getItem('tos2')) === 'true' && !(await open('tosDialog')));
    await sleep(400);
    ok('with it, each waiting bot is looked up by its Realm number and the "by" name is written where the cell was empty', makers('Bot 0001') === '{"realm":"by_kim"}' && makers('Bot 0002') === '{}' && makers('Bot 0004') === '{"realm":"이미있음"}'
        && asked.map(item => item.id).sort().join() === 'realm-1,realm-2' && (await text('editNote')).includes('Realm에서 찾지 못한 봇 1개'), `${makers('Bot 0001')} ${makers('Bot 0002')} ${makers('Bot 0004')} / ${asked.map(item => item.id).join()} / ${await text('editNote')}`);
    ok('no login header and not this page\'s address go with the question (the sign-in cookie goes to this server only, which strips it)', asked.length === 2 && asked.every(item => !item.headers['risu-auth'] && !item.headers.referer), JSON.stringify(asked.map(item => [item.headers.referer, item.headers['risu-auth']])));
    ok('the chip goes away when no bot is waiting (the one Realm does not know is not asked again here)', !(await visible('realmFillChip')) && (await cellValue('Bot 0001', 'realm')) === 'by_kim', await cellValue('Bot 0001', 'realm'));
    await press('#undoButton');
    await until(async () => makers('Bot 0001') === '{}');
    ok('and it can be taken back', makers('Bot 0001') === '{}', makers('Bot 0001'));

    // --- RisuBard 1.1: this server passes a question on to Realm only with the app's sign-in cookie
    await until(async () => (await visible('realmFillChip')), 10000);
    const waitingBefore = await text('realmFillChip');
    hub = 'refuse';
    await press('#realmFillChip');
    const refusedNote = await until(async () => { const said = await text('editNote'); return said.startsWith('Realm에 묻지 못했습니다') ? said : ''; }, 10000);
    ok('when this server turns the question away, the page says the browser must be signed in to the app, and marks no bot as "not found"', !!refusedNote && refusedNote.includes('이 브라우저가 앱에 로그인돼 있어야 합니다')
        && refusedNote.includes('"이 기기 기억하기"') && refusedNote.includes('아무 봇도 "찾지 못함"으로 적지 않았습니다') && makers('Bot 0001') === '{}' && (await text('realmFillChip')) === waitingBefore, `${String(refusedNote).slice(0, 60)} / ${await text('realmFillChip')}`);
    // the real thing: this browser entered with the password only (no sign-in cookie) → the server answers 401;
    // with the sign-in cookie the same press gets past the sign-in check (403: the target this test names is not the hub)
    hub = 'server';
    await press('#realmFillChip');
    await until(() => serverSaid.length >= 1, 10000);
    const withoutCookie = serverSaid.slice();
    const signInCookie = tab.sessionCookie();
    await page.setCookie({ name: 'risu-session', value: String(signInCookie).split('=')[1].split(';')[0], url: base, httpOnly: true, sameSite: 'Strict' });
    serverSaid.length = 0;
    await sleep(300);
    await press('#realmFillChip');
    await until(() => serverSaid.length >= 1, 10000);
    ok('the question really carries the sign-in cookie to this server: without the cookie the server answers 401, with it the sign-in check is passed', withoutCookie.length >= 1 && withoutCookie.every(status => status === 401)
        && serverSaid.length >= 1 && serverSaid.every(status => status === 403), `without ${withoutCookie.join()} / with ${serverSaid.join()}`);
    await page.deleteCookie({ name: 'risu-session', url: base });
    hub = 'fake';
    await sleep(300);

    // --- "태그 → 만든 사람" from the makers window
    await (await cellHandle('Bot 0001', 'td:nth-child(9)')).click();
    await press('#makersButton');
    await page.waitForFunction(() => document.getElementById('makersDialog').open);
    await press('#makersMoveTag');
    await sleep(200);
    ok('the makers window has a way to "태그 → 만든 사람"', await open('moveTagDialog') && !(await open('makersDialog')));
    await press('#moveTagCancel');
    await press('#selectNone');

    // --- one cell written for every picked bot: asked first when the row is one of several picked
    for (const name of ['Bot 0001', 'Bot 0002', 'Bot 0003']) await (await cellHandle(name, 'td:nth-child(9)')).click();
    await write('Bot 0002', 'community', '모두에게');
    await page.waitForFunction(() => document.getElementById('spreadDialog').open);
    ok('writing in a cell of a picked line, with several picked, asks how far it should go', (await text('spreadTitle')) === '커뮤 아이디 "모두에게"' && (await text('spreadAll')) === '고른 3개 모두'
        && (await text('spreadNote')).startsWith('이 줄은 고른 봇 3개 가운데 하나입니다.') && makers('Bot 0002') === '{}', `${await text('spreadTitle')} / ${await text('spreadAll')} / ${await text('spreadNote')}`);
    await press('#spreadAll');
    await done('커뮤 아이디 "모두에게": 바뀐 봇 3개');
    await sleep(400);
    ok('"고른 N개 모두" writes every picked bot (over what one of them had) and no other', makers('Bot 0001') === '{"community":"모두에게"}' && makers('Bot 0002') === '{"community":"모두에게"}' && makers('Bot 0003') === '{"community":"모두에게"}'
        && makers('Bot 0004') === '{"realm":"이미있음"}' && (await cellValue('Bot 0003', 'community')) === '모두에게' && (await pickedNames()).split(',').length === 3, `${makers('Bot 0001')} ${makers('Bot 0003')} ${makers('Bot 0004')} / ${await pickedNames()}`);
    await write('Bot 0001', 'community', '하나만');
    await page.waitForFunction(() => document.getElementById('spreadDialog').open);
    await press('#spreadOne');
    await done('Bot 0001 — 커뮤 아이디 "하나만": 적었습니다.');
    ok('"이 봇만" writes that line alone', makers('Bot 0001') === '{"community":"하나만"}' && makers('Bot 0002') === '{"community":"모두에게"}', `${makers('Bot 0001')} ${makers('Bot 0002')}`);
    await write('Bot 0002', 'community', '취소될값');
    await page.waitForFunction(() => document.getElementById('spreadDialog').open);
    await press('#spreadCancel');
    await sleep(300);
    ok('"취소" writes nothing and puts the cell back', makers('Bot 0002') === '{"community":"모두에게"}' && (await cellValue('Bot 0002', 'community')) === '모두에게' && !(await open('spreadDialog')), `${makers('Bot 0002')} / ${await cellValue('Bot 0002', 'community')}`);
    await write('Bot 0004', 'community', '안고른줄');
    await done('Bot 0004 — 커뮤 아이디 "안고른줄": 적었습니다.');
    ok('a line that is not picked is written alone, without a question, whatever is picked', !(await open('spreadDialog')) && makers('Bot 0004') === '{"community":"안고른줄","realm":"이미있음"}' && makers('Bot 0003') === '{"community":"모두에게"}',
        `${makers('Bot 0004')} ${makers('Bot 0003')}`);
    await (await cellHandle('Bot 0001', 'td:nth-child(8) .pen')).click();
    await page.waitForFunction(() => document.getElementById('tagsDialog').open);
    ok('the pencil on a picked line, with several picked, opens the window for all of them', (await text('tagsNote')).startsWith('고른 보관 봇 3개'), await text('tagsNote'));
    await press('#tagsCancel');
    await press('#selectNone');

    // --- bots in use: the same table, read only for what the app edits
    await press('#tabActive');
    await page.waitForFunction(() => document.querySelectorAll('#list tr.row').length === 4, { timeout: 15000 });
    await until(async () => (await cellText('Bot 0010', 4)) === '쓰는봇커뮤');
    ok('bots in use show in the same table; their makers and tags are read only here, the folder can be changed', (await cellText('Bot 0010', 4)) === '쓰는봇커뮤' && (await page.$$eval('#list tr.row input[data-kind]:not([data-kind="alias"])', items => items.length)) === 0
        && (await page.$$eval('#list tr.row td:nth-child(8) .pen', items => items.length)) === 0 && (await page.$$eval('#list tr.row td:nth-child(7) .pen', items => items.length)) === 4 && (await cellText('Bot 0009', 5)).startsWith('모음')
        && (await text('sortNote')).includes('쓰는 봇의 만든 사람과 태그는 앱(간편 홈)에서 고칩니다'), `${await cellText('Bot 0010', 4)} / ${await text('sortNote')}`);
    await press('#catalogChip');
    await page.waitForFunction(() => document.getElementById('catalogDialog').open);
    ok('the download is offered for the bots in use too', (await text('catalogAll')) === '쓰는 것 전체 4개' && await page.$eval('#catalogPicked', b => b.disabled), await text('catalogAll'));
    await press('#catalogCancel');

    // --- the trash has no table: it shows as lines
    await press('#tabArchived');
    await page.waitForFunction(() => document.querySelectorAll('#list tr.row').length === 8, { timeout: 15000 });
    await (await cellHandle('Bot 0002', 'td:nth-child(9)')).click();
    await press('#trashButton');
    await done('휴지통으로 옮기기');
    await press('#tabTrash');
    await page.waitForFunction(() => document.querySelectorAll('#list .row').length === 1, { timeout: 15000 });
    ok('the trash is shown as lines while the table is chosen', await page.$eval('#list', box => box.className.includes('lines') && !box.querySelector('table')) && (await rows()) === 'Bot 0002', await page.$eval('#list', box => box.className));
    await press('#viewCards');
    await press('#tabArchived');
    await page.select('#sort', 'name');
    await page.$eval('#sort', box => box.dispatchEvent(new Event('change')));
    await page.waitForFunction(() => document.querySelectorAll('#list .row').length > 0 && !document.querySelector('#list table'), { timeout: 15000 });
    ok('back to cards: the folder screen and its tiles return', (await page.$$eval('#list .tile', items => items.length)) > 0 && await visible('folderViewToggle'));
    ok('no script errors', errors.length === 0, errors.join(' | '));
    await browser.close();
    fs.rmSync(downloads, { recursive: true, force: true });
})().catch(e => { console.error('TEST CRASHED', e); process.exit(1); });
