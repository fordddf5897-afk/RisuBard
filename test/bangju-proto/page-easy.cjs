'use strict';
// 간편 모드 화면(묶음 B)을 실제 브라우저와 실제 앱으로 본다. 앱을 먼저 지어 둬야 한다(dist).
//   E2 보이는 카드만 그리기 · E4 폴더(만들기, 넣고 빼기, 이름 바꾸기, 지우기, 작품 화면에서 옮기기)
//   · 폴더와 보관함(보관하면 폴더에서 빠지고, 불러오면 그 폴더로 돌아오는지를 실제 앱으로)
//   · E1 기존 화면 버튼 · E3 모듈·플러그인 바로 열기 · 보관함 열기
//   · 묶음 D: 폴더 화면의 세 목록(폴더 없는 작품 / 다른 폴더 작품 / 이 폴더 작품), 태그 한꺼번에 넣기·빼기·되돌리기, 작품 하나의 태그 고치기
//   · 만든 사람 두 칸: 태그에서 옮기기(되돌리기, 태그 빼기), 홈의 Realm별 정렬과 찾기, 작품 화면에서 적기
// 사용: node page-easy.cjs <base> <root>   (서버는 BANGJU_ARCHIVE_SETTLE=now, seed2 자료 240개)
const fs = require('node:fs'); const path = require('node:path');
const puppeteer = require('puppeteer-core');
const { client, serverHash } = require('./h.cjs');
const [base, root] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
// What the server has written to disk: the app saves a moment after each change.
const savedOrder = () => { try { return JSON.parse(fs.readFileSync(path.join(root, 'settings/app.json'), 'utf8')).characterOrder || []; } catch { return []; } };
const savedFolder = name => savedOrder().find(item => item && typeof item === 'object' && item.name === name);
// The tags of bots as the server has them on disk, by name.
function savedTags(names) {
    const folder = path.join(root, 'characters'); const found = {};
    for (const entry of fs.existsSync(folder) ? fs.readdirSync(folder) : []) {
        try { const bot = JSON.parse(fs.readFileSync(path.join(folder, entry, 'metadata.json'), 'utf8')); if (names.includes(bot.name)) found[bot.name] = bot.tags || []; } catch { /* being written */ }
    }
    return found;
}
async function until(check, ms = 20000) { const end = Date.now() + ms; for (;;) { const value = await check(); if (value) return value; if (Date.now() > end) return value; await sleep(250); } }

(async () => {
    const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
    // The app asks before leaving a page whose session another sign-in took over (the test's own API calls do that).
    page.on('dialog', dialog => dialog.accept().catch(() => {}));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    // The four boxes of the home (폴더 · 태그 · 정렬 · 옵션) are folded at first; these tests press what is inside them,
    // so they run with every box unfolded ("all": a value the screen itself cannot choose). page-easy-home.cjs looks at the folded home.
    await page.evaluateOnNewDocument(() => {
        try {
            const key = 'risu-easy-mode:prefs:v1';
            const kept = JSON.parse(localStorage.getItem(key) || '{}');
            if (kept.homePanel !== 'all') localStorage.setItem(key, JSON.stringify({ ...kept, homePanel: 'all' }));
        } catch {}
    });

    // Opens the app in easy mode and signs in if asked.
    async function open() {
        await page.goto(`${base}/?easy`, { waitUntil: 'domcontentloaded' });
        const end = Date.now() + 60000;
        while (Date.now() < end) {
            if (await page.$('[data-easy-home]')) return true;
            if (await page.$('#alert-input')) { await page.type('#alert-input', 'test1234'); await page.keyboard.press('Enter'); await sleep(600); }
            await sleep(300);
        }
        return false;
    }
    const cards = () => page.$$eval('[data-easy-work-card]', list => list.length);
    const chips = () => page.$$eval('[data-easy-folders] button', list => list.map(button => button.textContent.replace(/\s+/g, ' ').trim()).join(' | '));
    const cardNames = () => page.$$eval('[data-easy-work-card] p.font-semibold', list => list.map(item => item.textContent.trim()).sort().join(','));
    const clickText = (selector, text) => page.evaluate((s, t) => { const hit = [...document.querySelectorAll(s)].find(node => node.textContent.replace(/\s+/g, ' ').trim().startsWith(t)); if (hit) hit.click(); return !!hit; }, selector, text);
    const answerInput = async text => { await page.waitForSelector('#alert-input', { timeout: 10000 }); await page.type('#alert-input', text); await page.keyboard.press('Enter'); await sleep(400); };
    const closeSheet = async () => { await page.evaluate(() => document.querySelector('[data-easy-sheet] header button')?.click()); await sleep(300); };
    // Waits for the question to be on screen before pressing its yes button.
    const yesButtons = () => page.evaluate(() => [...document.querySelectorAll('[role="alertdialog"] button, [role="dialog"] button')].filter(button => /^(yes|예|네)$/i.test(button.textContent.trim())).length);
    const answerYes = async () => { await until(yesButtons, 5000); await sleep(150); await page.evaluate(() => { const buttons = [...document.querySelectorAll('[role="alertdialog"] button, [role="dialog"] button')].filter(button => /^(yes|예|네)$/i.test(button.textContent.trim())); buttons.at(-1)?.click(); }); await sleep(500); };
    // the folder editor: which list is open, the three counts, and the rows as "name[✓][ · note]"
    const views = () => page.$$eval('[data-easy-folder-view]', list => list.map(button => `${button.getAttribute('aria-selected') === 'true' ? '*' : ''}${button.textContent.replace(/\s+/g, ' ').trim()}`).join(' | '));
    const folderRows = () => page.$$eval('[data-easy-folder-work]', list => list.map(row => { const note = row.querySelector('[data-easy-folder-note]'); return `${row.querySelector('span.block').textContent.trim()}${row.getAttribute('aria-checked') === 'true' ? '✓' : ''}${note ? ' · ' + note.textContent.trim() : ''}`; }).join(','));
    const showView = async name => { await page.$eval(`[data-easy-folder-view="${name}"]`, button => button.click()); await sleep(300); };
    // Clears the box by script (a closing dialog can take the focus back for a moment), then types like a person and checks it arrived.
    const typeInto = async (selector, text) => {
        for (let attempt = 0; attempt < 3; attempt++) {
            await page.$eval(selector, box => { box.value = ''; box.dispatchEvent(new Event('input', { bubbles: true })); box.focus(); });
            if (text) await page.keyboard.type(text);
            await sleep(300);
            if (await page.$eval(selector, box => box.value) === text) return;
            await sleep(400);
        }
        throw new Error(`could not type "${text}" into ${selector}`);
    };

    // E2 작은 표지: Bot 0003 gets a real, big picture as its cover; Bot 0006 keeps the seed's unreadable one.
    const vips = await require(path.join(__dirname, '../../node_modules/wasm-vips'))();
    const noise = vips.Image.gaussnoise(1200, 1600, { mean: 128, sigma: 60 }).cast('uchar');
    const bigCover = Buffer.from(noise.writeToBuffer('.png'));
    noise.delete();
    const coverApi = await client(base).login();
    await coverApi.readDb(); // (as the app does: a page takes the list before it saves anything, and one that has not may not save)
    await coverApi.writeKey('assets/bot3.png', bigCover);

    ok('the app opens on the easy-mode home', await open());

    const cardPicture = async name => {
        await typeInto('input[type=search]', name);
        return until(() => page.evaluate(wanted => {
            const card = [...document.querySelectorAll('[data-easy-work-card]')].find(item => item.textContent.includes(wanted));
            const picture = card?.querySelector('img');
            if (!picture || !picture.complete) return null;
            return { path: new URL(picture.src).pathname.split('/').slice(0, -1).join('/'), kind: picture.dataset.easyImage, width: picture.naturalWidth, height: picture.naturalHeight };
        }, name), 15000);
    };
    const smallCard = await cardPicture('Bot 0003');
    ok('E2: a home card shows the small cover, not the 1200x1600 original', smallCard?.path === '/api/bangju/cover' && smallCard.kind === 'small' && smallCard.width === 480 && smallCard.height === 640, JSON.stringify(smallCard));
    const fallbackCard = await until(async () => { const seen = await cardPicture('Bot 0006'); return seen?.kind === 'original' && seen; }, 15000);
    ok('E2: when the server cannot make one, the card goes back to the original picture', fallbackCard?.path === '/api/asset' && fallbackCard.kind === 'original', JSON.stringify(fallbackCard));
    await typeInto('input[type=search]', '');

    // E2: only the first cards are drawn; more come as the end is reached
    const first = await cards();
    await page.evaluate(() => { const scroller = document.querySelector('[data-easy-home]'); scroller.scrollTop = scroller.scrollHeight; });
    const more = await until(async () => (await cards()) > first && cards(), 8000);
    ok('the home draws 60 of 240 cards, then more when the end comes into view', first === 60 && more === 120, `first ${first}, after scrolling ${more}`);
    await page.evaluate(() => { document.querySelector('[data-easy-home]').scrollTop = 0; });

    // E4: a new folder, straight into choosing its works
    ok('without folders only "새 폴더" is offered', await chips() === '새 폴더', await chips());
    await page.click('[data-easy-folder-add]');
    await answerInput('판타지');
    await page.waitForSelector('[data-easy-folder-editor]', { timeout: 10000 });
    await sleep(300);
    ok('a new folder opens on the works without a folder, with the three lists and their counts', await views() === '*폴더 없는 작품 240 | 다른 폴더 작품 0 | 이 폴더 작품 0', await views());
    await page.type('[data-easy-folder-search]', 'Bot 000');
    await sleep(300);
    const rowsBefore = await folderRows();
    for (const name of ['Bot 0003', 'Bot 0005', 'Bot 0007']) await clickText('[data-easy-folder-work]', name);
    await sleep(300);
    const ticked = await page.$$eval('[data-easy-folder-work][aria-checked="true"]', list => list.map(row => row.querySelector('span.block').textContent.trim()).join(','));
    ok('ticking works in the folder editor puts them in at once', ticked === 'Bot 0003,Bot 0005,Bot 0007', ticked);
    const rowsAfter = await folderRows();
    ok('a ticked row stays where it was (no jumping to the top) and says what happened', rowsBefore === 'Bot 0001,Bot 0002,Bot 0003,Bot 0004,Bot 0005,Bot 0006,Bot 0007,Bot 0008,Bot 0009'
        && rowsAfter === 'Bot 0001,Bot 0002,Bot 0003✓ · 방금 넣음,Bot 0004,Bot 0005✓ · 방금 넣음,Bot 0006,Bot 0007✓ · 방금 넣음,Bot 0008,Bot 0009' && await views() === '*폴더 없는 작품 237 | 다른 폴더 작품 0 | 이 폴더 작품 3', `${rowsAfter} / ${await views()}`);
    await clickText('[data-easy-folder-work]', 'Bot 0005');
    await sleep(300);
    const tappedAgain = await views();
    await clickText('[data-easy-folder-work]', 'Bot 0005');
    await sleep(300);
    ok('a second tap takes it out again, a third puts it back', tappedAgain === '*폴더 없는 작품 238 | 다른 폴더 작품 0 | 이 폴더 작품 2' && await views() === '*폴더 없는 작품 237 | 다른 폴더 작품 0 | 이 폴더 작품 3', `${tappedAgain} → ${await views()}`);
    await showView('inside');
    ok('"이 폴더 작품" lists just the works of the folder', await folderRows() === 'Bot 0003✓,Bot 0005✓,Bot 0007✓', await folderRows());
    await typeInto('[data-easy-folder-search]', '');
    await showView('none');
    const freshNone = await page.$$eval('[data-easy-folder-work]', list => list.slice(0, 6).map(row => row.querySelector('span.block').textContent.trim()).join(','));
    ok('opening the list again shows only works that still have no folder', freshNone === 'Bot 0001,Bot 0002,Bot 0004,Bot 0006,Bot 0008,Bot 0009', freshNone);
    await closeSheet();
    const afterCreate = await chips();
    ok('the home shows the folder with its count, and the rest as "폴더 없음"', afterCreate === '새 폴더 | 모든 폴더 | 판타지 3 | 폴더 없음 237' && await cards() === 3 && await cardNames() === 'Bot 0003,Bot 0005,Bot 0007', `${afterCreate} / cards ${await cards()}`);
    const written = await until(() => savedFolder('판타지')?.data.length === 3 && savedFolder('판타지'));
    ok('it is RisuAI\'s own folder list that was written', !!written && typeof written.id === 'string' && written.id.length > 8 && written.color === 'default', JSON.stringify(written && { name: written.name, works: written.data.length }));

    // a second folder with the same name is refused; another name works
    await page.click('[data-easy-folder-add]');
    await answerInput('판타지');
    await sleep(500);
    await page.keyboard.press('Enter');   // closes the "already there" note
    await sleep(300);
    await page.evaluate(() => [...document.querySelectorAll('button')].find(button => /^(OK|확인)$/i.test(button.textContent.trim()))?.click());
    await sleep(300);
    ok('a second folder of the same name is refused', (await chips()).split('판타지').length === 2, await chips());

    // rename, and take one work out
    await page.click('[data-easy-folder="' + written.id + '"]').catch(() => {});
    if (!(await page.$('[data-easy-folder-edit]'))) await page.click('[data-easy-folder="' + written.id + '"]');
    await page.click('[data-easy-folder-edit]');
    await page.waitForSelector('[data-easy-folder-name]');
    await page.focus('[data-easy-folder-name]');
    await page.$eval('[data-easy-folder-name]', input => input.select());
    await page.keyboard.press('Backspace');
    await page.type('[data-easy-folder-name]', '모험');
    await page.click('[data-easy-folder-rename]');
    const openedOn = await views();
    await showView('inside');
    const onlyInside = await page.$$eval('[data-easy-folder-work]', list => list.length);
    await clickText('[data-easy-folder-work]', 'Bot 0005');
    await sleep(300);
    const afterUntick = await folderRows();
    await closeSheet();
    const afterEdit = await chips();
    ok('renaming and unticking a work are applied', onlyInside === 3 && afterEdit === '새 폴더 | 모든 폴더 | 모험 2 | 폴더 없음 238', `${afterEdit} / shown as inside: ${onlyInside}`);
    ok('a folder that has works still opens on the works to add, and an unticked row stays in place', openedOn === '*폴더 없는 작품 237 | 다른 폴더 작품 0 | 이 폴더 작품 3' && afterUntick === 'Bot 0003✓,Bot 0005 · 방금 뺌,Bot 0007✓', `${openedOn} / ${afterUntick}`);

    // a second folder: works of the first one are in "다른 폴더 작품"; a tap moves one over, another tap puts it back
    await page.click('[data-easy-folder-add]');
    await answerInput('일상');
    await page.waitForSelector('[data-easy-folder-editor]', { timeout: 10000 });
    await sleep(300);
    const secondOpened = await views();
    await showView('other');
    const otherRows = await folderRows();
    await clickText('[data-easy-folder-work]', 'Bot 0003');
    await sleep(300);
    const movedOver = `${await folderRows()} / ${await views()}`;
    await clickText('[data-easy-folder-work]', 'Bot 0003');
    await sleep(300);
    const movedBack = `${await folderRows()} / ${await views()}`;
    ok('"다른 폴더 작품" says which folder each work is in, moves it over on a tap and back on the next', secondOpened === '*폴더 없는 작품 238 | 다른 폴더 작품 2 | 이 폴더 작품 0'
        && otherRows === "Bot 0003 · 지금은 '모험' 폴더,Bot 0007 · 지금은 '모험' 폴더"
        && movedOver === "Bot 0003✓ · '모험' 폴더에서 옮겨 옴,Bot 0007 · 지금은 '모험' 폴더 / 폴더 없는 작품 238 | *다른 폴더 작품 1 | 이 폴더 작품 1"
        && movedBack === "Bot 0003 · 지금은 '모험' 폴더,Bot 0007 · 지금은 '모험' 폴더 / 폴더 없는 작품 238 | *다른 폴더 작품 2 | 이 폴더 작품 0", `${secondOpened} // ${otherRows} // ${movedOver} // ${movedBack}`);
    await page.$eval('[data-easy-sort="folder"] [data-easy-sort-by="new"]', button => button.click());
    await sleep(200);
    ok('the list can be put in newest-first order', await page.$eval('[data-easy-sort="folder"] [data-easy-sort-by="new"]', button => button.getAttribute('aria-checked')) === 'true' && (await folderRows()).split(',').length === 2);
    await page.$eval('[data-easy-sort="folder"] [data-easy-sort-by="name"]', button => button.click());
    await sleep(200);
    const folderForward = await folderRows();
    await page.$eval('[data-easy-sort="folder"] [data-easy-sort-flip]', button => button.click());
    await sleep(200);
    const folderFlipped = await folderRows();
    ok('the up-down button turns the list upside down', folderForward.startsWith('Bot 0003') && folderFlipped.startsWith('Bot 0007') && await page.$eval('[data-easy-sort="folder"] [data-easy-sort-flip]', button => button.getAttribute('aria-pressed')) === 'true', `${folderForward} → ${folderFlipped}`);
    await page.$eval('[data-easy-folder-delete]', button => button.click());   // by script: the long list above it is still growing, so a click by position can land on a row
    await answerYes();
    const afterSecond = await until(async () => (await chips()) === '새 폴더 | 모든 폴더 | 모험 2 | 폴더 없음 238' && chips(), 8000);
    ok('deleting the second folder leaves the first as it was', afterSecond === '새 폴더 | 모든 폴더 | 모험 2 | 폴더 없음 238', String(afterSecond || await chips()));

    // the work page moves a work into a folder
    await page.click('[data-easy-folder="*"]');
    await page.type('input[type=search]', 'Bot 0009');
    await sleep(300);
    await page.click('[data-easy-work-card]');
    await page.waitForSelector('[data-easy-work-folder]', { timeout: 10000 });
    const before = await page.$eval('[data-easy-work-folder]', button => button.textContent.trim());
    await page.click('[data-easy-work-folder]');
    await sleep(400);
    await clickText('button', '모험');
    await sleep(400);
    const afterMove = await page.$eval('[data-easy-work-folder]', button => button.textContent.trim());
    ok('the work page shows the folder and moves the work into one', before === '폴더에 넣기' && afterMove === '폴더: 모험', `${before} → ${afterMove}`);
    const three = await until(() => savedFolder('모험')?.data.length === 3 && savedFolder('모험'));
    ok('the server has the folder with three works', !!three, JSON.stringify(three && three.data.length));
    const folderId = three.id;
    const wanted = three.data.slice();

    // folders and the archive, with the real app: archive two of the three, open the app (it drops them from the folder), restore, open again
    const api = await client(base).login();
    const list = (await api.get('/api/bangju/archive')).json;
    const inFolder = list.active.filter(item => item.folderId === folderId);
    const leaving = inFolder.filter(item => item.name !== 'Bot 0003').map(item => item.id);
    const archived = await api.post('/api/bangju/archive/move', { ids: leaving, direction: 'archive' });
    ok('the archive list knew the folder made in easy mode', list.folders.some(item => item.id === folderId && item.name === '모험') && inFolder.length === 3 && archived.json.moved.length === 2, `in folder ${inFolder.length}, archived ${archived.json.moved?.length}`);
    ok('the app opens again after the archive', await open());
    const dropped = await until(async () => (await chips()).includes('모험 1') && chips(), 15000);
    ok('the app shows the folder with the one work that stayed', String(dropped).startsWith('새 폴더 | 모든 폴더 | 모험 1 | 폴더 없음 '), String(dropped));
    await until(() => savedFolder('모험')?.data.length === 1, 20000);
    const api2 = await client(base).login();
    const restored = await api2.post('/api/bangju/archive/move', { ids: leaving, direction: 'restore' });
    ok('the app opens again after the restore', await open());
    const backChips = await until(async () => (await chips()).includes('모험 3') && chips(), 15000);
    await page.click('[data-easy-folder="' + folderId + '"]');
    await sleep(400);
    const backNames = await cardNames();
    ok('restored works are back in their folder, in the real app', restored.json.moved.length === 2 && restored.json.intoFolders === 2 && String(backChips).includes('모험 3') && backNames === 'Bot 0003,Bot 0007,Bot 0009', `${backChips} / ${backNames} / intoFolders ${restored.json.intoFolders}`);
    const backOrder = await until(() => savedFolder('모험')?.data.length === 3 && savedFolder('모험'));
    ok('and in their old order', JSON.stringify(backOrder && backOrder.data) === JSON.stringify(wanted), JSON.stringify(backOrder && backOrder.data.length));

    // deleting the folder keeps the works
    await page.click('[data-easy-folder-edit]');
    await page.waitForSelector('[data-easy-folder-delete]');
    await page.$eval('[data-easy-folder-delete]', button => button.click());   // by script: the long list above it is still growing, so a click by position can land on a row
    await answerYes();
    const afterDelete = await until(async () => (await chips()) === '새 폴더' && chips(), 8000) || await chips();
    ok('deleting a folder removes only the folder', afterDelete === '새 폴더' && await cards() === 60, `${afterDelete} / cards ${await cards()}`);
    const gone = await until(() => !savedFolder('모험') && savedOrder().length, 20000);
    ok('every work is still in the list on the server', gone === 240, `entries ${gone}`);

    // many folders: the rows wrap so every chip can be reached with a mouse; on a touch screen each row is one line to swipe
    const api3 = await client(base).login();
    const read3 = await api3.readDb();
    const all = read3.db.characters.map(character => character.chaId);
    const many = Array.from({ length: 16 }, (_, i) => ({ id: `many-${i}`, name: `원작 있는 다인 시뮬챗 ${i + 1}`, color: 'default', data: [all[i]] }));
    const tagged = read3.db.characters.slice(0, 40).map((character, i) => ({ op: 'replace', path: `/characters/${i}/tags`, value: [`태그 ${String(i).padStart(2, '0')}`, '공통'] }));
    const patched = await api3.patchDb([{ op: 'replace', path: '/characterOrder', value: [...many, ...all.slice(16)] }, ...tagged], serverHash(read3.db));
    const rowShape = () => page.evaluate(() => Object.fromEntries(['folders', 'tags'].map(name => {
        const row = document.querySelector(`[data-easy-${name}]`);
        const buttons = [...row.querySelectorAll('button')];
        const last = buttons.at(-1).getBoundingClientRect();
        return [name, {
            chips: buttons.length,
            overflow: row.scrollWidth - row.clientWidth > 1,
            lines: new Set(buttons.map(button => Math.round(button.getBoundingClientRect().top))).size,
            lastInView: last.left >= 0 && last.right <= window.innerWidth,
            first: buttons[0].textContent.trim(),
        }];
    }).concat([['filters', getComputedStyle(document.querySelector('[data-easy-filters]')).position]])));
    await page.setViewport({ width: 1280, height: 900 });
    ok('the app opens at desktop size', patched.status === 200 && await open());
    await page.waitForSelector('[data-easy-tags]', { timeout: 10000 });
    const mouse = await rowShape();
    await page.screenshot({ path: path.join(process.env.SHOTS || '/tmp', 'easy-home-desktop.png') });
    ok('without a touch screen the folder row wraps: "새 폴더" is first and every folder can be reached', mouse.folders.first === '새 폴더' && mouse.folders.chips === 19
        && !mouse.folders.overflow && mouse.folders.lines > 1 && mouse.folders.lastInView, JSON.stringify(mouse.folders));
    ok('the tag row wraps too, and the chips scroll away with the page', !mouse.tags.overflow && mouse.tags.lines > 1 && mouse.tags.lastInView && mouse.filters === 'static', JSON.stringify({ tags: mouse.tags, filters: mouse.filters }));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    ok('the app opens at phone size with touch', await open());
    await page.waitForSelector('[data-easy-tags]', { timeout: 10000 });
    const touch = await rowShape();
    ok('on a touch screen each row stays one line to swipe, under the header, with "새 폴더" first', touch.folders.first === '새 폴더' && touch.folders.overflow && touch.folders.lines === 1
        && touch.tags.overflow && touch.tags.lines === 1 && touch.filters === 'sticky', JSON.stringify(touch));
    const stuck = await page.evaluate(async () => {
        const scroller = document.querySelector('[data-easy-home]');
        scroller.scrollTop = 600;
        await new Promise(resolve => setTimeout(resolve, 300));
        const header = document.querySelector('header').getBoundingClientRect();
        const filters = document.querySelector('[data-easy-filters]').getBoundingClientRect();
        scroller.scrollTop = 0;
        return { headerTop: Math.round(header.top), gap: Math.round(filters.top - header.bottom) };
    });
    ok('after scrolling, the header and the chips are still at the top, one under the other', stuck.headerTop === 0 && Math.abs(stuck.gap) <= 1, JSON.stringify(stuck));
    // back to a plain narrow window (changing touch emulation reloads the page)
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    ok('the app opens again in a narrow window', await open());

    // 묶음 D: tags for many works at once. First a known start, set by name: Bot 001x "태그 1x" and "공통", Bot 003x "공통", Bot 004x none.
    const ten = Array.from({ length: 10 }, (_, i) => `Bot 001${i}`);
    const api4 = await client(base).login();
    const read4 = await api4.readDb();
    const startTags = new Map(read4.db.characters.filter(item => item && item.type !== 'group' && !item.trashTime).map(item => [item.name, item.tags || []]));
    ten.forEach((name, i) => startTags.set(name, [`태그 1${i}`, '공통']));
    for (let i = 0; i < 10; i++) { startTags.set(`Bot 003${i}`, ['공통']); startTags.set(`Bot 004${i}`, []); }
    const tagOps = read4.db.characters.map((item, at) => ({ item, at })).filter(({ item }) => item && /^Bot 00[134]\d$/.test(item.name)).map(({ item, at }) => ({ op: 'replace', path: `/characters/${at}/tags`, value: startTags.get(item.name) }));
    const patched4 = await api4.patchDb(tagOps, serverHash(read4.db));
    const untaggedAtStart = [...startTags.values()].filter(tags => tags.length === 0).length;
    ok('the app opens with the tags set for the test', patched4.status === 200 && tagOps.length === 30 && await open(), `status ${patched4.status}, ops ${tagOps.length}`);
    await page.waitForSelector('[data-easy-tags]', { timeout: 10000 });
    const tagBar = () => page.$eval('[data-easy-tag-message]', item => item.textContent.trim()).catch(() => '');
    const chosenCount = () => page.$eval('[data-easy-tag-count]', item => item.textContent.trim());
    const everyOnDisk = check => until(() => { const tags = savedTags(ten); return Object.keys(tags).length === 10 && ten.every(name => check(tags[name])) && tags; }, 20000);
    // ("태그 관리" used to be the first chip of the tag row; it is the first of the options now)
    const firstChip = await page.$eval('[data-easy-tools] button', button => button.textContent.trim());
    const firstTag = await page.$eval('[data-easy-tags] button', button => button.textContent.trim());
    await page.$eval('[data-easy-tag-manage]', button => button.click());
    await page.waitForSelector('[data-easy-tag-manager="*"]', { timeout: 10000 });
    ok('"태그 관리" is the first of the options and opens the tag screen; the tag row holds the tags alone', firstChip === '태그 관리' && firstTag === '전체' && await chosenCount() === '0개 고름', `${firstChip} / ${firstTag} / ${await chosenCount()}`);
    // known tags follow what is being typed: the matching ones first and marked, and one press (or Tab) finishes the tag
    const knownTitle = () => page.$eval('[data-easy-tag-known-title]', item => item.textContent.replace(/\s+/g, ' ').trim());
    const suggested = () => page.$$eval('[data-easy-tag-suggest]', list => list.map(item => ({ tag: item.dataset.easyTagSuggest, match: item.classList.contains('is-match') })));
    const idleTitle = await knownTitle();
    await typeInto('[data-easy-tag-input]', '판타지, 공');
    const whileTyping = await suggested();
    const typingTitle = await knownTitle();
    await page.$eval('[data-easy-tag-suggest="공통"]', button => button.click());
    await sleep(200);
    const completed = await page.$eval('[data-easy-tag-input]', box => box.value);
    ok('while a tag is typed, the known tags that match come first and are marked; one press finishes it', idleTitle.startsWith('이미 쓰는 태그') && whileTyping.length >= 1 && whileTyping[0].tag === '공통' && whileTyping.every(item => item.match && item.tag.includes('공'))
        && typingTitle.startsWith('"공"에 맞는 태그') && completed === '판타지, 공통, ', `${typingTitle} / ${JSON.stringify(whileTyping.slice(0, 3))} / "${completed}"`);
    await typeInto('[data-easy-tag-input]', '공');
    await page.keyboard.press('Tab');
    await sleep(200);
    const tabbed = await page.$eval('[data-easy-tag-input]', box => box.value);
    await typeInto('[data-easy-tag-input]', '없는태그zz');
    const noMatch = `${await knownTitle()} / ${(await suggested()).length}`;
    ok('Tab finishes it too, and a tag nobody uses yet is simply a new tag', tabbed === '공통, ' && noMatch === '"없는태그zz"에 맞는 태그가 아직 없어요. 새 태그로 들어갑니다. / 0', `"${tabbed}" / ${noMatch}`);

    await typeInto('[data-easy-tag-input]', '판타지, #모험물,, 판타지');
    const typedTags = await page.$eval('[data-easy-tag-typed]', item => item.textContent.trim());
    await typeInto('[data-easy-tag-search]', 'Bot 001');
    const chooseLabel = await page.$eval('[data-easy-tag-choose-shown]', button => button.textContent.trim());
    await page.$eval('[data-easy-tag-choose-shown]', button => button.click());
    await sleep(300);
    ok('tags are typed with commas, and every shown work is chosen with one button', typedTags === '#판타지 #모험물' && chooseLabel === '보이는 10개 모두 고르기' && await chosenCount() === '10개 고름', `${typedTags} / ${chooseLabel} / ${await chosenCount()}`);
    await page.$eval('[data-easy-tag-add]', button => button.click());
    await answerYes();
    const addedMessage = await tagBar();
    const addedDisk = await everyOnDisk(tags => tags.includes('판타지') && tags.includes('모험물') && tags.includes('공통'));
    ok('one press puts the tags on all ten works, keeping the tags they had', addedMessage === '작품 10개에 #판타지 #모험물 넣음' && !!addedDisk, `${addedMessage} / ${JSON.stringify(addedDisk && addedDisk['Bot 0013'])}`);
    const rowTags = await page.$eval('[data-easy-tag-work-tags]', item => item.textContent.trim());
    ok('the list shows each work\'s tags as they are now', rowTags === '#태그 10 #공통 #판타지 #모험물', rowTags);
    await page.$eval('[data-easy-tag-undo]', button => button.click());
    await sleep(300);
    const undoneMessage = await tagBar();
    const undoneDisk = await everyOnDisk(tags => !tags.includes('판타지') && !tags.includes('모험물') && tags.includes('공통') && tags.length === 2);
    ok('"방금 것 되돌리기" puts every work back exactly', undoneMessage === '작품 10개를 방금 바꾸기 전으로 되돌렸습니다.' && !!undoneDisk && !(await page.$('[data-easy-tag-undo]')), `${undoneMessage} / ${JSON.stringify(undoneDisk && undoneDisk['Bot 0013'])}`);
    // again, then take one of the two away
    await typeInto('[data-easy-tag-input]', '판타지, 모험물');
    await page.$eval('[data-easy-tag-add]', button => button.click());
    await answerYes();
    await typeInto('[data-easy-tag-input]', '판타지');
    await page.$eval('[data-easy-tag-remove]', button => button.click());
    await answerYes();
    const removedMessage = await tagBar();
    const removedDisk = await everyOnDisk(tags => !tags.includes('판타지') && tags.includes('모험물'));
    ok('a tag is taken from all chosen works at once', removedMessage === '작품 10개에서 #판타지 뺌' && !!removedDisk, `${removedMessage} / ${JSON.stringify(removedDisk && removedDisk['Bot 0013'])}`);
    // a tag every chosen work already has; and one that only some have
    await typeInto('[data-easy-tag-input]', '공통');
    await page.$eval('[data-easy-tag-add]', button => button.click());
    await sleep(400);
    const nothingToDo = await tagBar();
    await typeInto('[data-easy-tag-search]', '');
    await page.$eval('[data-easy-tag-clear]', button => button.click());
    await typeInto('[data-easy-tag-search]', 'Bot 003');
    await page.$eval('[data-easy-tag-choose-shown]', button => button.click());
    await typeInto('[data-easy-tag-search]', 'Bot 004');
    await page.$eval('[data-easy-tag-choose-shown]', button => button.click());
    await sleep(300);
    const addLabel = await page.$eval('[data-easy-tag-add]', button => button.textContent.replace(/\s+/g, ' ').trim());
    await page.$eval('[data-easy-tag-add]', button => button.click());
    await answerYes();
    ok('works that already have the tag are skipped and counted', nothingToDo === '고른 작품에 이미 다 들어 있는 태그입니다.' && addLabel === '고른 20개에 넣기(이미 있는 10개 빼고)' && await tagBar() === '작품 10개에 #공통 넣음, 10개는 이미 있어서 건너뜀', `${nothingToDo} / ${addLabel} / ${await tagBar()}`);
    await typeInto('[data-easy-tag-search]', '');
    await page.$eval('[data-easy-tag-clear]', button => button.click());
    await page.$eval('[data-easy-tag-untagged]', box => box.click());
    await sleep(300);
    const untaggedLabel = await page.$eval('[data-easy-tag-choose-shown]', button => button.textContent.trim());
    // the ten of Bot 004x got "공통" just now, so ten fewer are without a tag
    ok('"태그 없는 작품만" narrows the list to works without any tag', untaggedLabel === `보이는 ${untaggedAtStart - 10}개 모두 고르기` && untaggedAtStart > 20, `${untaggedLabel} (untagged at the start: ${untaggedAtStart})`);
    await page.$eval('[data-easy-tag-untagged]', box => box.click());
    await sleep(300);
    // orders of the list: similar tags together, biggest first, and the up-down button
    const groupHeads = () => page.$$eval('[data-easy-tag-group]', list => list.map(item => item.textContent.replace(/\s+/g, ' ').trim()));
    const rowNames = () => page.$$eval('[data-easy-tag-work-name]', list => list.map(item => item.textContent.trim()));
    const sortBy = async value => { await page.$eval(`[data-easy-sort="tags"] [data-easy-sort-by="${value}"]`, button => button.click()); await sleep(400); };
    const flip = async () => { await page.$eval('[data-easy-sort="tags"] [data-easy-sort-flip]', button => button.click()); await sleep(400); };
    const byName = await rowNames();
    await flip();
    const byNameFlipped = await rowNames();
    await flip();
    ok('the up-down button turns the name order upside down', byName[0] === 'Bot 0001' && byNameFlipped[0] === 'Bot 0240' && (await rowNames())[0] === 'Bot 0001', `${byName[0]} → ${byNameFlipped[0]}`);
    await sortBy('tags');
    const heads = await groupHeads();
    const firstGroupTags = await page.$$eval('[data-easy-tag-work-tags]', list => list.slice(0, 5).map(item => item.textContent.trim()));
    await flip();
    const headsFlipped = await groupHeads();
    await flip();
    ok('"태그" puts works with similar tags together under a heading, the most used tag first', /^#공통 \d+개$/.test(heads[0]) && firstGroupTags.every(text => text.includes('#공통')) && headsFlipped[0].startsWith('태그 없음 ')
        && (await page.$eval('[data-easy-tag-order-note]', item => item.textContent)).includes('비슷한 태그끼리'), `${JSON.stringify(heads.slice(0, 3))} / ${JSON.stringify(firstGroupTags.slice(0, 2))} / flipped: ${headsFlipped[0]}`);
    await sortBy('size');
    const toBytes = text => { const value = parseFloat(text); return text.endsWith('MB') ? value * 1048576 : text.endsWith('KB') ? value * 1024 : value; };
    const shownSizes = (await page.$$eval('[data-easy-tag-work-size]', list => list.slice(0, 12).map(item => item.textContent.trim())));
    await flip();
    const smallestFirst = (await page.$$eval('[data-easy-tag-work-size]', list => list.slice(0, 12).map(item => item.textContent.trim())));
    await flip();
    ok('"용량" shows each work\'s size, biggest first, or smallest first when flipped', shownSizes.length === 12 && shownSizes.every((text, at) => /^\d+(\.\d)?(B|KB|MB)$/.test(text) && (at === 0 || toBytes(shownSizes[at - 1]) >= toBytes(text)))
        && smallestFirst.every((text, at) => at === 0 || toBytes(smallestFirst[at - 1]) <= toBytes(text)) && toBytes(shownSizes[0]) > toBytes(smallestFirst[0])
        && (await page.$eval('[data-easy-tag-order-note]', item => item.textContent)).includes('앱을 열 때 받는 크기'), `${shownSizes.slice(0, 4).join(',')} / flipped ${smallestFirst.slice(0, 4).join(',')}`);
    await sortBy('name');
    ok('no group heading or size is shown in the name order', (await groupHeads()).length === 0 && !(await page.$('[data-easy-tag-work-size]')) && !(await page.$('[data-easy-tag-order-note]')));
    await closeSheet();
    ok('the new tag is a chip on the home', !!(await until(() => page.$('[data-easy-tag="모험물"]'), 5000)));

    // the home's sort buttons: the one in use pressed once more turns the order upside down, and that is remembered
    const homeNames = () => page.$$eval('[data-easy-work-card]', list => list.map(card => card.querySelector('p').textContent.trim()));
    const sortLabel = value => page.$eval(`[data-easy-sort="${value}"]`, button => button.textContent.trim());
    await typeInto('input[type=search]', 'Bot 001');
    await page.$eval('[data-easy-sort="name"]', button => button.click());
    await sleep(300);
    const homeForward = await homeNames();
    const forwardLabel = await sortLabel('name');
    await page.$eval('[data-easy-sort="name"]', button => button.click());
    await sleep(300);
    const homeFlipped = await homeNames();
    const flippedLabel = await sortLabel('name');
    const remembered = await page.evaluate(() => Object.keys(localStorage).map(key => localStorage.getItem(key)).some(value => typeof value === 'string' && value.includes('"homeFlip":true')));
    await page.$eval('[data-easy-sort="name"]', button => button.click());
    await sleep(300);
    ok('the sort in use, pressed once more, turns the order upside down (its arrow shows which way) and is remembered; there is no separate button for it', homeForward.length === 10 && homeForward[0] === 'Bot 0010'
        && homeFlipped.join() === [...homeForward].reverse().join() && remembered && (await homeNames()).join() === homeForward.join() && forwardLabel === '이름 ▲' && flippedLabel === '이름 ▼' && !(await page.$('[data-easy-home-flip]')),
        `${homeForward[0]}…${homeForward.at(-1)} → ${homeFlipped[0]}…${homeFlipped.at(-1)}, ${forwardLabel} → ${flippedLabel}, remembered ${remembered}`);
    await page.$eval('[data-easy-sort="recent"]', button => button.click());   // back to 최근 대화
    await typeInto('input[type=search]', '');

    // one work's tags, from its own page
    await page.type('input[type=search]', 'Bot 0011');
    await sleep(300);
    await page.click('[data-easy-work-card]');
    await page.waitForSelector('[data-easy-edit-tags]', { timeout: 10000 });
    const editLabel = await page.$eval('[data-easy-edit-tags]', button => button.textContent.trim());
    await page.$eval('[data-easy-edit-tags]', button => button.click());
    await page.waitForSelector('[data-easy-tag-manager]', { timeout: 10000 });
    const currentTags = () => page.$eval('[data-easy-tag-current]', item => item.textContent.replace(/\s+/g, ' ').trim());
    const currentBefore = await currentTags();
    await page.$eval('[data-easy-tag-drop="모험물"]', button => button.click());
    await sleep(300);
    await typeInto('[data-easy-tag-input]', '단독, 공통');
    await page.keyboard.press('Enter');
    await sleep(400);
    const currentAfter = await currentTags();
    const oneOnDisk = await until(() => { const tags = savedTags(['Bot 0011'])['Bot 0011']; return tags && tags.includes('단독') && !tags.includes('모험물') && tags; }, 20000);
    const untouched = savedTags(['Bot 0012'])['Bot 0012'];
    ok('the work page edits just that work\'s tags', editLabel === '태그 고치기' && currentBefore === '#태그 11 #공통 #모험물' && currentAfter === '#태그 11 #공통 #단독'
        && JSON.stringify(oneOnDisk) === JSON.stringify(['태그 11', '공통', '단독']) && JSON.stringify(untouched) === JSON.stringify(['태그 12', '공통', '모험물']), `${editLabel} / ${currentBefore} → ${currentAfter} / ${JSON.stringify(oneOnDisk)} / other: ${JSON.stringify(untouched)}`);
    await closeSheet();
    const pageTags = await page.$eval('[data-easy-work-tags]', item => item.textContent.replace(/\s+/g, ' ').trim());
    ok('and the work page shows them', pageTags === '#태그 11#공통#단독 태그 고치기', pageTags);
    ok('the app opens on the home again', await open());

    // 만든 사람 두 칸(커뮤 아이디, Realm 아이디): 태그에서 옮기기, 홈의 정렬과 찾기, 작품 화면에서 적기
    const savedMakers = () => {
        const folder = path.join(root, 'characters'); const found = {};
        for (const entry of fs.existsSync(folder) ? fs.readdirSync(folder) : []) {
            try { const bot = JSON.parse(fs.readFileSync(path.join(folder, entry, 'metadata.json'), 'utf8')); if (bot.extentions?.bangjuMakers) found[bot.name] = { ...bot.extentions.bangjuMakers, tags: (bot.tags || []).join() }; } catch { /* being written */ }
        }
        return found;
    };
    const saidNow = () => page.$eval('[data-easy-makers-said]', item => item.textContent.trim()).catch(() => '');
    await page.$eval('[data-easy-makers-manage]', button => button.click());
    await page.waitForSelector('[data-easy-makers="move"]', { timeout: 10000 });
    await page.type('[data-easy-makers-tag]', '공');
    await sleep(300);
    const offered = await page.$$eval('[data-easy-makers-tag-picks] button', items => items.map(item => item.textContent.replace(/\s+/g, ' ').trim()));
    await page.$eval('[data-easy-makers-tag-picks] button', button => button.click());
    await page.$eval('[data-easy-makers-kind="community"]', button => button.click());
    await page.$eval('[data-easy-makers-move]', button => button.click());
    await sleep(300);
    const movedSaid = await saidNow();
    const movedCount = Number((/바뀐 작품 (\d+)개/.exec(movedSaid) || [])[1] || 0);
    const onDisk = await until(async () => { const found = savedMakers(); return Object.values(found).filter(item => item.community === '공통').length === movedCount ? found : null; });
    ok('"만든 사람" on the home moves a tag into the community id of every work that carries it; typing a few letters offers the tag', offered[0]?.startsWith('공통 ') && movedCount > 1
        && movedSaid === `태그 "공통" → 커뮤 아이디: 바뀐 작품 ${movedCount}개. 태그는 그대로 두었습니다.` && !!onDisk && Object.values(onDisk).every(item => item.tags.includes('공통')),
        `${offered.slice(0, 3).join(' | ')} / ${movedSaid} / on disk ${onDisk ? Object.keys(onDisk).length : 'not yet'}`);
    await page.$eval('[data-easy-makers-undo]', button => button.click());
    await sleep(300);
    const undone = await until(async () => (Object.keys(savedMakers()).length === 0 ? true : null));
    ok('"방금 것 되돌리기" takes the values out again', (await saidNow()) === `되돌렸습니다: 작품 ${movedCount}개` && undone === true, await saidNow());
    await page.type('[data-easy-makers-tag]', '단독');
    await page.$eval('[data-easy-makers-kind="realm"]', button => button.click());
    await page.$eval('[data-easy-makers-drop]', box => box.click());
    await page.$eval('[data-easy-makers-move]', button => button.click());
    await sleep(300);
    const droppedSaid = await saidNow();
    const afterDrop = await until(async () => { const found = savedMakers(); return found['Bot 0011']?.realm === '단독' && !found['Bot 0011'].tags.includes('단독') ? found : null; });
    ok('with "빼기" the tag leaves the work as it becomes its Realm id (saved by the app)', droppedSaid === '태그 "단독" → Realm 아이디: 바뀐 작품 1개. 그 태그는 뺐습니다.' && !!afterDrop && Object.keys(afterDrop).join() === 'Bot 0011',
        `${droppedSaid} / ${JSON.stringify(afterDrop)}`);
    await closeSheet();
    // (pressed only when it is not the sort in use: pressing that one again would turn it over)
    const sortChip = async label => { await page.$$eval('[data-easy-sort]', (items, wanted) => { const hit = items.find(item => item.textContent.trim().replace(/ [▲▼]$/, '') === wanted); if (hit && hit.getAttribute('aria-pressed') !== 'true') hit.click(); }, label); await sleep(400); };
    await sortChip('Realm별');
    const byRealm = await homeNames();
    const cardLine = await page.$eval('[data-easy-card-makers]', item => item.textContent.trim()).catch(() => '');
    ok('"Realm별" on the home puts the works with a Realm id first, and the card shows it', byRealm[0] === 'Bot 0011' && cardLine === '단독', `${byRealm.slice(0, 3).join()} / ${cardLine}`);
    await sortChip('최근 대화');
    await typeInto('input[type=search]', '단독');
    await sleep(300);
    ok('the home search finds a work by its makers', (await homeNames()).join() === 'Bot 0011', (await homeNames()).join());
    await page.click('[data-easy-work-card]');
    await page.waitForSelector('[data-easy-edit-makers]', { timeout: 10000 });
    const lineBefore = await page.$eval('[data-easy-edit-makers]', item => item.textContent.trim());
    await page.$eval('[data-easy-edit-makers]', button => button.click());
    await page.waitForSelector('[data-easy-makers="one"]', { timeout: 10000 });
    const prefilled = await page.evaluate(() => [...document.querySelectorAll('[data-easy-maker-input]')].map(box => box.getAttribute('data-easy-maker-input') + '=' + box.value).join());
    await page.type('[data-easy-maker-input="community"]', 'gil');
    await page.$eval('[data-easy-makers-save]', button => button.click());
    await sleep(400);
    const lineAfter = await page.$eval('[data-easy-edit-makers]', item => item.textContent.trim());
    const one = await until(async () => (savedMakers()['Bot 0011']?.community === 'gil' ? savedMakers()['Bot 0011'] : null));
    ok('the work page shows the makers under the name and lets them be written there', lineBefore === 'Realm 단독' && prefilled === 'community=,realm=단독' && lineAfter === 'Realm 단독 · 커뮤 gil' && one?.realm === '단독'
        && !(await page.$('[data-easy-makers="one"]')), `${lineBefore} / ${prefilled} / ${lineAfter} / ${JSON.stringify(one)}`);
    ok('the app opens on the home once more', await open());
    await typeInto('input[type=search]', '');

    // --- Realm ids by themselves: a bot downloaded from Realm inside the app carries the entry's number;
    // the home asks Realm for the "by" name of such bots and writes it where no Realm id is written.
    const apiR = await client(base).login();
    const readR = await apiR.readDb();
    const plainBots = readR.db.characters.filter(c => c.type !== 'group' && !c.trashTime && c.name !== 'Bot 0011' && !c.extentions?.bangjuMakers && !c.extentions?.bangju).slice(0, 2);
    const atR = bot => readR.db.characters.indexOf(bot);
    await apiR.patchDb([
        { op: 'add', path: `/characters/${atR(plainBots[0])}/realmId`, value: 'realm-a' },
        { op: 'add', path: `/characters/${atR(plainBots[1])}/extentions`, value: { ...(plainBots[1].extentions || {}), risuRealmImportId: 'realm-b' } },
        // this one has a Realm id written already ("단독"): it is not asked about
        { op: 'add', path: `/characters/${readR.db.characters.findIndex(c => c.name === 'Bot 0011')}/realmId`, value: 'realm-c' },
    ], serverHash(readR.db));
    const askedRealm = [];
    let realmRefuses = false;
    const onRealm = request => {
        const hit = request.url().match(/\/hub-proxy\/hub\/info\/([^/?]+)$/);
        if (!hit) return request.continue().catch(() => {});
        // (RisuBard 1.1: this server turns the question away when it does not accept the app's sign-in)
        if (realmRefuses) return request.respond({ status: 401, contentType: 'text/plain', body: '' });
        askedRealm.push({ id: decodeURIComponent(hit[1]), headers: request.headers() });
        if (hit[1] === 'realm-a') return request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'realm-a', authorname: 'by_realm_kim', creatorName: 'account' }) });
        return request.respond({ status: 404, contentType: 'text/plain', body: 'not found' });
    };
    await page.setRequestInterception(true);
    page.on('request', onRealm);
    await page.evaluate(() => { localStorage.removeItem('tos2'); localStorage.removeItem('bangju.realmTried'); });
    const openedPlain = await open();
    await sleep(1500);
    ok('without the terms of use accepted in this browser, Realm is not asked about anything', openedPlain && askedRealm.length === 0 && !savedMakers()[plainBots[0].name], `${askedRealm.length} ${JSON.stringify(savedMakers()[plainBots[0].name])}`);
    // the "만든 사람" window says how many works wait, and fills them after the app's own terms window is accepted
    await page.$eval('[data-easy-makers-manage]', button => button.click());
    await page.waitForSelector('[data-easy-makers-realm-fill]', { timeout: 10000 });
    const waitingLine = await page.$eval('[data-easy-makers-realm]', item => item.textContent.replace(/\s+/g, ' ').trim());
    await page.$eval('[data-easy-makers-realm-fill]', button => button.click());
    const termsShown = await until(() => page.evaluate(() => [...document.querySelectorAll('[role="alertdialog"], [role="dialog"]')].some(box => box.textContent.includes('Terms of Service'))), 8000);
    const beforeAccept = askedRealm.length;
    await page.evaluate(() => { const hit = [...document.querySelectorAll('[role="alertdialog"] button, [role="dialog"] button')].find(button => button.textContent.trim() === 'Accept'); if (hit) hit.click(); });
    const realmSaidLine = await until(() => page.$eval('[data-easy-makers-realm-said]', item => item.textContent.trim()).catch(() => ''), 15000);
    const filledByRealm = await until(async () => (savedMakers()[plainBots[0].name]?.realm === 'by_realm_kim' ? savedMakers() : null));
    ok('"만든 사람" on the home offers to fill them: the app\'s terms window comes first, and nothing goes out before it is accepted', waitingLine.includes('Realm 아이디가 비어 있는 작품이 2개') && termsShown === true && beforeAccept === 0
        && await page.evaluate(() => localStorage.getItem('tos2')) === 'true', `${waitingLine.slice(0, 80)} / terms ${termsShown} / asked before ${beforeAccept}`);
    ok('after accepting, a bot with a Realm number and no Realm id gets the "by" name, and the window says what happened', filledByRealm?.[plainBots[0].name]?.realm === 'by_realm_kim'
        && realmSaidLine === 'Realm 아이디 채우기: 채운 작품 1개, Realm에서 찾지 못한 작품 1개', `${JSON.stringify(filledByRealm?.[plainBots[0].name])} / ${realmSaidLine}`);
    ok('a bot that has a Realm id is not asked about and keeps it; one Realm does not know stays empty', askedRealm.map(item => item.id).sort().join() === 'realm-a,realm-b'
        && filledByRealm?.['Bot 0011']?.realm === '단독' && !filledByRealm?.[plainBots[1].name], `${askedRealm.map(item => item.id).join()} / ${JSON.stringify(filledByRealm?.['Bot 0011'])} / ${JSON.stringify(filledByRealm?.[plainBots[1].name])}`);
    ok('only the number of the entry goes out to Realm (no login header, not this page\'s address; the sign-in cookie goes to this server only, which strips it)', askedRealm.length === 2 && askedRealm.every(item => !item.headers['risu-auth'] && !item.headers.referer && !item.headers.authorization),
        JSON.stringify(askedRealm.map(item => Object.keys(item.headers).filter(key => !key.startsWith('sec-')))));
    await closeSheet();
    const openedOnceMore = await open();
    await sleep(1500);
    const triedKept = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('bangju.realmTried') || '{}')));
    ok('the bot Realm did not know is remembered and not asked about again when the home opens', openedOnceMore && askedRealm.length === 2 && triedKept.join() === plainBots[1].chaId, `${askedRealm.length} / ${triedKept.join()}`);
    // when this server turns the question away (sign-in not accepted), that is not "Realm has no name": nothing is marked, and the window says why
    const triedSaved = await page.evaluate(() => { const kept = localStorage.getItem('bangju.realmTried'); localStorage.removeItem('bangju.realmTried'); return kept; });
    realmRefuses = true;
    await page.$eval('[data-easy-makers-manage]', button => button.click());
    await page.waitForSelector('[data-easy-makers-realm-fill]', { timeout: 10000 });
    await page.$eval('[data-easy-makers-realm-fill]', button => button.click());
    const refusedLine = await until(() => page.$eval('[data-easy-makers-realm-said]', item => item.textContent.trim()).catch(() => ''), 15000);
    await sleep(400);
    const triedAfterRefusal = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('bangju.realmTried') || '{}')));
    ok('when this server refuses to pass the question on, the window says so and no work is marked as "not found"', refusedLine.startsWith('Realm에 묻지 못했습니다: 이 서버가 앱의 로그인을 확인하지 못해 거절했습니다')
        && refusedLine.includes('아무 작품도 "찾지 못함"으로 적지 않았습니다') && triedAfterRefusal.length === 0 && !savedMakers()[plainBots[1].name]?.realm, `${refusedLine.slice(0, 70)} / tried ${triedAfterRefusal.join()}`);
    realmRefuses = false;
    await page.evaluate(kept => { if (kept) localStorage.setItem('bangju.realmTried', kept); }, triedSaved);
    await closeSheet();
    // with the terms accepted, a bot that arrives with a Realm number is filled when the home opens, and the home says so
    const apiR2 = await client(base).login();
    const readR2 = await apiR2.readDb();
    const third = readR2.db.characters.find(c => c.type !== 'group' && !c.trashTime && c.name !== 'Bot 0011' && !c.extentions?.bangjuMakers && !c.extentions?.bangju && !c.realmId && !c.extentions?.risuRealmImportId);
    await apiR2.patchDb([{ op: 'add', path: `/characters/${readR2.db.characters.indexOf(third)}/realmId`, value: 'realm-a' }], serverHash(readR2.db));
    const openedThird = await open();
    // (the note on screen goes away after a few seconds: it is looked for first, the saved file after)
    const realmToast = await until(() => page.evaluate(() => [...document.querySelectorAll('[data-sonner-toast]')].map(item => item.textContent).filter(text => text.includes('Realm')).join(' | ')), 15000);
    const thirdSaved = await until(async () => (savedMakers()[third.name]?.realm === 'by_realm_kim' ? true : null));
    ok('once accepted, the home fills such a bot by itself when it opens and says so', openedThird && thirdSaved === true && String(realmToast).includes('Realm 아이디 1개를 채웠습니다') && askedRealm.length === 3,
        `${JSON.stringify(savedMakers()[third.name])} / toast: ${realmToast} / asked ${askedRealm.length}`);
    page.off('request', onRealm);
    await page.setRequestInterception(false);

    // --- pairs: "this Realm id and this community id are one maker", learned from works that carry both
    // (Bot 0011 carries Realm 단독 and community gil since the makers section above).
    const apiP = await client(base).login();
    const readP = await apiP.readDb();
    const free = readP.db.characters.filter(c => c.type !== 'group' && !c.trashTime && !c.extentions?.bangjuMakers && !c.extentions?.bangju && !c.realmId && !c.extentions?.risuRealmImportId).slice(0, 3);
    await apiP.patchDb([
        { op: 'add', path: `/characters/${readP.db.characters.indexOf(free[0])}/extentions`, value: { ...(free[0].extentions || {}), bangjuMakers: { realm: '단독' } } },
        // a pair that only a kept bot carries: this bot goes to the archive below
        { op: 'add', path: `/characters/${readP.db.characters.indexOf(free[2])}/extentions`, value: { ...(free[2].extentions || {}), bangjuMakers: { realm: '보관R', community: '보관C' } } },
    ], serverHash(readP.db));
    await apiP.post('/api/bangju/archive/move', { ids: [free[2].chaId], direction: 'archive' });
    await until(async () => { const got = (await (await client(base).login()).get('/api/bangju/archive/makers')).json; return got.pending === 0 && got.makers.some(item => item.realm === '보관R') ? true : null; }, 30000);
    const openedPairs = await open();
    await page.$eval('[data-easy-makers-manage]', button => button.click());
    await page.waitForSelector('[data-easy-makers-pairs-fill]', { timeout: 10000 });
    const pairBox = await page.$eval('[data-easy-makers-pairs]', item => item.textContent.replace(/\s+/g, ' ').trim());
    const beforeFill = `${savedMakers()[free[0].name]?.realm || '-'}/${savedMakers()[free[0].name]?.community || '-'}`;
    await page.$eval('[data-easy-makers-pairs-fill]', button => button.click());
    const pairSaid = await until(() => page.$eval('[data-easy-makers-said]', item => item.textContent.trim()).catch(() => ''), 8000);
    const pairSaved = await until(async () => (savedMakers()[free[0].name]?.community === 'gil' ? savedMakers()[free[0].name] : null));
    ok('"만든 사람" on the home shows which works a pair would fill, and fills them only when pressed', openedPairs && pairBox.includes('Realm "단독" → 커뮤 "gil" — 채울 작품 1개') && beforeFill === '단독/-'
        && pairSaid === '짝으로 채우기: 채운 작품 1개' && pairSaved?.realm === '단독', `${pairBox.slice(-70)} / ${beforeFill} / ${pairSaid} / ${JSON.stringify(pairSaved)}`);
    await page.$eval('[data-easy-makers-undo]', button => button.click());
    const pairUndone = await until(async () => (savedMakers()[free[0].name] && !savedMakers()[free[0].name].community ? true : null));
    ok('and "방금 것 되돌리기" takes it back', pairUndone === true, JSON.stringify(savedMakers()[free[0].name]));
    await closeSheet();
    // on a work page: an id typed in one box fills the other box with its pair at once (before saving), and takes it back when the id changes
    await typeInto('input[type=search]', free[1].name);
    await sleep(400);
    await page.click('[data-easy-work-card]');
    await page.waitForSelector('[data-easy-edit-makers]', { timeout: 10000 });
    await page.$eval('[data-easy-edit-makers]', button => button.click());
    await page.waitForSelector('[data-easy-makers="one"]', { timeout: 10000 });
    const boxes = () => page.evaluate(() => [...document.querySelectorAll('[data-easy-maker-input]')].map(box => box.getAttribute('data-easy-maker-input') + '=' + box.value).join());
    await page.type('[data-easy-maker-input="community"]', 'gil');
    const filledLive = await boxes();
    const liveNote = await page.$eval('[data-easy-maker-paired]', item => item.textContent.trim()).catch(() => '');
    await page.type('[data-easy-maker-input="community"]', 'x');
    const takenBack = await boxes();
    await page.keyboard.press('Backspace');
    const filledAgain = await boxes();
    ok('typing an id fills the other box with its pair as it is typed; a different id takes that back', filledLive === 'community=gil,realm=단독' && liveNote.startsWith('짝으로 같이 채웠습니다: Realm 아이디 "단독"')
        && takenBack === 'community=gilx,realm=' && filledAgain === 'community=gil,realm=단독', `${filledLive} / ${liveNote} / ${takenBack} / ${filledAgain}`);
    // a pair written only on a kept bot is known here too (the archive tells the easy mode what is written there)
    for (let n = 0; n < 3; n++) await page.keyboard.press('Backspace');
    const cleared = await boxes();
    await page.type('[data-easy-maker-input="community"]', '보관C');
    const fromArchive = await boxes();
    ok('a pair that only a kept bot carries fills the other box too', cleared === 'community=,realm=' && fromArchive === 'community=보관C,realm=보관R', `${cleared} / ${fromArchive}`);
    for (let n = 0; n < 3; n++) await page.keyboard.press('Backspace');
    await page.type('[data-easy-maker-input="community"]', 'gil');
    await page.$eval('[data-easy-makers-save]', button => button.click());
    const liveSaved = await until(async () => (savedMakers()[free[1].name]?.realm === '단독' ? savedMakers()[free[1].name] : null));
    ok('saving writes both', liveSaved?.community === 'gil' && liveSaved?.realm === '단독', JSON.stringify(liveSaved));
    ok('the app opens on the home once more (after the pairs)', await open());

    // --- translated names: kept apart from the bots, shown under the name on the home, found by the search.
    // And the open app translates names for the archive page with its sub model (보조 모델). The "Echo" model stands in for a
    // real one here: it answers with a fixed text, so the whole way through the app's own request code is walked.
    const apiT = await client(base).login();
    const readT = await apiT.readDb();
    const named = readT.db.characters.find(c => c.type !== 'group' && !c.trashTime && /^Bot \d+$/.test(c.name));
    const cardBefore = JSON.stringify(readT.db.characters.find(c => c.chaId === named.chaId));
    const wroteName = await apiT.post('/api/bangju/names', { set: { [named.chaId]: '번역된 이름 하나' } });
    await apiT.patchDb([{ op: 'add', path: '/subModel', value: 'echo_model' }, { op: 'add', path: '/echoMessage', value: '["에코 하나","에코 둘"]' }, { op: 'add', path: '/echoDelay', value: 0 }], serverHash(readT.db));
    const openedNames = await open();
    const aliasOn = () => page.evaluate(id => document.querySelector(`[data-easy-work-card="${id}"] [data-easy-card-alias]`)?.textContent.trim() || '', named.chaId);
    await typeInto('input[type=search]', named.name);
    const aliasShown = await until(aliasOn, 15000);
    const nameAbove = await page.evaluate(id => document.querySelector(`[data-easy-work-card="${id}"] p.font-semibold`)?.textContent.trim() || '', named.chaId);
    ok('a translated name shows under the name on the home; the name itself is as it was', openedNames && wroteName.status === 200 && aliasShown === '번역된 이름 하나' && nameAbove === named.name, `${wroteName.status} ${aliasShown} / ${nameAbove}`);
    await typeInto('input[type=search]', '번역된 이름 하');
    await sleep(500);
    ok('the home finds a work by its translated name', (await cardNames()) === named.name, await cardNames());
    // names written while the app is open: the archive page says so on the channel, and the home asks again
    const apiT2 = await client(base).login();
    await apiT2.post('/api/bangju/names', { set: { [named.chaId]: '바뀐 번역 이름' } });
    await page.evaluate(() => new BroadcastChannel('bangju-translate').postMessage({ type: 'saved' }));
    await typeInto('input[type=search]', named.name);
    const aliasChanged = await until(async () => ((await aliasOn()) === '바뀐 번역 이름' ? true : null), 15000);
    ok('when names are written elsewhere, the open home shows the new one without a reload', aliasChanged === true, await aliasOn());
    const cardAfter = JSON.stringify((await apiT2.readDb()).db.characters.find(c => c.chaId === named.chaId));
    ok('the bot itself is not changed by a translated name', cardAfter === cardBefore);
    // the archive page's side of the conversation, from another tab of the same site (the app stays behind, as in real use)
    const asker = await browser.newPage();
    await asker.goto(`${base}/bangju/update`, { waitUntil: 'domcontentloaded' });
    await asker.bringToFront();
    const askNames = tab => tab.evaluate(() => new Promise(resolve => {
        const channel = new BroadcastChannel('bangju-translate');
        const id = 'test-' + Date.now();
        const got = { here: 0, parts: [], done: null, failed: null };
        const timer = setTimeout(() => resolve(got), 30000);
        channel.onmessage = event => {
            const message = event.data;
            if (!message || message.id !== id) return;
            if (message.type === 'here') { got.here += 1; channel.postMessage({ type: 'go', id, tab: message.tab, names: ['Echo One', 'Echo Two'] }); }
            else if (message.type === 'part') got.parts.push({ at: message.at, names: message.names, done: message.done, total: message.total });
            else if (message.type === 'done') { got.done = message.unread; clearTimeout(timer); resolve(got); }
            else if (message.type === 'failed') { got.failed = message.error; clearTimeout(timer); resolve(got); }
        };
        channel.postMessage({ type: 'ask', id });
    }));
    // which model translates is chosen by the user (간편 설정 → AI 도우미 모델). While none is chosen the app sends nothing and says so.
    const unchosen = await askNames(asker);
    ok('while no model is chosen for the AI helper, the open app refuses to translate and says where to choose one (it does not pick a model by itself)', unchosen.here === 1 && unchosen.parts.length === 0 && unchosen.done === null
        && unchosen.failed === 'AI 도우미에 쓸 모델을 고르지 않았습니다. 모델을 골라 주세요(간편 설정 → AI 도우미 모델, 또는 AI 소개 상자의 맨 앞).', JSON.stringify(unchosen));
    await page.bringToFront();
    await page.evaluate(() => document.querySelector('button[aria-label="간편 모드 설정"]').click());
    await page.waitForSelector('[data-easy-helper-section] [data-easy-helper-select]', { timeout: 10000 });
    await page.select('[data-easy-helper-section] [data-easy-helper-select]', '@legacy');
    await sleep(300);
    const helperLine = await page.$eval('[data-easy-helper-section] [data-easy-helper-line]', item => item.textContent.trim());
    await page.evaluate(() => document.querySelector('[data-easy-sheet] header button[aria-label="닫기"]').click());
    await sleep(300);
    await asker.bringToFront();
    const bridged = await askNames(asker);
    ok('with the app\'s own sub model chosen as the default in the easy-mode settings, the open app (in a tab behind) answers the archive page: the names go to that model and come back in order', helperLine === '쓰는 모델: 앱의 보조 모델 (레거시 설정) · For Developer Echo (기본값)' && bridged.here === 1 && bridged.failed === null && bridged.done === 0
        && JSON.stringify(bridged.parts) === '[{"at":0,"names":["에코 하나","에코 둘"],"done":2,"total":2}]', JSON.stringify(bridged));
    // an answer that is not the list asked for (three names for two) is not trusted: nothing is made up
    const apiT3 = await client(base).login();
    const readT3 = await apiT3.readDb();
    await apiT3.patchDb([{ op: 'replace', path: '/echoMessage', value: '죄송하지만 번역할 수 없습니다.' }], serverHash(readT3.db));
    await asker.close();
    await page.bringToFront();
    ok('the app opens on the home once more (after the translated names)', await open());
    const asker2 = await browser.newPage();
    await asker2.goto(`${base}/bangju/update`, { waitUntil: 'domcontentloaded' });
    const unread = await asker2.evaluate(() => new Promise(resolve => {
        const channel = new BroadcastChannel('bangju-translate');
        const id = 'test2-' + Date.now();
        const got = { parts: [], done: null, failed: null };
        const timer = setTimeout(() => resolve(got), 30000);
        channel.onmessage = event => {
            const message = event.data;
            if (!message || message.id !== id) return;
            if (message.type === 'here') channel.postMessage({ type: 'go', id, tab: message.tab, names: ['Echo One', 'Echo Two'] });
            else if (message.type === 'part') got.parts.push(message.names);
            else if (message.type === 'done') { got.done = message.unread; clearTimeout(timer); resolve(got); }
            else if (message.type === 'failed') { got.failed = message.error; clearTimeout(timer); resolve(got); }
        };
        channel.postMessage({ type: 'ask', id });
    }));
    ok('an answer of the model that is no list of names is left empty, not guessed', unread.done === 2 && JSON.stringify(unread.parts) === '[["",""]]' && unread.failed === null, JSON.stringify(unread));
    await asker2.close();
    await page.bringToFront();
    await typeInto('input[type=search]', '');
    await sleep(300);

    // E3 and the archive link in easy-mode settings
    await page.evaluate(() => document.querySelector('button[aria-label="간편 모드 설정"]').click());
    await page.waitForSelector('[data-easy-open-modules]', { timeout: 10000 });
    const links = await page.evaluate(() => ({
        modules: document.querySelector('[data-easy-open-modules]')?.textContent.trim(),
        plugins: document.querySelector('[data-easy-open-plugins]')?.textContent.trim(),
        // (the archive is opened from the home's "작품 관리" row, and the classic screen by the house button: neither is doubled here)
        archiveLinks: document.querySelectorAll('[data-easy-open-archive]').length,
        classicButtons: [...document.querySelectorAll('[data-easy-settings] button, button')].filter(button => button.textContent.trim() === '기존 화면으로 전환').length,
        classicNote: document.querySelector('[data-easy-classic-note]')?.textContent.replace(/\s+/g, ' ').trim() || '',
        helper: document.querySelector('[data-easy-helper-section] h3')?.textContent.trim() || '',
        update: document.querySelector('[data-easy-open-update]')?.getAttribute('href'),
        updateName: document.querySelector('[data-easy-open-update]')?.textContent.trim(),
        updateTarget: document.querySelector('[data-easy-open-update]')?.getAttribute('target'),
    }));
    ok('easy-mode settings link to module and plugin management', links.modules === '모듈 관리' && links.plugins === '플러그인 관리', JSON.stringify(links));
    ok('what the home already has is not doubled in the settings: no archive link and no "기존 화면으로 전환" button, but a line saying where the house button is', links.archiveLinks === 0 && links.classicButtons === 0
        && links.classicNote.includes('홈 왼쪽 위의 집 버튼') && links.helper === 'AI 도우미 모델', JSON.stringify(links));
    ok('the home has the house button to the classic screen and "보관함 열기" under "작품 관리"', await page.evaluate(() => Boolean(document.querySelector('[data-easy-open-classic]'))));
    const updatePage = await page.evaluate(async href => { const response = await fetch(href); return { status: response.status, title: /<title>([^<]*)/.exec(await response.text())?.[1] }; }, links.update || '/missing');
    ok('they also link to the update check, which the server serves', links.update === '/bangju/update' && links.updateName.startsWith('업데이트 확인') && links.updateTarget === '_blank' && updatePage.status === 200 && updatePage.title === '방주 업데이트', JSON.stringify({ links, updatePage }));
    await page.click('[data-easy-open-modules]');
    const settings = await until(async () => !(await page.$('[data-easy-shell]')) && !!(await page.$('.settings-page')), 10000);
    ok('"모듈 관리" opens the existing management screen', settings === true);

    // E1: the home button goes to the classic screen
    ok('back on the easy-mode home', await open());
    await page.click('[data-easy-open-classic]');
    const classic = await until(async () => !(await page.$('[data-easy-shell]')), 10000);
    ok('the button beside "작품" switches to the classic screen', classic === true);

    ok('the app ran without script errors', errors.length === 0, errors.slice(0, 3).join(' ; '));
    await browser.close();
})().catch(e => { console.error('PAGE TEST FAILED', e); process.exit(1); });
