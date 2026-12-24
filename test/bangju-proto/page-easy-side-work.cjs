'use strict';
// 간편 모드의 옆 창 "작품" 탭과 크기 조절(g42)을 실제 앱에서 본다: 갤러리·배경음악·독자 게시판을 켜고 끄기, 작품 설정의 탭들을 대화 옆에서
// 열고 고치기, 경계를 끌어 크기 바꾸기(기억, 되돌리기, 한계), 폰, 플러그인이 모델을 늦게 알렸을 때의 모델 이름.
// 사용: node page-easy-side-work.cjs <base> <root>   (seed2.cjs로 봇 12개를 만들어 둔 서버에서)
const { client, serverHash } = require('./h.cjs');
const { appPage, until, sleep } = require('./app-page.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const plugin = late => ({
    name: 'pm', displayName: '가짜 PM', arguments: {}, realArg: {}, version: '3.0', customLink: [], argMeta: {}, enabled: true, versionOfPlugin: '1.0.0', updateURL: '',
    script: `//@name pm\n//@display-name 가짜 PM\n//@api 3.0\n//@version 1.0.0\n(async () => { await new Promise(done => setTimeout(done, ${late})); for (const name of ['main', 'sub']) await risuai.addProvider('[PM] ' + name, async () => ({ success: true, content: 'x' })) })();\n`,
});

(async () => {
    const readDb = async () => (await (await client(base).login()).readDb()).db;
    const patch = async ops => { const api = await client(base).login(); return (await api.patchDb(ops, serverHash((await api.readDb()).db))).status; };
    const status = await patch([{ op: 'add', path: '/plugins', value: [plugin(14000)] }, { op: 'add', path: '/language', value: 'ko' }, { op: 'add', path: '/aiModel', value: 'pluginmodel:::[PM] main' }, { op: 'add', path: '/subModel', value: 'pluginmodel:::[PM] sub' }]);
    const app = await appPage(base);
    const { page, press, text, errors } = app;
    ok('the app opens in easy mode', status === 200 && await app.open());
    const work = await page.$eval('[data-easy-work-card]', item => item.getAttribute('data-easy-work-card'));
    const chatOpen = () => until(() => page.$('[data-easy-chat] textarea.text-input-area'), 15000);
    const newChat = async () => { await sleep(600); await page.evaluate(() => [...document.querySelectorAll('[data-easy-detail] button')].find(button => button.textContent.includes('새로운 대화 시작')).click()); return chatOpen(); };
    const tabNow = () => page.$eval('[data-easy-addons]', item => item.getAttribute('data-easy-addons')).catch(() => '');
    const openTab = async tab => { if (!(await page.$('[data-easy-side]'))) { await press('[data-easy-addons-handle]'); await until(() => page.$('[data-easy-addons]'), 8000); } await press(`[data-easy-addons-tab="${tab}"]`); return until(async () => await tabNow() === tab, 8000); };
    const box = selector => page.$eval(selector, item => { const at = item.getBoundingClientRect(); return { left: Math.round(at.left), right: Math.round(at.right), width: Math.round(at.width) }; }).catch(() => null);
    const errorsNow = () => errors.join(' | ');

    // ---- 모델 이름: 사이드바가 플러그인보다 먼저 그려졌을 때
    await app.openWork(work);
    await newChat();
    await openTab('chat');
    const models = () => page.$$eval('[data-easy-side-chat] button', list => list.map(item => item.innerText.trim()).filter(line => /\[PM\]/.test(line)));
    const early = await models();
    const late = await until(async () => { const now = await models(); return now.length >= 2 && now.every(line => line.startsWith('[PM]')) ? now : null; }, 20000);
    ok('a plugin that tells its models late: the names in the open panel are put right by themselves', early.length >= 2 && early.every(line => line.startsWith('pluginmodel:::')) && Boolean(late), `${early.join(', ')} → ${(late || await models()).join(', ')}`);

    // ---- 작품 탭
    await openTab('work');
    const quick = await page.$$eval('[data-easy-quick]', list => list.map(item => item.textContent.trim()).join());
    const parts = await page.$$eval('[data-easy-side-work] [role="tab"]', list => list.map(item => item.textContent.trim()));
    ok('the tab 작품 has the gallery, the music, the board, the assets and all of the work\'s settings', quick === '갤러리,배경음악,독자 게시판,추가 에셋' && parts.length === 6 && !parts.includes('TTS') && parts.includes('로어북 · Grimoire'), `${quick} / ${parts.join()}`);
    const heights = [];
    for (const name of parts) {
        await page.evaluate(want => [...document.querySelectorAll('[data-easy-side-work] [role="tab"]')].find(item => item.textContent.trim() === want).click(), name);
        await sleep(500);
        heights.push(await page.$eval('[data-easy-side-work] [data-easy-editor]', item => item.innerText.trim().length));
    }
    ok('every part of the settings opens beside the chat', heights.every(size => size > 10) && !errors.length && Boolean(await chatOpen()), `${heights.join()} ${errorsNow()}`);
    await page.evaluate(() => [...document.querySelectorAll('[data-easy-side-work] [role="tab"]')][0].click());
    await sleep(400);
    const field = await page.$('[data-easy-side-work] [data-easy-editor] textarea');
    await field.click();
    await page.keyboard.type('옆 창에서 고침 ');
    ok('what is written there is saved with the work', await until(async () => JSON.stringify((await readDb()).characters.find(bot => bot.chaId === work)).includes('옆 창에서 고침'), 20000));

    // ---- 갤러리, 배경음악, 독자 게시판
    const pressed = name => page.$eval(`[data-easy-quick="${name}"]`, item => item.getAttribute('aria-pressed'));
    await press('[data-easy-quick="gallery"]');
    const gallery = Boolean(await until(() => page.$('[data-easy-chat] [data-gallery-scroll]'), 8000)) && !(await page.$('[data-easy-chat] textarea.text-input-area')) && await pressed('gallery') === 'true' && await tabNow() === 'work';
    const inside = await box('[data-easy-chat] [data-gallery-scroll]'); const side = await box('[data-easy-side-docked]');
    await press('[data-easy-quick="gallery"]');
    ok('갤러리 opens in the chat\'s place, beside the panel, and the same button brings the chat back', gallery && inside.right <= side.left && Boolean(await chatOpen()) && !(await page.$('[data-gallery-scroll]')), JSON.stringify({ inside, side }));
    // (seen: on top at its own middle, not behind the panel)
    const player = () => page.evaluate(() => { const card = document.querySelector('.bgm-player'); if (!card) return false; const at = card.getBoundingClientRect(); return card.contains(document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2)); });
    await press('[data-easy-quick="music"]');
    const music = Boolean(await until(player, 8000)) && await pressed('music') === 'true';
    await press('[data-easy-quick="music"]');
    ok('배경음악 turns the player on and off', music && Boolean(await until(async () => !(await player()), 5000)) && await pressed('music') === 'false');
    await press('[data-easy-quick="board"]');
    const board = Boolean(await until(() => page.$('[data-reader-board]'), 10000)) && await pressed('board') === 'true';
    await sleep(600);
    const boardAt = await box('[data-reader-board]'); const chatAt = await box('[data-easy-shell]'); const panelAt = await box('[data-easy-side-docked]');
    ok('the board stands between the chat and the panel, behind neither', boardAt.width > 200 && chatAt.right <= boardAt.left + 1 && boardAt.right <= panelAt.left + 1 && chatAt.width > 250, JSON.stringify({ chatAt, boardAt, panelAt }));
    await page.evaluate(() => document.querySelector('[data-easy-quick="board"]')?.click());
    ok('독자 게시판 opens and shuts', board && await until(async () => await pressed('board') === 'false', 5000), errorsNow());

    // ---- 큰 작품 설정 창과 겹치지 않기
    await press('[data-easy-chat-menu]');
    await until(() => page.$('[data-easy-chat-menu-list]'), 5000);
    await page.evaluate(() => [...document.querySelectorAll('[data-easy-chat-menu-list] button')].find(button => button.textContent.trim() === '작품 설정').click());
    await until(() => page.$('[data-easy-sheet] [data-easy-editor]'), 8000);
    const drawn = await page.$$eval('[data-easy-editor]', list => list.length);
    await press('[data-easy-sheet] header button');
    ok('while the big 작품 설정 window is open the panel does not draw the same settings twice; shut, they are back', drawn === 1 && Boolean(await until(() => page.$('[data-easy-side-work] [data-easy-editor]'), 6000)), String(drawn));

    // ---- 갤러리를 연 채로 홈으로
    await press('[data-easy-quick="gallery"]');
    await until(() => page.$('[data-gallery-scroll]'), 8000);
    await press('[data-easy-chat] [data-easy-go-home]');
    const home = Boolean(await until(() => page.$('[data-easy-home]'), 8000)) && !(await page.$('[data-easy-side]'));
    await app.openWork(work);
    ok('home with the gallery open: the next chat opens as a chat, with 작품 beside it', home && Boolean(await newChat()) && !(await page.$('[data-gallery-scroll]')) && await until(async () => await tabNow() === 'work', 8000), errorsNow());

    // ---- 크기 조절
    // (the panel slides in for a moment: the edge is looked for once it stands still, as a hand would)
    const still = async () => { let last = null; await until(async () => { const at = await box('[data-easy-side-edge]'); const same = Boolean(at && last && at.left === last.left && at.left < 1280); last = at; if (!same) await sleep(120); return same; }, 8000); };
    const drag = async by => {
        await still();
        const edge = await page.$eval('[data-easy-side-edge]', item => { const at = item.getBoundingClientRect(); return { x: at.left + at.width / 2, y: at.top + at.height * 0.3 }; });
        await page.mouse.move(edge.x, edge.y); await page.mouse.down();
        for (let step = 1; step <= 8; step++) { await page.mouse.move(edge.x + by * step / 8, edge.y); await sleep(20); }
        const during = await box('[data-easy-side-docked]');
        await page.mouse.up(); await sleep(400);
        return during;
    };
    const sizes = async () => ({ side: (await box('[data-easy-side-docked]')).width, shell: (await box('[data-easy-shell]')).width });
    const start = await sizes();
    const during = await drag(-160);
    const wide = await sizes();
    ok('dragging the edge makes the panel wider at once, and the chat gives up as much', start.side === 432 && during.width === 592 && wide.side === 592 && wide.shell === 1280 - 592, JSON.stringify({ start, during: during.width, wide }));
    await app.shut();
    await app.open();
    await app.openWork(work);
    await newChat();
    await until(async () => await tabNow() === 'work', 10000);
    ok('the size is remembered', (await sizes()).side === 592, JSON.stringify(await sizes()));
    await drag(-900);
    const most = await sizes();
    await drag(1200);
    const least = await sizes();
    ok('it stops before the chat gets too narrow, and before the panel does', most.side === 900 && most.shell === 380 && least.side === 300 && least.shell === 980, JSON.stringify({ most, least }));
    await page.focus('[data-easy-side-edge]');
    await page.keyboard.press('ArrowLeft');
    await sleep(200);
    const key = await sizes();
    await page.$eval('[data-easy-side-edge]', item => item.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
    await sleep(300);
    ok('the arrow keys move it too, and pressing twice brings back the usual size', key.side === 316 && (await sizes()).side === 432, `${key.side} → ${(await sizes()).side}`);
    await page.evaluate(() => localStorage.setItem('zz', '1'));
    await drag(-250);
    await page.setViewport({ width: 860, height: 900 });
    await sleep(500);
    const small = await sizes();
    await page.setViewport({ width: 1280, height: 900 });
    await sleep(500);
    ok('a smaller window takes what it can give, and the size is back in the big one', small.side === 480 && small.shell === 380 && (await sizes()).side === 682, `${small.side} → ${(await sizes()).side}`);

    // ---- 폰
    await app.shut();
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await app.open();
    await app.openWork(work);
    await newChat();
    await sleep(800);
    const shut = !(await page.$('[data-easy-side]'));
    await openTab('work');
    const tabsFit = await page.evaluate(() => { const head = document.querySelector('[data-easy-side-head]').getBoundingClientRect(), close = document.querySelector('[data-easy-addons-close]').getBoundingClientRect(); return close.right <= head.right + 1; });
    const noEdge = !(await page.$('[data-easy-side-edge]'));
    await press('[data-easy-quick="gallery"]');
    ok('on a phone: no edge to drag, everything fits, and 갤러리 is seen because the panel gets out of its way', shut && noEdge && tabsFit && Boolean(await until(() => page.$('[data-gallery-scroll]'), 8000)) && Boolean(await until(async () => !(await page.$('[data-easy-side]')), 4000)), `${shut} ${noEdge} ${tabsFit}`);
    ok('no page errors', errors.length === 0, errorsNow());
    await app.browser.close();
})().catch(error => { console.error('CRASHED', error); process.exit(1); });
