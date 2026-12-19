// 방주(g37): RisuBard의 화면들이 쓸 "지금 고른 모델"을 실제로 아는 쪽. 불러오면 helperPlaceLink.ts에 제 길을 건다.
// 앱은 EasyModeShell.svelte를 통해 언제나 불러온다(까닭은 helperPlaceLink.ts).
import { easyPrefs, saveEasyPrefs } from './state.svelte'
import { placeNow, placeOptionsNow } from './helperModelNow'
import { setPlaceLink } from './helperPlaceLink'

setPlaceLink({
    now: placeNow,
    options: placeOptionsNow,
    chosen: (place) => easyPrefs.helperAt?.[place] ?? '',
    choose: (place, id) => {
        easyPrefs.helperAt = { ...easyPrefs.helperAt, [place]: id }
        saveEasyPrefs()
    },
})
