// 방주(g58): 플러그인의 코드를 새것으로 바꿔도, 사용자가 적어 둔 설정값과 켜고 끈 것은 그대로 둔다.
//
// RisuBard의 importPlugin은 새 코드로 플러그인 기록을 처음부터 새로 만든다: 설정값(realArg)은 모두 빈 값과 0, 켜짐은 언제나 true.
// 그래서 업데이트하거나 이미 있는 플러그인의 새 파일을 넣으면, 적어 둔 API 키가 지워지고 꺼 둔 플러그인이 켜져서 바로 돌았다(2026-12-30에 찾음).
// importPlugin이 새 기록을 저장하고 플러그인을 켜기 **전에** 여기를 부른다(plugins.svelte.ts의 한 줄). 나중에 고쳐 넣으면 그 사이에
// 빈 설정값이 서버에 저장되고, 꺼 둔 플러그인이 잠깐 돈다.
//
// 이 파일은 RisuBard의 파일이 불러오므로 다른 것을 끌어오지 않는다.

interface PluginSettings {
    arguments?: Record<string, unknown>
    realArg?: Record<string, unknown>
    enabled?: boolean
}

const has = (map: unknown, key: string) => Boolean(map) && Object.prototype.hasOwnProperty.call(map, key)
const isEmpty = (value: unknown) => value === undefined || value === null || value === '' || value === 0

/** What of the settings the new code has no place for (the same name, of the same kind): only the ones something was written in. */
export function settingsLeftOut(next: PluginSettings, before: PluginSettings): string[] {
    return Object.keys(before.realArg ?? {}).filter((key) => !isEmpty(before.realArg?.[key]) && !fits(next, before, key))
}

/** The new code has a setting of this name and of the same kind as before. */
function fits(next: PluginSettings, before: PluginSettings, key: string): boolean {
    return has(next.arguments, key) && has(before.arguments, key) && JSON.stringify(next.arguments?.[key]) === JSON.stringify(before.arguments?.[key])
}

/**
 * `next` is the record just made out of the new code; `before` is the plugin whose place it takes (undefined for a plugin that was not there).
 * Every setting the new code still has keeps what was written in it, and the plugin stays on or off as it was. New settings keep their first value.
 */
export function keepPluginSettings<T extends PluginSettings>(next: T, before: PluginSettings | undefined): T {
    if (!before) return next
    for (const key of Object.keys(before.realArg ?? {})) {
        const value = before.realArg?.[key]
        if (fits(next, before, key) && value !== undefined && value !== null) (next.realArg as Record<string, unknown>)[key] = value
    }
    next.enabled = Boolean(before.enabled)
    return next
}
