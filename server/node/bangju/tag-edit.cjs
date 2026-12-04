'use strict';
// 방주: 보관된 봇의 태그 넣기·빼기 계산.
// 간편 모드의 src/ts/easyMode/tagEdit.ts와 같은 규칙이다(둘이 같은 답을 내는지는 tagEdit.test.ts가 견준다).
// 계산만 한다. 파일에 적는 일은 archive.cjs가 한다.
//
// 태그는 봇 안의 `tags` 목록 하나다. 모델에 보내는 글에는 들어가지 않는다.
// 사이트 기반 작품은 저장할 때마다 사이트 칸의 장르·해시태그로 태그를 다시 만들기 때문에,
// 같은 변경을 그 칸(extentions.bangju.site의 genre, tags)에도 해 둔다. 안 그러면 나중에 고쳐 저장할 때 되돌아간다.

const MAX_TAG_LENGTH = 100;
const MAX_TAGS_PER_REQUEST = 50;

const clean = tag => (typeof tag === 'string' ? tag.trim().replace(/^#+/, '').trim() : '');

// What the request names: cleaned, without blanks and repeats. Throws on a tag that is too long or a list that is too long.
function requestedTags(list) {
    if (!Array.isArray(list)) throw new Error('tags must be a list');
    const tags = [];
    for (const item of list) {
        const tag = clean(item);
        if (!tag || tags.includes(tag)) continue;
        if (tag.length > MAX_TAG_LENGTH) throw new Error('A tag is too long');
        tags.push(tag);
    }
    if (!tags.length) throw new Error('No tag given');
    if (tags.length > MAX_TAGS_PER_REQUEST) throw new Error('Too many tags at once');
    return tags;
}

// The bot's tags with the new ones at the end. Tags it already has are left where they are.
function addTags(current, tags) {
    const next = Array.isArray(current) ? current.slice() : [];
    const have = new Set(next.map(clean));
    let changed = false;
    for (const tag of tags.map(clean)) {
        if (!tag || have.has(tag)) continue;
        have.add(tag);
        next.push(tag);
        changed = true;
    }
    return { tags: next, changed };
}

// The bot's tags without the given ones.
function removeTags(current, tags) {
    const drop = new Set(tags.map(clean).filter(Boolean));
    const before = Array.isArray(current) ? current : [];
    const next = before.filter(tag => !drop.has(clean(tag)));
    return { tags: next, changed: next.length !== before.length };
}

const changeTags = (mode, current, tags) => (mode === 'add' ? addTags(current, tags) : removeTags(current, tags));

// The same change in a site-based work's own form values.
function changeSiteTags(mode, site, tags) {
    const wanted = tags.map(clean).filter(Boolean);
    if (mode === 'add') {
        const have = new Set([site.genre, ...site.tags].map(clean));
        const next = site.tags.slice();
        for (const tag of wanted) {
            if (have.has(tag)) continue;
            have.add(tag);
            next.push(tag);
        }
        return { genre: site.genre, tags: next };
    }
    const drop = new Set(wanted);
    return { genre: drop.has(clean(site.genre)) ? '' : site.genre, tags: site.tags.filter(tag => !drop.has(clean(tag))) };
}

// The site form of a site-based work, or null.
function siteForm(card) {
    const entry = card?.extentions?.bangju;
    return entry && typeof entry === 'object' && entry.base === 'site' && entry.site && typeof entry.site === 'object' && !Array.isArray(entry.site) ? entry.site : null;
}

// What an edit may touch in a card, as it is now: the tag list and, for a site-based work, the two form values.
function tagState(card) {
    const site = siteForm(card);
    return {
        tags: Array.isArray(card?.tags) ? card.tags.slice() : null,
        ...(site ? { site: { genre: site.genre ?? null, tags: Array.isArray(site.tags) ? site.tags.slice() : site.tags ?? null } } : {}),
    };
}

// Writes a tag state back into the card (in place). Only `tags` and the site form's genre and tags are set.
function putTagState(card, state) {
    if (state.tags === null) delete card.tags;
    else card.tags = state.tags.slice();
    const site = siteForm(card);
    if (site && state.site) {
        if (state.site.genre === null) delete site.genre; else site.genre = state.site.genre;
        if (state.site.tags === null) delete site.tags; else site.tags = Array.isArray(state.site.tags) ? state.site.tags.slice() : state.site.tags;
    }
}

// Applies the change to a parsed card (in place). Returns whether anything changed, and the state before and after.
function editCard(card, mode, tags) {
    if (mode !== 'add' && mode !== 'remove') throw new Error('mode must be add or remove');
    const before = tagState(card);
    const next = changeTags(mode, card.tags, tags);
    if (!next.changed) return { changed: false, before, after: before };
    card.tags = next.tags;
    const site = siteForm(card);
    if (site) {
        const changed = changeSiteTags(mode, {
            genre: typeof site.genre === 'string' ? site.genre : '',
            tags: Array.isArray(site.tags) ? site.tags.filter(tag => typeof tag === 'string') : [],
        }, tags);
        site.genre = changed.genre;
        site.tags = changed.tags;
    }
    return { changed: true, before, after: tagState(card) };
}

const sameState = (a, b) => JSON.stringify(a) === JSON.stringify(b);

module.exports = {
    MAX_TAG_LENGTH, MAX_TAGS_PER_REQUEST,
    clean, requestedTags, addTags, removeTags, changeTags, changeSiteTags, tagState, putTagState, editCard, sameState,
};
