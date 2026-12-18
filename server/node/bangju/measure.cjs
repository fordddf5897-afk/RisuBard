'use strict';
const { makersOf } = require('./makers.cjs');
// 방주: 봇 카드에서 뽑아 보여 주는 값들 — 대략 토큰 수, 에셋 그림 수, 만든 날짜, 그리고 "비슷한 봇"을 찾는 데 쓰는 지문.
// 카드를 읽기만 한다. 결과는 twins.cjs가 내용 표식과 같은 파일(content-prints.json)에 같이 둔다:
// 지워도 다시 만들어지는 계산 결과이고, 봇의 파일이나 앱의 저장 자료에는 아무것도 적지 않는다.

const text = value => (typeof value === 'string' ? value : '');

// 모델에 들어갈 수 있는 글: 설명, 성격, 시나리오, 첫 메시지, 예시 대화, 지시문들, 로어북.
// (대화 기록, 다른 시작 인사, 정규식·트리거 스크립트는 세지 않는다.)
function promptParts(card) {
    const parts = [
        text(card?.desc), text(card?.personality), text(card?.scenario), text(card?.firstMessage), text(card?.exampleMessage),
        text(card?.systemPrompt), text(card?.postHistoryInstructions), text(card?.replaceGlobalNote), text(card?.depth_prompt?.prompt),
    ];
    for (const entry of Array.isArray(card?.globalLore) ? card.globalLore : []) parts.push(text(entry?.content));
    return parts.filter(Boolean);
}
const promptText = card => promptParts(card).join('\n');

// 대략 토큰 수. 토큰 수는 모델마다 다르다: 여기서는 한 가지 기준(GPT 계열 o200k)으로 세어 순서를 매기는 데 쓴다.
// 세는 도구를 쓸 수 없으면 글의 크기로 어림한다.
const TOKEN_TEXT_LIMIT = 4 * 1024 * 1024;
let encoder = null;
let encoderTried = false;
function countTokens(value) {
    if (!value) return 0;
    if (!encoderTried) {
        encoderTried = true;
        try { encoder = require('@dqbd/tiktoken').get_encoding('o200k_base'); } catch { encoder = null; }
    }
    if (encoder && value.length <= TOKEN_TEXT_LIMIT) {
        try { return encoder.encode_ordinary(value).length; } catch { /* fall through to the estimate */ }
    }
    return Math.ceil(Buffer.byteLength(value) / 3);
}

// 에셋 그림 수: 표지 말고 봇에 딸린 그림들(추가 에셋, 감정 그림).
function assetImages(card) {
    let count = 0;
    for (const key of ['additionalAssets', 'emotionImages', 'ccAssets']) if (Array.isArray(card?.[key])) count += card[key].length;
    return count;
}

// --- 비슷한 봇 찾기 ---
// 글의 지문: 다섯 글자씩 겹쳐 자른 조각들의 집합을 64칸으로 줄인 것(one-permutation MinHash).
// 두 지문에서 값이 같은 칸의 비율이 두 글이 겹치는 정도(자카드)의 어림이다.
const BINS = 64;
const EMPTY = 0xffffffff;
const SHINGLE = 5;
const MIN_TEXT = 200;      // 이보다 짧은 글은 견주지 않는다(우연히 겹치기 쉽다)
function signature(value) {
    const clean = text(value).toLowerCase().replace(/\s+/g, ' ').trim();
    if (clean.length < MIN_TEXT) return '';
    const bins = new Uint32Array(BINS).fill(EMPTY);
    for (let at = 0; at + SHINGLE <= clean.length; at++) {
        let hash = 0x811c9dc5;
        for (let step = 0; step < SHINGLE; step++) {
            hash ^= clean.charCodeAt(at + step);
            hash = Math.imul(hash, 0x01000193);
        }
        // a last mix, so that the low bits (the bin) are well spread
        hash ^= hash >>> 16; hash = Math.imul(hash, 0x85ebca6b); hash ^= hash >>> 13; hash = Math.imul(hash, 0xc2b2ae35); hash ^= hash >>> 16;
        hash >>>= 0;
        const bin = hash & (BINS - 1);
        const rest = hash >>> 6;
        if (rest < bins[bin]) bins[bin] = rest;
    }
    return Buffer.from(bins.buffer, bins.byteOffset, bins.byteLength).toString('base64');
}
function binsOf(sig) {
    const bytes = Buffer.from(sig, 'base64');
    if (bytes.length !== BINS * 4) return null;
    return new Uint32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
}
// How much two texts overlap, 0..1, from their signatures.
function overlap(a, b) {
    if (!a || !b) return 0;
    let comparable = 0;
    let same = 0;
    for (let bin = 0; bin < BINS; bin++) {
        if (a[bin] === EMPTY || b[bin] === EMPTY) continue;
        comparable += 1;
        if (a[bin] === b[bin]) same += 1;
    }
    return comparable >= 16 ? same / comparable : 0;
}

// 이름을 견줄 때 쓰는 모양: 괄호 안 덧말, 판 번호(v2, ver 3), "복사본" 같은 말, 띄어쓰기와 기호를 뺀다.
// 다른 숫자는 남긴다("Bot 0001"과 "Bot 0002"는 다른 이름이다).
function nameKey(name) {
    let key = text(name).normalize('NFKC').toLowerCase();
    key = key.replace(/[([{（【［][^)\]}）】］]*[)\]}）】］]/g, ' ');
    key = key.replace(/(^|[^a-z])(v|ver|version)\.?\s*\d+(\.\d+)*/g, '$1 ');
    key = key.replace(/복사본|사본|copy/g, ' ');
    key = key.replace(/[^\p{L}\p{N}]+/gu, '');
    return key.length >= 2 ? key : '';
}

// entries: [{ key, name, sig }] -> Map key -> group id (the smallest key of the group), for groups of two or more.
// 같은 묶음: 다듬은 이름이 같거나, 글이 절반쯤 넘게 겹친다(OVERLAP).
const OVERLAP = 0.45;
function similarGroups(entries) {
    const parent = entries.map((_, index) => index);
    const find = index => { while (parent[index] !== index) { parent[index] = parent[parent[index]]; index = parent[index]; } return index; };
    const join = (a, b) => { const x = find(a); const y = find(b); if (x !== y) parent[Math.max(x, y)] = Math.min(x, y); };

    const byName = new Map();
    entries.forEach((entry, index) => {
        const key = nameKey(entry.name);
        if (!key) return;
        if (byName.has(key)) join(byName.get(key), index); else byName.set(key, index);
    });

    // 모든 쌍을 견주지 않는다: 지문의 칸을 둘씩 묶어, 어느 한 묶음이라도 같은 봇끼리만 견준다.
    const bins = entries.map(entry => (entry.sig ? binsOf(entry.sig) : null));
    const buckets = new Map();
    bins.forEach((own, index) => {
        if (!own) return;
        for (let band = 0; band < BINS / 2; band++) {
            const first = own[band * 2];
            const second = own[band * 2 + 1];
            if (first === EMPTY || second === EMPTY) continue;
            const key = `${band}:${first}:${second}`;
            const list = buckets.get(key);
            if (list) list.push(index); else buckets.set(key, [index]);
        }
    });
    for (const list of buckets.values()) {
        if (list.length < 2) continue;
        // a bucket is small unless many bots share the same passage; then each is checked against a few
        const limit = Math.min(list.length, 40);
        for (let a = 0; a < list.length; a++) {
            for (let b = a + 1; b < Math.min(list.length, a + limit); b++) {
                if (find(list[a]) === find(list[b])) continue;
                if (overlap(bins[list[a]], bins[list[b]]) >= OVERLAP) join(list[a], list[b]);
            }
        }
    }

    const members = new Map();
    entries.forEach((entry, index) => {
        const root = find(index);
        const list = members.get(root);
        if (list) list.push(entry.key); else members.set(root, [entry.key]);
    });
    const groups = new Map();
    for (const list of members.values()) {
        if (list.length < 2) continue;
        const id = list.slice().sort()[0];
        for (const key of list) groups.set(key, id);
    }
    return groups;
}

// Everything kept about one card besides its content print.
function measureCard(card) {
    const prompt = promptText(card);
    return {
        tokens: countTokens(prompt),
        assets: assetImages(card),
        createdAt: Number.isFinite(card?.creation_date) ? card.creation_date : 0,
        // when the bot was last used (ms): the app stamps `lastInteraction` as it opens a bot's chat and as a message is sent.
        // 0 = never used. (The card's modification_date is the day the card was made or exported, and a chat's lastDate is
        // not written by the app: neither tells when the bot was talked to.)
        usedAt: Number.isFinite(card?.lastInteraction) && card.lastInteraction > 0 ? Math.round(card.lastInteraction) : 0,
        name: text(card?.name).slice(0, 200),
        sig: signature(prompt),
        // who made it: the two values 방주 keeps (community id, Realm id) and the card's own "creator" field
        makers: makersOf(card),
        creator: text(card?.additionalData?.creator || card?.creator).trim().slice(0, 60),
        // the Realm number the app stamps on a bot it downloads from Realm (exact: the author can be looked up by it)
        realmId: text(card?.realmId || card?.extentions?.risuRealmImportId).trim().slice(0, 80),
    };
}

module.exports = { promptText, countTokens, assetImages, signature, binsOf, overlap, nameKey, similarGroups, measureCard, OVERLAP };
