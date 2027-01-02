import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

// 방주(g44): the update screen tells which of RisuBard's own files 방주 changed (server/node/bangju/touched.json).
// Every such place carries a mark in a comment ("easy-mode:" or "bangju"), so the list is held against the marks.
const ROOT = join(__dirname, '../../..')
const OURS = [/^src\/lib\/EasyMode\//, /^src\/ts\/easyMode\//, /^server\/node\/bangju\//]
const MARK = /(\/\/|\/\*|<!--) ?(easy-mode|bangju)\b/

function marked(folder: string): string[] {
    return readdirSync(join(ROOT, folder), { withFileTypes: true }).flatMap((entry) => {
        const path = `${folder}/${entry.name}`
        if (entry.isDirectory()) return entry.name === 'node_modules' || OURS.some((ours) => ours.test(`${path}/`)) ? [] : marked(path)
        if (!/\.(svelte|ts|cjs|js|css)$/.test(entry.name) || /\.test\.[cm]?[jt]s$/.test(entry.name)) return []
        return MARK.test(readFileSync(join(ROOT, path), 'utf8')) ? [relative(ROOT, join(ROOT, path)).replaceAll('\\', '/')] : []
    })
}

describe('the list of RisuBard files that 방주 changed', () => {
    const { places } = JSON.parse(readFileSync(join(ROOT, 'server/node/bangju/touched.json'), 'utf8')) as { places: { file: string; group: string; where: string; what: string }[] }

    it('names exactly the files that carry a mark', () => {
        expect(places.map((place) => place.file).sort()).toEqual([...marked('src'), ...marked('server/node')].sort())
    })

    it('says of each where it is and what was changed', () => {
        for (const place of places) {
            expect(['screen', 'model', 'server'], place.file).toContain(place.group)
            expect(place.where.length, place.file).toBeGreaterThan(1)
            expect(place.what.length, place.file).toBeGreaterThan(9)
        }
        expect(new Set(places.map((place) => place.file)).size).toBe(places.length)
    })
})

// A line can go missing without a word when a new version of RisuBard is merged by hand: the file keeps its other marks, the app builds,
// and only that one thing does nothing any more. So every line 방주 has there is written down here, by the part of it that does the work.
const LINES: Record<string, string[]> = {
    'server/node/server.cjs': [
        'candidates: bangjuArchive.unneededAssets(result.deletedAssetCandidates), // bangju',
        "const { cookieNameFor, ownSessionToken } = require('./bangju/session-cookie.cjs') // bangju",
        'const own = ownSessionToken(req) // bangju',
        'if (own && sessions.has(own)) return own // bangju',
        "const sessionLock = require('./bangju/open-pages.cjs').guardOpenPages(createSessionLock(), { dataRoot: savePath, logger }); // bangju",
        "res.setHeader('Set-Cookie', `${cookieNameFor(req)}=${token};",
        'const askedAt = sessionLock.asking(); // bangju',
        'const read = await prepareDatabaseRead(filePath, key, { flush: true });',
        "sessionLock.loaded(req.headers['x-session-id'], askedAt); // bangju",
        'if (!bangjuArchive.unneededAssets([basename]).length) return void res.send({ success: true }); // bangju',
        // (what they are handed: a name RisuBard changed shows here before the server starts with it missing)
        `const bangjuArchive = require('./bangju/archive-routes.cjs').registerBangjuArchiveRoutes(app, {
    auth: checkAuth,
    queue: queueStorageOperation,
    repository: userDataRepository,
    dataRoot: savePath,
    isBlocked: () => !canonicalProjectionReady || risuAccountImport.isBlocking(),
    flush: () => flushPendingDbWithinQueue({ materialize: false }),
    hasExternalChanges: () => canonicalProjectionSync.hasExternalChanges(),
    adopt: () => adoptSettledExternalProjection(),
    revokeSessions: options => sessionLock.revokeAll(options),
    databaseBytes: () => kvSize(DB_BLOB_KEY) || 0,
    kv: { has: key => kvGetUpdatedAt(key) !== null, set: kvSet, get: kvGet, updatedAt: kvGetUpdatedAt, size: kvSize },
    vips: getVips,
    activeDatabase: () => dbCache[DB_HEX_KEY],
    logger,
});`,
        "require('./bangju/update-routes.cjs').registerBangjuUpdateRoutes(app, { auth: checkAuth,",
        "require('./bangju/shared-routes.cjs').registerBangjuSharedRoutes(app, { sessions, saveSessions, sessionTokenOf: parseSessionCookie, logger });",
        `require('./bangju/size-routes.cjs').registerBangjuSizeRoutes(app, {
    auth: checkAuth,
    queue: queueStorageOperation,
    repository: userDataRepository,
    isBlocked: () => !canonicalProjectionReady || risuAccountImport.isBlocking(),
    activeDatabase: () => dbCache[DB_HEX_KEY],
    encode: database => encodeRisuSaveLegacyBuffer(database),
    logger,
});`,
        "require('./bangju/vars-routes.cjs').registerBangjuVarsRoutes(app, { auth: checkAuth,",
        "require('./bangju/chat-lines-routes.cjs').registerBangjuChatLinesRoutes(app, { auth: checkAuth,",
        "require('./bangju/startup-routes.cjs').registerBangjuStartupRoutes(app, { auth: checkAuth,",
        "require('./bangju/cover-routes.cjs').registerBangjuCoverRoutes(app, { sessionAuth: sessionAuthMiddleware, auth: checkAuth,",
        'for (const name of bangjuArchive.referencedAssetsOrEmpty()) uncleanable.add(name); // bangju',
        "candidates: bangjuArchive.unneededAssets(keys.map(key => key.slice('assets/'.length))), // bangju",
        'for (const name of bangjuArchive.referencedAssets()) referencedAssets.add(name); // bangju',
    ],
    'src/App.svelte': ["import EasyModeShell from './lib/EasyMode/EasyModeShell.svelte';", "import { easyModeEnabled } from './ts/easyMode/state.svelte';", '{:else if $easyModeEnabled}\n        <EasyModeShell />'],
    'src/lib/ChatScreens/ChatScreen.svelte': [
        "import { EASY_OPEN_SAVE_SLOTS, EASY_QUICK_SAVE, saveSlotModeFrom } from 'src/ts/easyMode/events';",
        'const openSlots = (event: Event) => openSaveSlots(saveSlotModeFrom(event))', 'const quickSave = () => { void quickSaveCurrentChat() }',
        'window.addEventListener(EASY_OPEN_SAVE_SLOTS, openSlots)', 'window.addEventListener(EASY_QUICK_SAVE, quickSave)',
        'window.removeEventListener(EASY_OPEN_SAVE_SLOTS, openSlots)', 'window.removeEventListener(EASY_QUICK_SAVE, quickSave)',
    ],
    'src/lib/ChatScreens/DefaultChatScreen.svelte': [
        "import { EASY_OPEN_MEMORY_WIKI } from 'src/ts/easyMode/events';", 'const open = () => { memoryWikiOpen = true }',
        'window.addEventListener(EASY_OPEN_MEMORY_WIKI, open)', 'window.removeEventListener(EASY_OPEN_MEMORY_WIKI, open)',
    ],
    'src/lib/FirstMessageStudio/FirstMessageStudioEditor.svelte': [
        "import { requestChatDataAtFirstMessage as requestChatData } from 'src/ts/easyMode/helperPlaces' // bangju", "import EasyHelperPlace from 'src/lib/EasyMode/EasyHelperPlace.svelte' // bangju",
        '<label><!-- bangju', '<select data-studio-edit-language aria-label="편집 언어" title="편집 언어"', '<EasyHelperPlace place="firstMessage" disabled={translating} /><!-- bangju', '.screen-toolbar>label{min-width:0;max-width:100%}',
    ],
    'src/lib/Others/AssetViewer.svelte': ["import { preview } from 'src/ts/easyMode/previews' // bangju", 'use:preview={src}'],
    'src/lib/Others/LoreBuilder.svelte': ["import { requestChatDataAtLore as requestChatData } from 'src/ts/easyMode/helperPlaces' // bangju", "import EasyHelperPlace from 'src/lib/EasyMode/EasyHelperPlace.svelte' // bangju", '<EasyHelperPlace place="lore" disabled={generating} /><!-- bangju'],
    'src/lib/Others/PersonaBuilder.svelte': ["import { requestChatDataAtPersona as requestChatData } from 'src/ts/easyMode/helperPlaces' // bangju", "import EasyHelperPlace from 'src/lib/EasyMode/EasyHelperPlace.svelte' // bangju", '<EasyHelperPlace place="persona" disabled={generating} /><!-- bangju'],
    'src/lib/Setting/Pages/Module/ModuleSettings.svelte': ['import { isKeptShell } from "src/ts/easyMode/addons"; // bangju', "{#if tempModule.name !== '' && !isKeptShell(tempModule)}<!-- bangju"],
    'src/lib/Setting/Pages/Module/ModuleMenu.svelte': ["import { preview } from 'src/ts/easyMode/previews'; // bangju", 'use:preview={assetFilePath[assets[1]]}'],
    'src/lib/SideBars/CharConfig.svelte': ["import { preview } from 'src/ts/easyMode/previews'; // bangju", '<img loading="lazy" decoding="async" use:preview={assetFilePath[assets[1]]}'],
    'src/lib/SideBars/LoreBook/BardLoreAnalysisPanel.svelte': ["import EasyHelperPlace from 'src/lib/EasyMode/EasyHelperPlace.svelte' // bangju", '<EasyHelperPlace place="loreAnalysis" disabled={analyzing} /><!-- bangju'],
    'src/lib/UI/GUI/SideBarArrow.svelte': ['<button data-sidebar-arrow onclick={() => {sideBarClosing.set(true)}}', '<button data-sidebar-arrow onclick={() => {\n'],
    'src/lib/UI/ModelList.svelte': ["import { pluginModelsSeen } from 'src/ts/easyMode/pluginModelsSeen.svelte'; // bangju", 'let currentFullLabel = $derived((pluginModelsSeen(), ', 'let currentShortLabel = $derived((pluginModelsSeen(), '],
    'src/ts/lorebook/bardLoreAnalysisRunner.svelte.ts': ["const { requestChatDataAtLoreAnalysis: requestChatData } = await import('src/ts/easyMode/helperPlaces') // bangju"],
    'src/lib/Setting/Pages/PluginSettings.svelte': ['import { openPluginShield } from "src/ts/easyMode/pluginShield"; // bangju', 'void openPluginShield(plugin, resetPluginPermission).then(refreshTrustedPlugins) // bangju'],
    'src/ts/plugins/plugins.svelte.ts': ["import { keepPluginSettings } from '../easyMode/pluginKeepSettings'; // bangju", 'if(!argu.isHotReload) keepPluginSettings(pluginData, previousPlugin) // bangju'],
    'src/ts/plugins/apiV3/pluginPermissionCache.ts': ['grantTimes.set(nextKey, grantTimes.get(prevKey) ?? timestamp) // bangju'],
    'src/ts/plugins/apiV3/v3.svelte.ts': [
        'import { notePluginModels } from "../../easyMode/pluginModelsSeen.svelte"; // bangju',
        'import { askPermission, carryChoices, forgetChoices, modelRefusedWords, permitted } from "../../easyMode/pluginPermissionsKept.svelte"; // bangju', 'import { PERIOD_MS } from "../../easyMode/pluginPermissions"; // bangju',
        'import { aliveEdit, endLife, modelStoppedWords, newLife, whileAlive } from "../../easyMode/pluginLife"; // bangju',
        'endLife(pluginName) // bangju', 'withPluginFramesBehindDialog(() => askPermission(pluginName, permission, pluginPermissionConsent(permission).replace("{}", pluginName))), // bangju',
        'periodicReconfirmMs: PERIOD_MS, // bangju', 'await carryChoices(prevHash, nextHash) // bangju', 'await forgetChoices() // bangju', 'await forgetChoices(pluginName) // bangju',
        'const life = newLife(plugin.name) // bangju', 'return permitted(plugin.name, scriptHash, permissionDesc, ',
        "if (!await getPermission('provider', 'periodically')) return { success: false, content: modelRefusedWords(", 'return await whileAlive(life, () => func(arg, abortSignal), ',
        'notePluginModels() // bangju', 'addRisuScriptHandler: (name: any, func: any) => oldApis.addRisuScriptHandler(name, aliveEdit(life, func)), // bangju',
        'removeRisuScriptHandler: (name: any, func: any) => oldApis.removeRisuScriptHandler(name, aliveEdit(life, func)), // bangju', 'oldApis.addRisuReplacer(name, aliveEdit(life, func as any)); // bangju',
        'addPluginUnloadCallback(plugin.name, () => oldApis.removeRisuReplacer(name, aliveEdit(life, func as any))); // bangju', 'removeRisuReplacer: (name: string, func: Function) => oldApis.removeRisuReplacer(name, aliveEdit(life, func as any)), // bangju',
        'registerMCP: async (...args: Parameters<typeof registerMCPModule>) => { // bangju', 'await registerMCPModule(...args);', 'addPluginUnloadCallback(plugin.name, async () => { await unregisterMCPModule(args[0].identifier); delete (await import("src/ts/process/mcp/mcp")).MCPs[args[0].identifier] });',
        'await Promise.all([...v3PluginInstances].map(async (instance) => { // bangju',
    ],
    'src/ts/process/request/request.ts': [
        "import { missingModelAnswer } from '../../easyMode/missingModel' // bangju", 'const missingModel = await missingModelAnswer(targ.aiModel, model, ', 'if(missingModel) return missingModel',
        "if(targ.aiModel?.startsWith('pluginmodel:::')) targ.modelInfo = getModelInfo(targ.aiModel) // bangju",
    ],
}

describe('the lines themselves', () => {
    const read = (file: string) => readFileSync(join(ROOT, file), 'utf8').replaceAll('\r\n', '\n')

    it.each(Object.keys(LINES))('%s: every line of 방주 is still there', (file) => {
        const text = read(file)
        expect(LINES[file].filter((line) => !text.includes(line))).toEqual([])
    })

    it('both counts of files that are no longer used leave out the pictures of archived bots', () => {
        expect(read('server/node/server.cjs').split('for (const name of bangjuArchive.referencedAssetsOrEmpty()) uncleanable.add(name); // bangju')).toHaveLength(3)
    })

    it('no file and no marked line was left out of the list above', () => {
        const { places } = JSON.parse(readFileSync(join(ROOT, 'server/node/bangju/touched.json'), 'utf8')) as { places: { file: string }[] }
        expect(Object.keys(LINES).sort()).toEqual(places.map((place) => place.file).sort())
        const unlisted = Object.entries(LINES).flatMap(([file, lines]) => read(file).split('\n')
            // (a line that is only a comment says what the next ones are for)
            .filter((line) => MARK.test(line) && !/^\s*(\/\/|\/\*|<!--)/.test(line) && !lines.some((known) => known.split('\n').some((part) => part.trim() && line.includes(part.trim()))))
            .map((line) => `${file}: ${line.trim()}`))
        expect(unlisted).toEqual([])
    })
})
