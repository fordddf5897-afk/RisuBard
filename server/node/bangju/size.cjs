'use strict';

// 방주: 앱을 열 때마다 받는 저장 파일에서 무엇이 큰지 잰다. 읽기만 한다.
// 앱은 열릴 때 봇 전부(채팅 내용은 빼고 이름만), 모듈, 프리셋, 페르소나, 플러그인, 설정을 한 번에 받는다.
// 이 파일은 그 한 덩어리를 받아서 부분마다의 크기를 계산할 뿐이고, 디스크나 서버 상태를 건드리지 않는다.
// 크기는 JSON으로 적었을 때의 바이트 수다. 실제로 오가는 형식과 조금 다르므로 "약"으로 보여 준다.

const bytesOf = value => (value === undefined ? 0 : Buffer.byteLength(JSON.stringify(value) ?? '', 'utf8'));

// 봇 안의 칸 이름을 화면에 보일 말로. 여기에 없는 칸은 이름 그대로 보인다.
const BOT_PARTS = {
    desc: '설명',
    firstMessage: '첫 메시지',
    alternateGreetings: '다른 시작 메시지',
    globalLore: '로어북',
    customscript: '정규식',
    triggerscript: '트리거',
    virtualscript: '스크립트(Lua)',
    backgroundHTML: '배경 HTML',
    additionalAssets: '그림 목록',
    emotionImages: '감정 그림 목록',
    chats: '채팅 목록(이름만)',
    exampleMessage: '예시 대화',
    systemPrompt: '시스템 프롬프트',
    creatorNotes: '제작자 노트',
    notes: '노트',
    extentions: '확장 값',
    risuBardGallery: '갤러리',
    lorePlus: '로어북 설정',
    bias: '바이어스',
};

// 저장 파일 맨 위의 칸들 가운데 따로 묶어 보여 줄 것. name은 항목 이름을 꺼내는 방법.
const GROUPS = [
    { key: 'modules', label: '모듈', name: item => item?.name },
    { key: 'botPresets', label: '프리셋', name: item => item?.name },
    { key: 'personas', label: '페르소나', name: item => item?.name },
    { key: 'plugins', label: '플러그인', name: item => item?.displayName || item?.name },
    { key: 'loreBook', label: '전역 로어북', name: item => item?.name },
];

const title = (value, fallback) => (typeof value === 'string' && value.trim() ? value.trim() : fallback);

// 앱이 받는 모양으로: 봇의 채팅은 이름표만 남긴다(대화 내용은 채팅을 열 때 따로 받는다).
// 서버가 들고 있는 것이 이미 그 모양이면 그대로 돌려준다.
function chatLabel(chat) {
    if (!chat || typeof chat !== 'object' || !Array.isArray(chat.message)) return chat;
    const label = { id: chat.id || '', name: chat.name ?? '', _stub: true };
    for (const key of ['lastDate', 'folderId', 'modules']) if (key in chat) label[key] = chat[key];
    return label;
}

const holdsConversations = bot => Boolean(bot) && Array.isArray(bot.chats) && bot.chats.some(chat => Array.isArray(chat?.message));

function asReceived(database) {
    if (!database || typeof database !== 'object' || !Array.isArray(database.characters)) return database;
    if (!database.characters.some(holdsConversations)) return database;
    return { ...database, characters: database.characters.map(bot => (holdsConversations(bot) ? { ...bot, chats: bot.chats.map(chatLabel) } : bot)) };
}

// The biggest fields of one bot, largest first; small ones are left out.
function botParts(bot, total, limit = 3) {
    const parts = [];
    for (const [key, value] of Object.entries(bot)) {
        const bytes = bytesOf(value);
        if (bytes >= 1024 && bytes >= total * 0.05) parts.push({ key, label: BOT_PARTS[key] || key, bytes });
    }
    return parts.sort((a, b) => b.bytes - a.bytes).slice(0, limit);
}

/**
 * What takes the room in the save file the app receives on opening.
 * `database` is that file as an object (bots carry chat names only, not the conversations).
 */
function measureDatabase(database) {
    const received = asReceived(database);
    const source = received && typeof received === 'object' ? received : {};
    const characters = Array.isArray(source.characters) ? source.characters.filter(item => item && typeof item === 'object') : [];

    const bots = characters.map(bot => {
        const bytes = bytesOf(bot);
        return {
            id: typeof bot.chaId === 'string' ? bot.chaId : '',
            name: title(bot.name, '이름 없는 봇'),
            group: bot.type === 'group',
            trashed: Boolean(bot.trashTime),
            bytes,
            chats: Array.isArray(bot.chats) ? bot.chats.length : 0,
            parts: botParts(bot, bytes),
        };
    }).sort((a, b) => b.bytes - a.bytes);
    const botBytes = bots.reduce((sum, bot) => sum + bot.bytes, 0);

    const groups = [];
    for (const group of GROUPS) {
        const list = Array.isArray(source[group.key]) ? source[group.key] : null;
        if (!list || !list.length) continue;
        const items = list.map((item, at) => ({ name: title(group.name(item), `${group.label} ${at + 1}`), bytes: bytesOf(item) })).sort((a, b) => b.bytes - a.bytes);
        groups.push({ key: group.key, label: group.label, count: items.length, bytes: items.reduce((sum, item) => sum + item.bytes, 0), items });
    }
    groups.sort((a, b) => b.bytes - a.bytes);

    // 플러그인이 저장해 둔 자료(pluginCustomStorage): 열쇠마다의 크기와, 주인이 기록되어 있으면 그 플러그인.
    // 주인 기록(pluginStorageMeta)은 플러그인이 새 방식(V3)으로 쓴 것에만 있다. 없는 것은 주인을 알 수 없다.
    const storage = source.pluginCustomStorage && typeof source.pluginCustomStorage === 'object' && !Array.isArray(source.pluginCustomStorage) ? source.pluginCustomStorage : {};
    const owners = source.pluginStorageMeta && typeof source.pluginStorageMeta === 'object' ? source.pluginStorageMeta : {};
    const shownName = new Map((Array.isArray(source.plugins) ? source.plugins : []).filter(item => item && typeof item.name === 'string').map(item => [item.name, title(item.displayName, item.name)]));
    const storedItems = Object.keys(storage).map(key => {
        const plugin = typeof owners[key]?.plugin === 'string' ? owners[key].plugin : '';
        return { key, bytes: bytesOf(storage[key]) + Buffer.byteLength(key, 'utf8'), plugin };
    }).sort((a, b) => b.bytes - a.bytes);
    const byOwner = new Map();
    for (const item of storedItems) {
        const entry = byOwner.get(item.plugin) || { plugin: item.plugin, name: item.plugin ? (shownName.get(item.plugin) || item.plugin) : '', installed: item.plugin ? shownName.has(item.plugin) : false, count: 0, bytes: 0 };
        entry.count += 1; entry.bytes += item.bytes;
        byOwner.set(item.plugin, entry);
    }
    const stored = {
        count: storedItems.length,
        bytes: storedItems.reduce((sum, item) => sum + item.bytes, 0),
        // 주인별 합계(큰 것부터). plugin이 ''인 줄은 주인을 모르는 것들이다. installed: 그 플러그인이 지금 앱에 있는지.
        owners: [...byOwner.values()].sort((a, b) => b.bytes - a.bytes),
        // 큰 열쇠 60개
        items: storedItems.slice(0, 60).map(item => ({ ...item, name: item.plugin ? (shownName.get(item.plugin) || item.plugin) : '' })),
    };

    const grouped = new Set(['characters', ...GROUPS.map(group => group.key)]);
    const rest = Object.entries(source).filter(([key]) => !grouped.has(key)).map(([key, value]) => ({ key, bytes: bytesOf(value) })).sort((a, b) => b.bytes - a.bytes);
    const restBytes = rest.reduce((sum, item) => sum + item.bytes, 0);

    return {
        bytes: botBytes + groups.reduce((sum, group) => sum + group.bytes, 0) + restBytes,
        bots: { count: bots.length, bytes: botBytes, items: bots },
        groups,
        // Settings and everything else: only the keys that are worth a line.
        rest: { count: rest.length, bytes: restBytes, items: rest.filter(item => item.bytes >= 1024).slice(0, 12) },
        // 위의 rest 안에 든 pluginCustomStorage를 펼친 것(합계에 다시 더하지 않는다).
        stored,
    };
}

module.exports = { measureDatabase, asReceived, bytesOf };
