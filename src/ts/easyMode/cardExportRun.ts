// 방주: 카드 파일을 만들어 사용자에게 넘긴다. 카드의 내용은 RisuBard의 exportCharacterCard가 만든다.
//
// 왜 RisuBard의 기본 길을 쓰지 않나 (2026-12-18 사용자의 복사본에서 확인):
//   RisuBard는 CHARX·PNG를 "StreamSaver"라는 부품으로 내려보낸다. 이 부품은 남의 사이트에 있는 도우미 페이지
//   (jimmywarting.github.io/StreamSaver.js/mitm.html)를 거치는데, 앱의 주소가 https가 아니면(NAS를 http://주소로 쓰면)
//   그 페이지를 팝업 창으로 띄워야 하고, 팝업이 제 역할을 못 하면 "Loading... (Adding Assets) 0%"에서 영영 멈춘다.
//   파일도 생기지 않는다. JSON은 이 부품을 쓰지 않아서 된다.
// 그래서 여기서는 exportCharacterCard에 "파일 조각을 받을 곳"을 따로 넘겨(그 함수가 받게 되어 있다) 조각을 브라우저 안에
// 모으고, 다 모이면 브라우저의 보통 다운로드로 넘긴다. 바깥 페이지도, 팝업도, 인터넷도 쓰지 않는다.
// 치르는 값: 파일 크기만큼의 메모리를 잠깐 더 쓴다(조각을 그대로 묶어 넘기므로 한 벌만 든다).
import { get } from 'svelte/store'
import type { character } from 'src/ts/storage/database.svelte'
import { exportCharacterCard } from 'src/ts/characterCards'
import { VirtualWriter } from 'src/ts/globalApi.svelte'
import { alertStore } from 'src/ts/stores.svelte'
import { JSON_TOO_LONG, assetHexKey, exportFileName, leanCopy, type ExportKind } from './cardExport'

/** Gathers the pieces of the file as they are; knows whether the export reached its end. */
class Gathering extends VirtualWriter {
    pieces: Uint8Array[] = []
    bytes = 0
    ended = false
    constructor(private onBytes: (bytes: number) => void) { super() }
    override write(data: Uint8Array): void {
        // a copy: the writers above may hand over a view of a buffer they go on using
        this.pieces.push(data.slice())
        this.bytes += data.byteLength
        this.onBytes(this.bytes)
    }
    override close(): void { this.ended = true }
}

function handToBrowser(fileName: string, pieces: Uint8Array[]): void {
    const url = URL.createObjectURL(new Blob(pieces as BlobPart[], { type: 'application/octet-stream' }))
    const link = document.createElement('a')
    link.href = url
    link.download = fileName
    link.style.display = 'none'
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60000)
}

export interface ExportOutcome {
    ok: boolean
    /** '' for JSON: RisuBard hands that file over itself, under its own name. */
    fileName: string
    bytes: number
    /** Why it failed ('' when RisuBard's own error window tells it). */
    error: string
    /** RisuBard has already put its own error window up. */
    shown: boolean
}
const done = (fileName: string, bytes: number): ExportOutcome => ({ ok: true, fileName, bytes, error: '', shown: false })
const failed = (error: string, shown: boolean): ExportOutcome => ({ ok: false, fileName: '', bytes: 0, error, shown })

/**
 * `copy` is a copy of the work (the export empties fields of what it is given). `onStep` hears RisuBard's step, its
 * percent and how much of the file is gathered.
 */
export async function exportCardHere(copy: character, kind: ExportKind, onStep: (step: string, percent: number, bytes: number) => void): Promise<ExportOutcome> {
    const name = copy?.name
    let step = ''
    let percent = 0
    const sink = new Gathering((bytes) => onStep(step, percent, bytes))
    // exportCharacterCard catches what goes wrong inside and shows its own error window instead of throwing;
    // so whether it went well is read from "did the file reach its end" (and, for JSON, "is that window up").
    // "JSON · 에셋 빼고": the extra pictures are taken out of the copy first (the work itself is not touched).
    if (kind.lean) copy = leanCopy(copy)
    await exportCharacterCard(copy, kind.type, {
        spec: kind.spec,
        writer: sink,
        onProgress: (words, share) => { step = words; percent = share; onStep(step, percent, sink.bytes) },
    })
    const alertNow = get(alertStore)
    const failedWindow = alertNow.type === 'error'
    // JSON: the text got too long for the browser (the assets were bigger than could be known beforehand). RisuBard's window
    // shows a stack trace for it; it is taken down and the reason is said in plain words instead.
    if (kind.type === 'json' && failedWindow && /Invalid string length/i.test(String(alertNow.msg ?? ''))) {
        alertStore.set({ type: 'none', msg: '' })
        return failed(JSON_TOO_LONG, false)
    }
    if (kind.type === 'json') {
        // JSON is handed over by RisuBard itself (an ordinary download, which works everywhere), under its own name
        return failedWindow ? failed('', true) : done('', 0)
    }
    if (!sink.ended || failedWindow) return failed(failedWindow ? '' : '파일이 끝까지 만들어지지 않았습니다.', failedWindow)
    if (!sink.bytes) return failed('만들어진 파일이 비어 있습니다.', false)
    const fileName = exportFileName(name, kind.type)
    try { handToBrowser(fileName, sink.pieces) }
    catch (error) { return failed(`파일을 브라우저에 넘기지 못했습니다: ${error instanceof Error ? error.message : String(error)}`, false) }
    return done(fileName, sink.bytes)
}

/**
 * Asks the server how big the given stored files are together (sizes only; nothing is read). null when it cannot be told
 * (an older server, no connection): the caller then does not block anything.
 */
export async function askAssetBytes(paths: readonly string[]): Promise<{ bytes: number; known: number; byExt: Record<string, number> } | null> {
    const keys = paths.map(assetHexKey)
    let bytes = 0
    let known = 0
    const byExt: Record<string, number> = {}
    try {
        for (let at = 0; at < keys.length; at += 300) {
            const response = await fetch('/api/bangju/asset-bytes', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keys: keys.slice(at, at + 300) }) })
            if (!response.ok) return null
            const answer = await response.json() as { bytes?: unknown; known?: unknown; byExt?: unknown }
            if (typeof answer.bytes !== 'number' || typeof answer.known !== 'number') return null
            bytes += answer.bytes
            known += answer.known
            if (answer.byExt && typeof answer.byExt === 'object') {
                for (const [ext, size] of Object.entries(answer.byExt as Record<string, unknown>)) if (typeof size === 'number') byExt[ext] = (byExt[ext] ?? 0) + size
            }
        }
    } catch { return null }
    return { bytes, known, byExt }
}

