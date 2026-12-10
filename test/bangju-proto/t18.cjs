'use strict';
// "무엇이 큰가": 앱을 열 때마다 받는 저장 파일에서 부분마다의 크기를 잰다. 읽기만 한다.
// 1부는 계산만(서버 없이), 2부는 실제 서버의 길(route)로 본다: 로그인, 결과의 모양, 재는 일이 아무것도 바꾸지 않는지,
// 서버를 켠 직후(앱이 아직 안 열림)에는 디스크에서 읽어 재는지.
//   node t18.cjs <base> <data root> <port> <server log>
const path = require('node:path');
const { execSync } = require('node:child_process');
const { client, serverHash } = require('./h.cjs');
const { measureDatabase, asReceived, bytesOf } = require('../../server/node/bangju/size.cjs');
const [base, root, port, log] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const stop = () => execSync(`${path.join(__dirname, 'stop.sh')} ${port} 9`, { stdio: 'pipe' });
const start = () => execSync(`${path.join(__dirname, 'srv.sh')} ${port} ${root} ${log}`, { stdio: 'pipe' }).toString().trim();

(async () => {
    // ── 1부: 계산 ──
    const long = '가'.repeat(4000);          // 12,000 bytes in UTF-8
    const stub = (id, name) => ({ id, name, _stub: true, lastDate: 1 });
    const full = (id, name) => ({ id, name, lastDate: 1, message: [{ role: 'char', data: 'x'.repeat(50000) }], note: 'y'.repeat(20000) });
    const database = {
        characters: [
            { chaId: 'small', name: '작은 봇', desc: '짧다', chats: [stub('c1', '첫 채팅')] },
            { chaId: 'big', name: '큰 봇', desc: long, globalLore: [{ key: '서고', content: long + long }], customscript: [], chats: [stub('c2', 'a'), stub('c3', 'b')] },
            { chaId: 'group', name: '모임', type: 'group', chats: [] },
            null,
            { chaId: 'gone', name: '지운 봇', trashTime: 5, desc: 'x'.repeat(3000), chats: [] },
        ],
        modules: [{ name: '큰 모듈', id: 'm1', lorebook: [{ content: long }] }, { name: '', id: 'm2' }],
        botPresets: [{ name: '기본 프리셋', mainPrompt: 'x'.repeat(2000) }],
        personas: [{ name: '나', personaPrompt: '짧다' }],
        plugins: [],
        apiKeyLike: 'secret-value',
        bigSetting: 'z'.repeat(5000),
        theme: 'dark',
    };
    const measured = measureDatabase(database);
    const names = measured.bots.items.map(bot => bot.name).join(',');
    ok('bots are listed largest first, with the group and the trashed one marked', names === '큰 봇,지운 봇,작은 봇,모임' && measured.bots.count === 4
        && measured.bots.items.find(bot => bot.id === 'group').group === true && measured.bots.items.find(bot => bot.id === 'gone').trashed === true, names);
    const big = measured.bots.items[0];
    ok('a bot shows its biggest fields by their everyday names, and how many chats it has', big.parts.map(part => part.label).join(',') === '로어북,설명' && big.parts[0].bytes > big.parts[1].bytes && big.chats === 2, JSON.stringify(big.parts));
    ok('a bot\'s size is the size of what the app receives for it', big.bytes === bytesOf(database.characters[1]) && measured.bots.bytes === measured.bots.items.reduce((sum, bot) => sum + bot.bytes, 0));
    const groups = measured.groups.map(group => `${group.label}:${group.count}`).join(',');
    ok('modules, presets and personas are grouped, biggest group first; an empty group is left out', groups === '모듈:2,프리셋:1,페르소나:1', groups);
    ok('a module without a name still gets a line', measured.groups[0].items.map(item => item.name).join(',') === '큰 모듈,모듈 2', JSON.stringify(measured.groups[0].items));
    ok('the rest lists only keys worth a line, by name and size, never their values', JSON.stringify(measured.rest.items.map(item => item.key)) === '["bigSetting"]' && measured.rest.count === 3
        && !JSON.stringify(measured).includes('secret-value') && !JSON.stringify(measured).includes('zzzz'), JSON.stringify(measured.rest));
    ok('the total is the sum of the parts', measured.bytes === measured.bots.bytes + measured.groups.reduce((sum, group) => sum + group.bytes, 0) + measured.rest.bytes);

    // what plugins stored (pluginCustomStorage), opened up by key and by owner
    const kept = measureDatabase({
        characters: [],
        plugins: [{ name: 'halo', displayName: 'HALO 플러그인', script: 'x' }, { name: 'quiet', script: 'y' }],
        pluginCustomStorage: { 'halo:save': 'h'.repeat(9000), 'halo:opt': { a: 1 }, 'gone:data': 'g'.repeat(5000), 'old-key': 'o'.repeat(3000), 'secret': 'stored-secret-value' },
        pluginStorageMeta: { 'halo:save': { plugin: 'halo', updatedAt: 1 }, 'halo:opt': { plugin: 'halo', updatedAt: 2 }, 'gone:data': { plugin: 'gone-plugin', updatedAt: 3 }, 'never-written': { plugin: 'halo', updatedAt: 4 } },
    });
    const owners = Object.fromEntries(kept.stored.owners.map(owner => [owner.plugin, owner]));
    ok('stored plugin data is counted by key, the biggest first', kept.stored.count === 5 && kept.stored.items[0].key === 'halo:save' && kept.stored.items[0].bytes === 9002 + 'halo:save'.length
        && kept.stored.bytes === kept.stored.items.reduce((sum, item) => sum + item.bytes, 0), JSON.stringify(kept.stored.items.map(item => [item.key, item.bytes])));
    ok('each key is given to the plugin recorded as its owner; a key with no record has no owner', owners.halo?.count === 2 && owners.halo.name === 'HALO 플러그인' && owners.halo.installed === true
        && owners['gone-plugin']?.count === 1 && owners['gone-plugin'].installed === false && owners['']?.count === 2 && owners[''].name === '', JSON.stringify(kept.stored.owners));
    ok('the stored data is the opened-up pluginCustomStorage, not counted twice, and its values are never shown', kept.rest.items.some(item => item.key === 'pluginCustomStorage')
        && kept.bytes === kept.bots.bytes + kept.groups.reduce((sum, group) => sum + group.bytes, 0) + kept.rest.bytes && !JSON.stringify(kept).includes('stored-secret-value'));
    ok('a save file with no stored plugin data has an empty list', measured.stored.count === 0 && measured.stored.owners.length === 0 && measured.stored.items.length === 0);

    // conversations are not part of what the app receives on opening: a server copy that still holds them is measured as names only
    const heavy = JSON.parse(JSON.stringify(database));
    heavy.characters[1].chats = [full('c2', 'a'), full('c3', 'b')];
    const again = measureDatabase(heavy);
    ok('conversations are never counted (only the chat names are)', again.bots.items[0].bytes === big.bytes && again.bytes === measured.bytes, `${again.bots.items[0].bytes} vs ${big.bytes}`);
    ok('and measuring leaves the given data as it was', heavy.characters[1].chats[0].message.length === 1 && asReceived(database) === database && asReceived(heavy) !== heavy);
    ok('odd input does not throw', measureDatabase(null).bytes === 0 && measureDatabase({ characters: 'x' }).bots.count === 0 && measureDatabase({}).groups.length === 0);

    // ── 2부: 실제 서버 ──
    const guest = await fetch(`${base}/api/bangju/size`);
    ok('the result needs a sign-in', [400, 401, 403].includes(guest.status) && !(await guest.text()).includes('Bot '), `status ${guest.status}`);
    const page = await fetch(`${base}/bangju/size`);
    const html = await page.text();
    ok('the page is served, and says it changes nothing', page.status === 200 && html.includes('무엇이 큰가') && html.includes('이 화면은 아무것도 바꾸지 않습니다'), `status ${page.status}`);

    const api = await client(base).login();
    const before = await api.readDb();
    const size = await api.get('/api/bangju/size');
    const result = size.json || {};
    ok('signed in, it answers with the totals', size.status === 200 && result.source === 'memory' && result.bytes > 0 && result.sent > 0 && result.compressed > 0 && result.compressed < result.sent,
        JSON.stringify({ status: size.status, source: result.source, bytes: result.bytes, sent: result.sent, compressed: result.compressed }));
    ok('the size the app really receives is the size of the file it reads', result.sent === before.bytes, `${result.sent} vs ${before.bytes}`);
    const listed = result.bots?.items || [];
    ok('every bot is there, largest first', result.bots?.count === before.db.characters.length && listed.length === before.db.characters.length
        && listed.every((bot, at) => at === 0 || listed[at - 1].bytes >= bot.bytes) && listed.every(bot => bot.name.startsWith('Bot ')), `${result.bots?.count} bots`);
    const after = await api.readDb();
    ok('measuring changed nothing', serverHash(after.db) === serverHash(before.db) && after.etag === before.etag, `${before.etag} → ${after.etag}`);
    const [first, second] = await Promise.all([api.get('/api/bangju/size'), api.get('/api/bangju/size')]);
    ok('two presses at once both get an answer', first.status === 200 && second.status === 200 && first.json.bytes === second.json.bytes);

    // right after the server starts, before any app has opened: measured from the disk
    stop(); start();
    const fresh = await client(base).login();
    const cold = await fresh.get('/api/bangju/size');
    ok('right after a restart it reads from the disk and gives the same picture', cold.status === 200 && cold.json.source === 'disk' && cold.json.bots.count === result.bots.count
        && cold.json.bots.items.map(bot => bot.name).sort().join() === listed.map(bot => bot.name).sort().join(), JSON.stringify({ status: cold.status, source: cold.json?.source, count: cold.json?.bots?.count }));
    const reopened = await fresh.readDb();
    ok('and the app still opens with the same bots afterwards', reopened.status === 200 && reopened.db.characters.length === before.db.characters.length && serverHash(reopened.db) === serverHash(before.db));

    // the app's own "delete unused pictures at start" setting is only read and told (the app has no screen that shows it)
    const told = [result.autoCleanAssets, cold.json.autoCleanAssets];
    const switched = await fresh.patchDb([{ op: 'add', path: '/nodeOnlyAutoCleanAssets', value: true }], serverHash(reopened.db));
    const toldOn = (await fresh.get('/api/bangju/size')).json.autoCleanAssets;
    const afterTelling = await fresh.readDb();
    ok('the page is told whether the app deletes unused pictures by itself at start: off as it comes, on once the setting is on; telling it changes nothing',
        told.join() === 'false,false' && switched.status === 200 && toldOn === true && afterTelling.db.nodeOnlyAutoCleanAssets === true, `${told.join()} ${switched.status} ${toldOn}`);
})().catch(error => { console.log('TEST CRASHED', error); process.exitCode = 1; });
