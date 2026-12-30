// 방주(g56): RisuBard의 플러그인 설정에 있는 방패 버튼을 눌렀을 때.
//   RisuBard 1.1.11부터 이 버튼은 권한을 고르는 창을 연다. 방주는 권한을 간편 모드에서 정하고(pluginPermissions.ts) 그것이 먼저라서,
//   고르는 곳이 둘이면 서로 어긋난다. 그래서 그 창 대신 어디서 정하는지 알려 주고, 전부터 이 버튼이 하던 "권한 응답 초기화"만 여기서 한다.
//   지우는 일은 RisuBard의 함수가 한다(v3.svelte.ts의 resetPluginPermission. 방주에서 정한 것도 거기서 같이 지운다).
import { language } from 'src/lang'
import { alertConfirmMulti, notifySuccess } from '../alert'

export const shieldTitle = (name: string): string => `"${name}"의 권한`
export const SHIELD_WORDS = '권한은 간편 모드에서 정합니다.\n옆 창 → 플러그인 → 이름 → 설정 · 권한\n\n"권한 응답 초기화"를 누르면 이 플러그인에 허용하거나 막아 둔 것을 모두 지웁니다. 다음에 쓸 때 다시 묻습니다.'

export async function openPluginShield(plugin: { name: string; displayName?: string }, reset: (name: string) => Promise<void>): Promise<void> {
    const name = plugin.displayName ?? plugin.name
    if (await alertConfirmMulti(shieldTitle(name), [{ label: language.resetPluginPermission, variant: 'destructive' }], SHIELD_WORDS) !== 0) return
    await reset(plugin.name)
    notifySuccess(language.resetPluginPermissionDone.replace('{}', name))
}
