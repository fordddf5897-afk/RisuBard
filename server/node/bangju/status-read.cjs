'use strict';

// 방주(g51): "상태창 찾기"가 볼 글을 봇마다 모아 준다. 읽기만 한다 — 봇도 대화도 옮기거나 고치지 않고, 어디에도 적지 않는다.
// 보관함의 봇을 꺼내지 않고 볼 수 있게, 쓰는 봇과 보관된 봇의 파일을 똑같이 읽는다.
//
//   GET  /api/bangju/status-find              (로그인 필요)
//     → { active: [{ id, name }], archived: [{ id, name }] }          볼 봇의 목록(휴지통의 것은 빠진다)
//   POST /api/bangju/status-find { place: 'active' | 'archived', ids }  (한 번에 LIMIT개까지)
//     → { bots: [{ id, chaId, group?, scripts: [{ name, in, out, type }], back, first: [...], answers: [...], code: [...], told, modules, chat, chatModules }], unread: [id] }
//       chat: 답을 읽은 대화의 아이디(답이 있는 대화가 없으면 ''), chatModules: 그 대화에만 묶은 모듈
//
// 상태창인지 아닌지는 여기서 정하지 않는다. 앱의 "상태" 탭과 같은 규칙(statusFind.ts)으로 화면이 정한다(statusHunt.ts).
// 그래서 여기서는 그 규칙이 볼 만한 것만 추린다: 꾸미는 정규식, 배경, 첫 메시지, 마지막 대화의 마지막 답들, 그리는 코드.
// 설명과 로어북은 통째로 보내지 않는다. "상태창을 적어라" 같은 말이 있는지(told)만 본다.

const fs = require('node:fs');
const path = require('node:path');

/** Bots in one request. */
const LIMIT = 40;
const READ_AT_ONCE = 4;
const ANSWERS = 3;
/** The end of a chat that is read for its last answers. */
const TAIL_BYTES = 512 * 1024;
/** Chats looked into (newest first) until one has an answer. */
const CHATS_TRIED = 3;
const TEXT_MOST = 24000;
const CODE_MOST = 300000;
const SCRIPTS_MOST = 400;

// "상태창", "status window" …: the instructions tell the model to write one.
const TOLD = /상태\s?창|스탯\s?창|상태\s?(?:표시|패널)|상태바(?=[를는가에의\s:：\]])|status\s?(?:window|panel|bar|board|block|interface|screen)|stat(?:s|us)?\s?box|info\s?(?:box|block|panel)|ステータス(?:ウィンドウ|画面|バー|欄)|状态栏|状態欄/i;

/** RisuBard puts the messages of a chat not used for long away elsewhere and leaves this mark in their place. */
const COLD = '\uEF01COLDSTORAGE';

const listOf = value => (Array.isArray(value) ? value : []);
const textOf = value => (typeof value === 'string' ? value : '');
/** The two ends of a long text: a status window stands at one of them. */
const ends = text => (text.length <= TEXT_MOST ? text : `${text.slice(0, TEXT_MOST / 3)}\n\n${text.slice(-TEXT_MOST * 2 / 3)}`);
/** Without what stands between two marks. (a search that goes to the end of the text for each opening without a closing would keep the server busy for seconds with an odd card: after one without a closing there is none for the later ones either) */
function cut(text, open, close) {
    let left = '';
    let from = 0;
    open.lastIndex = 0;
    for (let start = open.exec(text); start; start = open.exec(text)) {
        close.lastIndex = open.lastIndex;
        if (!close.exec(text)) break;
        left += text.slice(from, start.index);
        from = open.lastIndex = close.lastIndex;
    }
    return left + text.slice(from);
}
/** Without what only makes it heavy: styles, scripts, pictures written out as text. */
function lighten(html) {
    const text = textOf(html).replace(/data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, '');
    return cut(cut(text, /<style\b/gi, /<\/style\s*>/gi), /<script\b/gi, /<\/script\s*>/gi).replace(/\sstyle\s*=\s*(?:"[^"]*"|'[^']*')/gi, '');
}

/** What a card holds that could draw a status window. */
function materialOf(card) {
    const scripts = [];
    for (const script of listOf(card?.customscript)) {
        if (!script || (script.type !== 'editdisplay' && script.type !== 'editoutput') || typeof script.out !== 'string' || scripts.length >= SCRIPTS_MOST) continue;
        const out = ends(lighten(script.out));
        if (out.trim().length > 3) scripts.push({ name: textOf(script.comment).slice(0, 80), in: textOf(script.in).slice(0, 600), out, type: script.type });
    }
    const code = [];
    let left = CODE_MOST;
    const keep = text => { if (left > 0 && text.length > 20) { code.push(text.slice(0, left)); left -= text.length; } };
    for (const trigger of listOf(card?.triggerscript)) {
        for (const effect of listOf(trigger?.effect)) {
            if (!effect || typeof effect !== 'object') continue;
            if (effect.type === 'triggerlua' || effect.type === 'triggercode') { keep(textOf(effect.code)); continue; }
            // (a trigger made of blocks: the HTML stands in its values)
            for (const value of Object.values(effect)) if (typeof value === 'string' && /<[a-z]/i.test(value)) keep(`${JSON.stringify(lighten(value))}\n`);
        }
    }
    const telling = [card?.desc, card?.systemPrompt, card?.postHistoryInstructions, card?.replaceGlobalNote, card?.additionalText, card?.exampleMessage, ...listOf(card?.globalLore).map(entry => entry?.content)];
    return {
        chaId: textOf(card?.chaId),
        ...(card?.type === 'group' ? { group: true } : {}),
        scripts,
        back: ends(lighten(card?.backgroundHTML)),
        first: [card?.firstMessage, ...listOf(card?.alternateGreetings).slice(0, 2)].map(textOf).filter(text => text.trim()).map(text => ends(lighten(text))),
        code,
        told: telling.some(text => typeof text === 'string' && TOLD.test(text)),
        modules: listOf(card?.modules).filter(id => typeof id === 'string'),
    };
}

/** The last answers in the end of a chat's file, newest first. */
function answersIn(text, whole) {
    const lines = text.split('\n');
    // (the first line of a piece from the middle of a file is cut)
    if (!whole) lines.shift();
    const answers = [];
    for (let at = lines.length - 1; at >= 0 && answers.length < ANSWERS; at -= 1) {
        if (!lines[at].trim()) continue;
        let message = null;
        try { message = JSON.parse(lines[at]); } catch { continue; }
        if (message?.role === 'char' && !message.isComment && !message.disabled && typeof message.data === 'string' && message.data.trim() && !message.data.startsWith(COLD)) answers.push(ends(lighten(message.data)));
    }
    return answers;
}
/** What the chat calls itself, and the modules tied to it alone. */
async function chatOf(folder, name) {
    try {
        const chat = JSON.parse(await fs.promises.readFile(path.join(folder, 'chats', name, 'metadata.json'), 'utf8'));
        return { chat: textOf(chat?.id), chatModules: listOf(chat?.modules).filter(id => typeof id === 'string') };
    } catch { return { chat: '', chatModules: [] }; }
}
/** The last answers of the chat that was written in last, and which chat that is. */
async function lastAnswers(folder) {
    const none = { answers: [], chat: '', chatModules: [] };
    let names = [];
    try { names = (await fs.promises.readdir(path.join(folder, 'chats'), { withFileTypes: true })).filter(entry => entry.isDirectory() && !entry.name.startsWith('.')).map(entry => entry.name); } catch { return none; }
    const files = [];
    for (const name of names) {
        const file = path.join(folder, 'chats', name, 'messages.jsonl');
        try { const stat = await fs.promises.stat(file); if (stat.size > 2) files.push({ name, file, size: stat.size, at: stat.mtimeMs }); } catch { /* a chat without messages */ }
    }
    files.sort((a, b) => b.at - a.at);
    for (const { name, file, size } of files.slice(0, CHATS_TRIED)) {
        let handle = null;
        try {
            handle = await fs.promises.open(file, 'r');
            const length = Math.min(size, TAIL_BYTES);
            const buffer = Buffer.alloc(length);
            await handle.read(buffer, 0, length, size - length);
            const answers = answersIn(buffer.toString('utf8'), length === size);
            if (answers.length) return { answers, ...await chatOf(folder, name) };
        } catch { /* the next chat */ } finally { await handle?.close().catch(() => {}); }
    }
    return none;
}

async function readBot(id, folder) {
    const card = JSON.parse(await fs.promises.readFile(path.join(folder, 'metadata.json'), 'utf8'));
    const material = materialOf(card);
    return { id, ...material, ...(material.group ? { answers: [], chat: '', chatModules: [] } : await lastAnswers(folder)) };
}

/** folderOf(id): where that bot's files are, or '' when it is not there (any more). */
async function readBots(ids, folderOf) {
    const bots = [];
    const unread = [];
    let next = 0;
    const worker = async () => {
        while (next < ids.length) {
            const at = next; next += 1;
            try {
                const folder = folderOf(ids[at]);
                if (!folder) throw new Error('not there');
                bots[at] = await readBot(ids[at], folder);
            } catch { unread.push(ids[at]); }
        }
    };
    await Promise.all(Array.from({ length: Math.min(READ_AT_ONCE, ids.length) }, worker));
    return { bots: bots.filter(Boolean), unread };
}

function registerBangjuStatusRoutes(app, { auth, archive, activeEntries, activeFolders, logger }) {
    const failed = (res, error) => {
        logger?.error?.('[Bangju status] Reading the bots failed', error);
        if (!res.headersSent) res.status(500).json({ error: '봇을 읽는 중에 오류가 났습니다.' });
    };
    app.get('/api/bangju/status-find', async (req, res) => {
        if (!await auth(req, res)) return;
        res.set('Cache-Control', 'no-store');
        try {
            const stored = archive.listArchived();
            res.json({
                active: activeEntries(stored).map(entry => ({ id: entry.id, name: textOf(entry.name) })),
                archived: stored.map(entry => ({ id: entry.id, name: textOf(entry.name) || String(entry.directory || '') })),
            });
        } catch (error) { failed(res, error); }
    });
    app.post('/api/bangju/status-find', async (req, res) => {
        if (!await auth(req, res)) return;
        res.set('Cache-Control', 'no-store');
        const { place, ids } = req.body || {};
        if ((place !== 'active' && place !== 'archived') || !Array.isArray(ids) || !ids.length || ids.length > LIMIT || ids.some(id => typeof id !== 'string' || !id || id.length > 200)) {
            return res.status(400).json({ error: `place and ids (1 to ${LIMIT}) are required` });
        }
        try {
            let folderOf;
            if (place === 'active') folderOf = activeFolders();
            else {
                const stored = new Map(archive.listArchived().map(entry => [entry.id, entry]));
                folderOf = id => (stored.has(id) ? path.dirname(archive.archivedCardFile(stored.get(id))) : '');
            }
            res.json(await readBots(ids, folderOf));
        } catch (error) { failed(res, error); }
    });
}

module.exports = { registerBangjuStatusRoutes, readBots, materialOf, answersIn, LIMIT, TOLD };
