#!/bin/bash
# 방주: 만들어진 설치본(이미지)이 지금 작업 폴더의 것과 같은지 본다. 이미지를 통째로 받지 않고, 필요한 층만 받아 푼다.
#   ./image-check.sh <이름표> [앱 묶음에서 찾을 글자...]
#   예) ./image-check.sh sha-a883ce4 "data-easy-helper-place" "이 화면에 쓸 모델"
# 보는 것:
#   1) server/node/bangju 의 모든 파일과 server/node/server.cjs 가 작업 폴더의 것과 같은지
#   2) 화면 맨 아래에 나올 "코드" 값(보관함 쪽 파일 12개의 지문)이 작업 폴더의 것과 같은지
#   3) 이미지에 적힌 커밋과 이름표
#   4) 지어진 앱(dist)에 준 글자들이 들어 있는지 — 새 화면의 표시 이름이나 화면 글을 준다
# 이미지는 공개라서 로그인 없이 받는다. 저장소 이름은 IMAGE_REPO로 바꿀 수 있다.
set -u
TAG="${1:-}"; [ -n "$TAG" ] || { sed -n '2,10p' "$0"; exit 2; }
shift
REPO="${IMAGE_REPO:-fordddf5897-afk/risubard}"
SRC="$(cd "$(dirname "$0")/../.." && pwd)"
WORK="${TMPDIR:-/tmp}/bangju-image/$TAG"
rm -rf "$WORK"; mkdir -p "$WORK/app" "$WORK/dist"; cd "$WORK" || exit 1
MARK_FILES="archive.cjs archive-routes.cjs archive-page.html tag-edit.cjs twins.cjs measure.cjs app-folders.cjs makers.cjs catalog.cjs looks.cjs names.cjs addon-archive.cjs"
mark() { (cd "$1" && cat $MARK_FILES 2> /dev/null | sha256sum | cut -c1-7); }
TOKEN=$(curl -s "https://ghcr.io/token?scope=repository:$REPO:pull" | python3 -I -c "import json,sys; print(json.load(sys.stdin)['token'])")
ACCEPT='Accept: application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json'
curl -s -H "Authorization: Bearer $TOKEN" -H "$ACCEPT" "https://ghcr.io/v2/$REPO/manifests/$TAG" -o index.json
DIGEST=$(python3 -I -c "
import json
d=json.load(open('index.json'))
m=[x for x in d.get('manifests',[]) if x.get('platform',{}).get('architecture')=='amd64' and x.get('platform',{}).get('os')=='linux']
print(m[0]['digest'] if m else '')" 2> /dev/null)
if [ -n "$DIGEST" ]; then curl -s -H "Authorization: Bearer $TOKEN" -H "$ACCEPT" "https://ghcr.io/v2/$REPO/manifests/$DIGEST" -o manifest.json; else cp index.json manifest.json; fi
python3 -I -c "
import json
for l in json.load(open('manifest.json')).get('layers',[]): print(l['digest'], l['size'])" > layers.txt 2> /dev/null
[ -s layers.txt ] || { echo "the image $REPO:$TAG is not there (yet)"; exit 1; }
while read -r digest size; do
  [ "$size" -gt 400000000 ] && continue
  curl -sL -H "Authorization: Bearer $TOKEN" "https://ghcr.io/v2/$REPO/blobs/$digest" -o layer.tgz
  [ "$size" -le 60000000 ] && tar -xzf layer.tgz -C app --wildcards '*server/node/bangju/*' '*server/node/server.cjs' '*bangju-build-info*' 2> /dev/null
  tar -xzf layer.tgz -C dist --wildcards '*app/dist/assets/*.js' '*app/dist/index.html' 2> /dev/null
done < layers.txt
rm -f layer.tgz
BAD=0
IMAGE_BANGJU="$(find app -type d -path '*server/node/bangju' | head -1)"
[ -n "$IMAGE_BANGJU" ] || { echo "no server/node/bangju in the image"; exit 1; }
same=0
for f in "$SRC"/server/node/bangju/*; do
  [ -f "$f" ] || continue
  if cmp -s "$f" "$IMAGE_BANGJU/$(basename "$f")"; then same=$((same + 1)); else BAD=1; echo "DIFFERENT  server/node/bangju/$(basename "$f")"; fi
done
echo "server/node/bangju: $same files the same as the working folder"
if cmp -s "$SRC/server/node/server.cjs" "$(dirname "$IMAGE_BANGJU")/server.cjs"; then echo "server.cjs: the same"; else BAD=1; echo "DIFFERENT  server/node/server.cjs"; fi
echo "code mark: image $(mark "$IMAGE_BANGJU") / working folder $(mark "$SRC/server/node/bangju")"
[ "$(mark "$IMAGE_BANGJU")" = "$(mark "$SRC/server/node/bangju")" ] || BAD=1
find app -name '*build-info*' -exec cat {} \; 2> /dev/null | head -3; echo
echo "built app in the image: $(find dist -name '*.js' | wc -l) js files, index.html: $(find dist -name index.html | wc -l)"
for marker in "$@"; do
  if grep -rlq -- "$marker" dist 2> /dev/null; then echo "  found    $marker"; else BAD=1; echo "  MISSING  $marker"; fi
done
[ "$BAD" -eq 0 ] && echo "OK: the image matches" || { echo "NOT OK"; exit 1; }
