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

// 짝: "이 Realm 아이디와 이 커뮤 아이디는 같은 사람"이라는 한 쌍. 화면이 봇들에서 알아낸 것을 보낸다(둘 다 적힌 봇이 있고,
// 서로에게 하나씩만 짝지어진 것만). 서버는 받은 짝을 그대로 적용할 뿐 스스로 짝을 짓지 않는다.
// 한 아이디가 두 짝에 들어 있는 목록은 통째로 거절한다: 어느 쪽인지 고를 수 없는 것을 임의로 채우지 않는다.
const MAX_PAIRS = 2000;
function checkedPairs(list) {
    if (list === undefined || list === null) return null;
    if (!Array.isArray(list) || !list.length || list.length > MAX_PAIRS) throw new Error('pairs must be a list of { realm, community }');
    const byRealm = new Map();
    const byCommunity = new Map();
    const pairs = [];
    for (const item of list) {
        const realm = clean(item?.realm);
        const community = clean(item?.community);
        if (!realm || !community || realm.length > MAX_MAKER_LENGTH || community.length > MAX_MAKER_LENGTH) throw new Error('A pair needs both ids');
        if (byRealm.get(realm) === community && byCommunity.get(community) === realm) continue;
        if (byRealm.has(realm) || byCommunity.has(community)) throw new Error('An id stands in more than one pair');
        byRealm.set(realm, community);
        byCommunity.set(community, realm);
        pairs.push({ realm, community });
    }
    return pairs;
}

// What the request asks for, checked. One of three forms, or none of them when only pairs are sent:
//   { set: { community?: string, realm?: string } }      the named values are written ('' clears one); a value left out stays
//   { fromTag: { tag, kind, drop? }, overwrite? }        bots that carry the tag get it as that value; drop: the tag is then removed
//   { realmOf: { "<bot id>": "name", ... } }             each named bot gets that Realm id, only where it has none (never over a value)
// and beside it, or alone:
//   { pairs: [{ realm, community }, ...] }               a bot that has one id of a pair and nothing in the other box gets the other
//                                                        id (never over a value). Beside a change above, only the bots that change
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
    for (const pair of touched ? change.pairs || [] : []) {
        if (makers.realm === pair.realm && !makers.community) makers.community = pair.community;
        else if (makers.community === pair.community && !makers.realm) makers.realm = pair.realm;
    }
    if (makers.community !== before.makers.community || makers.realm !== before.makers.realm) putMakers(card, makers);
    if (dropTag) tagEdit.editCard(card, 'remove', [dropTag]);
    const after = state(card);
    const changed = !sameState(before, after);
    return { changed, ...(kept ? { kept: true } : {}), before, after: changed ? after : before };
}

// The pairs that are certain among these bots: two ids written together on some bot, each of them never written with any other.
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
    const pairs = [];
    for (const [realm, others] of byRealm) {
        if (others.size !== 1) continue;
        const [community] = others;
        if (byCommunity.get(community).size === 1) pairs.push({ realm, community });
    }
    return pairs.sort((a, b) => a.realm.localeCompare(b.realm, 'ko'));
}

module.exports = { KEY, KINDS, MAX_MAKER_LENGTH, MAX_PAIRS, clean, makersOf, putMakers, state, putState, sameState, requested, editCard, knownPairs };
