'use strict';
// 보관된 봇 고치기: 태그 넣기·빼기와 불러올 때 들어갈 폴더.
//   - 태그는 보관된 봇 자신의 파일에 적힌다: 앱이 쓰는 방식 그대로(검사값 .sha256 갱신, 직전 내용 .bak), 다른 칸과 다른 봇은 그대로
//   - 사이트 기반 작품은 사이트 칸(장르·해시태그)도 같이 바뀐다
//   - 되돌리기: 마지막으로 고친 것만, 그 뒤에 또 바뀌었거나 이미 불러온 봇은 그대로 둔다
//   - 불러오면 고친 태그 그대로, 정한 폴더로 들어간다(앱이 한 번도 안 열렸어도)
//   - 옮긴 것이 정리되기 전에는 고치기를 받지 않는다. 고치다 서버가 멈춰도 목록이 다시 맞춰진다
// 사용: BANGJU_ARCHIVE_SETTLE=now node t20.cjs <base> <root> <port> <log>   (서버도 바로 정리 방식, seed2 자료)
const fs = require('node:fs'); const path = require('node:path'); const crypto = require('node:crypto'); const { execSync } = require('node:child_process');
const { client, serverHash } = require('./h.cjs');
const [base, root, port, log] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const stop = () => execSync(`${path.join(__dirname, 'stop.sh')} ${port}`, { stdio: 'pipe' });
const start = () => execSync(`${path.join(__dirname, 'srv.sh')} ${port} ${root} ${log}`, { stdio: 'pipe' }).toString().trim();
const store = path.join(root, 'risubard/bangju-archive');
const cardFile = id => path.join(store, 'characters', id, 'metadata.json');
const card = id => JSON.parse(fs.readFileSync(cardFile(id), 'utf8'));
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const sidecarOk = id => fs.readFileSync(`${cardFile(id)}.sha256`, 'utf8').trim() === sha(cardFile(id));
const indexEntry = id => JSON.parse(fs.readFileSync(path.join(store, 'index.json'), 'utf8')).characters.find(entry => entry.id === id);
// Every file of a bot's folder except the card and its two companions, with size and content hash.
const otherFiles = id => {
    const found = [];
    const walk = directory => {
        for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
            const target = path.join(directory, entry.name);
            if (entry.isDirectory()) walk(target);
            else if (!/^metadata\.json(\.sha256|\.bak)?$/.test(path.relative(path.join(store, 'characters', id), target))) found.push(`${path.relative(store, target)}:${sha(target)}`);
        }
    };
    walk(path.join(store, 'characters', id));
    return found.sort().join('\n');
};
const without = (value, keys) => Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));

(async () => {
    let tab = await client(base).login();
    let read = await tab.readDb();
    const at = name => read.db.characters.findIndex(c => c.name === name);
    const cha = name => read.db.characters[at(name)].chaId;
    const names = ['Bot 0003', 'Bot 0005', 'Bot 0007', 'Bot 0009', 'Bot 0011'];
    const [c3, c5, c7, c9, c11] = names.map(cha);
    const others = read.db.characters.map(c => c.chaId).filter(id => ![c3, c5, c7, c9, c11].includes(id));
    const many = ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9', 't10'];
    const siteForm = { title: '사서', genre: '판타지', tags: ['도서관'], world: '오래된 도서관' };
    // the way the app saves: tags on three bots (one of them site-based, one with more tags than the list shows), two folders
    const saved = await tab.patchDb([
        { op: 'add', path: `/characters/${at('Bot 0003')}/tags`, value: ['판타지', '완결'] },
        { op: 'add', path: `/characters/${at('Bot 0005')}/tags`, value: many },
        { op: 'add', path: `/characters/${at('Bot 0009')}/tags`, value: ['판타지', '도서관'] },
        { op: 'add', path: `/characters/${at('Bot 0009')}/extentions`, value: { bangju: { base: 'site', site: siteForm } } },
        { op: 'replace', path: '/characterOrder', value: [{ name: '가', data: [c3, c5], color: '', id: 'folder-a' }, { name: '나', data: [c7], color: '', id: 'folder-b' }, c9, c11, ...others] },
    ], serverHash(read.db));
    ok('setup: tags, a site-based work and two folders saved through the app', saved.status === 200, `status ${saved.status} ${saved.text.slice(0, 120)}`);

    const list0 = (await tab.get('/api/bangju/archive')).json;
    const idOf = name => list0.active.find(c => c.name === name).id;
    const [b3, b5, b7, b9, b11] = names.map(idOf);
    const archivedFirst = await tab.post('/api/bangju/archive/move', { ids: [b3, b5, b7, b9, b11], direction: 'archive' });
    // then the app does what it always does: drops the bots that left from its folder list
    tab = await client(base).login(); read = await tab.readDb();
    const cleaned = await tab.patchDb([{ op: 'replace', path: '/characterOrder', value: [{ name: '가', data: [], color: '', id: 'folder-a' }, { name: '나', data: [], color: '', id: 'folder-b' }, ...others] }], serverHash(read.db));
    ok('setup: five bots archived, the app\'s folder list tidied', archivedFirst.json.moved?.length === 5 && cleaned.status === 200, JSON.stringify(archivedFirst.json).slice(0, 200));
    const list = async () => (await tab.get('/api/bangju/archive')).json;
    const shown = async id => (await list()).archived.find(c => c.id === id);

    // --- reading
    const first = await list();
    const readTags = await tab.post('/api/bangju/archive/tags/read', { ids: [b5, b3] });
    ok('the list shows the first tags of an archived bot; the full list can be read for a few bots', first.archived.find(c => c.id === b5).tags.length === 8
        && JSON.stringify(readTags.json.tags[b5]) === JSON.stringify(many) && JSON.stringify(readTags.json.tags[b3]) === '["판타지","완결"]', JSON.stringify(readTags.json));
    const tooMany = await tab.post('/api/bangju/archive/tags/read', { ids: Array.from({ length: 101 }, (_, i) => `x${i}`) });
    ok('the full list is read for 100 bots at most', tooMany.status === 400);

    // --- adding
    const before = { 3: fs.readFileSync(cardFile(b3)), 5: card(b5), 9: card(b9), 11: fs.readFileSync(cardFile(b11)), 11.5: fs.readFileSync(`${cardFile(b11)}.sha256`, 'utf8') };
    const chatsBefore = [b3, b5, b9].map(otherFiles).join('\n');
    ok('setup: the server keeps a card as indented JSON with a checksum beside it', before[3].toString('utf8') === `${JSON.stringify(JSON.parse(before[3]), null, 2)}\n` && sidecarOk(b3) && Boolean(chatsBefore));
    const added = await tab.post('/api/bangju/archive/tags/edit', { ids: [b3, b5, b9], mode: 'add', tags: ['#즐겨찾기', ' 판타지 ', '즐겨찾기'] });
    ok('adding tags: every bot that lacks one is changed', added.status === 200 && added.json.changed === 3 && added.json.unchanged === 0 && added.json.failed.length === 0
        && JSON.stringify(added.json.tags) === '["즐겨찾기","판타지"]' && added.json.undo?.count === 3, JSON.stringify(added.json).slice(0, 300));
    ok('the tags are in the bot\'s own file: new ones at the end, the ones it had left where they were',
        JSON.stringify(card(b3).tags) === '["판타지","완결","즐겨찾기"]' && JSON.stringify(card(b5).tags) === JSON.stringify([...many, '즐겨찾기', '판타지'])
        && JSON.stringify(card(b9).tags) === '["판타지","도서관","즐겨찾기"]', JSON.stringify([card(b3).tags, card(b9).tags]));
    ok('nothing else in the card changed', JSON.stringify(without(card(b3), ['tags'])) === JSON.stringify(without(JSON.parse(before[3]), ['tags']))
        && JSON.stringify(without(card(b5), ['tags'])) === JSON.stringify(without(before[5], ['tags'])));
    ok('written the way the app writes: same layout, a fresh checksum, the earlier content kept as .bak',
        fs.readFileSync(cardFile(b3), 'utf8') === `${JSON.stringify(card(b3), null, 2)}\n` && [b3, b5, b9].every(sidecarOk)
        && fs.readFileSync(`${cardFile(b3)}.bak`).equals(before[3]));
    ok('a site-based work gets the same tags in its form, the rest of the form untouched',
        JSON.stringify(card(b9).extentions.bangju.site) === JSON.stringify({ ...siteForm, tags: ['도서관', '즐겨찾기'] }), JSON.stringify(card(b9).extentions.bangju.site));
    ok('chats and every other file of those bots are untouched, and so is a bot that was not named',
        [b3, b5, b9].map(otherFiles).join('\n') === chatsBefore && fs.readFileSync(cardFile(b11)).equals(before[11]) && fs.readFileSync(`${cardFile(b11)}.sha256`, 'utf8') === before[11.5]
        && !fs.existsSync(`${cardFile(b11)}.bak`));
    const afterAdd = await list();
    ok('the list shows the new tags and the new size', afterAdd.archived.find(c => c.id === b3).tags.join() === '판타지,완결,즐겨찾기'
        && afterAdd.archived.find(c => c.id === b3).cardBytes === fs.statSync(cardFile(b3)).size && afterAdd.totals.archived === 5);
    const stamp = fs.statSync(cardFile(b3)).mtimeMs;
    const again = await tab.post('/api/bangju/archive/tags/edit', { ids: [b3, b5, b9], mode: 'add', tags: ['즐겨찾기'] });
    ok('adding a tag every bot already has changes nothing and writes nothing', again.json.changed === 0 && again.json.unchanged === 3 && fs.statSync(cardFile(b3)).mtimeMs === stamp
        && (await tab.get('/api/bangju/archive/status')).json.lastEdit?.count === 3);

    // --- removing, and undo
    const beforeRemove = { 3: fs.readFileSync(cardFile(b3), 'utf8'), 9: fs.readFileSync(cardFile(b9), 'utf8') };
    const removed = await tab.post('/api/bangju/archive/tags/edit', { ids: [b3, b9, b11], mode: 'remove', tags: ['판타지'] });
    ok('removing a tag: only the bots that have it change', removed.json.changed === 2 && removed.json.unchanged === 1 && JSON.stringify(card(b3).tags) === '["완결","즐겨찾기"]'
        && JSON.stringify(card(b9).tags) === '["도서관","즐겨찾기"]' && fs.readFileSync(cardFile(b11)).equals(before[11]), JSON.stringify(removed.json).slice(0, 200));
    ok('a site-based work whose genre was that tag loses the genre too', card(b9).extentions.bangju.site.genre === '' && JSON.stringify(card(b9).extentions.bangju.site.tags) === '["도서관","즐겨찾기"]');
    const status1 = (await tab.get('/api/bangju/archive/status')).json;
    ok('the server remembers the last edit for undo', status1.lastEdit?.kind === 'tags' && status1.lastEdit.mode === 'remove' && status1.lastEdit.count === 2 && status1.lastEdit.tags.join() === '판타지', JSON.stringify(status1.lastEdit));
    const undone = await tab.post('/api/bangju/archive/edit/undo', {});
    ok('undo puts back exactly what the edit replaced, form values included', undone.json.restored === 2 && undone.json.skipped === 0
        && fs.readFileSync(cardFile(b3), 'utf8') === beforeRemove[3] && fs.readFileSync(cardFile(b9), 'utf8') === beforeRemove[9] && sidecarOk(b3) && sidecarOk(b9), JSON.stringify(undone.json));
    const undoneAgain = await tab.post('/api/bangju/archive/edit/undo', {});
    ok('there is one undo: a second one has nothing to do', undoneAgain.status === 400 && (await tab.get('/api/bangju/archive/status')).json.lastEdit === null, `${undoneAgain.status} ${undoneAgain.text.slice(0, 80)}`);

    // --- what is refused
    const bad = [
        await tab.post('/api/bangju/archive/tags/edit', { ids: [b3], mode: 'swap', tags: ['x'] }),
        await tab.post('/api/bangju/archive/tags/edit', { ids: [b3], mode: 'add', tags: [' ', '#'] }),
        await tab.post('/api/bangju/archive/tags/edit', { ids: [b3], mode: 'add', tags: ['가'.repeat(101)] }),
        await tab.post('/api/bangju/archive/tags/edit', { ids: [], mode: 'add', tags: ['x'] }),
        await tab.post('/api/bangju/archive/tags/edit', { ids: ['../x'], mode: 'add', tags: ['x'] }),
        await tab.post('/api/bangju/archive/folder', { ids: [b3], folderId: 'no-such-folder' }),
    ];
    ok('a wrong request is refused and changes nothing', bad.every(answer => answer.status === 400) && fs.readFileSync(cardFile(b3), 'utf8') === beforeRemove[3], bad.map(answer => answer.status).join());
    const unknown = await tab.post('/api/bangju/archive/tags/edit', { ids: [b3, idOf('Bot 0001')], mode: 'add', tags: ['임시'] });
    ok('a bot that is not archived is reported, the others are done', unknown.json.changed === 1 && unknown.json.failed.length === 1 && unknown.json.failed[0].error === 'Bot is not in the archive' && card(b3).tags.includes('임시'), JSON.stringify(unknown.json).slice(0, 200));
    await tab.post('/api/bangju/archive/edit/undo', {});
    // a card changed outside the app (its checksum no longer fits) is left alone
    const outside = `${fs.readFileSync(cardFile(b11), 'utf8')} `;
    fs.writeFileSync(cardFile(b11), outside);
    const refusedCard = await tab.post('/api/bangju/archive/tags/edit', { ids: [b11, b3], mode: 'add', tags: ['임시2'] });
    ok('a card that does not match its checksum is not touched', refusedCard.json.changed === 1 && refusedCard.json.failed.length === 1 && refusedCard.json.failed[0].error === 'Card file does not match its checksum'
        && fs.readFileSync(cardFile(b11), 'utf8') === outside, JSON.stringify(refusedCard.json).slice(0, 200));
    fs.writeFileSync(cardFile(b11), before[11]);
    await tab.post('/api/bangju/archive/edit/undo', {});
    ok('after all that the first bot is as the first edit left it', fs.readFileSync(cardFile(b3), 'utf8') === beforeRemove[3]);

    // --- restoring an edited bot: the tags come back with it; undo then leaves it alone
    const forUndo = await tab.post('/api/bangju/archive/tags/edit', { ids: [b3, b5], mode: 'add', tags: ['나중'] });
    const restored5 = await tab.post('/api/bangju/archive/move', { ids: [b5], direction: 'restore' });
    tab = await client(base).login(); read = await tab.readDb();
    const live5 = read.db.characters.find(c => c.chaId === c5);
    ok('a restored bot has the tags it was given in the archive', forUndo.json.changed === 2 && restored5.json.moved?.length === 1 && Boolean(live5)
        && JSON.stringify(live5.tags) === JSON.stringify([...many, '즐겨찾기', '판타지', '나중']) && live5.chats.length === 2, JSON.stringify({ moved: restored5.json.moved, tags: live5?.tags, error: restored5.json.error }));
    ok('and it went back into its own folder', read.db.characterOrder.find(item => item.id === 'folder-a').data.join() === c5, JSON.stringify(read.db.characterOrder.slice(0, 2)));
    const undoPartly = await tab.post('/api/bangju/archive/edit/undo', {});
    ok('undo skips the bot that has been restored since', undoPartly.json.restored === 1 && undoPartly.json.skipped === 1 && undoPartly.json.failed.length === 0 && !card(b3).tags.includes('나중'), JSON.stringify(undoPartly.json));

    // --- undo leaves a bot alone that was changed again since (here: its file was written anew from outside, checksum and all)
    await tab.post('/api/bangju/archive/tags/edit', { ids: [b3, b9], mode: 'add', tags: ['되돌릴 것'] });
    const sinceThen = { ...card(b3), tags: [...card(b3).tags, '그 뒤에 적은 것'] };
    fs.writeFileSync(cardFile(b3), `${JSON.stringify(sinceThen, null, 2)}\n`);
    fs.writeFileSync(`${cardFile(b3)}.sha256`, `${sha(cardFile(b3))}\n`);
    const undoSince = await tab.post('/api/bangju/archive/edit/undo', {});
    ok('undo skips the bot whose tags were changed again since', undoSince.json.restored === 1 && undoSince.json.skipped === 1 && card(b3).tags.slice(-2).join() === '되돌릴 것,그 뒤에 적은 것' && !card(b9).tags.includes('되돌릴 것'), `${JSON.stringify(undoSince.json)} / ${card(b3).tags}`);
    await tab.post('/api/bangju/archive/tags/edit', { ids: [b3], mode: 'remove', tags: ['되돌릴 것', '그 뒤에 적은 것'] });
    await tab.get('/api/bangju/archive');

    // --- the folder a bot goes into when it is restored
    const order3 = indexEntry(b3).order;
    const cardBeforeFolder = fs.readFileSync(cardFile(b3), 'utf8');
    const stampBeforeFolder = fs.statSync(cardFile(b3)).mtimeMs;
    const same = await tab.post('/api/bangju/archive/folder', { ids: [b3], folderId: 'folder-a' });
    ok('choosing the folder a bot is already remembered in changes nothing (its old place is kept)', same.json.changed === 0 && same.json.unchanged === 1 && JSON.stringify(indexEntry(b3).order) === JSON.stringify(order3) && Boolean(order3.snapshot));
    const toB = await tab.post('/api/bangju/archive/folder', { ids: [b3, b11], folderId: 'folder-b' });
    const toNone = await tab.post('/api/bangju/archive/folder', { ids: [b7], folderId: '' });
    const listed = await list();
    ok('a folder can be chosen for archived bots, or none', toB.json.changed === 2 && toB.json.folderName === '나' && toNone.json.changed === 1 && toNone.json.undo?.kind === 'folder'
        && listed.archived.find(c => c.id === b3).folderId === 'folder-b' && listed.archived.find(c => c.id === b11).folderId === 'folder-b' && listed.archived.find(c => c.id === b7).folderId === ''
        && listed.archived.find(c => c.id === b9).folderId === '', JSON.stringify(listed.archived.map(c => [c.name, c.folderId])));
    ok('choosing a folder writes no bot file', fs.readFileSync(cardFile(b3), 'utf8') === cardBeforeFolder && fs.statSync(cardFile(b3)).mtimeMs === stampBeforeFolder && sidecarOk(b3) && fs.readFileSync(cardFile(b11)).equals(before[11]));
    const undoFolder = await tab.post('/api/bangju/archive/edit/undo', {});
    ok('undo puts the last folder choice back', undoFolder.json.kind === 'folder' && undoFolder.json.restored === 1 && (await shown(b7)).folderId === 'folder-b' && (await shown(b3)).folderId === 'folder-b', JSON.stringify(undoFolder.json));
    await tab.post('/api/bangju/archive/folder', { ids: [b7], folderId: '' });
    const out = await tab.post('/api/bangju/archive/move', { ids: [b3, b7, b11], direction: 'restore' });
    tab = await client(base).login(); read = await tab.readDb();
    const folderOf = id => read.db.characterOrder.find(item => item.id === id).data;
    ok('restored bots go into the chosen folder, after what is already in it; "none" goes outside folders', out.json.moved?.length === 3
        && folderOf('folder-b').join() === [c3, c11].join() && folderOf('folder-a').join() === c5 && read.db.characterOrder.includes(c7)
        && read.db.characterOrder.filter(item => typeof item === 'string').length === others.length + 1, JSON.stringify({ a: folderOf('folder-a'), b: folderOf('folder-b'), moved: out.json.moved, error: out.json.error }));
    ok('and they have their tags', JSON.stringify(read.db.characters.find(c => c.chaId === c3).tags) === '["판타지","완결","즐겨찾기"]');

    // the app was not opened since archiving (the bot is still in its old folder's list): the chosen folder still wins, without a double entry
    const stale = await tab.post('/api/bangju/archive/move', { ids: [b5], direction: 'archive' });
    const chosenStale = await tab.post('/api/bangju/archive/folder', { ids: [b5], folderId: 'folder-b' });
    const backStale = await tab.post('/api/bangju/archive/move', { ids: [b5], direction: 'restore' });
    tab = await client(base).login(); read = await tab.readDb();
    const every = read.db.characterOrder.flatMap(item => (typeof item === 'string' ? [item] : item.data));
    ok('a bot the app still lists in its old folder moves to the chosen one, listed once', stale.json.moved?.length === 1 && chosenStale.json.changed === 1 && backStale.json.moved?.length === 1
        && folderOf('folder-b').join() === [c3, c11, c5].join() && folderOf('folder-a').length === 0 && every.filter(id => id === c5).length === 1, JSON.stringify({ a: folderOf('folder-a'), b: folderOf('folder-b') }));

    // the chosen folder is deleted before the restore: nothing breaks, the bot comes back outside folders
    await tab.post('/api/bangju/archive/move', { ids: [b9], direction: 'archive' });
    tab = await client(base).login(); read = await tab.readDb();
    await tab.patchDb([{ op: 'replace', path: '/characterOrder', value: read.db.characterOrder.filter(item => item !== c9) }], serverHash(read.db));
    const chosenGone = await tab.post('/api/bangju/archive/folder', { ids: [b9], folderId: 'folder-a' });
    tab = await client(base).login(); read = await tab.readDb();
    await tab.patchDb([{ op: 'replace', path: '/characterOrder', value: read.db.characterOrder.filter(item => item.id !== 'folder-a') }], serverHash(read.db));
    const goneList = await list();
    const backGone = await tab.post('/api/bangju/archive/move', { ids: [b9], direction: 'restore' });
    tab = await client(base).login(); read = await tab.readDb();
    ok('a chosen folder deleted meanwhile is shown by its name, and the restore still works', chosenGone.json.changed === 1 && goneList.archived.find(c => c.id === b9).folderName === '가'
        && backGone.json.moved?.length === 1 && read.db.characters.some(c => c.chaId === c9) && JSON.stringify(read.db.characters.find(c => c.chaId === c9).tags) === '["판타지","도서관","즐겨찾기"]',
        JSON.stringify({ folderName: goneList.archived.find(c => c.id === b9).folderName, moved: backGone.json.moved }));

    // --- an edit waits until a move has been settled
    const later = await tab.post('/api/bangju/archive/move', { ids: [b3, b7], direction: 'archive', settle: 'later' });
    const early = await tab.post('/api/bangju/archive/tags/edit', { ids: [b3], mode: 'add', tags: ['이른'] });
    const earlyFolder = await tab.post('/api/bangju/archive/folder', { ids: [b3], folderId: '' });
    ok('while a move is not settled yet, edits are refused', later.json.settle === 'pending' && early.status === 409 && early.json.code === 'BANGJU_ARCHIVE_SETTLING' && earlyFolder.status === 409
        && !card(b3).tags.includes('이른'), JSON.stringify({ settle: later.json.settle, early: early.status, code: early.json.code }));
    let settled = false;
    for (let wait = 0; wait < 60 && !settled; wait++) {
        await sleep(500);
        const status = (await tab.get('/api/bangju/archive/status')).json;
        settled = status.settle.state === 'idle' && !status.settle.bots;
    }
    const afterSettle = await tab.post('/api/bangju/archive/tags/edit', { ids: [b3], mode: 'add', tags: ['늦은'] });
    ok('once it is settled the edit goes through', settled && afterSettle.status === 200 && afterSettle.json.changed === 1 && card(b3).tags.includes('늦은'), `${afterSettle.status} ${afterSettle.text.slice(0, 120)}`);

    // --- the server stopped in the middle of an edit: the files are whole, and startup corrects the list
    stop();
    const indexPath = path.join(store, 'index.json');
    const stored = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
    stored.characters.find(entry => entry.id === b3).tags = ['낡은 값'];
    // (and a bot archived without any remembered place, as older versions left them)
    delete stored.characters.find(entry => entry.id === b7).order;
    fs.writeFileSync(indexPath, JSON.stringify(stored));
    fs.writeFileSync(path.join(root, 'bangju/archive/edit-journal.json'), JSON.stringify({ schemaVersion: 1, startedAt: Date.now(), ids: [b3, b7] }));
    start();
    tab = await client(base).login(); await tab.readDb();
    const recovered = await list();
    ok('an edit the server did not finish: the list is read again from the bots\' files at startup', recovered.archived.find(c => c.id === b3).tags.join() === card(b3).tags.slice(0, 8).join()
        && !fs.existsSync(path.join(root, 'bangju/archive/edit-journal.json')) && recovered.totals.archived === 2, JSON.stringify(recovered.archived.find(c => c.id === b3).tags));
    const noPlace = await tab.post('/api/bangju/archive/folder', { ids: [b7], folderId: '' });
    const givenPlace = await tab.post('/api/bangju/archive/folder', { ids: [b7], folderId: 'folder-b' });
    ok('a bot with no remembered place: "폴더 없음" changes nothing, a folder can still be chosen', noPlace.json.changed === 0 && noPlace.json.unchanged === 1 && givenPlace.json.changed === 1
        && (await shown(b7)).folderId === 'folder-b', JSON.stringify([noPlace.json, givenPlace.json]).slice(0, 200));
    await tab.post('/api/bangju/archive/edit/undo', {});
    ok('undoing that leaves it without a remembered place again', indexEntry(b7).order === undefined);
    const lastOut = await tab.post('/api/bangju/archive/move', { ids: [b3, b7], direction: 'restore' });
    tab = await client(base).login(); read = await tab.readDb();
    ok('everything restored: all bots are back in use with their chats', lastOut.json.moved?.length === 2 && read.db.characters.length === list0.totals.active
        && read.db.characters.every(c => c.chats.length === 2) && (await list()).totals.archived === 0, JSON.stringify({ moved: lastOut.json.moved, characters: read.db.characters.length }));
})().catch(e => { console.error('TEST CRASHED', e); process.exit(1); });
