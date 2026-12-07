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

// 짝: "이 커뮤 아이디가 적힌 봇의 Realm 아이디는 이것", "이 Realm 아이디가 적힌 봇의 커뮤 아이디는 이것".
// 화면이 봇들에서 알아낸 것을 보낸다(knownPairs와 같은 규칙: 두 아이디가 다 적힌 봇이 있고, 그 아이디가 늘 한 가지와만
// 같이 적혀 있을 때). 방향이 따로다: Realm `kim`이 커뮤 `길동`과도 `길똥`과도 적혀 있으면 kim에서 커뮤는 알 수 없지만,
// `길동`이 늘 kim과만 적혀 있으면 길동에서 Realm은 kim이다. 서버는 받은 것을 그대로 적용할 뿐 스스로 짝을 짓지 않는다.
//   { toRealm: { "<커뮤 아이디>": "<Realm 아이디>" }, toCommunity: { "<Realm 아이디>": "<커뮤 아이디>" } }
const MAX_PAIRS = 4000;
const own = (map, key) => (map && Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined);
function checkedPairs(value) {
    if (value === undefined || value === null) return null;
    if (!plain(value)) throw new Error('pairs must be { toRealm, toCommunity }');
    const pairs = {};
    let count = 0;
    for (const side of ['toRealm', 'toCommunity']) {
        if (value[side] === undefined) continue;
        if (!plain(value[side])) throw new Error('pairs must be { toRealm, toCommunity }');
        const map = Object.create(null);
        for (const [from, to] of Object.entries(value[side])) {
            const key = clean(from);
            const other = clean(to);
            if (!key || !other || key.length > MAX_MAKER_LENGTH || other.length > MAX_MAKER_LENGTH) throw new Error('A pair needs both ids');
            // one id, two partners (after tidying the spelling): nothing is chosen for the user
            if (map[key] !== undefined && map[key] !== other) throw new Error('An id stands in more than one pair');
            map[key] = other;
            count += 1;
        }
        if (Object.keys(map).length) pairs[side] = map;
    }
    if (!count || count > MAX_PAIRS) throw new Error('pairs must hold at least one id');
    return pairs;
}

// What the request asks for, checked. One of three forms, or none of them when only pairs are sent:
//   { set: { community?: string, realm?: string } }      the named values are written ('' clears one); a value left out stays
//   { fromTag: { tag, kind, drop? }, overwrite? }        bots that carry the tag get it as that value; drop: the tag is then removed
//   { realmOf: { "<bot id>": "name", ... } }             each named bot gets that Realm id, only where it has none (never over a value)
// and beside it, or alone:
//   { pairs: { toRealm, toCommunity } }                  a bot that has one id and nothing in the other box gets that id's partner
//                                                        (never over a value). Beside a change above, only the bots that change
//                                                        wrote a value into are looked at; alone, every bot named in the request.
function requested(change) {
    if (!plain(change)) throw new Error('A change is required');
    const pairs = checkedPairs(change.pairs);
    let main = null;
    if (plain(change.realmOf)) {
        const realmOf = {};
        for (const [id, name] of Object.entries(change.realmOf)) {
            const value = clean(name);
            if (typeof id === 'string' && id && value && value.length <= MAX_MAKER_LENGTH) realmOf[id] = value;
        }
        if (!Object.keys(realmOf).length) throw new Error('A change is required');
        main = { realmOf };
    } else if (plain(change.fromTag)) {
        const tag = tagEdit.clean(change.fromTag.tag);
        if (!tag) throw new Error('No tag given');
        if (!KINDS.includes(change.fromTag.kind)) throw new Error('kind must be community or realm');
        if (clean(tag).length > MAX_MAKER_LENGTH) throw new Error('The name is too long');
        main = { fromTag: { tag, kind: change.fromTag.kind, drop: change.fromTag.drop === true }, overwrite: change.overwrite === true };
    } else if (plain(change.set)) {
        const set = {};
        for (const kind of KINDS) {
            if (typeof change.set[kind] !== 'string') continue;
            const value = clean(change.set[kind]);
            if (value.length > MAX_MAKER_LENGTH) throw new Error('The name is too long');
            set[kind] = value;
        }
        if (!Object.keys(set).length) throw new Error('A change is required');
        main = { set };
    }
    if (!main && !pairs) throw new Error('A change is required');
    return pairs ? { ...(main || {}), pairs } : main;
}

// Applies a checked change to a parsed card (in place). Returns whether anything changed, and the state before and after.
// kept: the bot would get a value from the change but already has another one there, and the change does not overwrite.
function editCard(card, change, id) {
    const before = state(card);
    const makers = makersOf(card);
    let kept = false;
    let dropTag = '';
    // touched: the change itself wrote a value into this bot (or found it there already). Pairs sent beside a change
    // go only to such bots: a tag moved in one bot must not fill the boxes of the others.
    let touched = !change.realmOf && !change.fromTag && !change.set;
    if (change.realmOf) {
        const value = change.realmOf[id];
        if (value && !makers.realm) makers.realm = value;
        else if (value && makers.realm !== value) kept = true;
        touched = Boolean(value) && makers.realm === value;
    } else if (change.fromTag) {
        const { tag, kind, drop } = change.fromTag;
        const carried = (Array.isArray(card?.tags) ? card.tags : []).some(item => tagEdit.clean(item) === tag);
        if (carried) {
            const value = clean(tag);
            if (makers[kind] && makers[kind] !== value && !change.overwrite) kept = true;
            else { makers[kind] = value; touched = true; if (drop) dropTag = tag; }
        }
    } else if (change.set) {
        for (const kind of KINDS) if (typeof change.set[kind] === 'string') makers[kind] = change.set[kind];
        touched = true;
    }
    // The pairs come last: they look at what the bot holds after the change above, and only fill an empty box.
    if (touched && change.pairs) {
        if (makers.community && !makers.realm) makers.realm = own(change.pairs.toRealm, makers.community) || '';
        else if (makers.realm && !makers.community) makers.community = own(change.pairs.toCommunity, makers.realm) || '';
    }
    if (makers.community !== before.makers.community || makers.realm !== before.makers.realm) putMakers(card, makers);
    if (dropTag) tagEdit.editCard(card, 'remove', [dropTag]);
    const after = state(card);
    const changed = !sameState(before, after);
    return { changed, ...(kept ? { kept: true } : {}), before, after: changed ? after : before };
}

// What is certain among these bots, each way: an id that is written together with exactly one id of the other kind.
// An id seen with two different partners gives nothing that way (nothing is filled by a guess).
function knownPairs(all) {
    const byRealm = new Map();
    const byCommunity = new Map();
    const add = (map, key, value) => { if (!map.has(key)) map.set(key, new Set()); map.get(key).add(value); };
    for (const makers of all) {
        const realm = clean(makers?.realm);
        const community = clean(makers?.community);
        if (!realm || !community) continue;
        add(byRealm, realm, community);
        add(byCommunity, community, realm);
    }
    const single = map => {
        const out = Object.create(null);
        for (const key of [...map.keys()].sort()) if (map.get(key).size === 1) out[key] = [...map.get(key)][0];
        return out;
    };
    return { toRealm: single(byCommunity), toCommunity: single(byRealm) };
}

module.exports = { KEY, KINDS, MAX_MAKER_LENGTH, MAX_PAIRS, clean, makersOf, putMakers, state, putState, sameState, requested, editCard, knownPairs };
