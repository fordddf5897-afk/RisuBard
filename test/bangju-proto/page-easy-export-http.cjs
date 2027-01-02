'use strict';
// 카드 내보내기 — "보안 연결이 아닌 주소"에서. 실제 브라우저와 실제 앱(dist를 먼저 지어 둬야 한다).
//
// 2026-12-18 사용자의 복사본에서 난 일: 작품 화면의 카드 내보내기로 CHARX를 고르면 "Loading... (Adding Assets) 0%"에서
// 30분을 서 있고 파일이 생기지 않았다(JSON은 받아졌다). NAS를 http://(숫자 주소)로 쓰고 있었다.
// 까닭: RisuBard는 CHARX·PNG를 StreamSaver라는 부품으로 내려보내는데, 이 부품은 남의 사이트의 도우미 페이지를 거치고,
// 주소가 https가 아니면 그 페이지를 팝업 창으로 띄워야 한다. 다른 시험은 모두 http://127.0.0.1(브라우저가 "보안 연결"로
// 쳐 주는 주소)에서 돌아서 이 일을 볼 수 없었다.
//
// 이 시험은 브라우저에게 "nas.test는 이 컴퓨터다"라고만 알려 주고 앱을 http://nas.test:<포트>로 연다. 서버는 그대로이고
// 브라우저만 그 주소를 "보안 연결 아님"으로 본다 — 사용자의 NAS와 같은 조건이다.
//   · 그 조건이 정말 만들어졌는지(isSecureContext가 false, 서비스 워커 없음: 사용자의 복사본에서 읽은 값과 같다)
//   · CHARX · CHARX-JPEG · PNG · 옛 V2 PNG · JSON이 모두 파일로 나오는지, 그림(에셋)이 그 안에 들어 있는지
//   · 그러는 동안 팝업 창을 하나도 열지 않고, 바깥 사이트(StreamSaver의 도우미 페이지)에 아무것도 청하지 않는지
//   · 진행을 알리는 줄과 끝난 뒤의 줄, 작품이 그대로인지
//   · 고르는 상자의 글이 좁은 화면에서도 삐져나오지 않는지(옆으로 밀리는 막대가 없는지)
//   · (g36) JSON: 버튼 밑의 크기 안내, 서버가 알려 주는 에셋 크기, "JSON · 에셋 빼고"의 파일, 에셋이 너무 큰 작품은 만들기 전에 막기,
//     그림 압축으로 줄 수도 있는 작품은 막지 않기, 글이 너무 길어져 실패하면 영어 오류 창 대신 우리말 안내
//     (큰 봇은 시험에서 만들 수 없어 서버의 크기 답과 브라우저의 실패를 바꿔치기해서 본다)
// 사용: node page-easy-export-http.cjs <base> <root>   (seed2 자료 12개)
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { client, serverHash } = require('./h.cjs');
const { appPage, until, sleep } = require('./app-page.cjs');
const Vips = require(path.join(__dirname, '../../node_modules/wasm-vips'));
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };

(async () => {
    const vips = await Vips();
    const picture = (width, height) => { const image = vips.Image.gaussnoise(width, height, { mean: 128, sigma: 60 }).cast('uchar'); try { return Buffer.from(image.writeToBuffer('.png')); } finally { image.delete(); } };
    const api = await client(base).login();
    const read = await api.readDb();
    const at = read.db.characters.findIndex(c => c.name === 'Bot 0001');
    const chaId = read.db.characters[at].chaId;
    // a bot with a cover and several pictures (assets), so that the export has things to pack
    const pictures = { cover: picture(300, 400), smile: picture(240, 240), forest: picture(500, 300), night: picture(320, 200) };
    const wrote = [await api.writeKey('assets/export-cover.png', pictures.cover), await api.writeKey('assets/export-smile.png', pictures.smile),
        await api.writeKey('assets/export-forest.png', pictures.forest), await api.writeKey('assets/export-night.png', pictures.night)];
    const assetBytes = Object.values(pictures).reduce((sum, buffer) => sum + buffer.length, 0);
    // the way 방주 writes a size (cardExport.ts, exportSize)
    const sizeWords = bytes => (bytes < 1024 * 1024 ? `${Math.max(0.1, bytes / 1024).toFixed(1)}KB` : bytes < 1024 * 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)}MB` : `${(bytes / 1024 / 1024 / 1024).toFixed(2)}GB`);
    const hex = words => Buffer.from(words, 'utf8').toString('hex');
    const patched = await api.patchDb([
        { op: 'add', path: `/characters/${at}/image`, value: 'assets/export-cover.png' },
        { op: 'add', path: `/characters/${at}/desc`, value: '숲에 사는 봇의 설명' },
        { op: 'add', path: `/characters/${at}/additionalAssets`, value: [['smile', 'assets/export-smile.png', 'png'], ['forest', 'assets/export-forest.png', 'png'], ['night', 'assets/export-night.png', 'png']] },
    ], serverHash(read.db));
    ok('a bot with a cover and three pictures is prepared', patched.status === 200 && wrote.every(status => status === 200), `${patched.status} ${wrote.join()}`);
    const db = async () => (await api.readDb()).db;
    const botNow = async () => { const bot = (await db()).characters.find(c => c.chaId === chaId); return JSON.stringify({ ...bot, chats: (bot.chats || []).length }); };

    const seeded = await botNow();

    // the same server, opened under a name the browser does not take for a secure address
    const port = new URL(base).port;
    const outside = [];
    // (g36) what the server is made to answer about the size of the assets: null = its own answer, { bytes, byExt } = that answer, 'none' = no answer (an older server)
    let fakeAssetBytes = null;
    let sizeAsked = 0;
    const app = await appPage(`http://nas.test:${port}`, {
        chromeArgs: ['--host-resolver-rules=MAP nas.test 127.0.0.1'],
        onRequest: (request, url) => {
            if (/\/api\/bangju\/asset-bytes$/.test(url)) {
                sizeAsked += 1;
                if (fakeAssetBytes === 'none') { request.respond({ status: 404, contentType: 'application/json', body: '{}' }).catch(() => {}); return true; }
                if (fakeAssetBytes !== null) { request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ known: 4, asked: 4, ...fakeAssetBytes }) }).catch(() => {}); return true; }
                return false;
            }
            if (/^https?:\/\/(127\.0\.0\.1|nas\.test)(:\d+)?\//.test(url) || /^(data|blob|about):/.test(url)) return false;
            // anything else would leave this machine: it is written down and refused (the test never touches the internet)
            outside.push(url.slice(0, 120));
            request.abort().catch(() => {});
            return true;
        },
    });
    const { page, press, text } = app;
    const opened = await app.open();
    const where = opened ? await page.evaluate(() => ({ origin: location.origin, secure: window.isSecureContext, worker: 'serviceWorker' in navigator })) : null;
    ok('the app opens under an address the browser does not treat as a secure connection — the condition of a NAS used by its http:// address', opened && where.origin === `http://nas.test:${port}` && where.secure === false && where.worker === false, JSON.stringify(where));
    if (!opened) { await app.browser.close(); return; }

    const downloads = fs.mkdtempSync(path.join(os.tmpdir(), 'bangju-export-http-'));
    const session = await page.createCDPSession();
    await session.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads }).catch(() => session.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads }));
    // every window the page tries to open is written down
    await page.evaluate(() => { window.__opened = []; const real = window.open; window.open = (...args) => { window.__opened.push(String(args[0])); return real.apply(window, args); }; });
    const popups = [];
    app.browser.on('targetcreated', target => { if (target.type() === 'page') popups.push(target.url()); });
    const outsideBefore = outside.length;

    await app.openWork(chaId);
    // (the app fills in missing fields of a bot when it opens; "before" is taken once that has been saved and is still.
    //  A busy computer saves late: first the save itself is waited for, and only then is it looked at whether it is still)
    let before = await until(async () => { const now = await botNow(); return now !== seeded ? now : ''; }, 45000) || await botNow();
    for (let round = 0, still = 0; round < 20 && still < 2; round += 1) { await sleep(1500); const now = await botNow(); still = now === before ? still + 1 : 0; before = now; }
    await press('[data-easy-work-export]');
    await until(() => page.$('[data-easy-work-export-box]'), 6000);
    const box = await page.evaluate(() => {
        const root = document.querySelector('[data-easy-work-export-box]');
        return { asks: root.querySelector('[data-easy-work-export-asks]').textContent.trim(), kinds: [...root.querySelectorAll('[data-easy-work-export-kind]')].map(item => `${item.dataset.easyWorkExportKind}=${item.querySelector('span').textContent.trim()}`).join(' | ') };
    });
    ok('"카드 내보내기" opens a box on the work\'s page: it says that the work is not changed, advises CHARX for a bot with pictures, and lists the kinds by short names', box.asks === '어떤 파일로 내보낼지 골라 주세요. 작품은 바뀌지 않습니다. 이 작품은 그림 같은 에셋을 여러 개 씁니다. 다 담으려면 CHARX가 좋습니다.'
        && box.kinds === 'charx=CHARX (권장) | charx-jpeg=CHARX-JPEG | png=PNG 카드 | json=JSON | json-lean=JSON · 에셋 빼고 | png-v2=PNG 카드 · 옛 V2 형식', JSON.stringify(box));
    // (g36) the size of the bot's assets is asked of the server when the box opens (sizes only), and the JSON choice says how big its file will get
    const jsonSays = await until(() => text('[data-easy-work-export-json-says]'), 8000);
    ok('(g36) the JSON choice says how big the file can get: the bot\'s four stored pictures, as the server measures them, turned into text (at most that: the app\'s image compression is on, as it is unless turned off, and makes png pictures smaller on the way in)', jsonSays === `이 작품의 에셋 4개(${sizeWords(assetBytes)})가 글자로 바뀌어 들어가 파일은 많아야 약 ${sizeWords(Math.round(assetBytes * 4 / 3))}입니다(앱의 그림 압축이 켜져 있어 더 작아질 수 있습니다).`
        && (await page.$eval('[data-easy-work-export-kind="json"]', item => item.disabled)) === false && sizeAsked === 1, `${jsonSays} / asked ${sizeAsked} / ${assetBytes}`);
    const measured = await page.evaluate(async keys => { const response = await fetch('/api/bangju/asset-bytes', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keys }) }); return { status: response.status, body: await response.json() }; },
        [hex('assets/export-cover.png'), hex('assets/export-smile.png'), hex('assets/export-forest.png'), hex('assets/export-night.png'), hex('assets/not-there.png'), hex('database/database.bin'), hex('assets/export-smile.png').toUpperCase()]);
    const refused = await page.evaluate(async () => {
        const ask = async body => (await fetch('/api/bangju/asset-bytes', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).status;
        return [await ask({}), await ask({ keys: 'x' }), await ask({ keys: ['zz'] }), await ask({ keys: [5] }), await ask({ keys: Array.from({ length: 601 }, () => '61') })].join();
    });
    const stranger = await fetch(`${base}/api/bangju/asset-bytes`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keys: [hex('assets/export-cover.png')] }) });
    ok('(g36) the server\'s answer is the sum of the sizes of the stored assets asked about, each once, and the sums by kind of file — a file that is not there counts nothing, and neither does anything that is not an asset (the data file); malformed questions and a stranger are refused',
        measured.status === 200 && measured.body.bytes === assetBytes && measured.body.known === 4 && measured.body.asked === 6 && JSON.stringify(measured.body.byExt) === JSON.stringify({ png: assetBytes }) && refused === '400,400,400,400,400' && stranger.status >= 400 && stranger.status < 500,
        `${JSON.stringify(measured)} / ${refused} / stranger ${stranger.status}`);

    // nothing runs out of the box, on a wide screen and on a phone's width (2026-12-18: the lines ran out of the choosing window)
    const fits = () => page.evaluate(() => {
        const root = document.querySelector('[data-easy-work-export-box]');
        const wide = element => element.scrollWidth > element.clientWidth + 1;
        return { box: wide(root), lines: [...root.querySelectorAll('button, p, span')].filter(wide).length, page: document.documentElement.scrollWidth > window.innerWidth + 1, width: Math.round(root.getBoundingClientRect().width) };
    });
    const fitsWide = await fits();
    await page.setViewport({ width: 360, height: 740, deviceScaleFactor: 1 });
    await sleep(400);
    const fitsNarrow = await fits();
    await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
    await sleep(400);
    ok('no line runs out of the box and nothing scrolls sideways, on a wide screen and at a phone\'s width', !fitsWide.box && fitsWide.lines === 0 && !fitsWide.page && !fitsNarrow.box && fitsNarrow.lines === 0 && !fitsNarrow.page && fitsNarrow.width <= 360,
        `${JSON.stringify(fitsWide)} / ${JSON.stringify(fitsNarrow)}`);

    const files = () => fs.readdirSync(downloads).filter(name => !name.endsWith('.crdownload'));
    const fileOf = name => until(() => (files().includes(name) && fs.statSync(path.join(downloads, name)).size > 0 ? fs.readFileSync(path.join(downloads, name)) : null), 60000);
    const line = () => text('[data-easy-work-export-line]');
    const idle = () => until(async () => (await page.$$eval('[data-easy-work-export-kind]', list => list.every(item => !item.disabled))), 60000);

    // CHARX: the kind that stood at 0% for half an hour
    const seen = [];
    const watch = setInterval(() => { line().then(words => { if (words && seen[seen.length - 1] !== words) seen.push(words); }).catch(() => {}); }, 50);
    await press('[data-easy-work-export-kind="charx"]');
    const charx = await fileOf('Bot 0001.charx');
    await idle();
    clearInterval(watch);
    const charxText = charx ? charx.toString('latin1') : '';
    ok('CHARX comes out as a file — a zip named after the bot with the card, the module and the three pictures in it', Boolean(charx) && charx.subarray(0, 2).toString() === 'PK'
        && ['card.json', 'module.risum', 'smile.png', 'forest.png', 'night.png'].every(name => charxText.includes(name)), `${charx ? charx.length : 'no file'} / ${files().join(',')}`);
    const doneLine = await line();
    ok('while it is made a line tells the step, and afterwards which file was handed to the browser and how big it is', seen.some(words => words.startsWith('카드 파일을 만드는 중입니다 · '))
        && /^"Bot 0001\.charx" \(\d+(\.\d+)?(KB|MB)\)을\(를\) 브라우저에 넘겼습니다\. 브라우저의 다운로드 폴더에 있습니다\.$/.test(doneLine), `${seen.slice(0, 4).join(' → ')} … ${doneLine}`);

    await press('[data-easy-work-export-kind="charx-jpeg"]');
    const jpeg = await fileOf('Bot 0001 charx.jpeg');
    await idle();
    ok('CHARX-JPEG comes out as "<name> charx.jpeg" with the zip inside', Boolean(jpeg) && jpeg.toString('latin1').includes('card.json') && jpeg.toString('latin1').includes('forest.png'), `${jpeg ? jpeg.length : 'no file'}`);

    await press('[data-easy-work-export-kind="png"]');
    const png = await fileOf('Bot 0001.png');
    await idle();
    ok('the PNG card comes out as a picture file that carries the card', Boolean(png) && png.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' && png.toString('latin1').includes('ccv3'), `${png ? png.length : 'no file'}`);
    fs.renameSync(path.join(downloads, 'Bot 0001.png'), path.join(downloads, 'v3.png'));

    await press('[data-easy-work-export-kind="png-v2"]');
    const v2 = await fileOf('Bot 0001.png');
    await idle();
    ok('the old V2 PNG card comes out as well', Boolean(v2) && v2.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' && v2.toString('latin1').includes('chara'), `${v2 ? v2.length : 'no file'}`);

    await press('[data-easy-work-export-kind="json"]');
    const jsonName = await until(() => files().find(name => name.endsWith('.json')) || '', 30000);
    await idle();
    let card = null;
    try { card = JSON.parse(fs.readFileSync(path.join(downloads, jsonName), 'utf8')); } catch { /* told below */ }
    ok('JSON comes out as before (the app hands that one over itself)', Boolean(card) && card.data?.name === 'Bot 0001' && card.data?.description === '숲에 사는 봇의 설명' && (await line()).startsWith('JSON 파일을 브라우저에 넘겼습니다'), `${jsonName} / ${await line()}`);
    const embedded = list => (list || []).filter(asset => typeof asset.uri === 'string' && asset.uri.startsWith('data:')).map(asset => asset.name).join();
    const wholeSize = card ? fs.statSync(path.join(downloads, jsonName)).size : 0;
    ok('the whole JSON carries the cover and the three pictures as text inside it', Boolean(card) && (card.data.assets || []).length === 4 && embedded(card.data.assets).split(',').length === 4 && ['smile', 'forest', 'night'].every(name => embedded(card.data.assets).includes(name))
        && wholeSize > 50000, `${embedded(card && card.data.assets)} / ${wholeSize} bytes`);

    // (g36) "JSON · 에셋 빼고": the text of the bot and its cover; the extra pictures are left out. The bot itself keeps them.
    fs.renameSync(path.join(downloads, jsonName), path.join(downloads, 'whole.json.kept'));
    await press('[data-easy-work-export-kind="json-lean"]');
    const leanName = await until(() => files().find(name => name.endsWith('.json')) || '', 30000);
    await idle();
    let lean = null;
    try { lean = JSON.parse(fs.readFileSync(path.join(downloads, leanName), 'utf8')); } catch { /* told below */ }
    const leanSize = lean ? fs.statSync(path.join(downloads, leanName)).size : 0;
    ok('(g36) "JSON · 에셋 빼고" comes out as a JSON card with the bot\'s text and its cover, without the three extra pictures — a much smaller file', Boolean(lean) && lean.spec === 'chara_card_v3' && lean.data?.name === 'Bot 0001' && lean.data?.description === '숲에 사는 봇의 설명'
        && JSON.stringify(lean.data.first_mes) === JSON.stringify(card.data.first_mes) && (lean.data.assets || []).length === 1 && embedded(lean.data.assets) !== '' && !['smile', 'forest', 'night'].some(name => embedded(lean.data.assets).includes(name))
        && leanSize > 1000 && leanSize < wholeSize / 2 && (await line()).startsWith('JSON 파일을 브라우저에 넘겼습니다'), `${leanName} / assets ${JSON.stringify((lean && lean.data.assets || []).map(asset => [asset.type, asset.name]))} / ${leanSize} vs ${wholeSize} / ${await line()}`);
    fs.renameSync(path.join(downloads, leanName), path.join(downloads, 'lean.json.kept'));

    await sleep(1500);
    const openedWindows = await page.evaluate(() => window.__opened);
    const frames = await page.evaluate(() => [...document.querySelectorAll('iframe')].map(frame => frame.src).filter(Boolean));
    ok('for all of this no window was opened and nothing was asked of an outside site (the helper page of the download part is not used)', openedWindows.length === 0 && popups.length === 0
        && outside.slice(outsideBefore).length === 0 && !frames.some(src => /jimmywarting|streamsaver/i.test(src)), `opened ${JSON.stringify(openedWindows)} / popups ${JSON.stringify(popups)} / outside ${JSON.stringify(outside.slice(outsideBefore))} / frames ${JSON.stringify(frames)}`);
    const after = await botNow();
    const changed = (() => { const a = JSON.parse(before); const b = JSON.parse(after); return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(key => JSON.stringify(a[key]) !== JSON.stringify(b[key])).map(key => `${key}: ${JSON.stringify(a[key])?.slice(0, 80)} → ${JSON.stringify(b[key])?.slice(0, 80)}`); })();
    ok('the bot itself is not changed by exporting', after === before, changed.join(' ; '));

    await press('[data-easy-work-export-close]');
    await sleep(300);
    ok('"닫기" closes the box', !(await page.$('[data-easy-work-export-box]')) && (await page.$eval('[data-easy-work-export]', item => item.getAttribute('aria-expanded'))) === 'false');

    // (g36) assets too big for one JSON text. 2026-12-19, the user's own app: after reading every asset the export ended in
    // "RangeError: Invalid string length" (a browser cannot make a text that long). Such a bot cannot be made here, so the server's
    // answer about the size is replaced: the bot is said to have 400MB of assets of a kind the app's image compression leaves as they are (webp).
    fakeAssetBytes = { bytes: 400 * 1024 * 1024, byExt: { webp: 400 * 1024 * 1024 } };
    const askedBefore = sizeAsked;
    await press('[data-easy-work-export]');
    await until(() => page.$('[data-easy-work-export-box]'), 6000);
    const tooBig = await until(async () => { const words = await text('[data-easy-work-export-json-says]'); return words.includes('만들 수 없습니다') ? words : ''; }, 8000);
    const state = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-easy-work-export-kind]')].map(item => [item.dataset.easyWorkExportKind, item.disabled])));
    const red = await page.$eval('[data-easy-work-export-json-says]', item => item.className.includes('text-draculared'));
    await press('[data-easy-work-export-kind="json"]');
    await sleep(1500);
    ok('(g36) a bot whose assets are certain to be too big for one JSON text: the size is asked again when the box opens, the JSON choice is off before anything is read and says why and what to use instead; the other kinds stay on', sizeAsked === askedBefore + 1
        && tooBig === '이 작품은 에셋이 400.0MB라서 JSON 한 파일로는 만들 수 없습니다(브라우저가 만들 수 있는 글의 길이를 넘습니다). CHARX로 내보내거나 "JSON · 에셋 빼고"를 쓰세요.' && red
        && JSON.stringify(state) === JSON.stringify({ charx: false, 'charx-jpeg': false, png: false, json: true, 'json-lean': false, 'png-v2': false }) && !files().some(name => name.endsWith('.json')) && !(await line()),
        `${tooBig} / ${JSON.stringify(state)} / ${files().join(',')} / ${await line()}`);
    await press('[data-easy-work-export-kind="json-lean"]');
    const leanAgain = await until(() => files().find(name => name.endsWith('.json')) || '', 30000);
    await idle();
    ok('(g36) for such a bot "JSON · 에셋 빼고" still works', Boolean(leanAgain) && (await line()).startsWith('JSON 파일을 브라우저에 넘겼습니다'), `${leanAgain} / ${await line()}`);
    if (leanAgain) fs.renameSync(path.join(downloads, leanAgain), path.join(downloads, 'lean2.json.kept'));
    await press('[data-easy-work-export-close]');
    await sleep(300);

    // (g36) the same 400MB, but of pictures that the app's image compression will make smaller (png): how small cannot be known
    // beforehand, so JSON is not refused; it says that it may not work and that CHARX is the sure way.
    fakeAssetBytes = { bytes: 400 * 1024 * 1024, byExt: { png: 400 * 1024 * 1024 } };
    await press('[data-easy-work-export]');
    await until(() => page.$('[data-easy-work-export-box]'), 6000);
    const maybe = await until(() => text('[data-easy-work-export-json-says]'), 8000);
    ok('(g36) big, but of a kind that gets smaller on the way in: JSON is not refused, and it says that only trying will tell and that CHARX is the sure way', maybe === '이 작품의 에셋 4개(400.0MB)가 글자로 바뀌어 들어갑니다. 앱의 그림 압축이 켜져 있어 얼마나 줄지는 만들어 봐야 압니다. 줄어든 뒤에도 너무 크면 만들지 못하고, 그때는 이유를 알려 드립니다. 확실한 것은 CHARX입니다.'
        && (await page.$eval('[data-easy-work-export-kind="json"]', item => item.disabled)) === false && !(await page.$eval('[data-easy-work-export-json-says]', item => item.className.includes('text-draculared'))), maybe);
    await press('[data-easy-work-export-close]');
    await sleep(300);

    // (g36) the size cannot be told (an older server): nothing is refused beforehand. If the text then gets too long, the browser's
    // failure is said in plain words in the box, and the app's own error window (a stack trace) is not left standing.
    fakeAssetBytes = 'none';
    await press('[data-easy-work-export]');
    await until(() => page.$('[data-easy-work-export-box]'), 6000);
    await sleep(1200);
    const unknownSize = { says: await text('[data-easy-work-export-json-says]'), off: await page.$eval('[data-easy-work-export-kind="json"]', item => item.disabled) };
    // the browser's own failure, at the place it happened for the user: making the card's text
    await page.evaluate(() => { const real = JSON.stringify; window.__realStringify = real; JSON.stringify = function (value, ...rest) { if (value && value.spec === 'chara_card_v3' && rest.length) throw new RangeError('Invalid string length'); return real.call(this, value, ...rest); }; });
    await press('[data-easy-work-export-kind="json"]');
    const failedLine = await until(async () => { const words = await line(); return words.startsWith('카드를 내보내지 못했습니다') ? words : ''; }, 30000);
    await idle();
    await sleep(800);
    await page.evaluate(() => { JSON.stringify = window.__realStringify; });
    const windowLeft = await page.evaluate(() => [...document.querySelectorAll('[role="alertdialog"], [role="dialog"]')].map(box => box.innerText.trim().slice(0, 80)).filter(words => /Invalid string length|RangeError/.test(words)));
    ok('(g36) when the size is not known nothing is refused beforehand; if the text then gets too long, the box says so in plain words with the two ways out, and no error window with a stack trace is left on the screen', unknownSize.says === '' && unknownSize.off === false
        && failedLine === '카드를 내보내지 못했습니다: 에셋이 너무 커서 JSON 한 파일로는 만들 수 없습니다(브라우저가 만들 수 있는 글의 길이를 넘었습니다). CHARX로 내보내거나 "JSON · 에셋 빼고"를 쓰세요. 작품은 그대로입니다.'
        && windowLeft.length === 0 && !files().some(name => name.endsWith('.json')), `${JSON.stringify(unknownSize)} / ${failedLine} / ${JSON.stringify(windowLeft)} / ${files().join(',')}`);
    fakeAssetBytes = null;
    ok('(g36) the bot is still as it was after all of that', (await botNow()) === before);
    await press('[data-easy-work-export-close]');
    await sleep(300);
    ok('no script errors', app.errors.length === 0, app.errors.join(' | '));
    await app.browser.close();
})().catch(error => { console.error('TEST CRASHED', error); process.exit(1); });
