import { describe, expect, it } from 'vitest'
import { addTags, changeSiteTags, changeTags, completeTag, parseTagInput, planTags, removeTags, suggestTags, typingFragment } from './tagEdit'

describe('typing tags', () => {
    it('splits on commas and line breaks, drops #, blanks and repeats', () => {
        expect(parseTagInput(' 판타지, #로맨스 ,,\n일상 , 판타지,##학원 ')).toEqual(['판타지', '로맨스', '일상', '학원'])
        expect(parseTagInput('  ')).toEqual([])
        expect(parseTagInput('#')).toEqual([])
    })
})

describe('adding and removing tags', () => {
    it('adds only what the work does not have, at the end, and leaves the rest as it was', () => {
        expect(addTags(['판타지', ' 일상 '], ['일상', '로맨스', '#학원'])).toEqual({ tags: ['판타지', ' 일상 ', '로맨스', '학원'], changed: true })
        expect(addTags(['판타지'], ['판타지'])).toEqual({ tags: ['판타지'], changed: false })
        expect(addTags(undefined, ['판타지', '판타지'])).toEqual({ tags: ['판타지'], changed: true })
        // a tag stored with # counts as the same tag
        expect(addTags(['#도서관'], ['도서관']).changed).toBe(false)
    })

    it('removes the given tags however they were stored', () => {
        expect(removeTags(['판타지', ' 일상 ', '#도서관', '로맨스'], ['일상', '도서관'])).toEqual({ tags: ['판타지', '로맨스'], changed: true })
        expect(removeTags(['판타지'], ['없는 태그'])).toEqual({ tags: ['판타지'], changed: false })
        expect(removeTags(undefined, ['판타지'])).toEqual({ tags: [], changed: false })
    })

    it('adding does not change the list it was given', () => {
        const before = ['판타지']
        addTags(before, ['로맨스'])
        removeTags(before, ['판타지'])
        expect(before).toEqual(['판타지'])
        expect(changeTags('add', before, ['로맨스']).tags).toEqual(['판타지', '로맨스'])
        expect(changeTags('remove', before, ['판타지']).tags).toEqual([])
    })
})

describe('site-based works keep the change when the form is saved again', () => {
    it('a new tag goes into the form\'s 해시태그, unless 장르 or 해시태그 already has it', () => {
        expect(changeSiteTags('add', { genre: '판타지/SF', tags: ['#도서관'] }, ['도서관', '판타지/SF', '사서'])).toEqual({ genre: '판타지/SF', tags: ['#도서관', '사서'] })
    })

    it('a removed tag leaves 해시태그, and 장르 too when it was the genre', () => {
        expect(changeSiteTags('remove', { genre: '판타지/SF', tags: ['#도서관', '사서'] }, ['도서관'])).toEqual({ genre: '판타지/SF', tags: ['사서'] })
        expect(changeSiteTags('remove', { genre: '판타지/SF', tags: ['사서'] }, ['판타지/SF'])).toEqual({ genre: '', tags: ['사서'] })
    })
})

describe('what a change would do', () => {
    it('counts the chosen works that change and the ones that already are as wanted', () => {
        const works = [
            { chaId: 'a', tags: ['판타지'] },
            { chaId: 'b', tags: [] },
            { chaId: 'c', tags: ['판타지', '일상'] },
            { chaId: 'd', tags: [] },
        ]
        const chosen = new Set(['a', 'b', 'c'])
        expect(planTags(works, chosen, ['판타지'], 'add')).toEqual({ change: 1, skip: 2 })
        expect(planTags(works, chosen, ['판타지', '일상'], 'add')).toEqual({ change: 2, skip: 1 })
        expect(planTags(works, chosen, ['판타지'], 'remove')).toEqual({ change: 2, skip: 1 })
        expect(planTags(works, new Set(), ['판타지'], 'add')).toEqual({ change: 0, skip: 0 })
    })
})

describe('suggesting known tags while typing', () => {
    const known = [{ tag: 'male', count: 9 }, { tag: 'Female', count: 7 }, { tag: 'fantasy', count: 5 }, { tag: 'feminine', count: 2 }, { tag: '학원', count: 1 }]

    it('the piece being typed is what follows the last comma', () => {
        expect(typingFragment('판타지, fem')).toBe('fem')
        expect(typingFragment('판타지, ')).toBe('')
        expect(typingFragment('#fem')).toBe('fem')
        expect(typingFragment('a\nb')).toBe('b')
        expect(typingFragment('')).toBe('')
    })

    it('tags that start with the piece come first, then the ones that contain it, whatever the letter case', () => {
        expect(suggestTags(known, 'fem').map((item) => `${item.tag}:${item.match}`)).toEqual(['Female:start', 'feminine:start'])
        expect(suggestTags(known, 'MALE').map((item) => `${item.tag}:${item.match}`)).toEqual(['male:start', 'Female:inside'])
        expect(suggestTags(known, '원').map((item) => item.tag)).toEqual(['학원'])
        expect(suggestTags(known, 'zzz')).toEqual([])
    })

    it('with nothing typed it is the most used tags, as given', () => {
        expect(suggestTags(known, '', 3).map((item) => `${item.tag}:${item.match}`)).toEqual(['male:null', 'Female:null', 'fantasy:null'])
    })

    it('choosing one replaces the piece being typed and leaves the box ready for the next tag', () => {
        expect(completeTag('판타지, fem', 'Female')).toBe('판타지, Female, ')
        expect(completeTag('fem', 'Female')).toBe('Female, ')
        expect(completeTag('', 'male')).toBe('male, ')
        expect(completeTag('male, 판타지, ma', 'male')).toBe('판타지, male, ')
        expect(parseTagInput(completeTag('판타지, fem', 'Female'))).toEqual(['판타지', 'Female'])
    })
})
