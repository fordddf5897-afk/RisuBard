'use strict';
// 간편 모드의 옆 창 "대화" 탭(g41)을 실제 앱에서 본다: 대화 옆에 세워 둔 채로 모델·토글·대화를 바꾸기, 홈에 다녀와도·앱을 새로 열어도 그대로,
// 폰에서는 저절로 열리지 않기, 창을 여는 순서(틀이 먼저 보이고 줄은 보이는 만큼만), 용량 순서를 나눠서 재기.
// ("작품" 탭과 크기 조절은 page-easy-side-work.cjs)
// 사용: node page-easy-side-chat.cjs <base> <root>   (seed2.cjs로 봇 12개를 만들어 둔 서버에서)
const { client, serverHash } = require('./h.cjs');
const { appPage, until, sleep, SUB_MODEL_OPS } = require('./app-page.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };

(async () => {
    const api = await client(base).login();
    const first = await api.readDb();
    // the biggest of the 70 modules is in the middle of the list, and the smallest is the last
    const modules = Array.from({ length: 70 }, (_, at) => ({
        name: `모듈 ${String(at).padStart(2, '0')}`, id: `m-${at}`, description: '',
        lorebook: [{ key: 'k', comment: 'c', content: '글'.repeat(at === 40 ? 90000 : 2000 - at * 20), mode: 'normal', insertorder: 100, alwaysActive: false, secondkey: '', selective: false }],
        regex: [], trigger: [],
    }));
    const seeded = await api.patchDb([...SUB_MODEL_OPS, { op: 'add', path: '/modules', value: modules }, { op: 'add', path: '/language', value: 'ko' }, { op: 'add', path: '/maxContext', value: 200000 }, { op: 'add', path: '/risuBardAutoWikiEnabled', value: false }], serverHash(first.db));
    const app = await appPage(base);
    const { page, press, text, net } = app;
    net.modelAnswer = '가짜 답이에요.';
    ok('the app opens in easy mode', seeded.status === 200 && await app.open());

    const tabs = () => page.$$eval('[data-easy-addons-tab]', list => list.map(item => item.getAttribute('data-easy-addons-tab')).join());
    const tabNow = () => page.$eval('[data-easy-addons]', item => item.getAttribute('data-easy-addons')).catch(() => '');
    const panel = () => page.$('[data-easy-side]');
    const chatOpen = () => until(() => page.$('[data-easy-chat] textarea.text-input-area'), 15000);
    const newChat = async () => { await sleep(600); await page.evaluate(() => [...document.querySelectorAll('[data-easy-detail] button')].find(button => button.textContent.includes('새로운 대화 시작')).click()); return chatOpen(); };
    const goHome = async () => { await press('[data-easy-chat] [data-easy-go-home]'); return until(() => page.$('[data-easy-home]'), 8000); };
    const pressChats = async () => { await press('[data-easy-chat-menu]'); await until(() => page.$('[data-easy-chat-menu-list]'), 5000); await page.evaluate(() => [...document.querySelectorAll('[data-easy-chat-menu-list] button')].find(button => button.textContent.includes('대화 목록 · 모델 · 채팅 설정')).click()); };
    const work = await page.$eval('[data-easy-work-card]', item => item.getAttribute('data-easy-work-card'));

    // ---- 홈: 대화가 없으니 목록 둘뿐
    await press('[data-easy-addons-handle]');
    await until(() => page.$('[data-easy-addons]'), 8000);
    ok('on the home the panel has the two lists only', await tabs() === 'modules,plugins' && await tabNow() === 'modules', await tabs());
    await press('[data-easy-addons-close]');
    await until(async () => !(await panel()), 5000);

    // ---- 여는 순서: 틀이 먼저, 화면의 폭이 다음, 줄은 그 뒤에 나눠서
    const order = await page.evaluate(async () => {
        const seen = [];
        const look = () => ({ panel: Boolean(document.querySelector('[data-easy-side]')), narrowed: document.querySelector('[data-easy-shell]').getBoundingClientRect().width < window.innerWidth, rows: document.querySelectorAll('[data-easy-module]').length });
        document.querySelector('[data-easy-addons-handle]').click();
        for (let at = 0; at < 120; at++) { await new Promise(done => requestAnimationFrame(done)); seen.push(look()); if (document.querySelector('[data-easy-addons]')) break; }
        return seen;
    });
    const at = test => order.findIndex(test);
    ok('the panel opens in steps: its frame, then the screen gives up the width, then the rows a few at a time', at(now => now.panel) >= 0 && at(now => now.panel) < at(now => now.narrowed) && at(now => now.narrowed) <= at(now => now.rows > 0)
        && order.find(now => now.rows > 0).rows <= 10 && order.at(-1).rows >= 14 && order.at(-1).rows <= 40, JSON.stringify(order.map(now => `${now.panel ? 1 : 0}${now.narrowed ? 1 : 0}:${now.rows}`)));
    const rowCount = () => page.$$eval('[data-easy-module]', list => list.length);
    await sleep(700);
    const resting = await rowCount();
    const scrolled = await until(async () => { await page.$eval('[data-easy-addons-list]', list => { list.scrollTop = list.scrollHeight; }); return await rowCount() === 70; }, 15000);
    ok('only what is near the screen is made; the rest comes while the list is scrolled, to the last one', resting < 45 && Boolean(scrolled) && Boolean(await page.$('[data-easy-module="m-69"]')), `${resting} → ${await rowCount()}`);
    await page.$eval('[data-easy-addons-list]', list => { list.scrollTop = 0; });

    // ---- 용량 순서: 나눠서 재고, 다 재면 큰 것부터
    await page.select('[data-easy-addons-head] select[aria-label="정렬"]', 'size');
    const biggest = () => page.$eval('[data-easy-module]', item => item.getAttribute('data-easy-module'));
    ok('the order of size comes once all are measured, the biggest first, with the sizes written', await until(async () => await biggest() === 'm-40', 8000) && !(await page.$$eval('[data-easy-addon-size]', list => list.some(item => item.textContent.includes('재는 중')))), await biggest());
    await press('[data-easy-addons-close]');
    await until(async () => !(await panel()), 5000);
    await press('[data-easy-addons-handle]');
    await until(() => page.$('[data-easy-module]'), 8000);
    ok('opened again, the remembered order is there from the first row on', await biggest() === 'm-40', await biggest());
    await page.select('[data-easy-addons-head] select[aria-label="정렬"]', '');
    await press('[data-easy-addons-close]');

    // ---- 대화 화면: "대화 목록 · 모델 · 채팅 설정"이 화면을 덮지 않고 옆에 선다
    await app.openWork(work);
    await newChat();
    await press('[data-easy-addons-handle]');
    await until(() => page.$('[data-easy-addons]'), 8000);
    ok('in a chat the panel has the tabs 대화, 작품 and 이미지 as well', await tabs() === 'chat,work,images,modules,plugins', await tabs());
    await press('[data-easy-addons-close]');
    await pressChats();
    await until(() => page.$('[data-easy-side-chat] [data-chat-list-header]'), 10000);
    const beside = await page.evaluate(() => {
        const box = selector => document.querySelector(selector)?.getBoundingClientRect();
        const side = box('[data-easy-side-docked]'), shell = box('[data-easy-shell]'), input = box('[data-easy-chat] textarea.text-input-area');
        return { sheet: Boolean(document.querySelector('[data-easy-sheet]')), side: Boolean(side), apart: Boolean(side && shell && shell.right <= side.left + 1 && input.right <= side.left), models: Boolean(document.querySelector('[data-easy-side-chat] [data-model-mode-slots]')) };
    });
    ok('"대화 목록 · 모델 · 채팅 설정" stands beside the chat on a wide window (no window over it), with the models in it', !beside.sheet && beside.side && beside.apart && beside.models && await tabNow() === 'chat', JSON.stringify(beside));

    // ---- 열어 둔 채로: 말하기, 토글, 대화 바꾸기
    const answers = await page.$$eval('[data-easy-chat] .chattext', list => list.length);
    await page.$eval('[data-easy-chat] textarea.text-input-area', box => box.focus());
    await page.keyboard.type('안녕');
    await page.keyboard.press('Enter');
    ok('the chat goes on with the panel open', await until(async () => (await page.$$eval('[data-easy-chat] .chattext', list => list.length)) >= answers + 2, 15000) && await tabNow() === 'chat');
    const jailbreak = async () => Boolean((await (await client(base).login()).readDb()).db.jailbreakToggle);
    const before = await jailbreak();
    const flipped = await page.evaluate(() => {
        const row = [...document.querySelectorAll('[data-easy-side-chat] *')].filter(item => item.textContent.trim() === '탈옥 토글' && item.querySelector?.('[role="switch"], input[type="checkbox"]') || item.children.length === 0 && item.textContent.trim() === '탈옥 토글').at(-1);
        let holder = row; while (holder && !holder.querySelector('[role="switch"], input[type="checkbox"]')) holder = holder.parentElement;
        holder?.querySelector('[role="switch"], input[type="checkbox"]')?.click(); return Boolean(holder);
    });
    ok('a toggle flipped in the panel is saved', flipped && await until(async () => await jailbreak() !== before, 15000), `${before} → ${await jailbreak()}`);
    const chatName = () => text('[data-easy-side-chat] [data-current-chat-title]');
    const nameBefore = await chatName();
    if (await page.$eval('[data-easy-side-chat] #sidebar-chat-list-panel', item => item.getAttribute('aria-hidden')) === 'true') { await press('[data-easy-side-chat] [data-chat-list-toggle]'); await sleep(500); }
    await page.evaluate(current => { const row = [...document.querySelectorAll('[data-easy-side-chat] [data-chat-list-row]')].find(item => !item.innerText.includes(current)); (row.querySelector('button:not([data-chat-rename]):not([data-chat-copy])') ?? row).click(); row.click(); }, nameBefore);
    ok('another chat picked in the panel opens beside it, and the panel stays', await until(async () => await chatName() !== nameBefore, 10000) && await tabNow() === 'chat' && Boolean(await chatOpen()), `${nameBefore} → ${await chatName()}`);
    await page.$eval('[data-easy-chat] textarea.text-input-area', box => box.blur());
    await page.keyboard.press('Escape');
    await sleep(400);
    ok('Esc leaves the tab 대화 where it is', await tabNow() === 'chat');

    // ---- 홈에 다녀오기
    await goHome();
    await sleep(500);
    ok('on the home the tab 대화 is out of sight, and the home has its whole width', !(await panel()) && await page.$eval('[data-easy-shell]', item => item.getBoundingClientRect().width === window.innerWidth));
    await press('[data-easy-addons-handle]');
    await until(() => page.$('[data-easy-addons]'), 8000);
    const homeTab = await tabNow();
    await press('[data-easy-addons-close]');
    await until(async () => !(await panel()), 5000);
    ok('the handle there opens a list, and shuts', homeTab === 'modules' && !(await panel()), homeTab);
    await app.openWork(work);
    await newChat();
    ok('in the next chat it is there again, by itself', await until(async () => await tabNow() === 'chat', 10000));

    // ---- 앱을 새로 열기
    await app.shut();
    await app.open();
    const homeClean = !(await panel());
    await app.openWork(work);
    await newChat();
    ok('the app opened anew: the home is clean, and the chat has the panel open on 대화', homeClean && await until(async () => await tabNow() === 'chat', 10000));
    await press('[data-easy-addons-close]');
    await until(async () => !(await panel()), 5000);
    await app.shut();
    await app.open();
    await app.openWork(work);
    await newChat();
    await sleep(1200);
    ok('shut, it stays shut the next time', !(await panel()));
    await press('[data-easy-addons-handle]');
    ok('and the handle opens it on the tab seen last', await until(async () => await tabNow() === 'chat', 10000), await tabNow());

    // ---- 폰
    await app.shut();
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await app.open();
    await app.openWork(work);
    await newChat();
    await sleep(1200);
    ok('on a phone it never opens by itself, even when a wide window left it open', !(await panel()));
    await pressChats();
    ok('on a phone "대화 목록 · 모델 · 채팅 설정" is the whole window it was before', Boolean(await until(() => page.$('[data-easy-sheet] [data-chat-list-header]'), 10000)) && !(await panel()));
    await press('[data-easy-sheet] header button');
    await until(async () => !(await page.$('[data-easy-sheet]')), 5000);
    await press('[data-easy-addons-handle]');
    const over = await until(async () => await tabNow() === 'chat', 10000) && !(await page.$('[data-easy-side-docked]'));
    await page.goBack();
    await until(() => page.$('[data-easy-detail]'), 8000);
    await newChat();
    await sleep(1200);
    ok('the handle brings the tab 대화 over the screen there; after leaving the chat it does not cover the next one', over && !(await panel()));
    ok('no page errors', app.errors.length === 0, app.errors.join(' | '));
    await app.browser.close();
})().catch(error => { console.error('CRASHED', error); process.exit(1); });
