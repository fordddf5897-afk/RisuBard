// 방주(g42): 플러그인이 모델을 알렸다는 신호.
//
// 플러그인의 모델 목록(v3.svelte.ts의 customV3ProviderMetaStore)은 화면이 지켜보는 값이 아니다. 그래서 사이드바가 플러그인보다 먼저
// 그려지면, 플러그인이 모델을 알린 뒤에도 이름이 "pluginmodel:::[PM] …"로 남았다(2026-12-23 사용자의 사진). 멀쩡한데 고장처럼 보였다.
// 목록은 그대로 두고, 바뀔 때마다 이 수를 올린다. 이름을 보여 주는 곳(ModelList.svelte)이 이 수를 같이 읽는다.
//
// RisuBard의 화면이 불러오는 파일이라 다른 것은 아무것도 불러오지 않는다(까닭은 helperPlaceLink.ts).
let changes = $state(0)
export const pluginModelsSeen = (): number => changes
export function notePluginModels(): void { changes++ }
