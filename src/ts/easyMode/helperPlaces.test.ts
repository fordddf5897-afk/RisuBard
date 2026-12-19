import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { PlaceChoice } from './helperModel'

// The app's request function and "what is chosen now" are stood in for: this file is about what the wrapper does with them.
const appRequest = vi.hoisted(() => vi.fn())
const placeNow = vi.fn()
vi.mock('src/ts/process/request/request', () => ({ requestChatData: appRequest }))

import { requestAt, requestChatDataAtFirstMessage, requestChatDataAtLore, requestChatDataAtLoreAnalysis, requestChatDataAtPersona } from './helperPlaces'
import { PLACE_DEFAULT_GONE, PLACE_MODEL_GONE } from './helperModel'
import { placeLink, setPlaceLink } from './helperPlaceLink'

const asBefore: PlaceChoice = { kind: 'as-before', id: '', name: '', from: 'none' }
const preset: PlaceChoice = { kind: 'preset', id: 'p-cheap', name: '싼 프리셋', from: 'default' }
const legacySub: PlaceChoice = { kind: 'legacy', id: '@legacy', name: '보조', from: 'here' }
const legacyMain: PlaceChoice = { kind: 'legacy-main', id: '@legacy-main', name: '주', from: 'here' }
const arg = () => ({ formated: [{ role: 'user' as const, content: '모델에 가는 글' }], bias: {}, useStreaming: false, noMultiGen: true, tools: [], logSource: 'other' as const })
const signal = new AbortController().signal

describe('the request of RisuBard\'s screens (g37)', () => {
    beforeEach(() => {
        appRequest.mockReset()
        placeNow.mockReset()
        appRequest.mockResolvedValue({ type: 'success', result: '답' })
        setPlaceLink({ now: placeNow, options: () => [], chosen: () => '', choose: () => {} })
    })

    test('when 방주\'s side is not there at all (RisuBard\'s own tests; 방주 failed to start): the screen works exactly as before', async () => {
        setPlaceLink(null)
        expect(placeLink()).toBeNull()
        const given = arg()
        const answer = { type: 'success', result: '<Thoughts>생각</Thoughts>답' }
        appRequest.mockResolvedValue(answer)
        expect(await requestAt('firstMessage')(given, 'model', signal)).toBe(answer)
        expect(appRequest.mock.calls[0][0]).toBe(given)
        expect(appRequest.mock.calls[0][1]).toBe('model')
        expect(appRequest.mock.calls[0][2]).toBe(signal)
    })

    test('nothing chosen (or "전과 같이"): the very same arguments, kind and signal go to the app\'s request, and its answer comes back as it is — thoughts and all', async () => {
        placeNow.mockReturnValue(asBefore)
        const given = arg()
        const answer = { type: 'success', result: '<Thoughts>생각</Thoughts>답', model: 'm' }
        appRequest.mockResolvedValue(answer)
        expect(await requestAt('persona')(given, 'model', signal)).toBe(answer)
        expect(appRequest).toHaveBeenCalledOnce()
        expect(appRequest.mock.calls[0][0]).toBe(given)
        expect(appRequest.mock.calls[0][1]).toBe('model')
        expect(appRequest.mock.calls[0][2]).toBe(signal)
        expect('modelBindingTarget' in given).toBe(false)
        expect(placeNow).toHaveBeenCalledWith('persona')
    })

    test('a preset chosen: only "to this model" is laid on the request and it is asked for as the sub kind; what goes to the model is the same', async () => {
        placeNow.mockReturnValue(preset)
        const given = arg()
        await requestAt('lore')(given, 'model', signal)
        const [sent, kind, passed] = appRequest.mock.calls[0]
        expect(kind).toBe('submodel')
        expect(passed).toBe(signal)
        expect(sent.modelBindingTarget).toEqual({ useModelPreset: true, subUseModelPreset: true, modelBinding: { main: 'p-cheap', sub: 'p-cheap', separateAux: false, aux: {} } })
        const { modelBindingTarget, ...rest } = sent
        expect(rest).toEqual(given)
        expect(sent.formated).toBe(given.formated)
        // the caller's own object is not changed
        expect('modelBindingTarget' in given).toBe(false)
    })

    test('the old-way sub model is asked for as the sub kind, the old-way main model as the main kind', async () => {
        placeNow.mockReturnValue(legacySub)
        await requestAt('firstMessage')(arg(), 'model', signal)
        expect(appRequest.mock.calls[0][1]).toBe('submodel')
        expect(appRequest.mock.calls[0][0].modelBindingTarget).toEqual({ useModelPreset: false, subUseModelPreset: false })
        placeNow.mockReturnValue(legacyMain)
        await requestAt('firstMessage')(arg(), 'model', signal)
        expect(appRequest.mock.calls[1][1]).toBe('model')
        expect(appRequest.mock.calls[1][0].modelBindingTarget).toEqual({ useModelPreset: false, subUseModelPreset: false })
    })

    test('with a model chosen the model\'s thoughts are taken out of the answer; everything else of the answer stays', async () => {
        placeNow.mockReturnValue(preset)
        appRequest.mockResolvedValue({ type: 'success', result: '<Thoughts>\n생각 중\n</Thoughts>\n\n진짜 답', model: 'm', finishReason: 'stop' })
        expect(await requestAt('persona')(arg(), 'model', signal)).toEqual({ type: 'success', result: '진짜 답', model: 'm', finishReason: 'stop' })
        // an answer without thoughts comes back as the very same object
        const plain = { type: 'success', result: '그냥 답' }
        appRequest.mockResolvedValue(plain)
        expect(await requestAt('persona')(arg(), 'model', signal)).toBe(plain)
        // a failure is passed on untouched
        const failed = { type: 'fail', result: '<Thoughts>x</Thoughts>오류' }
        appRequest.mockResolvedValue(failed)
        expect(await requestAt('persona')(arg(), 'model', signal)).toBe(failed)
    })

    test('a chosen model that cannot be used: nothing is sent, and the reason comes back as the app\'s own kind of failure', async () => {
        placeNow.mockReturnValue({ kind: 'gone', id: '', name: '', from: 'here' })
        expect(await requestAt('loreAnalysis')(arg(), 'model', signal)).toEqual({ type: 'fail', noRetry: true, result: PLACE_MODEL_GONE })
        placeNow.mockReturnValue({ kind: 'gone', id: '', name: '', from: 'default' })
        expect(await requestAt('loreAnalysis')(arg(), 'model', signal)).toEqual({ type: 'fail', noRetry: true, result: PLACE_DEFAULT_GONE })
        expect(appRequest).not.toHaveBeenCalled()
    })

    test('if reading the choice goes wrong on 방주\'s side, the screen works as before', async () => {
        placeNow.mockImplementation(() => { throw new Error('broken settings') })
        const given = arg()
        await requestAt('persona')(given, 'model', signal)
        expect(appRequest.mock.calls[0][0]).toBe(given)
        expect(appRequest.mock.calls[0][1]).toBe('model')
    })

    test('each screen has its own: it asks for the choice of that screen', async () => {
        placeNow.mockReturnValue(asBefore)
        await requestChatDataAtPersona(arg(), 'model', signal)
        await requestChatDataAtLore(arg(), 'model', signal)
        await requestChatDataAtFirstMessage(arg(), 'model', signal)
        await requestChatDataAtLoreAnalysis(arg(), 'model', signal)
        expect(placeNow.mock.calls.map((call) => call[0])).toEqual(['persona', 'lore', 'firstMessage', 'loreAnalysis'])
    })
})

// The lines in RisuBard's files that tie the screens to the above. If a merge with RisuBard drops one, that screen silently
// goes back to the main model: this says so.
describe('the lines in RisuBard\'s files (g37)', () => {
    const source = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')
    const screens = [
        { file: 'src/lib/Others/PersonaBuilder.svelte', request: 'requestChatDataAtPersona as requestChatData', place: 'persona' },
        { file: 'src/lib/Others/LoreBuilder.svelte', request: 'requestChatDataAtLore as requestChatData', place: 'lore' },
        { file: 'src/lib/FirstMessageStudio/FirstMessageStudioEditor.svelte', request: 'requestChatDataAtFirstMessage as requestChatData', place: 'firstMessage' },
    ]
    test.each(screens)('$file: its request comes from 방주\'s file under the same name, the app\'s own is not imported beside it, and the picker is on the screen', ({ file, request, place }) => {
        const text = source(file)
        expect(text).toContain(`import { ${request} } from 'src/ts/easyMode/helperPlaces' // bangju:`)
        expect(text).not.toContain("from 'src/ts/process/request/request'")
        expect(text).toContain("import EasyHelperPlace from 'src/lib/EasyMode/EasyHelperPlace.svelte' // bangju:")
        expect(text).toContain(`<EasyHelperPlace place="${place}"`)
        // the request itself is written as RisuBard wrote it
        expect(text).toMatch(/await requestChatData\(\{[\s\S]*?\}, 'model', controller\.signal\)/)
    })
    test('로어 분석: the runner takes its request from 방주\'s file, and the panel shows the picker', () => {
        const runner = source('src/ts/lorebook/bardLoreAnalysisRunner.svelte.ts')
        expect(runner).toContain("const { requestChatDataAtLoreAnalysis: requestChatData } = await import('src/ts/easyMode/helperPlaces') // bangju:")
        expect(runner).not.toContain("import('src/ts/process/request/request')")
        expect(runner).toContain("(request) => requestChatData(request, 'model', controller.signal)")
        const panel = source('src/lib/SideBars/LoreBook/BardLoreAnalysisPanel.svelte')
        expect(panel).toContain("import EasyHelperPlace from 'src/lib/EasyMode/EasyHelperPlace.svelte' // bangju:")
        expect(panel).toContain('<EasyHelperPlace place="loreAnalysis"')
    })
})

// RisuBard's screens import helperPlaces.ts and EasyHelperPlace.svelte. Some of those screens keep clear of the big parts of the
// app on purpose (the first message studio does not load src/ts/stores.svelte), and their tests load only a part of the app.
// So the two files, and everything they import, must not pull the app in.
describe('what RisuBard\'s screens import from 방주 stays light (g37)', () => {
    const source = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')
    const imports = (text: string) => [...text.matchAll(/^\s*import\s+(type\s+)?[^'"]*?from\s+['"]([^'"]+)['"]/gm)].filter((match) => !match[1]).map((match) => match[2])
    test('helperPlaces.ts: the app\'s request (which the screens imported before), and three files of 방주 that import nothing of the app', () => {
        expect(imports(source('src/ts/easyMode/helperPlaces.ts'))).toEqual(['src/ts/process/request/request', './helperModel', './helperPlaceLink', './helperAnswer'])
        expect(imports(source('src/ts/easyMode/helperPlaceLink.ts'))).toEqual([])
        expect(imports(source('src/ts/easyMode/helperAnswer.ts'))).toEqual([])
        // (helperModel.ts imports a type only, which is gone once built)
        expect(imports(source('src/ts/easyMode/helperModel.ts'))).toEqual([])
    })
    test('EasyHelperPlace.svelte: the rules and the link, nothing else', () => {
        expect(imports(source('src/lib/EasyMode/EasyHelperPlace.svelte'))).toEqual(['src/ts/easyMode/helperModel', 'src/ts/easyMode/helperPlaceLink'])
    })
    test('the app hangs the link up when it starts: the shell, which the app always loads, imports the file that does it', () => {
        expect(source('src/lib/EasyMode/EasyModeShell.svelte')).toContain("import 'src/ts/easyMode/helperPlacesNow'")
        expect(source('src/App.svelte')).toContain("import EasyModeShell from './lib/EasyMode/EasyModeShell.svelte'")
        expect(source('src/ts/easyMode/helperPlacesNow.ts')).toContain('setPlaceLink({')
    })
})

