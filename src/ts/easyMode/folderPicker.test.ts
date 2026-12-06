import { describe, expect, it } from 'vitest'
import { defaultView, pickerCounts, pickerRows, takeSnapshot, tapTarget, viewOf } from './folderPicker'
import type { EasyWork } from './works'

const work = (chaId: string): EasyWork => ({ index: 0, chaId, name: chaId, subtitle: '', tags: [], image: '', creator: '', makers: { community: '', realm: '' }, lastInteraction: 0, createdAt: 0, chatCount: 0, siteBased: false })
const works = ['a', 'b', 'c', 'd', 'e'].map(work)
// a, b: no folder · c: this folder · d, e: another folder
const where = () => new Map([['c', 'here'], ['d', 'there'], ['e', 'there']])
const names = (rows: EasyWork[]) => rows.map((row) => row.chaId).join(',')

describe('the folder editor lists', () => {
    it('splits the works into no folder, another folder and this folder', () => {
        expect(viewOf(undefined, 'here')).toBe('none')
        expect(viewOf('', 'here')).toBe('none')
        expect(viewOf('there', 'here')).toBe('other')
        expect(viewOf('here', 'here')).toBe('inside')
        const snapshot = takeSnapshot(works, where())
        expect(names(pickerRows(works, snapshot, where(), 'here', 'none'))).toBe('a,b')
        expect(names(pickerRows(works, snapshot, where(), 'here', 'other'))).toBe('d,e')
        expect(names(pickerRows(works, snapshot, where(), 'here', 'inside'))).toBe('c')
        expect(pickerCounts(works, where(), 'here')).toEqual({ none: 2, other: 2, inside: 1 })
    })

    it('a tapped work stays in the list it was in, while the counts follow', () => {
        const snapshot = takeSnapshot(works, where())
        const after = where()
        after.set('a', 'here')      // tapped in "폴더 없는 작품"
        after.set('d', 'here')      // tapped in "다른 폴더 작품"
        after.delete('c')           // tapped in "이 폴더 작품"
        expect(names(pickerRows(works, snapshot, after, 'here', 'none'))).toBe('a,b')
        expect(names(pickerRows(works, snapshot, after, 'here', 'other'))).toBe('d,e')
        expect(names(pickerRows(works, snapshot, after, 'here', 'inside'))).toBe('c')
        expect(pickerCounts(works, after, 'here')).toEqual({ none: 2, other: 1, inside: 2 })
        // a fresh snapshot (the list was switched) puts them where they are now
        const fresh = takeSnapshot(works, after)
        expect(names(pickerRows(works, fresh, after, 'here', 'inside'))).toBe('a,d')
        expect(names(pickerRows(works, fresh, after, 'here', 'none'))).toBe('b,c')
    })

    it('a work made after the snapshot is placed by where it is now', () => {
        const snapshot = takeSnapshot(works, where())
        const all = [...works, work('new')]
        expect(names(pickerRows(all, snapshot, where(), 'here', 'none'))).toBe('a,b,new')
    })

    it('a tap puts a work in, and a second tap puts it back where it came from', () => {
        const snapshot = takeSnapshot(works, where())
        const live = where()
        expect(tapTarget('a', snapshot, live, 'here')).toBe('here')
        expect(tapTarget('d', snapshot, live, 'here')).toBe('here')
        expect(tapTarget('c', snapshot, live, 'here')).toBe('')        // was here: goes out of folders
        live.set('a', 'here')
        live.set('d', 'here')
        live.delete('c')
        expect(tapTarget('a', snapshot, live, 'here')).toBe('')        // came from no folder
        expect(tapTarget('d', snapshot, live, 'here')).toBe('there')   // came from another folder
        expect(tapTarget('c', snapshot, live, 'here')).toBe('here')    // taken out, tapped again
    })

    it('opens on the works without a folder when there are any', () => {
        expect(defaultView({ none: 3, other: 9, inside: 5 })).toBe('none')
        expect(defaultView({ none: 0, other: 9, inside: 5 })).toBe('inside')
        expect(defaultView({ none: 0, other: 9, inside: 0 })).toBe('other')
        expect(defaultView({ none: 0, other: 0, inside: 0 })).toBe('none')
    })
})
