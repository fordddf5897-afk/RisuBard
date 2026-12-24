'use strict';
// 방주(g48): 로그인 쿠키의 이름에 포트를 넣는다.
//   브라우저는 쿠키를 주소(호스트)마다 두고 포트는 가리지 않는다. 그래서 원본(7777)과 복사본(7778)을 같은 브라우저에서 열면, 나중에 연 쪽의
//   로그인 쿠키(risu-session)가 먼저 연 쪽의 것을 덮어썼다. 그러면 먼저 연 쪽에서는 그림이 모두 깨지고(401), "이 기기 기억하기"도 풀렸다.
//   포트가 주소에 보이면 그 포트를 이름에 붙여 서로 다른 쿠키가 되게 한다. 포트가 없는 주소(테일스케일의 https 등)에서는 예전 이름 그대로다.
//   예전 이름으로 받아 둔 쿠키도 계속 듣는다(업데이트한 날 로그인이 풀리지 않게). 어느 쪽이든 서버가 아는 것이어야 듣는 것은 전과 같다.
const NAME = 'risu-session';

function cookieNameFor(req) {
    const port = /:(\d{1,5})$/.exec(String(req.headers?.host || ''))?.[1];
    return port ? `${NAME}-${port}` : NAME;
}

/** The token under this server's own name, or null. */
function ownSessionToken(req) {
    const name = cookieNameFor(req);
    for (const part of String(req.headers?.cookie || '').split(';')) {
        const eq = part.indexOf('=');
        if (eq !== -1 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim() || null;
    }
    return null;
}

module.exports = { NAME, cookieNameFor, ownSessionToken };
