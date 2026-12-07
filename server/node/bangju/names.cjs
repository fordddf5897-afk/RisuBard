'use strict';
// 방주: 번역 이름.
// 봇의 이름은 그대로 두고, 화면에서 원래 이름과 같이 보여 줄 "번역 이름"을 따로 적어 둔다.
// 적는 곳은 봇 파일 밖(자료 폴더의 bangju/names.json) 한 곳뿐이다. 봇 파일(카드, 로어북, 에셋)과 앱의 자료에는 손대지 않는다.
// 이 파일을 지우면 번역 이름만 사라진다.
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

function createNames({ file, logger = console } = {}) {
    let book = null;   // Map: id -> name
    let undo = null;   // { at, before: Map }

    function load() {
        if (book) return book;
        book = new Map();
        undo = null;
        try {
            const kept = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (kept && kept.version === VERSION && kept.names && typeof kept.names === 'object') {
                for (const [id, name] of Object.entries(kept.names)) if (validId(id) && clean(name)) book.set(id, clean(name));
                if (kept.undo && typeof kept.undo === 'object' && kept.undo.before && typeof kept.undo.before === 'object') {
                    const before = new Map();
                    for (const [id, name] of Object.entries(kept.undo.before)) if (validId(id)) before.set(id, clean(name));
                    if (before.size) undo = { at: Number(kept.undo.at) || 0, before };
                }
            }
        } catch (error) {
            if (error?.code !== 'ENOENT') logger.warn?.('[Bangju names] could not read the names; starting empty', error?.message || error);
        }
        return book;
    }

    function keep() {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const temporary = `${file}.${process.pid}.tmp`;
        fs.writeFileSync(temporary, JSON.stringify({
            version: VERSION,
            names: Object.fromEntries(load()),
            undo: undo ? { at: undo.at, before: Object.fromEntries(undo.before) } : null,
        }));
        fs.renameSync(temporary, file);
    }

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
