# 방주: run-all.sh가 쓰는 세는 부분. 시험을 돌리고, 통과와 실패와 건너뜀을 센다(t42.cjs가 이것만 따로 불러 본다).
# 시험은 run-all.sh에 `start … && seeded && check "이름" …; finish` 한 줄로 적혀 있다. 서버가 못 뜨거나 가짜 자료를 넣지 못하면
# 그 줄의 check까지 가지 않는데, 전에는 그때 아무 데도 세지 않아서 시험이 빠진 채로 "실패 0"이 나왔다(2026-12-30에 찾음).
# 지금은 줄의 끝에서 finish가 "이 서버로 시험을 하나라도 돌렸나"를 보고, 아니면 실패로 센다.
PASSED=0; FAILED=0; SKIPPED=0; SUMMARY=""
CHECKED=1      # 지금 띄운 서버로 시험을 돌렸나(서버를 띄우기 전에는 볼 것이 없다)
STOPPED_AT=""  # 시험까지 가지 못한 이유

failed() { FAILED=$((FAILED + 1)); SUMMARY="$SUMMARY\n  실패  $1"; }

# start <env assignments...> : a fresh server with an empty data folder on the next port
start() {
  PORT=$((PORT + 1)); ROOT="$WORK/data-$PORT"; LOG="$WORK/server-$PORT.log"; BASE="http://127.0.0.1:$PORT"
  CHECKED=0; STOPPED_AT="자료를 넣지 못함"
  env "$@" ./srv.sh $PORT "$ROOT" "$LOG" > /dev/null || { STOPPED_AT="서버가 뜨지 않음"; echo "server did not start (port $PORT)"; tail -20 "$LOG"; return 1; }
}
# seed <script> <count> : puts made-up bots into the server just started
seed() { node "$1" "$BASE" "$2" > "$WORK/seed-$PORT.log" 2>&1 || { echo "the made-up data could not be put in (port $PORT, $1 $2)"; tail -10 "$WORK/seed-$PORT.log"; return 1; }; }
seeded() { seed seed2.cjs "${1:-12}"; }
finish() {
  if [ $CHECKED -eq 0 ]; then
    # the name of the test that was left out: it stands in the line of run-all.sh this was called from
    local line name; line="$(sed -n "${BASH_LINENO[0]}p" "${BASH_SOURCE[1]}")"
    name="$(sed -n -e 's/.*check "\([^"]*\)".*/\1/p' -e "s/.*check '\\([^']*\\)'.*/\\1/p" <<< "$line" | head -1)"
    [ "$name" = '$label' ] && name="$label"
    failed "${name:-이름을 알 수 없는 시험} (돌리지 못함: $STOPPED_AT)"
    echo "=== ${name:-?}: 실패 (돌리지 못함: $STOPPED_AT)"
  fi
  CHECKED=1
  ./stop.sh $PORT > /dev/null 2>&1
}
# check <label> <command...> : runs one script, counts its PASS / FAIL lines. A script that says PASS nowhere has looked at nothing: that is a failure too.
check() {
  local label="$1"; shift
  CHECKED=1
  local out; out="$("$@" 2>&1)"; local code=$?
  local pass fail; pass=$(grep -c '^PASS' <<< "$out"); fail=$(grep -c '^FAIL' <<< "$out")
  if [ $code -ne 0 ] || [ "$fail" -gt 0 ] || [ "$pass" -eq 0 ] || grep -q 'TEST CRASHED\|FAILED' <<< "$out"; then
    failed "$label ($pass 통과, $fail 실패)"
    echo "=== $label: 실패"; grep -v '^PASS' <<< "$out" | head -30
  else
    PASSED=$((PASSED + 1)); SUMMARY="$SUMMARY\n  통과  $label ($pass)"
    echo "=== $label: 통과 ($pass)"
  fi
}
