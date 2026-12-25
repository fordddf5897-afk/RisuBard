'use strict';
// 방주(g52): 열린 화면의 장부. "봇을 옮긴 뒤에 목록을 받아 간 화면"만 저장할 수 있게 한다.
//
// 앱은 봇 목록 전체를 화면마다 들고 있다가 통째로 저장한다. 그래서 방주가 앱 밖에서 봇을 넣고 뺀 뒤에는, 그 전에 열려 있던
// 화면(낡은 화면)의 저장을 받으면 안 된다: 불러온 봇이 지워지거나, 보관한 봇이 빈 채로 다시 생긴다.
// RisuBard의 저장 잠금(session-lock.cjs)이 그 일을 하지만, 기억이 메모리에만 있어 서버를 다시 켜면 사라지고, 화면이
// /api/session을 다시 부르기만 해도(알림 연결을 다시 맺을 때, 내려받기 전에) "방금 연 화면"으로 친다.
// 여기서는 그 잠금을 한 겹 싸서 두 가지를 더한다. 잠금의 규칙은 그대로다.
//   1. 목록이 바뀐 뒤에 목록을 받아 간 화면의 번호를 파일에 적는다. 거기 없는 화면은 낡은 화면이다.
//   2. 번호가 적히는 것은 목록을 실제로 받아 갈 때뿐이다(server.cjs의 /api/read, 저장 대기줄 안). 다시 등록하는 것으로는 안 된다.
//      목록을 달라고 한 뒤 받기까지 사이에 다른 화면의 저장을 받아들였으면 적지 않는다: 그 목록에는 그 저장이 없을 수 있다.
//
// 적는 곳: 자료 폴더의 bangju/open-pages.json. { schemaVersion, changedAt: 목록이 바뀐 때, pages: [화면의 무작위 번호] }
// 앱의 자료가 아니고 백업에도 들어가지 않는다. 파일이 없거나 깨졌으면 안전한 쪽으로 본다: 아무 화면도 받아 간 적이 없는 것으로
// 쳐서, 열려 있던 화면은 한 번 새로 불러와야 한다. 방주의 폴더가 하나도 없는 자료 폴더(방주를 쓴 적이 없는 서버)만 다르다:
// 방주가 목록을 바꾼 적이 없으므로 낡은 화면도 없다(changedAt 0). 그때는 RisuBard의 잠금 그대로다.
//
// 나중에 "두 기기를 같이 쓸 때"까지 넓히려면: 장부의 뜻이 "지금 목록을 들고 있는 화면"이므로, checkWrite가 저장을 받아들일 때
// (passive가 아닐 때) 그 화면만 남기고 나머지를 장부에서 빼면 된다. 그러면 다른 기기에서 고친 뒤의 낡은 화면도 다시 켜거나
// 다시 등록해서 풀리지 않는다. 지금은 방주가 목록을 바꿀 때만 비운다.
const fs = require('node:fs');
const path = require('node:path');

const FILE = path.join('bangju', 'open-pages.json');
const SCHEMA = 1;
// 오래 안 옮기면 새로 연 탭마다 번호가 하나씩 는다. 넘치면 오래된 것부터 잊는다(잊힌 화면은 한 번 새로 불러오면 된다).
const MAX_PAGES = 500;
// 방주가 자료 폴더에 만드는 폴더.
const OURS = ['bangju', path.join('risubard', 'bangju-archive')];
const isId = value => typeof value === 'string' && value.length > 0 && value.length <= 200;

function readRecord(file, logger) {
    let text;
    try { text = fs.readFileSync(file, 'utf8'); }
    catch (error) {
        if (error?.code !== 'ENOENT') logger?.warn?.('[Bangju pages] The record could not be read; every open page has to load again once', error?.message || error);
        return null;
    }
    try {
        const value = JSON.parse(text);
        if (value?.schemaVersion === SCHEMA && Number.isFinite(value.changedAt) && value.changedAt >= 0 && Array.isArray(value.pages) && value.pages.every(isId)) return value;
    } catch { /* said below */ }
    logger?.warn?.('[Bangju pages] The record is damaged; every open page has to load again once');
    return null;
}

function writeRecord(file, value) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temporary = `${file}.${process.pid}.tmp`;
    const descriptor = fs.openSync(temporary, 'w');
    try {
        fs.writeFileSync(descriptor, JSON.stringify(value));
        fs.fsyncSync(descriptor);
    } finally { fs.closeSync(descriptor); }
    fs.renameSync(temporary, file);
    // 이름 바꾸기까지 디스크에 닿게 한다: 이 뒤에 봇 폴더가 움직인다.
    try {
        const directory = fs.openSync(path.dirname(file), 'r');
        try { fs.fsyncSync(directory); } finally { fs.closeSync(directory); }
    } catch { /* not available on some platforms */ }
}

// `lock`: RisuBard's session lock ({ register, checkWrite, peek, revokeAll, activeId }). The answer has the same shape,
// so server.cjs uses it in the lock's place; `asking`, `loaded` and `revokeAll({ strict })` are what is new.
function guardOpenPages(lock, { dataRoot, logger, now = Date.now }) {
    const file = path.join(dataRoot, FILE);
    const kept = readRecord(file, logger);
    const everUsed = () => OURS.some(folder => fs.existsSync(path.join(dataRoot, folder)));
    // 0: 방주가 아직 목록을 바꾼 적이 없다.
    let changedAt = kept ? kept.changedAt : (everUsed() ? now() : 0);
    // In the order they took the list: the first one is the one forgotten first.
    let pages = new Set(kept ? kept.pages.slice(-MAX_PAGES) : []);

    // Saves accepted from pages, counted: the last one, and the last one by any other page than that.
    let count = 0;
    let latest = { by: '', at: 0 };
    let latestByAnother = 0;
    const othersSavedSince = (id, at) => (latest.by === id ? latestByAnother : latest.at) > at;
    function noteSave(id) {
        if (latest.by !== id) latestByAnother = latest.at;
        latest = { by: id, at: ++count };
    }

    const save = () => writeRecord(file, { schemaVersion: SCHEMA, changedAt, pages: [...pages] });
    const trySave = () => {
        try { save(); return true; }
        catch (error) {
            logger?.warn?.('[Bangju pages] The record could not be written; it is only remembered until the server restarts', error?.message || error);
            return false;
        }
    };
    // A request without a page number is a client without session support: the lock lets it through, and so does this.
    const stale = id => changedAt > 0 && isId(id) && !pages.has(id);
    // Settled once, at the start: a page that is open across this restart must not be judged differently at the next one.
    if (!kept) trySave();

    /** Asked the moment a page asks for the list, before that waits its turn in the storage queue. For `loaded`. */
    const asking = () => count;

    /**
     * The page was given the app's list. Called inside the storage queue, right after the reading, so nothing can move in between.
     * `askedAt`: from `asking`. A save accepted since then may still be waiting behind this reading, so the list may lack it:
     * then the page does not count as up to date (the lock itself judges by the moment the page was opened, with the same result).
     */
    function loaded(id, askedAt) {
        if (!stale(id) || othersSavedSince(id, askedAt)) return;
        pages.add(id);
        while (pages.size > MAX_PAGES) pages.delete(pages.values().next().value);
        // What /api/session put off (below): only now is this a page that has just been opened.
        lock.register(id);
        trySave();
    }

    /** A page says hello (also when it only reconnects). A stale one gets nothing for it: it counts once it takes the list. */
    function register(id) {
        if (!stale(id)) lock.register(id);
    }

    function checkWrite(id, userActive) {
        if (stale(id)) return { ok: false };
        const answer = lock.checkWrite(id, userActive);
        if (answer.ok && !answer.passive && isId(id)) noteSave(id);
        return answer;
    }

    function peek(id) {
        return stale(id) ? 'stale' : lock.peek(id);
    }

    /**
     * The list is about to change outside the app: every page that is open now becomes stale.
     * `strict`: throws when that cannot be written down, so the caller can leave the list alone.
     */
    function revokeAll({ strict = false } = {}) {
        const before = { changedAt, pages };
        changedAt = now();
        pages = new Set();
        if (strict) {
            try { save(); }
            catch (error) {
                ({ changedAt, pages } = before);
                throw new Error(`열려 있는 화면을 적어 두는 파일(${FILE})을 쓰지 못해 아무것도 바꾸지 않았습니다: ${String(error?.message || error)}`);
            }
        } else if (!trySave()) {
            // The file still names the pages from before. Without it, every page has to load again after a restart: the safe side.
            try { fs.rmSync(file, { force: true }); } catch { /* nothing more can be done here */ }
        }
        lock.revokeAll();
    }

    return { register, checkWrite, peek, revokeAll, asking, loaded, activeId: () => lock.activeId() };
}

module.exports = { FILE, MAX_PAGES, guardOpenPages };
