// 방주: 간편 모드의 옆 창이 앱의 값을 실제로 바꾸는 곳.
// RisuBard의 원래 화면이 하는 일을 같은 값에, 같은 순서로 한다:
//   모듈 켜고 끄기·봇에 묶기 = 채팅 메뉴의 모듈 창(ModuleChatMenu)의 지구·말풍선 단추,
//   플러그인 켜고 끄기 = 플러그인 설정(PluginSettings)의 전원 단추,
//   봇 → 모듈 = 봇 설정의 "모듈로 변환", 모듈 → 봇 = 앱에 있는 변환 함수(단추만 없었다).
import { DBState, ReloadGUIPointer } from 'src/ts/stores.svelte'
import { getDatabase, type character } from 'src/ts/storage/database.svelte'
import { checkCharOrder, requestImmediateSave, trackCharacterForSave } from 'src/ts/globalApi.svelte'
import { convertCharacterToModule, convertModuleToCharacter } from 'src/ts/interchangeability'
import { pinCharacterVaultQuickAccess } from 'src/ts/characterVault'
import { loadPlugins } from 'src/ts/plugins/plugins.svelte'
import { toggleId } from './addons'

function changed() {
    ReloadGUIPointer.update((value) => value + 1)
    void requestImmediateSave()
}

/** On or off for every bot (the app's `enabledModules`). */
export function toggleModuleEverywhere(moduleId: string) {
    DBState.db.enabledModules = toggleId(DBState.db.enabledModules, moduleId)
    changed()
}

/** On or off for this bot only (the app's per-bot `modules` list). False when there is no such bot. */
export function toggleModuleForBot(chaId: string, moduleId: string): boolean {
    const bot = DBState.db.characters.find((item) => item?.chaId === chaId) as character | undefined
    if (!bot) return false
    bot.modules = toggleId(bot.modules, moduleId)
    // the app watches only the selected bot for edits: on a work's page this bot is not the selected one
    trackCharacterForSave(chaId)
    changed()
    return true
}

/** The plugin's power button: the app unloads or loads it at once. */
export function togglePlugin(index: number): boolean {
    const plugin = DBState.db.plugins?.[index]
    if (!plugin) return false
    plugin.enabled = !plugin.enabled
    DBState.db.plugins[index] = plugin
    void loadPlugins()
    void requestImmediateSave()
    return true
}

/** A new module made out of this bot (the bot stays as it is). The new module is off. */
export function makeModuleFromBot(chaId: string): { id: string; name: string } | null {
    const found = DBState.db.characters.find((item) => item?.chaId === chaId)
    // a group chat is not one bot: there is nothing to make a module of
    if (!found || (found as { type?: string }).type === 'group') return null
    const module = convertCharacterToModule(found as character)
    DBState.db.modules.push(module)
    changed()
    return { id: module.id, name: module.name }
}

/** A new bot made out of this module (the module stays as it is). Null for a module that cannot be a bot (MCP). */
export function makeBotFromModule(moduleId: string): { chaId: string; name: string } | null {
    const module = (DBState.db.modules ?? []).find((item) => item.id === moduleId)
    if (!module || module.mcp) return null
    const bot = convertModuleToCharacter(module)
    // the same steps as the app's own "new character"
    const db = getDatabase()
    db.characters.push(bot)
    pinCharacterVaultQuickAccess(db, bot.chaId)
    checkCharOrder()
    trackCharacterForSave(bot.chaId)
    changed()
    return { chaId: bot.chaId, name: bot.name }
}
