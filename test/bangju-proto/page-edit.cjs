'use strict';
// 보관함 화면에서 보관된 봇 고치기(실제 브라우저): 태그 넣기·빼기 창, 불러올 때 들어갈 폴더 창, 되돌리기 버튼.
// 사용: node page-edit.cjs <base> <root> [사진 폴더]   (서버는 BANGJU_ARCHIVE_SETTLE=now, seed2 자료 12개)
const fs = require('node:fs'); const path = require('node:path');
const puppeteer = require('puppeteer-core');
const { client, serverHash } = require('./h.cjs');
const [base, root, shots] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const card = id => JSON.parse(fs.readFileSync(path.join(root, 'risubard/bangju-archive/characters', id, 'metadata.json'), 'utf8'));
(async () => {
    let tab = await client(base).login();
    let read = await tab.readDb();
    const at = name => read.db.characters.findIndex(c => c.name === name);
    const cha = name => read.db.characters[at(name)].chaId;
    const inFolder = [cha('Bot 0003'), cha('Bot 0005')];
    const rest = read.db.characters.map(c => c.chaId).filter(id => !inFolder.includes(id));
    await tab.patchDb([
        { op: 'add', path: `/characters/${at('Bot 0003')}/tags`, value: ['판타지', '완결'] },
        { op: 'add', path: `/characters/${at('Bot 0005')}/tags`, value: ['판타지', 'female'] },
        { op: 'add', path: `/characters/${at('Bot 0001')}/tags`, value: ['현대', 'female'] },
        { op: 'replace', path: '/characterOrder', value: [{ name: '자주 쓰는 것', data: inFolder, color: '', id: 'folder-1' }, { name: '나중에', data: [], color: '', id: 'folder-2' }, ...rest] },
    ], serverHash(read.db));
    const list = (await tab.get('/api/bangju/archive')).json;
    const idOf = name => list.active.find(c => c.name === name).id;
    const [b3, b5, b7] = ['Bot 0003', 'Bot 0005', 'Bot 0007'].map(idOf);
    await tab.post('/api/bangju/archive/move', { ids: [b3, b5, b7], direction: 'archive' });
    tab = await client(base).login(); read = await tab.readDb();
    await tab.patchDb([{ op: 'replace', path: '/characterOrder', value: [{ name: '자주 쓰는 것', data: [], color: '', id: 'folder-1' }, { name: '나중에', data: [], color: '', id: 'folder-2' }, ...rest] }], serverHash(read.db));

    const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
    const page = await browser.newPage();
    // These checks were written for the plain list: the folder tiles and "picked on top" (on by default, checked in page-manage.cjs) are switched off here.
    await page.evaluateOnNewDocument(() => { try { localStorage.setItem('bangju.folderView', '0'); localStorage.setItem('bangju.pickedTop', '0'); localStorage.setItem('bangju.panel', 'all'); localStorage.setItem('bangju.sort', 'size'); } catch {} });
    const errors = [];
    const asked = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('dialog', dialog => { asked.push(dialog.message()); dialog.accept(); });
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    await page.goto(`${base}/bangju/archive`, { waitUntil: 'domcontentloaded' });
    await page.type('#password', 'test1234');
    await page.click('#loginButton');
    await page.waitForFunction(() => document.querySelectorAll('#list .row').length > 0, { timeout: 15000 });
    const shot = async name => { if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) }); };
    const visible = id => page.$eval(`#${id}`, item => !item.classList.contains('hidden') && item.getClientRects().length > 0);
    const disabled = id => page.$eval(`#${id}`, item => item.disabled);
    const text = id => page.$eval(`#${id}`, item => item.textContent.trim());
    const rows = () => page.$$eval('#list .row', list => list.map(row => `${row.querySelector('.name').textContent}: ${[...row.querySelectorAll('.tags span')].map(chip => chip.textContent).join(',')}`).join(' | '));
    const pick = name => page.$$eval('#list .row', (list, wanted) => { const row = list.find(item => item.querySelector('.name').textContent === wanted); row.click(); }, name);
    const chips = () => page.$$eval('#tagsSuggest button', list => list.map(chip => chip.textContent.replace(/\s+/g, ' ').trim() + (chip.classList.contains('start') ? '*' : '')).join(' | '));
    const settle = async () => { await page.waitForFunction(() => !document.getElementById('result').textContent.includes('중입니다'), { timeout: 20000 }); await sleep(400); };

    ok('in "쓰는 것" tags are not edited here (bots in use can be put into folders, page-manage.cjs)', !(await visible('tagsButton')) && await visible('folderButton') && !(await visible('trashButton')) && !(await visible('undoButton')) && await visible('keepOnlyButton'));
    await page.click('#tabArchived');
    await page.select('#sort', 'name');
    await sleep(300);
    ok('in "보관함" they are shown, and wait for a choice', await visible('tagsButton') && await visible('folderButton') && await disabled('tagsButton') && await disabled('folderButton')
        && (await text('selected')) === '불러오거나 고칠 봇을 고르세요', await text('selected'));
    ok('the archived bots show their tags and folder', (await rows()) === 'Bot 0003: 폴더: 자주 쓰는 것,판타지,완결 | Bot 0005: 폴더: 자주 쓰는 것,판타지,female | Bot 0007: ', await rows());

    // --- tags: add, with suggestions from the tags in use
    await pick('Bot 0003'); await pick('Bot 0007');
    await page.click('#tagsButton');
    await page.waitForFunction(() => document.getElementById('tagsDialog').open);
    await page.waitForFunction(() => !document.getElementById('tagsNote').textContent.includes('8개까지만'), { timeout: 5000 });
    await sleep(300);
    ok('the tag window opens for the chosen bots, in "넣기", offering every tag in use (most used first)', (await text('tagsNote')).startsWith('고른 보관 봇 2개')
        && (await chips()) === '판타지 2 | female 2 | 완결 1 | 현대 1' && await disabled('tagsApply'), `${await text('tagsNote')} / ${await chips()}`);
    await page.type('#tagsInput', 'fem');
    ok('typing a piece puts the tags that start with it first, marked', (await chips()) === 'female 2*', await chips());
    await page.click('#tagsSuggest button');
    ok('choosing a suggestion completes the tag and makes room for the next', (await page.$eval('#tagsInput', box => box.value)) === 'female, ' && (await text('tagsPlan')) === '바뀌는 봇 2개 · 이미 그런 봇 0개', `${await page.$eval('#tagsInput', box => box.value)} / ${await text('tagsPlan')}`);
    await page.type('#tagsInput', '#판타지, 새 태그');
    ok('the plan counts the bots that would change', (await text('tagsPlan')) === '바뀌는 봇 2개 · 이미 그런 봇 0개' && (await text('tagsApply')) === '넣기', await text('tagsPlan'));
    await shot('edit-tags');
    await page.click('#tagsApply');
    await settle();
    const afterAdd = await text('result');
    ok('the result says what was done', afterAdd.startsWith('태그 넣기 [female, 판타지, 새 태그]: 바뀐 봇 2개, 이미 그런 봇 0개') && afterAdd.includes('불러오면 이 태그 그대로'), afterAdd);
    ok('the bots\' own files hold the tags', JSON.stringify(card(b3).tags) === '["판타지","완결","female","새 태그"]' && JSON.stringify(card(b7).tags) === '["female","판타지","새 태그"]' && JSON.stringify(card(b5).tags) === '["판타지","female"]',
        JSON.stringify([card(b3).tags, card(b7).tags]));
    ok('the list shows them, and the chosen bots stay chosen', (await rows()) === 'Bot 0003: 폴더: 자주 쓰는 것,판타지,완결,female,새 태그 | Bot 0005: 폴더: 자주 쓰는 것,판타지,female | Bot 0007: female,판타지,새 태그'
        && (await text('selected')).startsWith('2개 고름') && (await text('editNote')).startsWith('태그 넣기 [female, 판타지, 새 태그]: 바뀐 봇 2개'), `${await rows()} / ${await text('selected')}`);
    const undoTitle = () => page.$eval('#undoButton', item => item.title);
    ok('an undo button appears in the bottom bar, where it is always in reach', await visible('undoButton') && (await text('undoButton')) === '방금 고친 것 되돌리기' && (await undoTitle()) === '태그 넣기 [female, 판타지, 새 태그] · 2개'
        && await page.$eval('#undoButton', item => Boolean(item.closest('.dock'))), await undoTitle());

    // --- tags: remove, offering the tags the chosen bots have
    await page.click('#tagsButton');
    await page.waitForFunction(() => document.getElementById('tagsDialog').open);
    await page.click('#tagsModeRemove');
    await page.waitForFunction(() => !document.getElementById('tagsNote').textContent.includes('8개까지만'), { timeout: 5000 });
    await sleep(300);
    ok('"빼기" offers the tags the chosen bots have, with how many of them have each', (await chips()) === '새 태그 2 | 판타지 2 | female 2 | 완결 1', await chips());
    await page.evaluate(() => [...document.querySelectorAll('#tagsSuggest button')].find(chip => chip.dataset.tag === '완결').click());
    ok('the plan knows only one of them has that tag', (await text('tagsPlan')) === '바뀌는 봇 1개 · 이미 그런 봇 1개' && (await text('tagsApply')) === '빼기', await text('tagsPlan'));
    await page.click('#tagsApply');
    await settle();
    ok('removed from the bot that had it', (await text('result')).startsWith('태그 빼기 [완결]: 바뀐 봇 1개, 이미 그런 봇 1개') && JSON.stringify(card(b3).tags) === '["판타지","female","새 태그"]', await text('result'));
    await page.click('#undoButton');
    await settle();
    ok('undo asks first, puts the tag back where it was, and the button goes away', asked.some(message => message.includes('태그 빼기 [완결] · 1개') && message.includes('되돌릴까요'))
        && (await text('result')).startsWith('되돌리기: 되돌린 봇 1개') && JSON.stringify(card(b3).tags) === '["판타지","완결","female","새 태그"]' && !(await visible('undoButton')), `${await text('result')} / ${JSON.stringify(card(b3).tags)}`);

    // --- the folder a bot goes into when it is restored
    await page.$eval('#selectNone', button => button.click());   // (by script: on a phone-sized screen the bar at the bottom can lie over this chip)
    await pick('Bot 0007');
    await page.click('#folderButton');
    await page.waitForFunction(() => document.getElementById('folderDialog').open);
    const offered = await page.$$eval('#folderChoice option', options => options.map(option => option.textContent).join(' | '));
    ok('the folder window offers the app\'s folders and "폴더 없음", and says where the bot is now', offered === '자주 쓰는 것 | 나중에 | 폴더 없음'
        && (await text('folderPlan')) === '지금: 폴더 없음 1개' && (await page.$eval('#folderChoice', box => box.value)) === '' && (await text('folderNote')).includes('간편 모드'), `${offered} / ${await text('folderPlan')}`);
    await page.select('#folderChoice', 'folder-2');
    await shot('edit-folder');
    await page.click('#folderApply');
    await settle();
    ok('the result names the folder, and the list shows it', (await text('result')).startsWith('들어갈 폴더 "나중에": 바뀐 봇 1개, 이미 그런 봇 0개') && (await rows()).includes('Bot 0007: 폴더: 나중에,female')
        && (await undoTitle()) === '들어갈 폴더를 "나중에"로 정한 것 · 1개', `${await text('result')} / ${await rows()}`);
    await shot('edit-result');

    // --- after a reload the undo button is still there; restoring puts the bot into the chosen folder
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.type('#password', 'test1234');
    await page.click('#loginButton');
    await page.waitForFunction(() => document.querySelectorAll('#list .row').length > 0, { timeout: 15000 });
    await page.click('#tabArchived');
    await page.waitForFunction(() => !document.getElementById('undoButton').classList.contains('hidden'), { timeout: 10000 }).catch(() => {});
    ok('the undo button is still there after the page is opened again', await visible('undoButton') && (await undoTitle()).includes('"나중에"'), await undoTitle());
    await pick('Bot 0007');
    await page.click('#moveButton');
    await settle();
    await page.waitForFunction(() => document.getElementById('result').textContent.includes('불러오기 1개 완료'), { timeout: 20000 });
    tab = await client(base).login(); read = await tab.readDb();
    const bot7 = read.db.characters.find(c => c.name === 'Bot 0007');
    ok('restored from the page: the bot is in the chosen folder with its tags', Boolean(bot7) && read.db.characterOrder.find(item => item.id === 'folder-2').data.join() === bot7.chaId
        && JSON.stringify(bot7.tags) === '["female","판타지","새 태그"]', JSON.stringify({ folder: read.db.characterOrder.find(item => item.id === 'folder-2'), tags: bot7?.tags }));
    ok('no script error on the page', errors.length === 0, errors.join(' / '));
    await browser.close();
})().catch(e => { console.error('TEST CRASHED', e); process.exit(1); });
