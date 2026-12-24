#!/bin/bash
# usage: srv.sh <port> <data root> <log>   (re)starts a local test server on that port with that data folder
PORT=$1; ROOT=$2; LOG=$3
DIR="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$DIR/../.." && pwd)"
"$DIR/stop.sh" $PORT || exit 1
# RisuBard의 새 버전 알림은 끈다: 새 버전이 나온 날부터 앱을 열 때마다 창이 떠서 화면 시험이 누르려는 것을 가린다(2026-12-25, v1.1.11이 나온 뒤
# 인터넷이 되는 GitHub의 점검에서 16개가 한꺼번에 실패함). 방주의 업데이트 확인 화면은 다른 길이라 상관없다.
export RISU_UPDATE_CHECK="${RISU_UPDATE_CHECK:-false}"
cd "$REPO" && (PORT=$PORT RISUBARD_DATA_ROOT=$ROOT nohup node server/node/server.cjs > $LOG 2>&1 &)
for i in $(seq 1 60); do
  if curl -s -o /dev/null http://127.0.0.1:$PORT/api/test_auth; then echo "server up on $PORT"; exit 0; fi
  sleep 0.5
done
echo "server did not start"; tail -20 $LOG; exit 1
