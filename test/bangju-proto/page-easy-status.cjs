'use strict';
// 상태창(g50)을 실제 앱에서 본다: 옆 창의 "상태" 탭과 폰의 한 줄.
//   · 정규식이 꾸민 상태창, 글 상자(코드)로 온 상태창을 찾아 대화에 그려진 모양 그대로 세워 두는지, 새 답이 오면 바뀌는지, 앞 턴을 넘겨 보는지(화면에 없는 먼 턴도)
//   · 상태창이 없는 대화에는 탭도 줄도 나오지 않는지
//   · 대화에서는 접기: 처음에는 그대로, 켜면 한 줄로, 눌러 펼치고 다시 접기, 새 답도 접혀서 나오는지. 작품마다인지. 대화의 글과 저장 자료는 그대로인지
//   · 다른 것 고르기, 이 작품에서는 보지 않기, 자동으로 찾기로 되돌리기
//   · 작품이 넣은 버튼과 고르는 칸이 여기서도 듣는지, 모델에 보내는 글이 상태 탭이 있든 없든 같은지
// 사용: node page-easy-status.cjs <base> <root>   (seed2.cjs로 봇 12개를 만들어 둔 서버에서)
const { client, serverHash } = require('./h.cjs');
const { appPage, until, sleep, SUB_MODEL_OPS } = require('./app-page.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };

// the box a script of the work draws: with its own style, tabs that work without any script (a hidden radio button and a label), and a button of the work
const drawn = '<style>.st { border: 2px solid rgb(75, 91, 138); border-radius: 12px; overflow: hidden } .bag { display: none } #open-bag:checked ~ .bag { display: block }</style>'
    + '<div class="st"><div class="top">$1 · $2</div><div><b>미카의 호감도</b> <span>$3 / 100</span></div><div>기분 · $4</div><input type="radio" id="open-bag" name="tabs"><label for="open-bag">가방 열기</label><div class="bag">소지품 · 낡은 표, 등불</div><button risu-trigger="wave">손 흔들기</button></div>';
const script = { comment: '상태창', in: '\\[상태\\|(.+?)\\|(.+?)\\|(\\d+)\\|(.+?)\\]', out: drawn, type: 'editdisplay', ableFlag: false };
const state = (place, time, liking, mood) => `[상태|${place}|${time}|${liking}|${mood}]`;
const message = (role, data, at) => ({ role, data, chatId: `m-${role}-${at}`, time: 1700000000000 + at * 1000 });

(async () => {
    const api = await client(base).login();
    const got = await api.readDb(); const db = got.db;
    const [a, b, c, d] = db.characters;
    const chat = (id, messages) => ({ id, name: '대화', note: '', localLore: [], message: messages, fmIndex: -1 });
    Object.assign(a, { name: '비 오는 항구', firstMessage: '비가 내리는 항구. 미카가 표를 흔든다.', customscript: [script], chatPage: 0, chats: [chat('ca', [message('user', '배는?', 1), message('char', `배는 떠났어.\n\n${state('북쪽 항구', '저녁', 28, '서운함')}`, 2)])] });
    Object.assign(b, { name: '아무것도 없는 작품', firstMessage: '안녕, 시간 있어?', customscript: [], chatPage: 0, chats: [chat('cb', [message('user', '응', 1), message('char', '“장소는 여기야.” 그는 웃었다. 시간이 흘렀다.', 2)])] });
    // forty turns with a code box each: only the last ones are drawn on the page. Turn 30 has none.
    const long = []; for (let turn = 1; turn <= 40; turn++) long.push(message('user', `말 ${turn}`, turn * 2), message('char', turn === 40 || turn === 30 ? '조용했다.' : `이야기 ${turn}.\n\n\`\`\`\n[상태창]\n장소: 숲 ${turn}\n체력: ${100 - turn}/100\n소지품: 활\n\`\`\``, turn * 2 + 1));
    Object.assign(c, { name: '숲', firstMessage: '숲이다.', customscript: [], chatPage: 0, chats: [chat('cc', long)] });
    const phone = '<div class="phone"><div>새 글 $1개</div><div>좋아요 $1</div></div>';
    Object.assign(d, { name: '두 상자', firstMessage: '시작.', chatPage: 0, customscript: [script, { comment: '폰', in: '\\[폰\\|(\\d+)\\]', out: phone, type: 'editdisplay', ableFlag: false }], chats: [chat('cd', [message('user', 'ㅎ', 1), message('char', `[폰|3]\n\n글.\n\n${state('집', '밤', 10, '졸림')}`, 2)])] });
    const wrote = await api.writeDb(db, got.etag);
    const patched = await api.patchDb([...SUB_MODEL_OPS, { op: 'add', path: '/language', value: 'ko' }, { op: 'add', path: '/maxContext', value: 200000 }], serverHash((await api.readDb()).db));
    const readKept = async () => { const answer = await fetch(`${base}/api/read`, { headers: api.headers({ 'file-path': Buffer.from('cache/bangju-status.json').toString('hex') }) }); const text = await answer.text(); return text ? JSON.parse(text) : null; };
    const sent = [];
    const app = await appPage(base, { onRequest: (request, url) => { if (request.method() === 'POST' && /\/proxy2$/.test(url)) sent.push(request.postData()); return false; } });
    const { page, press, net, errors } = app;
    ok('the app opens', wrote.status === 200 && patched.status === 200 && await app.open(), `${wrote.status} ${patched.status}`);

    const enter = async one => { await app.openWork(one.chaId); await sleep(500); await page.evaluate(() => { const buttons = [...document.querySelectorAll('[data-easy-detail] button')]; (buttons.find(item => /이어서/.test(item.textContent)) ?? buttons.find(item => item.textContent.includes('대화'))).click(); }); await until(() => page.$('[data-easy-chat] textarea.text-input-area'), 15000); await until(() => page.$('[data-easy-chat] .chattext [data-painter-body] *'), 8000); await sleep(700); };
    const home = async () => { await press('[data-easy-go-home]'); await until(() => page.$('[data-easy-home]'), 8000); await sleep(300); };
    const send = async (words, answer) => { net.modelAnswer = answer; await page.$eval('[data-easy-chat] textarea.text-input-area', box => box.focus()); await page.keyboard.type(words); await page.keyboard.press('Enter'); };
    const flat = text => text.replace(/\s+/g, ' ').trim();
    const box = async (where = '[data-easy-side-status]') => flat(await page.$eval(`${where} [data-easy-status-box]`, item => item.innerText).catch(() => ''));
    const turn = async () => flat(await page.$eval('[data-easy-status-turn]', item => item.innerText).catch(() => ''));
    const tabThere = () => page.$('[data-easy-addons-tab="status"]');
    const openTab = async () => { if (!(await page.$('[data-easy-side]'))) await press('[data-easy-addons-handle]'); await until(tabThere, 8000); await press('[data-easy-addons-tab="status"]'); return until(() => page.$('[data-easy-side-status]'), 5000); };
    const folds = () => page.$$eval('[data-easy-chat] .chattext [data-bangju-fold="closed"]', list => list.map(item => Math.round(item.getBoundingClientRect().height)));
    const SHOWN = '[data-easy-chat] .risu-chat[data-chat-index="1"] .x-risu-st';

    // ---- 정규식이 꾸민 상태창
    await enter(a);
    ok('a chat with a status window has the tab', Boolean(await openTab()));
    const inChat = await page.$eval(SHOWN, item => ({ text: item.innerText.replace(/\s+/g, ' ').trim(), border: getComputedStyle(item).borderTopColor, bag: getComputedStyle(item.querySelector('.x-risu-bag')).display }));
    const inTab = await page.$eval('[data-easy-side-status] .x-risu-st', item => ({ text: item.innerText.replace(/\s+/g, ' ').trim(), border: getComputedStyle(item).borderTopColor, bag: getComputedStyle(item.querySelector('.x-risu-bag')).display }));
    ok('it shows the status window as it is drawn in the chat', JSON.stringify(inChat) === JSON.stringify(inTab) && /북쪽 항구 · 저녁/.test(inTab.text) && /28 \/ 100/.test(inTab.text) && inTab.border === 'rgb(75, 91, 138)', JSON.stringify([inChat, inTab]));
    ok('with the turn it is from; in the chat nothing is folded', await turn() === '턴 1 · 최신' && (await folds()).length === 0, await turn());
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    // tabs without a script: the label opens the bag here, and the one in the chat stays as it was
    await page.$eval('[data-easy-side-status] .x-risu-st label', item => item.click()); await sleep(150);
    const bags = await page.evaluate(selector => [document.querySelector('[data-easy-side-status] .x-risu-bag'), document.querySelector(`${selector} .x-risu-bag`)].map(item => getComputedStyle(item).display).join(), SHOWN);
    ok('a box the work lets you open opens here, apart from the one in the chat', bags === 'block,none', bags);
    await page.evaluate(selector => { window.__pressed = 0; document.querySelector(`${selector} [risu-trigger]`).addEventListener('click', () => { window.__pressed++; }); }, SHOWN);
    await page.$eval('[data-easy-side-status] [risu-trigger]', item => item.click()); await sleep(200);
    ok('a button of the work is pressed where it really stands', await page.evaluate(() => window.__pressed) === 1);

    // ---- 새 답
    await send('우산 쓸래?', `빗소리가 났다.\n\n${state('등대 아래', '밤', 34, '두근거림')}`);
    ok('a new answer comes: the newest one is shown', await until(async () => /등대 아래 · 밤/.test(await box()) && await turn() === '턴 2 · 최신', 15000), `${await turn()} ${await box()}`);
    await sleep(600);
    await press('[data-easy-status-back]');
    ok('‹ goes back a turn', await until(async () => /28 \/ 100/.test(await box()) && await turn() === '턴 1', 6000), `${await turn()} ${await box()}`);
    await press('[data-easy-status-back]');
    await until(() => page.$('[data-easy-status-back][disabled]'), 8000); await sleep(300);
    ok('and there is none before it', await turn() === '턴 1' && Boolean(await page.$('[data-easy-status-back][disabled]')));
    await press('[data-easy-status-forth]'); await sleep(200);
    ok('› comes forth again', /34 \/ 100/.test(await box()) && await turn() === '턴 2 · 최신');
    await send('조용하네', '아무 말도 없었다.');
    ok('an answer without one: the one before stays, and it says so', await until(async () => /턴 2의 것/.test(await app.text('[data-easy-status-older]')), 15000) && /34 \/ 100/.test(await box()), await app.text('[data-easy-status-older]'));

    // ---- 접기
    const textBefore = JSON.stringify((await api.readDb()).db.characters.find(item => item.chaId === a.chaId).customscript);
    await press('[data-easy-status-fold] button');
    ok('대화에서는 접기: each is one line in the chat; the tab still shows it', await until(async () => (await folds()).join() === '36,36', 5000) && /34 \/ 100/.test(await box()), (await folds()).join());
    if (process.env.SHOT_FOLD) await page.screenshot({ path: process.env.SHOT_FOLD });
    const at = await page.$eval('[data-easy-chat] .risu-chat[data-chat-index="3"] [data-bangju-fold="closed"]', item => { item.scrollIntoView({ block: 'center' }); const box = item.getBoundingClientRect(); return { x: box.left + 40, y: box.top + box.height / 2 }; });
    await page.mouse.click(at.x, at.y); await sleep(250);
    ok('a press unfolds that one, and does not open the app\'s editor', (await folds()).length === 1 && Boolean(await page.$('[data-easy-chat] .chattext[data-bangju-fold-open]')) && !(await page.$('[data-easy-chat] .risu-chat textarea')));
    const line = await page.$eval('[data-easy-chat] .chattext[data-bangju-fold-open]', item => { const box = item.getBoundingClientRect(); return { x: box.left + 40, y: box.bottom - 10 }; });
    await page.mouse.click(line.x, line.y); await sleep(250);
    ok('and the line under the answer folds it again', (await folds()).length === 2 && !(await page.$('[data-bangju-fold-open]')));
    await send('또 말해 줘', `등불이 켜졌다.\n\n${state('방파제', '새벽', 41, '웃음')}`);
    ok('a new answer comes folded', await until(async () => (await folds()).length === 3, 15000) && await until(async () => /방파제 · 새벽/.test(await box()), 5000), `${(await folds()).join()} ${await box()}`);
    const kept = await until(async () => { const now = await readKept(); return now?.[a.chaId]?.fold ? now : null; }, 6000);
    ok('it is kept for this work alone, outside the app\'s data', kept?.[a.chaId]?.fold === true && Object.keys(kept).length === 1, JSON.stringify(kept));

    // ---- 없는 대화, 그리고 돌아오기
    await home(); await enter(b);
    ok('a chat without one: no tab, and the panel shows 대화', !(await tabThere()) && Boolean(await page.$('[data-easy-side-chat]')) && !(await page.$('[data-bangju-fold]')));
    await press('[data-easy-addons-tab="work"]'); await until(() => page.$('[data-easy-quick="status"]'), 6000); await press('[data-easy-quick="status"]');
    ok('작품 → 상태창 leads there all the same, and says that there is none', await until(async () => /찾지 못했습니다/.test(await app.text('[data-easy-status-none]')), 5000));
    await press('[data-easy-status-choose]'); await sleep(300);
    ok('with nothing to choose from', Boolean(await page.$('[data-easy-status-nothing]')));
    await home(); await enter(a);
    ok('back in the first work the tab is there again, and folded as it was left', await until(async () => /방파제/.test(await box()), 8000) && await until(async () => (await folds()).length === 3, 4000), (await folds()).join());
    await press('[data-easy-status-fold] button'); await sleep(400);
    ok('switched off, everything stands in the chat as before', (await folds()).length === 0 && !(await page.$('[data-easy-chat] [data-bangju-fold], [data-easy-chat] .chattext [role="button"]')));

    // ---- 글 상자, 화면에 없는 먼 턴
    await home(); await enter(c); await openTab();
    ok('a code box is found too; the last answer has none, so the turn before it is shown', await until(async () => /숲 39/.test(await box()), 8000) && await turn() === '턴 39 · 최신' && /턴 39의 것/.test(await app.text('[data-easy-status-older]')), `${await turn()} ${await box()}`);
    const drawnTurns = await page.$$eval('[data-easy-chat] .risu-chat[data-chat-index]', list => Math.min(...list.map(item => Number(item.dataset.chatIndex)).filter(item => item >= 0)));
    for (let step = 0; step < 9; step++) { const was = await turn(); await press('[data-easy-status-back]'); await until(async () => await turn() !== was && !(await page.$('[data-easy-status-back] .animate-spin')), 8000); }
    ok('nine turns back, past what is drawn on the page and over the turn that has none', /숲 29\b/.test(await box()) && await turn() === '턴 29' && drawnTurns > 57, `${await turn()} ${await box()} (first drawn: ${drawnTurns})`);
    ok('nothing is left behind of what was drawn out of sight', (await page.$$('body > .chattext')).length === 0);

    // ---- 고르기
    await home(); await enter(d); await openTab();
    ok('of two boxes the one that is like a status window', await until(async () => /집 · 밤/.test(await box()), 8000), await box());
    await press('[data-easy-status-choose]'); await until(() => page.$('[data-easy-status-candidate]'), 4000);
    if (process.env.SHOT_PICK) await page.screenshot({ path: process.env.SHOT_PICK });
    const candidates = await page.$$eval('[data-easy-status-candidate]', list => list.map(item => item.innerText.replace(/\s+/g, ' ').trim()));
    await page.evaluate(() => [...document.querySelectorAll('[data-easy-status-candidate]')].find(item => /새 글/.test(item.innerText)).querySelector('[data-easy-status-pick]').click());
    ok('다른 것 고르기: both are offered, and what is chosen is shown from then on', candidates.length === 2 && await until(async () => /^새 글 3개 좋아요 3$/.test(await box()), 5000), `${candidates.length} ${await box()}`);
    await send('또', `[폰|7]\n\n글.\n\n${state('학교', '낮', 12, '멍함')}`);
    ok('also in the next answer', await until(async () => /새 글 7개/.test(await box()), 15000), await box());
    net.modelAnswer = `[폰|9]\n\n글.\n\n${state('학교', '낮', 12, '멍함')}`;
    await page.evaluate(() => [...document.querySelectorAll('[data-easy-chat] .risu-chat')].flatMap(item => [...item.querySelectorAll('.button-icon-reroll')]).at(-1).click()); await app.answerYes();
    ok('and when the same answer is written anew', await until(async () => /새 글 9개/.test(await box()), 15000), await box());
    await press('[data-easy-status-choose]'); await sleep(200); await press('[data-easy-status-off]'); await sleep(500);
    ok('이 작품에서는 보지 않기: it is gone', !(await page.$('[data-easy-side-status] [data-easy-status-box]')) && /보지 않기로/.test(await app.text('[data-easy-status-none]')));
    await press('[data-easy-status-choose]'); await sleep(200); await press('[data-easy-status-auto]');
    ok('자동으로 찾기: as at first', await until(async () => /학교 · 낮/.test(await box()), 5000) && await until(async () => !(await readKept())?.[d.chaId], 5000), `${await box()} ${JSON.stringify(await readKept())}`);

    // ---- 폰
    await app.shut();
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await app.open(); await enter(b);
    ok('on a phone: no line over a chat without one', !(await page.$('[data-easy-status-line]')));
    await home(); await enter(a);
    ok('a thin line over a chat that has one, with what stands in it', await until(async () => /^방파제 · 새벽/.test(await app.text('[data-easy-status-words]')), 8000) && await page.$eval('[data-easy-status-line]', item => item.getBoundingClientRect().height) <= 40, await app.text('[data-easy-status-words]'));
    if (process.env.SHOT_PHONE) await page.screenshot({ path: `${process.env.SHOT_PHONE}-1.png` });
    await press('[data-easy-status-toggle]'); await sleep(300);
    const drop = await page.$eval('[data-easy-status-drop]', item => { const box = item.getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth && item.contains(document.elementFromPoint(box.left + 60, box.top + 60)); });
    ok('a press shows it over the chat', drop && /41 \/ 100/.test(await box('[data-easy-status-drop]')));
    if (process.env.SHOT_PHONE) await page.screenshot({ path: `${process.env.SHOT_PHONE}-2.png` });
    await page.keyboard.press('Escape'); await sleep(200);
    ok('Esc puts it back, and the chat stays', !(await page.$('[data-easy-status-drop]')) && Boolean(await page.$('[data-easy-chat]')));
    await openTab();
    const tabs = await page.$$eval('.easy-side-tabs button', list => { const panel = document.querySelector('[data-easy-side] nav').getBoundingClientRect(); return list.map(item => { const box = item.getBoundingClientRect(); return `${item.textContent.trim().split(' ')[0]}${box.right <= panel.right && box.left >= panel.left ? '' : ' (밖)'}`; }).join(); });
    ok('the panel has room for the six tabs', tabs === '대화,상태,작품,이미지,모듈,플러그인', tabs);
    if (process.env.SHOT_PHONE) await page.screenshot({ path: `${process.env.SHOT_PHONE}-3.png` });
    await press('[data-easy-status-strip-switch] button'); await sleep(200); await press('[data-easy-addons-close]'); await sleep(400);
    ok('the line can be turned off on this device', !(await page.$('[data-easy-status-line]')));

    // ---- 바꾸지 않는 것
    const after = (await api.readDb()).db.characters.find(item => item.chaId === a.chaId);
    ok('the work itself is as it was', JSON.stringify(after.customscript) === textBefore && !JSON.stringify(after).includes('bangju-fold'));
    ok('what is sent to the model holds the plain lines of the chat and nothing of the tab', sent.length > 0 && sent.some(body => body.includes('[상태|등대 아래|밤|34|두근거림]')) && !sent.some(body => /상태창 접|data-bangju|x-risu-st/.test(body)), `${sent.length}`);
    ok('no page errors', errors.length === 0, errors.join(' | '));
    await app.browser.close();
})().catch(error => { console.error('CRASHED', error); process.exit(1); });
