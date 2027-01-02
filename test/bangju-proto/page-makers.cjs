'use strict';
// 보관함 화면의 만든 사람 두 칸(커뮤 아이디, Realm 아이디), 실제 브라우저:
// "태그 → 만든 사람"(빠른 고르기, 종류 고르기, 태그 빼기, 이어서 옮기기), 카드에 보이는 값, 찾기, Realm별·커뮤별 정렬,
// 고른 봇에 적기(같은 값이면 미리 채움, 빠른 고르기, 한 칸 비우기), 되돌리기.
// 사용: node page-makers.cjs <base> <root>   (서버는 BANGJU_ARCHIVE_SETTLE=now, seed2 자료 12개)
const fs = require('node:fs'); const path = require('node:path');
const puppeteer = require('puppeteer-core');
const { client, serverHash } = require('./h.cjs');
const [base, root] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (check, ms = 15000) => { const end = Date.now() + ms; for (;;) { const got = await check(); if (got) return got; if (Date.now() > end) return got; await sleep(150); } };
(async () => {
    const tab = await client(base).login();
    const read = await tab.readDb();
    const at = name => read.db.characters.findIndex(c => c.name === name);
    await tab.patchDb([
        { op: 'add', path: `/characters/${at('Bot 0001')}/tags`, value: ['판타지', 'gildong', 'kimR'] },
        { op: 'add', path: `/characters/${at('Bot 0002')}/tags`, value: ['gildong'] },
        { op: 'add', path: `/characters/${at('Bot 0004')}/tags`, value: ['kimR', '일상'] },
        { op: 'add', path: `/characters/${at('Bot 0006')}/creator`, value: '카드의 제작자' },
    ], serverHash(read.db));
    let list = (await tab.get('/api/bangju/archive')).json;
    const names = ['Bot 0001', 'Bot 0002', 'Bot 0003', 'Bot 0004', 'Bot 0005', 'Bot 0006'];
    await tab.post('/api/bangju/archive/move', { ids: names.map(name => list.active.find(c => c.name === name).id), direction: 'archive' });
    list = (await tab.get('/api/bangju/archive')).json;
    const id = name => list.archived.find(c => c.name === name).id;
    const card = name => JSON.parse(fs.readFileSync(path.join(root, 'risubard/bangju-archive/characters', id(name), 'metadata.json'), 'utf8'));

    const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('dialog', dialog => dialog.accept());
    await page.evaluateOnNewDocument(() => { try { localStorage.setItem('bangju.folderView', '0'); localStorage.setItem('bangju.pickedTop', '0'); localStorage.setItem('bangju.panel', 'all'); localStorage.setItem('bangju.sort', 'size'); } catch {} });
    await page.setViewport({ width: 1280, height: 1500, deviceScaleFactor: 1 });
    await page.goto(`${base}/bangju/archive`, { waitUntil: 'domcontentloaded' });
    await page.type('#password', 'test1234');
    await page.click('#loginButton');
    await page.waitForFunction(() => document.querySelectorAll('#list .row').length > 0, { timeout: 15000 });
    const text = sel => page.$eval(`#${sel}`, item => item.textContent.replace(/\s+/g, ' ').trim());
    const visible = sel => page.$eval(`#${sel}`, item => !item.classList.contains('hidden') && getComputedStyle(item).display !== 'none');
    const press = sel => page.evaluate(wanted => document.querySelector(wanted).click(), sel);
    const open = sel => page.$eval(`#${sel}`, box => box.open);
    const rows = () => page.$$eval('#list .row .name', items => items.map(item => item.textContent).join(','));
    const heads = () => page.$$eval('#list .group', items => items.map(item => item.textContent).join(' | '));
    const who = () => page.$$eval('#list .row', items => Object.fromEntries(items.map(row => [row.querySelector('.name').textContent, row.querySelector('.who').textContent])));
    const picks = box => page.$$eval(`#${box} button`, items => items.map(item => item.textContent.trim().replace(/\s+/g, ' ') + (item.classList.contains('start') ? '*' : '')).join(' | '));
    const type = async (sel, value) => { await page.$eval(`#${sel}`, box => { box.value = ''; }); await page.type(`#${sel}`, value); await sleep(120); };
    const pick = name => page.evaluate(wanted => [...document.querySelectorAll('#list .row')].find(row => row.querySelector('.name').textContent === wanted).click(), name);
    const sortBy = async value => { await page.select('#sort', value); await page.$eval('#sort', box => box.dispatchEvent(new Event('change'))); await sleep(200); };
    const done = words => until(async () => (await text('editNote')).includes(words));

    await press('#tabArchived');
    await until(async () => (await page.$$eval('#list .row .extra', items => items.filter(item => item.textContent).length)) === 6, 20000);
    await sortBy('name');
    ok('a bot with nothing written shows the card\'s own creator, or nothing', (await who())['Bot 0006'] === '제작자 카드의 제작자' && (await who())['Bot 0001'] === '', JSON.stringify(await who()));

    // --- a tag moved into one of the two values
    ok('"태그 → 만든 사람" is offered in the archive tab', await visible('moveTagChip'));
    await press('#moveTagChip');
    await page.waitForFunction(() => document.getElementById('moveTagDialog').open);
    await type('moveTagInput', 'gil');
    ok('typing a few letters lists the tags that start with them, with how many bots carry each', (await picks('moveTagSuggest')) === 'gildong 2*' && await page.$eval('#moveTagApply', b => b.disabled), await picks('moveTagSuggest'));
    await press('#moveTagSuggest button');
    await press('#moveTagCommunity');
    ok('picking it fills the box; with a kind chosen the page says what will happen', await page.$eval('#moveTagInput', b => b.value) === 'gildong'
        && (await text('moveTagPlan')) === '옮기면: 태그 "gildong"가 달린 보관 봇의 커뮤 아이디 칸에 "gildong"를 적습니다, 태그는 그대로 둡니다. 되돌릴 수 있습니다.', await text('moveTagPlan'));
    await press('#moveTagApply');
    await done('태그 "gildong" → 커뮤 아이디: 바뀐 봇 2개');
    await sleep(400);
    ok('the bots that carry the tag get it as their community id; the window opens again for the next tag, same kind', (await who())['Bot 0001'] === '커뮤 gildong' && (await who())['Bot 0002'] === '커뮤 gildong' && (await who())['Bot 0003'] === ''
        && await open('moveTagDialog') && await page.$eval('#moveTagInput', b => b.value) === '' && await page.$eval('#moveTagCommunity', b => b.getAttribute('aria-pressed')) === 'true',
        `${JSON.stringify(await who())} / ${await text('editNote')}`);
    await type('moveTagInput', 'kimR');
    await press('#moveTagRealm');
    await press('#moveTagDrop');
    await press('#moveTagApply');
    await done('태그 "kimR" → Realm 아이디: 바뀐 봇 2개');
    await sleep(400);
    await press('#moveTagCancel');
    const tagsOf = name => page.$$eval('#list .row', (items, wanted) => [...items.find(row => row.querySelector('.name').textContent === wanted).querySelectorAll('.tags .tag')].map(t => t.textContent).join(','), name);
    ok('with "빼기" the tag leaves the bot as it becomes the Realm id', (await who())['Bot 0001'] === 'Realm kimR · 커뮤 gildong' && (await who())['Bot 0004'] === 'Realm kimR' && card('Bot 0001').tags.join() === '판타지,gildong'
        && card('Bot 0004').tags.join() === '일상' && JSON.stringify(card('Bot 0001').extentions.bangjuMakers) === '{"community":"gildong","realm":"kimR"}',
        `${JSON.stringify(await who())} / ${card('Bot 0001').tags} / ${await tagsOf('Bot 0001')}`);
    ok('the last change can be undone and the button says what it was', await visible('undoButton') && (await page.$eval('#undoButton', b => b.title)) === '태그 "kimR"를 Realm 아이디로 옮긴 것(태그는 뺌) · 2개', await page.$eval('#undoButton', b => b.title));

    // --- finding and sorting by them
    await type('search', 'kimr');
    ok('searching finds a bot by its makers too', (await rows()) === 'Bot 0001,Bot 0004', await rows());
    await page.$eval('#search', box => { box.value = ''; box.dispatchEvent(new Event('input')); });
    await sortBy('realm');
    ok('"Realm별" brings the bots of one Realm id together, the ones without it last', (await rows()) === 'Bot 0001,Bot 0004,Bot 0002,Bot 0003,Bot 0005,Bot 0006' && (await heads()) === 'kimR · 2개 | Realm 아이디 없음 · 4개'
        && (await page.$eval('#sortChips .chip.on', chip => chip.title)).startsWith('지금 가나다순.'), `${await rows()} / ${await heads()}`);
    await sortBy('community');
    ok('"커뮤별" does the same for the community id', (await rows()) === 'Bot 0001,Bot 0002,Bot 0003,Bot 0004,Bot 0005,Bot 0006' && (await heads()) === 'gildong · 2개 | 커뮤 아이디 없음 · 4개', `${await rows()} / ${await heads()}`);
    await sortBy('name');

    // --- writing them into the picked bots
    await pick('Bot 0003'); await pick('Bot 0005');
    ok('"만든 사람" is offered for picked kept bots', await visible('makersButton') && !(await page.$eval('#makersButton', b => b.disabled)));
    await press('#makersButton');
    await page.waitForFunction(() => document.getElementById('makersDialog').open);
    ok('nothing to apply until something is written', await page.$eval('#makersApply', b => b.disabled) && (await text('makersNote')).startsWith('고른 보관 봇 2개에 만든 사람을 적습니다.'), await text('makersNote'));
    await type('makerCommunity', 'gi');
    ok('the values written before are offered while typing', (await picks('makerCommunitySuggest')) === 'gildong 2*', await picks('makerCommunitySuggest'));
    await press('#makerCommunitySuggest button');
    await type('makerRealm', 'newR');
    ok('the page says what will be written', (await text('makersPlan')) === '적용하면: 커뮤 아이디 "gildong", Realm 아이디 "newR". 적지 않은 칸은 그대로 둡니다.', await text('makersPlan'));
    await press('#makersApply');
    await done('만든 사람 고치기: 바뀐 봇 2개');
    await sleep(400);
    ok('both bots carry the two values, in their files too', (await who())['Bot 0003'] === 'Realm newR · 커뮤 gildong' && (await who())['Bot 0005'] === 'Realm newR · 커뮤 gildong'
        && JSON.stringify(card('Bot 0005').extentions.bangjuMakers) === '{"community":"gildong","realm":"newR"}', JSON.stringify(await who()));
    await page.keyboard.press('Escape'); await sleep(150);   // the two bots are still picked: start over with one
    await pick('Bot 0003');
    await press('#makersButton');
    await page.waitForFunction(() => document.getElementById('makersDialog').open);
    ok('for bots that share their values the boxes start with them', await page.$eval('#makerCommunity', b => b.value) === 'gildong' && await page.$eval('#makerRealm', b => b.value) === 'newR');
    await press('#makerRealmClear');
    await page.$eval('#makerCommunity', box => { box.value = ''; box.dispatchEvent(new Event('input')); });
    ok('"이 칸 비우기" clears one value and leaves the other as it is', (await text('makersPlan')) === '적용하면: Realm 아이디 비우기. 적지 않은 칸은 그대로 둡니다.', await text('makersPlan'));
    await press('#makersApply');
    await done('만든 사람 고치기: 바뀐 봇 1개');
    await sleep(400);
    ok('that bot keeps its community id only', (await who())['Bot 0003'] === '커뮤 gildong' && (await who())['Bot 0005'] === 'Realm newR · 커뮤 gildong', JSON.stringify(await who()));
    await press('#undoButton');
    await done('되돌리기: 되돌린 봇 1개');
    await sleep(400);
    ok('undo brings the cleared value back', (await who())['Bot 0003'] === 'Realm newR · 커뮤 gildong' && card('Bot 0003').extentions.bangjuMakers.realm === 'newR', `${JSON.stringify(await who())} / ${await text('editNote')}`);

    await press('#tabActive');
    ok('bots in use are not edited here (the easy mode does that)', !(await visible('makersButton')) && !(await visible('moveTagChip')));
    ok('no errors on the page', errors.length === 0, errors.join(' | '));
    await browser.close();
})().catch(e => { console.error('TEST CRASHED', e); process.exit(1); });
