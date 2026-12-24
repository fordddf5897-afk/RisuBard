// 방주(g49): 플러그인이 멈출 때, 그 플러그인을 기다리던 일이 영영 멈추지 않게.
//   앱은 플러그인을 켜고 끄거나 업데이트할 때 플러그인을 모두 내렸다가 다시 올린다. 내려간 플러그인은 대답하지 않는데, RisuBard는 그 대답을 계속 기다렸다:
//     - 답을 만들던 중이면 그 답이 끝나지 않았다(최대 10분).
//     - "주고받는 글 바꾸기"를 쓰는 플러그인은 내려간 것도 목록에 남아서, 그 뒤로는 어떤 말도 나가지 않았다(앱을 다시 열 때까지).
//   그래서 올라간 플러그인마다 "살아 있는 동안"을 하나씩 두고(newLife), 내려가면(endLife) 기다리던 일을 바로 끝낸다.
//   RisuBard의 v3.svelte.ts가 부른다. 아무것도 불러오지 않는 작은 파일이다.

export interface PluginLife {
    stopped: boolean
    /** Whoever waits for the plugin now. */
    ends: Set<() => void>
    /** What was handed to the app in place of the plugin's own function, so that the same one can be taken out again. */
    made: WeakMap<object, unknown>
}
const lives = new Map<string, PluginLife>()

export function newLife(plugin: string): PluginLife {
    const life: PluginLife = { stopped: false, ends: new Set(), made: new WeakMap() }
    lives.set(plugin, life)
    return life
}
export function endLife(plugin: string): void {
    const life = lives.get(plugin)
    if (!life) return
    lives.delete(plugin)
    life.stopped = true
    for (const end of [...life.ends]) end()
}

/** Something waits for a plugin right now. */
export const pluginsBusy = (): boolean => [...lives.values()].some((life) => life.ends.size > 0)

/** The plugin's answer; or, when it is stopped before it answers (or was already), what is given instead. */
export async function whileAlive<T>(life: PluginLife, call: () => T | Promise<T>, instead: () => T): Promise<T> {
    if (life.stopped) return instead()
    let end = () => {}
    const stopped = new Promise<T>((resolve) => { end = () => resolve(instead()) })
    life.ends.add(end)
    try { return await Promise.race([call(), stopped]) }
    finally { life.ends.delete(end) }
}

/** For a function that gets a text (or messages) and gives it back changed: from a stopped plugin it comes back as it was. */
export function aliveEdit<F extends (content: never, ...rest: never[]) => unknown>(life: PluginLife, edit: F): F {
    const before = life.made.get(edit) as F | undefined
    if (before) return before
    const made = ((content: never, ...rest: never[]) => whileAlive(life, () => edit(content, ...rest), () => content)) as unknown as F
    life.made.set(edit, made)
    return made
}

/** What the chat says when the plugin of the model was stopped in the middle of an answer. */
export const modelStoppedWords = (plugin: string): string => `플러그인 "${plugin}"이(가) 꺼지거나 다시 켜져서 답을 끝까지 받지 못했습니다. 다시 보내 주세요.`
