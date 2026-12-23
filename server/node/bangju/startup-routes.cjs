'use strict';

// 방주: "앱을 여는 데 걸린 시간"을 기기마다 받아 NAS에 모아 둔다(2026-12-22 사용자 요청: 휴대폰의 기록을 PC에서 보려고).
//
//   POST /api/bangju/startup/add    { device, route, runs: [{ at, totalMs, bytes, receiveMs, asleepMs, waitedMs?, began?, unfinished? }] } → { added }
//   GET  /api/bangju/startup        → { days, runs: [{ at, totalMs, bytes, receiveMs, asleepMs, device, route }] } (새것부터)
//   POST /api/bangju/startup/clear  → { cleared }
//   (전부 로그인 필요)
//
// (g43) unfinished: 앱이 다 켜지기 전에 온 소식("아직 여는 중"). 같은 때(began)에 시작한 것이 나중에 다 켜지면 그 줄이 바뀐다.
//   끝까지 못 켜졌으면 그대로 남아서, 휴대폰에서 못 연 것도 PC에서 보인다.
// 적는 것: 숫자 몇 개(시각, 걸린 시간, 받은 양 …), 기기의 종류(휴대폰·태블릿·컴퓨터와 운영체제), 어느 길로 열었나(테일스케일·집 안·바깥 …).
// 적지 않는 것: 접속한 주소, 기기의 번호나 이름, 작품·대화의 이름이나 내용. 정해 둔 낱말이 아닌 것은 받지 않는다.
// 남기는 기간: 14일(사용자가 정함). 읽거나 적을 때, 서버가 켜질 때, 그리고 열두 시간마다 지난 것을 지운다.
// 두는 곳: 자료 폴더의 bangju/startup-log.json 하나. 앱의 자료에는 손대지 않고, 잃어도 되는 기록이라 앱의 백업에도 넣지 않는다.
const fs = require('node:fs');
const path = require('node:path');

const DAY = 24 * 60 * 60 * 1000;
const KEEP_DAYS = 14;
const MAX_RUNS = 3000;
const MAX_SENT = 60;
const VERSION = 1;
const DEVICES = new Set(['phone-android', 'phone-ios', 'phone', 'tablet', 'pc-windows', 'pc-mac', 'pc-linux', 'pc']);
const ROUTES = new Set(['tailscale', 'home', 'name', 'outside', 'this']);

const whole = value => (typeof value === 'number' && Number.isFinite(value) && value > 0 && value < 1e15 ? Math.round(value) : 0);

/** One run as it is kept; null when it is not one, is older than the days kept, or lies in the future. */
function cleanRun(value, device, route, now) {
    if (!value || typeof value !== 'object') return null;
    const run = { at: whole(value.at), totalMs: whole(value.totalMs), bytes: whole(value.bytes), receiveMs: whole(value.receiveMs), asleepMs: whole(value.asleepMs), device, route };
    if (!run.at || !run.totalMs) return null;
    if (whole(value.waitedMs)) run.waitedMs = whole(value.waitedMs);
    if (whole(value.began)) run.began = whole(value.began);
    if (value.unfinished === true) run.unfinished = true;
    if (run.at < now - KEEP_DAYS * DAY || run.at > now + DAY) return null;
    return run;
}

function createStartupLog({ file, logger = console }) {
    const sameRun = run => `${run.at}:${run.totalMs}:${run.device}`;

    function read(now) {
        let kept;
        try { kept = JSON.parse(fs.readFileSync(file, 'utf8')); }
        catch (error) {
            if (error?.code !== 'ENOENT') logger.warn?.('[Bangju startup] the record could not be read; starting a new one', error?.message || error);
            return { runs: [], stale: false };
        }
        const all = Array.isArray(kept?.runs) ? kept.runs : [];
        const runs = all.filter(run => DEVICES.has(run?.device) && ROUTES.has(run?.route)).map(run => cleanRun(run, run.device, run.route, now)).filter(Boolean);
        return { runs, stale: runs.length !== all.length };
    }
    function write(runs) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const temporary = `${file}.${process.pid}.tmp`;
        fs.writeFileSync(temporary, JSON.stringify({ version: VERSION, runs }));
        fs.renameSync(temporary, file);
    }

    /** The runs of the last days, newest first. Older ones are taken out of the file as well. */
    function list(now = Date.now()) {
        const { runs, stale } = read(now);
        if (stale) write(runs);
        return runs.sort((a, b) => b.at - a.at);
    }

    /** Adds the runs of one device. One that is there already (sent twice after a broken connection) is not added again. */
    function add({ device, route, runs }, now = Date.now()) {
        if (!DEVICES.has(device) || !ROUTES.has(route)) throw new Error('Unknown device or route');
        if (!Array.isArray(runs) || !runs.length || runs.length > MAX_SENT) throw new Error(`runs must hold 1 to ${MAX_SENT} runs`);
        const kept = list(now);
        const seen = new Set(kept.map(sameRun));
        let added = 0;
        for (const value of runs) {
            const run = cleanRun(value, device, route, now);
            if (!run || seen.has(sameRun(run))) continue;
            // the same start told before: "still opening" gives way to a later word, and "ready" is the last word
            const twin = run.began ? kept.findIndex(old => old.began === run.began && old.device === run.device) : -1;
            if (twin >= 0) {
                if (!kept[twin].unfinished || (run.unfinished && run.totalMs <= kept[twin].totalMs)) continue;
                kept[twin] = run;
                added += 1;
                continue;
            }
            seen.add(sameRun(run));
            kept.push(run);
            added += 1;
        }
        if (added) write(kept.sort((a, b) => b.at - a.at).slice(0, MAX_RUNS));
        return { added };
    }

    function clear() {
        const cleared = read(Date.now()).runs.length;
        fs.rmSync(file, { force: true });
        return { cleared };
    }

    return { list, add, clear };
}

function registerBangjuStartupRoutes(app, { auth, dataRoot, logger }) {
    const log = createStartupLog({ file: path.join(dataRoot, 'bangju', 'startup-log.json'), logger });
    const tidy = () => { try { log.list(); } catch (error) { logger?.warn?.('[Bangju startup] old lines could not be taken out', error?.message || error); } };
    tidy();
    setInterval(tidy, 12 * 60 * 60 * 1000).unref?.();

    const answer = async (req, res, work) => {
        if (!await auth(req, res)) return;
        res.set('Cache-Control', 'no-store');
        try { res.json(work()); }
        catch (error) {
            const bad = /^(Unknown device|runs must)/.test(String(error?.message));
            if (!bad) logger?.warn?.('[Bangju startup] failed', error);
            res.status(bad ? 400 : 500).json({ error: String(error?.message || error) });
        }
    };
    app.get('/api/bangju/startup', (req, res) => answer(req, res, () => ({ days: KEEP_DAYS, runs: log.list() })));
    app.post('/api/bangju/startup/add', (req, res) => answer(req, res, () => log.add(req.body || {})));
    app.post('/api/bangju/startup/clear', (req, res) => answer(req, res, () => log.clear()));
}

module.exports = { registerBangjuStartupRoutes, createStartupLog, KEEP_DAYS, DEVICES, ROUTES };
