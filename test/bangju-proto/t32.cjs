'use strict';
// "이 기기 기억하기"와 방주 화면들이 같이 쓰는 스크립트.
// 기억하기는 RisuBard가 이미 쓰는 로그인 쿠키를 그대로 쓴다(새 로그인 방식이 아니다). 방주가 더한 것은 그 쿠키를 지우는 길 하나다.
//  - 쿠키가 없는 브라우저는 비밀번호 없이 들어오지 못한다.
//  - 로그인한 뒤 쿠키를 받은 브라우저는(= "이 기기 기억하기") 비밀번호 없이 로그인표를 받는다.
//  - "기억 지우기"는 그 브라우저의 쿠키만 서버에서 무효로 한다. 다른 브라우저의 것은 그대로다. 다른 사이트에서 온 요청은 받지 않는다.
//   node t32.cjs <base>
const { client } = require('./h.cjs');
const [base] = process.argv.slice(2);
// (g48) the browser keeps cookies by address and not by port: the port is in the name, so that two servers on one address do not wipe out each other's sign-in
const NAME = `risu-session-${new URL(base).port}`;
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const testAuth = async cookie => (await fetch(`${base}/api/test_auth`, { headers: cookie ? { cookie } : {} })).json();
const forget = async (cookie, extra = {}) => {
    const response = await fetch(`${base}/api/bangju/forget-device`, { method: 'POST', headers: { ...(cookie ? { cookie } : {}), ...extra } });
    return { status: response.status, json: await response.json().catch(() => null), setCookie: response.headers.get('set-cookie') || '' };
};

(async () => {
    // the first sign-in sets the password and receives a session cookie, the way the app does
    const first = await client(base).login();
    const second = await client(base).login();
    const cookieA = first.sessionCookie();
    const cookieB = second.sessionCookie();

    const script = await fetch(`${base}/bangju/shared.js`);
    const scriptText = await script.text();
    ok('the shared script is served without signing in, as a script, and holds no secret', script.status === 200 && /javascript/.test(script.headers.get('content-type') || '') && scriptText.includes('window.bangjuShared')
        && !/password\s*[:=]\s*['"]/.test(scriptText) && !scriptText.includes('test1234'), `${script.status} ${script.headers.get('content-type')}`);
    const pages = await Promise.all(['/bangju/archive', '/bangju/size', '/bangju/update'].map(async url => (await (await fetch(`${base}${url}`)).text()).includes('<script src="/bangju/shared.js"></script>')));
    ok('the archive, size and update pages all load it', pages.every(Boolean), pages.join());

    const stranger = await testAuth('');
    const wrong = await testAuth('risu-session=' + 'f'.repeat(64));
    ok('a browser without the sign-in cookie, or with one the server does not know, gets no token', stranger.status === 'incorrect' && !stranger.token && wrong.status === 'incorrect' && !wrong.token, `${JSON.stringify(stranger)} ${JSON.stringify(wrong)}`);

    const remembered = await testAuth(cookieA);
    const works = remembered.token ? await fetch(`${base}/api/bangju/update/info`, { headers: { 'risu-auth': remembered.token } }) : null;
    ok('a browser that kept the cookie after signing in ("이 기기 기억하기") is given a token without the password, and the token works', remembered.status === 'success' && typeof remembered.token === 'string'
        && works?.status === 200 && /HttpOnly/.test(cookieA) === false && cookieA.startsWith(`${NAME}=`), `${remembered.status} ${works?.status}`);

    // a request from another site is refused and changes nothing
    const crossSite = await forget(cookieA, { 'sec-fetch-site': 'cross-site' });
    const stillA = await testAuth(cookieA);
    ok('forgetting is refused when the request comes from another site, and the cookie goes on working', crossSite.status === 403 && crossSite.json?.error === 'BANGJU_FORGET_CROSS_SITE' && stillA.status === 'success', `${crossSite.status} ${stillA.status}`);

    const forgotten = await forget(cookieA, { 'sec-fetch-site': 'same-origin' });
    const afterA = await testAuth(cookieA);
    const assetA = await fetch(`${base}/api/bangju/cover/${Buffer.from('assets/none.png').toString('hex')}`, { headers: { cookie: cookieA } });
    ok('"기억 지우기" makes that cookie worthless on the server and tells the browser to drop it', forgotten.status === 200 && forgotten.json?.forgotten === true && forgotten.json?.known === true
        && forgotten.setCookie.startsWith(`${NAME}=;`) && !/risu-session=;/.test(forgotten.setCookie) && /Max-Age=0/.test(forgotten.setCookie) && /HttpOnly/.test(forgotten.setCookie) && /SameSite=Strict/.test(forgotten.setCookie)
        && afterA.status === 'incorrect' && !afterA.token && assetA.status === 401, `${forgotten.status} ${forgotten.setCookie} / ${afterA.status} / ${assetA.status}`);

    const stillB = await testAuth(cookieB);
    ok('another browser\'s cookie is not touched', stillB.status === 'success' && typeof stillB.token === 'string', stillB.status);

    const again = await forget(cookieA);
    const none = await forget('');
    ok('forgetting twice, or with no cookie at all, does nothing and says so', again.status === 200 && again.json?.known === false && none.status === 200 && none.json?.known === false && (await testAuth(cookieB)).status === 'success', `${again.status} ${none.status}`);

    // ---- 같은 주소의 다른 포트(원본과 복사본)
    const third = await client(base).login();
    const token = third.sessionCookie().split('=')[1];
    const other = 'risu-session=' + 'e'.repeat(64) + '; risu-session-1=' + 'd'.repeat(64);
    ok('cookies of other servers on the same address do not get in the way of this one\'s', (await testAuth(`${other}; ${third.sessionCookie()}`)).status === 'success' && (await testAuth(`${third.sessionCookie()}; ${other}`)).status === 'success' && (await testAuth(other)).status === 'incorrect');
    ok('one kept from before under the old name goes on working, also beside a worthless one under the new name', (await testAuth(`risu-session=${token}`)).status === 'success' && (await testAuth(`${NAME}=${'c'.repeat(64)}; risu-session=${token}`)).status === 'success');
    const leftAlone = await forget(`${other}; ${NAME}=${'c'.repeat(64)}`);
    const oldToo = await forget(`risu-session=${token}`);
    ok('"기억 지우기" leaves the other server\'s cookie alone, and drops an old one that is this server\'s', leftAlone.json?.known === false && !/risu-session=;/.test(leftAlone.setCookie) && oldToo.json?.known === true && /risu-session=;/.test(oldToo.setCookie) && (await testAuth(`risu-session=${token}`)).status === 'incorrect', `${leftAlone.setCookie} / ${oldToo.setCookie}`);

    // a token alone (no cookie) still works for its five minutes, and the password still signs in: nothing else about signing in changed
    const fresh = await client(base).login();
    ok('signing in with the password works as before', (await fresh.get('/api/bangju/update/info')).status === 200);

    // RisuBard 1.1: the path to Realm (/hub-proxy) answers only with the app's sign-in cookie. 방주's Realm features go by this:
    // they send the cookie to this server (which strips it before passing the question on) and treat 401·403 as "could not ask".
    // (The target named here is one the server refuses after the sign-in check, so nothing leaves this machine.)
    const hubAsk = headers => fetch(`${base}/hub-proxy/hub/info/x`, { headers: { 'x-risu-node-path': encodeURIComponent('https://not-the-hub.invalid/x'), ...headers } }).then(response => response.status);
    const hubNoCookie = await hubAsk({});
    const hubHeaderOnly = await hubAsk(fresh.signed());
    const hubCookie = await hubAsk({ cookie: fresh.sessionCookie() });
    ok('the path to Realm turns away a request without the sign-in cookie (401), also one that carries only the login header', hubNoCookie === 401 && hubHeaderOnly === 401, `${hubNoCookie} ${hubHeaderOnly}`);
    ok('with the sign-in cookie the sign-in check is passed (the made-up target is then refused: 403)', hubCookie === 403, String(hubCookie));
    process.exit(process.exitCode || 0);
})().catch(error => { console.log('TEST CRASHED', error); process.exit(1); });
