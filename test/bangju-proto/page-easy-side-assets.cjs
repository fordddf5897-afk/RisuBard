'use strict';
// 옆 창의 "이미지" 탭(g44~g46)을 실제 앱에서 본다: 캐릭터 이미지·감정 이미지·추가 에셋·켜진 모듈의 에셋이 구별되는지, 긴 이름이 잘리지 않고 서로 다른 부분이 보이는지, 대화 옆에서 바로 보이는지, 작은 그림을 받는지, 보이는 만큼만 그리는지,
// 이름으로 찾기, 크게 보기(원본, 넘기기, Esc가 그림만 닫는지), 영상·소리, 넣기·지우기로 가기, 아무것도 고쳐지지 않는지, 폰.
// 사용: node page-easy-side-assets.cjs <base> <root>   (seed2.cjs로 봇 12개를 만들어 둔 서버에서)
const { client, serverHash, hex } = require('./h.cjs');
const { pattern } = require('./pictures.cjs');
const { appPage, until, sleep } = require('./app-page.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const MANY = 150;
const FACES = ['웃음', '울음', 'arms crossed', '화남', 'surprised'];

(async () => {
    const api = await client(base).login();
    const got = await api.readDb(); const hash = serverHash(got.db);
    const bot = structuredClone(got.db.characters[0]);
    const picture = await pattern(1, 640, 480); const second = await pattern(2, 480, 640);
    await api.writeKey('assets/one.png', picture); await api.writeKey('assets/two.png', second); await api.writeKey('assets/face.png', await pattern(3, 512, 512));
    bot.additionalAssets = [['라비안 웃음', 'assets/one.png', 'png'], ['비 오는 거리', 'assets/two.png', ''], ...Array.from({ length: MANY }, (_, i) => [`Kurosaki Ichigo_${FACES[i % 5]} ${i}.png`, i % 2 ? 'assets/one.png' : 'assets/two.png', 'png']),
        ['주제곡', 'assets/song.mp3', 'mp3'], ['여는 영상', 'assets/open.mp4', 'mp4'], ['글꼴', 'assets/font.woff2', 'woff2']];
    bot.image = 'assets/face.png'; bot.emotionImages = [['기쁨', 'assets/one.png'], ['슬픔', 'assets/two.png']]; bot.modules = ['m-dress'];
    const modules = [{ id: 'm-dress', name: '옷장 모듈', description: '', assets: [['드레스', 'assets/one.png', 'png'], ['코트', 'assets/two.png', 'png'], ['옷장 여는 소리', 'assets/door.mp3', 'mp3']] },
        { id: 'm-off', name: '꺼진 모듈', description: '', assets: [['보이면 안 되는 것', 'assets/one.png', 'png']] }, { id: 'm-words', name: '글만 있는 모듈', description: '' }];
    const status = (await api.patchDb([{ op: 'replace', path: '/characters/0', value: bot }, { op: 'add', path: '/modules', value: modules }, { op: 'add', path: '/language', value: 'ko' }], hash)).status;
    const asked = [];
    const app = await appPage(base, { onRequest: (request, url) => { if (/\/api\/(asset|bangju\/cover)\//.test(url)) asked.push(url.replace(base, '')); return false; } });
    const { page, press, errors } = app;
    ok('the app opens', status === 200 && await app.open());
    const openChat = async () => { await app.openWork(bot.chaId); await sleep(600); await page.evaluate(() => [...document.querySelectorAll('[data-easy-detail] button')].find(button => button.textContent.includes('새로운 대화 시작')).click()); return until(() => page.$('[data-easy-chat] textarea.text-input-area'), 15000); };
    const openAssets = async () => { if (!(await page.$('[data-easy-side]'))) { await press('[data-easy-addons-handle]'); await until(() => page.$('[data-easy-addons]'), 8000); } await press('[data-easy-addons-tab="images"]'); return until(() => page.$('[data-easy-side-assets] [data-easy-asset] img'), 8000); };
    const names = () => page.$$eval('[data-easy-side-assets] [data-easy-asset]', list => list.map(item => item.innerText.trim()));
    const large = () => page.$eval('[data-easy-asset-large]', item => ({ at: item.getAttribute('data-easy-asset-large'), src: item.querySelector('img')?.getAttribute('src') || '', text: item.innerText.replace(/\s+/g, ' ').trim(), wide: item.getBoundingClientRect().width })).catch(() => null);

    await openChat();
    asked.length = 0;
    ok('the tab 이미지 opens in the panel, with the chat still beside it', Boolean(await openAssets()) && Boolean(await page.$('[data-easy-chat] textarea.text-input-area')) && !(await page.$('[data-easy-side-work] [data-easy-editor]')));
    // (the small pictures are asked for a moment after the list is drawn: until the first of them, and then a moment more for the rest)
    const pictures = () => asked.filter(url => url.includes(hex('assets/one.png')) || url.includes(hex('assets/two.png')));
    await until(() => pictures().length > 0);
    await sleep(1500);
    const own = pictures();
    // ---- 어디에 든 것인지 (g46)
    const placeWords = () => page.$$eval('[data-easy-assets-place]', list => list.map(item => item.textContent.trim()).join());
    const sources = () => page.$$eval('[data-easy-asset-source]', list => list.map(item => [...item.querySelectorAll('.easy-asset-tag, h3')].map(part => part.innerText).join(' ').replace(/\s+/g, ' ').trim()));
    const choosePlace = async place => { await press(`[data-easy-assets-place="${place}"]`); await sleep(400); };
    ok('the buttons tell where the pictures are kept, and how many: the character, its emotions, its assets, the module that is on', await placeWords() === `전체,캐릭터 1,감정 2,추가 에셋 ${MANY + 5},모듈 3`, await placeWords());
    ok('all of them at first: each under the name of its place', (await sources()).slice(0, 3).join() === `캐릭터 이미지 1,감정 이미지 2,추가 에셋 ${MANY + 2}` && (await names()).slice(0, 3).join() === '대표 이미지,기쁨,슬픔', `${await sources()} | ${(await names()).slice(0, 4)}`);
    await choosePlace('emotion');
    ok('감정: only the emotion pictures', (await names()).join() === '기쁨,슬픔' && (await sources()).join() === '감정 이미지 2', (await names()).join());
    await choosePlace('module');
    ok('모듈: the assets of the module that is on, under its name; the one that is off is not there', (await names()).join() === '드레스,코트' && (await sources()).join() === '모듈 옷장 모듈 2', `${await names()} | ${await sources()}`);
    await press('[data-easy-asset="module:m-dress:1"]'); await until(async () => (await large())?.src, 5000);
    ok('one of them large tells which module it is of', (await large())?.text.includes('코트') && (await large()).text.includes('모듈: 옷장 모듈') && (await large()).text.includes('2 / 2'), (await large())?.text);
    await page.keyboard.press('Escape'); await sleep(200);
    if (process.env.SHOT_ALL) { await choosePlace(''); await sleep(1500); await page.screenshot({ path: process.env.SHOT_ALL }); await choosePlace('module'); }
    // another module is turned on in the panel, for this bot: its pictures are there when the tab is opened again; off, they are gone
    const flip = async () => { await press('[data-easy-addons-tab="modules"]'); await until(() => page.$('[data-easy-module="m-off"], [data-easy-addon-key="m-off"]'), 8000); await page.$eval('[data-easy-addon-key="m-off"] [data-easy-module-bot] [role="switch"]', item => item.click()); await sleep(500); await press('[data-easy-addons-tab="images"]'); await until(() => page.$('[data-easy-side-assets] [data-easy-asset]'), 8000); await choosePlace('module'); };
    await flip();
    const on = (await sources()).join();
    await flip();
    ok('a module turned on brings its pictures, turned off it takes them away', on === '모듈 옷장 모듈 2,모듈 꺼진 모듈 1' && (await sources()).join() === '모듈 옷장 모듈 2', `${on} → ${await sources()}`);
    await press('[data-easy-asset-module-edit]');
    ok('the pencil beside a module opens that module', Boolean(await until(() => page.$('[data-easy-module-edit]'), 8000)) && (await app.text('[data-easy-module-edit-title]')).includes('옷장 모듈'));
    await press('[data-easy-panel-back]'); await sleep(400);
    await choosePlace('extra');

    const kinds = await page.$$eval('[data-easy-assets-kind]', list => list.map(item => item.textContent.trim()).join());
    ok('of the assets it counts the kinds and starts with the pictures', kinds === `그림 ${MANY + 2},영상 1,소리 1,그 밖 1`, kinds);
    const heads = await page.$$eval('[data-easy-asset-head]', list => list.map(item => item.innerText.replace(/\s+/g, ' ').trim()));
    const cells = await page.$$eval('[data-easy-side-assets] .easy-asset-name', list => list.slice(0, 12).map(item => ({ text: item.innerText.trim(), cut: item.scrollHeight > item.clientHeight + 1 || item.scrollWidth > item.clientWidth + 1 })));
    ok('names that begin alike: the beginning is written once over them, and under each picture what differs, uncut', heads[0] === `Kurosaki Ichigo ${MANY}` && cells.length === 12 && cells.every((cell, at) => cell.text === `${FACES[at % 5]} ${at}` && !cell.cut), `${heads.join()} | ${JSON.stringify(cells.slice(0, 3))}`);
    const first = (await names()).length;
    ok('only a part is drawn at first, and what is fetched is the small pictures', first > 0 && first < MANY + 2 && own.length > 0 && own.every(url => url.startsWith('/api/bangju/cover/')), `${first} / ${own.slice(0, 3).join(' ')}`);
    await page.evaluate(async () => { const box = document.querySelector('[data-easy-side-assets] .overflow-y-auto'); for (let i = 0; i < 12; i++) { box.scrollTop = box.scrollHeight; await new Promise(done => setTimeout(done, 150)); } });
    ok('the rest comes as it is scrolled, what shares no beginning last', (await names()).length === MANY + 2 && (await names()).slice(-2).join() === '라비안 웃음,비 오는 거리' && (await page.$$eval('[data-easy-asset-head]', list => list.map(item => item.innerText.replace(/\s+/g, ' ').trim()))).join() === `Kurosaki Ichigo ${MANY},그 밖 2`, `${(await names()).length} ${(await names()).slice(-2)}`);

    await page.type('[data-easy-side-assets] input', '웃음 라비안');
    await sleep(300);
    ok('it finds by the words of the name, in any order', (await names()).join() === '라비안 웃음', (await names()).join());
    await page.$eval('[data-easy-side-assets] input', box => { box.value = ''; box.dispatchEvent(new Event('input', { bubbles: true })); });
    await sleep(300);

    // ---- 크게 보기
    asked.length = 0;
    await page.$eval('[data-easy-side-assets] .overflow-y-auto', box => { box.scrollTop = 0; });
    await page.click('[data-easy-asset="extra:2"]');
    await until(async () => (await large())?.src, 5000);
    const one = await large();
    await sleep(500);
    ok('a press shows the original large over the whole screen', one?.at === 'extra:2' && one.src === `/api/asset/${hex('assets/two.png')}` && one.wide === 1280 && one.text.includes('Kurosaki Ichigo_웃음 0.png') && one.text.includes(`1 / ${MANY + 2}`), JSON.stringify(one));
    await page.keyboard.press('ArrowRight'); await sleep(300);
    const two = await large();
    await page.click('[data-easy-asset-turn="1"]'); await sleep(300);
    const three = await large();
    await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await sleep(300);
    ok('the arrow keys and the buttons turn it, and it stops at the ends', two?.at === 'extra:3' && three?.at === 'extra:4' && (await large())?.at === 'extra:2', `${two?.at} ${three?.at} ${(await large())?.at}`);
    await page.$eval('[data-easy-asset-large]', item => item.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))); await sleep(200);
    ok('at the first one there is nothing before it', (await large())?.at === 'extra:2');
    await page.keyboard.press('Escape'); await sleep(300);
    ok('Esc shuts the picture only: the panel and the chat stay', !(await large()) && Boolean(await page.$('[data-easy-side-assets]')) && Boolean(await page.$('[data-easy-chat] textarea.text-input-area')));

    // ---- 영상, 소리, 그 밖
    await press('[data-easy-assets-kind="sound"]'); await sleep(300);
    const sound = await page.$eval('[data-easy-side-assets] audio', item => item.getAttribute('preload')).catch(() => '');
    await press('[data-easy-assets-kind="video"]'); await sleep(300);
    const video = await page.$eval('[data-easy-side-assets] video', item => item.getAttribute('preload')).catch(() => '');
    await press('[data-easy-assets-kind="other"]'); await sleep(300);
    ok('sounds and videos can be played there (nothing is fetched until then), and the others are named', sound === 'none' && video === 'none' && (await names()).join() === '글꼴' && !asked.some(url => url.includes(hex('assets/song.mp3')) || url.includes(hex('assets/open.mp4'))), `${sound} ${video} ${await names()}`);

    // ---- 넣기 · 지우기, 다시 누르기, 저장 자료
    await press('[data-easy-assets-edit]'); await sleep(600);
    const editor = await page.$eval('[data-easy-side-work] [role="tab"][aria-selected="true"]', item => item.textContent.trim()).catch(() => '');
    ok('넣기 · 지우기 goes to the place where RisuBard does that', editor === '이미지 · 에셋' && await page.$eval('[data-easy-addons]', item => item.getAttribute('data-easy-addons')) === 'work' && !(await page.$('[data-easy-side-assets]')), editor);
    await sleep(2500);
    ok('looking changed nothing in the work', JSON.stringify((await (await client(base).login()).readDb()).db.characters.find(item => item.chaId === bot.chaId).additionalAssets) === JSON.stringify(bot.additionalAssets));

    // ---- 에셋이 없는 작품
    await press('[data-easy-chat] [data-easy-go-home]'); await until(() => page.$('[data-easy-home]'), 8000);
    const none = got.db.characters.find(item => item.chaId !== bot.chaId && !(item.additionalAssets || []).length);
    await app.openWork(none.chaId); await sleep(600);
    await page.evaluate(() => [...document.querySelectorAll('[data-easy-detail] button')].find(button => button.textContent.includes('새로운 대화 시작')).click());
    await until(() => page.$('[data-easy-addons-tab="images"]'), 15000); await press('[data-easy-addons-tab="images"]');
    ok('a work without any says so', Boolean(await until(async () => (await app.text('[data-easy-side-assets]')).includes('볼 이미지가 없어요'), 5000)), await app.text('[data-easy-side-assets]'));

    // ---- 만든 사람이 속을 닫아 둔 작품(RisuBard도 이 작품의 이미지 칸을 보여 주지 않는다)
    await app.shut(); await sleep(1500);
    { const c = await client(base).login(); const now = await c.readDb(); const index = now.db.characters.findIndex(item => item.chaId === bot.chaId); await c.patchDb([{ op: 'add', path: `/characters/${index}/license`, value: 'private' }], serverHash(now.db)); }
    await app.open(); await openChat(); await openAssets();
    ok('a work its maker closed: its own pictures are not shown, only the module\'s', Boolean(await page.$('[data-easy-assets-closed]')) && (await sources()).join() === '모듈 옷장 모듈 2', `${await sources()}`);
    await app.shut(); await sleep(1500);
    { const c = await client(base).login(); const now = await c.readDb(); const index = now.db.characters.findIndex(item => item.chaId === bot.chaId); await c.patchDb([{ op: 'replace', path: `/characters/${index}/license`, value: '' }], serverHash(now.db)); }

    // ---- 폰
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await app.open(); await openChat(); await sleep(600);
    ok('on a phone it opens in the panel too', Boolean(await openAssets()));
    if (process.env.SHOT_PHONE) { await sleep(1200); await page.screenshot({ path: process.env.SHOT_PHONE }); }
    await choosePlace('extra');
    const fits = await page.evaluate(() => { const panel = document.querySelector('[data-easy-side] nav').getBoundingClientRect(); return [...document.querySelectorAll('[data-easy-addons-tab], [data-easy-assets-edit], [data-easy-asset]')].every(item => { const at = item.getBoundingClientRect(); return at.left >= panel.left - 1 && at.right <= panel.right + 1; }); });
    await page.click('[data-easy-asset="extra:3"]'); await until(async () => (await large())?.src, 5000);
    const phone = await large();
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    await page.click('[data-easy-asset-close]'); await sleep(300);
    ok('everything fits its width, and a picture opens over the screen and shuts', fits && phone?.wide === 390 && phone.at === 'extra:3' && !(await large()) && Boolean(await page.$('[data-easy-side-assets]')), JSON.stringify({ fits, phone }));
    ok('no page errors', errors.length === 0, errors.join(' | '));
    await app.browser.close();
})().catch(error => { console.error('CRASHED', error); process.exit(1); });
