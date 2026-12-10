'use strict';

// 방주: 채팅에 값이 든 변수의 "이름"을 봇마다 알려 준다. 읽기만 한다 — 아무것도 옮기거나 지우거나 고치지 않는다.
// 변수의 값은 내보내지 않는다(이름과 개수뿐).
//
//   GET /api/bangju/chat-vars   (로그인 필요)
//     → { readAt, characters: { <봇 id>: { chats, liveChats, names: [...] } }, unread }
//
// 왜 서버가 하나: 앱은 채팅의 내용을 그 채팅을 열 때만 받는다(평소에는 이름만 든 껍데기를 들고 있다).
// 그래서 "어느 채팅에 변수 값이 들어 있는가"는 디스크의 채팅 파일을 읽을 수 있는 서버만 안다.
// 채팅마다 작은 파일(metadata.json) 하나만 읽고, 대화 내용(messages.jsonl)은 읽지 않는다.
// 방금 바뀐 값은 서버가 디스크에 적기 전이면 몇 초 늦게 보일 수 있다(세는 데에는 지장이 없다).

const fs = require('node:fs');
const path = require('node:path');

const STATE_PREFIX = '$';
// 방주가 스스로 채팅에 적는 값(프리셋 노트 스위치). 봇의 변수가 아니므로 세지 않는다.
const OWN_PREFIX = 'bangju_';
const READ_AT_ONCE = 8;

/** Names of the chat variables holding a value in one chat's stored state. */
function stateNames(state) {
    if (!state || typeof state !== 'object' || Array.isArray(state)) return [];
    const names = [];
    for (const key of Object.keys(state)) {
        if (!key.startsWith(STATE_PREFIX) || key.length === STATE_PREFIX.length) continue;
        const value = state[key];
        if (value === undefined || value === null) continue;
        const name = key.slice(STATE_PREFIX.length);
        if (name.startsWith(OWN_PREFIX)) continue;
        names.push(name);
    }
    return names;
}

async function readChatVars({ repository, dataRoot }) {
    const index = repository.loadSidebarIndex();
    const characters = {};
    const jobs = [];
    let unread = 0;
    for (const character of Array.isArray(index?.characters) ? index.characters : []) {
        if (!character || typeof character.id !== 'string' || !character.id) continue;
        const wanted = new Set((Array.isArray(character.chats) ? character.chats : []).map(chat => chat?.id).filter(id => typeof id === 'string' && id));
        const found = { chats: wanted.size, liveChats: 0, names: new Set() };
        characters[character.id] = found;
        if (!wanted.size) continue;
        let folder = '';
        try { folder = path.join(dataRoot, repository.characterDirectoryPath(character.id), 'chats'); } catch { unread += wanted.size; continue; }
        let entries = [];
        try { entries = await fs.promises.readdir(folder, { withFileTypes: true }); } catch { unread += wanted.size; continue; }
        const seen = { count: 0 };
        for (const entry of entries) {
            if (entry.isDirectory()) jobs.push({ found, wanted, seen, file: path.join(folder, entry.name, 'metadata.json') });
        }
        found.seen = seen;
    }
    // a few files at a time, so that the server goes on answering other requests meanwhile
    let next = 0;
    async function worker() {
        while (next < jobs.length) {
            const job = jobs[next++];
            let chat = null;
            try { chat = JSON.parse(await fs.promises.readFile(job.file, 'utf8')); } catch { continue; }
            // a folder left behind by a chat that is no longer in the list is not counted
            if (!chat || typeof chat.id !== 'string' || !job.wanted.has(chat.id)) continue;
            job.seen.count++;
            const names = stateNames(chat.scriptstate);
            if (!names.length) continue;
            job.found.liveChats++;
            for (const name of names) job.found.names.add(name);
        }
    }
    await Promise.all(Array.from({ length: Math.min(READ_AT_ONCE, jobs.length) }, worker));
    for (const found of Object.values(characters)) {
        if (found.seen) { unread += Math.max(0, found.chats - found.seen.count); delete found.seen; }
        found.names = [...found.names];
    }
    return { readAt: new Date().toISOString(), characters, unread };
}

function registerBangjuVarsRoutes(app, { auth, repository, dataRoot, logger }) {
    // 세는 일은 채팅 파일을 모두 한 번씩 읽는다. 버튼을 여러 번 눌러도 한 번만 돌게, 도는 중이면 그 결과를 같이 기다린다.
    let running = null;
    app.get('/api/bangju/chat-vars', async (req, res) => {
        if (!await auth(req, res)) return;
        try {
            running ??= readChatVars({ repository, dataRoot }).finally(() => { running = null; });
            res.set('Cache-Control', 'no-store').json(await running);
        } catch (error) {
            logger?.error?.('[Bangju vars] Reading the chat variables failed', error);
            res.status(500).set('Cache-Control', 'no-store').json({ error: '채팅에 든 값을 읽는 중에 오류가 났습니다.' });
        }
    });
}

module.exports = { registerBangjuVarsRoutes, readChatVars, stateNames };
