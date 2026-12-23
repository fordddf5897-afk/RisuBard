'use strict';
// 앱을 여는 데 걸린 시간을 모으는 길(server/node/bangju/startup-routes.cjs, g40).
//   - 14일이 지난 것은 받지 않고, 있던 것도 지우는지(읽을 때, 서버가 켜질 때)  - 같은 줄을 두 번 보내도 한 번만 적는지
//   - 정해 둔 낱말과 숫자가 아닌 것은 적지 않는지(주소·이름 같은 것이 따라 들어가지 않는지)  - 로그인 없이는 안 되는지
//   - 앱의 저장 자료와 앱의 백업에는 들어가지 않는지
// 사용: node t37.cjs <base> <root>
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { client } = require('./h.cjs');
const { createStartupLog, KEEP_DAYS } = require('../../server/node/bangju/startup-routes.cjs');
const { listCanonicalBackupEntries } = require('../../server/node/canonical-backup-inventory.cjs');
const [base, root] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const DAY = 86400000;
const run = (at, more = {}) => ({ at, totalMs: 12000, bytes: 5000000, receiveMs: 3000, asleepMs: 0, ...more });

(async () => {
    // --- the record by itself, with the clock in hand
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'bangju-t37-'));
    const own = path.join(folder, 'bangju/startup-log.json');
    const quiet = { warn() {} };
    const log = createStartupLog({ file: own, logger: quiet });
    const now = 1_790_000_000_000;
    ok('it starts empty, and reading makes no file', log.list(now).length === 0 && !fs.existsSync(own));
    const first = log.add({ device: 'phone-android', route: 'tailscale', runs: [run(now), run(now - 13 * DAY), run(now - 15 * DAY), run(now + 3 * DAY)] }, now);
    ok('it keeps fourteen days: an older start, and one from the future, are not taken', KEEP_DAYS === 14 && first.added === 2 && log.list(now).map(one => one.at).join() === `${now},${now - 13 * DAY}`, JSON.stringify(first));
    const again = log.add({ device: 'phone-android', route: 'tailscale', runs: [run(now), run(now + 1000)] }, now + 1000);
    ok('a line sent twice is written once', again.added === 1 && log.list(now + 1000).length === 3);
    const later = log.list(now + 2 * DAY);
    ok('two days later the oldest is gone, from the file too', later.length === 2 && JSON.parse(fs.readFileSync(own, 'utf8')).runs.length === 2, String(later.length));
    ok('after fourteen days nothing is left', log.list(now + 15 * DAY).length === 0 && JSON.parse(fs.readFileSync(own, 'utf8')).runs.length === 0);
    log.add({ device: 'pc-windows', route: 'home', runs: [{ ...run(now), host: '192.168.0.7', name: 'Bot 0001', totalMs: 12000.4, bytes: 'many' }] }, now);
    ok('only the five numbers and the two words are written: anything else sent along is left out', JSON.stringify(JSON.parse(fs.readFileSync(own, 'utf8')).runs) === JSON.stringify([{ at: now, totalMs: 12000, bytes: 0, receiveMs: 3000, asleepMs: 0, device: 'pc-windows', route: 'home' }]), fs.readFileSync(own, 'utf8'));
    // (g43) a start told while it was still going on, and what comes after it
    const steps = createStartupLog({ file: path.join(folder, 'bangju/steps.json'), logger: quiet });
    const phone = more => steps.add({ device: 'phone-android', route: 'tailscale', runs: [run(now, { began: now - 9000, ...more })] }, now).added;
    const lines = () => steps.list(now).map(one => `${one.totalMs}${one.unfinished ? '…' : ''}`).join();
    const story = [phone({ totalMs: 5000, unfinished: true }), lines(), phone({ totalMs: 9000, unfinished: true, at: now + 1 }), lines(), phone({ totalMs: 7000, unfinished: true, at: now + 2 }), lines(), phone({ totalMs: 21000, waitedMs: 3000, at: now + 3 }), lines(), phone({ totalMs: 30000, unfinished: true, at: now + 4 }), lines()];
    ok('a start that is still going on is one line: a later word takes the place of an earlier one, and "ready" is the last word', story.join('|') === '1|5000…|1|9000…|0|9000…|1|21000|0|21000' && steps.list(now)[0].waitedMs === 3000, story.join('|'));
    ok('another start of the same phone is a line of its own', steps.add({ device: 'phone-android', route: 'tailscale', runs: [run(now + 5, { began: now, unfinished: 'yes' })] }, now).added === 1 && steps.list(now).length === 2 && !('unfinished' in steps.list(now)[0]));
    fs.writeFileSync(own, '{broken');
    ok('a damaged file is a new start, not an error', log.list(now).length === 0 && log.add({ device: 'pc', route: 'this', runs: [run(now)] }, now).added === 1);
    const refused = [{ device: 'toaster', route: 'home', runs: [run(now)] }, { device: 'pc', route: '192.168.0.7', runs: [run(now)] }, { device: 'pc', route: 'home', runs: [] }, { device: 'pc', route: 'home', runs: Array(61).fill(run(now)) }, {}]
        .map(body => { try { log.add(body, now); return false; } catch { return true; } });
    ok('an unknown device or way in, no runs, or too many are refused', refused.every(Boolean), refused.join());
    fs.rmSync(folder, { recursive: true, force: true });

    // --- on the server
    const bare = [await fetch(`${base}/api/bangju/startup`), await fetch(`${base}/api/bangju/startup/add`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ device: 'pc', route: 'home', runs: [run(Date.now())] }) }), await fetch(`${base}/api/bangju/startup/clear`, { method: 'POST' })];
    ok('nothing of it without signing in', bare.every(answer => answer.status >= 400), bare.map(answer => answer.status).join());
    const api = await client(base).login();
    const before = await api.readDb();
    const today = Date.now();
    const sent = await api.post('/api/bangju/startup/add', { device: 'phone-android', route: 'tailscale', runs: [run(today), run(today - DAY)] });
    const got = await api.get('/api/bangju/startup');
    ok('a device sends its starts and any device reads them, the newest first', sent.json.added === 2 && got.json.days === 14 && got.json.runs.length === 2 && got.json.runs[0].at === today && got.json.runs[0].route === 'tailscale', got.text);
    const wrong = await api.post('/api/bangju/startup/add', { device: 'phone-android', route: 'nas.tail1234.ts.net', runs: [run(today)] });
    ok('an address in the place of the way in is refused', wrong.status === 400 && !fs.readFileSync(path.join(root, 'bangju/startup-log.json'), 'utf8').includes('ts.net'), String(wrong.status));
    const entries = (await listCanonicalBackupEntries(root)).map(entry => entry.sortKey);
    ok('it is not in the app\'s save data nor in its backup', (await api.readDb()).etag === before.etag && !entries.some(name => name.includes('startup-log')));
    const cleared = await api.post('/api/bangju/startup/clear', {});
    ok('clearing takes everything away', cleared.json.cleared === 2 && (await api.get('/api/bangju/startup')).json.runs.length === 0);
})().catch(error => { console.error('TEST CRASHED', error); process.exit(1); });
