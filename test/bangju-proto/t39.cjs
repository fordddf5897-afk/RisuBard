'use strict';
// 낡은 화면의 저장(g52, server/node/bangju/open-pages.cjs): 방주가 앱 밖에서 목록을 바꾼 뒤에는, 그 전에 열려 있던 화면이 무엇을 해도
// (다시 등록하기, 서버 다시 켜기) 저장할 수 없고, 목록을 새로 받아 간 화면은 서버를 다시 켜도 계속 저장할 수 있는지.
//   봇 옮기기(양쪽), 옮기는 도중에 서버가 강제로 꺼진 경우, 앱의 폴더 고치기, 서버가 목록을 못 읽어 되돌린 경우,
//   기록 파일이 없거나 깨진 경우, 기록을 적지 못하는 경우(옮기지 않는다),
//   보관함과 상관없이 두 기기를 같이 쓸 때(다른 기기에서 저장한 뒤의 낡은 화면도 같이 막히고, 쓰고 있는 화면은 막히지 않는지),
//   화면이 목록을 받으려고 기다리는 사이에 다른 화면이 저장한 경우(그 저장이 빠진 목록을 들고 최신으로 치이면 안 된다).
// 사용: node t39.cjs <base> <root> <port> <log>   (seed2.cjs로 봇 60개. 서버는 이 시험이 스스로 껐다 켠다)
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { client, serverHash } = require('./h.cjs');
const [base, root, port, log] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const RECORD = path.join(root, 'bangju/open-pages.json');
const inUse = id => fs.existsSync(path.join(root, 'characters', id));
const kept = id => fs.existsSync(path.join(root, 'risubard/bangju-archive/characters', id));
const serverPid = () => fs.readdirSync('/proc').filter(name => /^\d+$/.test(name)).find(pid => {
    try {
        return fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes('server/node/server.cjs') && fs.readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').includes(`PORT=${port}`);
    } catch { return false; }
});
function stop() { execFileSync(path.join(__dirname, 'stop.sh'), [port]); }
async function start(env = { BANGJU_ARCHIVE_SETTLE: 'now' }) {
    const clean = { ...process.env, ...env };
    for (const name of ['BANGJU_ARCHIVE_SETTLE', 'BANGJU_ARCHIVE_SETTLE_DELAY_MS', 'BANGJU_ARCHIVE_TEST_FAIL_RELOAD']) if (!(name in env)) delete clean[name];
    // (a server that was killed leaves the lock of the data folder behind for a moment)
    for (let attempt = 0; ; attempt++) {
        try { execFileSync(path.join(__dirname, 'srv.sh'), [port, root, log], { env: clean, stdio: 'pipe' }); return; }
        catch (error) { if (attempt >= 8) throw error; await sleep(2000); }
    }
}
const again = async env => { stop(); await start(env); };

(async () => {
    // One sign-in, many pages: each has its own page number like a browser tab (the server allows ten sign-ins in 30 seconds).
    const signedIn = await client(base).login();
    const token = signedIn.headers()['risu-auth'];
    // (a server restart leaves dead pooled connections behind: a request written to one fails before it is processed)
    const reach = async (url, init) => { for (let attempt = 0; ; attempt++) { try { return await fetch(base + url, init); } catch (error) { if (attempt >= 3) throw error; await sleep(150); } } };
    const send = async (url, init) => { const r = await reach(url, init); const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* text only */ } return { status: r.status, json, text: text.slice(0, 200) }; };
    function pageOf(id = require('node:crypto').randomUUID()) {
        const page = Object.create(signedIn);
        const headers = (extra = {}) => ({ 'risu-auth': token, 'x-session-id': id, 'x-user-active': '1', ...extra });
        const own = require('./h.cjs');
        return Object.assign(page, {
            id,
            register: () => send('/api/session', { method: 'POST', headers: headers() }),
            async readDb() {
                const r = await reach('/api/read', { headers: headers({ 'file-path': own.hex(own.DB_KEY) }) });
                const bytes = Buffer.from(await r.arrayBuffer());
                return { status: r.status, etag: r.headers.get('x-db-etag'), db: r.status === 200 ? await own.decodeRisuSave(bytes) : null };
            },
            patchDb: (patch, expectedHash) => send('/api/patch', { method: 'POST', headers: headers({ 'file-path': own.hex(own.DB_KEY), 'content-type': 'application/json' }), body: JSON.stringify({ patch, expectedHash }) }),
            writeDb: (db, etag) => send('/api/write', { method: 'POST', headers: headers({ 'file-path': own.hex(own.DB_KEY), 'content-type': 'application/octet-stream', ...(etag ? { 'x-if-match': etag } : {}) }), body: own.encodeRisuSaveLegacyBuffer(db) }),
            // a save the app makes without the user having done anything (no x-user-active)
            saveByItself: (patch, expectedHash) => send('/api/patch', { method: 'POST', headers: { ...headers({ 'file-path': own.hex(own.DB_KEY), 'content-type': 'application/json' }), 'x-user-active': '0' }, body: JSON.stringify({ patch, expectedHash }) }),
            state: async () => (await send('/api/session/lock-status', { headers: headers() })).json?.state,
            sync: () => send('/api/live-files/sync', { method: 'POST', headers: headers({ 'content-type': 'application/json' }), body: '{}' }),
        });
    }
    // What opening the app in a tab does: register, then take the list.
    async function open(id) {
        const page = pageOf(id);
        await page.register();
        await sleep(5);
        page.has = await page.readDb();
        return page;
    }
    const admin = pageOf();
    // Everything the server has accepted is on the disk after this (it would write by itself a few seconds later).
    const written = async () => { await sleep(100); await admin.post('/api/db/flush'); };
    const move = (ids, direction) => admin.post('/api/bangju/archive/move', { ids, direction });
    const list = async () => (await admin.get('/api/bangju/archive')).json;
    // What the app does when something changed on its screen: a patch, and after a plain "out of step" answer everything it holds.
    let turn = 0;
    async function saves(page) {
        turn += 1;
        const { db } = page.has;
        const next = { ...db, username: `User ${turn}` };
        const patch = await page.patchDb([{ op: 'replace', path: '/username', value: next.username }], serverHash(db));
        let full = null;
        if (patch.status === 409) full = await page.writeDb(next, patch.json?.currentEtag || page.has.etag);
        const accepted = patch.status === 200 || full?.status === 200;
        if (accepted) page.has = await page.readDb();
        return { accepted, how: `patch ${patch.status}${full ? `, full write ${full.status}` : ''}` };
    }
    const refused = answer => !answer.accepted;
    const chatsOf = (db, name) => db.characters.find(bot => bot.name === name)?.chats.length;

    const first = await list();
    const bot = first.active.find(item => item.name === 'Bot 0003');
    const total = first.active.length;

    // ---- 1. a bot is brought back while an older page is open
    ok('setup: a bot goes to the archive', (await move([bot.id], 'archive')).json?.moved?.length === 1 && kept(bot.id));
    const old = await open();
    ok('a page opened after that can save', (await saves(old)).accepted && !old.has.db.characters.some(item => item.name === 'Bot 0003'));
    ok('the bot is brought back', (await move([bot.id], 'restore')).json?.moved?.length === 1 && inUse(bot.id));
    let answer = await saves(old);
    ok('the page that was open is refused right away', refused(answer), answer.how);
    await old.register();
    await sleep(5);
    answer = await saves(old);
    ok('… and still after it registers again (what the app does when its connection comes back)', refused(answer), answer.how);
    ok('the server says "stale" to that page wherever it asks', await old.state() === 'stale' && (await old.sync()).status === 409, `${await old.state()}, ${(await old.sync()).status}`);
    const next = await open();
    ok('a page opened now has the bot and can save', next.has.db.characters.some(item => item.name === 'Bot 0003') && (await saves(next)).accepted && await next.state() !== 'stale');
    await written();
    await again();
    answer = await saves(old);
    ok('after a restart of the server the old page is still refused', refused(answer), answer.how);
    await old.register();
    answer = await saves(old);
    ok('… also when it registers first', refused(answer) && await old.state() === 'stale', answer.how);
    answer = await saves(next);
    ok('the page that has the new list goes on saving after the restart', answer.accepted, answer.how);
    await written();
    let now = await open();
    ok('the bot is there with its chats', chatsOf(now.has.db, 'Bot 0003') === 2 && now.has.db.characters.length === total && inUse(bot.id), `${now.has.db.characters.length} of ${total}`);
    const reloaded = await open(old.id);
    answer = await saves(reloaded);
    ok('the old page loaded again (the same tab, the same number) can save', answer.accepted, answer.how);

    // ---- 2. the other way round: a bot the page still shows is archived
    const holds = await open();
    await move([bot.id], 'archive');
    await sleep(500);
    await again();
    await holds.register();
    answer = await saves(holds);
    await written();
    now = await open();
    ok('a bot that was archived does not come back empty from an old page', refused(answer) && !now.has.db.characters.some(item => item.name === 'Bot 0003') && !inUse(bot.id) && kept(bot.id), answer.how);

    // ---- 3. the app's folders, changed from the archive page
    const made = (await admin.post('/api/bangju/archive/folders/create', { name: '새 폴더' })).json?.folder;
    const some = (await list()).active.slice(0, 2).map(item => item.id);
    const before = await open();
    const put = await admin.post('/api/bangju/archive/app-folders/move', { ids: some, folderId: made.id });
    await again();
    await before.register();
    answer = await saves(before);
    ok('changing the app\'s folders makes the open pages stale in the same way', put.json?.changed === 2 && refused(answer), answer.how);
    now = await open();
    ok('… and the folder is there', now.has.db.characterOrder.some(item => item?.id === made.id && item.data.length === 2) && (await saves(now)).accepted);

    // ---- 4. nothing to move, or no way to write it down
    const calm = await open();
    await move(['no-such-bot'], 'archive');
    answer = await saves(calm);
    ok('a move that moves nothing leaves the open pages alone', answer.accepted, answer.how);
    await written();
    fs.rmSync(RECORD, { recursive: true, force: true });
    fs.mkdirSync(path.join(RECORD, 'in the way'), { recursive: true });
    const stuck = await move([bot.id], 'restore');
    ok('when the record cannot be written, nothing is moved', stuck.status === 500 && kept(bot.id) && !inUse(bot.id) && !fs.existsSync(path.join(root, 'bangju/archive/journal.json')), `${stuck.status} ${stuck.json?.error?.slice(0, 90)}`);
    const stuckFolder = await admin.post('/api/bangju/archive/app-folders/rename', { id: made.id, name: '다른 이름' });
    ok('… and no folder is changed', stuckFolder.status === 500 && JSON.parse(fs.readFileSync(path.join(root, 'settings/app.json'), 'utf8')).characterOrder.some(item => item?.name === '새 폴더'), String(stuckFolder.status));
    fs.rmSync(RECORD, { recursive: true, force: true });

    // ---- 5. the record is gone, or damaged: every page has to load once
    for (const [what, spoil] of [['gone', () => fs.rmSync(RECORD, { force: true })], ['damaged', () => fs.writeFileSync(RECORD, '{"schemaVersion":1,"changedAt":17')], ['something else', () => fs.writeFileSync(RECORD, '{"pages":"all"}')]]) {
        const page = await open();
        const could = (await saves(page)).accepted;
        await written();
        stop(); spoil(); await start();
        const then = await saves(page);
        const back = await open(page.id);
        ok(`the record is ${what}: an open page is refused once, and can save after loading again`, could && refused(then) && (await saves(back)).accepted, then.how);
        await written();
    }

    // ---- 6. the server could not read the list again and put the folders back: a page opened in between has the wrong list
    await again({ BANGJU_ARCHIVE_SETTLE_DELAY_MS: '3000', BANGJU_ARCHIVE_TEST_FAIL_RELOAD: '1' });
    const other = (await list()).active.find(item => item.name === 'Bot 0005');
    const gone = await move([other.id], 'archive');
    const between = await open();
    const lacked = !between.has.db.characters.some(item => item.name === 'Bot 0005');
    for (let wait = 0; wait < 40 && !inUse(other.id); wait++) await sleep(250);
    const rolledBack = inUse(other.id) && !kept(other.id);
    await sleep(500);
    await between.register();
    answer = await saves(between);
    ok('after the folders were put back, a page opened in between is refused', gone.json?.moved?.length === 1 && lacked && rolledBack && refused(answer), `${JSON.stringify({ lacked, rolledBack })} ${answer.how}`);
    await again();
    answer = await saves(between);
    now = await open();
    ok('… also after a restart, and the bot is there', refused(answer) && chatsOf(now.has.db, 'Bot 0005') === 2, answer.how);

    // the same when the record cannot be written while the folders are put back: they are put back all the same, and no old page gets in
    await again({ BANGJU_ARCHIVE_SETTLE_DELAY_MS: '2500', BANGJU_ARCHIVE_TEST_FAIL_RELOAD: '1' });
    await move([other.id], 'archive');
    fs.rmSync(RECORD, { recursive: true, force: true });
    fs.mkdirSync(path.join(RECORD, 'in the way'), { recursive: true });
    const page = await open();
    for (let wait = 0; wait < 40 && !inUse(other.id); wait++) await sleep(250);
    await sleep(500);
    answer = await saves(page);
    fs.rmSync(RECORD, { recursive: true, force: true });
    await again();
    const then = await saves(page);
    ok('the folders are put back even when the record cannot be written, and the pages are refused, also after a restart', inUse(other.id) && !kept(other.id) && refused(answer) && refused(then), `${answer.how}; ${then.how}`);
    await open();

    // ---- 6-1. two devices, nothing to do with the archive: what one of them did is not undone by the page that was open before
    const pc = await open();
    await saves(pc);
    const phone = await open();
    const changes = async page => {
        const { db } = page.has;
        const at = db.characters.findIndex(item => item.name === 'Bot 0007');
        const done = await page.patchDb([
            { op: 'replace', path: `/characters/${at}/desc`, value: '휴대폰에서 고친 설명' },
            { op: 'add', path: `/characters/${at}/chats/-`, value: { id: 'made-on-the-phone', name: '휴대폰에서 만든 대화', note: '', localLore: [], message: [{ role: 'user', data: '휴대폰에서 쓴 말', time: 1 }] } },
            { op: 'replace', path: '/username', value: '휴대폰에서 고친 이름' },
        ], serverHash(db));
        page.has = await page.readDb();
        return done.status;
    };
    const stays = async () => {
        const { db } = await pageOf('').readDb();
        const its = db.characters.find(item => item.name === 'Bot 0007');
        return its.desc === '휴대폰에서 고친 설명' && its.chats.some(chat => chat.id === 'made-on-the-phone') && db.username === '휴대폰에서 고친 이름';
    };
    const phoned = await changes(phone);
    await written();
    ok('setup: a card, a setting and a new chat are changed on the phone', phoned === 200 && await stays(), String(phoned));
    const tries = [];
    const again1 = async how => { const got = await saves(pc); tries.push([how, refused(got), await pc.state() === 'stale', await stays()]); };
    await again1('right away');
    await pc.register(); await sleep(5);
    await again1('after it registers again');
    await again();
    await again1('after a restart');
    await pc.register(); await sleep(5);
    await again1('after a restart and registering again');
    ok('the page that was open on the PC cannot undo that', tries.every(([, ...good]) => good.every(Boolean)), JSON.stringify(tries));
    answer = await saves(phone);
    ok('the phone goes on saving after the restart', answer.accepted, answer.how);
    await again();
    const tablet = await open();
    const quiet = Object.assign(pageOf(tablet.id), { has: tablet.has });
    const itself = await quiet.saveByItself([{ op: 'replace', path: '/username', value: '스스로 한 저장' }], serverHash(tablet.has.db));
    const states = [await phone.state(), await tablet.state()];
    phone.has = await pageOf('').readDb();
    answer = await saves(phone);
    ok('after a restart, a third device that is only opened does not push the phone aside', itself.status === 200 && states.join() === 'active,fresh' && answer.accepted, `${itself.status} ${states} ${answer.how}`);
    answer = await saves(tablet);
    ok('… and is itself refused once the phone has saved', refused(answer), answer.how);
    const back = await open(pc.id);
    ok('the PC can save again after loading', (await saves(back)).accepted);

    // ---- 6-2. a page asks for the list while the server is busy, and another page saves meanwhile: the list it is given lacks that save
    const many = (await list()).active.slice(8, 48).map(item => item.id);
    await move(many, 'archive');
    let writer = null, waiting = null, held = null, lacks = false;
    for (let attempt = 0; attempt < 6 && !lacks; attempt++) {
        writer = await open();
        await saves(writer);
        waiting = pageOf();
        await waiting.register();
        await sleep(5);
        // (tags of archived bots: work that holds the storage queue for a moment, like any slow write on a NAS)
        const busy = admin.post('/api/bangju/archive/tags/edit', { ids: many, mode: 'add', tags: [`t${attempt}`] });
        await sleep(12);
        const reading = waiting.readDb();
        await sleep(12);
        held = await writer.patchDb([{ op: 'replace', path: '/username', value: `held ${attempt}` }], serverHash(writer.has.db));
        waiting.has = await reading;
        await busy;
        lacks = held.status === 200 && waiting.has.db.username !== `held ${attempt}`;
        if (lacks) {
            answer = await saves(waiting);
            now = await pageOf('').readDb();
            ok('a page that was given a list without a save accepted meanwhile is refused, and that save stays', refused(answer) && now.db.username === `held ${attempt}`, `${answer.how}; ${now.db.username}`);
            waiting = await open(waiting.id);
            ok('… and can save after loading again', waiting.has.db.username === `held ${attempt}` && (await saves(waiting)).accepted);
        }
    }
    ok('setup: that did happen (a save accepted while the other page waited for the list)', lacks);
    await move(many, 'restore');

    // ---- 7. the server is killed in the middle of a move
    const everyone = (await list()).active.map(item => item.id);
    const shown = await open();
    const pid = Number(serverPid());
    const moving = move(everyone, 'archive').catch(() => null);
    const store = path.join(root, 'risubard/bangju-archive/characters');
    const already = fs.readdirSync(store).length;
    for (const end = Date.now() + 20000; Date.now() < end;) {
        if (fs.readdirSync(store).length > already) { process.kill(pid, 'SIGKILL'); break; }
        await new Promise(resolve => setImmediate(resolve));
    }
    await moving;
    await sleep(1000);
    const moved = everyone.filter(kept).length;
    ok('the server was killed in the middle of a move', moved > 0 && moved < everyone.length, `${moved} of ${everyone.length} had moved`);
    await start();
    answer = await saves(shown);
    // (another page opens first: the server has read its list again by then, and nothing but the record speaks against the old page)
    now = await open();
    await sleep(5);
    await shown.register();
    const later = await saves(shown);
    await written();
    now = await open();
    ok('the page that was open is refused after that, also when another page has been opened first', refused(answer) && refused(later), `${answer.how}; ${later.how}`);
    ok('every bot is in one place only, and the app\'s list fits', everyone.every(id => inUse(id) !== kept(id)) && now.has.db.characters.length === everyone.length - moved, `${now.has.db.characters.length} in the app, ${moved} in the archive`);
    ok('a page opened now can save', (await saves(now)).accepted);
    const text = fs.readFileSync(RECORD, 'utf8');
    ok('the record holds page numbers and a time, nothing else', JSON.stringify(Object.keys(JSON.parse(text)).sort()) === '["changedAt","holder","pages","schemaVersion"]' && [JSON.parse(text).holder || JSON.parse(text).pages[0], ...JSON.parse(text).pages].every(id => /^[0-9a-f-]{36}$/.test(id)), text.slice(0, 120));
})().catch(error => { console.error('TEST CRASHED', error); process.exit(1); });
