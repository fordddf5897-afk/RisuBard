'use strict';
// 방주: 플러그인 보관함(나중에 모듈도).
// 앱에서 뺀 플러그인의 기록을 그대로(코드, 설정값, 켜짐 여부까지) 파일 하나로 둔다. 다시 불러오면 그 기록이 그대로 앱에 들어간다.
// 적는 곳은 자료 폴더의 bangju/addons/plugins/ 한 곳뿐이고, 앱의 자료(database, 봇, 에셋)에는 손대지 않는다:
// 앱에서 빼고 다시 넣는 일은 앱(브라우저)이 앱의 방식으로 한다. 이 파일은 "맡아 두는 곳"만 맡는다.
//   <이름의 sha256 앞 32자>.json = { version: 1, kind: 'plugins', name, archivedAt, folder: { id, name } | null, record: <플러그인 기록 그대로> }
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const VERSION = 1;
const KINDS = new Set(['plugins']);
const MAX_RECORD_BYTES = 32 * 1024 * 1024;
const MAX_NAME = 300;

class AddonArchiveError extends Error {
    constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}
const keyOf = name => crypto.createHash('sha256').update(String(name), 'utf8').digest('hex').slice(0, 32);
const validKey = key => typeof key === 'string' && /^[0-9a-f]{32}$/.test(key);

function createAddonArchive({ directory, logger = console }) {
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
    const summary = (key, kept, bytes) => ({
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
            if (!/^[0-9a-f]{32}\.json$/.test(name)) continue;
            const key = name.slice(0, 32);
            try { const { kept, bytes } = readFile(path.join(folder, name)); items.push(summary(key, kept, bytes)); }
            catch (error) { broken.push(key); logger.warn?.(`[Bangju addons] ${kind}/${name} cannot be read`, error?.message || error); }
        }
        items.sort((a, b) => b.archivedAt - a.archivedAt || a.name.localeCompare(b.name));
        return { items, broken };
    }

    /**
     * Keeps one item. Refuses to write over an item of the same name (the caller asks the user first, then passes replace).
     * The file is written whole and then given its name, so a half-written file never stands in for the item.
     */
    function keep(kind, { name, record, folder = null, replace = false }, now = Date.now()) {
        if (typeof name !== 'string' || !name || name.length > MAX_NAME || /[\u0000-\u001f]/.test(name)) throw new AddonArchiveError('BANGJU_ADDON_NAME', 'Invalid name');
        if (!record || typeof record !== 'object' || Array.isArray(record)) throw new AddonArchiveError('BANGJU_ADDON_RECORD', 'The record must be an object');
        if (record.name !== name) throw new AddonArchiveError('BANGJU_ADDON_RECORD', 'The record is not the item named');
        if (kind === 'plugins' && typeof record.script !== 'string') throw new AddonArchiveError('BANGJU_ADDON_RECORD', 'A plugin record has its script');
        const kept = {
            version: VERSION, kind, name, archivedAt: now,
            folder: folder && typeof folder === 'object' && typeof folder.id === 'string' && typeof folder.name === 'string' ? { id: folder.id.slice(0, 200), name: folder.name.slice(0, 200) } : null,
            record,
        };
        const text = JSON.stringify(kept);
        const bytes = Buffer.byteLength(text, 'utf8');
        if (bytes > MAX_RECORD_BYTES) throw new AddonArchiveError('BANGJU_ADDON_TOO_BIG', 'The record is too big', 413);
        const key = keyOf(name);
        const file = fileOf(kind, key);
        if (!replace && fs.existsSync(file)) throw new AddonArchiveError('BANGJU_ADDON_EXISTS', 'An item of this name is kept already', 409);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const temporary = `${file}.${process.pid}.${now}.tmp`;
        try {
            fs.writeFileSync(temporary, text);
            fs.renameSync(temporary, file);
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

module.exports = { createAddonArchive, AddonArchiveError, keyOf, MAX_RECORD_BYTES };
