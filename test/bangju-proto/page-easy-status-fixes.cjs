'use strict';
// 상태창 검수에서 찾아 고친 것(g55)과, 전에는 시험이 놓치던 고장을 실제 앱에서 본다. (단위 시험으로 볼 수 있는 것은 statusChoices · statusFind · statusHunt의 시험에, 상태창 찾기의 것은 page-easy-status-hunt.cjs에 있다)
//   · 사본: 상태 탭을 열거나 앞 턴으로 가도 대화 안의 고르는 칸이 그대로인지, 소리와 영상은 사본에 없는지, 둘째 버튼을 누르면 둘째 버튼이 눌리는지
//   · 접기: 접은 상태창이 며칠 안 나와도 다른 상자를 접지 않는지, 작품이 붙여 둔 속성이 남는지, 답을 쓰는 동안에는 접지 않는지, 아카라이브용 복사에 내용이 들어가는지, 폰의 한 줄에서는 펼쳐진 모양인지
//   · 고른 것: 서버의 답이 늦어도 뒤집히지 않는지, 저장하지 못하면 되돌아가고 그렇게 말하는지, 한 번만 보내는지, 저장은 되고 답만 끊겼으면 그대로 두는지
//   · 대화 칸의 글이 쉬지 않고 바뀌어도 새 상태창이 나오는지, 다른 대화로 가면 앞 대화의 것이 남지 않는지
//   · 자동 번역: 앞 턴으로 가도 번역을 새로 시키지 않는지, 이미 번역된 턴은 번역된 채로 나오는지, 답마다 글 상자가 둘이어도 번역되지 않은 앞 턴까지 가는지, 접은 뒤에 번역을 꺼도 접히는지
//   · 새로운 이미지 처리(베타): 화면에 없던 앞 턴의 그림도 주소를 찾는지
//   (접은 뒤에 상태창의 항목이 달라지는 것은 page-easy-status-fold.cjs)
// 사용: node page-easy-status-fixes.cjs <base> <root>   (seed2.cjs로 봇 12개를 만들어 둔 서버에서)
const { client, serverHash } = require('./h.cjs');
const { appPage, until, sleep, SUB_MODEL_OPS } = require('./app-page.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };

const message = (role, data, at) => ({ role, data, chatId: `m-${role}-${at}`, time: 1700000000000 + at * 1000 });
const talk = (texts, from) => texts.flatMap((text, at) => [message('user', `말 ${at + 1}`, from + at * 2 + 1), message('char', text, from + at * 2 + 2)]);
// (`from`: later than that. The work opens with the chat that was written in last)
const chat = (id, name, texts, from = 1000) => ({ id, name, note: '', localLore: [], fmIndex: -1, message: talk(texts, from) });
const rule = (comment, taken, out) => ({ comment, in: taken, out, type: 'editdisplay', ableFlag: false });

// two boxes to choose from, by a name of its own in each answer ("tab$1") or by the same one in all of them ("tab")
const tabs = name => '<style>.one, .two { display: none } .hud input:nth-of-type(1):checked ~ .one, .hud input:nth-of-type(2):checked ~ .two { display: block }</style>'
    + `<div class="hud"><input type="radio" name="${name}" checked><input type="radio" name="${name}"><div class="one">장소: 교실 $1</div><div class="two">소지품: 표</div><div>시간: 밤</div><div>호감도: $1 / 100</div><audio controls src="/none.mp3"></audio><button risu-trigger="rest">쉬기</button><button risu-trigger="walk">걷기</button></div>`;
const state = '<div class="st" role="note" aria-label="미카의 상태" tabindex="-1"><div>장소: $1</div><div>시간: 밤</div><div>호감도: $2 / 100</div></div>';
const phone = '<div class="talk"><div class="you">지금 시간 돼</div><div class="me">응 왜</div></div>';
const PICTURE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const KEPT = Buffer.from('cache/bangju-status.json').toString('hex');

(async () => {
    const api = await client(base).login();
    const got = await api.readDb(); const db = got.db;
    const [a, b, c, d, e, f, g] = db.characters;
    const plain = { customscript: [], modules: [], triggerscript: [], firstMessage: '안녕.', desc: '', chatPage: 0 };
    const numbered = (count, make) => Array.from({ length: count }, (_, at) => make(at + 1));
    Object.assign(a, plain, { name: '칸이 든 상태창', customscript: [rule('상태창', '\\[칸\\|(\\d+)\\]', tabs('tab$1'))], chats: [chat('ca', '대화', numbered(3, turn => `이야기 ${turn}.\n\n[칸|${turn}]`))] });
    Object.assign(b, plain, { name: '이름이 같은 칸', customscript: [rule('상태창', '\\[칸\\|(\\d+)\\]', tabs('tab'))], chats: [chat('cb', '대화', numbered(40, turn => `이야기 ${turn}.${turn > 25 && turn < 40 ? '' : `\n\n[칸|${turn}]`}`))] });
    Object.assign(c, plain, { name: '접는 작품', customscript: [rule('상태창', '\\[상태\\|(.+?)\\|(\\d+)\\]', state), rule('메신저', '\\[폰\\]', phone), rule('그림', '\\[그림\\]', '<img src="/slow.png">')], chats: [chat('cc', '처음 대화', ['[상태|항구|10]\n\n글.', '[그림]\n\n글.\n\n[상태|등대|20]']), chat('cc2', '빈 대화', numbered(12, turn => (turn === 12 ? '아무 일도 없었다.' : '조용했다.')), 0), chat('cc3', '메신저만', ['글.\n\n[폰]', '글.\n\n[폰]', '글.\n\n[폰]'], 100)] });
    const english = turn => `Story ${turn}.\n\n\`\`\`\nPlace: Forest ${turn}\nTime: Night\nHealth: ${turn}/100\n\`\`\``;
    Object.assign(d, plain, { name: '번역하는 작품', chats: [chat('cd', '대화', numbered(40, english))] });
    Object.assign(e, plain, { name: '고르는 작품', customscript: [rule('상태창', '\\[상태\\|(.+?)\\|(\\d+)\\]', state), rule('쪽지', '\\[쪽지\\]', '<div class="memo"><div>새 쪽지 3개</div></div>')], chats: [chat('ce', '대화', ['[쪽지]\n\n글.\n\n[상태|집|1]', '[쪽지]\n\n글.\n\n[상태|학교|2]'])] });
    // two code boxes in each answer, the status window is the second
    Object.assign(f, plain, { name: '상자 둘을 번역하는 작품', chats: [chat('cf', '대화', numbered(40, turn => `Story ${turn}.\n\n\`\`\`\nMemo: Lamp ${turn}\nLine: ${turn}\n\`\`\`\n\nStory.\n\n\`\`\`\nPlace: Forest ${turn}\nTime: Night\nHealth: ${turn}/100\n\`\`\``))] });
    // a picture named by an asset alone; only the last turn and those that are not on the page at first have one
    const picture = db.characters.flatMap(one => one.additionalAssets ?? []).find(([, file]) => /^assets\//.test(file))?.[1] ?? 'assets/none.png';
    Object.assign(g, plain, { name: '그림이 든 상태창', additionalAssets: [['mika_smile.png', picture, 'png']], customscript: [rule('상태창', '\\[상태\\|(.+?)\\|(\\d+)\\]', '<div class="st"><img src="mika_smile.png"><div>장소: $1</div><div>시간: 밤</div><div>호감도: $2 / 100</div></div>')], chats: [chat('cg', '대화', numbered(40, turn => `이야기 ${turn}.${turn > 25 && turn < 40 ? '' : `\n\n[상태|숲 ${turn}|${turn}]`}`))] });
    const wrote = await api.writeDb(db, got.etag);
    const patched = await api.patchDb([...SUB_MODEL_OPS, { op: 'add', path: '/language', value: 'ko' }, { op: 'add', path: '/maxContext', value: 200000 }, { op: 'add', path: '/translator', value: '' }, { op: 'add', path: '/translatorType', value: 'llm' }, { op: 'add', path: '/autoTranslate', value: false }], serverHash((await api.readDb()).db));
    const readKept = async () => { const answer = await fetch(`${base}/api/read`, { headers: api.headers({ 'file-path': KEPT }) }); const text = await answer.text(); return text ? JSON.parse(text) : {}; };

    // `file.read`, `file.write`: how the requests for the file of the choices are answered (null: as usual, a number: that much later, false: not at all, 'lost': written, but the connection breaks before the answer, 'cut': the connection breaks before it is written)
    const file = { read: null, write: null, writes: 0 };
    const words = { Place: '장소', Time: '시간', Health: '체력', Forest: '숲', Night: '밤', Story: '이야기', Memo: '쪽지', Line: '줄', Lamp: '등불' };
    let translated = 0;
    const app = await appPage(base, { onRequest: (request, url) => {
        const kept = request.headers()['file-path'] === KEPT ? (/\/api\/write$/.test(url) ? 'write' : /\/api\/read$/.test(url) ? 'read' : '') : '';
        if (kept) {
            if (kept === 'write') file.writes++;
            if (file[kept] === null) return false;
            if (kept === 'write' && file.write === 'cut') request.abort('connectionreset').catch(() => {});
            else if (kept === 'write' && file.write === 'lost') fetch(url, { method: request.method(), headers: request.headers(), body: request.postData() }).then(() => request.abort('connectionreset')).catch(() => {});
            else if (file[kept] === false) request.respond({ status: 500, contentType: 'application/json', body: '{"error":"no"}' }).catch(() => {});
            // (a write reaches the server later; what is read is read now, and only its answer comes later)
            else sleep(kept === 'write' ? file.write : 0).then(() => fetch(url, { method: request.method(), headers: request.headers(), body: request.postData() })).then(async answer => { const body = Buffer.from(await answer.arrayBuffer()); const headers = Object.fromEntries([...answer.headers].filter(([name]) => !/^(content-encoding|content-length|transfer-encoding|connection)$/.test(name))); setTimeout(() => request.respond({ status: answer.status, headers, body }).catch(() => {}), kept === 'read' ? file.read ?? 0 : 0); });
            return true;
        }
        if (/\/slow\.png$/.test(url)) { setTimeout(() => request.respond({ status: 200, contentType: 'image/png', body: PICTURE }).catch(() => {}), 1200); return true; }
        // a translation that a model is asked for
        if (request.method() === 'POST' && /\/proxy2$/.test(url) && /translat/i.test(request.postData() ?? '')) {
            translated++;
            const asked = JSON.parse(request.postData()).messages.at(-1).content;
            const content = asked.replace(/Place|Time|Health|Forest|Night|Story|Memo|Line|Lamp/g, word => words[word]);
            request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }] }) }).catch(() => {});
            return true;
        }
        return false;
    } });
    const { page, press, net, errors } = app;
    ok('the app opens', wrote.status === 200 && patched.status === 200 && await app.open(), `${wrote.status} ${patched.status}`);

    const flat = text => text.replace(/\s+/g, ' ').trim();
    const enter = async one => { await app.openWork(one.chaId); await sleep(500); await page.evaluate(() => { const buttons = [...document.querySelectorAll('[data-easy-detail] button')]; (buttons.find(item => /이어서/.test(item.textContent)) ?? buttons.find(item => item.textContent.includes('대화'))).click(); }); await until(() => page.$('[data-easy-chat] textarea.text-input-area'), 15000); await until(() => page.$('[data-easy-chat] .chattext [data-painter-body] *'), 8000); await sleep(700); };
    const home = async () => { await press('[data-easy-go-home]'); await until(() => page.$('[data-easy-home]'), 8000); await sleep(300); };
    const send = async (text, answer) => { net.modelAnswer = answer; await page.$eval('[data-easy-chat] textarea.text-input-area', box => box.focus()); await page.keyboard.type(text); await page.keyboard.press('Enter'); };
    const openTab = async () => { if (!(await page.$('[data-easy-side]'))) await press('[data-easy-addons-handle]'); await until(() => page.$('[data-easy-addons-tab="status"]'), 8000); await press('[data-easy-addons-tab="status"]'); return until(() => page.$('[data-easy-side-status]'), 5000); };
    const box = async (where = '[data-easy-side-status]') => flat(await page.$eval(`${where} [data-easy-status-box]`, item => item.innerText).catch(() => ''));
    const turn = async () => flat(await page.$eval('[data-easy-status-turn]', item => item.innerText).catch(() => ''));
    const back = async () => { const was = await turn(); await press('[data-easy-status-back]'); await until(async () => !(await page.$('[data-easy-status-back] .animate-spin')) && (await turn() !== was || await page.$('[data-easy-status-back][disabled]')), 20000); };
    // what is folded in each answer that is drawn, newest last
    const folded = () => page.$$eval('[data-easy-chat] .risu-chat[data-chat-index]', list => list.filter(item => Number(item.dataset.chatIndex) % 2 === 1).sort((x, y) => x.dataset.chatIndex - y.dataset.chatIndex).map(item => item.querySelector('[data-bangju-fold="closed"]')?.className.replace('x-risu-', '') || '-').join());
    const chosen = () => page.$$eval('[data-easy-chat] .chattext input[type="radio"]', list => list.map(item => Number(item.checked)).join(''));
    const fold = () => press('[data-easy-status-fold] button');
    const switched = () => page.$eval('[data-easy-status-fold] button', item => item.getAttribute('aria-checked')).catch(() => '');

    // ---- 사본이 대화 안의 것을 건드리지 않는지
    await enter(a);
    const atFirst = await chosen();
    await openTab(); await sleep(400);
    ok('opening the tab leaves the boxes chosen in the chat as they are (4-1)', atFirst === '101010' && await chosen() === atFirst && /장소: 교실 3/.test(await box()), `${atFirst} ${await chosen()} ${await box()}`);
    await page.$eval('[data-easy-side-status] input[type="radio"]:nth-of-type(2)', item => item.click()); await sleep(150);
    ok('and one chosen in the tab is chosen there alone', /소지품: 표/.test(await box()) && !/교실/.test(await box()) && await chosen() === atFirst, `${await box()} ${await chosen()}`);
    ok('sound is not played twice: it stands in the chat only (4-8)', await page.evaluate(() => document.querySelectorAll('[data-easy-chat] .chattext audio').length) === 3 && !(await page.$('[data-easy-side-status] audio, [data-easy-side-status] video')));
    await page.evaluate(() => { window.__pressed = []; for (const item of document.querySelectorAll('[data-easy-chat] .risu-chat[data-chat-index="5"] [risu-trigger]')) item.addEventListener('click', () => window.__pressed.push(item.textContent)); });
    await page.$eval('[data-easy-side-status] [risu-trigger="walk"]', item => item.click()); await sleep(200);
    ok('the second button of the work presses the second one in the chat (4-8)', await page.evaluate(() => window.__pressed.join()) === '걷기', await page.evaluate(() => window.__pressed.join()));

    await home(); await enter(b); await openTab(); await sleep(400);
    const named = await chosen();
    await back();
    ok('nor does an earlier turn that is not on the page (4-1)', await turn() === '턴 25' && /장소: 교실 25/.test(await box()) && named.includes('1') && await chosen() === named, `${await turn()} ${named} ${await chosen()}`);

    // ---- 접기: 며칠 안 나온 상태창
    await home(); await enter(c); await openTab();
    const attributes = () => page.$$eval('[data-easy-chat] .x-risu-st', list => list.map(item => [item.getAttribute('role'), item.getAttribute('aria-label'), item.getAttribute('tabindex')].join('/')).join(' '));
    const own = await attributes();
    await fold();
    ok('대화에서는 접기 folds the status windows', await until(async () => await folded() === 'st,st', 5000), await folded());
    ok('the folded one can be pressed, and the tab has it unfolded, as the work wrote it (3-3)', /button\/접어 둔 상태창 펼치기\/0/.test(await attributes()) && await page.$eval('[data-easy-side-status] .x-risu-st', item => [item.getAttribute('role'), item.getAttribute('aria-label'), item.getAttribute('tabindex'), item.hasAttribute('data-bangju-fold')].join('/')) === 'note/미카의 상태/-1/false');
    await until(async () => (await readKept())[c.chaId]?.folds, 6000);
    ok('and what was folded is remembered with it', (await readKept())[c.chaId]?.folds?.keys?.join() === '장소,시간,호감도' && !(await readKept())[c.chaId]?.pick, JSON.stringify(await readKept()));
    for (const step of [3, 4, 5]) { await send('응', `글 ${step}.\n\n[폰]`); await until(() => page.$(`[data-easy-chat] .risu-chat[data-chat-index="${step * 2 - 1}"] .x-risu-talk`), 15000); await sleep(500); }
    ok('three answers with another box and no status window: that box is not folded, the status windows still are (2-2)', await folded() === 'st,st,-,-,-', await folded());
    ok('and the tab goes on showing the last status window', /장소: 등대/.test(await box()) && await turn() === '턴 2 · 최신', `${await turn()} ${await box()}`);

    // ---- 아카라이브용 복사
    const copyArca = async (index, inMenu = false) => {
        await page.evaluate(() => { window.__copied = null; navigator.clipboard.write = async ([item]) => { window.__copied = { html: await (await item.getType('text/html')).text(), plain: await (await item.getType('text/plain')).text() }; }; });
        const at = `[data-easy-chat] .risu-chat[data-chat-index="${index}"]`;
        if (inMenu) { await press(`${at} .button-icon-menu`); await until(() => page.$('.mobile-message-flyout .button-icon-copy-arca'), 4000); await press('.mobile-message-flyout .button-icon-copy-arca'); }
        else await press(`${at} .button-icon-copy-arca`);
        await until(() => page.evaluate(() => window.__copied), 20000); await sleep(400);
        return page.evaluate(() => window.__copied);
    };
    // (its picture takes a while to be read, and something else in the chat changes meanwhile)
    const clock = on => page.evaluate(start => { if (!start) { clearInterval(window.__clock); document.getElementById('clock').remove(); return; } const item = document.createElement('div'); item.id = 'clock'; document.querySelector('[data-easy-chat] [data-lorebook-dock-host]').append(item); window.__clock = setInterval(() => { item.textContent = String(Date.now()); }, start); }, on);
    await clock(300);
    let copy = await copyArca(3);
    await clock(0);
    ok('아카라이브용 복사 of a folded one has what stands in it, and nothing of the fold (3-1)', /장소: 등대/.test(copy?.plain ?? '') && !/상태창 접어 둠|펼치기/.test(copy?.html ?? ''), flat(copy?.plain ?? '').slice(0, 120));
    ok('and it is folded again after that', await folded() === 'st,st,-,-,-', await folded());

    const openChat = async name => { await press('[data-easy-addons-tab="chat"]'); await sleep(400); await page.evaluate(wanted => [...document.querySelectorAll('[data-easy-side-chat] *')].findLast(item => item.children.length === 0 && item.textContent.trim() === wanted).click(), name); };
    await openChat('메신저만'); await until(async () => (await page.$$('[data-easy-chat] .chattext .x-risu-talk')).length === 3, 10000); await sleep(900);
    ok('nor is it in another chat of the work that has no status window at all (2-2)', await folded() === '-,-,-', await folded());
    await openChat('처음 대화'); await until(async () => /^st,st/.test(await folded()), 10000); await openTab();

    // ---- 쉬지 않고 바뀌는 글
    await clock(80);
    await sleep(500);
    await send('응', '글.\n\n[상태|옥상|30]');
    await until(() => page.$('[data-easy-chat] .risu-chat[data-chat-index="11"] .x-risu-st'), 15000);
    ok('a text in the chat that never stands still does not hold the tab up (3-4)', await until(async () => /장소: 옥상/.test(await box()), 5000), await box());
    await clock(0);
    await fold(); await sleep(400);
    ok('switched off: what the work had written on its box is there again (3-3)', own === 'note/미카의 상태/-1 note/미카의 상태/-1' && await attributes() === `${own} note/미카의 상태/-1`, await attributes());
    await until(async () => !(await readKept())[c.chaId], 6000);

    // ---- 같은 작품의 다른 대화
    await openChat('빈 대화');
    ok('another chat of the same work, without one: nothing of the first chat stays (4-8)', await until(async () => /아무 일도 없었다/.test(await app.text('[data-easy-chat] .risu-chat[data-chat-index="23"]')), 10000) && await until(async () => !(await page.$('[data-easy-addons-tab="status"]')), 5000));
    await openChat('처음 대화');
    await until(() => page.$('[data-easy-addons-tab="status"]'), 8000);

    // ---- 고른 것: 늦은 답, 저장하지 못할 때
    await home(); await enter(e); await openTab(); await sleep(300);
    const inChat = () => page.$$eval('[data-easy-chat] [data-bangju-fold="closed"]', list => list.length);
    file.write = 2500; file.writes = 0;
    await fold(); await sleep(300);
    // (the chat is entered anew while the write is on its way)
    await home(); await enter(e); await openTab(); await sleep(900);
    ok('chosen, and the chat entered anew before it is written: it stays chosen (1-2)', await switched() === 'true' && await inChat() === 2, `${await switched()} ${await inChat()}`);
    file.write = null; await until(async () => (await readKept())[e.chaId]?.fold, 6000); await sleep(400);
    ok('and so it is written', (await readKept())[e.chaId]?.fold === true && await switched() === 'true');
    file.read = 3000;
    await home(); await enter(e); await openTab(); await until(() => page.$('[data-easy-status-fold]'), 8000); await fold();
    await sleep(4500); file.read = null;
    ok('chosen before the answer of the server is there: that answer does not turn it back (1-2)', await switched() === 'false' && await inChat() === 0, `${await switched()} ${await inChat()}`);
    await until(async () => !(await readKept())[e.chaId], 8000);
    const saidSo = () => page.evaluate(() => /선택한 내용을 저장하지 못해서 이전 상태로 되돌렸습니다/.test(document.body.innerText));
    file.write = 'lost'; file.writes = 0;
    await fold(); await until(async () => (await readKept())[e.chaId]?.fold, 6000); await sleep(1500); file.write = null;
    ok('written down, but the answer never came: it stays chosen, and nothing is said about it (g55-5)', await switched() === 'true' && await inChat() === 2 && file.writes === 1 && !(await saidSo()) && (await readKept())[e.chaId]?.fold === true, `${await switched()} ${await inChat()} writes ${file.writes} ${await saidSo()}`);
    await fold(); await until(async () => !(await readKept())[e.chaId], 8000);
    ok('and what is chosen after that is written down as well (g55-5)', await switched() === 'false' && !(await readKept())[e.chaId] && !(await saidSo()));
    file.write = 'cut'; file.writes = 0;
    await fold();
    ok('the connection breaks before it is written: it goes back, and says so (g55-5)', await until(saidSo, 12000) && await switched() === 'false' && await inChat() === 0 && file.writes === 1 && !(await readKept())[e.chaId], `${await switched()} ${await inChat()} writes ${file.writes}`);
    await until(async () => !(await saidSo()), 12000);
    file.write = false; file.writes = 0;
    await fold();
    ok('not written down: it goes back at once, and that is what it says (1-3)', await until(saidSo, 8000) && await switched() === 'false' && await inChat() === 0 && file.writes === 1, `${await switched()} ${await inChat()} writes ${file.writes}`);
    file.write = null;
    await press('[data-easy-status-choose]'); await until(() => page.$('[data-easy-status-candidate]'), 4000);
    await page.evaluate(() => [...document.querySelectorAll('[data-easy-status-candidate]')].find(item => /새 쪽지/.test(item.innerText)).querySelector('[data-easy-status-pick]').click());
    ok('the next choice does not bring the failed one along (1-4)', await until(async () => /새 쪽지 3개/.test(await box()), 5000) && await until(async () => (await readKept())[e.chaId]?.pick, 6000) && !(await readKept())[e.chaId].fold && await switched() === 'false' && await inChat() === 0, JSON.stringify((await readKept())[e.chaId]));

    // ---- 폰: 접은 작품의 한 줄, 메뉴에 든 복사
    await home(); await enter(c); await openTab(); await until(() => page.$('[data-easy-status-fold]'), 8000); await fold(); await until(async () => (await readKept())[c.chaId]?.fold, 6000);
    await app.shut();
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await app.open(); await enter(c);
    await until(async () => /옥상/.test(await app.text('[data-easy-status-words]')) && await inChat() > 0, 8000);
    // (looked at once more, now that it is folded in the chat)
    await page.evaluate(() => { const item = document.createElement('i'); document.querySelector('[data-easy-chat] [data-lorebook-dock-host]').append(item); item.remove(); }); await sleep(600);
    await press('[data-easy-status-toggle]'); await sleep(400);
    ok('on a phone, folded in the chat: the line opens to the whole of it (4-8)', /장소: 옥상 시간: 밤 호감도: 30 \/ 100/.test(await box('[data-easy-status-drop]')) && !(await page.$('[data-easy-status-drop] [data-bangju-fold]')), await box('[data-easy-status-drop]'));
    await page.keyboard.press('Escape'); await sleep(200);
    copy = await copyArca(11, true);
    ok('아카라이브용 복사 out of the menu of an answer (3-1)', /장소: 옥상/.test(copy?.plain ?? '') && !/상태창 접어 둠/.test(copy?.html ?? '') && await until(async () => await page.$('[data-easy-chat] .risu-chat[data-chat-index="11"] [data-bangju-fold="closed"]'), 3000), flat(copy?.plain ?? '').slice(0, 120));

    // ---- 자동 번역
    // the settings are changed from outside, while the app is shut
    const settings = async changes => { await app.shut(); await sleep(8000); const own = await client(base).login(); const answer = await own.patchDb(Object.entries(changes).map(([name, value]) => ({ op: 'add', path: `/${name}`, value })), serverHash((await own.readDb()).db)); await sleep(1500); await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 }); return answer.status === 200 && await app.open(); };
    ok('automatic translation is switched on', await settings({ translator: 'ko', autoTranslate: true }));
    await enter(d); await openTab();
    ok('the tab shows the translated one', await until(async () => /장소: 숲 40/.test(await box()), 20000), await box());
    await until(async () => { const was = translated; await sleep(2500); return was === translated; }, 40000);
    const drawnFirst = await page.$$eval('[data-easy-chat] .risu-chat[data-chat-index]', list => Math.min(...list.map(item => Number(item.dataset.chatIndex)).filter(item => item >= 0)));
    const firstTurn = Math.ceil(drawnFirst / 2) + 1;
    const before = translated; const steps = 40 - firstTurn + 3;
    for (let step = 0; step < steps; step++) await back();
    ok('going back past what is on the page asks no model for a translation, and goes on (2-1)', translated === before && await turn() === `턴 ${40 - steps}` && (await box()).includes(`Forest ${40 - steps}`), `${translated - before} more; ${await turn()} ${await box()}; first drawn ${drawnFirst}`);
    // (folded while its labels are translated: they are others when the translation is off again)
    await fold(); await until(async () => (await readKept())[d.chaId]?.folds, 6000);
    const foldedAsTranslated = (await readKept())[d.chaId]?.folds?.keys?.join();
    await home(); await enter(f); await openTab();
    ok('the tab shows the second of two code boxes, translated', await until(async () => /장소: 숲 40/.test(await box()), 20000), await box());
    await until(async () => { const was = translated; await sleep(2500); return was === translated; }, 40000);
    const two = translated;
    for (let step = 0; step < steps; step++) await back();
    ok('with two code boxes in each answer it goes on past the translated turns too (g55-4)', translated === two && await turn() === `턴 ${40 - steps}` && (await box()).includes(`Place: Forest ${40 - steps}`), `${translated - two} more; ${await turn()} ${await box()}`);
    ok('nothing is left behind of what was drawn out of sight', (await page.$$('body > .chattext, body > [data-painter-body]')).length === 0);

    // ---- 답을 쓰는 동안
    ok('answers come piece by piece', await settings({ translator: '', autoTranslate: false, useStreaming: true, newImageHandlingBeta: true }));
    await enter(d); await openTab();
    ok('folded while it was translated, and the translation is off now: still folded, and the tab has the last one (g55-2)', foldedAsTranslated === '장소,시간,체력' && await until(async () => await inChat() > 5, 5000) && await page.$$eval('[data-easy-chat] .chattext pre', list => list.every(item => item.closest('[data-bangju-fold]'))) && /Place: Forest 40/.test(await box()), `${foldedAsTranslated} ${await inChat()} ${await box()}`);
    await home(); await enter(g); await openTab();
    const pictureIn = where => page.$eval(`${where} img`, item => item.getAttribute('src')).catch(() => '');
    await until(async () => /asset/.test(await pictureIn('[data-easy-chat] .x-risu-st')), 8000);
    const inPlace = await pictureIn('[data-easy-chat] .x-risu-st');
    await back();
    ok('a picture named by an asset has its address in a turn that is not on the page too (g55-9)', await turn() === '턴 25' && /asset/.test(inPlace) && await pictureIn('[data-easy-side-status] [data-easy-status-box]') === inPlace, `${await turn()} ${inPlace} ${await pictureIn('[data-easy-side-status] [data-easy-status-box]')}`);
    await home();
    await enter(c); await openTab(); await until(async () => await inChat() > 0, 8000);
    await page.evaluate(() => {
        const real = window.fetch;
        window.fetch = async (input, init) => {
            if (!/\/proxy2$/.test(String(input?.url ?? input))) return real(input, init);
            const encoder = new TextEncoder(); const parts = ['글.\n\n', '[상태|다락|40]', '\n\n바람이', ' 불었다.', ' 노을이', ' 졌다.', ' 끝.'];
            return new Response(new ReadableStream({ async start(control) { for (const part of parts) { control.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: part } }] })}\n\n`)); await new Promise(done => setTimeout(done, 400)); } control.enqueue(encoder.encode('data: [DONE]\n\n')); control.close(); } }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
        };
        window.__seen = [];
        setInterval(() => { const item = document.querySelector('[data-easy-chat] .risu-chat[data-chat-index="13"] .x-risu-st'); if (item) window.__seen.push(`${/끝\./.test(item.closest('.chattext').innerText) ? 'done' : 'writing'}:${item.hasAttribute('data-bangju-fold') ? 'folded' : 'open'}`); }, 40);
    });
    await send('응', '');
    const last = '[data-easy-chat] .risu-chat[data-chat-index="13"] [data-bangju-fold="closed"]';
    const foldedAtEnd = await until(() => page.$(last), 20000); await sleep(600);
    const seen = await page.evaluate(() => { const list = window.__seen; return { writing: list.filter(item => item === 'writing:open').length, tooSoon: list.filter(item => item === 'writing:folded').length }; });
    ok('while an answer is being written its status window stands open, and is folded when it is done (4-8)', Boolean(foldedAtEnd) && seen.writing > 10 && seen.tooSoon === 0, JSON.stringify(seen));

    ok('no page errors', errors.length === 0, errors.join(' | '));
    await app.browser.close();
})().catch(error => { console.error('CRASHED', error); process.exit(1); });
