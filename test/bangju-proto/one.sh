#!/bin/bash
# 방주: 시험 하나만 돌린다(새 서버, 새 가짜 자료). 전체 점검(run-all.sh)을 돌리기 전에 하나씩 볼 때 쓴다.
#   ./one.sh <시험 파일> [가짜 봇 수=12] [포트=7841]
#   예) ./one.sh page-easy-nav.cjs       ./one.sh page-easy.cjs 240       ./one.sh t17.cjs
# 앱을 여는 화면 시험(page-easy-*.cjs)은 먼저 저장소 맨 위에서 앱을 지어 둬야 한다:
#   NODE_OPTIONS=--max-old-space-size=4096 node node_modules/vite/bin/vite.js build
# 시험마다 필요한 가짜 봇 수와 서버 설정은 run-all.sh의 그 시험 줄에 적혀 있다(대부분 12개. page-easy.cjs는 240개).
# page-update.cjs와 page-translate.cjs는 따로 받는 값이 있어서 run-all.sh에 적힌 대로 돌린다.
# 브라우저: Chrome은 있는 것을 쓰고(CHROME으로 바꿀 수 있다), puppeteer-core는 PUPPETEER_DIR에 없으면 받아 둔다.
# 결과: 한 줄 요약과 PASS가 아닌 줄들. 전체 출력은 /tmp/bangju-one-<포트>.txt
TEST="$1"; COUNT="${2:-12}"; PORT="${3:-7841}"
[ -n "$TEST" ] || { sed -n '2,10p' "$0"; exit 2; }
cd "$(dirname "$0")" || exit 1
[ -f "$TEST" ] || { echo "no such test here: $TEST"; exit 2; }
ROOT="/tmp/bangju-one-data-$PORT"; OUT="/tmp/bangju-one-$PORT.txt"
export CHROME="${CHROME:-$(command -v google-chrome || command -v chromium || command -v chromium-browser)}"
PUPPETEER_DIR="${PUPPETEER_DIR:-/tmp/bangju-browser}"
if ! NODE_PATH="$PUPPETEER_DIR/node_modules" node -e "require('puppeteer-core')" 2> /dev/null; then
  mkdir -p "$PUPPETEER_DIR" && (cd "$PUPPETEER_DIR" && npm init -y > /dev/null 2>&1 && npm install --no-audit --no-fund puppeteer-core > /dev/null 2>&1)
fi
rm -rf "$ROOT"
BANGJU_ARCHIVE_SETTLE=now ./srv.sh "$PORT" "$ROOT" "/tmp/bangju-one-server-$PORT.log" > /dev/null || { echo "server did not start (port $PORT)"; tail -20 "/tmp/bangju-one-server-$PORT.log"; exit 1; }
node seed2.cjs "http://127.0.0.1:$PORT" "$COUNT" > "$OUT" 2>&1 || { echo "the made-up data could not be put in:"; tail -10 "$OUT"; ./stop.sh "$PORT" > /dev/null 2>&1; exit 1; }
NODE_PATH="$PUPPETEER_DIR/node_modules" BANGJU_ARCHIVE_SETTLE=now node "$TEST" "http://127.0.0.1:$PORT" "$ROOT" > "$OUT" 2>&1
CODE=$?
./stop.sh "$PORT" > /dev/null 2>&1
echo "$TEST exit $CODE pass $(grep -c '^PASS' "$OUT") fail $(grep -c '^FAIL' "$OUT")"
grep -v '^PASS' "$OUT" | cut -c1-1000 | head -14
[ "$CODE" -eq 0 ] && ! grep -q '^FAIL' "$OUT"
