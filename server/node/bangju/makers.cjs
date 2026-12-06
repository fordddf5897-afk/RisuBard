'use strict';
// 방주: 만든 사람 두 칸(커뮤 아이디, Realm 아이디)의 계산.
// 간편 모드의 src/ts/easyMode/makers.ts와 같은 규칙이다(둘이 같은 답을 내는지는 makers.test.ts가 견준다).
// 계산만 한다. 파일에 적는 일은 archive.cjs가 한다.
//
// 두 값은 봇 안의 extentions.bangjuMakers = { community, realm }에 둔다. 값이 없는 칸은 적지 않고, 둘 다 없으면 그 자리도 없다.
// 모델에 보내는 글에는 들어가지 않는다. 카드에 원래 적혀 있던 "제작자" 칸(creator)은 건드리지 않는다.
// 사이트 기반 정보(extentions.bangju)와 다른 자리다: 그쪽은 작품을 저장할 때마다 통째로 다시 적힌다.

const tagEdit = require('./tag-edit.cjs');

const KEY = 'bangjuMakers';
const KINDS = ['community', 'realm'];
const MAX_MAKER_LENGTH = 60;

const clean = value => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');
const plain = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

// The two values of a bot, '' where there is none.
function makersOf(card) {
    const stored = plain(card?.extentions?.[KEY]) ? card.extentions[KEY] : {};
    return { community: clean(stored.community), realm: clean(stored.realm) };
}

// Writes the two values into the card (in place). Nothing else in the card is touched.
function putMakers(card, makers) {
    const next = {};
    for (const kind of KINDS) {
        const value = clean(makers?.[kind]);
        if (value) next[kind] = value;
    }
    const extentions = plain(card.extentions) ? card.extentions : null;
    if (Object.keys(next).length) card.extentions = { ...(extentions || {}), [KEY]: next };
    else if (extentions && KEY in extentions) delete extentions[KEY];
}

// What a makers edit may touch in a card, as it is now: the two values, and the tags (a tag can be moved into a value).
const state = card => ({ makers: makersOf(card), tag: tagEdit.tagState(card) });
function putState(card, wanted) {
    putMakers(card, wanted.makers);
    tagEdit.putTagState(card, wanted.tag);
}
const sameState = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// What the request asks for, checked. Two forms:
//   { set: { community?: string, realm?: string } }      the named values are written ('' clears one); a value left out stays
//   { fromTag: { tag, kind, drop? }, overwrite? }        bots that carry the tag get it as that value; drop: the tag is then removed
//   { realmOf: { "<bot id>": "name", ... } }             each named bot gets that Realm id, only where it has none (never over a value)
function requested(change) {
    if (!plain(change)) throw new Error('A change is required');
    if (plain(change.realmOf)) {
        const realmOf = {};
        for (const [id, name] of Object.entries(change.realmOf)) {
            const value = clean(name);
            if (typeof id === 'string' && id && value && value.length <= MAX_MAKER_LENGTH) realmOf[id] = value;
        }
        if (!Object.keys(realmOf).length) throw new Error('A change is required');
        return { realmOf };
    }
    if (plain(change.fromTag)) {
        const tag = tagEdit.clean(change.fromTag.tag);
        if (!tag) throw new Error('No tag given');
        if (!KINDS.includes(change.fromTag.kind)) throw new Error('kind must be community or realm');
        if (clean(tag).length > MAX_MAKER_LENGTH) throw new Error('The name is too long');
        return { fromTag: { tag, kind: change.fromTag.kind, drop: change.fromTag.drop === true }, overwrite: change.overwrite === true };
    }
    if (!plain(change.set)) throw new Error('A change is required');
    const set = {};
    for (const kind of KINDS) {
        if (typeof change.set[kind] !== 'string') continue;
        const value = clean(change.set[kind]);
        if (value.length > MAX_MAKER_LENGTH) throw new Error('The name is too long');
        set[kind] = value;
    }
    if (!Object.keys(set).length) throw new Error('A change is required');
    return { set };
}

// Applies a checked change to a parsed card (in place). Returns whether anything changed, and the state before and after.
// kept: the bot carries the tag but already has another value there, and the change does not overwrite.
function editCard(card, change, id) {
    const before = state(card);
    const makers = makersOf(card);
    if (change.realmOf) {
        const value = change.realmOf[id];
        if (!value || makers.realm) return { changed: false, kept: Boolean(value && makers.realm && makers.realm !== value), before, after: before };
        makers.realm = value;
        putMakers(card, makers);
    } else if (change.fromTag) {
        const { tag, kind, drop } = change.fromTag;
        const carried = (Array.isArray(card?.tags) ? card.tags : []).some(item => tagEdit.clean(item) === tag);
        if (!carried) return { changed: false, before, after: before };
        const value = clean(tag);
        if (makers[kind] && makers[kind] !== value && !change.overwrite) return { changed: false, kept: true, before, after: before };
        makers[kind] = value;
        putMakers(card, makers);
        if (drop) tagEdit.editCard(card, 'remove', [tag]);
    } else {
        for (const kind of KINDS) if (typeof change.set[kind] === 'string') makers[kind] = change.set[kind];
        putMakers(card, makers);
    }
    const after = state(card);
    return { changed: !sameState(before, after), before, after };
}

module.exports = { KEY, KINDS, MAX_MAKER_LENGTH, clean, makersOf, putMakers, state, putState, sameState, requested, editCard };
