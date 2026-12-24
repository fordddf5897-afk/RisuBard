'use strict';
// 보관된 봇의 그림 지키기, 나머지 길(g52):
//   · 보관된 봇(휴지통의 봇도)과 그림을 같이 쓰는 봇을 앱에서 지울 때, 봇 가져오기를 되돌릴 때 그림이 남는지. 그림 목록을 못 읽으면 아무것도 안 지우는지
//   · 불러온 직후, 서버가 목록을 다시 읽기 전에 그림 정리가 돌아도 남는지. 그 사이에 서버가 다시 켜져도(강제로 꺼져도), 목록을 못 읽어 되돌려도
//   · 앱이 그림을 하나씩 지워 달라고 할 때(앱이 시작할 때의 자동 정리)도 남고, 안 쓰는 그림은 전처럼 지워지는지
//   · 완전히 지운 봇의 그림 이름표가 남지 않고, 정리한 그림이 서버를 다시 켜도 돌아오지 않는지
// 사용: node t40.cjs <base> <root> <port> <log>   (seed2.cjs로 봇 12개. 서버는 이 시험이 스스로 껐다 켠다)
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { client, loseFromStore } = require('./h.cjs');
const [base, root, port, log] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const REFERENCES = path.join(root, 'risubard/bangju-archive/references');
const linksOf = id => { try { return fs.readdirSync(path.join(root, 'bangju/archive/assets', id)).sort(); } catch { return []; } };
const listOf = id => path.join(REFERENCES, `${id}.json`);
async function again(env = { BANGJU_ARCHIVE_SETTLE: 'now' }, signal = 'TERM') {
    const clean = { ...process.env, ...env };
    for (const name of ['BANGJU_ARCHIVE_SETTLE', 'BANGJU_ARCHIVE_SETTLE_DELAY_MS', 'BANGJU_ARCHIVE_TEST_FAIL_RELOAD']) if (!(name in env)) delete clean[name];
    execFileSync(path.join(__dirname, 'stop.sh'), [port, signal]);
    for (let attempt = 0; ; attempt++) {
        try { execFileSync(path.join(__dirname, 'srv.sh'), [port, root, log], { env: clean, stdio: 'pipe' }); return; }
        catch (error) { if (attempt >= 8) throw error; await sleep(2000); }
    }
}
const LATER = { BANGJU_ARCHIVE_SETTLE_DELAY_MS: '6000' };

(async () => {
    const signedIn = await client(base).login();
    const token = signedIn.headers()['risu-auth'];
    const { DB_KEY, hex, decodeRisuSave, encodeRisuSaveLegacyBuffer } = require('./h.cjs');
    const reach = async (url, init) => { for (let attempt = 0; ; attempt++) { try { return await fetch(base + url, init); } catch (error) { if (attempt >= 3) throw error; await sleep(150); } } };
    const answerOf = async response => { const text = await response.text(); let json = null; try { json = JSON.parse(text); } catch { /* text only */ } return { status: response.status, json, text: text.slice(0, 200) }; };
    // A page of the app: it registers and takes the list. `bare`: a caller that gives no page number (the server lets those through),
    // to look at the picture cleanup by itself, without the refusal of pages that have not loaded.
    function caller(id) {
        let cookie = '';
        const headers = (extra = {}) => ({ 'risu-auth': token, ...(id ? { 'x-session-id': id, 'x-user-active': '1' } : {}), ...extra });
        const page = {
            async sign() { const r = await reach('/api/session', { method: 'POST', headers: headers() }); cookie = (r.headers.get('set-cookie') || '').split(';')[0]; return page; },
            async readDb() { const r = await reach('/api/read', { headers: headers({ 'file-path': hex(DB_KEY) }) }); const bytes = Buffer.from(await r.arrayBuffer()); return { etag: r.headers.get('x-db-etag'), db: await decodeRisuSave(bytes) }; },
            async writeDb(db, etag) { return answerOf(await reach('/api/write', { method: 'POST', headers: headers({ 'file-path': hex(DB_KEY), 'content-type': 'application/octet-stream', 'x-if-match': etag }), body: encodeRisuSaveLegacyBuffer(db) })); },
            async get(url, extra = {}) { return answerOf(await reach(url, { headers: headers(extra) })); },
            async post(url, body = {}) { return answerOf(await reach(url, { method: 'POST', headers: headers({ 'content-type': 'application/json' }), body: JSON.stringify(body) })); },
            async bytes(url) { return Buffer.from(await (await reach(url, { headers: headers() })).arrayBuffer()); },
            async asset(name) { const r = await reach(`/api/asset/${hex(`assets/${name}`)}`, { headers: { cookie } }); await r.arrayBuffer(); return r.status; },
        };
        return page;
    }
    const open = async () => { const page = await caller(crypto.randomUUID()).sign(); await sleep(5); page.has = await page.readDb(); return page; };
    const bare = await caller('').sign();
    const move = (ids, direction) => bare.post('/api/bangju/archive/move', { ids, direction });
    const pictures = async names => { const codes = []; for (const name of names) codes.push(await bare.asset(name)); return codes.join(); };
    const all = async (names, code) => (await pictures(names)) === names.map(() => code).join();
    // Deletes a bot in the app and waits until the server has written it down.
    async function drop(name) {
        const page = await open();
        const { db, etag } = page.has;
        db.characters = db.characters.filter(bot => bot.name !== name);
        const { status } = await page.writeDb(db, etag);
        await sleep(500);
        return status === 200;
    }
    // The same card once more, as another bot. There is only one such copy at a time: nothing else in the app uses its pictures.
    const card = structuredClone((await open()).has.db.characters.find(bot => bot.name === 'Bot 0003'));
    async function addCopy() {
        const page = await open();
        const { db, etag } = page.has;
        db.characters.push({ ...structuredClone(card), chaId: crypto.randomUUID(), name: 'Copy', chats: [{ name: 'Chat 1', note: '', localLore: [], message: [{ role: 'user', data: '안녕', time: 1 }] }] });
        const { status } = await page.writeDb(db, etag);
        await sleep(500);
        return status === 200;
    }
    const png = Buffer.from('89504e470d0a1a0a' + '00'.repeat(64), 'hex');
    // Puts pictures into the app's store (each part starts with its pictures there, whatever happened in the part before).
    const put = async names => { for (const name of names) await reach('/api/write', { method: 'POST', headers: { 'risu-auth': token, 'file-path': hex(`assets/${name}`), 'content-type': 'application/octet-stream' }, body: Buffer.concat([png, Buffer.from(name)]) }); };
    const id = {};
    for (const bot of (await bare.get('/api/bangju/archive')).json.active) id[bot.name] = bot.id;
    const three = ['bot3.png', 'extra-bot3.png'];
    const six = ['bot6.png', 'extra-bot6.png'];
    const nine = ['bot9.png', 'extra-bot9.png'];
    const twelve = ['bot12.png', 'extra-bot12.png', 'chatonly-12.png'];

    // ---- 1. a bot in use shares its pictures with an archived one, and is deleted in the app
    ok('setup: the same card twice, one of them archived', await addCopy() && (await move([id['Bot 0003']], 'archive')).json?.moved?.length === 1 && await all(three, 200));
    ok('deleting the one in use leaves the pictures of the archived bot', await drop('Copy') && await all(three, 200), await pictures(three));
    ok('… and they are in the app\'s full backup', (await bare.bytes('/api/backup/export')).includes(Buffer.from('\0\0\0bot3')));
    await put(three);
    await bare.post('/api/bangju/archive/trash', { ids: [id['Bot 0003']] });
    ok('the same for a bot in the archive\'s trash', await addCopy() && await drop('Copy') && await all(three, 200), await pictures(three));
    const undoImport = async () => {
        const mark = crypto.randomUUID();
        await bare.post('/api/assets/import-rollback/prepare', { id: mark });
        return bare.post('/api/assets/import-rollback', { id: mark, keys: three.map(name => `assets/${name}`) });
    };
    await put(three);
    let undone = await undoImport();
    ok('undoing an import does not take them either', undone.status === 200 && await all(three, 200), `${undone.status} ${JSON.stringify(undone.json)} ${await pictures(three)}`);
    await put(three);
    const kept = fs.readFileSync(listOf(id['Bot 0003']));
    // (the server remembers a list it has read for a while: started again, it has to read this one)
    const spoil = async () => { fs.writeFileSync(listOf(id['Bot 0003']), '{"schemaVersion":1,"ass'); await again(); await bare.sign(); };
    await put(['nobody.png']);
    await spoil();
    ok('when the archive\'s picture list cannot be read, nothing is deleted', await addCopy() && await drop('Copy') && await all(three, 200), await pictures(three));
    await put(three);
    undone = await undoImport();
    ok('… also when an import is undone', undone.status === 200 && await all(three, 200), `${undone.status} ${await pictures(three)}`);
    // the app's own cleanup when it starts (nodeOnlyAutoCleanAssets) deletes picture by picture: page-autoclean.cjs looks at it in the real app
    const asked = async names => { const page = await open(); const codes = []; for (const name of names) codes.push((await page.get('/api/remove', { 'file-path': hex(`assets/${name}`) })).status); return codes.join(); };
    await put(three);
    let told = await asked([...three, 'nobody.png']);
    ok('… and when the app asks to delete pictures one by one', told === '200,200,200' && await all([...three, 'nobody.png'], 200), `${told} ${await pictures([...three, 'nobody.png'])}`);
    fs.writeFileSync(listOf(id['Bot 0003']), kept);
    await put(three);
    told = await asked(three);
    ok('asked to delete a picture of an archived bot, the server says yes and keeps it', told === '200,200' && await all(three, 200), `${told} ${await pictures(three)}`);
    told = await asked(['nobody.png', ...six]);
    ok('a picture nobody uses is deleted as before, and one in use is refused as before', told === '200,409,409' && await bare.asset('nobody.png') === 404 && await all(six, 200), `${told} ${await pictures(['nobody.png', ...six])}`);
    ok('a picture no archived bot uses still goes with its bot', await drop('Bot 0006') && await all(six, 404), await pictures(six));

    // ---- 2. deleted for good: the archive's own names for the pictures go too
    await put(three);
    await addCopy();
    const before = linksOf(id['Bot 0003']).length;
    const purged = await bare.post('/api/bangju/archive/trash/purge', { ids: [id['Bot 0003']] });
    ok('deleting a bot for good lets go of its picture names', before === 2 && purged.json?.count === 1 && linksOf(id['Bot 0003']).length === 0 && !fs.existsSync(listOf(id['Bot 0003'])), `${before} → ${linksOf(id['Bot 0003']).length}`);
    ok('its pictures stay while a bot in use needs them', (await (await open()).post('/api/db/orphans/cleanup')).json?.assets?.count === 0 && await all(three, 200), await pictures(three));
    ok('and go with that bot', await drop('Copy') && await all(three, 404), await pictures(three));
    await again();
    await bare.sign();
    ok('they do not come back when the server starts again', await all(three, 404), await pictures(three));
    // the only copy left is the archive's (an earlier version could delete the app's): it goes back to the app's store, for the app's cleanup to judge
    await move([id['Bot 0009']], 'archive');
    await loseFromStore(root, { remove: key => reach('/api/remove', { headers: { 'risu-auth': token, 'file-path': hex(key) } }) }, nine.map(name => `assets/${name}`));
    const lost = await pictures(nine);
    await bare.post('/api/bangju/archive/trash', { ids: [id['Bot 0009']] });
    await bare.post('/api/bangju/archive/trash/purge', { ids: [id['Bot 0009']] });
    ok('a picture only the archive still had is handed to the app, not destroyed', lost === '404,404' && linksOf(id['Bot 0009']).length === 0 && await all(nine, 200), `${lost} → ${await pictures(nine)}`);
    ok('… where one cleanup is enough', (await (await open()).post('/api/db/orphans/cleanup')).json?.assets?.count === 2 && await all(nine, 404), await pictures(nine));

    // ---- 3. a cleanup right after a restore, before the server has read its list again
    const clean = () => bare.post('/api/db/orphans/cleanup');
    await move([id['Bot 0012']], 'archive');
    fs.writeFileSync(listOf(id['Bot 0012']), '{"schemaVersion":1,"ass');
    await again(LATER);
    await bare.sign();
    await put(twelve);
    // (its picture list is damaged here: that must not keep the bot from coming back, and it is made again)
    let back = await move([id['Bot 0012']], 'restore');
    let cleaned = await clean();
    ok('a cleanup inside the gap leaves the pictures of the bot that just came back', back.json?.moved?.length === 1 && back.json.settle === 'pending' && cleaned.status === 200 && cleaned.json.assets.count === 0 && await all(twelve, 200), `${JSON.stringify(cleaned.json?.assets)} ${await pictures(twelve)}`);
    for (let wait = 0; wait < 60 && (await bare.get('/api/bangju/archive/status')).json.settle.bots; wait++) await sleep(250);
    await sleep(300);
    cleaned = await clean();
    ok('after the server has read its list the bot protects them itself, and nothing is left behind', !fs.existsSync(listOf(id['Bot 0012'])) && cleaned.json?.assets?.count === 0 && await all(twelve, 200), await pictures(twelve));

    for (const [how, signal] of [['restarted', 'TERM'], ['killed', 'KILL']]) {
        await again();
        await move([id['Bot 0012']], 'archive');
        await again(LATER);
        await bare.sign();
        await put(twelve);
        back = await move([id['Bot 0012']], 'restore');
        const inGap = fs.existsSync(listOf(id['Bot 0012']));
        await again(LATER, signal);
        await bare.sign();
        cleaned = await clean();
        ok(`the server is ${how} inside the gap: a cleanup still leaves them`, back.json?.moved?.length === 1 && inGap && cleaned.status === 200 && cleaned.json.assets.count === 0 && await all(twelve, 200), `${JSON.stringify(cleaned.json?.assets)} ${await pictures(twelve)}`);
        const page = await open();
        const bot = page.has.db.characters.find(item => item.name === 'Bot 0012');
        cleaned = await page.post('/api/db/orphans/cleanup');
        ok('… the bot is back in the app with its pictures', bot?.chats.length === 2 && cleaned.json?.assets?.count === 0 && await all(twelve, 200) && !fs.existsSync(listOf(id['Bot 0012'])), await pictures(twelve));
    }

    await again();
    await move([id['Bot 0012']], 'archive');
    await again({ BANGJU_ARCHIVE_SETTLE_DELAY_MS: '2500', BANGJU_ARCHIVE_TEST_FAIL_RELOAD: '1' });
    await bare.sign();
    await put(twelve);
    back = await move([id['Bot 0012']], 'restore');
    const inGap = await clean();
    const archived = path.join(root, 'risubard/bangju-archive/characters', id['Bot 0012']);
    for (let wait = 0; wait < 60 && !fs.existsSync(archived); wait++) await sleep(250);
    await sleep(500);
    const after = await clean();
    ok('the folders are put back (the list could not be read): the pictures are there, and are kept for the archived bot again', back.json?.moved?.length === 1 && fs.existsSync(archived) && inGap.json?.assets?.count === 0 && after.json?.assets?.count === 0
        && await all(twelve, 200) && linksOf(id['Bot 0012']).length === 4 && fs.existsSync(listOf(id['Bot 0012'])), `${JSON.stringify([inGap.json?.assets, after.json?.assets])} ${await pictures(twelve)} names ${linksOf(id['Bot 0012']).length}`);
    await again();
    await bare.sign();
    back = await move([id['Bot 0012']], 'restore');
    const end = await open();
    ok('and it can be brought back whole', back.json?.moved?.length === 1 && end.has.db.characters.find(item => item.name === 'Bot 0012')?.chats.length === 2 && await all(twelve, 200) && fs.readdirSync(REFERENCES).filter(name => name.endsWith('.json')).length === 0, await pictures(twelve));
    ok('a restored bot that is deleted in the app takes its pictures with it', await drop('Bot 0012') && await all(twelve, 404), await pictures(twelve));
})().catch(error => { console.error('TEST CRASHED', error); process.exit(1); });
