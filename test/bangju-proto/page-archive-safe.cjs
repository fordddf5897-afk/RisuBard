'use strict';
// 보관함 화면에서 적은 것, 찾은 것, 묻지 않은 것을 잃지 않는지 — 실제 브라우저.
//   · 서버가 봇을 아직 다 읽지 못한 동안: 못 읽은 봇의 칸은 "읽는 중"으로 잠기고(빈 칸으로 보이면 있는 값을 모르고 덮는다), 짝을 채우지 않고
//     이유를 말하는지. 다 읽으면 그 칸이 제 값으로 열리는지
//   · 표의 칸에 적고 저장이 끝나기 전에 도로 지우거나 원래 값으로 고치면, 그 고침이 남는지(만든 사람, 번역 이름, "고른 N개 모두" 뒤에도). Esc는 저장하는 값을 그대로 두는지
//   · 이름 번역 창과 이름으로 찾기 창: 적지 않은 결과가 있으면 Esc와 "닫기"가 먼저 묻고, 아니라고 하면 창과 결과가 그대로인지. 적을 것이 없으면 묻지 않는지
//   · "휴지통 비우기": 물어본 뒤에 다른 곳에서 더 들어간 봇은 지우지 않는지
// 사용: node page-archive-safe.cjs <base> <root>   (서버는 BANGJU_ARCHIVE_SETTLE=now, seed2 자료 12개)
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
    await tab.patchDb(Object.entries({ 'Bot 0001': { realm: 'kim', community: '길동' }, 'Bot 0011': { realm: 'kim', community: '길똥' }, 'Bot 0004': { realm: '원래 있던 값' } })
        .map(([name, makers]) => ({ op: 'add', path: `/characters/${at(name)}/extentions`, value: { bangjuMakers: makers } })), serverHash(read.db));
    const lists = async () => (await tab.get('/api/bangju/archive')).json;
    const before = await lists();
    const names = ['Bot 0001', 'Bot 0002', 'Bot 0003', 'Bot 0004', 'Bot 0005', 'Bot 0006', 'Bot 0007', 'Bot 0008', 'Bot 0009', 'Bot 0011'];
    await tab.post('/api/bangju/archive/move', { ids: names.map(name => before.active.find(item => item.name === name).id), direction: 'archive' });
    const id = Object.fromEntries((await until(async () => { const now = await lists(); return now.archived.length === names.length ? now : null; })).archived.map(item => [item.name, item.id]));
    // what is written in the bot's own file
    const makers = name => { const m = JSON.parse(fs.readFileSync(path.join(root, 'risubard/bangju-archive/characters', id[name], 'metadata.json'), 'utf8')).extentions?.bangjuMakers || {}; return `${m.realm || '-'}/${m.community || '-'}`; };
    const aliases = async () => (await tab.get('/api/bangju/names')).json.names;
    await until(async () => (await tab.get('/api/bangju/archive/twins?fresh=1')).json.pending === 0, 30000);

    const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
    const page = await browser.newPage();
    const errors = []; const questions = []; let answer = true; let meanwhile = null;
    page.on('pageerror', error => errors.push(String(error).slice(0, 200)));
    page.on('dialog', async dialog => { questions.push(dialog.message().replace(/\s+/g, ' ')); if (meanwhile) { const work = meanwhile; meanwhile = null; await work(); } await (answer ? dialog.accept() : dialog.dismiss()).catch(() => {}); });
    await page.evaluateOnNewDocument(() => { try { for (const [key, value] of Object.entries({ 'bangju.panel': 'all', 'bangju.view': 'table', 'bangju.folderView': '0', 'bangju.sort': 'name', 'bangju.pickedTop': '0', tos2: 'true' })) localStorage.setItem(key, value); } catch {} });
    const net = { unread: ['Bot 0004', 'Bot 0011'], slow: 0, sent: [] };
    await page.setRequestInterception(true);
    page.on('request', async request => {
        const url = request.url();
        try {
            // the server has not read two of the bots yet (it says so by leaving them out)
            if (net.unread.length && url.includes('/api/bangju/archive/twins')) {
                const real = (await tab.get('/api/bangju/archive/twins')).json;
                for (const name of net.unread) delete real.measures.archived[id[name]];
                return await request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...real, pending: net.unread.length }) });
            }
            if (request.method() === 'POST' && /\/(makers\/edit|bangju\/names)$/.test(url)) { net.sent.push(request.postData()); if (net.slow) await sleep(net.slow); }
            if (url.endsWith('/api/bangju/names/google')) return await request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ names: JSON.parse(request.postData()).names.map(name => `옮긴 ${name}`) }) });
            if (url.includes('/hub-proxy/realm/')) { const name = /search==(.*) __shared/.exec(decodeURIComponent(url))[1]; return await request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify([{ id: `x${name.replace(/\s/g, '')}`, name, authorname: '어떤 사람', desc: '설명', img: '' }]) }); }
            if (url.includes('/hub-proxy/')) return await request.respond({ status: 404, contentType: 'application/json', body: '{}' });
            await request.continue();
        } catch { /* the page went away meanwhile */ }
    });
    await page.setViewport({ width: 1700, height: 1200, deviceScaleFactor: 1 });
    await page.goto(`${base}/bangju/archive`, { waitUntil: 'domcontentloaded' });
    await page.type('#password', 'test1234');
    await page.click('#loginButton');
    await until(() => page.$('#list .row'));
    const press = selector => page.evaluate(wanted => document.querySelector(wanted).click(), selector);
    const text = name => page.$eval(`#${name}`, item => item.textContent.replace(/\s+/g, ' ').trim());
    const shown = name => page.$eval(`#${name}`, item => item.getClientRects().length > 0);
    const isOpen = name => page.$eval(`#${name}`, box => box.open);
    await press('#tabArchived');
    await until(async () => (await page.$$('#list tr.row')).length === names.length);
    const handle = async (name, kind) => (await page.evaluateHandle((wanted, which) => [...document.querySelectorAll('#list tr.row')].find(row => row.querySelector('.name').textContent === wanted).querySelector(`input[data-kind="${which}"]`), name, kind)).asElement();
    const cell = async (name, kind) => (await handle(name, kind)).evaluate(box => ({ value: box.value, locked: box.disabled, says: box.placeholder, saving: box.classList.contains('saving') }));
    const write = async (name, kind, value, key = 'Enter') => { await (await handle(name, kind)).evaluate(box => { box.focus(); box.select(); }); await page.keyboard.press('Backspace'); if (value) await page.keyboard.type(value); await page.keyboard.press(key); };
    const pick = name => page.evaluate(wanted => [...document.querySelectorAll('#list tr.row')].find(row => row.querySelector('.name').textContent === wanted).querySelector('input[type=checkbox]').click(), name);
    const done = words => until(async () => (await text('editNote')).includes(words));

    // ---- 아직 못 읽은 봇
    await until(async () => (await cell('Bot 0001', 'realm')).value === 'kim');
    const locked = await cell('Bot 0004', 'realm');
    ok('while the server is still reading, the cell of a bot it has not read is locked and says so; it is not shown as an empty one', locked.locked && locked.says === '읽는 중…' && !(await cell('Bot 0002', 'realm')).locked, JSON.stringify(locked));
    await write('Bot 0002', 'realm', 'kim');
    await done('Bot 0002 — Realm 아이디 "kim": 적었습니다.');
    ok('no pair is filled meanwhile (a bot not read yet may hold another partner), it is said why, and "짝으로 채우기" is not offered', makers('Bot 0002') === 'kim/-' && (await text('editNote')).includes('봇 2개를 아직 읽는 중이라') && !(await shown('pairFillChip')), `${makers('Bot 0002')} / ${await text('editNote')}`);
    // (one cell is being written in while the rest arrives: nothing is drawn anew under it)
    await (await handle('Bot 0003', 'realm')).evaluate(box => box.focus());
    await page.keyboard.type('적는 ');
    net.unread = [];
    const opened = await until(async () => { const now = await cell('Bot 0004', 'realm'); return now.locked ? null : now; });
    await page.keyboard.type('중');
    ok('once it has been read, the cell opens with what is in the bot, and what was being written elsewhere goes on', opened?.value === '원래 있던 값' && opened.says === '' && (await cell('Bot 0003', 'realm')).value === '적는 중', `${JSON.stringify(opened)} / ${(await cell('Bot 0003', 'realm')).value}`);
    await page.keyboard.press('Escape');
    await sleep(600);
    await write('Bot 0003', 'realm', 'kim');
    await done('Bot 0003 — Realm 아이디 "kim": 적었습니다.');
    ok('with every bot read, an id that goes with two partners fills nothing, as before', makers('Bot 0003') === 'kim/-' && (await text('editNote')).includes('"길동", "길똥"와 같이 적혀 있어'), `${makers('Bot 0003')} / ${await text('editNote')}`);

    // ---- 저장이 끝나기 전에 도로 고치기
    net.slow = 1500; net.sent.length = 0;
    await write('Bot 0005', 'realm', 'wrong'); await sleep(300);
    await write('Bot 0005', 'realm', '');
    await until(() => net.sent.length === 2 && makers('Bot 0005') === '-/-'); await sleep(1500);
    ok('an id written by mistake and taken out again before it was saved stays out, in the bot and on the page', net.sent.length === 2 && makers('Bot 0005') === '-/-' && (await cell('Bot 0005', 'realm')).value === '' && !(await cell('Bot 0005', 'realm')).saving, `${net.sent.length} sent / ${makers('Bot 0005')} / ${JSON.stringify(await cell('Bot 0005', 'realm'))}`);
    net.sent.length = 0;
    await write('Bot 0004', 'realm', '오타'); await sleep(300);
    await write('Bot 0004', 'realm', '원래 있던 값');
    await until(() => net.sent.length === 2, 8000); await sleep(3000);
    ok('the same for a cell that is put back to the value it had', net.sent.length === 2 && makers('Bot 0004') === '원래 있던 값/-' && (await cell('Bot 0004', 'realm')).value === '원래 있던 값', `${net.sent.length} sent / ${makers('Bot 0004')} / ${(await cell('Bot 0004', 'realm')).value}`);
    net.sent.length = 0;
    await write('Bot 0006', 'alias', '틀린 이름'); await sleep(300);
    await write('Bot 0006', 'alias', '');
    await until(() => net.sent.length === 2, 8000); await sleep(2500);
    ok('and for a translated name', net.sent.length === 2 && !(await aliases())[id['Bot 0006']] && (await cell('Bot 0006', 'alias')).value === '', `${net.sent.length} sent / ${JSON.stringify(await aliases())} / ${(await cell('Bot 0006', 'alias')).value}`);
    net.sent.length = 0;
    await write('Bot 0007', 'community', '맞는 값'); await sleep(300);
    await write('Bot 0007', 'community', '다른 말', 'Escape'); await sleep(200);
    const afterEscape = await cell('Bot 0007', 'community');
    await until(() => makers('Bot 0007') === '-/맞는 값'); await sleep(1500);
    ok('Esc in a cell that is being saved goes back to what is being saved, not to what was there before', afterEscape.value === '맞는 값' && makers('Bot 0007') === '-/맞는 값' && net.sent.length === 1, `${afterEscape.value} / ${makers('Bot 0007')} / ${net.sent.length} sent`);
    // written into all the picked ones, and one of them put right before that is saved
    await pick('Bot 0008'); await pick('Bot 0009'); await sleep(300);
    net.sent.length = 0;
    await write('Bot 0008', 'community', '모두에');
    await until(() => isOpen('spreadDialog'));
    await press('#spreadAll'); await sleep(400);
    const spreading = await cell('Bot 0009', 'community');
    await write('Bot 0009', 'community', '');
    const everyone = await until(() => net.sent.length === 2, 8000); await until(() => makers('Bot 0009') === '-/-', 8000); await sleep(2500);
    ok('"고른 2개 모두" shows at once in every cell it goes into; one that is emptied while they are being saved ends up empty, the other keeps the value', spreading.value === '모두에' && spreading.saving && Boolean(everyone) && makers('Bot 0008') === '-/모두에' && makers('Bot 0009') === '-/-', `${JSON.stringify(spreading)} / ${net.sent.length} sent / ${makers('Bot 0008')} ${makers('Bot 0009')}`);
    net.slow = 0;
    await press('#selectNone'); await sleep(300);

    // ---- 이름 번역 창
    await pick('Bot 0001'); await pick('Bot 0002'); await sleep(300);
    const values = () => page.$$eval('#translateList input', items => items.map(item => item.value).join(' | '));
    questions.length = 0; answer = false;
    await press('#translateButton'); await until(() => isOpen('translateDialog'));
    await page.keyboard.press('Escape'); await sleep(400);
    ok('the translation window with nothing in it closes without a question', !(await isOpen('translateDialog')) && questions.length === 0, questions.join(' / '));
    await press('#translateButton'); await until(() => isOpen('translateDialog'));
    await press('#translateGoogle'); await press('#translateStart');
    await until(async () => (await text('translateStatus')).includes('채웠습니다'));
    const filled = await values();
    const stays = [];
    for (const close of [() => page.keyboard.press('Escape'), () => page.keyboard.press('Escape'), () => press('#translateCancel')]) { await close(); await sleep(500); stays.push(`${await isOpen('translateDialog')}:${await values() === filled}`); }
    ok('with names filled in and not applied, Esc (twice running) and "닫기" ask first; answered no, the window and the names stay', stays.join() === 'true:true,true:true,true:true' && questions.length === 3 && questions.every(words => words.includes('아직 적용하지 않은 번역 이름이 2개 있습니다')) && filled === '옮긴 Bot 0001 | 옮긴 Bot 0002', `${stays.join()} / ${questions[0]} / ${filled}`);
    answer = true;
    await press('#translateCancel'); await sleep(500);
    ok('answered yes, it closes and nothing is written', !(await isOpen('translateDialog')) && Object.keys(await aliases()).length === 0);
    questions.length = 0;
    await press('#translateButton'); await until(() => isOpen('translateDialog'));
    await page.$eval('#translateList input', box => { box.value = '손으로 적음'; });
    await press('#translateApply'); await until(async () => !(await isOpen('translateDialog')));
    ok('"적용" writes and closes without a question', questions.length === 0 && (await aliases())[id['Bot 0001']] === '손으로 적음', `${questions.join(' / ')} ${JSON.stringify(await aliases())}`);
    await press('#selectNone'); await sleep(300);

    // ---- 이름으로 Realm에서 찾기
    questions.length = 0; answer = false;
    await press('#nameFindChip'); await until(() => isOpen('nameFindDialog'));
    await page.keyboard.press('Escape'); await sleep(400);
    ok('finding by name with nothing found yet closes without a question', !(await isOpen('nameFindDialog')) && questions.length === 0);
    await press('#nameFindChip'); await until(() => isOpen('nameFindDialog'));
    await press('#nameFindStart'); await until(async () => (await text('nameFindStatus')).includes('이번에 찾아 본 봇'), 40000);
    const finds = await page.$$eval('#nameFindList .find', items => items.length);
    const skipped = () => page.evaluate(() => (localStorage.getItem('bangju.nameFindSkipped') || '[]').length);
    const skippedBefore = await skipped();
    const kept = [];
    for (const close of [() => page.keyboard.press('Escape'), () => press('#nameFindCancel')]) { await close(); await sleep(500); kept.push(`${await isOpen('nameFindDialog')}:${await page.$$eval('#nameFindList .find', items => items.length) === finds}`); }
    ok('with something found and not written, Esc and "닫기" ask first; answered no, the finds stay and no bot is marked as passed over', finds > 1 && kept.join() === 'true:true,true:true' && questions.length === 2 && questions[0].includes(`찾은 후보 ${finds}개를 아직 적지 않았습니다`) && (await skipped()) === skippedBefore, `${finds} / ${kept.join()} / ${questions[0]}`);
    answer = true;
    await press('#nameFindCancel'); await sleep(500);
    ok('answered yes, it closes', !(await isOpen('nameFindDialog')) && (await skipped()) > skippedBefore);

    // ---- 휴지통 비우기
    for (const name of ['Bot 0006', 'Bot 0007']) await pick(name);
    await sleep(300); await press('#trashButton');
    await until(async () => (await lists()).trash.length === 2); await sleep(800);
    await press('#tabTrash'); await sleep(500);
    questions.length = 0;
    // (the question stands there; from another window one more bot goes to the trash)
    meanwhile = async () => { await tab.post('/api/bangju/archive/trash', { ids: [id['Bot 0008']] }); };
    await press('#emptyTrash');
    await done('완전히 지움');
    const left = (await lists()).trash.map(item => item.name).join();
    ok('"휴지통 비우기" deletes the bots it asked about and no others: one that came in meanwhile is still there', questions.length === 1 && questions[0].includes('휴지통의 봇 2개를 완전히 지울까요?') && left === 'Bot 0008' && (await text('editNote')) === '완전히 지움: 2개', `${questions.join()} / left ${left} / ${await text('editNote')}`);

    ok('no script errors', errors.length === 0, errors.join(' | '));
    await browser.close();
})().catch(error => { console.error('TEST CRASHED', error); process.exit(1); });
