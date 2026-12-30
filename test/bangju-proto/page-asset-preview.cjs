'use strict';
// 에셋 미리보기의 작은 그림 — 실제 브라우저와 실제 앱(dist를 먼저 지어 둬야 한다).
// 그림이 많은 모듈을 미리 볼 때 앱이 멈춘 것처럼 되던 것(그림 요청 수백 개가 서버에서 차례를 기다리며 앱의 다른 요청을 막던 것)을 본다.
//   · 그림 탭과 그림 뷰어의 칸이 원본이 아니라 서버가 줄인 작은 그림(256)을 받는지
//   · 그림을 만드는 동안: 브라우저가 "아직 없는 그림"을 서버에 청해 놓고 기다리지 않는지(받는 그림은 모두 만들어져 있던 것),
//     앱의 다른 요청이 바로 답을 받는지, 남은 장수가 화면에 보이는지
//   · 줄일 수 없는 그림(깨진 파일)은 원본을 보여 주는지, 작은 그림이 있는 그림의 원본은 받지 않는지
//   · 중간에 나가면 서버가 나머지를 만들지 않는지, 다시 들어오면 만들어 둔 것은 바로 보이고 이어서 만드는지
//   · 그림 뷰어에서 눌러 크게 볼 때는 원본을 받는지
//   · **실제 마우스로**: 모듈 수정 창 위에 뜬 그림 뷰어의 그림·닫기 버튼·휠이 먹는지(창이 바깥 클릭을 막지 않는지), Esc가 맨 앞의 것만 닫는지
//   · 봇의 추가 에셋(작품 설정)도 작은 그림을 받고 원본은 받지 않는지
//   · 서버가 새 물음을 모르면(옛 서버) 예전 방식으로 돌아가는지
// 대화 본문 안의 그림은 여기서 다루지 않는다(원본 그대로다).
// 사용: node page-asset-preview.cjs <base> <root>   (서버는 BANGJU_COVER_PAUSE_MS=300 으로 띄운다: 그림 한 장에 시간이 걸리는 기계를 흉내 낸다. seed2 자료 12개)
const fs = require('node:fs');
const path = require('node:path');
const { client, serverHash, hex } = require('./h.cjs');
const { appPage, until, sleep } = require('./app-page.cjs');
const Vips = require(path.join(__dirname, '../../node_modules/wasm-vips'));
const [base, root] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const MANY = 80;

(async () => {
    const vips = await Vips();
    const picture = (width, height) => { const image = vips.Image.gaussnoise(width, height, { mean: 128, sigma: 60 }).cast('uchar'); try { return Buffer.from(image.writeToBuffer('.png')); } finally { image.delete(); } };
    const api = await client(base).login();
    const read = await api.readDb();
    const wrote = [await api.writeKey('assets/pic-a.png', picture(600, 800)), await api.writeKey('assets/pic-b.png', picture(1000, 500)),
        await api.writeKey('assets/broken.png', Buffer.from('89504e470d0a1a0a' + '00'.repeat(64), 'hex'))];
    const assets = [['숲', 'assets/pic-a.png', 'png'], ['들', 'assets/pic-b.png', 'png'], ['깨진 그림', 'assets/broken.png', 'png']];
    for (let index = 0; index < MANY; index += 1) { await api.writeKey(`assets/many-${index}.png`, picture(200, 200)); assets.push([`그림${index}`, `assets/many-${index}.png`, 'png']); }
    const module = { name: '그림 묶음', id: 'm-pics', description: '', lorebook: [], regex: [], trigger: [], assets };
    // (a bot with pictures of its own: the same small versions in 작품 설정 → 추가 에셋)
    const BOT_PICTURES = 20; // (RisuBard shows 24 at a time since 1.2)
    const botAssets = [];
    for (let index = 0; index < BOT_PICTURES; index += 1) { await api.writeKey(`assets/bot-own-${index}.png`, picture(300, 300)); botAssets.push([`봇 그림${index}`, `assets/bot-own-${index}.png`, 'png']); }
    const withPictures = read.db.characters.findIndex(character => character.name === 'Bot 0001');
    const patched = await api.patchDb([{ op: 'add', path: '/modules', value: [module] }, { op: 'add', path: '/useAdditionalAssetsPreview', value: true }, { op: 'replace', path: `/characters/${withPictures}/additionalAssets`, value: botAssets }], serverHash(read.db));
    ok(`a module with ${MANY + 2} real pictures and one broken file is put in, with the app's "preview of assets" setting on`, patched.status === 200 && wrote.every(status => status === 200), `${patched.status} ${wrote.join()}`);
    const covers = path.join(root, 'bangju', 'covers');
    const kept = () => (fs.existsSync(covers) ? fs.readdirSync(covers).filter(name => name.endsWith('.webp')).length : 0);
    const original = name => `/api/asset/${hex(name)}`;
    const small = name => `/api/bangju/cover/${hex(name)}?side=256`;

    // the pictures of this module, by the addresses the browser would ask for (the home behind asks for the bots' covers: not counted here)
    const ours = new Set(assets.flatMap(asset => [original(asset[1]), small(asset[1])]));
    // what the browser asks the server for: pictures (in order), the questions, and where each small picture it received was made
    const asked = [];
    const botAsked = [];
    const questions = [];
    const received = [];
    const old = { server: false };
    const app = await appPage(base, {
        onRequest: (request, url) => {
            const at = url.replace(base, '');
            if (at === '/api/bangju/cover/ask') {
                if (old.server) { request.respond({ status: 404, contentType: 'application/json', body: '{}' }).catch(() => {}); return true; }
                try { questions.push(JSON.parse(request.postData()).keys.length); } catch { questions.push(-1); }
            } else if (ours.has(at)) asked.push(at);
            else if (botAssets.some(asset => at === original(asset[1]) || at.startsWith(`/api/bangju/cover/${hex(asset[1])}`))) botAsked.push(at);
            return false;
        },
    });
    const { page, press } = app;
    page.on('response', response => { const at = response.url().replace(base, ''); if (ours.has(at) && at.startsWith('/api/bangju/cover/')) received.push({ at, status: response.status(), made: response.headers()['x-bangju-made'] || '' }); });
    const pictures = selector => page.$$eval(selector, list => list.map(img => ({ alt: img.alt, src: (img.getAttribute('src') || ''), state: img.dataset.bangjuPreview || '', width: img.naturalWidth, height: img.naturalHeight, done: img.complete })));
    const badge = () => page.evaluate(() => document.getElementById('bangju-preview-badge')?.textContent || '');
    // a request of the app itself, from the same tab, while pictures are being made
    const fromTheTab = () => page.evaluate(async () => { const start = performance.now(); await fetch('/api/test_auth', { cache: 'no-store' }).then(r => r.text()).catch(() => ''); return Math.round(performance.now() - start); });
    const TABLE = '[data-easy-module-edit] table img';
    const GRID = '.fixed.inset-0.z-50 .grid button img';
    const openEditor = async () => {
        await app.openPanel();
        await until(() => page.$('[data-easy-module="m-pics"]'), 8000);
        if (!(await page.$('[data-easy-module-edit-open]'))) { await press('[data-easy-module="m-pics"] [data-easy-module-open]'); await sleep(250); }
        await press('[data-easy-module-edit-open]');
        await until(() => page.$('[data-easy-module-edit]'), 8000);
        // (g47: it opens in the panel; here the big window is looked at. The panel: page-easy-panel-edit.cjs)
        await press('[data-easy-module-edit-wide]');
        await until(() => page.$('[data-easy-module-edit-window]'), 8000);
        await sleep(300);
        // the fifth tab of the app's editor: the pictures ("Additional Assets" / "추가 에셋")
        return page.evaluate(() => { const tab = [...document.querySelectorAll('[data-easy-module-edit] button')].find(button => /additional assets|추가 에셋/i.test(button.textContent)); if (tab) tab.click(); return Boolean(tab); });
    };
    const openViewer = () => page.evaluate(() => { const button = [...document.querySelectorAll('[data-easy-module-edit] button')].find(item => /asset viewer|에셋 뷰어|뷰어/i.test(item.textContent)); if (button) button.click(); return Boolean(button); });
    const leave = async () => {
        await page.keyboard.press('Escape');                       // the viewer
        await until(async () => !(await page.$('.fixed.inset-0.z-50 .grid')), 5000);
        await page.keyboard.press('Escape');                       // the editor
        return until(async () => !(await page.$('[data-easy-module-edit]')), 5000);
    };

    ok('the app opens in easy mode', await app.open());
    await sleep(800);
    asked.length = 0;

    // --- 그림 탭: 처음에는 빈 칸, 만들어지는 대로 작은 그림
    const tabbed = await openEditor();
    await sleep(500);
    const atFirst = await pictures(TABLE);
    const waitsOnNothing = asked.length;
    const noticed = await until(() => badge(), 4000);
    const firstReady = await until(async () => { const list = await pictures(TABLE); const a = list.find(item => item.alt === '숲'); const b = list.find(item => item.alt === '들'); return a && b && a.state === 'ready' && b.state === 'ready' && a.done && b.done && a.width > 1 && b.width > 1 ? list : null; }, 20000);
    const row = alt => (firstReady || []).find(item => item.alt === alt) || {};
    ok('the picture tab starts with empty boxes and asks the server for no picture yet: nothing is left waiting on the server', tabbed && atFirst.length === 24 && atFirst.every(item => item.state === 'making' && item.src.startsWith('data:image/gif')) && waitsOnNothing === 0 && questions.length >= 1,
        `${atFirst.length} boxes, states ${[...new Set(atFirst.map(item => item.state))].join()}, picture requests ${waitsOnNothing}, questions ${questions.length}`);
    ok('each picture shows its small version (256 on its long side) as soon as the server has made it, not the original', !!firstReady && row('숲').src === small('assets/pic-a.png') && row('숲').width === 192 && row('숲').height === 256
        && row('들').src === small('assets/pic-b.png') && row('들').width === 256 && row('들').height === 128, JSON.stringify([row('숲'), row('들')]));
    const lags = [];
    for (let round = 0; round < 6; round += 1) { lags.push(await fromTheTab()); await sleep(150); }
    ok('while the rest are being made, the app\'s own requests from this tab are answered at once', Math.max(...lags) < 250, `${lags.join(', ')} ms`);
    ok('a small notice says how many are left', /^작은 그림을 만드는 중입니다 · 남은 것 \d+장/.test(noticed), noticed);
    const brokenShown = await until(async () => { const list = await pictures(TABLE); const found = list.find(item => item.alt === '깨진 그림'); return found && found.state === 'original' ? found : null; }, 20000);
    ok('a picture the server cannot make small shows its original, and its small version is never asked for', !!brokenShown && brokenShown.src === original('assets/broken.png')
        && !asked.includes(small('assets/broken.png')) && asked.filter(at => at === original('assets/broken.png')).length === 1, JSON.stringify(brokenShown));

    // --- 그림 뷰어: 격자도 같은 방식. 중간에 나간다.
    const viewer = await openViewer();
    const some = await until(async () => { const list = await pictures(GRID); return list.length === MANY + 3 && list.filter(item => item.state === 'ready').length >= 8 ? list : null; }, 30000);
    const readyBefore = (some || []).filter(item => item.state === 'ready').length;
    const makingBefore = (some || []).filter(item => item.state === 'making').length;
    ok('the picture viewer\'s grid fills in the same way: some ready, the rest still empty', viewer && !!some && readyBefore >= 8 && makingBefore >= 20, `ready ${readyBefore}, still making ${makingBefore} of ${(some || []).length}`);
    ok('every small picture the browser received had been made already: no request sat on the server waiting for a picture', received.length > 0 && received.every(item => item.status === 200 && item.made === ''), JSON.stringify(received.filter(item => item.status !== 200 || item.made).slice(0, 3)));
    const left = await leave();
    await sleep(1500);
    const keptAfterLeaving = kept();
    const lastQuestion = questions[questions.length - 1];
    await sleep(2500);
    ok('leaving midway works at once, and the server stops making the rest', left === true && lastQuestion === 0 && kept() === keptAfterLeaving && keptAfterLeaving < MANY + 2 && (await badge()) === '',
        `kept small pictures ${keptAfterLeaving} of ${MANY + 2}, then ${kept()}; last question asked for ${lastQuestion}`);
    ok('after leaving, the app\'s requests are answered at once', (await fromTheTab()) < 250);

    // --- 다시 들어오면: 만들어 둔 것은 바로, 나머지는 이어서
    await openEditor();
    await openViewer();
    await sleep(700);
    const backAtOnce = (await pictures(GRID)).filter(item => item.state === 'ready').length;
    const onScreen = await until(async () => { const list = await pictures(GRID); const seen = await page.$$eval(GRID, nodes => nodes.filter(node => { const box = node.getBoundingClientRect(); return box.top < innerHeight && box.bottom > 0; }).map(node => node.dataset.bangjuPreview)); return seen.length > 0 && seen.every(state => state === 'ready' || state === 'original') ? list : null; }, 60000);
    const cell = alt => (onScreen || []).find(item => item.alt === alt) || {};
    ok('coming back, the pictures made before are there at once and the rest of what is on screen follows', backAtOnce >= readyBefore && !!onScreen && cell('숲').src === small('assets/pic-a.png') && cell('숲').width === 192 && (await until(async () => (await badge()) === '', 10000)) === true, `at once ${backAtOnce} (before leaving ${readyBefore})`);
    ok('while previewing, no original of a picture that has a small version was fetched', !asked.some(at => at.startsWith('/api/asset/') && at !== original('assets/broken.png')), JSON.stringify(asked.filter(at => at.startsWith('/api/asset/') && at !== original('assets/broken.png')).slice(0, 4)));
    ok('pictures far below the screen are not asked for until they are scrolled to', kept() < MANY + 2, `kept ${kept()} of ${MANY + 2}`);

    // --- 그림 뷰어를 실제 마우스로 쓴다(스크립트로 누르는 것은 "클릭을 막아 둔 화면"에서도 통하므로 여기서는 쓰지 않는다).
    //     모듈 수정 창이 앱의 팝업 틀이었을 때는 그 틀이 바깥의 클릭을 모두 막아서, 그 위에 뜨는 그림 뷰어의 버튼·그림·스크롤이 먹지 않았다.
    const centre = (selector, pick) => page.evaluate((query, which) => {
        const list = [...document.querySelectorAll(query)];
        const node = which === 'forest' ? list.find(item => item.querySelector('img[alt="숲"]')) : which === 'close' ? list.find(item => item.className.includes('rounded-full')) : list[0];
        if (!node) return null;
        const box = node.getBoundingClientRect();
        const x = box.left + box.width / 2, y = box.top + box.height / 2;
        const hit = document.elementFromPoint(x, y);
        return { x, y, reachable: Boolean(hit && node.contains(hit)) };
    }, selector, pick);
    const VIEWER = '.fixed.inset-0.z-50';
    const scrollTop = () => page.evaluate(query => document.querySelector(`${query} .overflow-y-auto`)?.scrollTop ?? -1, VIEWER);
    const clicksAllowed = await page.evaluate(() => getComputedStyle(document.body).pointerEvents !== 'none');
    const cellAt = await centre(`${VIEWER} .grid button`, 'forest');
    await page.mouse.click(cellAt.x, cellAt.y);
    const big = await until(async () => { const list = await pictures('.asset-zoom-track img'); const shown = list.find(item => item.alt === '숲'); return shown && shown.done && shown.width > 0 ? shown : null; }, 20000);
    ok('with the module window open nothing blocks clicks outside it, and a real mouse press on a picture of the viewer is taken by that picture', clicksAllowed && cellAt.reachable, JSON.stringify(cellAt));
    ok('pressing a picture shows it large from the original (the full size), and only now is the original fetched', !!big && big.src === original('assets/pic-a.png') && big.width === 600 && big.height === 800 && asked.includes(original('assets/pic-a.png')), JSON.stringify(big));
    await page.keyboard.press('Escape');
    const backToGrid = await until(async () => !(await page.$('.asset-zoom-track')) && !!(await page.$(`${VIEWER} .grid`)), 5000);
    const before = await scrollTop();
    await page.mouse.move(640, 500);
    await page.mouse.wheel({ deltaY: 700 });
    const wheeled = await until(async () => (await scrollTop()) > before, 4000);
    ok('Esc leaves the large picture for the grid, and the mouse wheel scrolls the grid', backToGrid === true && wheeled === true, `scroll ${before} -> ${await scrollTop()}`);
    await page.keyboard.press('Escape');
    const viewerShutByKey = await until(async () => !(await page.$(`${VIEWER} .grid`)), 5000);
    await sleep(300);
    ok('Esc shuts the viewer only: the module window and the side panel stay', viewerShutByKey === true && !!(await page.$('[data-easy-module-edit]')) && !!(await page.$('[data-easy-addons]')));
    await openViewer();
    await until(() => page.$(`${VIEWER} .grid`), 8000);
    await sleep(400);
    const closeAt = await centre(`${VIEWER} button`, 'close');
    await page.mouse.click(closeAt.x, closeAt.y);
    const viewerShutByMouse = await until(async () => !(await page.$(`${VIEWER} .grid`)), 5000);
    ok('a real mouse press on the viewer\'s close button shuts the viewer (it is not blocked), and the module window stays', closeAt.reachable && viewerShutByMouse === true && !!(await page.$('[data-easy-module-edit]')), JSON.stringify(closeAt));
    // inside the module window itself a real mouse works too: its own close button
    const windowClose = await page.evaluate(() => { const button = document.querySelector('[data-easy-module-edit-window] header button[aria-label="닫기"]'); const box = button.getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2 }; });
    await page.mouse.click(windowClose.x, windowClose.y);
    const windowShut = await until(async () => !(await page.$('[data-easy-module-edit]')), 5000);
    await sleep(300);
    ok('a real mouse press on the module window\'s close button shuts it, and the side panel stays', windowShut === true && !!(await page.$('[data-easy-addons]')));
    ok('no script errors', app.errors.length === 0, app.errors.join(' | '));
    const after = await api.readDb();
    ok('looking at pictures changed nothing in the module', JSON.stringify(after.db.modules.find(item => item.id === 'm-pics').assets) === JSON.stringify(module.assets));

    // --- 봇의 추가 에셋(작품 설정 → 이미지 · 에셋 → 추가 에셋)도 같은 방식: RisuBard의 CharConfig.svelte에 둔 연결 줄 하나가 한다
    await app.open();
    await app.openWork(read.db.characters[withPictures].chaId);
    botAsked.length = 0;
    await press('[data-easy-detail] [data-easy-work-settings]');
    await until(() => page.$('[data-easy-sheet] [data-easy-editor]'), 10000);
    const pressed = words => page.evaluate((scope, wanted) => { const button = [...document.querySelectorAll(scope)].find(item => new RegExp(`^(${wanted})$`, 'i').test(item.textContent.trim())); if (button) button.click(); return Boolean(button); }, '[data-easy-sheet] button', words);
    const reachedTab = await pressed('이미지 · 에셋'); await sleep(400);
    const reachedAssets = await pressed('추가 에셋|additional assets');
    const BOT = '[data-easy-sheet] [data-easy-editor] table img';
    const botReady = await until(async () => { const list = await pictures(BOT); return list.length === BOT_PICTURES && list[0].state === 'ready' && list[0].done && list[0].width > 1 ? list : null; }, 30000);
    const botRow = (botReady || [])[0] || {};
    await sleep(1500);
    const originals = botAsked.filter(at => at.startsWith('/api/asset/'));
    ok('the bot\'s own pictures (작품 설정 → 추가 에셋) come as small versions too, and none of their originals is fetched', reachedTab && reachedAssets && !!botReady && botRow.src === small('assets/bot-own-0.png') && botRow.width === 256 && originals.length === 0,
        `${(await pictures(BOT)).length} boxes, first ${JSON.stringify(botRow)}, originals ${originals.length}`);
    ok('no script errors there either', app.errors.length === 0, app.errors.join(' | '));

    // --- 옛 서버(새 물음을 모름): 예전 방식으로 돌아간다
    old.server = true;
    asked.length = 0;
    ok('the app opens again (with a server that does not know the new question)', await app.open());
    await openEditor();
    const plain = await until(async () => { const list = await pictures(TABLE); const a = list.find(item => item.alt === '숲'); const b = list.find(item => item.alt === '깨진 그림'); return a && b && a.state === 'plain' && a.done && a.width === 192 && b.state === 'original' ? list : null; }, 30000);
    ok('where the server does not know the new question, the small pictures are asked for directly as before, and a broken one falls back to its original', !!plain && plain.find(item => item.alt === '숲').src === small('assets/pic-a.png')
        && plain.find(item => item.alt === '깨진 그림').src === original('assets/broken.png') && (await badge()) === '', JSON.stringify((plain || []).slice(0, 3)));

    await app.browser.close();
})().catch(error => { console.error('CRASH', error); console.log('TEST CRASHED'); process.exit(1); });
