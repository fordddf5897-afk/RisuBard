'use strict';

// 방주: 방주 화면들(보관함, 무엇이 큰가, 업데이트)이 같이 쓰는 스크립트와, "이 기기 기억 지우기".
//
// "이 기기 기억하기"는 새 로그인 방식을 만들지 않는다. RisuBard가 이미 쓰는 것을 그대로 쓴다:
//   - 앱은 로그인한 뒤 POST /api/session 으로 로그인 쿠키(risu-session, 주소에 포트가 있으면 risu-session-<포트>(session-cookie.cjs): 스크립트가 읽을 수 없고, 다른 사이트에서 온 요청에는 실리지 않으며, 7일 동안 산다)를 받는다.
//   - 앱은 새로 열릴 때 GET /api/test_auth 로 묻고, 그 쿠키가 살아 있으면 서버가 로그인표를 내준다(그래서 앱은 7일 안에는 비밀번호를 다시 묻지 않는다).
//   방주 화면도 열릴 때 같은 길로 묻고, 비밀번호 칸의 "이 기기 기억하기"를 켠 때에만 같은 쿠키를 받는다. 서버의 로그인 코드는 고치지 않는다.
// RisuBard에는 그 쿠키를 지우는 길이 없어서 그것 하나만 여기에 둔다(권한을 줄이는 쪽으로만 일한다):
//
//   GET  /bangju/shared.js          방주 화면들이 같이 쓰는 스크립트(로그인 필요 없음: 비밀이 들어 있지 않다)
//   POST /api/bangju/forget-device  이 브라우저의 로그인 쿠키를 서버에서 무효로 하고 브라우저에서도 지운다.
//                                   그 뒤에는 이 브라우저에서 방주 화면도 앱도 비밀번호를 다시 묻는다.

const fs = require('node:fs');
const path = require('node:path');
const { NAME, cookieNameFor, ownSessionToken } = require('./session-cookie.cjs');

function registerBangjuSharedRoutes(app, { sessions, saveSessions, sessionTokenOf, logger }) {
    const clientPath = path.join(__dirname, 'shared-client.js');
    app.get('/bangju/shared.js', (req, res) => {
        res.set({ 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' }).type('application/javascript').send(fs.readFileSync(clientPath));
    });

    app.post('/api/bangju/forget-device', (req, res) => {
        // 다른 사이트에서 보낸 요청은 받지 않는다(그런 요청에는 쿠키가 실리지 않아 할 수 있는 일도 없다).
        const site = req.headers['sec-fetch-site'];
        if (site && site !== 'same-origin') return res.status(403).set('Cache-Control', 'no-store').json({ error: 'BANGJU_FORGET_CROSS_SITE' });
        let known = false;
        // (one at a time: under this server's own name, and one kept from before under the old name. A cookie this server does not know is another server's and is left alone)
        const dropped = new Set([cookieNameFor(req)]);
        try {
            for (let token = sessionTokenOf(req); token && sessions.has(token); token = sessionTokenOf(req)) {
                known = true;
                if (token !== ownSessionToken(req)) dropped.add(NAME);
                sessions.delete(token);
                saveSessions();
            }
        } catch (error) {
            logger?.warn?.('[Bangju shared] Could not forget the session', error?.message || error);
        }
        res.setHeader('Set-Cookie', [...dropped].map(name => `${name}=; HttpOnly; SameSite=Strict; Max-Age=0; Path=/`));
        res.set('Cache-Control', 'no-store').json({ forgotten: true, known });
    });
}

module.exports = { registerBangjuSharedRoutes };
