'use strict';
// 방주 보관함 (B1): 서버 주소.
//
// 브라우저의 저장 경로(/api/patch, /api/write)를 타지 않는다. 순서는 이렇다.
//   1. 먼저 열려 있던 탭을 전부 낡은 것으로 적어(revokeSessions, open-pages.cjs) 옛 목록을
//      다시 올리지 못하게 하고, 그다음에 폴더를 옮긴다(빠름). 적지 못하면 옮기지 않는다.
//      옮기는 도중에 서버가 꺼져도 적은 것은 남는다. 여기서 바로 답한다.
//   2. 조금 뒤 서버가 파일에서 목록을 다시 읽는다(adopt, 느림). 이것을 '정리'라고
//      부른다. 잇달아 옮기면 마지막에 한 번만 한다. 그 사이에 앱이 열리면 서버가
//      스스로 다시 읽으므로 결과는 같다.
//   3. 다시 읽기가 실패하면, 아직 정리되지 않은 묶음을 전부 제자리로 되돌린다.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const dns = require('node:dns').promises;
const net = require('node:net');
const { createBangjuArchive, STORE_DIRECTORY, END_OF_LIST } = require('./archive.cjs');
const { createTwins } = require('./twins.cjs');
const { stableId } = require('../user-data-repository.cjs');
const { collectDatabaseAssetReferences, collectNestedAssetReferences } = require('../orphan-cleanup.cjs');
const { atomicWriteJson } = require('../file-store.cjs');
const tagEdit = require('./tag-edit.cjs');
const makersEdit = require('./makers.cjs');
const catalog = require('./catalog.cjs');
const looks = require('./looks.cjs');
const { createNames } = require('./names.cjs');
const { createAddonArchive, AddonArchiveError } = require('./addon-archive.cjs');
const { measureCard } = require('./measure.cjs');
const { registerBangjuStatusRoutes } = require('./status-read.cjs');
const appFolders = require('./app-folders.cjs');

// 봇을 넣거나 지울 때 앱이 한 번에 서버로 보낼 수 있는 한도(server.cjs의 express.json 한도).
const SERVER_REQUEST_LIMIT_BYTES = 100 * 1024 * 1024;

// The asset file names one bot's metadata refers to, found the way the app's
// own image cleanup finds them.
function botAssetReferences(metadata) {
    const references = collectDatabaseAssetReferences({ characters: [metadata] });
    collectNestedAssetReferences(metadata, references);
    return references;
}

function registerBangjuArchiveRoutes(app, {
    auth, queue, repository, dataRoot, isBlocked, flush, hasExternalChanges, adopt,
    revokeSessions, databaseBytes, kv, activeDatabase, vips, logger,
}) {
    const archive = createBangjuArchive({
        dataRoot,
        resolveActiveDirectory: id => repository.characterDirectoryPath(id),
        collectAssetReferences: botAssetReferences,
        // What the card registers as its pictures; names that only appear in its text are not in here.
        collectDeclaredReferences: metadata => collectDatabaseAssetReferences({ characters: [metadata] }),
        collectNestedReferences: collectNestedAssetReferences,
        toStableId: chaId => stableId(chaId, 'character'),
        kv, logger,
    });
    try {
        const recovered = archive.recover();
        if (recovered.migrated?.length) logger?.info?.(`[Bangju archive] Moved ${recovered.migrated.join(', ')} to risubard/bangju-archive so backups carry the archive`);
        if (recovered.interrupted) {
            logger?.warn?.(`[Bangju archive] A move was interrupted; the index was rebuilt from the folders (${recovered.remaining} bot(s) of that batch still wait)`);
        }
    } catch (error) {
        logger?.error?.('[Bangju archive] Recovery failed', error);
    }

    const elapsed = startedAt => Math.round(performance.now() - startedAt);
    // 옮겼지만 서버가 아직 다시 읽지 않은 묶음들. 다시 읽기가 실패하면 이것을 되돌린다.
    let unsettled = [];
    const opposite = direction => (direction === 'archive' ? 'restore' : 'archive');
    // 불러온 봇의 그림 목록은 서버가 목록을 다시 읽을 때까지 남겨 둔다(archive.cjs의 restoredNotRead). 다시 읽었으면 치운다.
    // 확실하지 않으면 그대로 둔다: 남아 있어도 그림이 조금 더 지켜질 뿐이다.
    function releaseWhenRead() {
        try {
            if (!unsettled.length && archive.restoredNotRead().length && !hasExternalChanges()) archive.releaseRestored();
        } catch (error) { logger?.warn?.('[Bangju archive] The picture lists of restored bots stay for now', error?.message || error); }
    }
    // 서버 보관 사본(database.bin)의 크기. 화면에 보여 주기만 하는 숫자다.
    // RisuBard는 대화를 저장하면 그 사본을 지워 두었다가, 누가 사본을 찾을 때(크기를 묻는 것도 포함) 봇 폴더들에서
    // 다시 만든다. 방주가 폴더를 옮긴 직후, 서버가 목록을 다시 읽기 전(unsettled)에는 목록에 있는 봇의 폴더가
    // 제자리에 없어서 그 다시 만들기가 "파일 없음(ENOENT)"으로 실패한다. 그래서
    //   · 옮긴 것이 정리되기 전에는 묻지 않고(null: 화면은 "정리 뒤에 나옵니다"라고 적는다),
    //   · 그 밖의 경우에도 이 숫자 때문에 요청이 실패하게 두지 않는다.
    const storedCopyBytes = () => {
        if (unsettled.length) return null;
        try { return databaseBytes(); }
        catch (error) {
            logger?.warn?.('[Bangju archive] The size of the stored copy could not be read (shown without it)', error);
            return null;
        }
    };
    // 검증 스크립트용: 'now'이면 옮긴 요청 안에서 정리까지 끝내고 답한다.
    const settleNowByDefault = process.env.BANGJU_ARCHIVE_SETTLE === 'now';
    const settleDelayMs = Math.max(0, Number(process.env.BANGJU_ARCHIVE_SETTLE_DELAY_MS ?? 5000) || 0);

    // --- 앱의 폴더 ---
    // 앱의 봇 목록 순서(settings/app.json의 characterOrder)는 봇 ID 또는 폴더({ id, name, data: [봇 ID] })로
    // 되어 있다. 봇이 목록에서 사라지면 앱이 폴더에서도 그 ID를 지우므로, 보관할 때 자리를 적어 두었다가
    // 불러올 때 같은 폴더의 같은 자리에 다시 넣는다.
    const SETTINGS_FILE = 'settings/app.json';
    function readSettings() {
        try { return JSON.parse(fs.readFileSync(path.join(dataRoot, SETTINGS_FILE), 'utf8')); } catch { return null; }
    }
    // What the app shows right now. The server's memory is newer than the file while a save is
    // waiting; after our own move the file is newer until the server has reloaded (which the app
    // opening can do before our own tidy-up runs).
    function currentSettings() {
        let memory = null;
        try { memory = activeDatabase ? activeDatabase() : null; } catch { /* read the file */ }
        if (!Array.isArray(memory?.characterOrder)) return readSettings();
        let stale = false;
        try { stale = unsettled.length > 0 && hasExternalChanges(); } catch { stale = unsettled.length > 0; }
        return stale ? readSettings() : memory;
    }
    function folderMap(settings = currentSettings()) {
        const folders = [];
        const where = new Map();
        const order = Array.isArray(settings?.characterOrder) ? settings.characterOrder : [];
        order.forEach((item, index) => {
            if (typeof item === 'string') where.set(item, { index });
            else if (item && typeof item === 'object' && Array.isArray(item.data)) {
                const folder = { id: String(item.id ?? ''), name: String(item.name ?? '') };
                folders.push(folder);
                item.data.forEach((chaId, at) => {
                    if (typeof chaId === 'string') where.set(chaId, { folderId: folder.id, folderName: folder.name, index: at });
                });
            }
        });
        return { folders, where };
    }

    // The app's whole list order as it was when a batch was archived (ids only), kept beside the
    // archive so it is backed up with it. A restore reads it to find a bot's old neighbours.
    const ORDERS = `${STORE_DIRECTORY}/orders`;
    function saveOrderSnapshot(settings) {
        const order = Array.isArray(settings?.characterOrder) ? settings.characterOrder : [];
        const slim = [];
        for (const item of order) {
            if (typeof item === 'string') slim.push(item);
            else if (item && typeof item === 'object' && Array.isArray(item.data)) {
                slim.push({ id: String(item.id ?? ''), name: String(item.name ?? ''), data: item.data.filter(chaId => typeof chaId === 'string') });
            }
        }
        if (!slim.length) return '';
        const name = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        atomicWriteJson(dataRoot, `${ORDERS}/${name}.json`, { schemaVersion: 1, takenAt: Date.now(), order: slim });
        return name;
    }
    function loadOrderSnapshot(name) {
        if (typeof name !== 'string' || !/^[a-z0-9-]+$/.test(name)) return null;
        try {
            const order = JSON.parse(fs.readFileSync(path.join(dataRoot, ORDERS, `${name}.json`), 'utf8'))?.order;
            return Array.isArray(order) ? order : null;
        } catch { return null; }
    }
    // Snapshots no archived bot points to any more.
    function pruneOrderSnapshots() {
        try {
            const used = new Set(archive.listArchived().map(entry => entry.order?.snapshot).filter(Boolean));
            const directory = path.join(dataRoot, ORDERS);
            for (const file of fs.readdirSync(directory)) {
                if (!used.has(file.replace(/\.json(\.sha256)?$/, ''))) fs.rmSync(path.join(directory, file), { force: true });
            }
        } catch { /* none kept yet */ }
    }

    // Puts restored bots back where they were: the same folder (or the list outside folders) and
    // the same place in it. Runs before the server reloads.
    // The place is found from the bot's old neighbours: right after the nearest earlier one that
    // is there now, else right before the nearest later one. So the old order comes back whether
    // the bots are restored together, in parts, or in any order.
    function restoreFolders(entries) {
        const settings = readSettings();
        if (!settings || !Array.isArray(settings.characterOrder)) return { placed: 0, intoFolders: 0 };
        const { where } = folderMap(settings);
        const snapshots = new Map();
        const snapshotOf = name => {
            if (!snapshots.has(name)) snapshots.set(name, loadOrderSnapshot(name));
            return snapshots.get(name);
        };
        const topKey = item => (typeof item === 'string' ? `c:${item}` : `f:${String(item?.id ?? '')}`);
        // Folders made in the archive: the app does not have them until the first bot kept in one comes back.
        // Then the folder is added the way the app adds a new folder (at the end of its list, empty).
        const made = new Map(archive.madeFolders().map(folder => [folder.id, folder]));
        const adopted = [];
        const folderIn = id => {
            let folder = settings.characterOrder.find(item => isFolder(item, id));
            if (!folder && made.has(id)) {
                folder = { id, name: made.get(id).name, color: 'default', data: [] };
                settings.characterOrder.push(folder);
                adopted.push(id);
            }
            return folder || null;
        };
        const isFolder = (item, id) => item && typeof item === 'object' && String(item.id ?? '') === id && Array.isArray(item.data);
        const spot = (key, before, now, fallback) => {
            const at = before ? before.indexOf(key) : -1;
            if (at >= 0) {
                const present = new Set(now);
                for (let earlier = at - 1; earlier >= 0; earlier--) if (present.has(before[earlier])) return now.lastIndexOf(before[earlier]) + 1;
                for (let later = at + 1; later < before.length; later++) if (present.has(before[later])) return now.indexOf(before[later]);
            }
            return Math.min(Math.max(fallback | 0, 0), now.length);
        };
        let placed = 0;
        let intoFolders = 0;
        // Lowest old place first: a bot's earlier neighbours are then usually in before it.
        const sorted = entries.filter(entry => entry?.order).sort((a, b) => (a.order.index | 0) - (b.order.index | 0));
        for (const { chaId, order } of sorted) {
            if (typeof chaId !== 'string') continue;
            if (where.has(chaId)) {
                // Still listed (the app was not opened in between): it never left its place.
                // A folder chosen in the archive since then wins, so the bot is first taken out of that old place
                // (unless the chosen folder is gone: then it stays where the app lists it).
                const now = where.get(chaId);
                if (!order.chosen || (now.folderId || '') === (order.folderId || '')) continue;
                if (order.folderId && !folderIn(order.folderId)) continue;
                if (now.folderId) {
                    const holder = settings.characterOrder.find(item => isFolder(item, now.folderId));
                    if (holder) holder.data = holder.data.filter(id => id !== chaId);
                } else {
                    settings.characterOrder = settings.characterOrder.filter(item => item !== chaId);
                }
                where.delete(chaId);
            }
            const old = order.snapshot ? snapshotOf(order.snapshot) : null;
            if (order.folderId) {
                const folder = folderIn(order.folderId);
                // The folder was deleted meanwhile: the app lists the bot outside folders.
                if (!folder) continue;
                const before = old?.find(item => isFolder(item, order.folderId))?.data || null;
                folder.data.splice(spot(chaId, before, folder.data, order.index), 0, chaId);
                intoFolders += 1;
            } else {
                const before = old ? old.map(topKey) : null;
                settings.characterOrder.splice(spot(`c:${chaId}`, before, settings.characterOrder.map(topKey), order.index), 0, chaId);
            }
            where.set(chaId, order);
            placed += 1;
        }
        if (placed) atomicWriteJson(dataRoot, SETTINGS_FILE, settings);
        // (only after the app's list is written: a crash in between leaves the folder known on both sides, which the list tidies)
        if (placed && adopted.length) archive.forgetFolders(adopted);
        return { placed, intoFolders, ...(adopted.length ? { madeFolders: adopted.length } : {}) };
    }

    // 화면에 주는 폴더 목록: 앱의 폴더(앱에 보이는 순서)에 이어, 보관함에서 만들어 아직 앱에 없는 폴더(made).
    // 앱에 이미 생긴 폴더의 기록은 여기서 지운다.
    function allFolders(placement = folderMap()) {
        const inApp = new Set(placement.folders.map(folder => folder.id));
        const made = archive.madeFolders();
        const stale = made.filter(folder => inApp.has(folder.id)).map(folder => folder.id);
        if (stale.length) archive.forgetFolders(stale);
        return placement.folders.concat(made.filter(folder => !inApp.has(folder.id)).map(folder => ({ id: folder.id, name: folder.name, made: true })));
    }

    // --- 쓰는 봇의 태그와 표지 ---
    // 서버가 목록을 메모리에 들고 있으면(앱이 한 번이라도 열렸으면) 거기서 읽는다. 아니면 봇의
    // metadata.json에서 읽어야 하는데, 봇이 많으면 오래 걸리므로 뒤에서 조금씩 읽어 적어 둔다.
    const FACTS_FILE = 'active-facts.json';
    let factsCache = null;
    const factsQueue = [];
    const factsQueued = new Set();
    let factsBusy = false;
    function cachedFacts() {
        if (!factsCache) {
            factsCache = new Map();
            try {
                const stored = JSON.parse(fs.readFileSync(path.join(archive.archiveRoot, FACTS_FILE), 'utf8'));
                for (const [id, value] of Object.entries(stored?.bots || {})) factsCache.set(id, value);
            } catch { /* nothing cached yet */ }
        }
        return factsCache;
    }
    function readFactsFromDisk(id) {
        const file = path.join(dataRoot, repository.characterDirectoryPath(id), 'metadata.json');
        const stat = fs.statSync(file);
        return { stamp: `${stat.size}:${Math.round(stat.mtimeMs)}`, ...archive.listFacts(JSON.parse(fs.readFileSync(file, 'utf8'))) };
    }
    function queueFacts(id) {
        if (factsQueued.has(id)) return;
        factsQueued.add(id);
        factsQueue.push(id);
        if (factsBusy) return;
        factsBusy = true;
        (async () => {
            let read = 0;
            while (factsQueue.length) {
                const next = factsQueue.shift();
                try { cachedFacts().set(next, readFactsFromDisk(next)); } catch { /* the bot left or is unreadable */ }
                factsQueued.delete(next);
                read += 1;
                // One bot's file at a time, with room for other requests in between.
                await new Promise(resolve => setTimeout(resolve, read % 20 === 0 ? 30 : 0));
            }
            try {
                fs.mkdirSync(archive.archiveRoot, { recursive: true });
                fs.writeFileSync(path.join(archive.archiveRoot, FACTS_FILE), JSON.stringify({ schemaVersion: 1, bots: Object.fromEntries(cachedFacts()) }));
            } catch { /* kept in memory only */ }
        })().finally(() => { factsBusy = false; });
    }
    const factsPending = () => factsQueue.length + (factsBusy ? 1 : 0);

    // Until the server reloads, its list index still names archived bots; leave them out.
    function activeEntries(archivedEntries = archive.listArchived()) {
        const archivedIds = new Set(archivedEntries.map(entry => entry.id));
        return (repository.loadSidebarIndex().characters || []).filter(character => !archivedIds.has(character.id));
    }

    // The last time a bot was talked to, from the list index entry (its chats carry their last date).
    // 주의: 이 값은 "마지막으로 대화한 때"가 아니다. 색인의 updatedAt은 봇 카드에 적힌 수정 날짜(없으면 저장한 때)이고, 앱은 대화의 lastDate를 적지 않는다.
    // 보관함 화면은 이 값을 쓰지 않는다: 마지막으로 쓴 때는 봇의 lastInteraction을 재어 둔 값(measures의 u)으로 본다. 예전 화면·기록과의 호환을 위해 남겨 둔다.
    const lastChatAt = entry => Math.max(0, entry?.updatedAt || 0, ...(entry?.chats || []).map(chat => chat?.lastDate || 0));

    // Tags and cover of the bots in use, from the list the server holds in memory (null when it holds none yet).
    function memoryFacts() {
        try {
            const characters = activeDatabase ? activeDatabase()?.characters : null;
            if (!Array.isArray(characters) || !characters.length) return null;
            const facts = new Map();
            for (const character of characters) {
                if (typeof character?.chaId === 'string') facts.set(stableId(character.chaId, 'character'), archive.listFacts(character));
            }
            return facts;
        } catch { return null; }
    }

    // One bot's tags and cover name, wherever they can be had right now.
    function factsOf(id) {
        const known = memoryFacts()?.get(id) || cachedFacts().get(id);
        if (known) return known;
        try {
            const read = readFactsFromDisk(id);
            cachedFacts().set(id, read);
            return read;
        } catch { return null; }
    }

    function listActive(archivedEntries, placement = folderMap()) {
        const memory = memoryFacts();
        const cache = memory ? null : cachedFacts();
        const folderOf = new Map();
        for (const [chaId, place] of placement.where) folderOf.set(stableId(chaId, 'character'), place.folderId || '');
        return activeEntries(archivedEntries).map(character => {
            let cardBytes = 0;
            let stamp = '';
            try {
                const stat = fs.statSync(path.join(dataRoot, repository.characterDirectoryPath(character.id), 'metadata.json'));
                cardBytes = stat.size;
                stamp = `${stat.size}:${Math.round(stat.mtimeMs)}`;
            } catch { /* Listed but unreadable: shown with size 0. */ }
            let known = memory?.get(character.id);
            if (!known && cache) {
                const cached = cache.get(character.id);
                if (cached && cached.stamp === stamp) known = cached;
                // Not read yet (or the bot changed): read it in the background; the page asks again.
                else if (stamp) queueFacts(character.id);
            }
            return {
                id: character.id, name: character.name || '', cardBytes, chats: (character.chats || []).length,
                lastChatAt: lastChatAt(character), tags: known?.tags || [], hasCover: Boolean(known?.image), site: known?.site === true,
                folderId: folderOf.get(character.id) || '',
            };
        });
    }

    // The server orders bots and their chats by its list index and puts anything
    // it does not find there at the end. Put the remembered entries back first,
    // so the reload that follows restores the old order.
    function restoreListOrder(entries) {
        const sidebar = repository.loadSidebarIndex();
        const characters = Array.isArray(sidebar.characters) ? sidebar.characters.slice() : [];
        const present = new Set(characters.map(character => character.id));
        for (const { position, entry } of entries.slice().sort((a, b) => a.position - b.position)) {
            if (!entry?.id || present.has(entry.id)) continue;
            characters.splice(Math.min(position, characters.length), 0, entry);
            present.add(entry.id);
        }
        atomicWriteJson(dataRoot, 'index/sidebar.json', { ...sidebar, characters });
    }

    // 어느 설치본이 돌고 있는지 알려 준다(로그인 불필요). build-info.json은 시험용
    // 설치본을 만들 때 워크플로가 넣는다. 본 설치본에는 그 파일이 없으므로, 보관함 코드
    // 파일들의 내용으로 만든 표시(code)를 같이 준다. 코드가 같으면 어느 설치본이든 값이 같다.
    let codeMark = '';
    try {
        const mark = crypto.createHash('sha256');
        for (const name of ['archive.cjs', 'archive-routes.cjs', 'archive-page.html', 'tag-edit.cjs', 'twins.cjs', 'measure.cjs', 'app-folders.cjs', 'makers.cjs', 'catalog.cjs', 'looks.cjs', 'names.cjs', 'addon-archive.cjs']) mark.update(fs.readFileSync(path.join(__dirname, name)));
        codeMark = mark.digest('hex').slice(0, 7);
    } catch { /* shown without it */ }
    app.get('/api/bangju/version', (req, res) => {
        let build = { commit: '', builtAt: null };
        try { build = JSON.parse(fs.readFileSync(path.join(__dirname, 'build-info.json'), 'utf8')); } catch { /* not a test build */ }
        res.set('Cache-Control', 'no-store').json({ feature: 'bangju-archive', ...build, code: codeMark });
    });

    // 보관함 화면. 본 화면(SPA)과 따로 열리며, 본 화면이 안 열려도 쓸 수 있다.
    const pagePath = path.join(__dirname, 'archive-page.html');
    app.get('/bangju/archive', (req, res) => {
        res.set('Cache-Control', 'no-store').type('html').send(fs.readFileSync(pagePath));
    });

    // 마지막 결과를 남겨 둔다. 오래 걸려서 화면과의 연결이 끊기거나 창을 닫아도,
    // 다시 열면 결과(걸린 시간 등)를 볼 수 있다.
    function remember(file, value) {
        try {
            fs.mkdirSync(archive.archiveRoot, { recursive: true });
            fs.writeFileSync(path.join(archive.archiveRoot, file), JSON.stringify(value));
        } catch (error) {
            logger?.warn?.('[Bangju archive] Could not record a result', error);
        }
    }
    function recall(file) {
        try { return JSON.parse(fs.readFileSync(path.join(archive.archiveRoot, file), 'utf8')); } catch { return null; }
    }

    let running = null;
    let queued = 0;
    let settleTimer = null;
    let settleState = { state: 'idle' };

    // 보관된 봇을 마지막으로 고친 것(태그, 만든 사람, 들어갈 폴더). 되돌리기에 쓴다.
    // 파일에는 봇마다의 전·후 값이 들어 있어 클 수 있으므로, 화면에는 요약만 주고 요약은 메모리에 둔다.
    const LAST_EDIT = 'last-edit.json';
    const summarizeEdit = record => (record && Array.isArray(record.edited) && record.edited.length
        ? {
            kind: record.kind, at: record.at, count: record.edited.length,
            ...(record.kind === 'tags' ? { mode: record.mode, tags: record.tags }
                : record.kind === 'makers' ? { change: record.change }
                : { folderId: record.folderId || '', folderName: record.folderName || '' }),
        }
        : null);
    let lastEdit;
    const lastEditSummary = () => {
        if (lastEdit === undefined) lastEdit = summarizeEdit(recall(LAST_EDIT));
        return lastEdit;
    };
    function rememberEdit(record) {
        if (!record.edited.length) return lastEditSummary();
        remember(LAST_EDIT, record);
        lastEdit = summarizeEdit(record);
        return lastEdit;
    }
    function forgetEdit() {
        fs.rmSync(path.join(archive.archiveRoot, LAST_EDIT), { force: true });
        lastEdit = null;
    }

    // Not queued on purpose: it must answer while a move holds the queue.
    app.get('/api/bangju/archive/status', async (req, res) => {
        if (!await auth(req, res)) return;
        let interrupted = null;
        if (!running) {
            try {
                const pending = archive.pendingBatch();
                if (pending) interrupted = { direction: pending.direction, total: pending.total, remaining: pending.remaining.length, startedAt: pending.startedAt };
            } catch { /* shown on the next poll */ }
        }
        res.set('Cache-Control', 'no-store').json({
            running, queued,
            settle: { ...settleState, bots: unsettled.reduce((total, batch) => total + batch.ids.length, 0) },
            last: recall('last-run.json'),
            lastSettle: recall('last-settle.json'),
            lastRecheck: recall('last-recheck.json'),
            lastEdit: lastEditSummary(),
            interrupted,
        });
    });

    // Moves folders one way and keeps the list order information in step.
    // `puttingBack`: the way back after a failed reload. That goes on even when the open pages cannot be written down
    // (they are refused all the same: open-pages.cjs then takes its file away, and every page has to load again).
    async function moveFolders(ids, direction, onProgress, { puttingBack = false } = {}) {
        const listed = repository.loadSidebarIndex().characters || [];
        const positions = new Map(listed.map((character, position) => [character.id, position]));
        let placement = null;
        let snapshot = '';
        if (direction === 'archive') {
            const settings = currentSettings();
            placement = folderMap(settings);
            try { snapshot = saveOrderSnapshot(settings); }
            catch (error) { logger?.warn?.('[Bangju archive] Could not keep the list order of this batch', error); }
        }
        const result = await archive.move({
            ids, direction, onProgress,
            // Every page that is open now holds a list that is about to be wrong. Written down before the first folder moves.
            beforeFirst: () => revokeSessions({ strict: !puttingBack }),
            sidebarOf: id => (positions.has(id) ? { position: positions.get(id), entry: listed[positions.get(id)] } : null),
            orderOf: chaId => {
                const place = placement?.where.get(chaId);
                return place ? { ...place, ...(snapshot ? { snapshot } : {}) } : null;
            },
            pause: () => new Promise(resolve => setImmediate(resolve)),
        });
        if (direction === 'restore' && result.restoredSidebar.length) restoreListOrder(result.restoredSidebar);
        if (direction === 'restore' && result.restoredOrder.length) {
            try {
                const put = restoreFolders(result.restoredOrder);
                result.foldersRestored = put.placed;
                result.intoFolders = put.intoFolders;
            } catch (error) { logger?.warn?.('[Bangju archive] Could not put restored bots back into their folders', error); }
        }
        pruneOrderSnapshots();
        return result;
    }

    // 정리: 서버가 파일에서 목록을 다시 읽게 한다. 저장 대기줄 안에서만 부른다.
    async function settleWithinQueue() {
        if (!unsettled.length) return { status: 'nothing' };
        if (isBlocked()) return { status: 'postponed' };
        const startedAt = performance.now();
        const batches = unsettled;
        const bots = batches.reduce((total, batch) => total + batch.ids.length, 0);
        const finish = result => {
            const settled = { ...result, bots, totalMs: elapsed(startedAt), finishedAt: new Date().toISOString() };
            remember('last-settle.json', settled);
            return settled;
        };
        try {
            // 검증 스크립트가 되돌리기 경로를 시험할 때만 쓰는 스위치.
            if (process.env.BANGJU_ARCHIVE_TEST_FAIL_RELOAD === '1') throw new Error('injected reload failure (test)');
            // If the app was opened in between, the server has already reloaded on its own.
            const adopted = hasExternalChanges() ? await adopt() : null;
            unsettled = [];
            releaseWhenRead();
            logger?.info?.(`[Bangju archive] settled ${bots} bot(s) in ${elapsed(startedAt)}ms`);
            return finish({ status: 'done', adopted: Boolean(adopted), etag: adopted?.etag ?? null, storedCopyBytes: storedCopyBytes() });
        } catch (error) {
            // The server could not reload its list: put every unsettled folder back, newest batch first.
            let rolledBack = 0;
            const notRolledBack = [];
            for (const batch of batches.slice().reverse()) {
                try {
                    const back = await moveFolders(batch.ids, opposite(batch.direction), undefined, { puttingBack: true });
                    rolledBack += back.moved.length;
                    notRolledBack.push(...back.failed);
                } catch (rollbackError) {
                    notRolledBack.push(...batch.ids.map(id => ({ id, error: String(rollbackError?.message || rollbackError) })));
                }
            }
            unsettled = [];
            try { if (hasExternalChanges()) await adopt(); } catch { /* the next page load reloads the list again */ }
            releaseWhenRead();
            logger?.error?.('[Bangju archive] Reload failed; folders were moved back', error);
            return finish({
                status: 'rolled-back',
                code: 'BANGJU_ARCHIVE_ROLLED_BACK',
                error: `목록을 다시 읽지 못해 원래대로 되돌렸습니다: ${String(error?.message || error)}`,
                rolledBack, notRolledBack,
            });
        }
    }

    function scheduleSettle() {
        clearTimeout(settleTimer);
        settleState = { state: 'pending', since: new Date().toISOString() };
        settleTimer = setTimeout(() => {
            settleTimer = null;
            queue(async () => {
                settleState = { state: 'running', since: new Date().toISOString() };
                try {
                    const settled = await settleWithinQueue();
                    if (settled.status === 'postponed') scheduleSettle();
                } finally {
                    if (settleState.state === 'running') settleState = { state: 'idle' };
                }
            }).catch(error => {
                settleState = { state: 'idle' };
                logger?.error?.('[Bangju archive] Settle failed', error);
            });
        }, settleDelayMs);
        settleTimer.unref?.();
    }

    app.get('/api/bangju/archive', async (req, res, next) => {
        if (!await auth(req, res)) return;
        try {
            await queue(async () => {
                const startedAt = performance.now();
                const stored = archive.listArchived();
                const placement = folderMap();
                const folders = allFolders(placement);
                const folderIds = new Set(folders.map(folder => folder.id));
                const active = listActive(stored, placement);
                // The stored entries also carry what a restore needs; the list shows the basics.
                const archived = stored.map(entry => ({
                    id: entry.id, name: entry.name, cardBytes: entry.cardBytes, chats: entry.chats,
                    assetCount: entry.assetCount, archivedAt: entry.archivedAt,
                    lastChatAt: lastChatAt(entry.sidebar), tags: entry.tags || [], hasCover: Boolean(entry.image), site: entry.site === true,
                    // The app folder it was in. A folder deleted since then is shown by its old name.
                    folderId: entry.order?.folderId || '',
                    ...(entry.order?.folderId && !folderIds.has(entry.order.folderId) ? { folderName: entry.order.folderName || '' } : {}),
                    ...(entry.missingAssets ? { missingAssets: entry.missingAssets } : {}),
                }));
                const sum = list => list.reduce((total, item) => total + (item.cardBytes || 0), 0);
                res.json({
                    active, archived,
                    folders,
                    // 쓰는 봇 가운데 태그·표지를 아직 읽지 못한 수. 화면이 조금 뒤 /facts로 다시 묻는다.
                    factsPending: factsPending(),
                    // 휴지통: 보관함에서 지운 봇. 되살리거나 완전히 지울 때까지 여기 있다.
                    trash: archive.listTrash().map(entry => ({
                        id: entry.id, name: entry.name || entry.directory, cardBytes: entry.cardBytes || 0, chats: entry.chats || 0,
                        tags: entry.tags || [], deletedAt: entry.deletedAt || 0, hasCover: false, site: entry.site === true,
                        folderId: '',
                    })),
                    totals: {
                        active: active.length, activeCardBytes: sum(active),
                        archived: archived.length, archivedCardBytes: sum(archived),
                        // 그림 이름표가 아직 없는 보관 봇(백업을 되돌린 직후 등). 화면이 '다시 확인'을 권한다.
                        unprotectedBots: archive.unprotectedCount(stored),
                        // 서버가 보관하는 전체 사본(채팅 포함). 앱이 열 때 받는 양이 아니다.
                        storedCopyBytes: storedCopyBytes(),
                        serverRequestLimitBytes: SERVER_REQUEST_LIMIT_BYTES,
                    },
                    listMs: elapsed(startedAt),
                });
            });
        } catch (error) { next(error); }
    });

    // 쓰는 봇의 태그·표지 여부(뒤에서 읽고 있는 것의 진행 상황). 목록을 통째로 다시 받지 않게 따로 준다.
    app.get('/api/bangju/archive/facts', async (req, res) => {
        if (!await auth(req, res)) return;
        const facts = {};
        const memory = memoryFacts();
        for (const [id, value] of memory || cachedFacts()) facts[id] = { tags: value.tags || [], hasCover: Boolean(value.image), site: value.site === true };
        res.set('Cache-Control', 'no-store').json({ pending: memory ? 0 : factsPending(), facts });
    });

    // 내용이 똑같은 봇: 쓰는 것과 보관함 양쪽에 카드 내용이 100% 같은 봇이 있으면 알려 준다.
    // 카드 파일을 읽기만 하고, 뒤에서 조금씩 읽는다(한 번 읽은 봇은 파일이 바뀔 때만 다시 읽는다).
    const twins = createTwins({ cacheFile: path.join(archive.archiveRoot, 'content-prints.json'), logger });
    // 봇들의 파일을 한 번 훑어, 바뀐 것만 다시 읽게 한다(값은 twins가 기억해 둔다). 여러 경로가 같이 쓴다.
    const lookNow = force => queue(async () => {
        const stored = archive.listArchived();
        const cardOf = id => { try { return path.join(dataRoot, repository.characterDirectoryPath(id), 'metadata.json'); } catch { return ''; } };
        const active = activeEntries(stored).map(entry => ({ id: entry.id, file: cardOf(entry.id) })).filter(item => item.file);
        const archived = [];
        for (const entry of stored) { try { archived.push({ id: entry.id, file: archive.archivedCardFile(entry) }); } catch { /* an entry without a folder */ } }
        twins.look(active, archived, { force });
    });
    // 보관된 봇에 적힌 만든 사람(두 칸이 다 적힌 것만, 겹치는 것은 한 번). 간편 모드가 짝을 알아낼 때 쓴다:
    // 간편 모드는 쓰는 봇만 갖고 있어서, 보관된 봇에서만 알 수 있는 짝은 여기서 받아 간다. 읽기만 한다.
    app.get('/api/bangju/archive/makers', async (req, res, next) => {
        if (!await auth(req, res)) return;
        try {
            await lookNow(false);
            const seen = new Set();
            const makers = [];
            for (const measure of Object.values(twins.measures().archived)) {
                if (!measure.mr || !measure.mc) continue;
                const key = measure.mr + '\n' + measure.mc;
                if (seen.has(key)) continue;
                seen.add(key);
                makers.push({ realm: measure.mr, community: measure.mc });
            }
            res.set('Cache-Control', 'no-store').json({ pending: twins.pending(), makers });
        } catch (error) { next(error); }
    });
    app.get('/api/bangju/archive/twins', async (req, res, next) => {
        if (!await auth(req, res)) return;
        try {
            await lookNow(req.query.fresh === '1');
            // measures: 봇마다의 대략 토큰 수, 에셋 그림 수, 만든 날짜, 비슷한 봇 묶음. 같은 읽기에서 나온다(아직 못 읽은 봇은 빠져 있다).
            res.set('Cache-Control', 'no-store').json({ pending: twins.pending(), ...twins.twins(), measures: twins.measures() });
        } catch (error) { next(error); }
    });

    // 표지 그림. 보관된 봇은 보관함이 지키고 있는 그림에서, 쓰는 봇은 앱의 그림 창고에서 준다.
    // 원본 크기 그대로라서 화면은 '표지 보기'를 켰을 때 보이는 줄만 받아 간다.
    const COVER_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif' };
    // 표지. ?small=1 이면 작게 줄인 그림(긴 쪽 320픽셀 WebP)을 준다: 화면의 카드가 쓰는 것으로, 원본(수 MB짜리도 있다)보다
    // 훨씬 가볍다. 처음 한 번만 줄여서 자료 폴더의 bangju/covers에 두고(지워도 다시 만들어지는 캐시), 못 줄이는 그림은
    // 404로 답해 화면이 글자 표지를 그대로 둔다. small이 없으면 원본을 준다("크게 보기").
    const SMALL_SIDE = 320;
    // 카드를 크게(한 줄에 두 장) 볼 때 쓰는 더 큰 것. 320픽셀짜리를 늘리면 흐려서, 그때만 따로 만들어 둔다.
    const LARGE_SIDE = 720;
    const SMALL_QUALITY = 72;
    const SMALL_SOURCE_LIMIT = 48 * 1024 * 1024;
    const smallDirectory = path.join(dataRoot, 'bangju', 'covers');
    let smallChain = Promise.resolve();
    const smallMaking = new Map();
    function smallCover(file, readSource, side = SMALL_SIDE) {
        if (fs.existsSync(file)) return Promise.resolve(fs.readFileSync(file));
        const running = smallMaking.get(file);
        if (running) return running;
        // 줄이는 일은 메모리를 쓴다. 카드가 한꺼번에 여러 장 보여도 한 번에 하나씩만 줄인다.
        const job = smallChain.catch(() => {}).then(async () => {
            await new Promise(resolve => setImmediate(resolve));
            if (fs.existsSync(file)) return fs.readFileSync(file);
            const source = readSource();
            if (!source || !source.length || source.length > SMALL_SOURCE_LIMIT) return null;
            const library = await vips();
            const image = library.Image.thumbnailBuffer(Buffer.from(source), side, { height: side, size: 'down' });
            let small;
            try { small = Buffer.from(image.writeToBuffer('.webp', { Q: SMALL_QUALITY })); }
            finally { image.delete(); }
            fs.mkdirSync(smallDirectory, { recursive: true });
            const temporary = `${file}.${process.pid}.tmp`;
            fs.writeFileSync(temporary, small);
            fs.renameSync(temporary, file);
            return small;
        });
        smallChain = job;
        smallMaking.set(file, job);
        job.catch(() => {}).finally(() => smallMaking.delete(file));
        return job;
    }
    // Where the cover of a bot is: its name, a stamp that changes with it, and a way to read it. name '' = the bot has no cover.
    // `hint`: what the caller already knows, so nothing is looked up again: { entry } for a kept bot (its line in the archive's
    // list), { facts } for a bot in use. One bot at a time needs none; going over every bot, the lists must be read once, not
    // once per bot (with thousands of bots that was minutes).
    function coverSource(id, hint = null) {
        const stored = hint ? (hint.entry || null) : archive.listArchived().find(entry => entry.id === id);
        const kept = stored ? archive.archivedCoverPath(id, stored) : null;
        if (kept) {
            const stat = fs.statSync(kept);
            return { name: kept, stamp: `${stat.size}-${Math.round(stat.mtimeMs)}`, read: () => fs.readFileSync(kept) };
        }
        const name = stored ? (stored.image || '') : ((hint ? hint.facts : factsOf(id))?.image || '');
        if (name && kv?.get) return { name, stamp: String(kv.updatedAt ? (kv.updatedAt(`assets/${name}`) ?? '') : ''), read: () => kv.get(`assets/${name}`) };
        return { name: '', stamp: '', read: () => null };
    }
    // The small cover of a bot (WebP, made once and kept), or null when there is none or it cannot be made.
    async function smallCoverOf(id, source = coverSource(id), side = SMALL_SIDE) {
        if (typeof vips !== 'function') return null;
        const { name, stamp, read } = source;
        if (!name) return null;
        // One small file per picture (not per bot): bots that share a cover share it.
        const key = crypto.createHash('sha256').update(name).digest('hex').slice(0, 32);
        const file = path.join(smallDirectory, `a${side}-${key}-${stamp.replace(/[^0-9a-zA-Z-]/g, '')}.webp`);
        try { return await smallCover(file, read, side); } catch (error) { logger?.warn?.('[Bangju archive] Could not make a small cover', error?.message || error); return null; }
    }
    // --- 그림·카드로 봇 찾기 ---
    // 화면에 끌어다 놓은 그림(32x32로 줄인 것)과 표지가 비슷한 봇, 끌어다 놓은 봇 카드의 글과 겹치는 봇을 찾아 준다. 읽기만 한다.
    // 이미 갖고 있는 봇 하나(bot)를 내면 그 봇의 표지·글과 비슷한 다른 봇을 찾아 준다.
    // 표지마다의 그림 지문은 처음 한 번 계산해 작은 표지 옆(bangju/covers/looks.json)에 둔다: 지워도 다시 만들어지는 캐시다.
    //   한 가지:  { pixels?: base64(32x32 RGB), sigs?: [글의 지문…], name?: 봇 이름 }  또는  { bot: { tab, id } }
    //   여러 가지: { items: [위의 것…] }  → answers: [{ images, cards }] (같은 순서)
    //   → { pending: 아직 지문을 못 만든 표지 수, reading: 아직 글을 못 읽은 봇 수, images: [{ tab, id, distance }], cards: [{ tab, id, overlap, sameName }] }
    // 지문은 요청과 따로 뒤에서 만든다(요청은 잠깐만 기다렸다가 그때까지 아는 것으로 답한다). 화면은 pending이 0이 될 때까지 가끔 다시 묻는다.
    const lookFile = path.join(smallDirectory, 'looks.json');
    let lookBook = null;
    function lookHashes() {
        if (lookBook) return lookBook;
        lookBook = new Map();
        try {
            const kept = JSON.parse(fs.readFileSync(lookFile, 'utf8'));
            if (kept && kept.version === looks.VERSION && kept.hashes && typeof kept.hashes === 'object') {
                for (const [key, hash] of Object.entries(kept.hashes)) if (typeof hash === 'string') lookBook.set(key, hash);
            }
        } catch { /* no file yet, or unreadable: made again */ }
        return lookBook;
    }
    function keepLookHashes() {
        try {
            fs.mkdirSync(smallDirectory, { recursive: true });
            const temporary = `${lookFile}.${process.pid}.tmp`;
            fs.writeFileSync(temporary, JSON.stringify({ version: looks.VERSION, hashes: Object.fromEntries(lookHashes()) }));
            fs.renameSync(temporary, lookFile);
        } catch (error) { logger?.warn?.('[Bangju archive] Could not keep the picture prints', error?.message || error); }
    }
    // The print of a bot's cover, from its small cover. '' when it has none or the picture cannot be read.
    async function coverPrint(id, source = coverSource(id)) {
        const small = await smallCoverOf(id, source);
        if (!small) return '';
        const library = await vips();
        const image = library.Image.thumbnailBuffer(Buffer.from(small), looks.SIDE, { height: looks.SIDE, size: 'force' });
        const parts = [image];
        try {
            let flat = image;
            if (flat.hasAlpha()) { flat = flat.flatten({ background: [32, 35, 49] }); parts.push(flat); }
            const colour = flat.colourspace('srgb');
            parts.push(colour);
            const bytes = colour.writeToMemory();
            const bands = colour.bands;
            if (bands < 3 || bytes.length !== looks.SIDE * looks.SIDE * bands) return '';
            const rgb = new Uint8Array(looks.BYTES);
            for (let at = 0; at < looks.SIDE * looks.SIDE; at++) { rgb[at * 3] = bytes[at * bands]; rgb[at * 3 + 1] = bytes[at * bands + 1]; rgb[at * 3 + 2] = bytes[at * bands + 2]; }
            return looks.hashOf(rgb);
        } finally { for (const part of new Set(parts)) part.delete(); }
    }
    // Every bot that has a cover: { list: [{ tab, id, key, source }], unknown: bots in use not read yet }.
    // The two lists are read once. Where a bot's cover is (a look at the disk) is worked out once and remembered while the
    // cover keeps its name, and looked at again after a minute at the earliest: the page asks every second while prints are made.
    const LOOK_FRESH = 60000;
    const lookKeys = new Map();   // 'a:<id>' | 'r:<id>' -> { name, key, source, at }
    const lookAsked = new Set();  // bots in use whose facts were asked for here
    function lookCovers() {
        const stored = archive.listArchived();
        const memory = memoryFacts();
        const cache = cachedFacts();
        const now = Date.now();
        const list = [];
        let unknown = 0;
        const visit = (tab, id, name, hint) => {
            if (!name) return;
            const slot = (tab === 'active' ? 'a:' : 'r:') + id;
            let known = lookKeys.get(slot);
            if (!known || known.name !== name || now - known.at > LOOK_FRESH) {
                let source;
                try { source = coverSource(id, hint); } catch { return; }
                if (!source.name) return;
                known = { name, key: crypto.createHash('sha256').update(source.name).digest('hex').slice(0, 32) + '-' + source.stamp, source, at: now };
                lookKeys.set(slot, known);
            }
            list.push({ tab, id, key: known.key, source: known.source });
        };
        for (const entry of activeEntries(stored)) {
            const facts = memory?.get(entry.id) || cache.get(entry.id);
            if (!facts) {
                // Not read yet: read behind the scenes like the list does; counted as still to come.
                // Asked before and that reading is over: its file cannot be read, so it is left out (or this would never end).
                if (lookAsked.has(entry.id) && !factsPending()) continue;
                lookAsked.add(entry.id);
                queueFacts(entry.id);
                unknown += 1;
                continue;
            }
            visit('active', entry.id, facts.image || '', { facts });
        }
        for (const entry of stored) visit('archived', entry.id, entry.image || '', { entry });
        if (lookKeys.size > list.length * 2 + 200) {
            const live = new Set(list.map(cover => (cover.tab === 'active' ? 'a:' : 'r:') + cover.id));
            for (const slot of [...lookKeys.keys()]) if (!live.has(slot)) lookKeys.delete(slot);
        }
        return { list, unknown };
    }
    // Prints are made behind the scenes, one picture at a time with room for other requests in between, and kept as they come
    // (so a restart or a closed window loses little). A picture that cannot be read gets '' and is not tried again.
    const lookQueue = [];
    const lookQueued = new Set();
    let lookBusy = false;
    function queuePrints(covers) {
        for (const cover of covers) {
            if (lookQueued.has(cover.key)) continue;
            lookQueued.add(cover.key);
            lookQueue.push(cover);
        }
        if (lookBusy || !lookQueue.length) return;
        lookBusy = true;
        (async () => {
            let made = 0;
            let keptAt = performance.now();
            while (lookQueue.length) {
                const next = lookQueue.shift();
                let print = '';
                try { print = await coverPrint(next.id, next.source); } catch { print = ''; }
                lookHashes().set(next.key, print);
                lookQueued.delete(next.key);
                made += 1;
                if (!lookQueue.length || made % 50 === 0 || performance.now() - keptAt > 5000) { keepLookHashes(); keptAt = performance.now(); }
                await new Promise(resolve => setImmediate(resolve));
            }
        })().catch(error => logger?.warn?.('[Bangju archive] making picture prints stopped', error?.message || error))
            .finally(() => { lookBusy = false; if (!lookQueue.length) lookQueued.clear(); });
    }
    const LOOK_WAIT = Math.max(0, Number(process.env.BANGJU_LOOK_WAIT_MS ?? 1500) || 0);   // how long one request waits for prints still being made
    const LOOK_ITEMS = 60;
    function lookItem(value) {
        const body = value && typeof value === 'object' ? value : {};
        if (body.bot && typeof body.bot === 'object') {
            const tab = body.bot.tab === 'active' ? 'active' : body.bot.tab === 'archived' ? 'archived' : '';
            const id = typeof body.bot.id === 'string' ? body.bot.id : '';
            if (!tab || !id || id.length > 200) throw new Error('bot must be { tab: active | archived, id }');
            return { bot: { tab, id } };
        }
        let wanted = '';
        if (typeof body.pixels === 'string' && body.pixels) {
            const bytes = Buffer.from(body.pixels, 'base64');
            if (bytes.length !== looks.BYTES) throw new Error('pixels must be a 32x32 RGB picture');
            wanted = looks.hashOf(bytes);
        }
        const sigs = (Array.isArray(body.sigs) ? body.sigs : []).filter(sig => typeof sig === 'string' && sig.length < 600).slice(0, 4);
        const name = typeof body.name === 'string' ? body.name.slice(0, 200) : '';
        if (!wanted && !sigs.length && !name) throw new Error('Nothing to look for');
        return { wanted, sigs, name };
    }
    app.post('/api/bangju/archive/look', async (req, res) => {
        if (!await auth(req, res)) return;
        try {
            const body = req.body || {};
            const many = Array.isArray(body.items);
            let items;
            try {
                if (many && (!body.items.length || body.items.length > LOOK_ITEMS)) throw new Error(`items must hold 1 to ${LOOK_ITEMS} things to look for`);
                items = (many ? body.items : [body]).map(lookItem);
            } catch (error) { return res.status(400).json({ error: String(error?.message || error) }); }
            const pictures = typeof vips === 'function' && items.some(item => item.wanted || item.bot);
            const texts = items.some(item => item.bot || item.sigs?.length || item.name);
            let covers = { list: [], unknown: 0 };
            let pending = 0;
            const book = lookHashes();
            if (pictures) {
                covers = lookCovers();
                const missing = covers.list.filter(cover => book.get(cover.key) === undefined);
                queuePrints(missing);
                // A small collection is answered whole at once; a big one is answered with what is known so far.
                const until = performance.now() + LOOK_WAIT;
                while (missing.some(cover => book.get(cover.key) === undefined) && performance.now() < until) await new Promise(resolve => setTimeout(resolve, 40));
                pending = missing.filter(cover => book.get(cover.key) === undefined).length + covers.unknown;
            }
            if (texts) await lookNow(false);
            const answers = items.map(item => {
                let wanted = item.wanted || '';
                let sigs = item.sigs || [];
                let name = item.name || '';
                const self = item.bot ? item.bot.tab + ':' + item.bot.id : '';
                if (item.bot) {
                    const cover = covers.list.find(one => one.tab === item.bot.tab && one.id === item.bot.id);
                    wanted = cover ? (book.get(cover.key) || '') : '';
                    const print = twins.printOf(item.bot.tab, item.bot.id);
                    sigs = print && print.sig ? [print.sig] : [];
                    name = print ? print.name : '';
                }
                const images = [];
                if (wanted) {
                    for (const cover of covers.list) {
                        const print = book.get(cover.key);
                        if (print && cover.tab + ':' + cover.id !== self) images.push({ tab: cover.tab, id: cover.id, distance: looks.distance(wanted, print) });
                    }
                    images.sort((a, b) => a.distance - b.distance);
                }
                const cards = sigs.length || name ? twins.similarTo({ sigs, name }).filter(found => found.tab + ':' + found.id !== self) : [];
                return { images: images.slice(0, 24), cards: cards.slice(0, 24), ...(item.bot ? { picture: Boolean(wanted), text: Boolean(sigs.length) } : {}) };
            });
            const shared = { pending, reading: texts ? twins.pending() : 0 };
            res.set('Cache-Control', 'no-store').json(many ? { ...shared, answers } : { ...shared, ...answers[0] });
        } catch (error) {
            logger?.warn?.('[Bangju archive] look failed', error);
            res.status(500).json({ error: String(error?.message || error) });
        }
    });

    // 다른 사이트의 그림을 화면에 끌어다 놓았을 때, 그 그림을 서버가 대신 받아다 준다(브라우저는 다른 사이트의 그림을 읽지 못하는 일이 많다).
    // 받아서 그대로 화면에 돌려줄 뿐, 어디에도 적지 않는다. 화면이 그것을 파일처럼 다뤄 같은 봇을 찾는다.
    //   { url } → 그림의 바이트(종류는 X-Picture-Type). http·https만, 25MB까지, 그림만. 집 안 주소(공유기, NAS 자신 등)로는 가지 않는다.
    const LOOK_FETCH_LIMIT = 25 * 1024 * 1024;
    const LOOK_FETCH_LOCAL = process.env.BANGJU_LOOK_FETCH_LOCAL === '1';   // 시험용: 이 컴퓨터의 가짜 사이트에서 받게 한다
    function insideHost(host) {
        const name = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
        return name === 'localhost' || name.endsWith('.localhost') || name.endsWith('.local') || name.endsWith('.lan') || name.endsWith('.internal')
            || /^(127\.|10\.|0\.|169\.254\.|192\.168\.)/.test(name) || /^172\.(1[6-9]|2\d|3[01])\./.test(name)
            || name === '::1' || name === '::' || /^f[cd][0-9a-f]{2}:/.test(name) || /^fe[89ab][0-9a-f]:/.test(name) || !name.includes('.') && !name.includes(':');
    }
    function outsideUrl(value) {
        let url;
        try { url = new URL(String(value || '')); } catch { return null; }
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
        if (!LOOK_FETCH_LOCAL && insideHost(url.hostname)) return null;
        return url;
    }
    // 이름은 바깥 것인데 가리키는 곳이 집 안인 주소도 막는다: 이름이 가리키는 숫자 주소를 물어서 하나라도 집 안이면 가지 않는다.
    function insideAddress(address) {
        const text = String(address || '').toLowerCase();
        const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(text);
        if (mapped) return insideAddress(mapped[1]);
        if (net.isIPv4(text)) return /^(127\.|10\.|0\.|169\.254\.|192\.168\.)/.test(text) || /^172\.(1[6-9]|2\d|3[01])\./.test(text) || /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(text);
        return text === '::1' || text === '::' || text.startsWith('::ffff:') || /^f[cd][0-9a-f]{2}:/.test(text) || /^fe[89ab][0-9a-f]:/.test(text);
    }
    async function pointsInside(url) {
        if (LOOK_FETCH_LOCAL) return false;
        const host = url.hostname.replace(/^\[|\]$/g, '');
        if (net.isIP(host)) return insideAddress(host);
        const found = await dns.lookup(host, { all: true });   // 없는 이름이면 여기서 던져져 "받아 오지 못했다"로 알린다
        return found.length === 0 || found.some(item => insideAddress(item.address));
    }
    const pictureHead = bytes => bytes.length > 12 && (
        (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) || (bytes[0] === 0xff && bytes[1] === 0xd8)
        || (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') || bytes.toString('latin1', 0, 4) === 'GIF8'
        || bytes.toString('latin1', 4, 8) === 'ftyp' || (bytes[0] === 0x42 && bytes[1] === 0x4d));
    // 봇 카드(PNG)는 그림 뒤에 에셋과 카드 글을 붙여 두어서 수십 MB가 되기도 한다. 견주는 데는 그림(과, 있으면 카드 글)만 있으면 되므로:
    //   - 그림 뒤에 붙은 것이 작으면(2MB까지) 통째로 받는다.
    //   - 크면 그림이 끝나는 곳까지만 받고 그만 받는다(에셋은 받지 않는다). 카드 글은 파일의 맨 끝에 있으므로, 끝부분만 따로 조금 받아 본다.
    //   답: 그림(+ 찾았으면 카드 글)만 든 작은 PNG. X-Picture-Cut: 1(잘라 받음), X-Picture-Total(원래 크기), X-Picture-Text: 1(카드 글도 넣음).
    const LOOK_FETCH_REST = 2 * 1024 * 1024;
    const LOOK_FETCH_TAILS = [1024 * 1024, 6 * 1024 * 1024];   // 끝부분을 먼저 1MB만 받아 보고, 카드 글이 그보다 길면 6MB를 받아 본다
    const PNG_END = Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
    const LOOK_FETCH_HEADERS = { 'user-agent': 'Mozilla/5.0 (compatible; Bangju)', accept: 'image/*,*/*;q=0.5' };
    // 받은 조각들을 이어 붙이지 않고도 아무 자리의 몇 바이트를 읽는다(조각의 머리 8바이트를 읽는 데 쓴다).
    function bytesAt(chunks, starts, offset, length) {
        const out = Buffer.alloc(length);
        let filled = 0;
        for (let at = 0; at < chunks.length && filled < length; at++) {
            const from = offset + filled - starts[at];
            if (from < 0 || from >= chunks[at].length) continue;
            filled += chunks[at].copy(out, filled, from, Math.min(chunks[at].length, from + length - filled));
        }
        return filled === length ? out : null;
    }
    // 파일의 끝부분에서 카드 글 조각(tEXt의 ccv3·chara)을 찾는다. 찾은 조각에서 끝(IEND)까지 조각이 빈틈없이 이어져야 진짜로 본다.
    function cardChunksInTail(tail) {
        const chain = at => {
            while (at + 12 <= tail.length) {
                const length = tail.readUInt32BE(at);
                const type = tail.toString('latin1', at + 4, at + 8);
                if (!/^[A-Za-z]{4}$/.test(type)) return false;
                if (type === 'IEND') return length === 0 && at + 12 === tail.length;
                at += 12 + length;
            }
            return false;
        };
        const found = [];
        for (const key of ['ccv3', 'chara']) {
            const mark = Buffer.from('tEXt' + key + '\0', 'latin1');
            for (let from = tail.length; from > 4;) {
                const at = tail.lastIndexOf(mark, from - 1);
                if (at < 4) break;
                from = at;
                const start = at - 4;
                const end = start + 12 + tail.readUInt32BE(start);
                if (end <= tail.length - 12 && chain(end)) { found.push(tail.subarray(start, end)); break; }
            }
        }
        return found;
    }
    app.post('/api/bangju/archive/look/fetch', async (req, res) => {
        if (!await auth(req, res)) return;
        let url = outsideUrl((req.body || {}).url);
        if (!url) return res.status(400).json({ error: 'BANGJU_LOOK_URL' });
        // 통틀어 30초. 화면이 기다리기를 그만두면(다른 그림을 넣었거나 브라우저가 직접 받았으면) 받던 것도 그만둔다.
        const stop = new AbortController();
        const timer = setTimeout(() => stop.abort(new Error('timeout')), 30000);
        res.on('close', () => { if (!res.writableEnded) stop.abort(new Error('closed')); });
        try {
            let response = null;
            // 다른 주소로 넘기는 답은 넘겨받은 주소도 다시 살핀다(집 안 주소로 넘기는 것을 막는다). 다섯 번까지.
            for (let hop = 0; hop < 6; hop++) {
                if (await pointsInside(url)) return res.status(hop ? 502 : 400).json(hop ? { error: 'BANGJU_LOOK_FETCH', detail: 'redirect' } : { error: 'BANGJU_LOOK_URL' });
                response = await fetch(url, { redirect: 'manual', signal: stop.signal, headers: LOOK_FETCH_HEADERS });
                if (response.status < 300 || response.status >= 400) break;
                const next = outsideUrl(new URL(response.headers.get('location') || '', url).href);
                try { await response.body?.cancel(); } catch { /* nothing to cancel */ }
                if (!next || hop === 5) return res.status(502).json({ error: 'BANGJU_LOOK_FETCH', detail: 'redirect' });
                url = next;
            }
            if (!response.ok) return res.status(502).json({ error: 'BANGJU_LOOK_FETCH', detail: `status ${response.status}` });
            const total = Number(response.headers.get('content-length') || 0) || 0;
            const chunks = [];
            const starts = [];
            let size = 0;
            let png = null;          // 아직 모름 → true/false
            let at = 8;              // 다음 조각의 머리가 있는 자리
            let sawData = false;
            let pictureEnd = -1;     // 그림 내용이 끝난 자리(그 뒤는 글 조각들과 끝 표시)
            let cut = false;
            for await (const chunk of response.body) {
                starts.push(size);
                chunks.push(Buffer.from(chunk));
                size += chunk.length;
                if (png === null && size >= 8) {
                    const head = bytesAt(chunks, starts, 0, 8);
                    png = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
                }
                while (png && pictureEnd < 0 && size >= at + 8) {
                    const head = bytesAt(chunks, starts, at, 8);
                    const type = head.toString('latin1', 4, 8);
                    if (type === 'IEND') { png = false; break; }       // 그림 뒤에 아무것도 없는(또는 그림 내용이 없는) PNG: 자를 것이 없으니 통째로 받는다
                    if (sawData && type !== 'IDAT') { pictureEnd = at; break; }
                    if (type === 'IDAT') sawData = true;
                    at += 12 + head.readUInt32BE(0);
                }
                // 그림은 다 받았다. 그 뒤에 붙은 것(에셋 등)이 크면 여기서 그만 받는다.
                if (pictureEnd >= 0 && (total ? total : size) - pictureEnd > LOOK_FETCH_REST) { cut = true; break; }
                if (size > LOOK_FETCH_LIMIT) return res.status(413).json({ error: 'BANGJU_LOOK_TOO_BIG' });
            }
            let bytes = Buffer.concat(chunks);
            let withText = false;
            if (cut) {
                try { await response.body.cancel(); } catch { /* already over */ }
                const parts = [bytes.subarray(0, pictureEnd)];
                // 카드 글은 파일의 맨 끝에 있다: 끝부분만 따로 받아 본다. 안 되면(그 사이트가 부분 받기를 안 하면) 그림만 견준다.
                try {
                    const tailStop = AbortSignal.any([stop.signal, AbortSignal.timeout(12000)]);
                    for (const most of LOOK_FETCH_TAILS) {
                        const tailResponse = await fetch(url, { redirect: 'manual', signal: tailStop, headers: { ...LOOK_FETCH_HEADERS, range: `bytes=-${most}` } });
                        if (tailResponse.status !== 206) { try { await tailResponse.body?.cancel(); } catch { /* nothing to cancel */ } break; }
                        const tailChunks = [];
                        let tailSize = 0;
                        for await (const chunk of tailResponse.body) {
                            tailChunks.push(Buffer.from(chunk));
                            tailSize += chunk.length;
                            if (tailSize > most + 65536) { tailChunks.length = 0; break; }
                        }
                        const cards = tailChunks.length ? cardChunksInTail(Buffer.concat(tailChunks)) : [];
                        if (cards.length) { parts.push(...cards); withText = true; break; }
                        if (total && most >= total) break;   // 파일 전부를 이미 보았다
                    }
                } catch { /* 그림만 견준다 */ }
                parts.push(PNG_END);
                bytes = Buffer.concat(parts);
            }
            const type = String(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
            if (!pictureHead(bytes)) return res.status(415).json({ error: 'BANGJU_LOOK_NOT_PICTURE' });
            res.set('Cache-Control', 'no-store').set('X-Content-Type-Options', 'nosniff').set('X-Picture-Type', /^image\/[a-z0-9.+-]+$/.test(type) ? type : 'image/*');
            if (cut) res.set('X-Picture-Cut', '1').set('X-Picture-Text', withText ? '1' : '0');
            if (total) res.set('X-Picture-Total', String(total));
            res.type('application/octet-stream').send(bytes);
        } catch (error) {
            if (!res.headersSent) res.status(502).json({ error: 'BANGJU_LOOK_FETCH', detail: String(error?.name || error?.message || error).slice(0, 80) });
        } finally {
            clearTimeout(timer);
        }
    });

    // --- 번역 이름 ---
    // 봇의 이름은 그대로 두고, 화면에 같이 보여 줄 번역 이름을 봇 파일 밖(자료 폴더의 risubard/bangju-archive/names.json)에 따로 적는다.
    // 쓰는 봇과 보관된 봇에 똑같이 쓴다(봇 아이디로 적는다). 봇 파일과 앱의 자료는 읽지도 쓰지도 않는다.
    const names = createNames({ file: path.join(dataRoot, STORE_DIRECTORY, 'names.json'), copy: path.join(dataRoot, 'bangju', 'names.json'), logger });
    // --- 상태창 찾기(status-read.cjs): 쓰는 봇과 보관된 봇에서 상태창을 그릴 만한 것을 모아 준다. 읽기만 한다.
    registerBangjuStatusRoutes(app, { auth, archive, activeEntries, logger, activeFolders: () => {
        // (only a bot of the list: the name of a folder is never taken from the request. The list is read once for all of them)
        const listed = new Set((repository.loadSidebarIndex().characters || []).map(entry => entry?.id));
        return id => (listed.has(id) ? path.join(dataRoot, repository.characterDirectoryPath(id)) : '');
    } });
    // --- 플러그인 보관함(addon-archive.cjs): 앱에서 뺀 플러그인의 기록을 맡아 둔다. 앱에서 빼고 다시 넣는 일은 앱이 한다.
    const addons = createAddonArchive({ directory: path.join(dataRoot, STORE_DIRECTORY, 'addons'), olderDirectory: path.join(dataRoot, 'bangju', 'addons'), logger });
    const addonAnswer = (res, work) => {
        try { res.set('Cache-Control', 'no-store').json(work()); }
        catch (error) {
            if (error instanceof AddonArchiveError) return res.status(error.status).json({ error: error.code, message: error.message });
            logger?.error?.('[Bangju addons] failed', error);
            res.status(500).json({ error: 'BANGJU_ADDON_FAILED', message: String(error?.message || error) });
        }
    };
    app.get('/api/bangju/addons', async (req, res) => {
        if (!await auth(req, res)) return;
        addonAnswer(res, () => addons.list(String(req.query.kind || '')));
    });
    app.get('/api/bangju/addons/record', async (req, res) => {
        if (!await auth(req, res)) return;
        addonAnswer(res, () => addons.read(String(req.query.kind || ''), String(req.query.key || '')));
    });
    app.post('/api/bangju/addons/keep', async (req, res) => {
        if (!await auth(req, res)) return;
        const body = req.body || {};
        addonAnswer(res, () => addons.keep(String(body.kind || ''), { name: body.name, record: body.record, folder: body.folder, replace: body.replace === true }));
    });
    app.post('/api/bangju/addons/drop', async (req, res) => {
        if (!await auth(req, res)) return;
        const body = req.body || {};
        addonAnswer(res, () => addons.drop(String(body.kind || ''), String(body.key || '')));
    });
    // 그림 파일의 크기(읽기만 함). 간편 모드가 모듈의 글 크기 옆에 그림 크기를 적으려고 묻는다.
    //   { names: ['assets/abc.png' 또는 'abc.png', …] } → { sizes: { 'abc.png': 바이트 } }   없는 파일과 이름 같지 않은 것은 빠진다.
    app.post('/api/bangju/addons/asset-sizes', async (req, res) => {
        if (!await auth(req, res)) return;
        const asked = (req.body || {}).names;
        if (!Array.isArray(asked) || asked.length > 100000) return res.status(400).json({ error: 'BANGJU_ADDON_NAMES', message: 'names must be a list of up to 100000 names' });
        const sizes = Object.create(null);
        for (const value of asked) {
            if (typeof value !== 'string' || value.length > 400) continue;
            const name = value.replace(/\\/g, '/').split('/').pop();
            if (!name || !/^[A-Za-z0-9._-]+$/.test(name) || name in sizes) continue;
            const bytes = typeof kv.size === 'function' ? Number(kv.size(`assets/${name}`)) || 0 : 0;
            if (bytes > 0) sizes[name] = bytes;
        }
        res.set('Cache-Control', 'no-store').json({ sizes });
    });

    app.get('/api/bangju/names', async (req, res) => {
        if (!await auth(req, res)) return;
        try { res.set('Cache-Control', 'no-store').json({ names: names.all(), undo: names.lastChange() }); }
        catch (error) { res.status(500).json({ error: String(error?.message || error) }); }
    });
    app.post('/api/bangju/names', async (req, res) => {
        if (!await auth(req, res)) return;
        let answer;
        try { answer = names.set((req.body || {}).set); }
        catch (error) { return res.status(400).json({ error: String(error?.message || error) }); }
        res.set('Cache-Control', 'no-store').json({ ...answer, undo: names.lastChange() });
    });
    app.post('/api/bangju/names/undo', async (req, res) => {
        if (!await auth(req, res)) return;
        try { res.set('Cache-Control', 'no-store').json({ ...names.undoLast(), undo: names.lastChange() }); }
        catch (error) { res.status(500).json({ error: String(error?.message || error) }); }
    });
    // 구글 번역으로 이름을 한국어로 옮긴다(앱이 쓰는 것과 같은 주소). 봇의 이름만 보낸다. 적지는 않는다: 화면이 받아서 보여 주고,
    // 사용자가 "적용"을 눌러야 위의 주소로 적는다.  { names: [이름…(100개까지)] } → { names: [번역, 못 옮겼으면 ''], failed }
    const GOOGLE_HOST = String(process.env.BANGJU_GOOGLE_TRANSLATE_URL || 'https://translate.googleapis.com').replace(/\/+$/, '');
    async function googleName(text) {
        const response = await fetch(`${GOOGLE_HOST}/translate_a/single?client=gtx&dt=t&sl=auto&tl=ko&q=${encodeURIComponent(text)}`, { signal: AbortSignal.timeout(12000) });
        if (!response.ok) throw new Error(`Google answered ${response.status}`);
        const body = await response.json();
        const parts = Array.isArray(body) && Array.isArray(body[0]) ? body[0] : [];
        return parts.map(part => (Array.isArray(part) && typeof part[0] === 'string' ? part[0] : '')).join('').replace(/\s+/g, ' ').trim().slice(0, 120);
    }
    app.post('/api/bangju/names/google', async (req, res) => {
        if (!await auth(req, res)) return;
        const asked = (req.body || {}).names;
        if (!Array.isArray(asked) || !asked.length || asked.length > 100 || asked.some(name => typeof name !== 'string' || !name.trim() || name.length > 200)) {
            return res.status(400).json({ error: 'names must be 1 to 100 names' });
        }
        const out = new Array(asked.length).fill('');
        let failed = 0;
        let reason = '';
        let next = 0;
        // a few at a time: one after another is slow, all at once is rude
        await Promise.all(Array.from({ length: Math.min(4, asked.length) }, async () => {
            while (next < asked.length) {
                const at = next++;
                try { out[at] = await googleName(asked[at].trim()); if (!out[at]) failed += 1; }
                catch (error) { failed += 1; reason = String(error?.message || error); }
            }
        }));
        if (failed === asked.length) return res.status(502).json({ error: 'BANGJU_GOOGLE_UNREACHABLE', detail: reason });
        res.set('Cache-Control', 'no-store').json({ names: out, failed });
    });

    app.get('/api/bangju/archive/cover/:id', async (req, res) => {
        if (!await auth(req, res)) return;
        try {
            const id = String(req.params.id || '');
            // small=1: 320픽셀로 줄인 것(카드, 표). small=2: 720픽셀로 줄인 것(카드를 크게 볼 때). 없으면 원본.
            const side = req.query.small === '2' ? LARGE_SIDE : SMALL_SIDE;
            const wantSmall = (req.query.small === '1' || req.query.small === '2') && typeof vips === 'function';
            let bytes = null;
            const source = coverSource(id);
            const { name, read } = source;
            if (wantSmall && name) {
                const small = await smallCoverOf(id, source, side);
                if (!small) return res.status(404).set('Cache-Control', 'no-store').json({ error: 'No small cover' });
                return res.set('Cache-Control', 'private, max-age=604800').set('X-Content-Type-Options', 'nosniff').type('image/webp').send(small);
            }
            bytes = read();
            if (!bytes || !bytes.length) return res.status(404).json({ error: 'No cover image' });
            const type = COVER_TYPES[path.extname(name).slice(1).toLowerCase()] || 'application/octet-stream';
            res.set('Cache-Control', 'private, max-age=86400').set('X-Content-Type-Options', 'nosniff').type(type).send(Buffer.from(bytes));
        } catch (error) {
            logger?.warn?.('[Bangju archive] Cover unavailable', error);
            res.status(404).json({ error: 'No cover image' });
        }
    });

    // 보관된 봇의 "제작자 노트" 앞부분(견주기 좋게 다듬은 것). 화면이 Realm에서 이름으로 찾은 작품이 같은 작품인지
    // 가늠할 때 쓴다: Realm에 보이는 작품 설명과 이 글이 같으면 같은 작품일 가능성이 높다. 읽기만 한다.
    // { ids: [...] } (한 번에 100개까지) → { notes: { 봇: 글 } }
    const notesKey = text => String(text ?? '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 300);
    app.post('/api/bangju/archive/notes', async (req, res) => {
        if (!await auth(req, res)) return;
        const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter(id => typeof id === 'string') : [];
        if (!ids.length || ids.length > 100) return res.status(400).json({ error: 'ids must hold 1 to 100 bots' });
        try {
            const wanted = new Set(ids);
            const notes = {};
            for (const entry of archive.listArchived()) {
                if (!wanted.has(entry.id)) continue;
                try {
                    const card = JSON.parse(fs.readFileSync(archive.archivedCardFile(entry), 'utf8'));
                    notes[entry.id] = notesKey(card.creatorNotes);
                } catch { notes[entry.id] = ''; }
            }
            res.set('Cache-Control', 'no-store').json({ notes });
        } catch (error) {
            logger?.warn?.('[Bangju archive] notes failed', error);
            res.status(500).json({ error: String(error?.message || error) });
        }
    });

    // 목록·섬네일 내려받기: 압축 파일 하나(봇마다 작은 표지, 엑셀·CSV 목록, NAS 없이 여는 표). 읽기만 한다.
    // { tab: 'archived' | 'active', ids?: [...] }: ids가 없으면 그 탭의 봇 전부.
    const asTime = value => (typeof value === 'number' ? value : (Date.parse(value) || 0));
    // The picture that goes into the download: the small cover as a JPEG (every file manager shows those), the small WebP
    // itself when it cannot be converted, and the cover file as it is when no small one can be made (a format the picture tool does not read).
    async function exportCover(id) {
        const small = await smallCoverOf(id);
        if (!small) {
            try {
                const { name, read } = coverSource(id);
                const bytes = name ? await read() : null;
                const ext = path.extname(name).slice(1).toLowerCase();
                return bytes && bytes.length && COVER_TYPES[ext] ? { bytes: Buffer.from(bytes), ext } : null;
            } catch { return null; }
        }
        try {
            const library = await vips();
            const image = library.Image.newFromBuffer(Buffer.from(small));
            let flat = null;
            try {
                flat = image.hasAlpha() ? image.flatten({ background: [32, 35, 49] }) : null;
                return { bytes: Buffer.from((flat || image).writeToBuffer('.jpg', { Q: 85 })), ext: 'jpg' };
            } finally { if (flat) flat.delete(); image.delete(); }
        } catch { return { bytes: Buffer.from(small), ext: 'webp' }; }
    }
    app.post('/api/bangju/archive/catalog', async (req, res) => {
        if (!await auth(req, res)) return;
        const tab = req.body?.tab === 'active' ? 'active' : 'archived';
        const wanted = Array.isArray(req.body?.ids) ? new Set(req.body.ids.filter(id => typeof id === 'string')) : null;
        try {
            const startedAt = performance.now();
            const stored = archive.listArchived();
            const placement = folderMap();
            const folderNames = new Map(allFolders(placement).map(folder => [folder.id, folder.name]));
            const listed = tab === 'active'
                ? listActive(stored, placement).map(item => ({ ...item, file: path.join(dataRoot, repository.characterDirectoryPath(item.id), 'metadata.json') }))
                : stored.map(entry => ({
                    id: entry.id, name: entry.name, cardBytes: entry.cardBytes, chats: entry.chats, lastChatAt: lastChatAt(entry.sidebar), archivedAt: entry.archivedAt,
                    tags: entry.tags || [], folderId: entry.order?.folderId || '', folderName: entry.order?.folderName || '', file: archive.archivedCardFile(entry),
                }));
            const chosen = wanted && wanted.size ? listed.filter(item => wanted.has(item.id)) : listed;
            if (!chosen.length) return res.status(400).json({ error: 'Nothing to export' });
            const measured = twins.measures()[tab] || {};
            // Each bot's own file is read for what the list does not carry: every tag, the makers, the first lines of the description.
            const rowOf = item => {
                let card = null;
                let changedAt = 0;
                try { changedAt = fs.statSync(item.file).mtimeMs; card = JSON.parse(fs.readFileSync(item.file, 'utf8')); } catch { card = null; }
                const seen = measured[item.id] || {};
                const fresh = !measured[item.id] && card ? measureCard(card) : null;
                const makers = card ? makersEdit.makersOf(card) : { community: seen.mc || '', realm: seen.mr || '' };
                return {
                    id: item.id, name: (card && typeof card.name === 'string' ? card.name : item.name) || '',
                    realm: makers.realm, community: makers.community,
                    creator: card ? String(card.additionalData?.creator || card.creator || '').trim().slice(0, 60) : (seen.cr || ''),
                    folder: item.folderId ? (folderNames.get(item.folderId) || item.folderName || '') : '',
                    tags: card ? [...new Set((Array.isArray(card.tags) ? card.tags : []).map(tag => tagEdit.clean(String(tag ?? ''))).filter(Boolean))] : (item.tags || []),
                    tokens: fresh ? fresh.tokens : (seen.t || 0), assets: fresh ? fresh.assets : (seen.a || 0),
                    bytes: item.cardBytes || 0, chats: item.chats || 0,
                    addedAt: fresh ? fresh.createdAt : (seen.c || 0), changedAt,
                    // the day it was last used (the app's lastInteraction), not the date of the index: that one is the card's own date
                    lastChatAt: asTime(fresh ? fresh.usedAt : seen.u), archivedAt: asTime(item.archivedAt),
                    description: card && typeof card.desc === 'string' ? card.desc.slice(0, 600) : '',
                };
            };
            const title = tab === 'active' ? '방주 · 쓰는 봇 목록' : '방주 · 보관함 목록';
            // The answer starts at once and grows bot by bot (nothing waits for the whole list to be read first).
            res.status(200).set({
                'Content-Type': 'application/zip', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
                'Content-Disposition': `attachment; filename="bangju-${tab}-${catalog.day(Date.now())}.zip"`,
            });
            const result = await catalog.write({ items: chosen, rowOf, title, withArchived: tab === 'archived', coverOf: row => exportCover(row.id), out: chunk => res.write(Buffer.from(chunk)) });
            res.end();
            logger?.info?.(`[Bangju archive] catalog ${tab}: ${result.bots} bot(s), ${result.pictures} picture(s), ${elapsed(startedAt)}ms`);
        } catch (error) {
            logger?.warn?.('[Bangju archive] catalog failed', error);
            if (!res.headersSent) res.status(500).json({ error: String(error?.message || error) });
            else res.destroy();
        }
    });

    // 정리를 지금 한다(기다리는 중이면 앞당긴다). 화면과 검증 스크립트가 쓴다.
    app.post('/api/bangju/archive/settle', async (req, res) => {
        if (!await auth(req, res)) return;
        try {
            clearTimeout(settleTimer);
            settleTimer = null;
            const settled = await queue(async () => {
                settleState = { state: 'running', since: new Date().toISOString() };
                try { return await settleWithinQueue(); }
                finally { settleState = { state: 'idle' }; }
            });
            if (settled.status === 'postponed') scheduleSettle();
            res.status(settled.status === 'rolled-back' ? 500 : 200).json(settled);
        } catch (error) {
            logger?.error?.('[Bangju archive] Settle failed', error);
            res.status(500).json({ status: 'failed', error: String(error?.message || error) });
        }
    });

    // 보관된 봇의 그림 가운데 아직 보관함 이름표가 없는 것을 다시 찾아본다. 이름표를
    // 더할 뿐이고 아무것도 옮기거나 지우지 않는다. 예전 버전으로 보관한 봇을 위한 것.
    app.post('/api/bangju/archive/recheck', async (req, res) => {
        if (!await auth(req, res)) return;
        const receivedAt = performance.now();
        let mine = null;
        queued += 1;
        try {
            const checked = await queue(async () => {
                mine = { direction: 'recheck', total: 0, done: 0, current: '', startedAt: new Date().toISOString() };
                running = mine;
                const placement = folderMap();
                return archive.recheck({
                    orderOf: chaId => placement.where.get(chaId) || null,
                    onProgress: progress => { mine.total = progress.total; mine.done = progress.done; mine.current = progress.name; },
                    pause: () => new Promise(resolve => setImmediate(resolve)),
                });
            });
            const result = { ...checked, totalMs: elapsed(receivedAt), finishedAt: new Date().toISOString() };
            remember('last-recheck.json', result);
            logger?.info?.(`[Bangju archive] recheck ${JSON.stringify(result.totals)} in ${result.totalMs}ms`);
            res.json(result);
        } catch (error) {
            logger?.error?.('[Bangju archive] Recheck failed', error);
            res.status(500).json({ error: String(error?.message || error) });
        } finally {
            queued -= 1;
            if (mine && running === mine) running = null;
        }
    });

    // 중간에 끊긴 묶음을 잇지 않고 잊는다(이미 옮겨진 봇은 그대로 둔다).
    app.post('/api/bangju/archive/dismiss-interrupted', async (req, res) => {
        if (!await auth(req, res)) return;
        if (running) return res.status(409).json({ error: 'A move is running' });
        archive.clearPendingBatch();
        res.json({ ok: true });
    });

    app.post('/api/bangju/archive/move', async (req, res) => {
        if (!await auth(req, res)) return;
        const body = req.body || {};
        let { ids, direction } = body;
        if (body.resume === true) {
            // 중간에 끊긴 묶음을 이어서 한다.
            const pending = archive.pendingBatch();
            if (!pending) return res.status(409).json({ code: 'BANGJU_ARCHIVE_NOTHING_TO_RESUME', error: 'No interrupted batch to continue' });
            ids = pending.remaining;
            direction = pending.direction;
        }
        if (!Array.isArray(ids) || !ids.length || ids.length > 5000 || (direction !== 'archive' && direction !== 'restore')) {
            return res.status(400).json({ error: 'ids and direction (archive or restore) are required' });
        }
        const settleNow = body.settle === 'now' || (settleNowByDefault && body.settle !== 'later');
        // The page names each request, so it can find this run's result again after a lost connection.
        const runId = typeof body.runId === 'string' && body.runId.length <= 80 ? body.runId : null;
        const receivedAt = performance.now();
        let mine = null;
        queued += 1;
        // Answers the browser and records the same thing as the last run.
        const finish = (status, result) => {
            const run = { runId, direction, requested: ids.length, ...result, totalMs: elapsed(receivedAt), finishedAt: new Date().toISOString() };
            remember('last-run.json', run);
            if (!res.headersSent) res.status(status).json(run);
        };
        try {
            await queue(async () => {
                const timings = {};
                if (isBlocked()) {
                    return res.status(409).json({ code: 'BANGJU_ARCHIVE_BUSY', error: 'Storage is busy; try again shortly' });
                }
                mine = { runId, direction, total: ids.length, done: 0, current: '', startedAt: new Date().toISOString() };
                running = mine;
                let startedAt = performance.now();
                // Our own earlier move, not yet reloaded: every tab was made stale then, and a tab that
                // reloads makes the server reload first, so no edit can be waiting. Skip straight to the move.
                const continuing = unsettled.length > 0 && hasExternalChanges();
                if (!continuing) {
                    // The server has reloaded on its own since our last move (or there was none).
                    unsettled = [];
                    // Edits the browser already sent must reach the bot folders before they move.
                    await flush();
                    if (isBlocked() || hasExternalChanges()) {
                        return res.status(409).json({ code: 'BANGJU_ARCHIVE_BUSY', error: 'Files changed outside the app; review them first' });
                    }
                    releaseWhenRead();
                }
                timings.flushMs = elapsed(startedAt);
                const before = { active: activeEntries().length };
                startedAt = performance.now();
                const result = await moveFolders(ids, direction, progress => {
                    mine.done = progress.done;
                    mine.current = progress.name;
                });
                timings.moveMs = elapsed(startedAt);
                let settled = null;
                if (result.moved.length) {
                    unsettled.push({ direction, ids: result.moved });
                    if (settleNow) {
                        clearTimeout(settleTimer);
                        settleTimer = null;
                        startedAt = performance.now();
                        settled = await settleWithinQueue();
                        timings.adoptMs = elapsed(startedAt);
                        if (settled.status === 'postponed') scheduleSettle();
                    } else {
                        scheduleSettle();
                    }
                }
                if (settled?.status === 'rolled-back') {
                    return finish(500, {
                        status: 'rolled-back', code: settled.code, error: settled.error,
                        rolledBack: settled.rolledBack, notRolledBack: settled.notRolledBack,
                    });
                }
                const after = { active: activeEntries().length };
                logger?.info?.(`[Bangju archive] ${direction} ${result.moved.length} bot(s), failed ${result.failed.length}; `
                    + `flush ${timings.flushMs}ms, move ${timings.moveMs}ms${settled ? `, reload ${timings.adoptMs}ms` : ''}; `
                    + `active ${before.active} -> ${after.active}; images ${JSON.stringify(result.assets)}`);
                finish(200, {
                    status: 'done',
                    moved: result.moved, failed: result.failed, assets: result.assets, missing: result.missing,
                    ...(result.mentions?.length ? { mentions: result.mentions } : {}),
                    ...(result.foldersRestored ? { foldersRestored: result.foldersRestored, intoFolders: result.intoFolders || 0 } : {}),
                    before, after, timings,
                    // 'pending': 목록 다시 읽기는 조금 뒤(또는 앱이 열릴 때) 한다.
                    settle: settled ? settled.status : (result.moved.length ? 'pending' : 'nothing'),
                    adopted: Boolean(settled?.adopted), etag: settled?.etag ?? null,
                    // 방금 옮겨서 아직 정리 전이면 null이다(위 storedCopyBytes의 설명).
                    databaseBytes: storedCopyBytes(),
                });
            });
        } catch (error) {
            logger?.error?.('[Bangju archive] Move failed', error);
            finish(500, { status: 'failed', code: 'BANGJU_ARCHIVE_FAILED', error: String(error?.message || error) });
        } finally {
            queued -= 1;
            if (mine && running === mine) running = null;
        }
    });

    // --- 보관된 봇 고치기: 태그, 불러올 때 들어갈 폴더 ---
    // 쓰는 봇과 앱의 폴더 자체는 여기서 고치지 않는다(그 자료는 열려 있는 앱이 들고 있어서 간편 모드가 맡는다).
    // 그래서 앱의 저장 자료를 건드리지 않고, 열려 있는 앱 화면을 끊지도 않는다.
    const validIds = ids => Array.isArray(ids) && ids.length > 0 && ids.length <= 5000 && ids.every(id => typeof id === 'string');
    const pauseBetween = () => new Promise(resolve => setImmediate(resolve));
    // Where a bot whose folder was chosen here goes in that folder: after everything already in it.
    const END_OF_FOLDER = END_OF_LIST;
    // Edits wait until a move has settled: until then the server may still have to put the folders back.
    function editRefusal() {
        if (isBlocked()) return { code: 'BANGJU_ARCHIVE_BUSY', error: 'Storage is busy; try again shortly' };
        if (unsettled.length) return { code: 'BANGJU_ARCHIVE_SETTLING', error: 'A move is still being settled; try again in a few seconds' };
        if (archive.pendingBatch()) return { code: 'BANGJU_ARCHIVE_INTERRUPTED', error: 'An interrupted move must be continued or dismissed first' };
        return null;
    }
    // Runs one edit inside the storage queue, shown as running (so the page can show progress) and never beside a move.
    async function runEdit(res, label, total, work) {
        let mine = null;
        queued += 1;
        try {
            await queue(async () => {
                const refusal = editRefusal();
                if (refusal) return res.status(409).json(refusal);
                mine = { runId: null, direction: label, total, done: 0, current: '', startedAt: new Date().toISOString() };
                running = mine;
                const startedAt = performance.now();
                let answer;
                try { answer = await work(progress => { mine.done = progress.done; mine.current = progress.name; }); }
                catch (error) { return res.status(400).json({ error: String(error?.message || error) }); }
                res.json({ status: 'done', ...answer, totalMs: elapsed(startedAt) });
            });
        } catch (error) {
            logger?.error?.('[Bangju archive] Edit failed', error);
            if (!res.headersSent) res.status(500).json({ status: 'failed', code: 'BANGJU_ARCHIVE_FAILED', error: String(error?.message || error) });
        } finally {
            queued -= 1;
            if (mine && running === mine) running = null;
        }
    }

    // 고른 보관 봇의 태그 전부(목록에는 앞의 몇 개만 있다). 고치는 창이 적은 수를 골랐을 때만 묻는다.
    app.post('/api/bangju/archive/tags/read', async (req, res) => {
        if (!await auth(req, res)) return;
        const ids = req.body?.ids;
        if (!validIds(ids) || ids.length > 100) return res.status(400).json({ error: 'ids are required (100 at most)' });
        try { await queue(async () => { res.json({ tags: archive.fullTags(ids) }); }); }
        catch (error) { if (!res.headersSent) res.status(400).json({ error: String(error?.message || error) }); }
    });

    // 고른 보관 봇에 태그를 넣거나 뺀다.
    app.post('/api/bangju/archive/tags/edit', async (req, res) => {
        if (!await auth(req, res)) return;
        const { ids, mode, tags } = req.body || {};
        if (!validIds(ids) || (mode !== 'add' && mode !== 'remove') || !Array.isArray(tags)) {
            return res.status(400).json({ error: 'ids, mode (add or remove) and tags are required' });
        }
        await runEdit(res, 'tags', ids.length, async onProgress => {
            const wanted = tagEdit.requestedTags(tags);
            let done = 0;
            const result = await archive.editTags({ ids, mode, tags: wanted, pause: () => { done += 1; onProgress({ done, name: '' }); return pauseBetween(); } });
            const undo = rememberEdit({ kind: 'tags', at: Date.now(), mode, tags: wanted, edited: result.edited });
            logger?.info?.(`[Bangju archive] tags ${mode} [${wanted.join(', ')}]: changed ${result.edited.length}, already so ${result.unchanged}, failed ${result.failed.length}`);
            return { kind: 'tags', mode, tags: wanted, changed: result.edited.length, unchanged: result.unchanged, failed: result.failed, undo };
        });
    });

    // 고른 보관 봇이 불러올 때 들어갈 폴더를 정한다. folderId ''는 "폴더 없음"이다. 폴더 자체는 만들거나 고치지 않는다.
    app.post('/api/bangju/archive/folder', async (req, res) => {
        if (!await auth(req, res)) return;
        const { ids, folderId } = req.body || {};
        if (!validIds(ids) || typeof folderId !== 'string') return res.status(400).json({ error: 'ids and folderId are required' });
        await runEdit(res, 'folder', ids.length, async () => {
            const folder = folderId ? allFolders().find(item => item.id === folderId) : null;
            if (folderId && !folder) throw new Error('Folder not found');
            const order = folder
                ? { folderId: folder.id, folderName: folder.name, index: END_OF_FOLDER, chosen: true }
                : { index: END_OF_FOLDER, chosen: true };
            const result = archive.setOrder({ ids, order });
            const undo = rememberEdit({ kind: 'folder', at: Date.now(), folderId: folder?.id || '', folderName: folder?.name || '', edited: result.edited });
            logger?.info?.(`[Bangju archive] folder "${folder?.name || '(none)'}": changed ${result.edited.length}, already so ${result.unchanged}, failed ${result.failed.length}`);
            return { kind: 'folder', folderId: folder?.id || '', folderName: folder?.name || '', changed: result.edited.length, unchanged: result.unchanged, failed: result.failed, undo };
        });
    });

    // 보관함에서 폴더 만들기·이름 바꾸기·지우기. 앱의 폴더 목록은 건드리지 않는다(앱의 폴더는 간편 모드에서 고친다).
    // 여기서 만든 폴더는 그 폴더의 봇을 처음 불러올 때 앱에 생긴다.
    const appFolderNames = () => new Set(folderMap().folders.map(folder => String(folder.name || '').trim()));
    async function folderChange(req, res, label, work) {
        if (!await auth(req, res)) return;
        try {
            await queue(async () => {
                const refusal = editRefusal();
                if (refusal) return res.status(409).json(refusal);
                let answer;
                try { answer = work(); }
                catch (error) { return res.status(400).json({ error: String(error?.message || error) }); }
                logger?.info?.(`[Bangju archive] folder ${label}: "${answer.folder.name}"${answer.bots ? `, ${answer.bots} bot(s)` : ''}`);
                res.json({ status: 'done', ...answer });
            });
        } catch (error) {
            logger?.error?.('[Bangju archive] Folder change failed', error);
            if (!res.headersSent) res.status(500).json({ status: 'failed', code: 'BANGJU_ARCHIVE_FAILED', error: String(error?.message || error) });
        }
    }
    app.post('/api/bangju/archive/folders/create', (req, res) => folderChange(req, res, 'made', () => (
        { folder: archive.createFolder({ name: req.body?.name, taken: appFolderNames() }) })));
    app.post('/api/bangju/archive/folders/rename', (req, res) => folderChange(req, res, 'renamed', () => {
        // Only a folder made here that the app does not have yet.
        if (folderMap().folders.some(folder => folder.id === req.body?.id)) throw new Error('This folder belongs to the app');
        return archive.renameFolder({ id: String(req.body?.id || ''), name: req.body?.name, taken: appFolderNames() });
    }));
    app.post('/api/bangju/archive/folders/delete', (req, res) => folderChange(req, res, 'removed', () => {
        if (folderMap().folders.some(folder => folder.id === req.body?.id)) throw new Error('This folder belongs to the app');
        const answer = archive.deleteFolder({ id: String(req.body?.id || '') });
        // An undo of an earlier folder choice could put bots back into the folder that is gone now.
        if (lastEditSummary()?.kind === 'folder') forgetEdit();
        return answer;
    }));

    // --- 휴지통: 보관된 봇 지우기, 되살리기, 완전히 지우기 ---
    // 지우기와 되살리기는 봇 폴더를 보관함과 그 휴지통 사이에서 옮길 뿐이다. 완전히 지우기만 되돌릴 수 없다.
    async function trashChange(req, res, label, work) {
        if (!await auth(req, res)) return;
        const ids = req.body?.ids;
        if (ids !== undefined && !validIds(ids)) return res.status(400).json({ error: 'ids are required' });
        await runEdit(res, label, Array.isArray(ids) ? ids.length : 0, async () => {
            const answer = work(ids);
            // An undo of an earlier edit must not reach into bots that left the archive: it skips them by itself.
            logger?.info?.(`[Bangju archive] trash ${label}: ${answer.count} bot(s), failed ${answer.failed.length}`);
            return answer;
        });
    }
    app.post('/api/bangju/archive/trash', (req, res) => trashChange(req, res, 'trash', ids => {
        if (!Array.isArray(ids)) throw new Error('ids are required');
        const result = archive.trashBots({ ids });
        return { kind: 'trash', count: result.moved.length, moved: result.moved, failed: result.failed };
    }));
    app.post('/api/bangju/archive/trash/restore', (req, res) => trashChange(req, res, 'untrash', ids => {
        if (!Array.isArray(ids)) throw new Error('ids are required');
        const result = archive.untrashBots({ ids });
        return { kind: 'untrash', count: result.moved.length, moved: result.moved, failed: result.failed };
    }));
    // ids가 없으면 휴지통 전체를 비운다. 화면이 지우기 전에 한 번 더 묻는다.
    app.post('/api/bangju/archive/trash/purge', (req, res) => trashChange(req, res, 'purge', ids => {
        const result = archive.purgeTrash(Array.isArray(ids) ? { ids } : {});
        return { kind: 'purge', count: result.purged.length, purged: result.purged, failed: result.failed, cardBytes: result.cardBytes };
    }));

    // --- 앱의 폴더 목록 고치기: 쓰는 봇을 다른 폴더로, 앱 폴더의 이름 바꾸기와 지우기 ---
    // 새 저장 방식은 없다. 앱이 쓰는 그 파일(설정의 characterOrder)을, 앱이 쓰는 그 형식으로, 봇을 불러올 때 이미 쓰는
    // 길 그대로 고친다: 저장 대기분을 먼저 내려 적고 → 목록을 고쳐 적고 → 열려 있는 앱 화면을 낡은 것으로 만들고(새로고침됨)
    // → 서버가 다시 읽는다. 서버가 다시 읽지 못하면 고치기 전 목록을 도로 적는다.
    // 계산은 app-folders.cjs가 한다(앱 자신의 코드와 같은 결과인지 시험이 견준다).
    function chaIdsOf(ids) {
        // 화면이 아는 id(목록의 id) -> 폴더 목록이 쓰는 chaId
        const byListId = new Map();
        const remember = chaId => { if (typeof chaId === 'string') byListId.set(stableId(chaId, 'character'), chaId); };
        for (const chaId of appFolders.listedBots((currentSettings()?.characterOrder || []).filter(Boolean))) remember(chaId);
        try { for (const character of activeDatabase?.()?.characters || []) remember(character?.chaId); } catch { /* the list alone */ }
        const live = new Set(activeEntries().map(entry => entry.id));
        return ids.filter(id => live.has(id) && byListId.has(id)).map(id => byListId.get(id));
    }
    async function changeAppFolders(req, res, label, change) {
        if (!await auth(req, res)) return;
        let mine = null;
        queued += 1;
        try {
            await queue(async () => {
                const refusal = editRefusal();
                if (refusal) return res.status(409).json(refusal);
                mine = { runId: null, direction: label, total: 0, done: 0, current: '', startedAt: new Date().toISOString() };
                running = mine;
                const startedAt = performance.now();
                // Edits the browser already sent must be in the file before it is changed.
                await flush();
                if (isBlocked() || hasExternalChanges()) {
                    return res.status(409).json({ code: 'BANGJU_ARCHIVE_BUSY', error: 'Files changed outside the app; review them first' });
                }
                const settings = readSettings();
                if (!settings || typeof settings !== 'object') return res.status(409).json({ code: 'BANGJU_ARCHIVE_BUSY', error: 'Storage is busy; try again shortly' });
                const previous = JSON.stringify(settings);
                const before = Array.isArray(settings.characterOrder) ? settings.characterOrder : [];
                let answer;
                try { answer = change(settings, before); }
                catch (error) { return res.status(400).json({ error: String(error?.message || error) }); }
                if (!answer.changed) return res.json({ status: 'done', ...answer.result, totalMs: elapsed(startedAt) });
                // Whatever was asked, the list must still name the same bots, each once.
                if (!appFolders.sameBots(before.concat(answer.added || []), settings.characterOrder)) {
                    logger?.error?.(`[Bangju archive] app folders ${label}: refused, the list would lose or repeat a bot`);
                    return res.status(500).json({ status: 'failed', code: 'BANGJU_ARCHIVE_FAILED', error: 'The folder list would lose or repeat a bot; nothing was changed' });
                }
                // Every open tab still holds the old list. Written down before the list changes; when that fails, nothing is changed.
                revokeSessions({ strict: true });
                atomicWriteJson(dataRoot, SETTINGS_FILE, settings);
                try {
                    if (process.env.BANGJU_ARCHIVE_TEST_FAIL_RELOAD === '1') throw new Error('injected reload failure (test)');
                    if (hasExternalChanges()) await adopt();
                } catch (error) {
                    // The server could not read the list again: put the earlier one back.
                    atomicWriteJson(dataRoot, SETTINGS_FILE, JSON.parse(previous));
                    try { if (hasExternalChanges()) await adopt(); } catch { /* the next page load reads the list again */ }
                    logger?.error?.(`[Bangju archive] app folders ${label}: reload failed; the list was put back`, error);
                    return res.status(500).json({ status: 'rolled-back', code: 'BANGJU_ARCHIVE_ROLLED_BACK', error: `목록을 다시 읽지 못해 원래대로 되돌렸습니다: ${String(error?.message || error)}` });
                }
                answer.after?.();
                logger?.info?.(`[Bangju archive] app folders ${label}: ${answer.log || 'done'} in ${elapsed(startedAt)}ms`);
                res.json({ status: 'done', ...answer.result, totalMs: elapsed(startedAt) });
            });
        } catch (error) {
            logger?.error?.('[Bangju archive] App folder change failed', error);
            if (!res.headersSent) res.status(500).json({ status: 'failed', code: 'BANGJU_ARCHIVE_FAILED', error: String(error?.message || error) });
        } finally {
            queued -= 1;
            if (mine && running === mine) running = null;
        }
    }
    // 쓰는 봇을 폴더로 옮긴다. folderId ''는 폴더 밖이다. 보관함에서 만든 폴더를 고르면 그 폴더가 이때 앱에 생긴다.
    app.post('/api/bangju/archive/app-folders/move', (req, res) => {
        const { ids, folderId } = req.body || {};
        if (!validIds(ids) || typeof folderId !== 'string') return res.status(400).json({ error: 'ids and folderId are required' });
        return changeAppFolders(req, res, 'move', (settings, before) => {
            const chaIds = chaIdsOf(ids);
            let order = before;
            let adopted = null;
            if (folderId && !order.some(entry => appFolders.isFolder(entry) && entry.id === folderId)) {
                const made = archive.madeFolders().find(folder => folder.id === folderId);
                if (!made) throw new Error('Folder not found');
                order = appFolders.addFolder(order, made.id, made.name);
                adopted = made.id;
            }
            const moved = appFolders.moveBots(order, chaIds, folderId, new Set(chaIds));
            const folder = folderId ? moved.order.find(entry => appFolders.isFolder(entry) && entry.id === folderId) : null;
            const result = { kind: 'app-move', folderId, folderName: folder?.name || '', changed: moved.moved.length, unchanged: ids.length - moved.moved.length };
            if (!moved.moved.length) return { changed: false, result };
            settings.characterOrder = moved.order;
            return { changed: true, result, added: chaIds, after: () => { if (adopted) archive.forgetFolders([adopted]); }, log: `${moved.moved.length} bot(s) -> "${folder?.name || '(outside folders)'}"` };
        });
    });
    app.post('/api/bangju/archive/app-folders/rename', (req, res) => {
        const { id, name } = req.body || {};
        return changeAppFolders(req, res, 'rename', (settings, before) => {
            const folder = before.find(entry => appFolders.isFolder(entry) && entry.id === id);
            if (!folder) throw new Error('Folder not found');
            const trimmed = typeof name === 'string' ? name.trim() : '';
            if (!trimmed) throw new Error('Folder name is empty');
            if (trimmed.length > 60) throw new Error('Folder name is too long');
            const taken = before.some(entry => appFolders.isFolder(entry) && entry.id !== id && String(entry.name || '').trim() === trimmed)
                || archive.madeFolders().some(made => made.name === trimmed);
            if (taken) throw new Error('A folder with this name already exists');
            const result = { kind: 'app-rename', folder: { id, name: trimmed } };
            if (String(folder.name || '') === trimmed) return { changed: false, result };
            settings.characterOrder = appFolders.renameFolder(before, id, trimmed);
            return { changed: true, result, log: `"${folder.name}" -> "${trimmed}"` };
        });
    });
    // 앱의 폴더를 지운다. 안에 있던 쓰는 봇은 폴더가 있던 자리에 그대로 남는다(봇은 지워지지 않는다).
    app.post('/api/bangju/archive/app-folders/delete', (req, res) => {
        const { id } = req.body || {};
        return changeAppFolders(req, res, 'delete', (settings, before) => {
            const removed = appFolders.removeFolder(before, id);
            const folder = before.find(entry => appFolders.isFolder(entry) && entry.id === id);
            settings.characterOrder = removed.order;
            // the app also drops the folder's shortcut from its quick-access row
            const quick = settings.characterVault?.quickAccess;
            if (Array.isArray(quick)) settings.characterVault = { ...settings.characterVault, quickAccess: quick.filter(shortcut => !(shortcut?.kind === 'folder' && shortcut?.id === id)) };
            const result = { kind: 'app-delete', folder: { id, name: folder?.name || '' }, bots: removed.bots.length, kept: 0 };
            return {
                changed: true,
                result,
                // The kept bots that would come back into this folder come back outside folders now.
                // (If this note cannot be written they go on remembering a folder that is gone, which restoring already copes with.)
                after: () => {
                    try {
                        result.kept = archive.clearFolder({ id });
                        // An undo of an earlier folder choice could put bots back into the folder that is gone now.
                        if (result.kept && lastEditSummary()?.kind === 'folder') forgetEdit();
                    } catch (error) { logger?.warn?.('[Bangju archive] app folders delete: the kept bots still remember the folder', error); }
                },
                log: `"${folder?.name || ''}" removed, ${removed.bots.length} bot(s) left in place`,
            };
        });
    });

    // 마지막으로 고친 것을 되돌린다. 그 뒤에 또 바뀐 봇은 그대로 둔다.
    // 만든 사람(커뮤 아이디, Realm 아이디) 고치기. change는 둘 중 하나다:
    //   { set: { community?, realm? } }                 고른 봇에 그 값을 적는다('' = 비움, 안 보낸 칸은 그대로)
    //   { fromTag: { tag, kind, drop? }, overwrite? }   그 태그가 달린 봇의 그 칸에 태그 이름을 적는다(drop: 태그는 뺀다)
    // 태그는 봇 파일에서 전부 읽어 견준다(목록은 앞의 몇 개만 갖고 있다).
    app.post('/api/bangju/archive/makers/edit', async (req, res) => {
        if (!await auth(req, res)) return;
        const { ids } = req.body || {};
        let change;
        try { change = makersEdit.requested(req.body?.change); } catch (error) { return res.status(400).json({ error: String(error?.message || error) }); }
        if (!validIds(ids)) return res.status(400).json({ error: 'ids and a change are required' });
        await runEdit(res, 'makers', ids.length, async onProgress => {
            let done = 0;
            const result = await archive.editMakers({ ids, change, pause: () => { done += 1; onProgress({ done, name: '' }); return pauseBetween(); } });
            const undo = rememberEdit({ kind: 'makers', at: Date.now(), change, edited: result.edited });
            logger?.info?.(`[Bangju archive] makers ${JSON.stringify(change)}: changed ${result.edited.length}, already so ${result.unchanged}, kept ${result.kept}, failed ${result.failed.length}`);
            // What the changed bots hold now, so that the page shows it without waiting for the next reading of the files.
            const now = Object.fromEntries(result.edited.map(item => [item.id, item.after.makers]));
            return { kind: 'makers', change, changed: result.edited.length, unchanged: result.unchanged, kept: result.kept, failed: result.failed, now, undo };
        });
    });
    app.post('/api/bangju/archive/edit/undo', async (req, res) => {
        if (!await auth(req, res)) return;
        await runEdit(res, 'undo', lastEditSummary()?.count || 0, async onProgress => {
            const record = recall(LAST_EDIT);
            if (!record || !Array.isArray(record.edited) || !record.edited.length) throw new Error('Nothing to undo');
            let done = 0;
            const pause = () => { done += 1; onProgress({ done, name: '' }); return pauseBetween(); };
            const result = record.kind === 'tags' ? await archive.undoTags({ edited: record.edited, pause })
                : record.kind === 'makers' ? await archive.undoMakers({ edited: record.edited, pause })
                : archive.undoOrder({ edited: record.edited });
            forgetEdit();
            logger?.info?.(`[Bangju archive] undo ${record.kind}: put back ${result.edited.length}, changed since ${result.unchanged}, failed ${result.failed.length}`);
            return {
                kind: record.kind, restored: result.edited.length, skipped: result.unchanged, failed: result.failed,
                // (makers) what the bots put back hold now, for the page to show at once
                ...(record.kind === 'makers' ? { now: Object.fromEntries(result.edited.map(item => [item.id, item.after.makers])) } : {}),
            };
        });
    });

    // What server.cjs asks before it deletes pictures. A restored bot counts as archived until the server has read its list again.
    const upToDate = ask => (...args) => { releaseWhenRead(); return ask(...args); };
    return {
        ...archive,
        referencedAssets: upToDate(archive.referencedAssets),
        referencedAssetsOrEmpty: upToDate(archive.referencedAssetsOrEmpty),
        unneededAssets: upToDate(archive.unneededAssets),
    };
}

module.exports = { registerBangjuArchiveRoutes };
