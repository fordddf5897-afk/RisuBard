'use strict';
// 대화에서는 접기가 기억하는 상태창(g55)을 실제 앱에서 본다. 상태창의 항목이 바뀌어도 따라가는 것과, 다른 상자를 접지 않는 것은 서로 반대쪽이라 여기서 같이 본다.
//   · 따라가기: 접은 뒤에 항목이 달라져도(다른 사람의 것, 한 줄씩 늘어남) 상태 탭이 새 턴을 보여 주고 새 상태창도 접히는지 — 글 상자, 표, 줄로 적은 것, 클래스가 없는 상자
//   · 같은 작품의 다른 대화에 항목이 다른 상태창이 있어도 접히는지. 접기를 껐다 켜지 않아도, 원래 대화의 것도 그대로 접히는지
//   · 다른 상자는 접지 않기: 상태창 없는 답이 이어질 때(상태창이 글 상자일 때와 클래스가 있는 상자일 때), 상태창과 나란히 서 있는 상자, 상태창 말이 든 다른 제목의 상자
//   · 접은 채 `자동으로 찾기`를 눌러도 기억한 것이 남는지, 직접 고른 것에서 자동으로 돌리면 그 자리의 것을 다시 기억하는지
//   · 따라가는 것을 스스로 적지 않는지(적으면 다른 기기에 열려 있던 화면의 저장이 막힌다)
// 사용: node page-easy-status-fold.cjs <base> <root>   (seed2.cjs로 봇 12개를 만들어 둔 서버에서)
const { client, serverHash } = require('./h.cjs');
const { appPage, until, sleep, SUB_MODEL_OPS } = require('./app-page.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };

const message = (role, data, at) => ({ role, data, chatId: `m-${role}-${at}`, time: 1700000000000 + at * 1000 });
// (`from`: later than that. The work opens with the chat that was written in last)
const chat = (id, name, texts, from = 1000) => ({ id, name, note: '', localLore: [], fmIndex: -1, message: texts.flatMap((text, at) => [message('user', `말 ${at + 1}`, from + at * 2 + 1), message('char', text, from + at * 2 + 2)]) });
const rule = (comment, taken, out) => ({ comment, in: taken, out, type: 'editdisplay', ableFlag: false });
const code = lines => `\`\`\`\n${lines.join('\n')}\n\`\`\``;
const LABELS = ['장소', '시간', '날씨', '기분', '복장', '소지품', '목표', '체력', '관계'];

// the four kinds that have nothing but their labels to be known by
const FORMS = {
    code: (who, n) => code([`${who} 기분: 좋음 ${n}`, `${who} 복장: 외투`]),
    table: (who, n) => `| ${who} 기분 | 좋음 ${n} |\n| --- | --- |\n| ${who} 복장 | 외투 |`,
    text: (who, n) => `- ${who} 기분: 좋음 ${n}\n- ${who} 복장: 외투\n- ${who} 체력: ${n}`,
    box: (who, n) => `<div><div>${who} 기분: 좋음 ${n}</div><div>${who} 복장: 외투</div></div>`,
};
const state = (place, n) => code(['[상태창]', `장소: ${place}`, '시간: 밤', `체력: ${n}/100`]);
const phone = code(['[메신저]', '미카: 어디야', '노아: 학교', '시간: 오후 3시']);
const todo = code(['[할 일]', '목표: 표 구하기', '장소: 매표소', '보상: 3000원']);
const KEPT = Buffer.from('cache/bangju-status.json').toString('hex');

(async () => {
    const api = await client(base).login();
    const got = await api.readDb(); const db = got.db;
    const [a, b, c, d, e, f, g, h] = db.characters;
    const plain = { customscript: [], modules: [], triggerscript: [], firstMessage: '안녕.', desc: '', chatPage: 0 };
    const kinds = Object.keys(FORMS);
    [a, b, c, d].forEach((one, at) => Object.assign(one, plain, { name: `항목이 바뀌는 ${kinds[at]}`, chats: [chat(`c-${kinds[at]}`, '대화', [1, 2].map(n => `글.\n\n${FORMS[kinds[at]]('미카', n)}`))] }));
    Object.assign(e, plain, { name: '한 줄씩 느는 작품', chats: [
        chat('ce', '늘어난 대화', [4, 5, 6, 7, 8, 9].map(count => `글.\n\n${code(LABELS.slice(0, count).map(label => `${label}: ${count}`))}`)),
        chat('ce3', '여러 번 바뀐 대화', [...Array(2).fill(LABELS.slice(0, 4)), ...Array(3).fill(['마나', '레벨', '골드']), ...Array(7).fill(['목표', '체력', '관계'])].map((labels, at) => `글.\n\n${code(labels.map(label => `${label}: ${at + 1}`))}`), 0),
        chat('ce2', '다른 대화', [1, 2].map(n => `글.\n\n${code([`마나: ${n}`, `레벨: ${n}`, '골드: 30'])}`), 0),
    ] });
    Object.assign(f, plain, { name: '글 상자 상태창', chats: [
        chat('cf', '대화', [state('항구', 1), state('등대', 2), phone, `${phone}\n\n글.`, phone]),
        chat('cf2', '할 일', [state('집', 1), state('학교', 2), todo, todo, todo], 0),
        chat('cf3', '메신저만', [phone, phone, phone], 0),
        chat('cf4', '나란히', [1, 2, 3].map(n => `${state('숲', n)}\n\n글.\n\n${code([`마나: ${n}`, `레벨: ${n}`, '골드: 30'])}`), 0),
    ] });
    Object.assign(g, plain, { name: '클래스가 있는 상태창', customscript: [rule('상태창', '\\[상태\\|(.+?)\\|(\\d+)\\]', '<div class="st"><div>장소: $1</div><div>시간: 밤</div><div>호감도: $2 / 100</div></div>'), rule('메신저', '\\[폰\\]', '<div class="talk"><div class="you">지금 시간 돼</div><div class="me">응 왜</div></div>')], chats: [chat('cg', '대화', ['[상태|항구|10]\n\n글.', '글.\n\n[상태|등대|20]'])] });
    Object.assign(h, plain, { name: '두 상자', chats: [chat('ch', '대화', [1, 2].map(n => `${code(['오늘의 운세', `행운의 숫자 ${n}`])}\n\n글.\n\n${state('집', n)}`))] });
    const wrote = await api.writeDb(db, got.etag);
    const patched = await api.patchDb([...SUB_MODEL_OPS, { op: 'add', path: '/language', value: 'ko' }, { op: 'add', path: '/maxContext', value: 200000 }], serverHash((await api.readDb()).db));
    const readKept = async () => { const answer = await fetch(`${base}/api/read`, { headers: api.headers({ 'file-path': KEPT }) }); const text = await answer.text(); return text ? JSON.parse(text) : {}; };

    let writes = 0;
    const app = await appPage(base, { onRequest: (request, url) => { if (request.headers()['file-path'] === KEPT && /\/api\/write$/.test(url)) writes++; return false; } });
    const { page, press, net, errors } = app;
    ok('the app opens', wrote.status === 200 && patched.status === 200 && await app.open(), `${wrote.status} ${patched.status}`);

    const flat = text => text.replace(/\s+/g, ' ').trim();
    const enter = async one => { await app.openWork(one.chaId); await sleep(500); await page.evaluate(() => { const buttons = [...document.querySelectorAll('[data-easy-detail] button')]; (buttons.find(item => /이어서/.test(item.textContent)) ?? buttons.find(item => item.textContent.includes('대화'))).click(); }); await until(() => page.$('[data-easy-chat] textarea.text-input-area'), 15000); await until(() => page.$('[data-easy-chat] .chattext [data-painter-body] *'), 8000); await sleep(700); };
    const home = async () => { await press('[data-easy-go-home]'); await until(() => page.$('[data-easy-home]'), 8000); await sleep(300); };
    const send = async (at, answer) => { net.modelAnswer = answer; await page.$eval('[data-easy-chat] textarea.text-input-area', item => item.focus()); await page.keyboard.type('응'); await page.keyboard.press('Enter'); await until(() => page.$(`[data-easy-chat] .risu-chat[data-chat-index="${at * 2 - 1}"] .chattext [data-painter-body] *`), 15000); await sleep(900); };
    const openTab = async () => { if (!(await page.$('[data-easy-side]'))) await press('[data-easy-addons-handle]'); await until(() => page.$('[data-easy-addons-tab="status"]'), 8000); await press('[data-easy-addons-tab="status"]'); return until(() => page.$('[data-easy-side-status]'), 5000); };
    const openChat = async (name, text) => { await press('[data-easy-addons-tab="chat"]'); await sleep(400); await page.evaluate(wanted => [...document.querySelectorAll('[data-easy-side-chat] *')].findLast(item => item.children.length === 0 && item.textContent.trim() === wanted).click(), name); await until(() => page.evaluate(wanted => [...document.querySelectorAll('[data-easy-chat] .chattext')].some(item => item.textContent.includes(wanted)), text), 10000); await sleep(900); };
    const box = async () => flat(await page.$eval('[data-easy-side-status] [data-easy-status-box]', item => item.innerText).catch(() => ''));
    const turn = async () => flat(await page.$eval('[data-easy-status-turn]', item => item.innerText).catch(() => ''));
    // how many are folded in each answer that is drawn, newest last
    const folded = () => page.$$eval('[data-easy-chat] .risu-chat[data-chat-index]', list => list.filter(item => Number(item.dataset.chatIndex) % 2 === 1).sort((x, y) => x.dataset.chatIndex - y.dataset.chatIndex).map(item => item.querySelectorAll('[data-bangju-fold="closed"]').length).join(''));
    // the first words of what is folded, in the last answer that has something folded
    const foldedText = () => page.$$eval('[data-easy-chat] [data-bangju-fold="closed"]', list => list.map(item => item.textContent.replace(/\s+/g, ' ').trim().slice(0, 24)).join(' / '));
    const fold = () => press('[data-easy-status-fold] button');
    const switched = () => page.$eval('[data-easy-status-fold] button', item => item.getAttribute('aria-checked')).catch(() => '');
    const settled = async (one, check) => until(async () => check((await readKept())[one.chaId]), 6000);

    // ---- 접은 뒤에 항목이 달라짐
    for (const [at, one] of [a, b, c, d].entries()) {
        const kind = kinds[at];
        await enter(one); await openTab();
        await fold();
        const before = await until(async () => await folded() === '11', 5000);
        await settled(one, own => own?.folds);
        writes = 0;
        await send(3, `글.\n\n${FORMS[kind]('노아', 3)}`);
        ok(`${kind}: folded, and then it tells of somebody else: the tab has the new one, and that one is folded too (g55-1)`, before && await until(async () => await folded() === '111', 4000) && /노아 기분:? ?\|? ?좋음 3/.test(await box()) && await turn() === '턴 3 · 최신' && !(await page.$('[data-easy-status-older]')), `${await folded()} ${await turn()} ${await box()}`);
        if (kind === 'code') {
            ok('nothing is written down for that by itself', writes === 0 && (await readKept())[one.chaId].folds.keys.join() === '미카 기분,미카 복장', `${writes}`);
            await home(); await enter(one); await openTab();
            ok('the chat entered anew: the same (g55-1)', await until(async () => await folded() === '111', 4000) && /노아 기분: 좋음 3/.test(await box()), `${await folded()} ${await box()}`);
        }
        await home();
    }

    // ---- 한 줄씩 늘어남, 다른 대화의 다른 항목
    // (folded when it had four lines: written down here as the app writes it)
    const kept = await readKept();
    await app.shut();
    const outside = await client(base).login();
    await outside.readDb();
    const wroteKept = await fetch(`${base}/api/write`, { method: 'POST', headers: outside.headers({ 'file-path': KEPT, 'content-type': 'application/octet-stream' }), body: JSON.stringify({ ...kept, [e.chaId]: { fold: true, folds: { kind: 'code', look: '', keys: LABELS.slice(0, 4) } } }) });
    ok('the app opens again', wroteKept.status === 200 && await app.open(), `${wroteKept.status}`);
    await enter(e); await openTab();
    ok('one that got a line more each time, from four to nine: all of them are folded, and the tab has the last (g55-1)', await until(async () => await folded() === '111111', 4000) && /관계: 9/.test(await box()) && await turn() === '턴 6 · 최신', `${await folded()} ${await turn()} ${await box()}`);
    writes = 0;
    await openChat('다른 대화', '마나: 2'); await openTab();
    ok('another chat of the work, with one that has other lines: folded there too (g55-2)', await until(async () => await folded() === '11', 4000) && await switched() === 'true' && /마나: 2/.test(await box()), `${await folded()} ${await switched()} ${await box()}`);
    await openChat('여러 번 바뀐 대화', '관계: 12');
    ok('one that became another one twice, long ago: all of it is folded (g55-1)', await until(async () => await folded() === '1'.repeat(12), 4000), await folded());
    await openChat('늘어난 대화', '관계: 9'); await openTab();
    ok('and those of the first chat stay folded, with nothing written down between (g55-2)', await until(async () => await folded() === '111111', 4000) && writes === 0, `${await folded()} ${writes}`);
    await home();

    // ---- 다른 상자는 접지 않기: 글 상자 상태창
    await enter(f); await openTab().catch(() => {});
    // (the last three answers have none, so the tab is not there by itself: folding is turned on in the chat where two stand side by side)
    await openChat('나란히', '체력: 3'); await openTab();
    ok('two code boxes side by side: the tab has the status window', /장소: 숲/.test(await box()), await box());
    await fold(); await until(async () => /1/.test(await folded()), 5000); await sleep(400);
    ok('only that one is folded, not the box beside it', await folded() === '111' && !/마나/.test(await foldedText()), `${await folded()} ${await foldedText()}`);
    await openChat('대화', '장소: 등대');
    ok('a status window in a code box, then three answers with another code box: that one is not folded (2-2)', await until(async () => await folded() === '11000', 4000), `${await folded()} ${await foldedText()}`);
    await openTab();
    ok('and the tab goes on showing the last status window (2-2)', /장소: 등대/.test(await box()) && await turn() === '턴 2 · 최신' && await page.$('[data-easy-status-older]'), `${await turn()} ${await box()}`);
    await openChat('할 일', '매표소');
    ok('nor is a box with a heading of its own, although it has labels like a status window (2-2)', await until(async () => await folded() === '11000', 4000), `${await folded()} ${await foldedText()}`);
    await openChat('메신저만', '어디야');
    ok('nor is anything in a chat that has no status window at all (2-2)', await folded() === '000', `${await folded()} ${await foldedText()}`);
    await openChat('나란히', '체력: 3');
    ok('and back where it was turned on it is as before', await until(async () => await folded() === '111', 4000) && !/마나/.test(await foldedText()), `${await folded()} ${await foldedText()}`);
    await home();

    // ---- 접은 채 자동으로 찾기를 누름: 클래스가 있는 상자
    await enter(g); await openTab(); await fold(); await until(async () => await folded() === '11', 5000);
    await settled(g, own => own?.folds);
    await press('[data-easy-status-choose]'); await until(() => page.$('[data-easy-status-auto]'), 4000); await press('[data-easy-status-auto]'); await sleep(1500);
    ok('자동으로 찾기 on one that is found by itself already: what is folded stays remembered (g55-3)', (await readKept())[g.chaId]?.fold === true && Boolean((await readKept())[g.chaId]?.folds) && await folded() === '11' && await switched() === 'true', JSON.stringify((await readKept())[g.chaId]));
    for (const at of [3, 4, 5]) await send(at, `글 ${at}.\n\n[폰]`);
    ok('so three answers with another box and no status window leave that box as it is (g55-3, 2-2)', await folded() === '11000' && /장소: 등대/.test(await box()), `${await folded()} ${await box()}`);
    await press('[data-easy-status-choose]'); await until(() => page.$('[data-easy-status-off]'), 4000); await press('[data-easy-status-off]'); await settled(g, own => own?.off);
    await press('[data-easy-status-choose]'); await until(() => page.$('[data-easy-status-auto]'), 4000); await press('[data-easy-status-auto]'); await settled(g, own => !own?.off); await sleep(500);
    ok('the same after 이 작품에서는 보지 않기 and back (g55-3)', await folded() === '11000' && Boolean((await readKept())[g.chaId]?.folds), `${await folded()} ${JSON.stringify((await readKept())[g.chaId])}`);
    await home();

    // ---- 직접 고른 것에서 자동으로
    await enter(h); await openTab();
    await press('[data-easy-status-choose]'); await until(() => page.$('[data-easy-status-candidate]'), 4000);
    await page.evaluate(() => [...document.querySelectorAll('[data-easy-status-candidate]')].find(item => /운세/.test(item.innerText)).querySelector('[data-easy-status-pick]').click());
    await until(async () => /운세/.test(await box()), 5000); await fold(); await settled(h, own => own?.fold && own.pick);
    const picked = await foldedText();
    await press('[data-easy-status-choose]'); await until(() => page.$('[data-easy-status-auto]'), 4000); await press('[data-easy-status-auto]'); await settled(h, own => !own?.pick); await sleep(600);
    ok('from one chosen by hand back to 자동으로 찾기: the one found now is folded, and remembered (g55-3)', /운세/.test(picked) && await folded() === '11' && /상태창/.test(await foldedText()) && !/운세/.test(await foldedText()) && (await readKept())[h.chaId]?.folds?.keys?.join() === '장소,시간,체력' && /장소: 집/.test(await box()), `${picked} | ${await foldedText()} ${JSON.stringify((await readKept())[h.chaId])}`);

    ok('no page errors', errors.length === 0, errors.join(' | '));
    await app.browser.close();
})().catch(error => { console.error('CRASHED', error); process.exit(1); });
