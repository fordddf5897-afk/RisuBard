'use strict';
// 보관함 화면의 셋째 묶음, 실제 브라우저:
//   짝(Realm 아이디 ↔ 커뮤 아이디): 둘 다 적힌 봇에서 알아내고, 한쪽을 적는 순간 빈 쪽을 같이 채운다. 짝이 하나로 정해지지 않으면
//   채우지 않는다. 이미 있는 봇은 "짝으로 채우기"가 무엇이 채워지는지 먼저 보여 주고, 누를 때만 채운다.
//   아이디로 찾기, 폴더 화면의 "전체 보기", 표의 그림 크기.
// 사용: node page-pairs.cjs <base> <root>   (서버는 BANGJU_ARCHIVE_SETTLE=now, seed2 자료 12개)
const fs = require('node:fs'); const path = require('node:path');
const puppeteer = require('puppeteer-core');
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
    const makersFor = { 'Bot 0001': { realm: 'lee', community: '영희' }, 'Bot 0002': { realm: 'lee' }, 'Bot 0003': { community: '영희' }, 'Bot 0004': { realm: 'kim', community: '길동' },
        'Bot 0005': { realm: 'kim', community: '길똥' }, 'Bot 0006': { realm: 'kim' }, 'Bot 0009': { realm: 'choi', community: '민수' }, 'Bot 0011': { community: '기존값' } };
    const seeds = ['하나', '두울', '세엣', '네엣', '다섯', '여섯', '일곱', '여덟', '아홉', '열', '열하나', '열둘'];
    await tab.patchDb([
        ...Object.entries(makersFor).map(([name, makers]) => ({ op: 'add', path: `/characters/${at(name)}/extentions`, value: { bangjuMakers: makers } })),
        { op: 'add', path: `/characters/${at('Bot 0007')}/tags`, value: ['lee', '일상'] },
        { op: 'add', path: `/characters/${at('Bot 0008')}/extentions`, value: { risuRealmImportId: 'realm-8' } },
        // every bot unlike the others (no groups of similar bots in the way)
        ...read.db.characters.map((c, n) => ({ op: 'replace', path: `/characters/${n}/desc`, value: textOf(seeds[n % seeds.length], 400 + n * 40) })),
        { op: 'replace', path: '/characterOrder', value: [
            { name: '모음', data: [chaId('Bot 0001'), chaId('Bot 0002'), chaId('Bot 0009')], color: 'default', id: 'folder-1' },
            ...read.db.characters.map(c => c.chaId).filter(id => ![chaId('Bot 0001'), chaId('Bot 0002'), chaId('Bot 0009')].includes(id)),
        ] },
    ], serverHash(read.db));
    let list = (await tab.get('/api/bangju/archive')).json;
    const kept = list.active.filter(c => c.name !== 'Bot 0009');
    await tab.post('/api/bangju/archive/move', { ids: kept.map(c => c.id), direction: 'archive' });
    list = (await tab.get('/api/bangju/archive')).json;
    const id = name => list.archived.find(c => c.name === name).id;
    const card = name => JSON.parse(fs.readFileSync(path.join(root, 'risubard/bangju-archive/characters', id(name), 'metadata.json'), 'utf8'));
    const makers = name => { const m = card(name).extentions?.bangjuMakers || {}; return `${m.realm || '-'}/${m.community || '-'}`; };

    const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('dialog', dialog => dialog.accept());
    await page.evaluateOnNewDocument(() => { try { if (!localStorage.getItem('bangju.pickedTop')) { localStorage.setItem('bangju.pickedTop', '0'); localStorage.setItem('bangju.panel', 'all'); localStorage.setItem('bangju.sort', 'size'); localStorage.setItem('tos2', 'true'); } } catch {} });
    const held = { ms: 0, fail: false };   // saving a cell (makers/edit) held back or failed, for "the pair shows at once" below
    await page.setRequestInterception(true);
    page.on('request', async request => {
        const hit = request.url().match(/\/hub-proxy\/hub\/info\/([^/?]+)$/);
        if (hit) return request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: hit[1], authorname: 'lee' }) });
        if (request.method() === 'POST' && request.url().endsWith('/api/bangju/archive/makers/edit')) {
            if (held.ms) await sleep(held.ms);
            if (held.fail) { held.fail = false; return request.respond({ status: 500, contentType: 'application/json', body: JSON.stringify({ status: 'failed', error: 'held back by the test' }) }); }
        }
        return request.continue();
    });
    await page.setViewport({ width: 1500, height: 1500, deviceScaleFactor: 1 });
    await page.goto(`${base}/bangju/archive`, { waitUntil: 'domcontentloaded' });
    await page.type('#password', 'test1234');
    await page.click('#loginButton');
    await page.waitForFunction(() => document.querySelectorAll('#list .row, #list .tile').length > 0, { timeout: 15000 });
    const text = sel => page.$eval(`#${sel}`, item => item.textContent.replace(/\s+/g, ' ').trim());
    const visible = sel => page.$eval(`#${sel}`, item => !item.classList.contains('hidden') && getComputedStyle(item).display !== 'none');
    const press = sel => page.evaluate(wanted => document.querySelector(wanted).click(), sel);
    const open = sel => page.$eval(`#${sel}`, box => box.open);
    const rows = () => page.$$eval('#list .row .name', items => items.map(item => item.textContent).sort().join(','));
    const done = words => until(async () => (await text('editNote')).includes(words));
    const cellValue = (name, kind) => page.$$eval('#list tr.row', (items, wanted, which) => { const row = items.find(item => item.querySelector('.name').textContent === wanted); const input = row && row.querySelector(`input[data-kind="${which}"]`); return input ? input.value : null; }, name, kind);
    const cellHandle = async (name, selector) => (await page.evaluateHandle((wanted, which) => [...document.querySelectorAll('#list tr.row')].find(item => item.querySelector('.name').textContent === wanted).querySelector(which), name, selector)).asElement();
    // A save that has just ended draws its rows again. When that falls between finding a cell and clicking it, the cell found is no
    // longer on the page ("detached") and nothing was clicked: the click is tried again on the row as it is now.
    const clickCell = async (name, selector) => {
        for (let turn = 0; ; turn++) {
            try { await (await cellHandle(name, selector)).click(); return; }
            catch (error) { if (turn >= 3 || !/detached/i.test(String(error))) throw error; await sleep(250); }
        }
    };
    const write = async (name, kind, value) => {
        // (the same as clickCell: a row drawn again between finding the box and clicking it is tried again as it is now)
        let input = null;
        for (let turn = 0; ; turn++) {
            try { input = await cellHandle(name, `input[data-kind="${kind}"]`); await input.click(); break; }
            catch (error) { if (turn >= 3 || !/detached/i.test(String(error))) throw error; await sleep(250); }
        }
        await page.evaluate(box => box.select(), input);
        await page.keyboard.press('Backspace');
        if (value) await page.keyboard.type(value);
        await page.keyboard.press('Enter');
    };
    const search = async words => { await page.$eval('#search', (box, value) => { box.value = value; box.dispatchEvent(new Event('input')); }, words); await sleep(400); };

    await press('#tabArchived');
    await until(async () => (await page.evaluate(() => document.querySelectorAll('#list .row').length)) > 0);
    await until(() => visible('pairFillChip'), 20000);

    // --- finding by id
    const placeholder = await page.$eval('#search', box => box.placeholder);
    await search('lee');
    const byRealm = await rows();
    await search('영희');
    const byCommunity = await rows();
    await search('');
    ok('the search finds bots by their Realm id and by their community id, and says so', placeholder.includes('아이디') && byRealm === 'Bot 0001,Bot 0002,Bot 0007' && byCommunity === 'Bot 0001,Bot 0003', `${placeholder} / ${byRealm} / ${byCommunity}`);

    // --- bots that are there already: shown first, filled only when pressed
    ok('bots with one id whose pair is certain are counted on a chip; an id seen with two different partners is not', (await text('pairFillChip')) === '짝으로 채우기 2개', await text('pairFillChip'));
    await press('#pairFillChip');
    await page.waitForFunction(() => document.getElementById('pairDialog').open);
    const plan = await text('pairList');
    ok('pressing it shows what would be written, each way, and which ids are left out because they go with more than one', plan.includes('Realm "lee" → 커뮤 "영희" — 채울 봇 1개') && plan.includes('커뮤 "영희" → Realm "lee" — 채울 봇 1개') && (await text('pairApply')) === '보관 봇 2개 채우기'
        && (await text('pairSkipped')).includes('Realm "kim" (커뮤 길동, 길똥)') && makers('Bot 0002') === 'lee/-' && makers('Bot 0003') === '-/영희', `${plan} / ${await text('pairApply')} / ${await text('pairSkipped')}`);
    await press('#pairCancel');
    await sleep(300);
    ok('closing the window writes nothing', makers('Bot 0002') === 'lee/-' && makers('Bot 0003') === '-/영희' && (await text('pairFillChip')) === '짝으로 채우기 2개');
    await press('#pairFillChip');
    await page.waitForFunction(() => document.getElementById('pairDialog').open);
    await press('#pairApply');
    await done('짝으로 채우기: 채운 봇 2개');
    await sleep(400);
    ok('pressing "채우기" fills the empty box of those bots, in either direction, and no other bot', makers('Bot 0002') === 'lee/영희' && makers('Bot 0003') === 'lee/영희' && makers('Bot 0006') === 'kim/-' && makers('Bot 0010') === '-/-'
        && !(await visible('pairFillChip')), `${makers('Bot 0002')} ${makers('Bot 0003')} ${makers('Bot 0006')}`);
    await press('#undoButton');
    await until(async () => makers('Bot 0002') === 'lee/-' && makers('Bot 0003') === '-/영희');
    await until(() => visible('pairFillChip'));
    ok('"방금 고친 것 되돌리기" takes it back', makers('Bot 0002') === 'lee/-' && makers('Bot 0003') === '-/영희' && (await text('pairFillChip')) === '짝으로 채우기 2개', `${makers('Bot 0002')} ${makers('Bot 0003')}`);

    // --- Realm ids by the number: the pair of the name comes with it
    await until(() => visible('realmFillChip'));
    await press('#realmFillChip');
    await done('Realm 아이디 채우기: 채운 봇 1개');
    await sleep(400);
    ok('a Realm id filled from Realm brings its pair into the empty community box', makers('Bot 0008') === 'lee/영희' && (await text('editNote')).includes('짝인 커뮤 아이디도 같이 채운 봇 1개'), `${makers('Bot 0008')} / ${await text('editNote')}`);

    // --- a tag moved into a value: the pair comes with it
    await press('#moveTagChip');
    await page.waitForFunction(() => document.getElementById('moveTagDialog').open);
    await page.type('#moveTagInput', 'lee');
    await press('#moveTagRealm');
    await press('#moveTagApply');
    await done('태그 "lee" → Realm 아이디: 바뀐 봇 1개');
    await sleep(400);
    ok('a tag moved into the Realm id brings its pair too — in the bot the tag was on, not in other bots that happen to hold one id of that pair', makers('Bot 0007') === 'lee/영희'
        && (await text('editNote')).includes('짝인 커뮤 아이디 "영희"도 같이 채운 봇 1개') && makers('Bot 0002') === 'lee/-' && makers('Bot 0003') === '-/영희', `${makers('Bot 0007')} ${makers('Bot 0002')} ${makers('Bot 0003')} / ${await text('editNote')}`);
    if (await open('moveTagDialog')) await press('#moveTagCancel');

    // --- the table: written in a cell, the box beside it fills at once
    await press('#viewTable');
    await page.waitForFunction(() => document.querySelectorAll('#list tr.row').length === 11, { timeout: 15000 });
    await write('Bot 0010', 'community', '민수');
    await done('Bot 0010 — 커뮤 아이디 "민수": 적었습니다.');
    await sleep(300);
    ok('an id written in a cell fills the empty cell beside it with its pair (here a pair learned from a bot in use)', makers('Bot 0010') === 'choi/민수' && (await cellValue('Bot 0010', 'realm')) === 'choi'
        && (await text('editNote')).endsWith('짝인 Realm 아이디 "choi"도 같이 채웠습니다.'), `${makers('Bot 0010')} / ${await cellValue('Bot 0010', 'realm')} / ${await text('editNote')}`);
    await write('Bot 0010', 'community', '');
    await done('Bot 0010 — 커뮤 아이디 비움: 적었습니다.');
    await sleep(300);
    ok('an emptied cell stays empty (it is not filled again behind the user\'s back)', makers('Bot 0010') === 'choi/-' && (await cellValue('Bot 0010', 'community')) === '' && !(await text('editNote')).includes('짝'), `${makers('Bot 0010')} / ${await text('editNote')}`);
    await write('Bot 0012', 'realm', 'kim');
    await done('Bot 0012 — Realm 아이디 "kim": 적었습니다.');
    await sleep(300);
    ok('an id that goes with two different partners fills nothing beside it, and the page says why', makers('Bot 0012') === 'kim/-' && (await cellValue('Bot 0012', 'community')) === '' && !(await text('editNote')).includes('짝')
        && (await text('editNote')).endsWith('Realm 아이디 "kim"는 커뮤 아이디 "길동", "길똥"와 같이 적혀 있어 커뮤 아이디 칸은 채우지 않았습니다.'), `${makers('Bot 0012')} / ${await text('editNote')}`);
    // each way is its own: "kim" goes with two community ids, but "길동" only ever goes with "kim"
    await write('Bot 0010', 'realm', '');
    await done('Bot 0010 — Realm 아이디 비움: 적었습니다.');
    await write('Bot 0010', 'community', '길동');
    await done('Bot 0010 — 커뮤 아이디 "길동": 적었습니다.');
    await sleep(300);
    ok('a community id that only ever goes with one Realm id fills it, even when that Realm id goes with several community ids', makers('Bot 0010') === 'kim/길동' && (await cellValue('Bot 0010', 'realm')) === 'kim'
        && (await text('editNote')).endsWith('짝인 Realm 아이디 "kim"도 같이 채웠습니다.'), `${makers('Bot 0010')} / ${await text('editNote')}`);

    // --- the makers window for several picked bots: the pair fills only the boxes that are empty
    for (const name of ['Bot 0011', 'Bot 0012']) await clickCell(name, 'td:nth-child(9)');
    await press('#makersButton');
    await page.waitForFunction(() => document.getElementById('makersDialog').open);
    await page.$eval('#makerCommunity', box => { box.value = ''; box.dispatchEvent(new Event('input')); });
    await page.$eval('#makerRealm', box => { box.value = ''; });
    await page.type('#makerRealm', 'lee');
    const windowPlan = await text('makersPlan');
    await press('#makersApply');
    await done('만든 사람 고치기: 바뀐 봇 2개');
    await sleep(400);
    ok('one id typed for several bots: the window says its pair comes along, and it fills only the bots whose other box is empty', windowPlan.includes('짝: 커뮤 아이디 "영희"도 그 칸이 비어 있는 봇에 같이 채웁니다.')
        && makers('Bot 0012') === 'lee/영희' && makers('Bot 0011') === 'lee/기존값' && (await text('editNote')).includes('짝인 커뮤 아이디 "영희"도 봇 1개에 같이 채웠습니다'), `${windowPlan} / ${makers('Bot 0012')} ${makers('Bot 0011')} / ${await text('editNote')}`);
    await press('#selectNone');
    // "lee" now goes with two community ids (영희, 기존값): from "lee" nothing is filled any more (Bot 0002 stays as it is);
    // "영희" still only goes with "lee", so that way is still offered (Bot 0003)
    await until(async () => (await text('pairFillChip')) === '짝으로 채우기 1개');
    await press('#pairFillChip');
    await page.waitForFunction(() => document.getElementById('pairDialog').open);
    ok('once an id is written with a second partner nothing is filled from it; the other way stays, if it is still certain', (await text('pairList')) === '커뮤 "영희" → Realm "lee" — 채울 봇 1개'
        && (await text('pairSkipped')).includes('Realm "lee" (커뮤 영희, 기존값)') && makers('Bot 0002') === 'lee/-', `${await text('pairList')} / ${await text('pairSkipped')}`);
    await press('#pairCancel');

    // --- the pair shows at once. The page already knows the pair, so it does not wait for the server to finish saving
    //     (a second or two on a NAS). Here the save is held back, to see what the page shows meanwhile.
    const cellState = (name, kind) => page.$$eval('#list tr.row', (items, wanted, which) => {
        const input = items.find(item => item.querySelector('.name').textContent === wanted).querySelector(`input[data-kind="${which}"]`);
        return (input.value || '-') + (input.classList.contains('saving') ? ' (saving)' : '') + (input.classList.contains('failed') ? ' (failed)' : '');
    }, name, kind);
    // three bots with both boxes empty to try this on (emptied here, one cell at a time, the ordinary way)
    const [first, second, third] = ['Bot 0004', 'Bot 0005', 'Bot 0006'];
    for (const name of [first, second, third]) for (const kind of ['realm', 'community']) {
        if ((await cellState(name, kind)) === '-') continue;
        await write(name, kind, '');
        await until(() => (kind === 'realm' ? makers(name).startsWith('-/') : makers(name).endsWith('/-')));
        await sleep(300);
    }
    ok('(three bots with both boxes empty to try this on)', [first, second, third].every(name => makers(name) === '-/-'), [first, second, third].map(makers).join(' '));
    held.ms = 1500;
    await write(first, 'community', '영희');
    await sleep(250);
    const early = [await cellState(first, 'community'), await cellState(first, 'realm'), makers(first)];
    ok('an id written in a cell: its pair shows in the cell beside it at once, dimmed, while the server has not saved anything yet', early.join(' | ') === '영희 (saving) | lee (saving) | -/-', early.join(' | '));
    await done(`${first} — 커뮤 아이디 "영희": 적었습니다.`);
    await sleep(300);
    ok('once the server has saved, both cells are plain and hold what was written to the bot\'s file', (await cellState(first, 'community')) === '영희' && (await cellState(first, 'realm')) === 'lee' && makers(first) === 'lee/영희'
        && (await text('editNote')).endsWith('짝인 Realm 아이디 "lee"도 같이 채웠습니다.'), `${await cellState(first, 'community')} | ${await cellState(first, 'realm')} | ${makers(first)} | ${await text('editNote')}`);
    // the table drawn again while the save is under way (here: sorted the other way) still shows what is being saved
    await write(second, 'community', '영희');
    await sleep(200);
    await press('#list thead th button[data-column="name"]');
    await sleep(300);
    const redrawn = [await cellState(second, 'community'), await cellState(second, 'realm'), makers(second)];
    await done(`${second} — 커뮤 아이디 "영희": 적었습니다.`);
    await sleep(300);
    ok('a table drawn again during the save keeps showing what is being saved; afterwards it shows what was saved', redrawn.join(' | ') === '영희 (saving) | lee (saving) | -/-'
        && (await cellState(second, 'community')) === '영희' && (await cellState(second, 'realm')) === 'lee' && makers(second) === 'lee/영희', `${redrawn.join(' | ')} → ${await cellState(second, 'community')} | ${await cellState(second, 'realm')} | ${makers(second)}`);
    await press('#list thead th button[data-column="name"]');
    await sleep(300);
    // the save fails: both cells go back, and the page says so
    held.ms = 800;
    held.fail = true;
    await write(third, 'community', '영희');
    await sleep(250);
    const hopeful = [await cellState(third, 'community'), await cellState(third, 'realm')];
    await done('저장하지 못했습니다');
    await sleep(300);
    ok('when the save fails, the cell written and the cell filled beside it both go back to what they were, and the page says so', hopeful.join(' | ') === '영희 (saving) | lee (saving)'
        && (await cellState(third, 'community')) === '- (failed)' && (await cellState(third, 'realm')) === '-' && makers(third) === '-/-' && (await text('editNote')).includes('같이 채워 보였던 옆 칸도 원래대로 돌렸습니다'),
        `${hopeful.join(' | ')} → ${await cellState(third, 'community')} | ${await cellState(third, 'realm')} | ${makers(third)} | ${await text('editNote')}`);
    // no need to wait: the next cell can be written while the first is still being saved (they are saved one after the other)
    held.ms = 1000;
    await write(third, 'community', '민수');
    await write(first, 'community', '');
    await sleep(200);
    const queued = [await cellState(third, 'community'), await cellState(third, 'realm'), await cellState(first, 'community'), makers(third), makers(first)];
    await until(() => makers(third) === 'choi/민수' && makers(first) === 'lee/-', 12000);
    await sleep(600);
    ok('a second cell can be written while the first is still being saved: both show at once and both are saved, in order', queued.join(' | ') === '민수 (saving) | choi (saving) | - (saving) | -/- | lee/영희'
        && makers(third) === 'choi/민수' && makers(first) === 'lee/-' && (await cellState(third, 'realm')) === 'choi' && (await cellState(first, 'community')) === '-' && (await cellState(first, 'realm')) === 'lee',
        `${queued.join(' | ')} → ${makers(third)} ${makers(first)} | ${await cellState(third, 'realm')} | ${await cellState(first, 'community')}`);
    // with several bots picked, a cell of a picked line still asks how far to go — also while another cell is being saved
    for (const name of [first, second]) await clickCell(name, 'td.check input');
    await sleep(400);
    await write(third, 'realm', 'x1');
    await write(first, 'community', '바꿈');
    await page.waitForFunction(() => document.getElementById('spreadDialog').open, { timeout: 8000 });
    const asking = [await text('spreadTitle'), await text('spreadAll'), makers(third)];
    await press('#spreadAll');
    await until(() => makers(first) === 'lee/바꿈' && makers(second) === 'lee/바꿈', 15000);
    await sleep(500);
    ok('a cell of a picked line asks "고른 N개 모두 / 이 봇만" even while another cell is still being saved, and "모두" is done once that save is over', asking.join(' | ') === '커뮤 아이디 "바꿈" | 고른 2개 모두 | choi/민수'
        && makers(first) === 'lee/바꿈' && makers(second) === 'lee/바꿈' && makers(third) === 'x1/민수', `${asking.join(' | ')} → ${makers(first)} ${makers(second)} ${makers(third)}`);
    await press('#selectNone');
    await sleep(300);
    held.ms = 0;

    // --- the picture size of the table
    ok('the table has a picture size control', await visible('picSize') && await page.$eval('#list', box => !box.className.includes('pic-')));
    await press('#picSize button[data-size="l"]');
    await sleep(300);
    const big = await page.$eval('#list tr.row .cover', item => `${item.offsetWidth}x${item.offsetHeight}`);
    ok('"크게" makes the pictures of the table large, and the choice is remembered', big === '120x120' && await page.$eval('#list', box => box.className.includes('pic-l')) && await page.evaluate(() => localStorage.getItem('bangju.sheetPic')) === 'l', big);
    await press('#picSize button[data-size="s"]');

    // --- "전체 보기" from the folder screen
    await press('#viewCards');
    await page.waitForFunction(() => document.querySelectorAll('#list .tile').length > 0 && !document.querySelector('#list table'), { timeout: 15000 });
    const outside = await rows();
    ok('the folder screen shows the bots outside folders, and a button for all of them; with cards the size control sets how many go in a row', (await text('allTile')) === '전체 보기 · 모든 폴더의 봇 11개' && !outside.includes('Bot 0001') && outside.split(',').length === 9
        && await visible('picSize') && await page.$eval('#list', box => box.className.includes('size-m')), `${await text('allTile')} / ${outside}`);
    await press('#allTile');
    await page.waitForFunction(() => document.querySelectorAll('#list .row').length === 11, { timeout: 15000 });
    const crumbs = await page.$eval('#list .crumbs', box => box.textContent.replace(/\s+/g, ' ').trim());
    ok('"전체 보기" lists every bot of the tab as cards, whatever folder it is in', (await rows()).split(',').length === 11 && (await rows()).includes('Bot 0001') && crumbs.startsWith('← 폴더 화면전체 보기 (모든 폴더의 봇)11개')
        && (await page.$$eval('#list .tile', items => items.length)) === 0, `${crumbs} / ${await rows()}`);
    await page.goBack();
    await page.waitForFunction(() => document.querySelectorAll('#list .tile').length > 0, { timeout: 15000 });
    const backOut = (await rows()).split(',').length;
    await page.goForward();
    await page.waitForFunction(() => document.querySelectorAll('#list .row').length === 11, { timeout: 15000 });
    await press('#folderBack');
    await page.waitForFunction(() => document.querySelectorAll('#list .tile').length > 0, { timeout: 15000 });
    ok('going back returns to the folder screen, forward shows everything again, and "← 폴더 화면" is that step back', backOut === 9 && (await rows()).split(',').length === 9 && await visible('allTile'), `${backOut} / ${(await rows()).split(',').length}`);
    await press('#allTile');
    await page.waitForFunction(() => document.querySelectorAll('#list .row').length === 11, { timeout: 15000 });
    await press('#viewTable');
    await page.waitForFunction(() => document.querySelectorAll('#list tr.row').length === 11, { timeout: 15000 });
    await press('#viewCards');
    await page.waitForFunction(() => document.querySelectorAll('#list .row').length > 0 && !document.querySelector('#list table'), { timeout: 15000 });
    ok('the table already lists everything: coming back from it, the folder screen is at its top', (await page.$$eval('#list .tile', items => items.length)) > 0 && (await rows()).split(',').length === 9, String((await rows()).split(',').length));
    await press('#tabActive');
    await page.waitForFunction(() => document.querySelectorAll('#list .tile').length > 0, { timeout: 15000 });
    ok('the bots in use have the same button', (await text('allTile')) === '전체 보기 · 모든 폴더의 봇 1개', await text('allTile'));
    ok('no script errors', errors.length === 0, errors.join(' | '));
    await browser.close();
})().catch(e => { console.error('TEST CRASHED', e); process.exit(1); });
