// 보관함 화면(서버)은 앱의 폴더 목록을 server/node/bangju/app-folders.cjs로 고친다.
// 앱 자신의 코드(간편 모드가 쓰는 folders.ts → characterVault.ts)와 같은 결과를 내야 한다.
import { createRequire } from 'node:module'
import { describe, expect, test } from 'vitest'
import { NO_FOLDER, createFolder, deleteFolder, renameFolder } from './folders'
import { moveCharactersToVaultFolder } from '../characterVault'

type Order = (string | { id: string; name: string; color: string; data: string[] })[]
const server = createRequire(import.meta.url)('../../../server/node/bangju/app-folders.cjs') as {
    moveBots: (order: Order, ids: string[], folderId: string, known?: Set<string> | null) => { order: Order; moved: string[] }
    removeFolder: (order: Order, folderId: string) => { order: Order; bots: string[] }
    renameFolder: (order: Order, folderId: string, name: string) => Order
    addFolder: (order: Order, id: string, name: string) => Order
    sameBots: (before: Order, after: Order) => boolean
    placeOf: (order: Order) => Map<string, string>
}

const bots = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
const character = (chaId: string) => ({ type: 'character', chaId, name: chaId.toUpperCase(), chats: [] })
const layout = (): Order => ['a', { id: 'f1', name: '가', color: 'default', data: ['b', 'c'] }, 'd', { id: 'f2', name: '나', color: '', data: ['e'] }, { id: 'f3', name: '빈 폴더', color: 'default', data: [] }, 'f', 'g']
const database = (order: Order = layout()) => ({ characters: bots.map(character), characterOrder: structuredClone(order) })
const plain = (value: unknown) => JSON.parse(JSON.stringify(value))

describe('the archive page changes the app\'s folder list the way the app does', () => {
    const moves: [string[], string][] = [
        [['a'], 'f1'], [['b'], 'f2'], [['b', 'c'], 'f2'], [['a', 'd', 'e'], 'f1'], [['g', 'a'], 'f3'], [['b'], 'f1'], [['e', 'b', 'f'], 'f3'],
        [['b'], NO_FOLDER], [['b', 'c', 'e'], NO_FOLDER], [['a'], NO_FOLDER], [['a', 'c'], NO_FOLDER], [['x'], 'f1'], [[], 'f1'],
    ]
    test.each(moves)('moving %j into "%s" gives the same list', (ids, folderId) => {
        const db = database()
        moveCharactersToVaultFolder(db as never, ids, folderId === NO_FOLDER ? null : folderId)
        const ours = server.moveBots(layout(), ids, folderId === NO_FOLDER ? '' : folderId, new Set(bots))
        expect(plain(ours.order)).toEqual(plain(db.characterOrder))
        expect(server.sameBots(layout(), ours.order)).toBe(true)
        // reported as moved: exactly the bots whose folder changed
        const before = server.placeOf(layout())
        const after = server.placeOf(ours.order)
        expect([...ours.moved].sort()).toEqual(bots.filter((id) => before.get(id) !== after.get(id)).sort())
    })

    test('removing a folder leaves its bots in its place', () => {
        for (const folderId of ['f1', 'f2', 'f3']) {
            const db = database()
            expect(deleteFolder(db as never, folderId)).toBe(true)
            const ours = server.removeFolder(layout(), folderId)
            expect(plain(ours.order)).toEqual(plain(db.characterOrder))
            expect(server.sameBots(layout(), ours.order)).toBe(true)
        }
        expect(() => server.removeFolder(layout(), 'none')).toThrow('Folder not found')
    })

    test('renaming a folder changes only its name', () => {
        const db = database()
        expect(renameFolder(db as never, 'f1', '새 이름')).toBe(true)
        expect(plain(server.renameFolder(layout(), 'f1', '새 이름'))).toEqual(plain(db.characterOrder))
        expect(() => server.renameFolder(layout(), 'none', 'x')).toThrow('Folder not found')
    })

    test('a new folder is added like the app adds one', () => {
        const db = database()
        const made = createFolder(db as never, '새 폴더')
        expect(made).toBeTruthy()
        const ours = server.addFolder(layout(), made as string, '새 폴더')
        expect(plain(ours)).toEqual(plain(db.characterOrder))
    })

    test('a bot the list does not name yet is added, then moved; an unknown one is ignored; a missing folder is refused', () => {
        const order: Order = ['a', { id: 'f1', name: '가', color: 'default', data: ['b'] }]
        const moved = server.moveBots(order, ['z'], 'f1', new Set(['a', 'b', 'z']))
        expect(plain(moved.order)).toEqual(['a', { id: 'f1', name: '가', color: 'default', data: ['b', 'z'] }])
        expect(server.moveBots(order, ['ghost'], 'f1', new Set(['a', 'b'])).moved).toEqual([])
        expect(() => server.moveBots(order, ['a'], 'nowhere', new Set(['a', 'b']))).toThrow('Folder not found')
        // a list that names a bot twice is tidied the way the app tidies it
        expect(plain(server.moveBots(['a', 'a', { id: 'f1', name: '가', color: 'default', data: ['a', 'b'] }], ['b'], '', new Set(['a', 'b'])).order))
            .toEqual(['a', { id: 'f1', name: '가', color: 'default', data: [] }, 'b'])
    })
})
