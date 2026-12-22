'use strict';
// 방주: 번역 이름.
// 봇의 이름은 그대로 두고, 화면에서 원래 이름과 같이 보여 줄 "번역 이름"을 따로 적어 둔다.
// 적는 곳은 봇 파일 밖이다. 봇 파일(카드, 로어북, 에셋)과 앱의 자료에는 손대지 않는다.
//   file  자료 폴더의 risubard/bangju-archive/names.json — 이것이 원본이다. 앱의 전체 백업에 들어간다(g38부터).
//   copy  자료 폴더의 bangju/names.json — g37까지 쓰던 자리. 같은 내용을 한 벌 더 적어 둔다(copy: true 표시).
//         · 예전 설치본으로 되돌려도 번역 이름이 그대로 보인다.
//         · g38 전에 만든 백업(번역 이름이 안 든 것)을 되돌려 원본 파일이 없어져도 여기서 읽는다.
//         표시가 없는 copy는 예전 설치본이 적은 것이다(처음 올렸을 때, 또는 되돌려 쓰다가 다시 올렸을 때). 그것이 가장 나중 것이므로 그것을 쓴다.
// 두 파일을 지우면 번역 이름만 사라진다.
//   { version: 1, names: { <봇 아이디>: <번역 이름> }, undo: { at, before: { <봇 아이디>: <그 전 값, 없었으면 ''> } } | null }
const fs = require('node:fs');
const path = require('node:path');

const MAX_NAME = 120;
const MAX_IDS = 5000;
const VERSION = 1;

/** A name as it is kept: one line, no spaces at the ends, not longer than 120 letters. */
function clean(value) {
    return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) : '';
}
const validId = id => typeof id === 'string' && id.length > 0 && id.length <= 200 && !/[\u0000-\u001f]/.test(id);

/** What was asked for, checked: { <id>: <name or ''> }. Throws (with a plain reason) when it is not a set of names. */
function requested(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('set must be { <bot id>: <name> }');
    const entries = Object.entries(value);
    if (!entries.length) throw new Error('Nothing to write');
    if (entries.length > MAX_IDS) throw new Error(`At most ${MAX_IDS} names at once`);
    const out = new Map();
    for (const [id, name] of entries) {
        if (!validId(id)) throw new Error('Invalid bot id');
        if (typeof name !== 'string') throw new Error('A name must be text');
        out.set(id, clean(name));
    }
    return out;
}

function createNames({ file, copy = '', logger = console } = {}) {
    let book = null;   // Map: id -> name
    let undo = null;   // { at, before: Map }
    let seen = '';     // the file as it was when `book` was read or written (a restored backup puts another one in its place)
    const stampOf = () => { try { const stat = fs.statSync(file); return `${stat.size}:${stat.mtimeMs}`; } catch { return ''; } };

    /** One of the two files, checked; null when it is not there or cannot be read. */
    function read(from) {
        if (!from) return null;
        let text;
        try { text = fs.readFileSync(from, 'utf8'); }
        catch (error) { if (error?.code !== 'ENOENT') logger.warn?.(`[Bangju names] could not read ${path.basename(from)}`, error?.message || error); return null; }
        try {
            const kept = JSON.parse(text);
            if (kept && kept.version === VERSION && kept.names && typeof kept.names === 'object') return kept;
            throw new Error('not a list of names');
        } catch (error) {
            // It would be written over by the next name: what is in it is put aside first.
            try { fs.copyFileSync(from, `${from}.broken`); } catch { /* told below either way */ }
            logger.warn?.(`[Bangju names] ${path.basename(from)} is damaged; put aside as ${path.basename(from)}.broken`, error?.message || error);
            return null;
        }
    }

    function load() {
        const stamp = stampOf();
        if (book && stamp === seen) return book;
        const kept = (stamp ? read(file) : null) || read(copy);
        book = new Map();
        undo = null;
        seen = stamp;
        if (kept) {
            for (const [id, name] of Object.entries(kept.names)) if (validId(id) && clean(name)) book.set(id, clean(name));
            if (kept.undo && typeof kept.undo === 'object' && kept.undo.before && typeof kept.undo.before === 'object') {
                const before = new Map();
                for (const [id, name] of Object.entries(kept.undo.before)) if (validId(id)) before.set(id, clean(name));
                if (before.size) undo = { at: Number(kept.undo.at) || 0, before };
            }
        }
        return book;
    }

    function writeWhole(target, value) {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        const temporary = `${target}.${process.pid}.tmp`;
        const descriptor = fs.openSync(temporary, 'w');
        try { fs.writeFileSync(descriptor, JSON.stringify(value)); fs.fsyncSync(descriptor); } finally { fs.closeSync(descriptor); }
        fs.renameSync(temporary, target);
    }

    function keep() {
        const value = {
            version: VERSION,
            names: Object.fromEntries(book),
            undo: undo ? { at: undo.at, before: Object.fromEntries(undo.before) } : null,
        };
        writeWhole(file, value);
        seen = stampOf();
        if (!copy) return;
        try { writeWhole(copy, { ...value, copy: true }); }
        catch (error) { logger.warn?.('[Bangju names] the second copy could not be written', error?.message || error); }
    }

    // Once, at the start: names an earlier version wrote (its file has no `copy` mark) are the latest there are.
    function takeOver() {
        const older = read(copy);
        if (!older || older.copy === true) return;
        const current = read(file);
        if (current) { try { fs.copyFileSync(file, `${file}.before`); } catch { /* the names are taken over either way */ } }
        writeWhole(file, { version: VERSION, names: older.names, undo: older.undo ?? null });
        writeWhole(copy, { ...older, copy: true });
        logger.info?.(`[Bangju names] ${Object.keys(older.names).length} translated name(s) are now in the folder the app's backup carries`);
    }
    try { if (copy) takeOver(); } catch (error) { logger.warn?.('[Bangju names] the names of an earlier version could not be taken over yet; they are read from the old place', error?.message || error); }

    const all = () => Object.fromEntries(load());
    const lastChange = () => { load(); return undo ? { at: undo.at, count: undo.before.size } : null; };

    /** Writes the names ('' takes a name away). Only what really changes is counted and can be taken back in one step. */
    function set(value, now = Date.now()) {
        const wanted = requested(value);
        const names = load();
        const before = new Map();
        for (const [id, name] of wanted) {
            const was = names.get(id) || '';
            if (was === name) continue;
            before.set(id, was);
            if (name) names.set(id, name); else names.delete(id);
        }
        if (before.size) {
            undo = { at: now, before };
            keep();
        }
        return { changed: before.size, unchanged: wanted.size - before.size, now: Object.fromEntries([...before.keys()].map(id => [id, names.get(id) || ''])) };
    }

    /** Takes the last change back (one step). */
    function undoLast() {
        const names = load();
        if (!undo) return { restored: 0, now: {} };
        const restored = undo.before;
        for (const [id, name] of restored) { if (name) names.set(id, name); else names.delete(id); }
        undo = null;
        keep();
        return { restored: restored.size, now: Object.fromEntries([...restored.keys()].map(id => [id, names.get(id) || ''])) };
    }

    return { all, set, undoLast, lastChange };
}

module.exports = { createNames, clean, MAX_NAME, MAX_IDS };
