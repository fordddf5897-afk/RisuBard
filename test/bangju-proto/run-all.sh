#!/bin/bash
# 방주 전체 자동 점검: 지금까지 만든 방주 기능의 검사와 앱의 서버 테스트를 처음부터 끝까지 돌린다.
#   ./run-all.sh            보통 점검
#   ./run-all.sh --scale    큰 가짜 자료(봇 1,150개)로 하는 점검까지 (메모리 5GB쯤 필요, 몇 분 더 걸림)
#   ./run-all.sh --no-app   앱의 서버 테스트, 간편 모드 단위 시험, 앱을 지어서 하는 화면 시험은 건너뛴다
# 새 기능을 만들면 그 검사를 여기에 더한다. 하나라도 실패하면 실패로 끝난다.
DIR="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$DIR/../.." && pwd)"
WORK="$(mktemp -d /tmp/bangju-check.XXXXXX)"
SCALE=0; APP=1
for arg in "$@"; do [ "$arg" = "--scale" ] && SCALE=1; [ "$arg" = "--no-app" ] && APP=0; done
PORT=7900; PASSED=0; FAILED=0; SKIPPED=0; SUMMARY=""
cd "$DIR" || exit 1

# start <env assignments...> : a fresh server with an empty data folder on the next port
start() {
  PORT=$((PORT + 1)); ROOT="$WORK/data-$PORT"; LOG="$WORK/server-$PORT.log"; BASE="http://127.0.0.1:$PORT"
  env "$@" ./srv.sh $PORT "$ROOT" "$LOG" > /dev/null || { echo "server did not start (port $PORT)"; tail -20 "$LOG"; return 1; }
}
finish() { ./stop.sh $PORT > /dev/null 2>&1; }
# check <label> <command...> : runs one script, counts its PASS / FAIL lines
check() {
  local label="$1"; shift
  local out; out="$("$@" 2>&1)"; local code=$?
  local pass fail; pass=$(grep -c '^PASS' <<< "$out"); fail=$(grep -c '^FAIL' <<< "$out")
  if [ $code -ne 0 ] || [ "$fail" -gt 0 ] || grep -q 'TEST CRASHED\|FAILED' <<< "$out"; then
    FAILED=$((FAILED + 1)); SUMMARY="$SUMMARY\n  실패  $label ($pass 통과, $fail 실패)"
    echo "=== $label: 실패"; grep -v '^PASS' <<< "$out" | head -30
  else
    PASSED=$((PASSED + 1)); SUMMARY="$SUMMARY\n  통과  $label ($pass)"
    echo "=== $label: 통과 ($pass)"
  fi
}
seeded() { node seed2.cjs "$BASE" 12 > /dev/null 2>&1; }

check "t10 그림 찾기(모듈)" node t10.cjs
check "t16 업데이트 미리 합쳐 보기와 위험도" node t16.cjs
check "t17 내용이 똑같은 봇 견주기" node t17.cjs
check "t36 모듈·플러그인 보관함과 번역 이름을 백업에 담기는 폴더로 옮겨 오기" node t36.cjs

for t in t1 t2 t3 t8 t12; do
  case $t in t1) label="t1 보관·불러오기 핵심";; t2) label="t2 V3 폴더 봇";; t3) label="t3 그림 보호 두 겹";; t8) label="t8 마지막 결과 남기기";; t12) label="t12 목록 정보와 표지";; esac
  start BANGJU_ARCHIVE_SETTLE=now && seeded && check "$label" node $t.cjs "$BASE" "$ROOT"; finish
done
start && seeded && check "t18 무엇이 큰가(계산과 서버)" node t18.cjs "$BASE" "$ROOT" $PORT "$LOG"; finish
start && seeded && check "t19 작은 표지" node t19.cjs "$BASE" "$ROOT"; finish
start BANGJU_COVER_PAUSE_MS=150 BANGJU_COVER_TICKET_MS=1500 && seeded && check "t31 작은 그림을 기다리지 않고 받기(물으면 바로 답, 나가면 만들지 않음), 그림 줄이는 별도 프로그램과 못 쓸 때의 예전 방식" node t31.cjs "$BASE" "$ROOT"; finish
start && seeded && check "t32 이 기기 기억하기(앱의 로그인 쿠키 그대로)와 기억 지우기, 방주 화면의 공용 스크립트" node t32.cjs "$BASE"; finish
start && seeded && check "t33 채팅에 값이 든 변수의 이름 알려 주기(이름과 개수만, 값은 내보내지 않음, 읽기만 함)" node t33.cjs "$BASE"; finish
start && seeded && check "t34 대화를 저장한 직후에 보관해도 실패로 나오지 않기(서버 보관 사본이 없는 동안 크기를 묻지 않음)" node t34.cjs "$BASE" "$ROOT"; finish
start && seeded && check "t35 작품의 대화마다 마지막 메시지를 한 번에 알려 주기(이름뿐인 대화에서도 저장 자료 전체를 읽지 않음, 읽기만 함)" node t35.cjs "$BASE" "$ROOT"; finish
start && seeded && check "t37 앱을 여는 데 걸린 시간 모으기(14일, 숫자와 낱말만, 로그인, 백업에는 안 들어감)" node t37.cjs "$BASE" "$ROOT"; finish
start BANGJU_ARCHIVE_SETTLE=now && seeded && check "t38 상태창 찾기의 서버 쪽(쓰는 봇과 보관된 봇, 필요한 것만, 읽기만 함)" node t38.cjs "$BASE" "$ROOT"; finish
start BANGJU_ARCHIVE_SETTLE=now && seeded && check "t41 방주의 주소는 모두 로그인해야 열리는지(열려 있기로 한 여섯 곳만 빼고. 새로 만든 주소도 코드에서 뽑아 자동으로 봄)" node t41.cjs "$BASE" "$ROOT"; finish
start BANGJU_ARCHIVE_SETTLE=now && node seed2.cjs "$BASE" 60 > /dev/null && check "t39 낡은 화면의 저장: 봇을 옮기거나 폴더를 고친 뒤, 다시 등록해도·서버를 다시 켜도·옮기다 꺼져도 거절하고, 목록을 새로 받아 간 화면은 계속 저장되는지. 두 기기를 같이 쓸 때도 같은지" node t39.cjs "$BASE" "$ROOT" $PORT "$LOG"; finish
start BANGJU_ARCHIVE_SETTLE=now && seeded && check "t40 보관된 봇의 그림: 같이 쓰던 봇을 지울 때, 가져오기를 되돌릴 때, 앱이 하나씩 지워 달라고 할 때, 불러온 직후(그 사이에 서버가 다시 켜지거나 되돌려도), 완전히 지운 뒤" node t40.cjs "$BASE" "$ROOT" $PORT "$LOG"; finish
start BANGJU_ARCHIVE_SETTLE=now BANGJU_ARCHIVE_SETTLE_DELAY_MS=1500 && seeded && check "t20 보관된 봇 고치기(태그·들어갈 폴더)" env BANGJU_ARCHIVE_SETTLE=now BANGJU_ARCHIVE_SETTLE_DELAY_MS=1500 node t20.cjs "$BASE" "$ROOT" $PORT "$LOG"; finish
start BANGJU_ARCHIVE_SETTLE=now && seeded && check "t21 보관함에서 만든 폴더, 작은 표지" env BANGJU_ARCHIVE_SETTLE=now node t21.cjs "$BASE" "$ROOT"; finish
start BANGJU_ARCHIVE_SETTLE=now BANGJU_ARCHIVE_SETTLE_DELAY_MS=1500 && seeded && check "t22 쓰는 봇의 폴더·앱 폴더 고치기, 휴지통" env BANGJU_ARCHIVE_SETTLE=now BANGJU_ARCHIVE_SETTLE_DELAY_MS=1500 node t22.cjs "$BASE" "$ROOT" $PORT "$LOG"; finish
start BANGJU_ARCHIVE_SETTLE=now && seeded && check "t23 만든 사람(커뮤·Realm) 고치기, 태그에서 옮기기" env BANGJU_ARCHIVE_SETTLE=now node t23.cjs "$BASE" "$ROOT"; finish
start BANGJU_ARCHIVE_SETTLE=now && seeded && check "t24 목록·그림 내려받기" env BANGJU_ARCHIVE_SETTLE=now node t24.cjs "$BASE" "$ROOT"; finish
start BANGJU_ARCHIVE_SETTLE=now && seeded && check "t25 그림·카드로 봇 찾기" env BANGJU_ARCHIVE_SETTLE=now node t25.cjs "$BASE" "$ROOT"; finish
start BANGJU_ARCHIVE_SETTLE=now BANGJU_LOOK_WAIT_MS=0 && check "t26 그림·카드로 봇 찾기: 봇이 많을 때, 여러 개, 가진 봇으로" env BANGJU_ARCHIVE_SETTLE=now node t26.cjs "$BASE" "$ROOT"; finish
start BANGJU_ARCHIVE_SETTLE=now BANGJU_GOOGLE_TRANSLATE_URL=http://127.0.0.1:7990 && seeded && check "t27 번역 이름(봇 파일은 그대로), 구글 번역" env BANGJU_ARCHIVE_SETTLE=now node t27.cjs "$BASE" "$ROOT" 7990; finish
start BANGJU_ARCHIVE_SETTLE=now BANGJU_LOOK_FETCH_LOCAL=1 && seeded && check "t28 주소의 그림 받아 오기: 큰 봇 카드는 그림과 카드 글만" env BANGJU_ARCHIVE_SETTLE=now node t28.cjs "$BASE" "$ROOT" 7994; finish
start BANGJU_ARCHIVE_SETTLE=now && seeded && check "t29 플러그인 보관함: 맡긴 기록이 그대로 돌아오는지, 덮어쓰지 않는지, 틀린 것 거절" env BANGJU_ARCHIVE_SETTLE=now node t29.cjs "$BASE" "$ROOT"; finish
start BANGJU_ARCHIVE_SETTLE=now && seeded && check "t30 모듈 보관함·플러그인 이전 버전·그림 크기: 그대로 돌아오는지, 껍데기의 그림이 파일 정리에서 남는지" env BANGJU_ARCHIVE_SETTLE=now node t30.cjs "$BASE" "$ROOT"; finish
start BANGJU_ARCHIVE_SETTLE=now && seeded && check "t4 중단 복구와 이어서 하기" env BANGJU_ARCHIVE_SETTLE=now node t4.cjs "$BASE" "$ROOT" $PORT "$LOG"; finish
start BANGJU_ARCHIVE_SETTLE=now && seeded && check "t14 폴더 기억, 앱을 안 연 상태의 태그·표지" env BANGJU_ARCHIVE_SETTLE=now node t14.cjs "$BASE" "$ROOT" $PORT "$LOG"; finish
start BANGJU_ARCHIVE_SETTLE_DELAY_MS=1500 && seeded && check "t14 폴더 기억(기본 방식: 나중에 정리)" env BANGJU_ARCHIVE_SETTLE_DELAY_MS=1500 node t14.cjs "$BASE" "$ROOT" $PORT "$LOG"; finish
start BANGJU_ARCHIVE_SETTLE=now && node seed2.cjs "$BASE" 240 > /dev/null && check "t15 폴더 기억을 많은 수로(봇 240개, 폴더 10개)" env BANGJU_ARCHIVE_SETTLE=now node t15.cjs "$BASE"; finish
start BANGJU_ARCHIVE_SETTLE=now BANGJU_ARCHIVE_TEST_FAIL_RELOAD=1 && seeded && check "t7 정리 실패 때 되돌리기(바로 정리)" node t7.cjs "$BASE" "$ROOT"; finish
start BANGJU_ARCHIVE_SETTLE_DELAY_MS=2000 && seeded && check "t9 기본 방식(나중에 정리)" node t9.cjs "$BASE" "$ROOT"; finish
start BANGJU_ARCHIVE_SETTLE_DELAY_MS=1500 BANGJU_ARCHIVE_TEST_FAIL_RELOAD=1 && seeded && check "t9 정리 실패 때 되돌리기(기본 방식)" node t9.cjs "$BASE" "$ROOT" rollback; finish

# backup: two servers, the second one empty
start BANGJU_ARCHIVE_SETTLE=now && seeded; P1=$PORT; R1=$ROOT; L1=$LOG; B1=$BASE
start BANGJU_ARCHIVE_SETTLE=now
check "t13 자리 옮김과 백업 왕복" env BANGJU_ARCHIVE_SETTLE=now node t13.cjs "$B1" "$R1" $P1 "$L1" "$BASE" "$ROOT"
finish; ./stop.sh $P1 > /dev/null 2>&1

# the page in a real browser (needs Chrome and puppeteer-core)
CHROME="${CHROME:-$(command -v google-chrome || command -v chromium || command -v chromium-browser)}"
if [ -n "$CHROME" ]; then
  if ! NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" node -e "require('puppeteer-core')" 2> /dev/null; then
    PUPPETEER_DIR="$WORK/browser"; mkdir -p "$PUPPETEER_DIR"
    (cd "$PUPPETEER_DIR" && npm init -y > /dev/null 2>&1 && npm install --no-audit --no-fund puppeteer-core > /dev/null 2>&1)
  fi
  if NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" node -e "require('puppeteer-core')" 2> /dev/null; then
    start BANGJU_ARCHIVE_SETTLE_DELAY_MS=2000 && seeded && check "화면(실제 브라우저)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-test.cjs "$BASE" "$WORK/page.png"; finish
    start BANGJU_ARCHIVE_SETTLE=now && seeded && check "화면의 폴더 보기(실제 브라우저)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-folders.cjs "$BASE"; finish
    start BANGJU_ARCHIVE_SETTLE=now && seeded && check "보관된 봇 고치기 화면(실제 브라우저)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-edit.cjs "$BASE" "$ROOT"; finish
    start BANGJU_ARCHIVE_SETTLE=now && seeded && check "보관함 화면의 새 모양(실제 브라우저)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-look.cjs "$BASE" "$ROOT"; finish
    start BANGJU_ARCHIVE_SETTLE=now && seeded && check "보관함 화면에서 고르고 옮기기·휴지통(실제 브라우저)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-manage.cjs "$BASE" "$ROOT"; finish
    start BANGJU_ARCHIVE_SETTLE=now && seeded && check "보관함 화면의 만든 사람(실제 브라우저)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-makers.cjs "$BASE" "$ROOT"; finish
    start BANGJU_ARCHIVE_SETTLE=now && seeded && check "보관함 화면의 표 보기·중복 정리·내려받기(실제 브라우저)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-table.cjs "$BASE" "$ROOT"; finish
    start BANGJU_ARCHIVE_SETTLE=now && seeded && check "보관함 화면의 짝 채우기·전체 보기(실제 브라우저)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-pairs.cjs "$BASE" "$ROOT"; finish
    start BANGJU_ARCHIVE_SETTLE=now && seeded && check "보관함 표의 칸에 적는 도중에 표가 다시 그려져도 글이 끊기지 않기(실제 브라우저)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-typing.cjs "$BASE" "$ROOT"; finish
    start BANGJU_ARCHIVE_SETTLE=now && seeded && check "보관함 화면의 이름으로 Realm에서 찾기(실제 브라우저)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-namefind.cjs "$BASE" "$ROOT"; finish
    start BANGJU_ARCHIVE_SETTLE=now BANGJU_LOOK_FETCH_LOCAL=1 && seeded && check "보관함 화면의 그림·카드로 봇 찾기(실제 브라우저)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-lookalike.cjs "$BASE" "$ROOT" 7993; finish
    start BANGJU_ARCHIVE_SETTLE=now BANGJU_GOOGLE_TRANSLATE_URL=http://127.0.0.1:7991 && seeded && check "보관함 화면의 번역 이름과 이름 번역(실제 브라우저)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-translate.cjs "$BASE" "$ROOT" 7991; finish
    start BANGJU_ARCHIVE_SETTLE=now && seeded && check "보관함 화면의 버튼 정리: 네 버튼과 묶음(실제 브라우저)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-menus.cjs "$BASE" "$ROOT"; finish
    start BANGJU_ARCHIVE_SETTLE=now && seeded && check "보관함 화면의 '오래 안 쓴 것만 보기': 쓰는 것 탭에서 날수로 걸러 보기, 보기만 바뀌고 아무것도 고르거나 저장하지 않음(실제 브라우저)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-idle.cjs "$BASE" "$ROOT"; finish
    start BANGJU_ARCHIVE_SETTLE=now && seeded && check "보관함 표의 칸 폭 끌어서 바꾸기, 표 보기의 맨 위 줄 폭(실제 브라우저)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-colwidth.cjs "$BASE" "$ROOT"; finish
    start BANGJU_ARCHIVE_SETTLE=now && seeded && check "내용이 똑같은 봇 알림(실제 브라우저)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-twins.cjs "$BASE"; finish
    start && seeded && check "무엇이 큰가 화면(실제 브라우저)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-size.cjs "$BASE"; finish
    start && seeded && check "업데이트 확인 화면(실제 브라우저)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-update.cjs "$BASE" "$ROOT" $PORT "$LOG"; finish
    start && seeded && check "이 기기 기억하기·기억 지우기, 업데이트 팝업(방주 화면, 실제 브라우저)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-remember.cjs "$BASE"; finish
    # the app itself: built first, then driven in the browser against a seeded server
    if [ $APP -eq 1 ]; then
      if (cd "$REPO" && NODE_OPTIONS=--max-old-space-size=4096 node node_modules/vite/bin/vite.js build > "$WORK/build.log" 2>&1); then
        start BANGJU_ARCHIVE_SETTLE=now && node seed2.cjs "$BASE" 240 > /dev/null && check "간편 모드 화면(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-easy.cjs "$BASE" "$ROOT"; finish
        start BANGJU_ARCHIVE_SETTLE=now && seeded && check "사이트 프롬으로 작품 만들기(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-site.cjs "$BASE" "$ROOT"; finish
        start BANGJU_ARCHIVE_SETTLE=now && seeded && check "간편 모드의 옆 창(모듈·플러그인), 봇에 모듈 묶기, 봇↔모듈 만들기, 윗줄 버튼 자리(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-easy-addons.cjs "$BASE" "$ROOT"; finish
        start BANGJU_ARCHIVE_SETTLE=now && seeded && check "카드 내보내기: 보안 연결이 아닌 주소(NAS의 http 주소)에서도 팝업·바깥 페이지 없이 파일이 나오는지, 고르는 상자의 글이 삐져나오지 않는지, JSON의 크기 안내·막기·에셋 빼고(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-easy-export-http.cjs "$BASE" "$ROOT"; finish
        start BANGJU_ARCHIVE_SETTLE=now && seeded && check "작품 화면의 대화 기록과 이어하기: 한 번만 묻는지, 늦는 대화 하나가 화면을 붙잡지 않는지(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-easy-history.cjs "$BASE" "$ROOT"; finish
        start BANGJU_ARCHIVE_SETTLE=now && seeded && check "간편 설정의 '앱을 여는 데 걸린 시간': 열 때마다 한 줄(숫자만), 휴대폰이 테일스케일로 연 것을 PC에서 보기, 지우기, 저장 자료에는 쓰지 않음(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-easy-startup-log.cjs "$BASE" "$ROOT"; finish
        start BANGJU_ARCHIVE_SETTLE=now && seeded && check "휴대폰에서 끝까지 못 연 것도 남는지: 테일스케일의 https처럼 이어 준 주소, 받다가 멈추기, 느리지만 열리기, 비밀번호를 기다린 시간 빼기(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-start-phone.cjs "$BASE" "$ROOT"; finish
        start BANGJU_ARCHIVE_SETTLE=now && seeded && check "간편 모드의 옆 창 '대화' 탭: 대화 옆에 세워 두고 모델·토글·대화 바꾸기, 홈에 다녀와도·앱을 새로 열어도 그대로, 폰에서는 저절로 열리지 않기, 나눠서 여는 순서(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-easy-side-chat.cjs "$BASE" "$ROOT"; finish
        start BANGJU_ARCHIVE_SETTLE=now && seeded && check "간편 모드의 옆 창 '작품' 탭과 크기 조절: 갤러리·배경음악·독자 게시판, 작품 설정을 대화 옆에서, 경계 끌기와 기억, 폰, 늦게 온 모델 이름(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-easy-side-work.cjs "$BASE" "$ROOT"; finish
        start BANGJU_ARCHIVE_SETTLE=now && seeded && check "옆 창의 이미지 탭: 캐릭터·감정·추가 에셋·켜진 모듈의 이미지를 구별해서 대화 옆에서 바로 보기, 긴 이름의 다른 부분이 보이는지, 작은 그림, 이름으로 찾기, 크게 보기, 고치지 않는지(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-easy-side-assets.cjs "$BASE" "$ROOT"; finish
        start BANGJU_ARCHIVE_SETTLE=now && seeded && check "옆 창의 이미지 탭: 캐릭터가 여럿이면 목록이 먼저, 성이 같은 캐릭터, 정렬, 찾기, 목록 고치기(에셋의 이름과 작품은 그대로인지), 폰(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-easy-side-people.cjs "$BASE" "$ROOT"; finish
        start BANGJU_ARCHIVE_SETTLE=now && seeded && check "옆 창의 + 버튼으로 모듈·플러그인 넣기: 파일에서, 새로 만들기, 폴더, 그만두기, 잘못된 파일, 같은 플러그인을 다시(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-easy-add.cjs "$BASE" "$ROOT"; finish
        start BANGJU_ARCHIVE_SETTLE=now && seeded && check "옆 창 안에서 모듈 수정: 목록의 자리 그대로, 다섯 탭, 저장, 그림 뷰어·로어북 편집기와 Esc, 큰 창으로, 폰(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-easy-panel-edit.cjs "$BASE" "$ROOT"; finish
        start BANGJU_ARCHIVE_SETTLE=now && seeded && check "상태창: 상태 탭, 앞 턴 넘겨 보기, 대화에서는 접기, 고르기, 없는 대화, 폰의 한 줄(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-easy-status.cjs "$BASE" "$ROOT"; finish
        start BANGJU_ARCHIVE_SETTLE=now && seeded && check "상태창 고친 것: 대화 안의 고르는 칸이 그대로인지, 접기가 다른 상자를 접지 않는지, 아카라이브용 복사, 늦은 답과 저장하지 못할 때, 쉬지 않고 바뀌는 글, 번역을 새로 시키지 않는지, 답을 쓰는 동안(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-easy-status-fixes.cjs "$BASE" "$ROOT"; finish
        start BANGJU_ARCHIVE_SETTLE=now && seeded && check "상태창 접기: 접은 뒤에 항목이 달라져도 따라가는지, 다른 상자는 접지 않는지, 같은 작품의 다른 대화, 접은 채 자동으로 찾기(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-easy-status-fold.cjs "$BASE" "$ROOT"; finish
        start BANGJU_ARCHIVE_SETTLE=now && seeded && check "상태창 찾기: 쓰는 작품·보관함·모듈·플러그인 가려내기, 읽기만 하는지, 대화 배경과 플러그인의 칸에 있는 상태창(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-easy-status-hunt.cjs "$BASE" "$ROOT"; finish
        start BANGJU_ARCHIVE_SETTLE=now && seeded && check "플러그인을 켜고 끌 때: 만들던 답이 끊기지 않는지, 끈 뒤에도 모델이 되는지, 연달아 끄기(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-plugin-switch.cjs "$BASE" "$ROOT"; finish
        start BANGJU_ARCHIVE_SETTLE=now && seeded && check "플러그인의 설정 · 권한: 계속 허용, 아니오, 막으면 정말 못 쓰는지, 묻기로 되돌리기, 업데이트 뒤, 설정값, 폰(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-easy-permissions.cjs "$BASE" "$ROOT"; finish
        start BANGJU_ARCHIVE_SETTLE=now && seeded && check "저사양 모드: 흐림과 부드러운 움직임이 남지 않는지, 이 기기에만, 끄면 전과 같이(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-light.cjs "$BASE" "$ROOT"; finish
        start BANGJU_ARCHIVE_SETTLE=now && seeded && check "대화에서 나가기: 제 모듈이 묶인 봇의 대화를 닫을 때 멈추지 않는지, 간편 모드와 원래 화면(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-leave-chat.cjs "$BASE" "$ROOT"; finish
        start BANGJU_ARCHIVE_SETTLE=now && seeded && check "고른 플러그인 모델이 없을 때: OpenAI로 보내지 않고 까닭을 말하는지, 앱을 연 직후에는 플러그인을 기다리는지(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-missing-model.cjs "$BASE" "$ROOT"; finish
        start BANGJU_ARCHIVE_SETTLE=now && seeded && check "모듈 보관함(껍데기)·불러오기·영구 삭제, 플러그인 이전 버전 되돌리기, 없어진 모듈 흔적 지우기(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-easy-kept.cjs "$BASE" "$ROOT"; finish
        start BANGJU_COVER_PAUSE_MS=300 && seeded && check "에셋 미리보기의 작은 그림: 만드는 동안 앱이 막히지 않는지, 중간에 나가기, 그림 탭과 그림 뷰어(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-asset-preview.cjs "$BASE" "$ROOT"; finish
        start BANGJU_ARCHIVE_SETTLE=now && seeded && check "플러그인 저장 자료를 플러그인과 같이 보관·불러오기(겹치면 먼저 묻기)·영구 삭제(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-easy-stored.cjs "$BASE"; finish
        start BANGJU_ARCHIVE_SETTLE=now && seeded && check '간편 모드에서 다니기: 뒤로는 한 단계 위로·홈 버튼(전체 설정에 다녀온 뒤에도), 시작 상황 펼쳐 보기, 로어북 편집기와 작품 설정 창(실제 브라우저, 실제 앱)' env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-easy-nav.cjs "$BASE"; finish
        start BANGJU_ARCHIVE_SETTLE=now && seeded && check 'RisuBard의 네 화면(페르소나 빌더·로어 빌더·첫 메시지 스튜디오의 번역·로어 분석)에서 쓸 모델 고르기: 고르지 않으면 전과 같이, 고르면 그 모델로, 모델에 가는 글은 그대로(실제 브라우저, 실제 앱)' env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-easy-places.cjs "$BASE"; finish
        start && seeded && check "챗봇 AI 한 줄 소개·등장인물, 항목 이름만 보내기: 모델에 가는 글과 넣기 전 확인, 레거시 주·보조 모델 고르기, 모델의 생각 걷어내기, 연필로 고치기(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-easy-botintro.cjs "$BASE"; finish
        start && seeded && check "쓰는 작품의 이름으로 Realm에서 찾기, 앱 안의 업데이트 팝업(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-easy-namefind.cjs "$BASE"; finish
        start && seeded && check "변수를 쓰는 작품 세기: 열어 보지 않은 채팅의 값, 이름만 복사, 읽기만 함(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-easy-varcount.cjs "$BASE"; finish
        # (the server in its usual mode here: it tidies up after a move later, as on the NAS)
        start && seeded && check "앱이 시작할 때의 그림 자동 정리: 보관된 봇의 그림은 남고, 정말 안 쓰는 그림은 다 지워지는지(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-autoclean.cjs "$BASE" "$ROOT"; finish
        start && seeded && check "낡은 화면과 멀쩡한 화면: 옮긴 뒤·서버를 다시 켠 뒤·새로고침한 탭·다른 기기는 저장되고, 옛 목록을 든 화면은 저장이 멈췄다는 창이 뜨는지(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-stale.cjs "$BASE" "$ROOT" $PORT "$LOG"; finish
        start && seeded && check "두 기기와 두 탭: 한 기기·탭 둘·보관함 화면과 같이·답이 오는 중에 다른 기기를 열어도 막히지 않고, 다른 기기에서 고친 뒤의 옛 화면은 서버를 다시 켜도 막히고, 보내려던 말이 남는지(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-devices.cjs "$BASE" "$ROOT" $PORT "$LOG"; finish
        start && node seed2.cjs "$BASE" 60 > /dev/null && check "간편 홈의 네 버튼·카드 크기, 들어갈 때의 진행 표시, 간편 홈에서 보관함으로(실제 브라우저, 실제 앱)" env NODE_PATH="${PUPPETEER_DIR:-$WORK/browser}/node_modules" CHROME="$CHROME" node page-easy-home.cjs "$BASE" "$ROOT" 7995; finish
      else FAILED=$((FAILED + 1)); SUMMARY="$SUMMARY\n  실패  앱 짓기"; echo "=== 앱 짓기: 실패"; tail -30 "$WORK/build.log"; fi
    fi
  else SKIPPED=$((SKIPPED + 1)); SUMMARY="$SUMMARY\n  건너뜀  화면(실제 브라우저): puppeteer-core를 받지 못함"; fi
else SKIPPED=$((SKIPPED + 1)); SUMMARY="$SUMMARY\n  건너뜀  화면(실제 브라우저): Chrome 없음"; fi

if [ $SCALE -eq 1 ]; then
  start BANGJU_ARCHIVE_SETTLE_DELAY_MS=3000 && NODE_OPTIONS=--max-old-space-size=5000 node seed3.cjs "$BASE" 1150 > /dev/null 2>&1 \
    && check "t11 많이 옮길 때(봇 1,150개)" env NODE_OPTIONS=--max-old-space-size=5000 node t11.cjs "$BASE"; finish
fi

if [ $APP -eq 1 ]; then
  out="$(cd "$REPO" && node node_modules/vitest/vitest.mjs run src/ts/easyMode 2>&1)"; code=$?
  line="$(grep -E '^ +Tests ' <<< "$out" | tail -1 | sed 's/^ *//')"
  if [ $code -eq 0 ]; then PASSED=$((PASSED + 1)); SUMMARY="$SUMMARY\n  통과  간편 모드 단위 시험 ($line)"; echo "=== 간편 모드 단위 시험: 통과 ($line)"
  else FAILED=$((FAILED + 1)); SUMMARY="$SUMMARY\n  실패  간편 모드 단위 시험 ($line)"; echo "=== 간편 모드 단위 시험: 실패"; tail -40 <<< "$out"; fi
  out="$(cd "$REPO" && pnpm exec vitest run --config vitest.config.server.ts 2>&1)"; code=$?
  line="$(grep -E '^ +Tests ' <<< "$out" | tail -1 | sed 's/^ *//')"
  if [ $code -eq 0 ]; then PASSED=$((PASSED + 1)); SUMMARY="$SUMMARY\n  통과  앱의 서버 테스트 ($line)"; echo "=== 앱의 서버 테스트: 통과 ($line)"
  else FAILED=$((FAILED + 1)); SUMMARY="$SUMMARY\n  실패  앱의 서버 테스트 ($line)"; echo "=== 앱의 서버 테스트: 실패"; tail -40 <<< "$out"; fi
fi

echo; echo "방주 전체 점검: 통과 $PASSED, 실패 $FAILED, 건너뜀 $SKIPPED"; echo -e "$SUMMARY"
[ $FAILED -eq 0 ] && rm -rf "$WORK"
[ $FAILED -eq 0 ]
