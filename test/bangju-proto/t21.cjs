'use strict';
// 보관함에서 만든 폴더와 보관함 화면의 작은 표지.
//   - 폴더: 만들기·이름 바꾸기·지우기는 보관함 쪽에만 적히고 앱의 폴더 목록은 그대로다.
//     그 폴더로 정한 봇을 처음 불러올 때 앱에 같은 폴더가 생기고, 그 뒤로는 앱의 폴더다.
//   - 작은 표지: /api/bangju/archive/cover/<id>?small=1 은 줄인 그림을, small 없이는 원본을 준다(쓰는 봇, 보관된 봇 둘 다).
// 사용: BANGJU_ARCHIVE_SETTLE=now node t21.cjs <base> <root>   (seed2 자료 12개)
const fs = require('node:fs'); const path = require('node:path');
const { client, serverHash } = require('./h.cjs');
const Vips = require(path.join(__dirname, '../../node_modules/wasm-vips'));
const [base, root] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const store = path.join(root, 'risubard/bangju-archive');
const madeOnDisk = () => { try { return JSON.parse(fs.readFileSync(path.join(store, 'folders.json'), 'utf8')).folders; } catch { return []; } };
const settingsOnDisk = () => JSON.parse(fs.readFileSync(path.join(root, 'settings/app.json'), 'utf8'));
const appFolders = () => settingsOnDisk().characterOrder.filter(item => item && typeof item === 'object');

(async () => {
    const vips = await Vips();
    const sizeOf = buffer => { const image = vips.Image.newFromBuffer(buffer); try { return { width: image.width, height: image.height }; } finally { image.delete(); } };
    const picture = (width, height) => { const image = vips.Image.gaussnoise(width, height, { mean: 128, sigma: 60 }).cast('uchar'); try { return Buffer.from(image.writeToBuffer('.png')); } finally { image.delete(); } };
    const tall = picture(900, 1200);

    let tab = await client(base).login();
    let read = await tab.readDb();
    const at = name => read.db.characters.findIndex(c => c.name === name);
    const cha = name => read.db.characters[at(name)].chaId;
    const names = ['Bot 0003', 'Bot 0005', 'Bot 0007', 'Bot 0009'];
    const [c3, c5, c7, c9] = names.map(cha);
    const others = read.db.characters.map(c => c.chaId).filter(id => ![c3, c5, c7, c9].includes(id));
    await tab.writeKey('assets/t21-cover.png', tall);
    const saved = await tab.patchDb([
        { op: 'replace', path: `/characters/${at('Bot 0005')}/image`, value: 'assets/t21-cover.png' },
        { op: 'replace', path: `/characters/${at('Bot 0008')}/image`, value: 'assets/t21-cover.png' },
        { op: 'replace', path: '/characterOrder', value: [{ name: '가', data: [c3], color: '', id: 'folder-a' }, c5, c7, c9, ...others] },
    ], serverHash(read.db));
    ok('setup: one app folder, two bots with a real cover picture', saved.status === 200, `status ${saved.status} ${saved.text.slice(0, 120)}`);
    const list0 = (await tab.get('/api/bangju/archive')).json;
    const idOf = name => list0.active.find(c => c.name === name).id;
    const [b3, b5, b7, b9] = names.map(idOf);
    const b8 = idOf('Bot 0008');

    // --- small covers, for a bot in use and (below) for an archived one
    const smallUrl = id => `/api/bangju/archive/cover/${encodeURIComponent(id)}?small=1`;
    const liveSmall = await tab.image(smallUrl(b8), { header: true });
    const liveSize = liveSmall.status === 200 ? sizeOf(liveSmall.buffer) : {};
    ok('a bot in use: the small cover is a 320-pixel WebP that keeps its shape, far lighter than the original', liveSmall.status === 200 && liveSmall.type === 'image/webp'
        && liveSize.height === 320 && liveSize.width === 240 && liveSmall.bytes < tall.length / 8, `status ${liveSmall.status} ${liveSmall.type} ${liveSize.width}x${liveSize.height} ${liveSmall.bytes} vs ${tall.length}`);
    const liveFull = await tab.image(`/api/bangju/archive/cover/${encodeURIComponent(b8)}`, { header: true });
    ok('without "small" the original picture comes, byte for byte', liveFull.status === 200 && liveFull.buffer.equals(tall), `status ${liveFull.status} ${liveFull.bytes}`);
    const fake = await tab.image(smallUrl(b3), { header: true });
    ok('a cover that is not a real picture gives no small cover (the page keeps its letter tile)', fake.status === 404, `status ${fake.status}`);
    const guest = await tab.image(smallUrl(b8), { signedIn: false });
    ok('covers are only given to a signed-in page', guest.status === 401 || guest.status === 400 || guest.status === 403, `status ${guest.status}`);
    const smallFiles = () => fs.readdirSync(path.join(root, 'bangju/covers')).filter(name => name.startsWith('a320-'));
    ok('the small cover is kept on disk once, apart from the easy mode\'s', smallFiles().length === 1, smallFiles().join(','));
    // the larger one, for cards shown two to a row (the 320-pixel one would be blurred there)
    const liveLarge = await tab.image(`/api/bangju/archive/cover/${encodeURIComponent(b8)}?small=2`, { header: true });
    const largeSize = liveLarge.status === 200 ? sizeOf(liveLarge.buffer) : {};
    const largeFiles = () => fs.readdirSync(path.join(root, 'bangju/covers')).filter(name => name.startsWith('a720-'));
    ok('"small=2" gives a 720-pixel WebP of the same shape, kept on disk beside the small one', liveLarge.status === 200 && liveLarge.type === 'image/webp' && largeSize.height === 720 && largeSize.width === 540
        && liveLarge.bytes > liveSmall.bytes && liveLarge.bytes < tall.length && largeFiles().length === 1 && smallFiles().length === 1, `status ${liveLarge.status} ${largeSize.width}x${largeSize.height} ${liveLarge.bytes} / files ${largeFiles().length}+${smallFiles().length}`);

    const moved = await tab.post('/api/bangju/archive/move', { ids: [b3, b5, b7, b9], direction: 'archive' });
    tab = await client(base).login(); read = await tab.readDb();
    await tab.patchDb([{ op: 'replace', path: '/characterOrder', value: [{ name: '가', data: [], color: '', id: 'folder-a' }, ...others] }], serverHash(read.db));
    ok('setup: four bots archived', moved.json.moved?.length === 4);
    const keptSmall = await tab.image(smallUrl(b5), { header: true });
    const keptFull = await tab.image(`/api/bangju/archive/cover/${encodeURIComponent(b5)}`, { header: true });
    ok('an archived bot: small cover and original both come from its kept picture', keptSmall.status === 200 && sizeOf(keptSmall.buffer).height === 320 && keptFull.status === 200 && keptFull.buffer.equals(tall),
        `small ${keptSmall.status}, full ${keptFull.status}`);

    // --- folders made in the archive
    const list = async () => (await tab.get('/api/bangju/archive')).json;
    const made = await tab.post('/api/bangju/archive/folders/create', { name: '  정리함  ' });
    const madeId = made.json.folder?.id;
    const afterMake = await list();
    ok('a folder can be made in the archive; it is listed after the app\'s folders, marked as made here', made.status === 200 && made.json.folder.name === '정리함' && /^[0-9a-f-]{36}$/.test(madeId)
        && JSON.stringify(afterMake.folders) === JSON.stringify([{ id: 'folder-a', name: '가' }, { id: madeId, name: '정리함', made: true }]), JSON.stringify(afterMake.folders));
    ok('it is kept on the archive\'s side; the app\'s own folder list is untouched', madeOnDisk().length === 1 && madeOnDisk()[0].id === madeId && appFolders().length === 1 && appFolders()[0].id === 'folder-a');
    const badNames = [
        await tab.post('/api/bangju/archive/folders/create', { name: '정리함' }),
        await tab.post('/api/bangju/archive/folders/create', { name: ' 가 ' }),
        await tab.post('/api/bangju/archive/folders/create', { name: '   ' }),
        await tab.post('/api/bangju/archive/folders/create', { name: '가'.repeat(61) }),
        await tab.post('/api/bangju/archive/folders/create', {}),
    ];
    ok('a name already used (here or in the app), an empty one or a too long one is refused', badNames.every(answer => answer.status === 400) && badNames[0].json.error === 'A folder with this name already exists'
        && badNames[1].json.error === 'A folder with this name already exists' && badNames[2].json.error === 'Folder name is empty' && madeOnDisk().length === 1, badNames.map(answer => `${answer.status} ${answer.json?.error}`).join(' | '));

    const chosen = await tab.post('/api/bangju/archive/folder', { ids: [b3, b5], folderId: madeId });
    const afterChoose = await list();
    ok('archived bots can be put into it', chosen.json.changed === 2 && chosen.json.folderName === '정리함' && afterChoose.archived.filter(c => c.folderId === madeId).map(c => c.name).sort().join() === 'Bot 0003,Bot 0005'
        && afterChoose.archived.find(c => c.id === b3).folderName === undefined, JSON.stringify(afterChoose.archived.map(c => [c.name, c.folderId, c.folderName])));
    const renamed = await tab.post('/api/bangju/archive/folders/rename', { id: madeId, name: '새 정리함' });
    const afterRename = await list();
    ok('it can be renamed; the bots in it follow', renamed.status === 200 && renamed.json.bots === 2 && afterRename.folders.find(folder => folder.id === madeId).name === '새 정리함'
        && JSON.parse(fs.readFileSync(path.join(store, 'index.json'), 'utf8')).characters.find(entry => entry.id === b3).order.folderName === '새 정리함', JSON.stringify(renamed.json));
    const wrong = [
        await tab.post('/api/bangju/archive/folders/rename', { id: 'folder-a', name: '다른 이름' }),
        await tab.post('/api/bangju/archive/folders/delete', { id: 'folder-a' }),
        await tab.post('/api/bangju/archive/folders/rename', { id: 'no-such', name: '다른 이름' }),
        await tab.post('/api/bangju/archive/folders/delete', { id: 'no-such' }),
        await tab.post('/api/bangju/archive/folders/rename', { id: madeId, name: '가' }),
    ];
    ok('the app\'s own folders cannot be renamed or removed here, nor unknown ones, nor to a name in use', wrong.every(answer => answer.status === 400) && wrong[0].json.error === 'This folder belongs to the app'
        && wrong[2].json.error === 'Folder not found' && appFolders()[0].name === '가' && appFolders().length === 1, wrong.map(answer => `${answer.status} ${answer.json?.error}`).join(' | '));

    // removing a made folder: its bots go outside folders, nothing else happens
    const temporary = (await tab.post('/api/bangju/archive/folders/create', { name: '임시' })).json.folder.id;
    await tab.post('/api/bangju/archive/folder', { ids: [b7], folderId: temporary });
    const removed = await tab.post('/api/bangju/archive/folders/delete', { id: temporary });
    const afterRemove = await list();
    ok('a made folder can be removed: its bots will come back outside folders, and the undo of that choice is dropped', removed.status === 200 && removed.json.bots === 1 && !afterRemove.folders.some(folder => folder.id === temporary)
        && afterRemove.archived.find(c => c.id === b7).folderId === '' && (await tab.get('/api/bangju/archive/status')).json.lastEdit === null && afterRemove.totals.archived === 4, JSON.stringify(removed.json));

    // --- the first bot restored from a made folder brings the folder into the app
    const first = await tab.post('/api/bangju/archive/move', { ids: [b3], direction: 'restore' });
    tab = await client(base).login(); read = await tab.readDb();
    const inApp = read.db.characterOrder.find(item => item.id === madeId);
    ok('restoring a bot from a made folder creates that folder in the app, the way the app makes one (at the end, with the bot in it)', first.json.moved?.length === 1 && Boolean(inApp)
        && JSON.stringify(inApp) === JSON.stringify({ id: madeId, name: '새 정리함', color: 'default', data: [c3] }) && read.db.characterOrder[read.db.characterOrder.length - 1].id === madeId
        && read.db.characterOrder.find(item => item.id === 'folder-a').data.length === 0, JSON.stringify(read.db.characterOrder.filter(item => typeof item === 'object')));
    const afterFirst = await list();
    ok('from then on it is the app\'s folder: no longer kept as made here, and the other bot is still remembered in it', madeOnDisk().length === 0
        && JSON.stringify(afterFirst.folders) === JSON.stringify([{ id: 'folder-a', name: '가' }, { id: madeId, name: '새 정리함' }]) && afterFirst.archived.find(c => c.id === b5).folderId === madeId, JSON.stringify(afterFirst.folders));
    const ownNow = await tab.post('/api/bangju/archive/folders/rename', { id: madeId, name: '또 바꿈' });
    ok('and it can no longer be renamed here', ownNow.status === 400 && ownNow.json.error === 'This folder belongs to the app');
    const second = await tab.post('/api/bangju/archive/move', { ids: [b5], direction: 'restore' });
    tab = await client(base).login(); read = await tab.readDb();
    ok('the next bot goes into the same folder, after the first', second.json.moved?.length === 1 && read.db.characterOrder.find(item => item.id === madeId).data.join() === [c3, c5].join()
        && read.db.characterOrder.filter(item => item.id === madeId).length === 1, JSON.stringify(read.db.characterOrder.find(item => item.id === madeId)));

    // the app still lists the bot in its old folder (not opened since archiving), and a made folder is chosen: created, moved, listed once
    const again = await tab.post('/api/bangju/archive/move', { ids: [b3], direction: 'archive' });
    const fresh = (await tab.post('/api/bangju/archive/folders/create', { name: '두 번째' })).json.folder.id;
    await tab.post('/api/bangju/archive/folder', { ids: [b3], folderId: fresh });
    const back = await tab.post('/api/bangju/archive/move', { ids: [b3], direction: 'restore' });
    tab = await client(base).login(); read = await tab.readDb();
    const every = read.db.characterOrder.flatMap(item => (typeof item === 'string' ? [item] : item.data));
    ok('a bot the app still lists in another folder moves into the newly made one, listed once', again.json.moved?.length === 1 && back.json.moved?.length === 1
        && read.db.characterOrder.find(item => item.id === fresh)?.data.join() === c3 && read.db.characterOrder.find(item => item.id === madeId).data.join() === c5 && every.filter(id => id === c3).length === 1
        && madeOnDisk().length === 0, JSON.stringify(read.db.characterOrder.filter(item => typeof item === 'object')));

    // a made folder nobody was put into stays on the archive's side and never reaches the app
    const unused = (await tab.post('/api/bangju/archive/folders/create', { name: '안 쓴 폴더' })).json.folder.id;
    const lastOut = await tab.post('/api/bangju/archive/move', { ids: [b7, b9], direction: 'restore' });
    tab = await client(base).login(); read = await tab.readDb();
    ok('a made folder with no bot restored from it never reaches the app', lastOut.json.moved?.length === 2 && !read.db.characterOrder.some(item => item.id === unused) && madeOnDisk().length === 1
        && read.db.characters.length === list0.totals.active && (await list()).totals.archived === 0, JSON.stringify({ made: madeOnDisk(), characters: read.db.characters.length }));
})().catch(e => { console.error('TEST CRASHED', e); process.exit(1); });
