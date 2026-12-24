// 방주(g48): 목록의 줄마다 하나뿐인 열쇠.
//   화면의 목록은 줄마다 열쇠로 구분하는데, 같은 열쇠가 둘이면 Svelte가 그 자리에서 멈춘다(each_key_duplicate: 옆 창 전체가 오류가 된다).
//   열쇠가 저장 자료나 플러그인에서 오면 같은 것이 둘일 수 있다: 플러그인이 홈 버튼과 설정 메뉴를 같은 id로 넣거나, 이름이 같은 플러그인이 둘이거나.
//   첫 줄은 제 열쇠 그대로, 되풀이되는 줄은 뒤에 번호를 붙인다. 쓰는 법: {#each rows as row, at (keys[at])}
export function rowKeys<T>(rows: readonly T[], keyOf: (row: T) => unknown): string[] {
    const seen = new Map<string, number>()
    const made = new Set<string>()
    return rows.map((row) => {
        const own = String(keyOf(row) ?? '')
        let count = seen.get(own) ?? 0
        let key = count ? `${own}\n${count + 1}` : own
        while (made.has(key)) { count += 1; key = `${own}\n${count + 1}` }
        seen.set(own, count + 1)
        made.add(key)
        return key
    })
}
