// 방주: 간편 모드의 옆 창이 앱의 값을 실제로 바꾸는 곳.
// RisuBard의 원래 화면이 하는 일을 같은 값에, 같은 순서로 한다:
//   모듈 켜고 끄기·봇에 묶기 = 채팅 메뉴의 모듈 창(ModuleChatMenu)의 지구·말풍선 버튼,
//   플러그인 켜고 끄기 = 플러그인 설정(PluginSettings)의 전원 버튼,
//   봇 → 모듈 = 봇 설정의 "모듈로 변환", 모듈 → 봇 = 앱에 있는 변환 함수(버튼만 없었다).
import { DBState, ReloadGUIPointer } from 'src/ts/stores.svelte'
import { getDatabase, type character } from 'src/ts/storage/database.svelte'
import { checkCharOrder, requestImmediateSave, trackCharacterForSave } from 'src/ts/globalApi.svelte'
import { convertCharacterToModule, convertModuleToCharacter } from 'src/ts/interchangeability'
import { pinCharacterVaultQuickAccess } from 'src/ts/characterVault'
import { customProviderStore, importPlugin, loadPlugins, pluginProviderOwners, pluginV2 } from 'src/ts/plugins/plugins.svelte'
import { importModule } from 'src/ts/process/modules'
import { customV3ProviderMetaStore } from 'src/ts/plugins/apiV3/v3.svelte'
import { notePluginModels } from './pluginModelsSeen.svelte'
import { pluginsBusy } from './pluginLife'
import { notifyInfo } from 'src/ts/alert'
import { removeModules } from 'src/ts/process/moduleRemoval'
import { assignItemsToFolder, createCollectionFolder, normalizeCollectionOrganizerState, type CollectionOrganizerState } from 'src/ts/collectionOrganizer'
import { get } from 'svelte/store'
import { v4 } from 'uuid'
import { doingChat } from 'src/ts/process/generationState'
import { goneTies, toggleId, withIds } from './addons'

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

/**
 * Takes out of a bot's own module list the ids no module answers to any more (deleted modules). They do nothing already;
 * this only tidies the list. A module kept in the archive still has its shell in the app, so it is never counted here.
 * Answers how many were taken out.
 */
export function clearGoneTies(chaId: string): number {
    const bot = DBState.db.characters.find((item) => item?.chaId === chaId) as character | undefined
    if (!bot) return 0
    const gone = new Set(goneTies(bot.modules, DBState.db.modules))
    if (!gone.size) return 0
    bot.modules = (bot.modules ?? []).filter((id) => !gone.has(id))
    trackCharacterForSave(chaId)
    changed()
    return gone.size
}

/** The plugin's power button. */
export function togglePlugin(index: number): boolean {
    const plugin = DBState.db.plugins?.[index]
    if (!plugin) return false
    plugin.enabled = !plugin.enabled
    DBState.db.plugins[index] = plugin
    restartPlugins(50)
    void requestImmediateSave()
    return true
}

/**
 * Starts the plugins that are on again (the app's own way: it unloads and loads them all).
 *   - Not while an answer is being made, or the app asks a plugin's model for something behind the chat (the wiki after an answer):
 *     a plugin that gives the model must not be taken away in the middle. After a moment of quiet it goes on. Something that never ends
 *     behind the chat holds it up for three minutes at most.
 *   - Several calls in a row make one start, and never two at the same time: the later one could finish first and leave a plugin
 *     running that was just turned off.
 */
const QUIET_MS = 1200
const LONGEST_WAIT_MS = 180_000
let restartTimer = 0
let restarting = false
let restartAgain = false
export function restartPlugins(delay = 700): void {
    if (restarting) { restartAgain = true; return }
    window.clearTimeout(restartTimer)
    const since = Date.now()
    let busyAt = 0
    let told = false
    const start = async () => {
        const answering = get(doingChat)
        if (answering || (pluginsBusy() && Date.now() - since < LONGEST_WAIT_MS)) {
            busyAt = Date.now()
            if (!told) { told = true; notifyInfo('모델이 일하는 중입니다. 끝나면 플러그인을 켜고 끈 것을 반영합니다.') }
        }
        if (busyAt && Date.now() - busyAt < QUIET_MS) { restartTimer = window.setTimeout(start, 400); return }
        restarting = true
        try { await loadPlugins() }
        catch (error) { console.error('[Bangju] plugins could not be started again', error) }
        finally {
            restarting = false
            if (restartAgain) { restartAgain = false; restartPlugins(0) }
        }
    }
    restartTimer = window.setTimeout(start, delay)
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

// ---- 여러 개를 한꺼번에 ----

/** Several modules on or off for every bot. */
export function setModulesEverywhere(moduleIds: readonly string[], on: boolean) {
    DBState.db.enabledModules = withIds(DBState.db.enabledModules, moduleIds, on)
    changed()
}

/** Several modules tied to this bot, or untied. False when there is no such bot. */
export function setModulesForBot(chaId: string, moduleIds: readonly string[], on: boolean): boolean {
    const bot = DBState.db.characters.find((item) => item?.chaId === chaId) as character | undefined
    if (!bot) return false
    bot.modules = withIds(bot.modules, moduleIds, on)
    trackCharacterForSave(chaId)
    changed()
    return true
}

/** Several plugins on or off; the app loads them once. Returns how many changed. */
export function setPlugins(pluginNames: readonly string[], on: boolean): number {
    const wanted = new Set(pluginNames)
    let count = 0
    for (const [index, plugin] of (DBState.db.plugins ?? []).entries()) {
        if (!wanted.has(plugin.name) || Boolean(plugin.enabled) === on) continue
        plugin.enabled = on
        DBState.db.plugins[index] = plugin
        count++
    }
    if (count) {
        restartPlugins(50)
        void requestImmediateSave()
    }
    return count
}

/** How the modules about to be deleted are in use: on for every bot, and tied to how many bots. */
export function moduleUse(moduleIds: readonly string[]): { on: number; tiedBots: number } {
    const wanted = new Set(moduleIds)
    const enabled = new Set(DBState.db.enabledModules ?? [])
    return {
        on: moduleIds.filter((id) => enabled.has(id)).length,
        tiedBots: DBState.db.characters.filter((item) => ((item as character)?.modules ?? []).some((id) => wanted.has(id))).length,
    }
}

/** Deletes modules with the app's own function (the module settings page and the chat's module list use the same one). */
export function deleteModules(moduleIds: readonly string[]) {
    removeModules(moduleIds)
    ReloadGUIPointer.update((value) => value + 1)
}

/**
 * Deletes plugins. The app keeps this in its plugin settings page (`removePlugins` in PluginSettings.svelte, not
 * exported), so the same steps are done here in the same order: the providers the plugins registered are
 * taken out, then the plugins, then their place in the organizer; saved, and the plugins are loaded again.
 */
export async function deletePlugins(pluginNames: readonly string[]): Promise<number> {
    const wanted = new Set(pluginNames)
    const before = (DBState.db.plugins ?? []).length
    const providers = new Set([...pluginProviderOwners.entries()].filter(([, pluginName]) => wanted.has(pluginName)).map(([providerName]) => providerName))
    for (const providerName of providers) {
        pluginV2.providers.delete(providerName)
        pluginV2.providerOptions.delete(providerName)
        pluginProviderOwners.delete(providerName)
    }
    customProviderStore.update((providerNames) => providerNames.filter((providerName) => !providers.has(providerName)))
    for (let index = customV3ProviderMetaStore.length - 1; index >= 0; index--) {
        const providerName = customV3ProviderMetaStore[index].id.replace(/^pluginmodel:::/, '')
        if (providers.has(providerName)) customV3ProviderMetaStore.splice(index, 1)
    }
    notePluginModels()
    if (providers.has(DBState.db.currentPluginProvider)) DBState.db.currentPluginProvider = ''
    DBState.db.plugins = (DBState.db.plugins ?? []).filter((plugin) => !wanted.has(plugin.name))
    if (DBState.db.collectionOrganizers) {
        DBState.db.collectionOrganizers = {
            ...DBState.db.collectionOrganizers,
            plugins: normalizeCollectionOrganizerState(DBState.db.collectionOrganizers.plugins, DBState.db.plugins.map((plugin) => plugin.name)),
        }
    }
    await requestImmediateSave()
    restartPlugins(0)
    return before - DBState.db.plugins.length
}

// ---- 폴더: RisuBard의 원래 관리 화면이 쓰는 폴더 그대로(collectionOrganizers). 새 저장 값은 없다. ----

export type AddonKind = 'modules' | 'plugins'

/** The ids the app's organizer knows an item by: a module's id, a plugin's name. */
function itemIds(kind: AddonKind): string[] {
    return kind === 'modules' ? (DBState.db.modules ?? []).map((module) => module.id) : (DBState.db.plugins ?? []).map((plugin) => plugin.name)
}

/** The app's folders for modules or plugins, made to hold exactly the items there are now. */
export function folderState(kind: AddonKind): CollectionOrganizerState {
    return normalizeCollectionOrganizerState(DBState.db.collectionOrganizers?.[kind], itemIds(kind))
}

function keepFolders(kind: AddonKind, state: CollectionOrganizerState) {
    if (!DBState.db.collectionOrganizers) return false
    DBState.db.collectionOrganizers = { ...DBState.db.collectionOrganizers, [kind]: state }
    void requestImmediateSave()
    return true
}

/** Puts the items into a folder (null = out of every folder). False when the folders cannot be kept. */
export function moveToFolder(kind: AddonKind, ids: readonly string[], folderId: string | null): boolean {
    return keepFolders(kind, assignItemsToFolder(folderState(kind), ids, folderId))
}

/** A new folder; its id, or '' when the name is empty or the folders cannot be kept. */
export function makeFolder(kind: AddonKind, name: string): string {
    const id = v4()
    const next = createCollectionFolder(folderState(kind), name, id, Date.now())
    if (!next.folders.some((folder) => folder.id === id)) return ''
    return keepFolders(kind, next) ? id : ''
}

// ---- 새로 넣기(g45): 옆 창의 + 버튼. RisuBard의 가져오기를 그대로 부른다(파일 고르기, 권한이나 덮어쓰기를 묻는 창도 앱의 것이다). ----

export interface Added {
    /** What was not there before, by the id the lists know it by (a module's id, a plugin's name). */
    fresh: string[]
    /** Plugins that were there and have other code now (the app asked, and the answer was to update): each as it was before. */
    renewed: { name: string; before: Record<string, unknown> }[]
}

/** Asks for a file and puts what is in it into the app, and into the folder. Nothing in either list: it was called off, or the app said why not. */
export async function addFromFile(kind: AddonKind, folderId: string | null): Promise<Added> {
    const before = new Set(itemIds(kind))
    // (the app puts a new record in the place of the old one: what is held here stays as it was)
    const plugins = new Map((DBState.db.plugins ?? []).map((plugin) => [plugin.name, plugin]))
    if (kind === 'modules') await importModule()
    else await importPlugin()
    const fresh = itemIds(kind).filter((id) => !before.has(id))
    const renewed = kind === 'plugins' ? (DBState.db.plugins ?? []).flatMap((plugin) => {
        const was = plugins.get(plugin.name)
        return was && was.script !== plugin.script ? [{ name: plugin.name, before: JSON.parse(JSON.stringify(was)) as Record<string, unknown> }] : []
    }) : []
    if (fresh.length) {
        if (folderId) moveToFolder(kind, fresh, folderId)
        changed()
    }
    return { fresh, renewed }
}

/** A new, empty module (off, like the app's own "new module"); its id. */
export function makeEmptyModule(name: string, folderId: string | null): string {
    const id = v4()
    DBState.db.modules ??= []
    DBState.db.modules.push({ name, description: '', id })
    if (folderId) moveToFolder('modules', [id], folderId)
    changed()
    return id
}
