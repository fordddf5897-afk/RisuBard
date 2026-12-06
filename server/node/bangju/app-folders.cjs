'use strict';
// 방주: 앱의 폴더 목록(characterOrder)을 고치는 계산. 계산만 한다(쓰는 일은 archive-routes.cjs).
// 앱 자신의 코드(src/ts/characterVault.ts)가 같은 일을 할 때와 같은 결과를 낸다
// (둘이 같은 답을 내는지는 src/ts/easyMode/appFolders.test.ts가 견준다).
//
// characterOrder는 맨 위 목록이다: 봇의 chaId(문자열)이거나 폴더({ id, name, color, data: [chaId…] }).
// 폴더는 한 단계뿐이고, 봇은 목록 전체에서 한 번만 나온다.

const isFolder = entry => entry !== null && typeof entry === 'object' && Array.isArray(entry.data);

// Every bot once: a later repeat is dropped (as the app does).
function dedupe(order) {
    const seen = new Set();
    const result = [];
    for (const entry of order) {
        if (typeof entry === 'string') {
            if (seen.has(entry)) continue;
            seen.add(entry);
            result.push(entry);
            continue;
        }
        if (!isFolder(entry)) { result.push(entry); continue; }
        const data = entry.data.filter(id => {
            if (seen.has(id)) return false;
            seen.add(id);
            return true;
        });
        result.push({ ...entry, data });
    }
    return result;
}

// The bots the list names, in order.
const listedBots = order => order.flatMap(entry => (typeof entry === 'string' ? [entry] : isFolder(entry) ? entry.data : []));

// Where each listed bot is: chaId -> folder id ('' outside folders).
function placeOf(order) {
    const where = new Map();
    for (const entry of order) {
        if (typeof entry === 'string') { if (!where.has(entry)) where.set(entry, ''); continue; }
        if (isFolder(entry)) for (const id of entry.data) if (!where.has(id)) where.set(id, String(entry.id ?? ''));
    }
    return where;
}

// Moves bots into a folder (after what is already in it), or out of their folders with folderId ''
// (each lands right after the folder it was in). Bots already where they should be stay put.
// `known`: the bots that exist; one the list does not name yet is first added at the end, as the app does.
function moveBots(order, ids, folderId, known = null) {
    let list = dedupe(order);
    const named = new Set(listedBots(list));
    for (const id of ids) if (!named.has(id) && (!known || known.has(id))) { list.push(id); named.add(id); }
    const selected = new Set(ids.filter(id => named.has(id)));
    const where = placeOf(list);
    const moving = [...selected].filter(id => where.get(id) !== folderId);
    if (!moving.length) return { order: list, moved: [] };
    if (folderId) {
        const target = list.find(entry => isFolder(entry) && entry.id === folderId);
        if (!target) throw new Error('Folder not found');
        const already = new Set(target.data);
        const incoming = listedBots(list).filter(id => selected.has(id) && !already.has(id));
        list = dedupe(list.flatMap(entry => {
            if (typeof entry === 'string') return selected.has(entry) ? [] : [entry];
            if (!isFolder(entry)) return [entry];
            if (entry.id === folderId) return [{ ...entry, data: [...new Set(target.data), ...incoming] }];
            return [{ ...entry, data: entry.data.filter(id => !selected.has(id)) }];
        }));
        return { order: list, moved: moving };
    }
    list = dedupe(list.flatMap(entry => {
        if (typeof entry === 'string' || !isFolder(entry)) return [entry];
        return [{ ...entry, data: entry.data.filter(id => !selected.has(id)) }, ...entry.data.filter(id => selected.has(id))];
    }));
    return { order: list, moved: moving };
}

// Removes a folder: the bots in it take its place in the list, in the same order.
function removeFolder(order, folderId) {
    const folder = order.find(entry => isFolder(entry) && entry.id === folderId);
    if (!folder) throw new Error('Folder not found');
    return { order: dedupe(order.flatMap(entry => (isFolder(entry) && entry.id === folderId ? entry.data : [entry]))), bots: folder.data.slice() };
}

// Renames a folder. The name is checked by the caller.
function renameFolder(order, folderId, name) {
    if (!order.some(entry => isFolder(entry) && entry.id === folderId)) throw new Error('Folder not found');
    return order.map(entry => (isFolder(entry) && entry.id === folderId ? { ...entry, name } : entry));
}

// A new folder the way the app adds one: at the end of the list, empty.
const addFolder = (order, id, name) => [...order, { id, name, color: 'default', data: [] }];

// The same bots, each once, before and after: what a change of folders must keep.
function sameBots(before, after) {
    const first = listedBots(dedupe(before)).slice().sort();
    const second = listedBots(after).slice().sort();
    return first.length === second.length && first.every((id, index) => id === second[index]) && new Set(second).size === second.length;
}

module.exports = { isFolder, dedupe, listedBots, placeOf, moveBots, removeFolder, renameFolder, addFolder, sameBots };
