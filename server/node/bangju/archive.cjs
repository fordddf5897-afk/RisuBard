'use strict';
// 방주 보관함 (B1)
//
// 봇 하나는 characters/<폴더> 하나다. 보관은 그 폴더를 같은 디스크의
// bangju/archive/characters/<폴더>로 옮기는 일이고, 불러오기는 되돌리는 일이다.
// 폴더 이름 바꾸기(rename)는 한 번에 끝나므로 봇은 언제나 둘 중 한 곳에만 있다.
// 서버의 목록을 다시 읽게 하는 일은 archive-routes.cjs가 맡는다.
//
// 봇 폴더 밖에 있는 것:
// - 그림(assets/…)은 앱의 공용 그림 창고에 있다. 아래 '그림 보호'가 지킨다.
// - 세이브 슬롯, BardWiki, 원고는 risubard/characters/<봇 ID>/… 에 있다. 앱에는
//   봇이 목록에서 빠졌다고 이것을 지우는 코드가 없어서 그 자리에 그대로 둔다.
//   불러오면 같은 ID로 다시 이어진다.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const fileStore = require('../file-store.cjs');
const tagEdit = require('./tag-edit.cjs');
const makersEdit = require('./makers.cjs');

// 작업용 자리: 그림 이름표, 진행 기록, 마지막 결과. 앱의 백업에는 들어가지 않는다.
const ARCHIVE_DIRECTORY = path.join('bangju', 'archive');
// 보관된 봇이 실제로 있는 자리. 앱의 전체 백업은 정해진 폴더만 담는데 risubard/는 그
// 안에 있다(canonical-backup-inventory.cjs). 여기에 두면 연결 줄 없이 백업에 들어가고,
// 원본 RisuBard도 이 백업을 읽을 수 있다(모르는 하위 폴더는 그대로 실어 나른다).
const STORE_DIRECTORY = path.join('risubard', 'bangju-archive');
// 폴더를 여기서 정한 봇이 그 폴더에서 놓일 자리: 이미 든 것들 뒤(32비트 정수 안의 큰 값).
const END_OF_LIST = 1000000000;
const FOLDER_NAME_LIMIT = 60;
const validId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value);

function fsyncDirectory(directory) {
    try {
        const descriptor = fs.openSync(directory, 'r');
        try { fs.fsyncSync(descriptor); } finally { fs.closeSync(descriptor); }
    } catch { /* Directory fsync is unavailable on some platforms. */ }
}

function atomicWriteJson(target, value) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const temp = `${target}.${process.pid}.${crypto.randomUUID()}.tmp`;
    const descriptor = fs.openSync(temp, 'w');
    try {
        fs.writeFileSync(descriptor, JSON.stringify(value));
        fs.fsyncSync(descriptor);
    } finally { fs.closeSync(descriptor); }
    fs.renameSync(temp, target);
    fsyncDirectory(path.dirname(target));
}

function readJson(target) {
    try { return JSON.parse(fs.readFileSync(target, 'utf8')); }
    catch (error) {
        if (error?.code === 'ENOENT') return null;
        throw error;
    }
}

function isDirectory(target) {
    try { return fs.lstatSync(target).isDirectory(); } catch { return false; }
}

// `resolveActiveDirectory(id)`: the bot's current folder relative to the data
// root (characters/<folder>). `collectAssetReferences(value)`: asset file names
// a bot's metadata refers to; kept so image cleanup can spare archived bots.
// `collectNestedReferences(value)`: the same for any parsed JSON (chat files).
// `toStableId(chaId)`: the ID the server lists a bot under.
// `kv`: the shared asset store ({ has, set }), used to give images back on restore.
// `collectDeclaredReferences(metadata)`: only the names the card registers as its pictures
// (cover, emotion images, added assets ...). Names that merely appear inside text or chat
// messages are searched for too, but when no file exists under such a name nothing is missing:
// it was never a stored picture.
function createBangjuArchive({ dataRoot, resolveActiveDirectory, collectAssetReferences, collectDeclaredReferences, collectNestedReferences, toStableId, kv, logger }) {
    const root = path.resolve(dataRoot);
    const archiveRoot = path.join(root, ARCHIVE_DIRECTORY);
    const storeRoot = path.join(root, STORE_DIRECTORY);
    const archivedCharacters = path.join(storeRoot, 'characters');
    const referencesRoot = path.join(storeRoot, 'references');
    const indexPath = path.join(storeRoot, 'index.json');
    const journalPath = path.join(archiveRoot, 'journal.json');
    const editJournalPath = path.join(archiveRoot, 'edit-journal.json');

    // Earlier versions kept the bot folders under bangju/archive/. Move them (three
    // renames on the same disk) so that the app's backup carries them.
    function migrateLayout() {
        const moved = [];
        for (const name of ['characters', 'references', 'index.json']) {
            const from = path.join(archiveRoot, name);
            const to = path.join(storeRoot, name);
            if (!fs.existsSync(from) || fs.existsSync(to)) continue;
            fs.mkdirSync(storeRoot, { recursive: true });
            fs.renameSync(from, to);
            moved.push(name);
        }
        if (moved.length) { fsyncDirectory(storeRoot); fsyncDirectory(archiveRoot); }
        return moved;
    }
    const activeCharacters = path.join(root, 'characters');

    function inside(parent, child) {
        const relative = path.relative(parent, child);
        if (!relative || relative.startsWith('..') || path.isAbsolute(relative) || relative.includes(path.sep)) {
            throw new Error('Unsafe archive folder name');
        }
        return child;
    }

    // The few facts the list shows besides the name: tags and which image is the cover.
    function listFacts(metadata) {
        const tags = Array.isArray(metadata?.tags)
            ? metadata.tags.filter(tag => typeof tag === 'string' && tag.trim()).slice(0, 8).map(tag => tag.trim().slice(0, 40))
            : [];
        const image = typeof metadata?.image === 'string' && /^assets\/[A-Za-z0-9._-]+$/.test(metadata.image)
            ? metadata.image.slice('assets/'.length) : '';
        // K1: a bot made from chatbot-site prompts carries this mark; a bot without it is RisuAI-based.
        const site = metadata?.extentions?.bangju?.base === 'site';
        return site ? { tags, image, site: true } : { tags, image };
    }

    // What the archive list shows for one bot, read from its own folder.
    function summarize(directory, folderName) {
        const metadataPath = path.join(directory, 'metadata.json');
        const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
        let chats = 0;
        try {
            chats = fs.readdirSync(path.join(directory, 'chats'), { withFileTypes: true })
                .filter(entry => entry.isDirectory() && !entry.name.startsWith('.')).length;
        } catch { /* A bot without chats has no chats folder. */ }
        const references = new Set(collectAssetReferences ? collectAssetReferences(metadata) : []);
        if (collectNestedReferences) {
            // Images used only inside chat messages count too.
            let chatFolders = [];
            try {
                chatFolders = fs.readdirSync(path.join(directory, 'chats'), { withFileTypes: true })
                    .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'));
            } catch { /* no chats */ }
            for (const chat of chatFolders) {
                const chatDirectory = path.join(directory, 'chats', chat.name);
                const chatMetadata = readJson(path.join(chatDirectory, 'metadata.json'));
                if (chatMetadata) collectNestedReferences(chatMetadata, references);
                let lines = '';
                try { lines = fs.readFileSync(path.join(chatDirectory, 'messages.jsonl'), 'utf8'); } catch { /* no messages */ }
                for (const line of lines.split('\n')) {
                    if (!line.includes('assets/')) continue;
                    try { collectNestedReferences(JSON.parse(line), references); } catch { /* skip a damaged line */ }
                }
            }
        }
        const assets = [...references].filter(name => /^[A-Za-z0-9._-]+$/.test(name)).sort();
        const declared = declaredNames(metadata);
        return {
            summary: {
                directory: folderName,
                chaId: typeof metadata.chaId === 'string' ? metadata.chaId : '',
                name: typeof metadata.name === 'string' ? metadata.name : '',
                cardBytes: fs.statSync(metadataPath).size,
                chats,
                assetCount: assets.length,
                ...listFacts(metadata),
            },
            assets,
            declared,
        };
    }

    // The picture names a card registers itself (null: this caller cannot tell them apart, so every name counts).
    function declaredNames(metadata) {
        if (!collectDeclaredReferences) return null;
        try { return new Set(collectDeclaredReferences(metadata)); } catch { return null; }
    }

    function loadIndex() {
        const value = readJson(indexPath);
        if (value?.schemaVersion === 1 && Array.isArray(value.characters)) return value;
        return { schemaVersion: 1, updatedAt: 0, characters: [] };
    }

    function archivedFolders() {
        try {
            return fs.readdirSync(archivedCharacters, { withFileTypes: true })
                .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))
                .map(entry => entry.name);
        } catch (error) {
            if (error?.code === 'ENOENT') return [];
            throw error;
        }
    }

    // --- 그림 보호 ---
    // 앱의 그림 정리는 "지금 쓰는 봇이 가리키지 않는 그림"을 지운다. 보관된 봇의
    // 그림이 거기에 걸리지 않도록, 보관할 때 그림 파일마다 보관함 쪽에 이름을
    // 하나 더 만든다(하드링크). 같은 디스크의 같은 내용을 가리키므로 공간과
    // 시간이 들지 않고, 앱이 원래 이름을 지워도 내용은 남는다.
    const assetLinks = id => path.join(archiveRoot, 'assets', id);
    const STORE_FILE = /^([a-f0-9]{64})\.([a-z0-9]{1,16})$/;
    const OBJECT = /^[a-f0-9]{64}$/;

    // The app's own lists of where image bytes live. They can be large, so they
    // are read once per batch and dropped a little after the last use.
    let lookup = null;
    let lookupTimer = null;
    function assetLookup() {
        if (!lookup) {
            const retired = new Map();
            const retiredIndex = readJson(path.join(root, 'kv', 'retired-assets.json'));
            for (const keys of Object.values(retiredIndex?.characters || {})) {
                for (const [key, entry] of Object.entries(keys || {})) {
                    if (!retired.has(key) && OBJECT.test(entry?.object)) retired.set(key, entry.object);
                }
            }
            const replicas = readJson(path.join(root, 'index', 'character-asset-replicas.json'))?.characters || {};
            // Which folder-style bot keeps a copy of which image, and which images a module keeps in its own folder.
            const replicaOwners = new Map();
            for (const [owner, record] of Object.entries(replicas)) {
                for (const entry of Array.isArray(record?.entries) ? record.entries : []) {
                    if (typeof entry?.key === 'string' && typeof entry.filename === 'string' && !replicaOwners.has(entry.key)) {
                        replicaOwners.set(entry.key, { owner, filename: entry.filename });
                    }
                }
            }
            // key -> the file inside modules/<folder>/assets/ ('' when the record does not name one)
            const moduleFiles = new Map();
            const modules = readJson(path.join(root, 'index', 'module-asset-replicas.json'))?.modules || {};
            for (const record of Object.values(modules)) {
                const directory = typeof record?.directory === 'string' ? path.basename(record.directory) : '';
                for (const entry of Array.isArray(record?.entries) ? record.entries : []) {
                    if (typeof entry?.key !== 'string' || moduleFiles.get(entry.key)) continue;
                    const filename = typeof entry.filename === 'string' ? path.basename(entry.filename) : '';
                    moduleFiles.set(entry.key, directory && filename ? path.join(root, 'modules', directory, 'assets', filename) : '');
                }
            }
            lookup = {
                manifest: readJson(path.join(root, 'kv', 'manifest.json'))?.entries || {},
                retired, replicas, replicaOwners, moduleFiles,
            };
        }
        clearTimeout(lookupTimer);
        lookupTimer = setTimeout(() => { lookup = null; }, 60000);
        lookupTimer.unref?.();
        return lookup;
    }
    function dropAssetLookup() {
        clearTimeout(lookupTimer);
        lookup = null;
    }

    // Where the app keeps the bytes of assets/<name>: the asset store keeps a
    // file named after its content; older assets are objects listed in the
    // manifest, or in the retired list once a folder-style bot took its own copy.
    function assetSourcePath(name) {
        const stored = STORE_FILE.exec(name);
        if (stored) {
            const file = path.join(root, 'asset-store', stored[1].slice(0, 2), name);
            if (fs.existsSync(file)) return file;
        }
        const { manifest, retired } = assetLookup();
        for (const object of [manifest[`assets/${name}`]?.object, retired.get(`assets/${name}`)]) {
            if (typeof object !== 'string' || !OBJECT.test(object)) continue;
            const file = path.join(root, 'kv', 'objects', object);
            if (fs.existsSync(file)) return file;
        }
        return null;
    }

    // Images a folder-style (V3) bot keeps inside its own folder travel with it.
    // The app's list of those copies names them exactly. Once a bot is archived the
    // app may have dropped it from that list; then a package folder that holds
    // image files is taken as holding them (`folder` is the bot's folder).
    function ownFolderAssets(id, folder) {
        const entries = assetLookup().replicas[id]?.entries;
        if (Array.isArray(entries)) return { has: key => entries.some(entry => entry?.key === key) };
        let packaged = false;
        if (folder) {
            try {
                packaged = fs.existsSync(path.join(folder, 'package.json'))
                    && fs.readdirSync(path.join(folder, 'assets')).some(name => !name.endsWith('.sha256'));
            } catch { /* no images inside the folder */ }
        }
        return { has: () => packaged };
    }

    // An image whose only copy sits in another folder-style bot's folder.
    function otherBotCopy(id, key) {
        const copy = assetLookup().replicaOwners.get(key);
        if (!copy || copy.owner === id || !validId(copy.owner)) return null;
        try {
            const file = path.join(root, resolveActiveDirectory(copy.owner), 'assets', path.basename(copy.filename));
            return fs.existsSync(file) ? file : null;
        } catch { return null; }
    }

    // An image a module keeps in its own folder.
    function moduleCopy(key) {
        const file = assetLookup().moduleFiles.get(key);
        try { return file && fs.existsSync(file) ? file : null; } catch { return null; }
    }

    // The last resort: no file was found in any place this code knows, but the app itself may
    // still be able to show the image. Then its bytes are kept as a real copy, so "the app
    // could show it when the bot was archived" always means "the archive has it".
    function copyThroughApp(key, target) {
        let bytes = null;
        try { bytes = kv?.get ? kv.get(key) : null; } catch { bytes = null; }
        if (!bytes || !bytes.length) return false;
        if (fs.existsSync(target)) return true;
        const temporary = path.join(archiveRoot, `.copy-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
        try {
            fs.writeFileSync(temporary, bytes);
            fs.renameSync(temporary, target);
        } finally {
            try { fs.unlinkSync(temporary); } catch { /* moved into place */ }
        }
        return true;
    }

    // What can be said about images that were not found (shown with the report so the cause can be read off).
    function describeMissing(names, botFolder) {
        const { manifest, retired } = assetLookup();
        let storeNames = 0;
        let listed = 0;
        for (const name of names) {
            if (STORE_FILE.test(name)) storeNames += 1;
            if (manifest[`assets/${name}`] || retired.has(`assets/${name}`)) listed += 1;
        }
        let folderFiles = 0;
        let packaged = false;
        try { folderFiles = fs.readdirSync(path.join(botFolder, 'assets')).filter(name => !name.endsWith('.sha256') && !name.endsWith('.bak')).length; } catch { /* no image folder */ }
        try { packaged = fs.existsSync(path.join(botFolder, 'package.json')); } catch { /* not a package */ }
        return { storeNames, listed, folderFiles, packaged };
    }

    // `botFolder`: where the bot's own folder is now (it may hold images itself).
    // `declaredOf()`: the names the card registers as pictures (asked only when a name has no file).
    function protectAssets(id, assets, botFolder, declaredOf) {
        const folder = assetLinks(id);
        let saved = 0;
        let copied = 0;
        let inFolder = 0;
        let inModule = 0;
        let viaApp = 0;
        const missing = [];
        // Names that only appear in text or chat and have no file: never stored pictures.
        const unmatched = [];
        let declared;
        let own = null;
        for (const name of assets) {
            const key = `assets/${name}`;
            const target = path.join(folder, name);
            let source = assetSourcePath(name) || otherBotCopy(id, key);
            let fromModule = false;
            if (!source) {
                own ||= ownFolderAssets(id, botFolder);
                // Inside the bot's own folder: it travels with the bot.
                if (own.has(key)) { inFolder += 1; continue; }
                source = moduleCopy(key);
                fromModule = Boolean(source);
            }
            if (!source) {
                fs.mkdirSync(folder, { recursive: true });
                if (copyThroughApp(key, target)) { saved += 1; copied += 1; viaApp += 1; continue; }
                if (declared === undefined) declared = declaredOf ? declaredOf() : null;
                if (declared && !declared.has(name)) unmatched.push(name);
                else missing.push(name);
                continue;
            }
            fs.mkdirSync(folder, { recursive: true });
            try { fs.linkSync(source, target); }
            catch (error) {
                if (error?.code === 'EEXIST') { /* kept from an earlier, interrupted try */ }
                else if (['EXDEV', 'EPERM', 'ENOTSUP', 'EMLINK'].includes(error?.code)) { fs.copyFileSync(source, target); copied += 1; }
                else throw error;
            }
            saved += 1;
            if (fromModule) inModule += 1;
        }
        // An empty folder would read as "this bot's images are kept".
        if (!saved) { try { fs.rmdirSync(folder); } catch { /* holds names from before, or was never made */ } }
        return { protected: saved, missing, unmatched, copied, inFolder, inModule, viaApp, ...(missing.length ? { why: describeMissing(missing, botFolder) } : {}) };
    }

    // Gives back any image the app's cleanup removed while the bot was archived.
    function returnAssets(id) {
        const folder = assetLinks(id);
        let names;
        try { names = fs.readdirSync(folder); } catch { return { returned: 0 }; }
        let returned = 0;
        for (const name of names) {
            const key = `assets/${name}`;
            if (kv && !kv.has(key)) {
                kv.set(key, fs.readFileSync(path.join(folder, name)));
                returned += 1;
            }
        }
        fs.rmSync(folder, { recursive: true, force: true });
        return { returned };
    }

    // The folders are the truth. The index is a small list for fast display and
    // is rebuilt from the folders whenever the two disagree.
    function reconcileIndex() {
        const index = loadIndex();
        const folders = new Set(archivedFolders());
        const kept = index.characters.filter(entry => folders.has(entry.directory));
        const known = new Set(kept.map(entry => entry.directory));
        let changed = kept.length !== index.characters.length;
        for (const folderName of folders) {
            if (known.has(folderName)) continue;
            let details;
            try { details = summarize(path.join(archivedCharacters, folderName), folderName); }
            catch { continue; } // An unreadable folder stays where it is and is left out of the list.
            const { summary, assets } = details;
            const id = toStableId && summary.chaId ? toStableId(summary.chaId) : folderName;
            kept.push({ id, ...summary, archivedAt: Date.now() });
            atomicWriteJson(path.join(referencesRoot, `${id}.json`), { schemaVersion: 1, assets });
            changed = true;
        }
        const updatedAt = changed ? Date.now() : index.updatedAt;
        if (changed) atomicWriteJson(indexPath, { schemaVersion: 1, updatedAt, characters: kept });
        return { schemaVersion: 1, updatedAt, characters: kept };
    }

    // A journal left behind means the server stopped during a move. Every
    // folder is already in exactly one place, so only the index needs repair.
    function recover() {
        const migrated = migrateLayout();
        const journal = readJson(journalPath);
        // An edit of archived bots (tags) that the server did not finish: every bot's file is whole,
        // but the list may still show the old tags of the last few. Read those again.
        const editJournal = readJson(editJournalPath);
        if (editJournal) {
            try { if (Array.isArray(editJournal.ids)) repairFacts(editJournal.ids); } catch { /* "다시 확인" or the next edit corrects the list */ }
            fs.rmSync(editJournalPath, { force: true });
        }
        const index = reconcileIndex();
        // Kept image names whose bot is not archived (a move stopped half way):
        // give the images back to the app and drop the extra names.
        let returned = 0;
        // (a bot in the trash still needs its names: it must come back whole)
        const archivedIds = new Set(index.characters.concat(reconcileTrash().characters).map(entry => entry.id));
        let kept = [];
        try { kept = fs.readdirSync(path.join(archiveRoot, 'assets')); } catch { /* nothing kept */ }
        for (const id of kept) {
            if (!archivedIds.has(id)) returned += returnAssets(id).returned;
        }
        dropAssetLookup();
        // The journal stays while some bots of that batch still wait, so the batch can be continued.
        const pending = pendingBatch();
        if (journal && !pending) fs.rmSync(journalPath, { force: true });
        return { interrupted: Boolean(journal), remaining: pending?.remaining.length ?? 0, archived: index.characters.length, returnedAssets: returned, migrated };
    }

    // A batch that stopped half way (the server went down): the bots that had not moved yet.
    function pendingBatch() {
        const journal = readJson(journalPath);
        if (!journal || !Array.isArray(journal.entries)) return null;
        const source = journal.direction === 'archive' ? activeCharacters : archivedCharacters;
        const remaining = journal.entries
            .filter(entry => validId(entry?.id) && typeof entry.directory === 'string' && isDirectory(path.join(source, path.basename(entry.directory))))
            .map(entry => entry.id);
        if (!remaining.length) return null;
        return { direction: journal.direction, startedAt: journal.startedAt, total: journal.entries.length, remaining };
    }

    function clearPendingBatch() {
        fs.rmSync(journalPath, { force: true });
    }

    function listArchived() {
        return reconcileIndex().characters;
    }

    // `sidebarOf(id)`: the bot's entry in the server's list index and its
    // position there ({ position, entry }), remembered so a restore can put the
    // bot and its chats back in the same order.
    // `onProgress({ done, total, name })` after each bot; `pause()` lets other
    // requests (such as the progress display) be answered between bots.
    // `orderOf(chaId)`: where the bot sits in the app's folder list ({ folderId, folderName, index } or { index }).
    // `beforeFirst()`: called once, when there is something to move and before anything has moved. When it throws, nothing moves.
    async function move({ ids, direction, sidebarOf, orderOf, onProgress, pause, beforeFirst }) {
        if (direction !== 'archive' && direction !== 'restore') throw new Error('direction must be archive or restore');
        if (!Array.isArray(ids) || ids.some(id => !validId(id))) throw new Error('Invalid bot ID');
        const unique = [...new Set(ids)];
        const index = reconcileIndex();
        const byId = new Map(index.characters.map(entry => [entry.id, entry]));
        const plan = [];
        const failed = [];
        for (const id of unique) {
            try {
                if (direction === 'archive') {
                    const relative = resolveActiveDirectory(id);
                    const from = inside(activeCharacters, path.join(root, relative));
                    const folderName = path.basename(from);
                    const to = inside(archivedCharacters, path.join(archivedCharacters, folderName));
                    if (!isDirectory(from)) throw new Error('Bot folder not found');
                    if (fs.existsSync(to)) throw new Error('A folder with this name is already archived');
                    plan.push({ id, folderName, from, to });
                } else {
                    const entry = byId.get(id);
                    if (!entry) throw new Error('Bot is not in the archive');
                    const from = inside(archivedCharacters, path.join(archivedCharacters, entry.directory));
                    const to = inside(activeCharacters, path.join(activeCharacters, entry.directory));
                    if (!isDirectory(from)) throw new Error('Archived folder not found');
                    if (fs.existsSync(to)) throw new Error('A bot folder with this name already exists');
                    plan.push({ id, folderName: entry.directory, from, to });
                }
            } catch (error) {
                failed.push({ id, error: String(error?.message || error) });
            }
        }
        if (!plan.length) return { moved: [], failed, restoredSidebar: [], restoredOrder: [], assets: { protected: 0, missing: 0, unmatched: 0, copied: 0, inFolder: 0, inModule: 0, viaApp: 0, returned: 0 }, missing: [], mentions: [] };

        if (beforeFirst) beforeFirst();
        fs.mkdirSync(archivedCharacters, { recursive: true });
        fs.mkdirSync(activeCharacters, { recursive: true });
        atomicWriteJson(journalPath, {
            schemaVersion: 1, direction, startedAt: Date.now(),
            entries: plan.map(entry => ({ id: entry.id, directory: entry.folderName })),
        });
        dropAssetLookup();
        const moved = [];
        const restoredSidebar = [];
        const assetTotals = { protected: 0, missing: 0, unmatched: 0, copied: 0, inFolder: 0, inModule: 0, viaApp: 0, returned: 0 };
        const restoredOrder = [];
        // Images that could not be found anywhere, by bot (kept short for the report).
        const missingReport = [];
        const mentions = [];
        const characters = index.characters.slice();
        const saveIndex = () => atomicWriteJson(indexPath, { schemaVersion: 1, updatedAt: Date.now(), characters });
        let step = 0;
        for (const entry of plan) {
            step += 1;
            let shownName = entry.folderName;
            try {
                let details = null;
                let listed = null;
                if (direction === 'archive') {
                    details = summarize(entry.from, entry.folderName);
                    listed = sidebarOf ? sidebarOf(entry.id) : null;
                    // Before the folder moves: an interruption leaves only spare names behind.
                    shownName = details.summary.name || entry.folderName;
                    const kept = protectAssets(entry.id, details.assets, entry.from, () => details.declared);
                    details.protected = kept.protected;
                    details.unmatched = kept.unmatched;
                    assetTotals.protected += kept.protected;
                    assetTotals.missing += kept.missing.length;
                    assetTotals.unmatched += kept.unmatched.length;
                    if (kept.unmatched.length && mentions.length < 50) mentions.push({ id: entry.id, name: shownName, count: kept.unmatched.length, examples: kept.unmatched.slice(0, 3) });
                    assetTotals.copied += kept.copied;
                    assetTotals.inFolder += kept.inFolder;
                    assetTotals.inModule += kept.inModule;
                    assetTotals.viaApp += kept.viaApp;
                    // Which app folder the bot sits in, so a restore can put it back there.
                    details.order = orderOf ? orderOf(details.summary.chaId) : null;
                    if (kept.missing.length) {
                        details.missing = kept.missing;
                        if (missingReport.length < 200) missingReport.push({ id: entry.id, name: shownName, count: kept.missing.length, examples: kept.missing.slice(0, 5), why: kept.why });
                    }
                } else keepPictureList(entry);
                fs.renameSync(entry.from, entry.to);
                if (direction === 'archive') {
                    characters.push({
                        id: entry.id, ...details.summary, archivedAt: Date.now(),
                        protectedAssets: details.protected,
                        ...(details.missing ? { missingAssets: details.missing.length } : {}),
                        ...(details.order ? { order: details.order } : {}),
                        ...(listed ? { position: listed.position, sidebar: listed.entry } : {}),
                    });
                    atomicWriteJson(path.join(referencesRoot, `${entry.id}.json`), {
                        schemaVersion: 1, assets: details.assets, ...(details.missing ? { missing: details.missing } : {}),
                        ...(details.unmatched.length ? { unmatched: details.unmatched } : {}),
                    });
                } else {
                    const at = characters.findIndex(item => item.id === entry.id);
                    if (at >= 0) {
                        const [removed] = characters.splice(at, 1);
                        shownName = removed.name || entry.folderName;
                        if (removed.sidebar) restoredSidebar.push({ position: removed.position ?? Infinity, entry: removed.sidebar });
                        if (removed.order && removed.chaId) restoredOrder.push({ chaId: removed.chaId, order: removed.order });
                    }
                    // (its picture list stays until releaseRestored)
                    assetTotals.returned += returnAssets(entry.id).returned;
                }
                moved.push(entry.id);
            } catch (error) {
                failed.push({ id: entry.id, error: String(error?.message || error) });
            }
            // A long batch keeps its list on disk as it goes, so an interruption loses no order information.
            if (step % 25 === 0 && step < plan.length) saveIndex();
            if (onProgress) onProgress({ done: step, total: plan.length, name: shownName });
            if (pause && step < plan.length) await pause();
        }
        fsyncDirectory(activeCharacters);
        fsyncDirectory(archivedCharacters);
        saveIndex();
        fs.rmSync(journalPath, { force: true });
        dropAssetLookup();
        mentions.sort((a, b) => b.count - a.count);
        return { moved, failed, restoredSidebar, restoredOrder, assets: assetTotals, missing: missingReport, mentions };
    }

    // Looks again for the images of archived bots that have no archive name yet:
    // bots archived by an earlier version, which searched fewer places. It only
    // adds names; nothing is moved or removed.
    async function recheck({ onProgress, pause, orderOf } = {}) {
        const index = reconcileIndex();
        const totals = { bots: index.characters.length, images: 0, alreadyKept: 0, added: 0, copied: 0, inFolder: 0, inModule: 0, viaApp: 0, missing: 0, unmatched: 0, listFilled: 0, listsRebuilt: 0, foldersFound: 0 };
        const report = [];
        // Bots whose text or chats name pictures that were never stored (shown apart from missing ones).
        const mentions = [];
        let changed = false;
        let step = 0;
        dropAssetLookup();
        for (const entry of index.characters) {
            step += 1;
            try {
                // Bots archived by an earlier version do not know their app folder. While the app's
                // folder list still names them, it can be read from there.
                if (!entry.order && orderOf && entry.chaId) {
                    const order = orderOf(entry.chaId);
                    if (order) { entry.order = order; if (order.folderId) totals.foldersFound += 1; changed = true; }
                }
                // Bots archived by an earlier version have no tags or cover name in the list yet.
                if (entry.image === undefined) {
                    Object.assign(entry, listFacts(JSON.parse(fs.readFileSync(path.join(archivedCharacters, entry.directory, 'metadata.json'), 'utf8'))));
                    totals.listFilled += 1;
                    changed = true;
                }
                const referencesPath = path.join(referencesRoot, `${entry.id}.json`);
                const stored = readJson(referencesPath);
                let assets = stored?.assets;
                if (!Array.isArray(assets)) {
                    // The bot's image list is gone (for example after a backup was restored): read it again from the bot's files.
                    assets = summarize(path.join(archivedCharacters, entry.directory), entry.directory).assets;
                    atomicWriteJson(referencesPath, { schemaVersion: 1, assets });
                    totals.listsRebuilt += 1;
                    changed = true;
                }
                const names = assets;
                let kept = new Set();
                try { kept = new Set(fs.readdirSync(assetLinks(entry.id))); } catch { /* nothing kept yet */ }
                const waiting = names.filter(name => !kept.has(name));
                totals.images += names.length;
                totals.alreadyKept += names.length - waiting.length;
                let keptNow = names.length - waiting.length;
                if (waiting.length) {
                    const botFolder = path.join(archivedCharacters, entry.directory);
                    const found = protectAssets(entry.id, waiting, botFolder,
                        () => declaredNames(JSON.parse(fs.readFileSync(path.join(botFolder, 'metadata.json'), 'utf8'))));
                    keptNow += found.protected;
                    totals.unmatched += found.unmatched.length;
                    if (found.unmatched.length && mentions.length < 50) mentions.push({ id: entry.id, name: entry.name || entry.directory, count: found.unmatched.length, examples: found.unmatched.slice(0, 3) });
                    totals.added += found.protected;
                    totals.copied += found.copied;
                    totals.inFolder += found.inFolder;
                    totals.inModule += found.inModule;
                    totals.viaApp += found.viaApp;
                    totals.missing += found.missing.length;
                    if ((entry.missingAssets || 0) !== found.missing.length || found.protected
                        || (Array.isArray(stored?.unmatched) ? stored.unmatched.length : 0) !== found.unmatched.length) {
                        if (found.missing.length) entry.missingAssets = found.missing.length;
                        else delete entry.missingAssets;
                        atomicWriteJson(referencesPath, {
                            schemaVersion: 1, assets: names, ...(found.missing.length ? { missing: found.missing } : {}),
                            ...(found.unmatched.length ? { unmatched: found.unmatched } : {}),
                        });
                        changed = true;
                    }
                    if (found.missing.length && report.length < 200) {
                        report.push({ id: entry.id, name: entry.name || entry.directory, count: found.missing.length, examples: found.missing.slice(0, 5), why: found.why });
                    }
                }
                // How many of its pictures have an archive name (tells a bot that needs "다시 확인" from one that has none to keep).
                if (entry.protectedAssets !== keptNow) { entry.protectedAssets = keptNow; changed = true; }
            } catch (error) {
                if (report.length < 200) report.push({ id: entry.id, name: entry.name || entry.directory, error: String(error?.message || error) });
            }
            if (onProgress) onProgress({ done: step, total: index.characters.length, name: entry.name || entry.directory });
            if (pause && step % 20 === 0) await pause();
        }
        if (changed) atomicWriteJson(indexPath, { schemaVersion: 1, updatedAt: Date.now(), characters: index.characters });
        dropAssetLookup();
        mentions.sort((a, b) => b.count - a.count);
        return { totals, missing: report, mentions };
    }

    // Archived bots that use images but have no archive names for them yet (for
    // example right after a backup was restored). "다시 확인" gives them their names.
    function unprotectedCount(entries = reconcileIndex().characters) {
        let count = 0;
        for (const entry of entries) {
            // Entries written before `protectedAssets` existed: every picture that was found is assumed to have a name.
            const expected = entry.protectedAssets !== undefined ? entry.protectedAssets : (entry.assetCount || 0) - (entry.missingAssets || 0);
            if (expected > 0 && !fs.existsSync(assetLinks(entry.id))) count += 1;
        }
        return count;
    }

    // The kept copy of an archived bot's cover image, if it has one.
    // An archived bot's card file (for comparing contents; read only).
    function archivedCardFile(entry) {
        return path.join(inside(archivedCharacters, path.join(archivedCharacters, String(entry?.directory || ''))), 'metadata.json');
    }

    // `known`: the bot's line in the archive's list, when the caller has it (going over every bot, the list is read once, not once per bot).
    function archivedCoverPath(id, known = null) {
        const entry = known || loadIndex().characters.find(item => item.id === id);
        if (!entry?.image) return null;
        const file = path.join(assetLinks(id), entry.image);
        return fs.existsSync(file) ? file : null;
    }

    // 방금 불러온 봇: 폴더는 앱으로 돌아갔지만, 서버가 목록을 다시 읽기 전까지 앱은 그 봇을 모른다. 그 사이의 그림 정리가
    // 그 봇의 그림을 "안 쓰는 그림"으로 보지 않도록, 그림 목록(references)을 그때까지 남겨 둔다. 파일로 남으므로 그 사이에
    // 서버가 다시 켜져도 지켜진다. 서버가 다시 읽은 뒤 archive-routes가 releaseRestored로 치운다.
    function restoredNotRead(listed = new Set(reconcileIndex().characters.concat(reconcileTrash().characters).map(entry => entry.id))) {
        let names = [];
        try { names = fs.readdirSync(referencesRoot); } catch { return []; } // nothing archived yet
        return names.filter(name => name.endsWith('.json')).map(name => name.slice(0, -'.json'.length)).filter(id => validId(id) && !listed.has(id)).sort();
    }
    // Before a bot goes back: its picture list has to be there (one that is missing or damaged is read again from the bot's files).
    // It never stands in the way of the restore itself.
    function keepPictureList({ id, from, folderName }) {
        const file = path.join(referencesRoot, `${id}.json`);
        try { if (Array.isArray(readJson(file)?.assets)) return; } catch { /* damaged: written again */ }
        try { atomicWriteJson(file, { schemaVersion: 1, assets: summarize(from, folderName).assets }); }
        catch (error) { logger?.warn?.(`[Bangju archive] The picture list of ${folderName} could not be made again`, error?.message || error); }
    }
    function releaseRestored() {
        // A folder that cannot be read is in no list, and its picture list would look like a restored bot's: then none is let go.
        if (archivedFolders().length !== reconcileIndex().characters.length || trashedFolders().length !== reconcileTrash().characters.length) return 0;
        const ids = restoredNotRead();
        for (const id of ids) fs.rmSync(path.join(referencesRoot, `${id}.json`), { force: true });
        return ids.length;
    }

    // Asset file names that archived bots still need. The app's image cleanups leave these out
    // (lines in server.cjs), so archived bots keep their images in the app's own store and in
    // its backups. Read once per change of the archive.
    let referenced = null;
    let referencedTimer = null;
    function referencedAssets() {
        const index = reconcileIndex();
        // 휴지통에 있는 봇의 그림도 지킨다(되살리면 그림까지 돌아와야 한다). 완전히 지울 때 풀린다.
        const trash = reconcileTrash();
        const listed = index.characters.concat(trash.characters);
        const restored = restoredNotRead(new Set(listed.map(entry => entry.id)));
        const stamp = `${index.updatedAt}:${index.characters.length}:${trash.updatedAt}:${trash.characters.length}:${restored.join()}`;
        if (referenced?.stamp === stamp) return referenced.names;
        const names = new Set();
        for (const entry of listed.concat(restored.map(id => ({ id })))) {
            const references = readJson(path.join(referencesRoot, `${entry.id}.json`));
            // A bot whose list is unreadable would lose its protection silently: refuse instead.
            if (!Array.isArray(references?.assets)) throw new Error(`Archive image list is missing for ${entry.name || entry.id}`);
            for (const name of references.assets) names.add(name);
        }
        referenced = { stamp, names };
        // The list can be large (one name per image); let it go when nobody asks for a while.
        clearTimeout(referencedTimer);
        referencedTimer = setTimeout(() => { referenced = null; }, 5 * 60 * 1000);
        referencedTimer.unref?.();
        return names;
    }
    // For displays that only count: never fails.
    function referencedAssetsOrEmpty() {
        try { return referencedAssets(); } catch { return new Set(); }
    }
    // Of the pictures the app is about to delete, those no archived bot needs.
    // When that cannot be told, none may go: a picture kept too long can still be cleaned up later, a deleted one cannot come back.
    function unneededAssets(names) {
        let needed;
        try { needed = referencedAssets(); }
        catch (error) {
            logger?.warn?.('[Bangju archive] The picture lists could not be read; no picture is deleted', error?.message || error);
            return [];
        }
        return names.filter(name => !needed.has(name));
    }

    // --- 보관된 봇 고치기: 태그, 그리고 불러올 때 들어갈 폴더 ---
    // 태그는 보관된 봇 자신의 파일(metadata.json)에 있다. 앱이 그 파일을 쓸 때와 같은 방법으로 쓴다
    // (file-store: 임시 파일에 써서 확인한 뒤 바꿔 끼우고, 검사값(.sha256)을 새로 적고, 직전 내용은 .bak으로 남긴다).
    // 목록(index.json)의 태그는 보여 주기용 사본이라 같이 고친다. 봇의 다른 파일(채팅, 그림)은 건드리지 않는다.
    // 들어갈 폴더는 목록에만 적혀 있는 값(order)이라 목록만 고친다.
    function cardRelative(entry) {
        inside(archivedCharacters, path.join(archivedCharacters, entry.directory));
        return path.join(STORE_DIRECTORY, 'characters', entry.directory, 'metadata.json');
    }
    function readCard(entry) {
        let card;
        try { card = fileStore.readVerifiedJson(root, cardRelative(entry)); }
        catch (error) {
            // Refused rather than repaired: a file that differs from its checksum was changed outside the app.
            if (error?.checksumMismatch) throw new Error('Card file does not match its checksum');
            if (error?.code === 'ENOENT') throw new Error('Archived folder not found');
            throw error;
        }
        if (!card || typeof card !== 'object' || Array.isArray(card)) throw new Error('Card file is not readable');
        return card;
    }
    function writeCard(entry, card) {
        const written = fileStore.atomicWriteJson(root, cardRelative(entry), card);
        entry.tags = listFacts(card).tags;
        entry.cardBytes = written.bytes;
    }
    const namedEntries = ids => {
        if (!Array.isArray(ids) || !ids.length || ids.some(id => !validId(id))) throw new Error('Invalid bot ID');
        return [...new Set(ids)];
    };

    // The list facts (tags, card size) of the named bots, read again from their files.
    function repairFacts(ids) {
        const index = reconcileIndex();
        const byId = new Map(index.characters.map(entry => [entry.id, entry]));
        let repaired = 0;
        for (const id of ids) {
            const entry = byId.get(id);
            if (!entry) continue;
            try {
                const file = path.join(archivedCharacters, entry.directory, 'metadata.json');
                const facts = listFacts(JSON.parse(fs.readFileSync(file, 'utf8')));
                const cardBytes = fs.statSync(file).size;
                if (JSON.stringify(entry.tags || []) !== JSON.stringify(facts.tags) || entry.cardBytes !== cardBytes) {
                    entry.tags = facts.tags;
                    entry.cardBytes = cardBytes;
                    repaired += 1;
                }
            } catch { /* unreadable: left as listed */ }
        }
        if (repaired) atomicWriteJson(indexPath, { schemaVersion: 1, updatedAt: Date.now(), characters: index.characters });
        return repaired;
    }

    // Runs `change(card, entry) -> { changed, before, after }` on each named bot's card and keeps the list in step.
    // One bot at a time; a bot whose card cannot be read or written is reported and the rest go on.
    async function editCards(ids, change, pause) {
        const unique = namedEntries(ids);
        const index = reconcileIndex();
        const characters = index.characters;
        const byId = new Map(characters.map(entry => [entry.id, entry]));
        const saveIndex = () => atomicWriteJson(indexPath, { schemaVersion: 1, updatedAt: Date.now(), characters });
        const edited = [];
        const failed = [];
        let unchanged = 0;
        atomicWriteJson(editJournalPath, { schemaVersion: 1, startedAt: Date.now(), ids: unique });
        let step = 0;
        let unsaved = 0;
        for (const id of unique) {
            step += 1;
            const entry = byId.get(id);
            try {
                if (!entry) throw new Error('Bot is not in the archive');
                const card = readCard(entry);
                const result = change(card, entry);
                if (!result.changed) unchanged += 1;
                else {
                    writeCard(entry, card);
                    unsaved += 1;
                    edited.push({ id, name: entry.name || entry.directory, before: result.before, after: result.after });
                }
            } catch (error) {
                failed.push({ id, name: entry?.name || '', error: String(error?.message || error) });
            }
            if (unsaved >= 25 && step < unique.length) { saveIndex(); unsaved = 0; }
            if (pause && step < unique.length) await pause();
        }
        if (unsaved) saveIndex();
        fs.rmSync(editJournalPath, { force: true });
        return { edited, unchanged, failed };
    }

    // Adds tags to, or removes them from, the named archived bots. Bots that already are as wanted are left untouched.
    function editTags({ ids, mode, tags, pause }) {
        if (mode !== 'add' && mode !== 'remove') throw new Error('mode must be add or remove');
        const wanted = tagEdit.requestedTags(tags);
        return editCards(ids, card => tagEdit.editCard(card, mode, wanted), pause);
    }

    // Puts back what a tag edit replaced, in the bots that still are as that edit left them.
    // `edited`: what editTags returned ([{ id, before, after }]). `unchanged` then counts the bots edited again since.
    async function undoTags({ edited, pause }) {
        const byId = new Map((Array.isArray(edited) ? edited : []).filter(item => validId(item?.id)).map(item => [item.id, item]));
        // A bot restored since then is no longer here: it is left alone, like one that was edited again.
        const archivedNow = new Set(reconcileIndex().characters.map(entry => entry.id));
        const here = [...byId.keys()].filter(id => archivedNow.has(id));
        const gone = byId.size - here.length;
        if (!here.length) return { edited: [], unchanged: gone, failed: [] };
        const result = await editCards(here, (card, entry) => {
            const item = byId.get(entry.id);
            if (!tagEdit.sameState(tagEdit.tagState(card), item.after)) return { changed: false };
            tagEdit.putTagState(card, item.before);
            return { changed: true, before: item.after, after: item.before };
        }, pause);
        return { ...result, unchanged: result.unchanged + gone };
    }

    // Writes the makers (community id, Realm id) of the named archived bots, or moves a tag into one of the two.
    // `change`: what makers.requested() returned. Bots that already are as wanted are left untouched.
    // kept counts the bots that carry the tag but already have another value there (not overwritten).
    async function editMakers({ ids, change, pause }) {
        let kept = 0;
        const result = await editCards(ids, (card, entry) => {
            const outcome = makersEdit.editCard(card, change, entry.id);
            if (outcome.kept) kept += 1;
            return outcome;
        }, pause);
        return { ...result, kept };
    }

    // Puts back what a makers edit replaced, in the bots that still are as that edit left them.
    async function undoMakers({ edited, pause }) {
        const byId = new Map((Array.isArray(edited) ? edited : []).filter(item => validId(item?.id)).map(item => [item.id, item]));
        const archivedNow = new Set(reconcileIndex().characters.map(entry => entry.id));
        const here = [...byId.keys()].filter(id => archivedNow.has(id));
        const gone = byId.size - here.length;
        if (!here.length) return { edited: [], unchanged: gone, failed: [] };
        const result = await editCards(here, (card, entry) => {
            const item = byId.get(entry.id);
            if (!makersEdit.sameState(makersEdit.state(card), item.after)) return { changed: false };
            makersEdit.putState(card, item.before);
            return { changed: true, before: item.after, after: item.before };
        }, pause);
        return { ...result, unchanged: result.unchanged + gone };
    }

    // Every tag of the named archived bots, from their own files (the list keeps only the first few).
    function fullTags(ids) {
        const byId = new Map(reconcileIndex().characters.map(entry => [entry.id, entry]));
        const tags = {};
        for (const id of namedEntries(ids)) {
            const entry = byId.get(id);
            if (!entry) continue;
            try {
                const card = JSON.parse(fs.readFileSync(path.join(archivedCharacters, entry.directory, 'metadata.json'), 'utf8'));
                tags[id] = Array.isArray(card?.tags) ? card.tags.filter(tag => typeof tag === 'string' && tagEdit.clean(tag)).map(tagEdit.clean) : [];
            } catch { /* left out: the page falls back to what the list shows */ }
        }
        return tags;
    }

    // Where the named bots go when they are restored: `order` is { folderId, folderName, index, chosen: true },
    // or { index, chosen: true } for outside folders. A bot already remembered in that folder keeps its old place.
    function setOrder({ ids, order }) {
        const unique = namedEntries(ids);
        const wanted = typeof order?.folderId === 'string' ? order.folderId : '';
        const index = reconcileIndex();
        const byId = new Map(index.characters.map(entry => [entry.id, entry]));
        const edited = [];
        const failed = [];
        let unchanged = 0;
        for (const id of unique) {
            const entry = byId.get(id);
            if (!entry) { failed.push({ id, name: '', error: 'Bot is not in the archive' }); continue; }
            // Already there: remembered in that folder, or (no place remembered at all) outside folders, which is where it would go anyway.
            if ((entry.order?.folderId || '') === wanted && (entry.order || !wanted)) { unchanged += 1; continue; }
            const before = entry.order ?? null;
            entry.order = { ...order };
            edited.push({ id, name: entry.name || entry.directory, before, after: entry.order });
        }
        if (edited.length) atomicWriteJson(indexPath, { schemaVersion: 1, updatedAt: Date.now(), characters: index.characters });
        return { edited, unchanged, failed };
    }

    // Puts back the remembered place a setOrder replaced, in the bots that still are as it left them.
    function undoOrder({ edited }) {
        const index = reconcileIndex();
        const byId = new Map(index.characters.map(entry => [entry.id, entry]));
        const restored = [];
        let unchanged = 0;
        for (const item of Array.isArray(edited) ? edited : []) {
            const entry = validId(item?.id) ? byId.get(item.id) : null;
            if (!entry || JSON.stringify(entry.order ?? null) !== JSON.stringify(item.after ?? null)) { unchanged += 1; continue; }
            if (item.before) entry.order = item.before; else delete entry.order;
            restored.push({ id: entry.id, name: entry.name || entry.directory, before: item.after, after: item.before ?? null });
        }
        if (restored.length) atomicWriteJson(indexPath, { schemaVersion: 1, updatedAt: Date.now(), characters: index.characters });
        return { edited: restored, unchanged, failed: [] };
    }

    // --- 보관함에서 만든 폴더 ---
    // 앱의 폴더 목록은 앱이 들고 있는 자료라서 여기서는 건드리지 않는다. 보관함에서 만든 폴더는 보관함 쪽에만
    // 적어 둔다(folders.json, 백업에 들어간다). 그 폴더로 정해 둔 봇을 처음 불러올 때 앱에 같은 id와 이름의
    // 폴더가 생기고(archive-routes의 restoreFolders), 그 뒤로는 앱의 폴더다(여기 기록은 지운다).
    const foldersPath = path.join(storeRoot, 'folders.json');
    function madeFolders() {
        const stored = readJson(foldersPath);
        return Array.isArray(stored?.folders)
            ? stored.folders.filter(folder => folder && typeof folder.id === 'string' && folder.id && typeof folder.name === 'string')
            : [];
    }
    function saveMadeFolders(folders) {
        fs.mkdirSync(storeRoot, { recursive: true });
        atomicWriteJson(foldersPath, { schemaVersion: 1, updatedAt: Date.now(), folders });
    }
    // The name as it will be kept. `taken`: the names of the app's own folders. The same rule as the app: not empty, not in use.
    function usableFolderName(name, taken, exceptId = '') {
        const trimmed = typeof name === 'string' ? name.trim() : '';
        if (!trimmed) throw new Error('Folder name is empty');
        if (trimmed.length > FOLDER_NAME_LIMIT) throw new Error('Folder name is too long');
        if (taken.has(trimmed) || madeFolders().some(folder => folder.name === trimmed && folder.id !== exceptId)) throw new Error('A folder with this name already exists');
        return trimmed;
    }
    function createFolder({ name, taken }) {
        const folder = { id: crypto.randomUUID(), name: usableFolderName(name, taken), createdAt: Date.now() };
        saveMadeFolders([...madeFolders(), folder]);
        return folder;
    }
    function renameFolder({ id, name, taken }) {
        const folders = madeFolders();
        const folder = folders.find(item => item.id === id);
        if (!folder) throw new Error('Folder not found');
        const next = usableFolderName(name, taken, id);
        if (next === folder.name) return { folder, bots: 0 };
        folder.name = next;
        saveMadeFolders(folders);
        // The bots remembered in it carry the name too (shown when the folder is not known any more).
        const index = reconcileIndex();
        let bots = 0;
        for (const entry of index.characters) {
            if (entry.order?.folderId === id) { entry.order = { ...entry.order, folderName: next }; bots += 1; }
        }
        if (bots) atomicWriteJson(indexPath, { schemaVersion: 1, updatedAt: Date.now(), characters: index.characters });
        return { folder, bots };
    }
    // Removes a folder made here. The bots remembered in it will come back outside folders.
    function deleteFolder({ id }) {
        const folders = madeFolders();
        const folder = folders.find(item => item.id === id);
        if (!folder) throw new Error('Folder not found');
        const index = reconcileIndex();
        let bots = 0;
        for (const entry of index.characters) {
            if (entry.order?.folderId === id) { entry.order = { index: END_OF_LIST, chosen: true }; bots += 1; }
        }
        if (bots) atomicWriteJson(indexPath, { schemaVersion: 1, updatedAt: Date.now(), characters: index.characters });
        saveMadeFolders(folders.filter(item => item.id !== id));
        return { folder, bots };
    }
    // A folder of the app was deleted from the archive page: the kept bots that would come back into it
    // come back outside folders instead (otherwise they would go on remembering a folder that is gone).
    function clearFolder({ id }) {
        const index = reconcileIndex();
        let bots = 0;
        for (const entry of index.characters) {
            if (entry.order?.folderId === id) { entry.order = { index: END_OF_LIST, chosen: true }; bots += 1; }
        }
        if (bots) atomicWriteJson(indexPath, { schemaVersion: 1, updatedAt: Date.now(), characters: index.characters });
        return bots;
    }
    // The app has these folders now: they are its own from here on.
    function forgetFolders(ids) {
        const drop = new Set(ids);
        const folders = madeFolders();
        const kept = folders.filter(folder => !drop.has(folder.id));
        if (kept.length !== folders.length) saveMadeFolders(kept);
    }

    // --- 휴지통: 보관된 봇 지우기 ---
    // 지운 봇은 바로 없어지지 않는다. 봇 폴더를 보관함 안의 휴지통(trash/characters)으로 옮기고, 목록에서 휴지통 목록으로 옮긴다.
    // 봇의 파일은 한 글자도 바꾸지 않고, 그림 보호 목록(references)도 그대로 둔다: 되살리면 채팅과 그림까지 그대로 돌아온다.
    // "완전히 지우기"에서만 봇 폴더와 그림 보호 목록과 그림 이름표를 지운다(그 봇만 쓰던 그림은 그 뒤 앱의 안 쓰는 그림 정리에서 지워질 수 있다).
    const trashRoot = path.join(storeRoot, 'trash');
    const trashCharacters = path.join(trashRoot, 'characters');
    const trashIndexPath = path.join(trashRoot, 'index.json');
    const saveTrash = characters => {
        fs.mkdirSync(trashRoot, { recursive: true });
        atomicWriteJson(trashIndexPath, { schemaVersion: 1, updatedAt: Date.now(), characters });
    };
    function trashedFolders() {
        try { return fs.readdirSync(trashCharacters, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name); } catch { return []; } // no trash yet
    }
    // The trash list, made to match the folders that are really there (like reconcileIndex does for the archive):
    // an entry without its folder is dropped, and a folder without an entry (a stop between the two steps) is listed again.
    function reconcileTrash() {
        const stored = readJson(trashIndexPath);
        const listed = Array.isArray(stored?.characters) ? stored.characters.filter(entry => validId(entry?.id) && typeof entry.directory === 'string') : [];
        const folders = trashedFolders();
        const present = new Set(folders);
        const kept = listed.filter(entry => present.has(entry.directory));
        const known = new Set(kept.map(entry => entry.directory));
        let changed = kept.length !== listed.length;
        for (const folderName of folders) {
            if (known.has(folderName)) continue;
            let details;
            try { details = summarize(path.join(trashCharacters, folderName), folderName); } catch { continue; }
            const id = toStableId && details.summary.chaId ? toStableId(details.summary.chaId) : folderName;
            kept.push({ id, ...details.summary, archivedAt: Date.now(), deletedAt: Date.now() });
            // its picture list is normally still there; written only when it is not
            const references = path.join(referencesRoot, `${id}.json`);
            if (!fs.existsSync(references)) atomicWriteJson(references, { schemaVersion: 1, assets: details.assets });
            changed = true;
        }
        const updatedAt = changed ? Date.now() : (stored?.updatedAt || 0);
        if (changed) { fs.mkdirSync(trashRoot, { recursive: true }); atomicWriteJson(trashIndexPath, { schemaVersion: 1, updatedAt, characters: kept }); }
        return { updatedAt, characters: kept };
    }
    const listTrash = () => reconcileTrash().characters;

    // Moves bots between the archive and its trash. `toTrash`: true = delete (into the trash), false = bring back.
    function moveTrash(ids, toTrash) {
        const unique = namedEntries(ids);
        const index = reconcileIndex();
        const archived = index.characters;
        const trash = reconcileTrash().characters;
        const [from, to] = toTrash ? [archived, trash] : [trash, archived];
        const [fromRoot, toRoot] = toTrash ? [archivedCharacters, trashCharacters] : [trashCharacters, archivedCharacters];
        const moved = [];
        const failed = [];
        fs.mkdirSync(toRoot, { recursive: true });
        const save = () => {
            // the list the bot arrives in first: a stop between the two leaves it listed twice for a moment, never unlisted
            if (toTrash) { saveTrash(trash); atomicWriteJson(indexPath, { schemaVersion: 1, updatedAt: Date.now(), characters: archived }); }
            else { atomicWriteJson(indexPath, { schemaVersion: 1, updatedAt: Date.now(), characters: archived }); saveTrash(trash); }
        };
        let unsaved = 0;
        for (const id of unique) {
            const at = from.findIndex(entry => entry.id === id);
            const entry = from[at];
            try {
                if (!entry) throw new Error(toTrash ? 'Bot is not in the archive' : 'Bot is not in the trash');
                const source = inside(fromRoot, path.join(fromRoot, entry.directory));
                const target = inside(toRoot, path.join(toRoot, entry.directory));
                if (fs.existsSync(target)) throw new Error(toTrash ? 'A bot with the same folder is already in the trash' : 'A bot with the same folder is already in the archive');
                if (!toTrash && to.some(other => other.id === id)) throw new Error('A bot with the same folder is already in the archive');
                fs.renameSync(source, target);
                from.splice(at, 1);
                if (toTrash) to.push({ ...entry, deletedAt: Date.now() });
                else { const { deletedAt: _deletedAt, ...back } = entry; to.push(back); }
                moved.push({ id, name: entry.name || entry.directory });
                unsaved += 1;
                if (unsaved >= 25) { save(); unsaved = 0; }
            } catch (error) {
                failed.push({ id, name: entry?.name || '', error: String(error?.message || error) });
            }
        }
        if (unsaved) save();
        return { moved, failed };
    }
    const trashBots = ({ ids }) => moveTrash(ids, true);
    const untrashBots = ({ ids }) => moveTrash(ids, false);

    // Deletes bots in the trash for good: their folder (card, chats, the pictures kept in it) and their picture list.
    // `ids` omitted = everything in the trash. This cannot be undone.
    function purgeTrash({ ids } = {}) {
        const trash = reconcileTrash().characters;
        const wanted = ids === undefined ? trash.map(entry => entry.id) : namedEntries(ids);
        const purged = [];
        const failed = [];
        let bytes = 0;
        for (const id of wanted) {
            const at = trash.findIndex(entry => entry.id === id);
            const entry = trash[at];
            try {
                if (!entry) throw new Error('Bot is not in the trash');
                const folder = inside(trashCharacters, path.join(trashCharacters, entry.directory));
                fs.rmSync(folder, { recursive: true, force: true });
                // Only now is its picture list let go, and only if no other listed bot shares the id.
                const shared = reconcileIndex().characters.some(other => other.id === id);
                if (!shared) fs.rmSync(path.join(referencesRoot, `${id}.json`), { force: true });
                trash.splice(at, 1);
                saveTrash(trash);
                // And the archive's own names for its pictures. One the app's store no longer has is put back there first: whether
                // anything else uses it is for the app's cleanup to say. (When this fails, the next start does the same.)
                if (!shared) { try { returnAssets(id); } catch { /* left for the next start */ } }
                bytes += entry.cardBytes || 0;
                purged.push({ id, name: entry.name || entry.directory });
            } catch (error) {
                failed.push({ id, name: entry?.name || '', error: String(error?.message || error) });
            }
        }
        referenced = null;
        return { purged, failed, cardBytes: bytes };
    }

    return {
        archiveRoot, storeRoot, listArchived, listFacts, archivedCoverPath, archivedCardFile, unprotectedCount, move, recover, recheck,
        pendingBatch, clearPendingBatch, referencedAssets, referencedAssetsOrEmpty, unneededAssets, restoredNotRead, releaseRestored,
        editTags, undoTags, fullTags, setOrder, undoOrder,
        madeFolders, createFolder, renameFolder, deleteFolder, forgetFolders, clearFolder,
        editMakers, undoMakers,
        listTrash, trashBots, untrashBots, purgeTrash,
    };
}

module.exports = { ARCHIVE_DIRECTORY, STORE_DIRECTORY, END_OF_LIST, FOLDER_NAME_LIMIT, createBangjuArchive };
