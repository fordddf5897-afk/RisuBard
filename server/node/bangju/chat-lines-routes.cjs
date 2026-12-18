'use strict';

// 방주: 작품 하나의 대화마다 "마지막 메시지"를 한 번에 알려 준다. 읽기만 한다 — 아무것도 옮기거나 지우거나 고치지 않는다.
//
//   GET /api/bangju/chat-lines/:chaId   (로그인 필요)
//     → { ready: true, known, listed, more, chats: [
//           { id, state: 'last', lastMessage: { role, data, time?, saying?, name? } }   마지막 메시지가 있다
//           { id, state: 'empty', why? }                                             메시지가 없다(why: 'no-files' = 대화 파일이 아예 없다)
//           { id, state: 'unread', why }                                              읽지 못했다(앱이 RisuBard의 길로 그 대화만 다시 묻는다)
//       ] }
//     → { ready: false }    지금은 파일에서 바로 읽을 수 없는 상태다(앱이 RisuBard의 길로 묻는다)
//
// 왜 있나 (2026-12-18 사용자의 복사본에서 잰 것):
//   간편 모드의 작품 화면은 "대화 기록"을 그리려고 대화마다 RisuBard의 /api/chat-preview를 한 번씩 물었다.
//   그 길은 대부분 3~17ms에 답하지만, 서버의 색인에서 바로 읽지 못하는 대화(사용자의 자료에서는 메시지가 없는 대화였다)는
//   "예비 길"로 넘어가 저장 자료 전체를 다시 풀어 읽는다 — 111MB짜리 자료에서 3.1~3.3초. 그동안 서버는 다른 일을 못 하고,
//   작품 화면은 그 한 대화를 기다리느라 대화 기록과 "이어하기" 버튼을 3~5초 늦게 보여 줬다. 30초 뒤에 다시 열면 또 그랬다.
//
// 사용자의 자료에서 느렸던 대화는 "껍데기뿐인 대화"였다: 목록에 이름만 있고 서버에 내용이 한 번도 저장된 적 없는 대화
// (봇을 가져올 때 앱이 만들어 두는 빈 대화가 그렇다). RisuBard의 미리보기 길은 그런 대화를 메모리에서도 파일에서도 찾지 못해
// 매번 전체를 풀어 읽는다.
//
// 그래서 여기서는 RisuBard가 답을 찾는 두 곳을 같은 순서로 보되, 예비 길(전체를 풀어 읽기)로는 절대 넘어가지 않는다.
//   1) 서버가 그 대화를 메모리에 들고 있으면(방금 쓰던 대화) 그것이 가장 새것이다.
//   2) 아니면 RisuBard가 빠른 길에서 쓰는 바로 그 함수(loadIndexedChatPreview: 대화 정보 파일과 메시지 파일의 끝만 읽는다).
//   3) 둘 다 아니면: 파일이 아예 없으면 "비어 있음", 그 밖에는 "못 읽었다"고만 답한다.
// 무엇을 보여 줄지는 앱이 정한다(chatLines.ts).
//
// filesReady(연결 줄이 넘겨 준다)는 가벼운 두 가지만 본다: 서버가 파일에서 읽는 상태인가, 옛 저장 방식에서 옮기기가 끝났는가.
// RisuBard의 빠른 길은 여기에 더해 "바깥에서 누가 파일을 고쳤나"(hasExternalChanges)도 보는데, 그것은 **모든 봇의 모든
// 파일을 훑는 일**이다. 처음(g32)에는 그것까지 불렀다가, 2026-12-18 사용자의 NAS에서 대화를 한 뒤의 첫 요청이 6.6초·10초
// 걸리고 그동안 서버가 다른 요청에 답하지 못하는 것을 쟀다(시험 서버에서도 이 길이 쓰는 시간의 95%가 그 훑기였다).
// 그래서 부르지 않는다. 손으로 고친 파일이 있는 드문 때에 이 길이 읽는 것은 "대화의 마지막 한 줄"뿐이고, 읽는 함수들은
// 파일이 어긋나 있으면 스스로 오류를 낸다(그 대화는 '못 읽음'으로 답한다). 이 길에서는 파일을 통째로 훑는 일을 하지 않는다.

const { createChatPreview } = require('../chat-content-page.cjs');

/** The work's page shows at most this many chats (EasyWorkDetail asks for the first 60). */
const LIMIT = 60;
/** After this many chats the server takes other requests before going on. */
const YIELD_EVERY = 8;

/**
 * liveChat(chaId, chatId): the chat as the server holds it in memory right now, or null.
 * isCold(chat): the chat's messages were put away elsewhere (RisuBard shows no message for such a chat rather than bringing them back).
 */
async function readChatLines({ repository, liveChat = () => null, isCold = () => false }, chaId) {
    const index = repository.loadSidebarIndex();
    const summary = (Array.isArray(index?.characters) ? index.characters : []).find(character => character && character.id === chaId);
    const listed = Array.isArray(summary?.chats) ? summary.chats : [];
    const chats = [];
    const tell = (id, preview) => { chats.push(preview.lastMessage ? { id, state: 'last', lastMessage: preview.lastMessage } : { id, state: 'empty' }); };
    for (let at = 0; at < listed.length && at < LIMIT; at += 1) {
        const id = listed[at]?.id;
        if (typeof id !== 'string' || !id) continue;
        try {
            const held = liveChat(chaId, id);
            if (held && typeof held === 'object') {
                const messages = Array.isArray(held.message) && !isCold(held) ? held.message : [];
                tell(id, createChatPreview(held, messages[messages.length - 1] ?? null));
            } else {
                const preview = repository.loadIndexedChatPreview(chaId, at);
                // (the list changed between two looks: this chat is not what stands at that place any more)
                if (!preview || preview.id !== id) chats.push({ id, state: 'unread', why: 'moved' });
                else tell(id, preview);
            }
        } catch (error) {
            // no files at all for a chat of the list: nothing was ever stored for it
            if (error?.code === 'ENOENT') chats.push({ id, state: 'empty', why: 'no-files' });
            else chats.push({ id, state: 'unread', why: String(error?.code || error?.name || 'error').slice(0, 40) });
        }
        if ((at + 1) % YIELD_EVERY === 0) await new Promise(resolve => setImmediate(resolve));
    }
    return { ready: true, known: Boolean(summary), listed: listed.length, more: listed.length > LIMIT, chats };
}

function registerBangjuChatLinesRoutes(app, { auth, repository, liveChat, isCold, filesReady, logger }) {
    app.get('/api/bangju/chat-lines/:chaId', async (req, res) => {
        if (!await auth(req, res)) return;
        res.set('Cache-Control', 'no-store');
        try {
            let now = false;
            try { now = filesReady() === true; } catch { now = false; }
            if (!now) { res.json({ ready: false }); return; }
            res.json(await readChatLines({ repository, liveChat, isCold }, String(req.params.chaId || '')));
        } catch (error) {
            // (the list itself could not be read: the app asks the old way, which has its own ways around)
            logger?.warn?.('[Bangju chat lines] The list of chats could not be read from the files (the app asks the other way)', error?.code || error?.name);
            res.json({ ready: false });
        }
    });
}

module.exports = { registerBangjuChatLinesRoutes, readChatLines, LIMIT };
