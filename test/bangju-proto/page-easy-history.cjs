'use strict';
// 작품 화면의 "대화 기록"과 "이어하기" — 실제 브라우저와 실제 앱(dist를 먼저 지어 둬야 한다).
//
// 2026-12-18 사용자의 복사본: 작품 화면을 열면 대화 기록과 "이어하기"가 3~5초 뒤에야 나왔다. 화면이 대화마다 RisuBard의
// 미리보기를 묻고 전부 올 때까지 기다렸는데, 이름뿐인 대화(내용이 한 번도 저장되지 않은 대화) 하나의 미리보기가
// 서버에서 3초 넘게 걸렸기 때문이다.
//   · 지금은 방주의 길에 **한 번** 묻고, RisuBard의 미리보기는 묻지 않는지
//   · 이름뿐인 대화가 있어도 대화 기록이 바로 뜨고, 그 대화는 (메시지가 없으니) 목록에 나오지 않는지
//   · 대화 기록의 줄(마지막 메시지, "나:" 표시, 최근 순서)과 "이어하기"가 가장 최근 대화를 여는지
//   · 방주의 길이 말해 주지 못한 대화만 RisuBard의 길로 묻고, 그 답이 늦어도 다른 줄은 먼저 보이는지.
//     "이어하기"는 다 알게 된 뒤에만 나오는지(덜 알고 고르면 엉뚱한 대화가 열린다)
//   · 방주의 길이 없는 서버(옛 서버)에서는 예전 길로 돌아가되, 늦는 대화 하나가 다른 줄을 붙잡지 않는지
//   · 같은 작품을 다시 열면 늦었던 그 대화를 또 묻지 않는지
// 사용: node page-easy-history.cjs <base> <root>   (seed2 자료 12개)
const crypto = require('node:crypto');
const { client, serverHash } = require('./h.cjs');
const { appPage, until, sleep } = require('./app-page.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };

(async () => {
    const api = await client(base).login();
    let read = await api.readDb();
    const at = read.db.characters.findIndex(c => c.name === 'Bot 0001');
    const bot = read.db.characters[at];
    const other = read.db.characters.find(c => c.name === 'Bot 0002');
    const save = (cha, index, message) => fetch(`${base}/api/chat-content/${cha.chaId}/${index}`, { method: 'POST', headers: api.signed({ 'content-type': 'application/json', 'x-chat-id': cha.chats[index].id }), body: JSON.stringify({ id: cha.chats[index].id, name: cha.chats[index].name, message, note: '', localLore: [] }) }).then(r => r.status);
    // chat 0: the older one, ends with the bot; chat 1: the newer one, ends with the user
    const saved = [await save(bot, 0, [{ role: 'user', data: '안녕', time: 1700000000000 }, { role: 'char', data: '어서 와, 여행자.', time: 1700000001000 }]),
        await save(bot, 1, [{ role: 'char', data: '무엇을 도와줄까?', time: 1700000100000 }, { role: 'user', data: '숲으로 가자', time: 1700000200000 }])];
    // a third chat that is only a name in the list: nothing was ever stored for it (what was slow in the user's library)
    read = await api.readDb();
    const shell = { id: crypto.randomUUID(), name: '껍데기 대화', _stub: true };
    const shelled = await api.patchDb([{ op: 'add', path: `/characters/${at}/chats/-`, value: shell }], serverHash(read.db));
    ok('a bot with an older chat, a newer chat and a chat that is only a name is prepared', saved.join() === '200,200' && shelled.status === 200, `${saved.join()} ${shelled.status}`);
    await sleep(6000);

    // what the tab asks of the server, and a way for the test to answer in the server's place
    const asked = [];
    const rule = { lines: null, previewDelayMs: 0, delayOnly: '' };
    const app = await appPage(base, {
        onRequest: (request, url) => {
            const path = url.replace(base, '');
            if (path.startsWith('/api/bangju/chat-lines/')) {
                asked.push(`lines`);
                if (rule.lines === 'missing') { request.respond({ status: 404, contentType: 'application/json', body: '{"error":"Not found"}' }).catch(() => {}); return true; }
                if (rule.lines) { request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(rule.lines) }).catch(() => {}); return true; }
                return false;
            }
            if (path.startsWith('/api/chat-preview/')) {
                const index = path.split('/').pop();
                asked.push(`preview ${index}`);
                if (rule.previewDelayMs && (!rule.delayOnly || rule.delayOnly === index)) { setTimeout(() => request.continue().catch(() => {}), rule.previewDelayMs); return true; }
                return false;
            }
            return false;
        },
    });
    const { page, press } = app;
    const logs = [];
    page.on('console', message => { const words = message.text(); if (words.startsWith('[방주] 대화 기록')) logs.push(words); });
    const rows = () => page.$$eval('#easy-chats-title + ul li', items => items.map(item => item.innerText.replace(/\s+/g, ' ').trim()));
    const names = async () => (await rows()).map(row => row.split(' ')[0] + ' ' + row.split(' ')[1]);
    const resume = () => page.evaluate(() => [...document.querySelectorAll('footer button')].some(button => button.innerText.trim() === '이어하기'));
    const openWork = async id => { await press(`[data-easy-work-card="${id}"]`); return until(() => page.$('[data-easy-work-ai-open]'), 10000); };
    const home = async () => { await press('button[aria-label="뒤로"]'); await until(() => page.$('[data-easy-home]'), 8000); await sleep(300); };

    ok('the app opens', await app.open());
    await page.evaluate(() => localStorage.setItem('tos2', 'true'));
    await sleep(1500);

    // 1. the ordinary case: one question to 방주's way, none to RisuBard's preview
    asked.length = 0;
    const t0 = Date.now();
    await openWork(bot.chaId);
    const shown = await until(async () => ((await rows()).length >= 2 && await resume() ? rows() : null), 8000);
    const took = Date.now() - t0;
    await sleep(1200);
    ok('the work\'s page asks 방주\'s way once and RisuBard\'s preview not at all', asked.filter(item => item === 'lines').length === 1 && asked.filter(item => item.startsWith('preview')).length === 0, asked.join(', '));
    ok('the history shows the two chats with messages, the newer first, "나:" before the user\'s own words — and the chat that is only a name is not in it', Boolean(shown) && shown.length === 2
        && shown[0].startsWith('Chat 2') && shown[0].includes('나: 숲으로 가자') && shown[1].startsWith('Chat 1') && shown[1].includes('어서 와, 여행자.') && !(shown.join(' ').includes('껍데기 대화')), JSON.stringify(shown));
    ok('the history and "이어하기" are there quickly even though the bot has a chat that is only a name', took < 3000 && await resume(), `${took}ms`);
    ok('one line in the console tells how the chats came out, without a name or a word of any chat', logs.length === 1 && /^\[방주\] 대화 기록: 물은 것 3개 · 서버 색인 3개 · 내용 있음 2 · 비어 있음 1\(파일 없음 [01]\) · 색인에 없음 0 · 못 읽음 0 · \d+ms$/.test(logs[0])
        && !/Chat|숲|여행자|껍데기/.test(logs[0]), logs.join(' | '));
    // "이어하기" opens the newest chat
    await page.evaluate(() => [...document.querySelectorAll('footer button')].find(button => button.innerText.trim() === '이어하기').click());
    await until(() => page.$('.risu-chat[data-chat-index]'), 20000);
    await sleep(800);
    const opened = await page.evaluate(() => document.querySelector('[data-easy-chat]')?.innerText || '');
    ok('"이어하기" opens the newest chat', opened.includes('숲으로 가자') && !opened.includes('어서 와, 여행자.'), opened.replace(/\s+/g, ' ').slice(0, 160));
    await press('button[aria-label="뒤로"]');
    await sleep(800);
    if (await page.$('[data-easy-work-ai-open]')) await home(); else await until(() => page.$('[data-easy-home]'), 8000);

    // 2. a chat the server's list does not have at all: taken for empty, and RisuBard's (slow) way is not taken for it
    ok('the app opens anew (every chat is an empty place again)', await app.open());
    await sleep(1500);
    rule.lines = { ready: true, known: true, listed: 2, more: false, chats: [
        { id: bot.chats[0].id, state: 'last', lastMessage: { role: 'char', data: '어서 와, 여행자.', time: 1700000001000 } },
        { id: bot.chats[1].id, state: 'last', lastMessage: { role: 'user', data: '숲으로 가자', time: 1700000200000 } }] };
    asked.length = 0;
    await openWork(bot.chaId);
    const absent = await until(async () => ((await rows()).length >= 2 ? rows() : null), 8000);
    await sleep(1200);
    ok('a chat that the server\'s list does not have is not shown and is not asked about the slow way', Boolean(absent) && absent.length === 2 && asked.filter(item => item.startsWith('preview')).length === 0 && await resume(), `${JSON.stringify(absent)} / ${asked.join(', ')}`);
    await home();

    // 3. a chat 방주's way could not read: only that one is asked RisuBard's way; its late answer does not hold the other lines back
    ok('the app opens anew', await app.open());
    await sleep(1500);
    rule.lines = { ready: true, known: true, listed: 3, more: false, chats: [
        { id: bot.chats[0].id, state: 'unread', why: 'CHECKSUM_MISMATCH' },
        { id: bot.chats[1].id, state: 'last', lastMessage: { role: 'user', data: '숲으로 가자', time: 1700000200000 } },
        { id: shell.id, state: 'empty', why: 'no-files' }] };
    rule.previewDelayMs = 3500;
    asked.length = 0;
    const t1 = Date.now();
    await openWork(bot.chaId);
    const early = await until(async () => ((await rows()).length >= 1 ? rows() : null), 3000);
    const earlyAt = Date.now() - t1;
    const resumeEarly = await resume();
    const late = await until(async () => ((await rows()).length >= 2 && await resume() ? rows() : null), 9000);
    const lateAt = Date.now() - t1;
    ok('the line the server could tell is shown at once; the one it could not read is asked RisuBard\'s way (that one only) and joins when its answer comes', Boolean(early) && early.length === 1 && early[0].startsWith('Chat 2') && earlyAt < 2500
        && Boolean(late) && late.length === 2 && late[1].startsWith('Chat 1') && late[1].includes('어서 와, 여행자.') && lateAt >= 3000 && asked.filter(item => item.startsWith('preview')).join() === 'preview 0',
        `early ${earlyAt}ms ${JSON.stringify(early)} / late ${lateAt}ms ${JSON.stringify(late)} / ${asked.join(', ')}`);
    ok('"이어하기" waits until every chat is known (picking the newest from a part of them could open the wrong chat)', resumeEarly === false && await resume(), `early ${resumeEarly}`);
    await home();
    // the same work again: the chat that had to be asked the slow way is not asked again
    asked.length = 0;
    await openWork(other.chaId);
    await sleep(800);
    await home();
    asked.length = 0;
    const t2 = Date.now();
    await openWork(bot.chaId);
    const again = await until(async () => ((await rows()).length >= 2 && await resume() ? rows() : null), 6000);
    const againAt = Date.now() - t2;
    await sleep(600);
    ok('coming back to the work after another one, the chat that was slow is not asked again and the whole history is there at once', Boolean(again) && again.length === 2 && againAt < 2500 && asked.filter(item => item.startsWith('preview')).length === 0, `${againAt}ms / ${asked.join(', ')}`);
    await home();

    // 4. a server without 방주's way (an older server): the old road, but a late chat does not hold the others back
    ok('the app opens anew', await app.open());
    await sleep(1500);
    rule.lines = 'missing';
    rule.previewDelayMs = 3500;
    rule.delayOnly = '2';
    asked.length = 0;
    logs.length = 0;
    const t3 = Date.now();
    await openWork(bot.chaId);
    const oldEarly = await until(async () => ((await rows()).length >= 2 ? rows() : null), 3000);
    const oldEarlyAt = Date.now() - t3;
    const oldResumeEarly = await resume();
    const oldLate = await until(async () => (await resume() ? rows() : null), 9000);
    const oldLateAt = Date.now() - t3;
    ok('without 방주\'s way every chat is asked RisuBard\'s way as before — and the lines that came are shown without waiting for the slow one', Boolean(oldEarly) && oldEarly.length === 2 && oldEarlyAt < 2500
        && asked.filter(item => item.startsWith('preview')).sort().join() === 'preview 0,preview 1,preview 2' && logs.length === 1 && logs[0].startsWith('[방주] 대화 기록: 방주의 길을 쓰지 못해 앱의 길로 3개를 묻습니다'),
        `${oldEarlyAt}ms ${JSON.stringify(oldEarly)} / ${asked.join(', ')} / ${logs.join(' | ')}`);
    ok('there too "이어하기" comes only when all are known, and the chat that is only a name stays out', oldResumeEarly === false && Boolean(oldLate) && oldLate.length === 2 && oldLateAt >= 3000, `early ${oldResumeEarly} / ${oldLateAt}ms ${JSON.stringify(oldLate)}`);

    ok('no script errors', app.errors.length === 0, app.errors.join(' | '));
    await app.browser.close();
})().catch(error => { console.error('TEST CRASHED', error); process.exit(1); });
