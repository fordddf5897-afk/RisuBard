'use strict';
// 보관함 화면의 새 모양(실제 브라우저): 카드 격자, 폴더·태그·정렬 칩 줄, 작은 표지와 "크게 보기"(원본), 보관함에서 폴더 만들기·이름 바꾸기·지우기.
// 사용: node page-look.cjs <base> <root> [사진 폴더]   (서버는 BANGJU_ARCHIVE_SETTLE=now, seed2 자료 12개)
const fs = require('node:fs'); const path = require('node:path');
const puppeteer = require('puppeteer-core');
const { client, serverHash } = require('./h.cjs');
const Vips = require(path.join(__dirname, '../../node_modules/wasm-vips'));
const [base, root, shots] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (check, ms = 10000) => { const end = Date.now() + ms; for (;;) { const got = await check(); if (got) return got; if (Date.now() > end) return got; await sleep(150); } };
(async () => {
    const vips = await Vips();
    const picture = (width, height) => { const image = vips.Image.gaussnoise(width, height, { mean: 128, sigma: 60 }).cast('uchar'); try { return Buffer.from(image.writeToBuffer('.png')); } finally { image.delete(); } };
    const original = picture(900, 1200);
    let tab = await client(base).login();
    let read = await tab.readDb();
    const at = name => read.db.characters.findIndex(c => c.name === name);
    const cha = name => read.db.characters[at(name)].chaId;
    const inFolder = [cha('Bot 0002'), cha('Bot 0003')];
    const rest = read.db.characters.map(c => c.chaId).filter(id => !inFolder.includes(id));
    await tab.writeKey('assets/look-cover.png', original);
    await tab.patchDb([
        { op: 'add', path: `/characters/${at('Bot 0002')}/tags`, value: ['판타지', '모험'] },
        { op: 'add', path: `/characters/${at('Bot 0003')}/tags`, value: ['판타지'] },
        { op: 'add', path: `/characters/${at('Bot 0005')}/tags`, value: ['일상'] },
        { op: 'add', path: `/characters/${at('Bot 0007')}/tags`, value: ['판타지', '일상'] },
        { op: 'replace', path: `/characters/${at('Bot 0005')}/image`, value: 'assets/look-cover.png' },
        { op: 'replace', path: '/characterOrder', value: [{ name: '자주 쓰는 것', data: inFolder, color: 'default', id: 'folder-1' }, ...rest] },
    ], serverHash(read.db));
    const list = (await tab.get('/api/bangju/archive')).json;
    const idOf = name => list.active.find(c => c.name === name).id;
    const archivedNames = ['Bot 0003', 'Bot 0005', 'Bot 0007', 'Bot 0008'];
    await tab.post('/api/bangju/archive/move', { ids: archivedNames.map(idOf), direction: 'archive' });
    tab = await client(base).login(); read = await tab.readDb();
    await tab.patchDb([{ op: 'replace', path: '/characterOrder', value: [{ name: '자주 쓰는 것', data: [cha('Bot 0002')], color: 'default', id: 'folder-1' }, ...rest.filter(id => read.db.characters.some(c => c.chaId === id))] }], serverHash(read.db));

    const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
    const page = await browser.newPage();
    // These checks were written for the plain list: the folder tiles and "picked on top" (on by default, checked in page-manage.cjs) are switched off here.
    await page.evaluateOnNewDocument(() => { try { localStorage.setItem('bangju.folderView', '0'); localStorage.setItem('bangju.pickedTop', '0'); localStorage.setItem('bangju.panel', 'all'); localStorage.setItem('bangju.sort', 'size'); } catch {} });
    const errors = [];
    const asked = [];
    const coverRequests = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('dialog', dialog => { asked.push(dialog.message()); dialog.accept(); });
    page.on('request', request => { if (request.url().includes('/api/bangju/archive/cover/')) coverRequests.push(request.url().replace(base, '')); });
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    const open = async () => {
        await page.goto(`${base}/bangju/archive`, { waitUntil: 'domcontentloaded' });
        await page.type('#password', 'test1234');
        await page.click('#loginButton');
        await page.waitForFunction(() => document.querySelectorAll('#list .row').length > 0, { timeout: 15000 });
    };
    const shot = async name => { if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) }); };
    const text = id => page.$eval(`#${id}`, item => item.textContent.replace(/\s+/g, ' ').trim());
    // a chip as "label count", with * when it is the chosen one and (made) for a folder made in the archive
    const chips = id => page.$$eval(`#${id} .chip`, items => items.map(item => item.firstChild.textContent.trim() + (item.querySelector('i') ? ' ' + item.querySelector('i').textContent : '')
        + (item.classList.contains('on') ? '*' : '') + (item.classList.contains('made') ? '(made)' : '')).join(' | '));
    const names = () => page.$$eval('#list .row .name', items => items.map(item => item.textContent).join(','));
    const press = selector => page.evaluate(wanted => document.querySelector(wanted).click(), selector);
    const chipOf = (box, label) => page.$$eval(`#${box} .chip`, (items, wanted) => { const chip = items.find(item => item.textContent.replace(/\s+/g, ' ').trim().startsWith(wanted)); if (!chip) return false; chip.click(); return true; }, label);
    const pick = name => page.evaluate(wanted => [...document.querySelectorAll('#list .row')].find(row => row.querySelector('.name').textContent === wanted).click(), name);
    const listClass = () => page.$eval('#list', item => item.className);

    await open();
    // --- the look: one sticky top, a folded totals line, card grid
    const top = await page.evaluate(() => ({ sticky: getComputedStyle(document.querySelector('header.top')).position, search: !document.getElementById('searchRow').classList.contains('hidden'), totalsOpen: document.getElementById('totalsBox').open, dark: getComputedStyle(document.body).backgroundColor }));
    ok('the top (title and search) stays in place, the totals are one folded line, the page is dark like the easy mode', top.sticky === 'sticky' && top.search && !top.totalsOpen && top.dark === 'rgb(41, 45, 62)'
        && /^쓰는 것 글 데이터 .*MB · 한도의 \d+%$/.test(await text('totalsLine')), `${JSON.stringify(top)} / ${await text('totalsLine')}`);
    const grid = await page.evaluate(() => { const rows = [...document.querySelectorAll('#list .row')]; const tops = rows.map(row => Math.round(row.getBoundingClientRect().top)); return { columns: tops.filter(value => value === tops[0]).length, cover: getComputedStyle(rows[0].querySelector('.cover')).aspectRatio, rows: rows.length }; });
    ok('bots are shown as cards with a cover on top, two in a row on a phone, covers on', (await listClass()) === 'list cards size-m' && grid.columns === 2 && grid.cover === '3 / 4' && grid.rows === 8
        && await page.$eval('#showCovers', box => box.checked), `${await listClass()} ${JSON.stringify(grid)}`);
    ok('the tabs carry the counts', (await text('tabActive')) === '쓰는 것 8' && (await text('tabArchived')) === '보관함 4');

    // --- folder chips, tag chips, sort chips
    ok('"쓰는 것": folder chips with counts, no "new folder" (the app\'s folders are made in the app)', (await chips('folderChips')) === '전체 8* | 자주 쓰는 것 1 | 폴더 없음 7', await chips('folderChips'));
    ok('tag chips show the tags in use, most used first', (await chips('tagChips')) === '#모험 1 | #판타지 1', await chips('tagChips'));
    await chipOf('folderChips', '자주 쓰는 것');
    ok('a folder chip shows only that folder', (await names()) === 'Bot 0002' && (await chips('folderChips')) === '전체 8 | 자주 쓰는 것 1* | ✎ 폴더 고치기 | 폴더 없음 7' && await page.$eval('#folder', box => box.value) === 'folder-1', await names());
    await chipOf('folderChips', '전체');
    await press('#tabArchived');
    await sleep(300);
    ok('"보관함": "new folder" comes first; the folder the archived bot was in is there', (await chips('folderChips')) === '+ 새 폴더 | 전체 4* | 자주 쓰는 것 1 | 폴더 없음 3', await chips('folderChips'));
    await chipOf('sortChips', '이름');
    ok('sort chips: by name', (await names()) === 'Bot 0003,Bot 0005,Bot 0007,Bot 0008' && (await chips('sortChips')) === '이름 ▲* | 폴더별 | Realm별 | 커뮤별 | 비슷한 것끼리 | 최근 대화 | 최근 추가 | 최근 수정 | 용량 | 토큰 | 에셋' && (await page.$eval('#sortChips .chip.on', chip => chip.title)).startsWith('지금 가나다순.'), `${await names()} / ${await chips('sortChips')}`);
    await press('#sortChips .chip.on');
    ok('and upside down, by pressing the same sort once more', (await names()) === 'Bot 0008,Bot 0007,Bot 0005,Bot 0003' && (await page.$eval('#sortChips .chip.on', chip => chip.textContent + ' / ' + chip.title)).startsWith('이름 ▼ / 지금 가나다 거꾸로.'), await names());
    await press('#sortChips .chip.on');
    ok('tag chips of the archived bots', (await chips('tagChips')) === '#판타지 2 | #일상 2' || (await chips('tagChips')) === '#일상 2 | #판타지 2', await chips('tagChips'));
    await chipOf('tagChips', '#판타지');
    ok('a tag chip shows only the bots with that tag; pressing it again shows all', (await names()) === 'Bot 0003,Bot 0007' && (await chips('tagChips')).includes('#판타지 2*'), await names());
    await chipOf('tagChips', '#판타지');
    ok('(all again)', (await names()) === 'Bot 0003,Bot 0005,Bot 0007,Bot 0008');

    // --- covers: the card gets the small picture; the original only on "크게 보기"
    await until(() => page.$$eval('#list .cover', covers => covers.some(cover => cover.style.backgroundImage)), 15000);
    const smallOnly = coverRequests.length > 0 && coverRequests.every(url => url.endsWith('?small=1'));
    ok('cards ask only for small covers', smallOnly, coverRequests.join(' '));
    await shot('look-cards');
    await page.evaluate(() => [...document.querySelectorAll('#list .row')].find(row => row.querySelector('.name').textContent === 'Bot 0005').querySelector('.zoom').click());
    await until(() => page.$('#viewerPicture img'), 15000);
    await sleep(300);
    const viewer = await page.evaluate(() => { const image = document.querySelector('#viewerPicture img'); return { open: document.getElementById('viewer').open, width: image?.naturalWidth, height: image?.naturalHeight, name: document.getElementById('viewerName').textContent, info: document.getElementById('viewerInfo').textContent, tags: [...document.querySelectorAll('#viewerTags span')].map(item => item.textContent).join() }; });
    ok('"크게 보기" opens the original picture with the bot\'s name, facts and tags; choosing is untouched', viewer.open && viewer.width === 900 && viewer.height === 1200 && viewer.name === 'Bot 0005' && viewer.tags === '일상'
        && viewer.info.includes('불러올 때 들어갈 폴더: 폴더 없음') && coverRequests.filter(url => !url.includes('small')).length === 1 && (await text('selected')) === '불러오거나 고칠 봇을 고르세요', JSON.stringify(viewer));
    await shot('look-viewer');
    await press('#viewerClose');
    ok('closing it lets the picture go', !(await page.$eval('#viewer', item => item.open)) && !(await page.$('#viewerPicture img')));

    // --- the views are cards and the table (the line view is gone); a browser that remembered "lines" opens with cards
    ok('there is no line view to choose', !(await page.$('#viewLines')) && await page.$$eval('#menuBar .seg button', items => items.map(item => item.textContent).join('|')) === '카드|표|작게|중간|크게');
    await page.evaluate(() => localStorage.setItem('bangju.view', 'lines'));
    await open();
    await press('#tabArchived');
    ok('a browser that remembered the line view opens with cards', (await listClass()).startsWith('list cards'), await listClass());
    await page.select('#sort', 'name');

    // --- folders made in the archive
    await press('#newFolderChip');
    await page.waitForFunction(() => document.getElementById('newFolderDialog').open);
    await page.type('#newFolderName', '자주 쓰는 것');
    await press('#newFolderApply');
    await until(async () => (await text('newFolderError')) !== '', 5000);
    ok('a folder name already in use is refused, in words', (await text('newFolderError')) === '같은 이름의 폴더가 이미 있습니다.' && await page.$eval('#newFolderDialog', item => item.open), await text('newFolderError'));
    await page.$eval('#newFolderName', box => { box.value = ''; });
    await page.type('#newFolderName', '나중에 할 것');
    await press('#newFolderApply');
    await until(async () => (await chips('folderChips')).includes('나중에 할 것'), 10000);
    ok('a new folder appears among the folder chips, marked as made here', (await chips('folderChips')) === '+ 새 폴더 | 전체 4* | 자주 쓰는 것 1 | 나중에 할 것 0(made) | 폴더 없음 3' && (await text('editNote')).startsWith('새 폴더 "나중에 할 것"를 만들었습니다'), `${await chips('folderChips')} / ${await text('editNote')}`);
    await pick('Bot 0007'); await pick('Bot 0008');
    await press('#folderButton');
    await page.waitForFunction(() => document.getElementById('folderDialog').open);
    const offered = await page.$$eval('#folderChoice option', options => options.map(option => option.textContent).join(' | '));
    ok('the folder window offers it too', offered === '자주 쓰는 것 | 나중에 할 것 | 폴더 없음', offered);
    // a second new folder, made from inside the folder window: the window comes back with it chosen
    await press('#folderNew');
    await page.waitForFunction(() => document.getElementById('newFolderDialog').open && !document.getElementById('folderDialog').open);
    await page.type('#newFolderName', '겨울에 할 것');
    await press('#newFolderApply');
    await page.waitForFunction(() => document.getElementById('folderDialog').open, { timeout: 10000 });
    const chosenNow = await page.$eval('#folderChoice', box => box.options[box.selectedIndex].textContent);
    ok('a folder made from inside the folder window is chosen when the window comes back, with the bots still picked', chosenNow === '겨울에 할 것' && (await text('folderNote')).startsWith('고른 보관 봇 2개'), chosenNow);
    await shot('look-folder-window');
    await press('#folderApply');
    await page.waitForFunction(() => document.getElementById('result').textContent.startsWith('들어갈 폴더 "겨울에 할 것": 바뀐 봇 2개'), { timeout: 15000 });
    await sleep(400);
    ok('the bots are in the new folder', (await chips('folderChips')) === '+ 새 폴더 | 전체 4* | 자주 쓰는 것 1 | 나중에 할 것 0(made) | 겨울에 할 것 2(made) | 폴더 없음 1', await chips('folderChips'));
    const settings = () => JSON.parse(fs.readFileSync(path.join(root, 'settings/app.json'), 'utf8')).characterOrder.filter(item => item && typeof item === 'object').map(item => item.name).join();
    ok('the app\'s own folder list is still as it was', settings() === '자주 쓰는 것', settings());

    // rename and remove
    await chipOf('folderChips', '겨울에 할 것');
    await sleep(300);
    ok('choosing a folder made here offers "폴더 고치기"', (await names()) === 'Bot 0007,Bot 0008' && Boolean(await page.$('#editFolderChip')), await chips('folderChips'));
    await press('#editFolderChip');
    await page.waitForFunction(() => document.getElementById('editFolderDialog').open);
    ok('the window says how many bots are in it', (await text('editFolderNote')).includes('보관 봇 2개') && await page.$eval('#editFolderName', box => box.value) === '겨울에 할 것', await text('editFolderNote'));
    await page.$eval('#editFolderName', box => { box.value = ''; });
    await page.type('#editFolderName', '겨울 모음');
    await press('#editFolderApply');
    await until(async () => (await chips('folderChips')).includes('겨울 모음'), 10000);
    ok('renamed, still chosen, the bots still in it', (await chips('folderChips')).includes('겨울 모음 2*(made)') && (await names()) === 'Bot 0007,Bot 0008', await chips('folderChips'));
    await chipOf('folderChips', '나중에 할 것');
    await sleep(300);
    ok('an empty folder says so plainly', (await text('list')) === '찾는 봇이 없습니다.', await text('list'));
    await chipOf('folderChips', '겨울 모음');
    await sleep(200);
    await press('#editFolderChip');
    await page.waitForFunction(() => document.getElementById('editFolderDialog').open);
    await press('#editFolderDelete');
    await until(async () => !(await chips('folderChips')).includes('겨울 모음'), 10000);
    ok('removing it asks first; the bots become "폴더 없음", nothing else changes', asked.some(message => message.includes('폴더 "겨울 모음"를 지울까요?') && message.includes('봇 2개') && message.includes('봇은 지워지지 않습니다'))
        && (await chips('folderChips')) === '+ 새 폴더 | 전체 4* | 자주 쓰는 것 1 | 나중에 할 것 0(made) | 폴더 없음 3' && (await names()) === 'Bot 0003,Bot 0005,Bot 0007,Bot 0008', `${asked.join(' / ')} :: ${await chips('folderChips')}`);

    // --- a bot restored from a made folder brings the folder into the app
    await press('#selectNone');
    await pick('Bot 0008');
    await press('#folderButton');
    await page.waitForFunction(() => document.getElementById('folderDialog').open);
    await page.$eval('#folderChoice', box => { box.value = [...box.options].find(option => option.textContent === '나중에 할 것').value; });
    await press('#folderApply');
    await page.waitForFunction(() => document.getElementById('result').textContent.startsWith('들어갈 폴더 "나중에 할 것": 바뀐 봇 1개'), { timeout: 15000 });
    await sleep(400);
    await page.click('#moveButton');
    await page.waitForFunction(() => document.getElementById('result').textContent.includes('불러오기 1개 완료'), { timeout: 20000 });
    await sleep(400);
    ok('restored from the page: the app now has the folder with the bot in it, and here it is an ordinary folder', settings() === '자주 쓰는 것,나중에 할 것'
        && (await chips('folderChips')) === '+ 새 폴더 | 전체 3* | 자주 쓰는 것 1 | 나중에 할 것 0 | 폴더 없음 2', `${settings()} / ${await chips('folderChips')}`);
    await press('#tabActive');
    await sleep(300);
    ok('and "쓰는 것" shows it', (await chips('folderChips')) === '전체 9* | 자주 쓰는 것 1 | 나중에 할 것 1 | 폴더 없음 7', await chips('folderChips'));

    // --- a wide screen: more cards in a row
    await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
    await sleep(500);
    const wide = await page.evaluate(() => { const rows = [...document.querySelectorAll('#list .row')]; const tops = rows.map(row => Math.round(row.getBoundingClientRect().top)); return tops.filter(value => value === tops[0]).length; });
    ok('on a wide screen there are five cards in a row (the middle size)', wide === 5, String(wide));
    // the size beside the view switch: how many cards go in a row (wide screen: small 10, middle 5, large 2); remembered by the browser
    const inRow = () => page.evaluate(() => { const rows = [...document.querySelectorAll('#list .row')]; const tops = rows.map(row => Math.round(row.getBoundingClientRect().top)); return tops.filter(value => value === tops[0]).length; });
    const perRow = () => page.evaluate(() => getComputedStyle(document.getElementById('list')).gridTemplateColumns.split(' ').length);
    await press('#picSize button[data-size="s"]');
    await sleep(300);
    const small = { columns: await perRow(), list: await listClass(), kept: await page.evaluate(() => localStorage.getItem('bangju.cardSize')), tags: await page.$eval('#list .row .tags', item => getComputedStyle(item).display) };
    await press('#picSize button[data-size="l"]');
    await sleep(300);
    const large = { columns: await perRow(), inRow: await inRow(), list: await listClass() };
    await press('#picSize button[data-size="m"]');
    await sleep(300);
    ok('"작게" puts ten cards in a row (picture and name only), "크게" two, "중간" five; the choice is remembered', small.columns === 10 && small.list === 'list cards size-s' && small.kept === 's' && small.tags === 'none'
        && large.columns === 3 && large.inRow === 3 && large.list === 'list cards size-l' && (await perRow()) === 5 && await page.evaluate(() => localStorage.getItem('bangju.cardSize')) === 'm',
        `${JSON.stringify(small)} ${JSON.stringify(large)} ${await perRow()}`);
    await shot('look-wide');
    ok('no script error on the page', errors.length === 0, errors.join(' / '));
    await browser.close();
})().catch(e => { console.error('TEST CRASHED', e); process.exit(1); });
