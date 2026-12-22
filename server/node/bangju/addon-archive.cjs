'use strict';
// 방주: 플러그인과 모듈의 보관함.
// 앱에서 뺀 기록을 그대로(플러그인: 코드, 설정값, 켜짐 여부 / 모듈: 로어북, 정규식, 트리거, 그림 이름표까지) 파일 하나로 둔다.
// 다시 불러오면 그 기록이 그대로 앱에 들어간다.
// 적는 곳은 자료 폴더의 risubard/bangju-archive/addons/<종류>/ 뿐이고, 앱의 자료(database, 봇, 에셋)에는 손대지 않는다:
// (보관된 봇과 같은 폴더 안이다. 앱의 전체 백업은 정해진 폴더만 담는데 risubard/는 그 안에 있다. g37까지는 백업에
//  담기지 않는 bangju/addons/에 두었다: 서버를 켤 때 거기 남은 것을 옮겨 온다 — 아래 moveIn.)
// 앱에서 빼고 다시 넣는 일은 앱(브라우저)이 앱의 방식으로 한다. 이 파일은 "맡아 두는 곳"만 맡는다.
//   종류 plugins          앱에서 뺀 플러그인. 이름으로 가린다.
//   종류 modules          속을 맡긴 모듈(앱에는 껍데기가 남는다). 고유 번호(id)로 가린다: 이름이 같은 모듈이 둘일 수 있다.
//   종류 plugin-previous  업데이트하기 바로 전의 플러그인 하나(이름마다 한 자리. 다음 업데이트 때 덮는다).
//   종류 plugin-stored    보관한 플러그인이 앱에 저장해 두었던 자료(pluginCustomStorage 가운데 그 플러그인이 주인으로 기록된 것). 플러그인 이름으로 가린다.
//                         기록의 모양: { name, stored: { 열쇠: 값 }, owners: { 열쇠: { plugin, updatedAt } } }
//   <가리는 값의 sha256 앞 32자>.json = { version: 1, kind, name, archivedAt, folder: { id, name } | null, record: <기록 그대로> }
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const VERSION = 1;
const KINDS = new Set(['plugins', 'modules', 'plugin-previous', 'plugin-stored']);
const MAX_ID = 300;
const MAX_RECORD_BYTES = 32 * 1024 * 1024;
const MAX_STORED_BYTES = 80 * 1024 * 1024;   // 플러그인이 저장한 자료는 수십 MB인 것이 있다(요청 하나의 한도 100MB 안쪽)
const MAX_NAME = 300;

class AddonArchiveError extends Error {
    constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}
const FILE = /^[0-9a-f]{32}\.json$/;
const keyOf = name => crypto.createHash('sha256').update(String(name), 'utf8').digest('hex').slice(0, 32);
const count = value => (Array.isArray(value) ? value.length : 0);
const validKey = key => typeof key === 'string' && /^[0-9a-f]{32}$/.test(key);

function fsyncDirectory(directory) {
    try {
        const descriptor = fs.openSync(directory, 'r');
        try { fs.fsyncSync(descriptor); } finally { fs.closeSync(descriptor); }
    } catch { /* Directory fsync is unavailable on some platforms. */ }
}

/** `olderDirectory`: where earlier versions kept the items. What is still there is moved to `directory` once, here. */
function createAddonArchive({ directory, olderDirectory = '', logger = console }) {
    const folderOf = kind => {
        if (!KINDS.has(kind)) throw new AddonArchiveError('BANGJU_ADDON_KIND', 'Unknown kind');
        return path.join(directory, kind);
    };
    const fileOf = (kind, key) => {
        if (!validKey(key)) throw new AddonArchiveError('BANGJU_ADDON_KEY', 'Invalid key');
        return path.join(folderOf(kind), `${key}.json`);
    };
    function readFile(file) {
        const text = fs.readFileSync(file, 'utf8');
        const kept = JSON.parse(text);
        if (!kept || kept.version !== VERSION || !kept.record || typeof kept.record !== 'object') throw new Error('not an archived item');
        return { kept, bytes: Buffer.byteLength(text, 'utf8') };
    }
    // Items an earlier version kept outside the app's backup. Each is one rename on the same disk, so an item is always in
    // exactly one of the two places. The same item in both (the user went back to an earlier version for a while and kept it
    // again there) is not decided silently: the later one is used, the other one stays beside the old place under `-aside`.
    function moveIn() {
        const outcome = { moved: 0, aside: 0, left: 0 };
        if (!olderDirectory) return outcome;
        for (const kind of KINDS) {
            const from = path.join(olderDirectory, kind);
            let names = [];
            try { names = fs.readdirSync(from).filter(name => FILE.test(name)); } catch { continue; }
            if (!names.length) { try { fs.rmdirSync(from); } catch { /* holds something else */ } continue; }
            const to = folderOf(kind);
            fs.mkdirSync(to, { recursive: true });
            for (const name of names) {
                const older = path.join(from, name);
                const here = path.join(to, name);
                try {
                    if (!fs.existsSync(here)) { fs.renameSync(older, here); outcome.moved += 1; continue; }
                    if (fs.readFileSync(older).equals(fs.readFileSync(here))) { fs.rmSync(older); outcome.moved += 1; continue; }
                    const at = file => { try { return Number(readFile(file).kept.archivedAt) || 0; } catch { return -1; } };
                    const aside = path.join(`${olderDirectory}-aside`, kind);
                    fs.mkdirSync(aside, { recursive: true });
                    const spare = path.join(aside, `${name.slice(0, 32)}-${Date.now()}.json`);
                    if (at(older) > at(here)) { fs.renameSync(here, spare); fs.renameSync(older, here); }
                    else fs.renameSync(older, spare);
                    outcome.aside += 1;
                } catch (error) {
                    outcome.left += 1;
                    logger.warn?.(`[Bangju addons] ${kind}/${name} could not be moved to the new place`, error?.message || error);
                }
            }
            fsyncDirectory(to);
            try { fs.rmdirSync(from); } catch { /* holds something else */ }
        }
        try { fs.rmdirSync(olderDirectory); } catch { /* holds something else, or was never there */ }
        if (outcome.moved || outcome.aside || outcome.left) logger.info?.(`[Bangju addons] moved ${outcome.moved} kept item(s) into the folder the app's backup carries (${outcome.aside} set aside, ${outcome.left} left)`);
        return outcome;
    }
    try { moveIn(); } catch (error) { logger.error?.('[Bangju addons] Moving the kept items failed', error); }

    const summary = (key, kept, bytes) => (kept.kind === 'plugin-stored' ? {
        key,
        name: String(kept.name || ''),
        archivedAt: Number(kept.archivedAt) || 0,
        bytes,
        count: kept.record.stored && typeof kept.record.stored === 'object' ? Object.keys(kept.record.stored).length : 0,
    } : kept.kind === 'modules' ? {
        key,
        id: String(kept.record.id || ''),
        name: String(kept.name || ''),
        archivedAt: Number(kept.archivedAt) || 0,
        bytes,
        lore: count(kept.record.lorebook),
        regex: count(kept.record.regex),
        trigger: count(kept.record.trigger),
        assets: count(kept.record.assets),
    } : {
        key,
        name: String(kept.name || ''),
        displayName: typeof kept.record.displayName === 'string' ? kept.record.displayName : '',
        versionOfPlugin: typeof kept.record.versionOfPlugin === 'string' ? kept.record.versionOfPlugin : '',
        api: kept.record.version ?? null,
        enabled: kept.record.enabled === true,
        archivedAt: Number(kept.archivedAt) || 0,
        folder: kept.folder && typeof kept.folder === 'object' && typeof kept.folder.name === 'string' ? kept.folder.name : '',
        bytes,
    });

    /** Every kept item of the kind, newest first. A file that cannot be read is named in `broken` and left alone. */
    function list(kind) {
        const folder = folderOf(kind);
        const items = []; const broken = [];
        let names = [];
        try { names = fs.readdirSync(folder); } catch (error) { if (error?.code !== 'ENOENT') throw error; }
        for (const name of names) {
            if (!FILE.test(name)) continue;
            const key = name.slice(0, 32);
            try { const { kept, bytes } = readFile(path.join(folder, name)); items.push(summary(key, kept, bytes)); }
            catch (error) { broken.push(key); logger.warn?.(`[Bangju addons] ${kind}/${name} cannot be read`, error?.message || error); }
        }
        items.sort((a, b) => b.archivedAt - a.archivedAt || a.name.localeCompare(b.name));
        return { items, broken };
    }

    /**
     * Keeps one item. Refuses to write over the same item (a plugin of the same name, a module of the same id) unless `replace` is given.
     * The file is written whole, pushed out to the disk, and then given its name, so a half-written file never stands in for the
     * item — also when the power goes out right after the app let go of its own copy.
     */
    function keep(kind, { name, record, folder = null, replace = false }, now = Date.now()) {
        folderOf(kind); // an unknown kind is refused before anything else is looked at
        const isModule = kind === 'modules';
        // a module may have no name at all; it is told apart by its id
        if (typeof name !== 'string' || (!name && !isModule) || name.length > MAX_NAME || /[\u0000-\u001f]/.test(name)) throw new AddonArchiveError('BANGJU_ADDON_NAME', 'Invalid name');
        if (!record || typeof record !== 'object' || Array.isArray(record)) throw new AddonArchiveError('BANGJU_ADDON_RECORD', 'The record must be an object');
        if (record.name !== name) throw new AddonArchiveError('BANGJU_ADDON_RECORD', 'The record is not the item named');
        const isStored = kind === 'plugin-stored';
        if (isStored && (!record.stored || typeof record.stored !== 'object' || Array.isArray(record.stored))) throw new AddonArchiveError('BANGJU_ADDON_RECORD', 'Stored data is an object of keys and values');
        if (!isModule && !isStored && typeof record.script !== 'string') throw new AddonArchiveError('BANGJU_ADDON_RECORD', 'A plugin record has its script');
        if (isModule && (typeof record.id !== 'string' || !record.id || record.id.length > MAX_ID)) throw new AddonArchiveError('BANGJU_ADDON_RECORD', 'A module record has its id');
        const kept = {
            version: VERSION, kind, name, archivedAt: now,
            folder: folder && typeof folder === 'object' && typeof folder.id === 'string' && typeof folder.name === 'string' ? { id: folder.id.slice(0, 200), name: folder.name.slice(0, 200) } : null,
            record,
        };
        const text = JSON.stringify(kept);
        const bytes = Buffer.byteLength(text, 'utf8');
        if (bytes > (isStored ? MAX_STORED_BYTES : MAX_RECORD_BYTES)) throw new AddonArchiveError('BANGJU_ADDON_TOO_BIG', 'The record is too big', 413);
        const key = keyOf(isModule ? record.id : name);
        const file = fileOf(kind, key);
        if (!replace && fs.existsSync(file)) throw new AddonArchiveError('BANGJU_ADDON_EXISTS', 'This item is kept already', 409);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const temporary = `${file}.${process.pid}.${now}.tmp`;
        try {
            const descriptor = fs.openSync(temporary, 'w');
            try { fs.writeFileSync(descriptor, text); fs.fsyncSync(descriptor); } finally { fs.closeSync(descriptor); }
            fs.renameSync(temporary, file);
            fsyncDirectory(path.dirname(file));
        } finally { try { fs.rmSync(temporary, { force: true }); } catch { /* it was renamed */ } }
        return summary(key, kept, bytes);
    }

    /** The whole kept item (with its record). */
    function read(kind, key) {
        const file = fileOf(kind, key);
        try { const { kept, bytes } = readFile(file); return { ...summary(key, kept, bytes), folderId: kept.folder?.id || '', record: kept.record }; }
        catch (error) {
            if (error?.code === 'ENOENT') throw new AddonArchiveError('BANGJU_ADDON_MISSING', 'No such kept item', 404);
            throw new AddonArchiveError('BANGJU_ADDON_BROKEN', 'The kept item cannot be read', 500);
        }
    }

    /** Takes a kept item out of the archive (after it went back into the app, or when the user throws it away). */
    function drop(kind, key) {
        const file = fileOf(kind, key);
        try { fs.rmSync(file); return { dropped: true }; }
        catch (error) {
            if (error?.code === 'ENOENT') throw new AddonArchiveError('BANGJU_ADDON_MISSING', 'No such kept item', 404);
            throw error;
        }
    }

    return { list, keep, read, drop };
}

module.exports = { createAddonArchive, AddonArchiveError, keyOf, MAX_RECORD_BYTES, MAX_STORED_BYTES };
