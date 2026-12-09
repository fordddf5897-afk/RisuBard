'use strict';
// 에셋 미리보기의 작은 그림 — 실제 브라우저와 실제 앱(dist를 먼저 지어 둬야 한다).
//   · 모듈 편집 화면의 그림 탭(미리보기를 켠 상태): 줄마다의 작은 칸이 원본이 아니라 서버가 줄인 작은 그림(256)을 받는지,
//     미리 보는 동안 원본은 한 장도 받지 않는지
//   · 줄일 수 없는 그림(깨진 파일)은 원본 주소로 돌아가는지(한 번만)
//   · 그림 뷰어: 격자는 작은 그림, 눌러서 크게 볼 때는 원본을 받는지
// 대화 본문 안의 그림은 여기서 다루지 않는다(원본 그대로다).
// 사용: node page-asset-preview.cjs <base> <root>   (서버는 seed2 자료 12개)
const path = require('node:path');
const puppeteer = require('puppeteer-core');
const { client, serverHash, hex } = require('./h.cjs');
const Vips = require(path.join(__dirname, '../../node_modules/wasm-vips'));
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(check, ms = 20000) { const end = Date.now() + ms; for (;;) { const value = await check(); if (value) return value; if (Date.now() > end) return value; await sleep(200); } }

(async () => {
    const vips = await Vips();
    const picture = (width, height) => { const image = vips.Image.gaussnoise(width, height, { mean: 128, sigma: 60 }).cast('uchar'); try { return Buffer.from(image.writeToBuffer('.png')); } finally { image.delete(); } };
    const api = await client(base).login();
    const read = await api.readDb();
    const wrote = [await api.writeKey('assets/pic-a.png', picture(600, 800)), await api.writeKey('assets/pic-b.png', picture(1000, 500)),
        await api.writeKey('assets/broken.png', Buffer.from('89504e470d0a1a0a' + '00'.repeat(64), 'hex'))];
    const module = { name: '그림 묶음', id: 'm-pics', description: '', lorebook: [], regex: [], trigger: [], assets: [['숲', 'assets/pic-a.png', 'png'], ['들', 'assets/pic-b.png', 'png'], ['깨진 그림', 'assets/broken.png', 'png']] };
    const patched = await api.patchDb([{ op: 'add', path: '/modules', value: [module] }, { op: 'add', path: '/useAdditionalAssetsPreview', value: true }], serverHash(read.db));
    ok('a module with two real pictures and one broken file is put in, with the app\'s "preview of assets" setting on', patched.status === 200 && wrote.every(status => status === 200), `${patched.status} ${wrote.join()}`);

    const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
    page.on('dialog', dialog => dialog.accept().catch(() => {}));
    // every picture the browser asks the server for, in order
    const asked = [];
    page.on('request', request => { const url = request.url().replace(base, ''); if (url.startsWith('/api/asset/') || url.startsWith('/api/bangju/cover/')) asked.push(url); });
    await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
    await page.goto(`${base}/?easy`, { waitUntil: 'domcontentloaded' });
    const opened = await until(async () => {
        if (await page.$('[data-easy-home]')) return true;
        if (await page.$('#alert-input')) { await page.type('#alert-input', 'test1234'); await page.keyboard.press('Enter'); await sleep(600); }
        return false;
    }, 90000);
    ok('the app opens in easy mode', opened);
    await sleep(800);
    const press = selector => page.$eval(selector, item => item.click());
    const original = name => `/api/asset/${hex(name)}`;
    const small = name => `/api/bangju/cover/${hex(name)}?side=256`;
    const pictures = selector => page.$$eval(selector, list => list.map(img => ({ alt: img.alt, src: img.currentSrc.replace(location.origin, ''), width: img.naturalWidth, height: img.naturalHeight, done: img.complete })));

    // --- 모듈 편집 화면의 그림 탭
    await press('[data-easy-addons-handle]');
    await until(() => page.$('[data-easy-module="m-pics"]'), 8000);
    await press('[data-easy-module="m-pics"] [data-easy-module-open]');
    await sleep(250);
    await press('[data-easy-module-edit-open]');
    await until(() => page.$('[data-easy-module-edit]'), 8000);
    await sleep(300);
    asked.length = 0;
    // the fifth tab of the app's editor: the pictures ("Additional Assets" / "추가 에셋")
    const tabbed = await page.evaluate(() => { const tab = [...document.querySelectorAll('[data-easy-module-edit] button')].find(button => /additional assets|추가 에셋/i.test(button.textContent)); if (tab) tab.click(); return Boolean(tab); });
    const rows = await until(async () => { const list = await pictures('[data-easy-module-edit] table img'); return list.length === 3 && list.every(item => item.done) && list.find(item => item.alt === '깨진 그림').src === original('assets/broken.png') ? list : null; }, 20000);
    const row = alt => (rows || []).find(item => item.alt === alt) || {};
    ok('the picture tab of the module editor shows the small version of each picture (256 on its long side), not the original', tabbed && !!rows
        && row('숲').src === small('assets/pic-a.png') && row('숲').width === 192 && row('숲').height === 256 && row('들').src === small('assets/pic-b.png') && row('들').width === 256 && row('들').height === 128,
        JSON.stringify(rows));
    ok('a picture the server cannot make small falls back to its original address, once', row('깨진 그림').src === original('assets/broken.png')
        && asked.filter(url => url === small('assets/broken.png')).length === 1 && asked.filter(url => url === original('assets/broken.png')).length === 1, JSON.stringify(asked));
    ok('while previewing, no original of a picture that has a small version is fetched', !asked.includes(original('assets/pic-a.png')) && !asked.includes(original('assets/pic-b.png')), JSON.stringify(asked));

    // --- 그림 뷰어: 격자는 작은 그림, 크게 볼 때는 원본
    asked.length = 0;
    const viewer = await page.evaluate(() => { const button = [...document.querySelectorAll('[data-easy-module-edit] button')].find(item => /asset viewer|에셋 뷰어|뷰어/i.test(item.textContent)); if (button) button.click(); return Boolean(button); });
    const grid = await until(async () => { const list = await pictures('.fixed.inset-0.z-50 .grid button img'); return list.length === 3 && list.filter(item => item.alt !== '깨진 그림').every(item => item.done && item.width > 0) ? list : null; }, 20000);
    const cell = alt => (grid || []).find(item => item.alt === alt) || {};
    ok('the picture viewer\'s grid shows the small versions too', viewer && !!grid && cell('숲').src === small('assets/pic-a.png') && cell('숲').width === 192 && cell('들').src === small('assets/pic-b.png')
        && !asked.includes(original('assets/pic-a.png')) && !asked.includes(original('assets/pic-b.png')), JSON.stringify(grid));
    await page.evaluate(() => [...document.querySelectorAll('.fixed.inset-0.z-50 .grid button')].find(button => button.querySelector('img[alt="숲"]')).click());
    const big = await until(async () => { const list = await pictures('.asset-zoom-track img'); const shown = list.find(item => item.alt === '숲'); return shown && shown.done && shown.width > 0 ? shown : null; }, 20000);
    ok('pressing a picture shows it large from the original (the full size), and only now is the original fetched', !!big && big.src === original('assets/pic-a.png') && big.width === 600 && big.height === 800
        && asked.includes(original('assets/pic-a.png')), JSON.stringify(big));
    ok('no script errors', errors.length === 0, errors.join(' | '));
    const after = await api.readDb();
    ok('looking at pictures changed nothing in the module', JSON.stringify(after.db.modules.find(item => item.id === 'm-pics').assets) === JSON.stringify(module.assets));

    await browser.close();
})().catch(error => { console.error('CRASH', error); process.exit(1); });
