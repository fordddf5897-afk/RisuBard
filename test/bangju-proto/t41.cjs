'use strict';
// 방주의 주소는 로그인해야 열린다. 주소 목록은 server/node/bangju의 코드에서 그때그때 뽑으므로, 새로 만든 주소도 자동으로 본다.
//  - 로그인 없이 열리기로 한 주소(아래 OPEN)만 200으로 답하고, 나머지는 모두 로그인 확인에서 거절한다(다른 이유의 거절은 통과로 치지 않는다).
//  - 가짜 로그인표와 서버가 모르는 쿠키로도 거절한다.
//  - 그렇게 부른 뒤에도 봇, 폴더, 휴지통이 그대로다.
//   node t41.cjs <base> <root>   (seed2.cjs로 봇 12개를 만들어 둔 서버에서)
const fs = require('node:fs');
const path = require('node:path');
const { client, hex } = require('./h.cjs');
const [base, root] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };

// 로그인 없이 열리는 주소: 버전, 화면의 틀 셋(자료는 로그인한 뒤에 따로 받는다), 화면들이 같이 쓰는 스크립트, 이 브라우저의 로그인 기억 지우기
const OPEN = ['GET /api/bangju/version', 'GET /bangju/archive', 'GET /bangju/size', 'GET /bangju/update', 'GET /bangju/shared.js', 'POST /api/bangju/forget-device'];

const folder = path.join(__dirname, '../../server/node/bangju');
const routes = [];
const unread = [];
for (const file of fs.readdirSync(folder).filter(name => name.endsWith('.cjs'))) {
    const code = fs.readFileSync(path.join(folder, file), 'utf8').split('\n').filter(line => !/^\s*(\/\/|\*)/.test(line)).join('\n');
    for (const found of code.matchAll(/\bapp\.(get|post|put|delete|patch|all|use|route)\(\s*(?:(['"`])([^'"`]+)\2)?/g)) {
        if (found[3] && ['get', 'post', 'put', 'delete', 'patch'].includes(found[1])) routes.push({ method: found[1].toUpperCase(), at: found[3], file });
        else unread.push(`${file}: ${found[0]}`);
    }
}
const named = route => `${route.method} ${route.at}`;
const addressOf = route => route.at.replace(/:hexKey\b/, hex('assets/none.png')).replace(/:\w+/g, 'none');

(async () => {
    ok('every address in the code of 방주\'s server side could be read out, each once', routes.length > 40 && unread.length === 0 && new Set(routes.map(named)).size === routes.length, `${routes.length} addresses; not read: ${unread.join(' | ') || 'none'}`);
    ok('those that are open without signing in are still there', OPEN.every(name => routes.some(route => named(route) === name)), OPEN.filter(name => !routes.some(route => named(route) === name)).join());

    const api = await client(base).login();
    const before = await api.readDb();
    const files = () => { const at = path.join(root, 'risubard'); return fs.existsSync(at) ? fs.readdirSync(at, { recursive: true }).map(String).filter(name => !/\.(tmp|lock)$/.test(name)).sort().join('\n') : ''; };
    const filesBefore = files();
    const someBots = before.db.characters.slice(0, 2).map(character => character.chaId);
    // what would really do something, were it let in (one address looks at what it was sent before it looks at who sent it)
    const body = JSON.stringify({ ids: someBots, id: someBots[0], folderId: '', name: '낯선 폴더', keys: [], runs: [] });

    const ask = async (route, headers) => {
        const answer = await fetch(`${base}${addressOf(route)}`, { method: route.method, redirect: 'manual', headers: { ...(route.method === 'GET' ? {} : { 'content-type': 'application/json' }), ...headers }, ...(route.method === 'GET' ? {} : { body }) });
        const text = await answer.text();
        let error = ''; try { error = JSON.parse(text).error || ''; } catch { /* not JSON */ }
        return { status: answer.status, error };
    };
    // the two refusals of the app's own sign-in checks: the login header (400 with these words), the login cookie (401 and nothing else)
    const refused = answer => (answer.status === 400 && /^(No|Invalid) auth header$/.test(answer.error)) || (answer.status === 401 && answer.error === '');

    const closed = routes.filter(route => !OPEN.includes(named(route)));
    const strangers = { 'without signing in': {}, 'with a made-up login header and cookie': { 'risu-auth': 'a.b.c', cookie: `risu-session-${new URL(base).port}=${'f'.repeat(64)}; risu-session=${'f'.repeat(64)}` } };
    for (const [how, headers] of Object.entries(strangers)) {
        const admitted = [];
        for (const route of closed) { const answer = await ask(route, headers); if (!refused(answer)) admitted.push(`${named(route)} → ${answer.status} ${answer.error}`); }
        ok(`${how}: all ${closed.length} others are turned away at the sign-in check`, admitted.length === 0, admitted.join(' | '));
    }
    const shut = [];
    for (const route of routes.filter(item => OPEN.includes(named(item)))) { const answer = await ask(route, {}); if (answer.status !== 200) shut.push(`${named(route)} → ${answer.status}`); }
    ok('the open ones answer', shut.length === 0, shut.join(' | '));

    const after = await (await client(base).login()).readDb();
    ok('and nothing was changed by asking: bots, folders and stored files are as they were', JSON.stringify(after.db.characters.map(item => item.chaId)) === JSON.stringify(before.db.characters.map(item => item.chaId))
        && JSON.stringify(after.db.characterOrder) === JSON.stringify(before.db.characterOrder) && files() === filesBefore);
    // the same addresses do answer the one who is signed in (so that the refusals above are about signing in)
    const inside = await Promise.all(['/api/bangju/archive', '/api/bangju/names', '/api/bangju/archive/status', '/api/bangju/startup'].map(async at => (await api.get(at)).status));
    ok('signed in, they answer', inside.every(status => status === 200), inside.join());
    process.exit(process.exitCode || 0);
})().catch(error => { console.log('TEST CRASHED', error); process.exit(1); });
