'use strict';
// 보관함 화면에서 앱의 폴더 목록 고치기(쓰는 봇을 다른 폴더로, 앱 폴더 이름 바꾸기·지우기)와 휴지통.
//   - 폴더 목록: 앱이 쓰는 그 파일을 그 형식 그대로 고치고, 서버가 다시 읽으며, 열려 있던 앱 화면은 낡은 것이 된다.
//     바뀐 것은 그 뒤 앱이 저장해도, 서버를 다시 켜도 남는다. 다시 읽기에 실패하면 고치기 전으로 되돌린다.
//   - 휴지통: 지운 봇은 폴더째 휴지통으로 가고(파일은 그대로), 되살리면 그대로 돌아오며, 완전히 지워야 없어진다.
// 사용: BANGJU_ARCHIVE_SETTLE=now node t22.cjs <base> <root> <port> <log>   (seed2 자료 12개)
const fs = require('node:fs'); const path = require('node:path'); const crypto = require('node:crypto'); const { execSync } = require('node:child_process');
const { client, serverHash } = require('./h.cjs');
const [base, root, port, log] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const stop = () => execSync(`${path.join(__dirname, 'stop.sh')} ${port}`, { stdio: 'pipe' });
const start = (extra = {}) => execSync(`${path.join(__dirname, 'srv.sh')} ${port} ${root} ${log}`, { stdio: 'pipe', env: { ...process.env, ...extra } }).toString().trim();
const store = path.join(root, 'risubard/bangju-archive');
const settingsFile = path.join(root, 'settings/app.json');
const orderOnDisk = () => JSON.parse(fs.readFileSync(settingsFile, 'utf8')).characterOrder;
const tree = directory => {
    const found = [];
    const walk = at => { for (const entry of fs.readdirSync(at, { withFileTypes: true })) { const target = path.join(at, entry.name); if (entry.isDirectory()) walk(target); else found.push(`${path.relative(directory, target)}:${crypto.createHash('sha256').update(fs.readFileSync(target)).digest('hex')}`); } };
    walk(directory);
    return found.sort().join('\n');
};

(async () => {
    let tab = await client(base).login();
    let read = await tab.readDb();
    const cha = name => read.db.characters.find(c => c.name === name).chaId;
    const names = n => `Bot ${String(n).padStart(4, '0')}`;
    const c = Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => [n, cha(names(n))]));
    const others = read.db.characters.map(item => item.chaId).filter(id => !Object.values(c).slice(0, 5).includes(id));
    const fresh = async () => { tab = await client(base).login(); read = await tab.readDb(); return read.db; };
    const saved = await tab.patchDb([
        { op: 'replace', path: '/characterOrder', value: [{ name: '가', data: [c[1], c[2]], color: 'default', id: 'folder-a' }, { name: '나', data: [c[3]], color: 'default', id: 'folder-b' }, c[4], c[5], ...others] },
        { op: 'add', path: '/characterVault', value: { quickAccess: [{ kind: 'folder', id: 'folder-a' }, { kind: 'character', id: c[9] }] } },
    ], serverHash(read.db));
    ok('setup: two folders and a quick-access row saved through the app', saved.status === 200, `status ${saved.status} ${saved.text.slice(0, 160)}`);
    const list0 = (await tab.get('/api/bangju/archive')).json;
    const b = Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => [n, list0.active.find(item => item.name === names(n)).id]));
    const list = async () => (await tab.get('/api/bangju/archive')).json;
    const folderOf = (db, id) => db.characterOrder.find(item => item.id === id);
    const everyBot = db => db.characterOrder.flatMap(item => (typeof item === 'string' ? [item] : item.data));

    // === the app's folder list ===
    const before = await fresh();
    const moved = await tab.post('/api/bangju/archive/app-folders/move', { ids: [b[4], b[1]], folderId: 'folder-b' });
    ok('bots in use move into another folder, after what is in it', moved.status === 200 && moved.json.changed === 2 && moved.json.folderName === '나', `${moved.status} ${moved.text.slice(0, 200)}`);
    const stale = await tab.patchDb([{ op: 'add', path: '/username', value: 'stale tab' }], serverHash(before));
    ok('an app tab that was open is told it is stale (it reloads) instead of saving its old list over the change', stale.status !== 200, `status ${stale.status}`);
    let db = await fresh();
    ok('the app now sees the bots in the new folder, each bot listed once, the rest untouched', folderOf(db, 'folder-b').data.join() === [c[3], c[1], c[4]].join() && folderOf(db, 'folder-a').data.join() === c[2]
        && everyBot(db).length === new Set(everyBot(db)).size && everyBot(db).length === before.characters.length && db.characters.length === before.characters.length
        && db.characterOrder.indexOf(c[5]) === 2, JSON.stringify(db.characterOrder.slice(0, 4)));
    const shown = await list();
    ok('and so does the archive page', shown.active.find(item => item.id === b[1]).folderId === 'folder-b' && shown.active.find(item => item.id === b[4]).folderId === 'folder-b' && shown.active.find(item => item.id === b[2]).folderId === 'folder-a');
    // the change survives the app's next save, and a restart
    const later = await tab.patchDb([{ op: 'add', path: '/username', value: 'after the move' }], serverHash(db));
    db = await fresh();
    ok('the change stays after the app saves something else', later.status === 200 && folderOf(db, 'folder-b').data.join() === [c[3], c[1], c[4]].join() && db.username === 'after the move', `status ${later.status}`);
    stop(); start();
    db = await fresh();
    ok('and after the server is started again', folderOf(db, 'folder-b').data.join() === [c[3], c[1], c[4]].join() && JSON.stringify(orderOnDisk()) === JSON.stringify(db.characterOrder));

    const out = await tab.post('/api/bangju/archive/app-folders/move', { ids: [b[3]], folderId: '' });
    db = await fresh();
    ok('a bot taken out of its folder lands right after that folder, as in the app', out.json.changed === 1 && db.characterOrder.indexOf(c[3]) === db.characterOrder.findIndex(item => item.id === 'folder-b') + 1
        && folderOf(db, 'folder-b').data.join() === [c[1], c[4]].join(), JSON.stringify(db.characterOrder.slice(0, 4)));
    const stamp = fs.statSync(settingsFile).mtimeMs;
    const same = await tab.post('/api/bangju/archive/app-folders/move', { ids: [b[1], b[4]], folderId: 'folder-b' });
    const stillIn = await tab.patchDb([{ op: 'add', path: '/username', value: 'still signed in' }], serverHash(db));
    ok('bots already there: nothing is written and no tab is disturbed', same.json.changed === 0 && same.json.unchanged === 2 && stillIn.status === 200, `${JSON.stringify(same.json).slice(0, 120)} / ${stillIn.status}`);
    db = await fresh();
    const bad = [
        await tab.post('/api/bangju/archive/app-folders/move', { ids: [b[5]], folderId: 'no-such-folder' }),
        await tab.post('/api/bangju/archive/app-folders/move', { ids: [], folderId: '' }),
        await tab.post('/api/bangju/archive/app-folders/move', { ids: [b[5]] }),
        await tab.post('/api/bangju/archive/app-folders/rename', { id: 'no-such-folder', name: '이름' }),
        await tab.post('/api/bangju/archive/app-folders/rename', { id: 'folder-a', name: '  ' }),
        await tab.post('/api/bangju/archive/app-folders/rename', { id: 'folder-a', name: '나' }),
        await tab.post('/api/bangju/archive/app-folders/delete', { id: 'no-such-folder' }),
    ];
    ok('a wrong request is refused and changes nothing', bad.every(answer => answer.status === 400) && JSON.stringify(orderOnDisk()) === JSON.stringify(db.characterOrder) && (await fresh(), true), bad.map(answer => `${answer.status} ${answer.json?.error}`).join(' | '));
    const ghost = await tab.post('/api/bangju/archive/app-folders/move', { ids: ['not-a-bot', b[5]], folderId: 'folder-a' });
    db = await fresh();
    ok('an id that is not a bot in use is left out; the real one moves', ghost.json.changed === 1 && ghost.json.unchanged === 1 && folderOf(db, 'folder-a').data.join() === [c[2], c[5]].join(), JSON.stringify(ghost.json).slice(0, 160));

    // a folder made in the archive becomes a real folder when a bot in use is put into it
    const made = (await tab.post('/api/bangju/archive/folders/create', { name: '새로 만든 폴더' })).json.folder;
    const intoMade = await tab.post('/api/bangju/archive/app-folders/move', { ids: [b[3]], folderId: made.id });
    db = await fresh();
    const afterMade = await list();
    ok('a bot in use put into a folder made in the archive: the folder appears in the app, as the app makes one', intoMade.json.changed === 1
        && JSON.stringify(db.characterOrder[db.characterOrder.length - 1]) === JSON.stringify({ id: made.id, name: '새로 만든 폴더', color: 'default', data: [c[3]] })
        && JSON.stringify(afterMade.folders.find(folder => folder.id === made.id)) === JSON.stringify({ id: made.id, name: '새로 만든 폴더' }), JSON.stringify(db.characterOrder.slice(-2)));

    const renamed = await tab.post('/api/bangju/archive/app-folders/rename', { id: 'folder-a', name: ' 자주 쓰는 것 ' });
    db = await fresh();
    ok('an app folder can be renamed here', renamed.json.folder?.name === '자주 쓰는 것' && folderOf(db, 'folder-a').name === '자주 쓰는 것' && folderOf(db, 'folder-a').data.join() === [c[2], c[5]].join() && folderOf(db, 'folder-a').color === 'default');

    // an archived bot remembered in a folder, then the folder is removed
    await tab.post('/api/bangju/archive/move', { ids: [b[2]], direction: 'archive' });
    db = await fresh();
    const removed = await tab.post('/api/bangju/archive/app-folders/delete', { id: 'folder-a' });
    db = await fresh();
    const afterRemove = await list();
    // (the list still names the archived bot until the app is opened; it stays where it was too)
    ok('an app folder can be removed: the bots that were in it stay in its place, and its quick-access shortcut goes', removed.json.bots === 2 && !folderOf(db, 'folder-a') && db.characterOrder.slice(0, 2).join() === [c[2], c[5]].join()
        && db.characters.some(item => item.chaId === c[5]) && JSON.stringify(db.characterVault.quickAccess) === JSON.stringify([{ kind: 'character', id: c[9] }]), JSON.stringify({ removed: removed.json, top: db.characterOrder.slice(0, 2), quick: db.characterVault?.quickAccess }));
    const freed = afterRemove.archived.find(item => item.id === b[2]);
    ok('the kept bot that would have come back into it comes back outside folders now (it does not go on remembering a folder that is gone)', removed.json.kept === 1 && !freed.folderId && !freed.folderName
        && !afterRemove.folders.some(folder => folder.id === 'folder-a'), JSON.stringify({ kept: removed.json.kept, folderId: freed.folderId, folderName: freed.folderName }));

    // while a move is not settled yet, the folder list is not touched
    const pending = await tab.post('/api/bangju/archive/move', { ids: [b[6]], direction: 'archive', settle: 'later' });
    const early = await tab.post('/api/bangju/archive/app-folders/move', { ids: [b[5]], folderId: 'folder-b' });
    const earlyTrash = await tab.post('/api/bangju/archive/trash', { ids: [b[2]] });
    ok('while a move is being settled, folder changes and the trash wait', pending.json.settle === 'pending' && early.status === 409 && early.json.code === 'BANGJU_ARCHIVE_SETTLING' && earlyTrash.status === 409, `${early.status} ${earlyTrash.status}`);
    for (let wait = 0; wait < 60; wait++) { await sleep(500); const status = (await tab.get('/api/bangju/archive/status')).json; if (status.settle.state === 'idle' && !status.settle.bots) break; }

    // the server cannot read the list again: the earlier list is put back
    stop(); start({ BANGJU_ARCHIVE_TEST_FAIL_RELOAD: '1' });
    db = await fresh();
    const orderBefore = JSON.stringify(orderOnDisk());
    const failing = await tab.post('/api/bangju/archive/app-folders/move', { ids: [b[5]], folderId: 'folder-b' });
    ok('if the server cannot read the changed list, the earlier list is put back', failing.status === 500 && failing.json.status === 'rolled-back' && JSON.stringify(orderOnDisk()) === orderBefore, `${failing.status} ${failing.text.slice(0, 160)}`);
    stop(); start();
    db = await fresh();
    ok('and the app still has the earlier list', JSON.stringify(db.characterOrder) === orderBefore && db.characters.length === before.characters.length - 2);

    // === the trash ===
    await tab.post('/api/bangju/archive/move', { ids: [b[7], b[8]], direction: 'archive' });
    db = await fresh();
    const archivedNow = await list();
    const entryOf = (answer, id) => answer.archived.find(item => item.id === id);
    const directoryOf = id => JSON.parse(fs.readFileSync(path.join(store, 'index.json'), 'utf8')).characters.find(entry => entry.id === id)?.directory;
    const dir6 = directoryOf(b[6]); const dir7 = directoryOf(b[7]);
    const files6 = tree(path.join(store, 'characters', dir6));
    const indexEntry6 = JSON.stringify(JSON.parse(fs.readFileSync(path.join(store, 'index.json'), 'utf8')).characters.find(entry => entry.id === b[6]));
    ok('setup: four bots in the archive', archivedNow.archived.length === 4 && archivedNow.trash.length === 0 && Boolean(files6));
    const trashed = await tab.post('/api/bangju/archive/trash', { ids: [b[6], b[7], b[1]] });
    const afterTrash = await list();
    ok('deleting archived bots puts them in the trash; a bot that is not archived is reported', trashed.status === 200 && trashed.json.count === 2 && trashed.json.failed.length === 1 && trashed.json.failed[0].error === 'Bot is not in the archive'
        && afterTrash.archived.length === 2 && afterTrash.trash.map(item => item.name).sort().join() === [names(6), names(7)].join() && afterTrash.trash.every(item => item.deletedAt > 0)
        && afterTrash.totals.archived === 2, JSON.stringify({ count: trashed.json.count, failed: trashed.json.failed, trash: afterTrash.trash.map(item => item.name) }));
    ok('the bot\'s folder is in the trash, file for file, and its picture list is kept', tree(path.join(store, 'trash/characters', dir6)) === files6 && !fs.existsSync(path.join(store, 'characters', dir6))
        && fs.existsSync(path.join(store, 'references', `${b[6]}.json`)) && fs.existsSync(path.join(store, 'references', `${b[7]}.json`)));
    ok('nothing in use changed', (await fresh()).characters.length === db.characters.length);
    // the server is started again while the bot is in the trash: its pictures keep their second protection (the spare names)
    const spare = () => { try { return fs.readdirSync(path.join(root, 'bangju/archive/assets', b[6])).sort().join(); } catch { return ''; } };
    const spareBefore = spare();
    stop(); start(); tab = await client(base).login();
    ok('a restart does not take the picture names of a bot in the trash away', spareBefore.length > 0 && spare() === spareBefore, `${spareBefore} → ${spare()}`);
    const back = await tab.post('/api/bangju/archive/trash/restore', { ids: [b[6]] });
    const afterBack = await list();
    ok('a bot brought back from the trash is in the archive again exactly as it was', back.json.count === 1 && afterBack.trash.length === 1 && tree(path.join(store, 'characters', dir6)) === files6
        && JSON.stringify(JSON.parse(fs.readFileSync(path.join(store, 'index.json'), 'utf8')).characters.find(entry => entry.id === b[6])) === indexEntry6, JSON.stringify(back.json).slice(0, 160));
    const toApp = await tab.post('/api/bangju/archive/move', { ids: [b[6]], direction: 'restore' });
    db = await fresh();
    ok('and can be restored into the app with its chats', toApp.json.moved?.length === 1 && db.characters.find(item => item.chaId === c[6])?.chats.length === 2, JSON.stringify(toApp.json).slice(0, 160));
    const wrong = [await tab.post('/api/bangju/archive/trash/restore', { ids: [b[8]] }), await tab.post('/api/bangju/archive/trash/purge', { ids: [b[8]] }), await tab.post('/api/bangju/archive/trash', { ids: [] })];
    ok('a bot that is not in the trash cannot be brought back or deleted for good', wrong[0].json.count === 0 && wrong[0].json.failed[0].error === 'Bot is not in the trash' && wrong[1].json.count === 0 && wrong[2].status === 400
        && (await list()).archived.some(item => item.id === b[8]), wrong.map(answer => answer.status).join());
    const purged = await tab.post('/api/bangju/archive/trash/purge', { ids: [b[7]] });
    const afterPurge = await list();
    ok('deleting for good removes the bot\'s folder and its picture list, and nothing else', purged.json.count === 1 && afterPurge.trash.length === 0 && !fs.existsSync(path.join(store, 'trash/characters', dir7))
        && !fs.existsSync(path.join(store, 'references', `${b[7]}.json`)) && fs.existsSync(path.join(store, 'references', `${b[8]}.json`)) && afterPurge.archived.length === 2, JSON.stringify(purged.json).slice(0, 160));
    // emptying the whole trash; and a folder that reached the trash without being listed (a stop in between) is found again
    await tab.post('/api/bangju/archive/trash', { ids: [b[8]] });
    const dir2 = directoryOf(b[2]);
    fs.mkdirSync(path.join(store, 'trash/characters'), { recursive: true });
    fs.renameSync(path.join(store, 'characters', dir2), path.join(store, 'trash/characters', dir2));
    const found = await list();
    ok('a bot folder found in the trash without a list entry is listed there, and leaves the archive list', found.trash.map(item => item.name).sort().join() === [names(2), names(8)].join() && found.archived.length === 0, JSON.stringify({ trash: found.trash.map(item => item.name), archived: found.archived.length }));
    const emptied = await tab.post('/api/bangju/archive/trash/purge', {});
    const end = await list();
    ok('emptying the trash deletes everything in it', emptied.json.count === 2 && end.trash.length === 0 && fs.readdirSync(path.join(store, 'trash/characters')).length === 0, JSON.stringify(emptied.json).slice(0, 160));
    db = await fresh();
    ok('at the end: the bots in use are all there with their chats', db.characters.length === before.characters.length - 3 && db.characters.every(item => item.chats.length === 2) && everyBot(db).length === new Set(everyBot(db)).size);
})().catch(e => { console.error('TEST CRASHED', e); process.exit(1); });
