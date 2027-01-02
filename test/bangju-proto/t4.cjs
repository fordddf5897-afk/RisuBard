'use strict';
// Interrupted moves: the server stops between steps. Files are arranged by hand while the server is
// down, exactly as each interruption would leave them, then the server is started again. And once for real: it is killed in the
// middle of a move, which shows that the note of what was to be moved is written before the first bot moves.
// Also here: no edit is taken while a batch is left half done, and no bot is moved when files were changed from outside.
const fs = require('node:fs'); const path = require('node:path'); const { execSync } = require('node:child_process');
const { loseFromStore, client } = require('./h.cjs');
const [base, root, port, log] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const stop = () => execSync(`${path.join(__dirname, "stop.sh")} ${port} 9`, { stdio: "pipe" });
const start = () => execSync(`${path.join(__dirname, 'srv.sh')} ${port} ${root} ${log}`, { stdio: 'pipe' }).toString().trim();
// the server itself on this port (killed at a given moment, without the time it takes to start a script)
const serverPid = () => Number(execSync('pgrep -f "node server/node/server.cjs"').toString().trim().split('\n').find(pid => { try { return fs.readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').includes(`PORT=${port}`); } catch { return false; } }));
const keys = () => Object.keys(JSON.parse(fs.readFileSync(path.join(root, 'kv/manifest.json'), 'utf8')).entries);
(async () => {
    let tab = await client(base).login();
    const db0 = (await tab.readDb()).db;
    const list0 = (await tab.get('/api/bangju/archive')).json;
    const a = list0.active.find(c => c.name.startsWith('Bot 0002')), b = list0.active.find(c => c.name.startsWith('Bot 0009'));
    const archiveRoot = path.join(root, 'bangju/archive');
    const storeRoot = path.join(root, 'risubard/bangju-archive');

    // 1) Stopped right after a folder was renamed into the archive: journal still there, index and server list not updated.
    stop();
    fs.mkdirSync(path.join(storeRoot, 'characters'), { recursive: true });
    fs.mkdirSync(archiveRoot, { recursive: true });
    fs.writeFileSync(path.join(archiveRoot, 'journal.json'), JSON.stringify({ schemaVersion: 1, direction: 'archive', startedAt: Date.now(), entries: [{ id: a.id, directory: a.id }, { id: b.id, directory: b.id }] }));
    fs.renameSync(path.join(root, 'characters', a.id), path.join(storeRoot, 'characters', a.id));
    console.log('     (killed the server; moved Bot 0002 by hand, left Bot 0009 where it was, journal left behind)');
    console.log('    ', start());
    tab = await client(base).login();
    const db1 = await tab.readDb();
    ok('server starts and reads its list from the folders', db1.status === 200 && db1.db.characters.length === db0.characters.length - 1 && !db1.db.characters.some(c => c.name.startsWith('Bot 0002')) && db1.db.characters.some(c => c.name === 'Bot 0009'), `characters ${db1.db?.characters?.length ?? db1.body}`);
    const list1 = (await tab.get('/api/bangju/archive')).json;
    ok('archive list rebuilt from the folders', list1.totals.archived === 1 && list1.archived[0].name.startsWith('Bot 0002') && list1.archived[0].id === a.id, JSON.stringify(list1.archived.map(x => ({ name: x.name, id: x.id === a.id }))));
    // The batch was Bot 0002 + Bot 0009; one bot still waits, so the batch is offered for continuing.
    const status1 = (await tab.get('/api/bangju/archive/status')).json;
    ok('the interrupted batch is offered for continuing', fs.existsSync(path.join(archiveRoot, 'journal.json'))
        && status1.interrupted?.direction === 'archive' && status1.interrupted.total === 2 && status1.interrupted.remaining === 1, JSON.stringify(status1.interrupted));
    const everywhere = id => [fs.existsSync(path.join(root, 'characters', id)), fs.existsSync(path.join(storeRoot, 'characters', id))];
    ok('each bot is in exactly one place', everywhere(a.id).filter(Boolean).length === 1 && everywhere(b.id).filter(Boolean).length === 1);
    // Nothing is edited while a batch is left half done.
    const cardOf = id => fs.readFileSync(path.join(storeRoot, 'characters', id, 'metadata.json'), 'utf8');
    const cardBefore = cardOf(a.id);
    const edits = [await tab.post('/api/bangju/archive/tags/edit', { ids: [a.id], mode: 'add', tags: ['이른'] }), await tab.post('/api/bangju/archive/makers/edit', { ids: [a.id], change: { set: { realm: 'x' } } }), await tab.post('/api/bangju/archive/trash', { ids: [a.id] })];
    ok('while a batch is left half done, edits and the trash are refused and the bot is untouched', edits.every(answer => answer.status === 409 && answer.json.code === 'BANGJU_ARCHIVE_INTERRUPTED') && cardOf(a.id) === cardBefore, edits.map(answer => `${answer.status} ${answer.json?.code}`).join());
    // Continue what was left of the interrupted batch: Bot 0009 follows Bot 0002 into the archive.
    const resumed = await tab.post('/api/bangju/archive/move', { resume: true });
    const status2 = (await tab.get('/api/bangju/archive/status')).json;
    ok('continuing the batch archives the bot that was left', resumed.status === 200 && resumed.json.direction === 'archive' && resumed.json.moved.length === 1 && resumed.json.moved[0] === b.id
        && status2.interrupted === null && !fs.existsSync(path.join(archiveRoot, 'journal.json')), JSON.stringify({ status: resumed.status, moved: resumed.json?.moved?.length, interrupted: status2.interrupted }));
    const none = await tab.post('/api/bangju/archive/move', { resume: true });
    ok('nothing left to continue', none.status === 409 && none.json.code === 'BANGJU_ARCHIVE_NOTHING_TO_RESUME', `status ${none.status}`);
    const back = await tab.post('/api/bangju/archive/move', { ids: [a.id, b.id], direction: 'restore' });
    ok('both bots can be restored normally', back.status === 200 && back.json.moved.length === 2, JSON.stringify(back.json).slice(0, 160));

    // 2) Stopped during a restore: folder already back, image names not yet returned.
    tab = await client(base).login(); await tab.readDb();
    const list2 = (await tab.get('/api/bangju/archive')).json;
    const c = list2.active.find(x => x.name === 'Bot 0009');
    const arch = await tab.post('/api/bangju/archive/move', { ids: [c.id], direction: 'archive' });
    tab = await client(base).login(); await tab.readDb();
    const keptRoot = path.join(archiveRoot, 'assets');
    // The archived bot's images are lost from the app's store (the app itself cannot delete them any more).
    await loseFromStore(root, tab, fs.readdirSync(path.join(keptRoot, c.id)).map(name => `assets/${name}`));
    ok('setup: Bot 0009 archived and its images cleaned out of assets/', arch.json?.moved?.length === 1 && !keys().includes('assets/bot9.png') && fs.existsSync(path.join(keptRoot, c.id, 'bot9.png')));
    stop();
    fs.renameSync(path.join(storeRoot, 'characters', c.id), path.join(root, 'characters', c.id));
    console.log('     (killed the server; moved Bot 0009 back by hand, image names not returned)');
    console.log('    ', start());
    tab = await client(base).login();
    const db3 = (await tab.readDb()).db;
    const bot9 = db3.characters.find(x => x.name === 'Bot 0009');
    const image = bot9 ? await tab.asset(bot9.image) : { status: 'missing bot' };
    ok('bot is back in the list after restart', Boolean(bot9), `characters ${db3.characters.length}`);
    ok('its images were returned during startup recovery', image.status === 200, JSON.stringify(image));
    ok('no kept image names left behind', fs.readdirSync(keptRoot).length === 0);

    // 3) For real: killed in the middle of a move.
    const many = (await tab.get('/api/bangju/archive')).json.active.map(item => item.id);
    const inStore = () => many.filter(id => fs.existsSync(path.join(storeRoot, 'characters', id))).length;
    const pid = serverPid();
    const moving = tab.post('/api/bangju/archive/move', { ids: many, direction: 'archive' }).then(answer => answer.status, () => 'cut off');
    let seen = 0;
    for (const end = Date.now() + 30000; Date.now() < end && !seen; seen = inStore()) await new Promise(resolve => setImmediate(resolve));
    process.kill(pid, 'SIGKILL');
    const answered = await moving;
    const half = inStore();
    console.log(`     (killed the server itself when ${seen} of ${many.length} bots had moved; ${half} by the time it was gone; the request: ${answered})`);
    for (let n = 0; n < 40; n++) { try { console.log('    ', start()); break; } catch { await new Promise(resolve => setTimeout(resolve, 500)); } }   // (its hold on the data folder takes a moment to lapse)
    tab = await client(base).login(); await tab.readDb();   // (the app is opened, as the archive page asks for after such a stop)
    const left = (await tab.get('/api/bangju/archive/status')).json.interrupted;
    const list4 = (await tab.get('/api/bangju/archive')).json;
    ok('a server killed in the middle of a move knows afterwards what was to be moved and how much is left', half > 0 && half < many.length && left?.direction === 'archive' && left.total === many.length && left.remaining === many.length - half
        && list4.active.length + list4.archived.length === many.length, `${half} of ${many.length} / ${JSON.stringify(left)} / ${list4.active.length}+${list4.archived.length}`);
    const rest = await tab.post('/api/bangju/archive/move', { resume: true });
    ok('and the rest can be moved', rest.status === 200 && rest.json.moved?.length === many.length - half && inStore() === many.length, JSON.stringify(rest.json).slice(0, 160));

    // 4) Files changed from outside (a program on the NAS, a restored copy): nothing is moved until the app has looked at them.
    tab = await client(base).login(); await tab.readDb();
    const back4 = await tab.post('/api/bangju/archive/move', { ids: [a.id, b.id], direction: 'restore' });
    tab = await client(base).login(); await tab.readDb();
    const file = path.join(root, 'characters', a.id, 'metadata.json');
    const card = JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.writeFileSync(file, `${JSON.stringify({ ...card, desc: '밖에서 고친 설명' }, null, 2)}\n`);
    const refused = await tab.post('/api/bangju/archive/move', { ids: [b.id], direction: 'archive' });
    ok('with files changed from outside no bot is moved, and it is said why', back4.json.moved?.length === 2 && refused.status === 409 && refused.json.error === 'Files changed outside the app; review them first'
        && fs.existsSync(path.join(root, 'characters', b.id)) && JSON.parse(fs.readFileSync(file, 'utf8')).desc === '밖에서 고친 설명', `${refused.status} ${JSON.stringify(refused.json)}`);
})().catch(e => { console.error('TEST CRASHED', e); process.exit(1); });
