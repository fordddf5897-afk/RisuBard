import { describe, expect, test } from 'vitest'
import { isReadyMessage, popupAddress } from './updatePopup'

describe('the update screen as a popup over the app', () => {
    test('the screen inside is told that it is inside the app, and nothing else is put in its address', () => {
        expect(popupAddress('/bangju/update')).toBe('/bangju/update?in=app')
    })

    test('the app\'s sign-in is handed only to the update screen in its own popup: same origin, that very frame, that very message', () => {
        const frame = {}
        const ready = { type: 'bangju-update-ready' }
        expect(isReadyMessage({ origin: 'https://app.example', source: frame as never, data: ready }, 'https://app.example', frame)).toBe(true)
        // another origin, another window, another message, or no message at all
        expect(isReadyMessage({ origin: 'http://evil.example', source: frame as never, data: ready }, 'https://app.example', frame)).toBe(false)
        expect(isReadyMessage({ origin: 'https://app.example', source: {} as never, data: ready }, 'https://app.example', frame)).toBe(false)
        expect(isReadyMessage({ origin: 'https://app.example', source: frame as never, data: { type: 'something-else' } }, 'https://app.example', frame)).toBe(false)
        expect(isReadyMessage({ origin: 'https://app.example', source: frame as never, data: 'bangju-update-ready' }, 'https://app.example', frame)).toBe(false)
        expect(isReadyMessage({ origin: 'https://app.example', source: frame as never, data: null }, 'https://app.example', frame)).toBe(false)
        expect(isReadyMessage({ origin: 'https://app.example', source: null, data: ready }, 'https://app.example', frame)).toBe(false)
    })
})
