'use strict';
// 저장하지 않은 것이 있거나 답을 만드는 중일 때, 묻지 않고 잃지 않는지 — 실제 브라우저와 실제 앱(dist를 먼저 지어 둬야 한다).
//   · 사이트 프롬으로 만드는 화면: 적은 것이 있으면 Esc, 창 바깥, X, 브라우저의 뒤로, 휴대폰의 뒤로 어느 것으로 닫아도 먼저 묻는지.
//     "아니오"면 적은 것이 그대로인지, "예"면 닫히는지. 적은 것이 없거나 저장한 뒤에는 묻지 않는지. 칸을 떠나야 적히는 칸(해시태그)에 적다가 Esc를 눌러도 묻는지
//   · 다른 대화에서 답을 만드는 중에 홈에서 "보관함으로 옮기기"를 누르면: 옮기지 않고 이유를 알리는지, 고른 것이 그대로이고 답이 남는지, 답이 끝난 뒤에는 되는지
// 사용: node page-easy-leave.cjs <base>   (서버는 BANGJU_ARCHIVE_SETTLE=now, seed2 자료 12개)
const http = require('node:http');
const { client, serverHash } = require('./h.cjs');
const { appPage, until, sleep, SUB_MODEL_OPS } = require('./app-page.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const MODEL_PORT = 7996;
const MAKE = '챗봇 사이트 프롬으로 만들기 (에덴챗 · 루나톡)';
const ASKS = '아직 저장하지 않았습니다. 닫으면 여기서 적거나 고친 것이 없어집니다. 닫을까요?';

(async () => {
    const api = await client(base).login();
    const read = await api.readDb();
    const bots = read.db.characters;
    // a model that answers when it is told to
    let release = null; let asked = 0;
    const model = http.createServer((request, response) => {
        const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
        if (request.method === 'OPTIONS') { response.writeHead(204, headers); response.end(); return; }
        request.resume(); asked += 1;
        const answer = () => { response.writeHead(200, { ...headers, 'content-type': 'application/json' }); response.end(JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: '늦게 온 답입니다.' }, finish_reason: 'stop' }] })); };
        if (asked === 1) release = answer; else answer();
    });
    await new Promise(resolve => model.listen(MODEL_PORT, resolve));
    const status = (await api.patchDb([{ op: 'add', path: '/language', value: 'ko' }, { op: 'add', path: '/maxContext', value: 200000 },
        ...SUB_MODEL_OPS.map(op => (op.path === '/forceReplaceUrl' ? { ...op, value: `http://127.0.0.1:${MODEL_PORT}/v1/chat/completions` } : op))], serverHash(read.db))).status;
    const onRequest = (request, url) => { if (/\/api\/model-jobs|\/proxy2$/.test(url)) { request.continue().catch(() => {}); return true; } return false; };
    const app = await appPage(base, { onRequest });
    ok('the app opens', status === 200 && await app.open());

    // what is the same on the desk and on the phone
    const on = tool => {
        const { page, press } = tool;
        const question = () => page.evaluate(() => [...document.querySelectorAll('[role="alertdialog"]')].map(box => box.innerText.replace(/\s+/g, ' ').trim()).join(' | '));
        const editor = () => page.$('[data-site-editor]');
        const openEditor = async () => { await until(() => page.$('[data-easy-add-work]'), 8000); await press('[data-easy-add-work]'); await tool.asked(); await tool.choose(MAKE); await until(editor, 8000); await sleep(500); };
        const title = () => page.$eval('[data-site-field="title"]', item => item.value).catch(() => null);
        const gone = async () => Boolean(await until(async () => !(await editor()) && !(await question()), 6000));
        // closes the screen one way: is it asked, does "아니오" keep everything
        const kept = async (close, words) => { await close(); const text = await until(question, 4000) || ''; await tool.answerNo(); await until(async () => !(await question()), 5000); await sleep(700); return { asked: text.includes(ASKS), stays: Boolean(await editor()) && await title() === words, again: Boolean(await question()) }; };
        return { question, editor, openEditor, title, gone, kept };
    };
    const { page, press } = app;
    const desk = on(app);

    // ---- 사이트 프롬 화면
    await desk.openEditor();
    await page.keyboard.press('Escape');
    ok('the site prompt screen with nothing written in it closes without a question', await desk.gone());
    await desk.openEditor();
    await page.type('[data-site-field="title"]', '오래 적은 작품');
    const ways = {
        Esc: () => page.keyboard.press('Escape'),
        'the dark outside': () => page.mouse.click(20, 450),
        X: () => page.$eval('[data-easy-sheet] header button', item => item.click()),
        'the back button of the browser': () => page.evaluate(() => history.back()),
    };
    // (something has to lie under this page for the back button to go to: a work is opened and left again first)
    for (const [name, close] of Object.entries(ways)) {
        if (name.includes('back')) continue;
        const now = await desk.kept(close, '오래 적은 작품');
        ok(`with something written, ${name} asks first; "아니오" leaves the screen and what was written`, now.asked && now.stays && !now.again, JSON.stringify(now));
    }
    await page.keyboard.press('Escape'); await until(desk.question, 4000); await app.answerYes();
    const closed = await desk.gone();
    await desk.openEditor();
    ok('"예" closes it, and it opens empty the next time', closed && await desk.title() === '', `${closed} ${JSON.stringify(await desk.title())}`);
    await page.focus('[data-site-field="tags"]'); await page.keyboard.type('도서관');
    await page.keyboard.press('Escape');
    const tagsAsked = await until(desk.question, 4000) || '';
    await app.answerNo(); await until(async () => !(await desk.question()), 5000); await sleep(400);
    ok('a box that takes its words only when it is left counts as well (the tags)', tagsAsked.includes(ASKS) && await page.$eval('[data-site-field="tags"]', item => item.value) === '도서관', tagsAsked.slice(0, 80));
    // saved: nothing is asked, and the work's page opens
    await page.type('[data-site-field="title"]', '저장한 작품');
    await press('[data-site-save]');
    const saved = await until(() => page.$('[data-easy-detail]'), 15000);
    ok('saving it closes the screen without a question', Boolean(saved) && !(await desk.editor()) && !(await desk.question()));
    // the same screen over a work's page: nothing changed, something changed, and the browser's back button (the home lies under this page)
    await until(() => page.$('[data-easy-edit-site]') , 8000);
    const openOver = async () => { await press('[data-easy-edit-site]'); await until(desk.editor, 8000); await sleep(500); };
    await openOver(); await page.keyboard.press('Escape');
    ok('a work that is there, opened and not changed: no question', await desk.gone() && Boolean(await page.$('[data-easy-detail]')));
    await openOver(); await page.type('[data-site-field="title"]', ' 둘');
    const before = await desk.title();
    const back = await desk.kept(ways['the back button of the browser'], before);
    ok('the back button of the browser asks as well; "아니오" leaves the screen over the same page', back.asked && back.stays && !back.again && Boolean(await page.$('[data-easy-detail]')), JSON.stringify(back));
    await ways['the back button of the browser'](); await until(desk.question, 4000); await app.answerYes();
    const shut = await desk.gone();
    const still = Boolean(await page.$('[data-easy-detail]'));
    await ways['the back button of the browser']();
    ok('"예" closes the screen only; the next press on it goes home', shut && still && Boolean(await until(() => page.$('[data-easy-home]'), 6000)), `${shut} ${still}`);

    // ---- 답을 만드는 중에 보관함으로
    await app.openWork(bots[3].chaId); await sleep(700);
    await page.evaluate(() => [...document.querySelectorAll('[data-easy-detail] button')].find(button => button.textContent.includes('새로운 대화 시작')).click());
    await until(() => page.$('[data-easy-chat] textarea.text-input-area'), 15000); await sleep(800);
    await page.$eval('[data-easy-chat] textarea.text-input-area', box => box.focus()); await page.keyboard.type('안녕'); await page.keyboard.press('Enter');
    await until(() => release, 20000);
    await press('[data-easy-go-home]'); await until(() => page.$('[data-easy-home]'), 8000); await sleep(500);
    const pickOne = async () => { if (!(await page.$('[data-easy-archive-pick]'))) { await press('[data-easy-menu="tools"]'); await until(() => page.$('[data-easy-archive-pick]'), 5000); } await press('[data-easy-archive-pick]'); await sleep(300); await press(`[data-easy-work-card="${bots[5].chaId}"]`); await sleep(200); };
    await pickOne();
    await press('[data-easy-archive-go]');
    const told = await app.asked();
    await sleep(500);
    await app.answer(/^(확인|ok)$/); await app.noQuestion();
    const inArchive = async () => (await api.get('/api/bangju/archive')).json.archived.length;
    ok('while an answer is being made in a chat, moving works to the archive is put off: it says why, nothing is moved, and the pick stays', told.includes('답을 만드는 중입니다') && told.includes('그 답을 잃습니다') && !told.includes('옮길까요') && await inArchive() === 0
        && (await page.$eval('[data-easy-archive-go]', item => item.disabled)) === false, told.replace(/\s+/g, ' ').slice(0, 160));
    release();
    await until(async () => { await press('[data-easy-archive-go]'); await sleep(400); const text = await app.asked(); if (text.includes('옮길까요')) return true; await app.answer(/^(확인|ok)$/); await sleep(1500); return false; }, 30000);
    await app.answerYes();
    ok('once the answer is done, the move goes through', Boolean(await until(async () => await inArchive() === 1, 30000)));
    // (the app has loaded itself again: the chat is opened anew, from what the server has)
    await sleep(4000); await until(() => page.$(`[data-easy-work-card="${bots[3].chaId}"]`).catch(() => null), 40000); await sleep(1500);
    await app.openWork(bots[3].chaId); await sleep(1500);
    await page.evaluate(() => [...document.querySelectorAll('[data-easy-detail] button')].find(button => button.textContent.includes('이어하기'))?.click());
    const words = await until(async () => { const text = await page.$$eval('[data-easy-chat] .chattext', list => list.map(item => item.innerText.trim()).join(' | ')).catch(() => ''); return text.includes('늦게 온 답입니다.') ? text : ''; }, 20000);
    ok('and the answer that was being made is in its chat', Boolean(words), words.slice(0, 120));
    ok('no script errors', app.errors.length === 0, app.errors.join(' | '));
    await app.browser.close();

    // ---- 휴대폰의 뒤로 (크롬을 휴대폰처럼: 손가락으로 쓰는 화면, 좁은 폭)
    await sleep(3000);
    const phone = await appPage(base, { width: 390, height: 844, onRequest, chromeArgs: ['--blink-settings=primaryHoverType=1,availableHoverTypes=1,primaryPointerType=2,availablePointerTypes=2'] });
    await phone.page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const hand = on(phone);
    ok('the app opens as on a phone', await phone.open() && await phone.page.evaluate(() => matchMedia('(pointer: coarse)').matches));
    await hand.openEditor();
    // (a real touch: RisuBard puts its own entries under the page then, so that the back button can be caught)
    await phone.page.tap('[data-site-field="title"]'); await phone.page.keyboard.type('휴대폰에서 적음'); await sleep(700);
    const guards = await phone.page.evaluate(() => history.state?.risuBack || 0);
    const first = await hand.kept(() => phone.page.evaluate(() => history.back()), '휴대폰에서 적음');
    await phone.page.tap('[data-site-field="title"]'); await sleep(700);
    const second = await hand.kept(() => phone.page.evaluate(() => history.back()), '휴대폰에서 적음');
    ok('the back button of a phone asks as well, each time; "아니오" leaves the screen and what was written', guards > 0 && [first, second].every(now => now.asked && now.stays && !now.again), `${guards} ${JSON.stringify([first, second])}`);
    await phone.page.tap('[data-site-field="title"]'); await sleep(700);
    await phone.page.evaluate(() => history.back()); await until(hand.question, 4000);
    await sleep(600); await phone.page.evaluate(() => history.back()); await sleep(1200);
    ok('with the question standing there, another press on the back button loses nothing', await hand.title() === '휴대폰에서 적음', `${await hand.question()} / ${await hand.title()}`);
    ok('no script errors on the phone', phone.errors.length === 0, phone.errors.join(' | '));
    await phone.browser.close();
    model.close(); model.closeAllConnections?.();
})().catch(error => { console.error('CRASH', error); console.log('TEST CRASHED'); process.exit(1); });
