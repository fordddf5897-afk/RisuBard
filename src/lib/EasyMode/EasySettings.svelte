<script lang="ts">
    import { ArchiveRestoreIcon, CheckIcon, ChevronRightIcon, DownloadIcon, ImageIcon, PlugIcon, PuzzleIcon, RefreshCwIcon, SettingsIcon, SparklesIcon, UploadIcon } from '@lucide/svelte'
    import { DBState, OtherBotsSubmenuIndex } from 'src/ts/stores.svelte'
    import { UPDATE_PATH, archiveAvailable, easyPrefs, openUpdateCheck, saveEasyPrefs, setLightMode } from 'src/ts/easyMode/state.svelte'
    import { importAppSkinFile, installAppSkinFromText, isAppSkinSuppressed, listAppSkins, selectAppSkin } from 'src/ts/gui/appSkinRuntime'
    import { appSkinSwatch, defaultAppSkinSwatch } from 'src/ts/gui/appSkinSwatch'
    import { openSettings, SettingsRoute } from 'src/ts/routing'
    import gardenSkin from 'src/ts/easyMode/gardenSkin.json'
    import ShSwitch from '../UI/GUI/ShSwitch.svelte'
    import EasyHelperModel from './EasyHelperModel.svelte'
    import EasyStartupLog from './EasyStartupLog.svelte'
    import { isNodeServer } from 'src/ts/platform'

    const skins = $derived(listAppSkins(DBState.db))
    const activeSkin = $derived(DBState.db.appSkinId ?? '')
    const gardenInstalled = $derived(skins.some((entry) => entry.skin.id === gardenSkin.id))
    const defaultSwatch = $derived(defaultAppSkinSwatch(DBState.db.colorScheme))
    const suppressed = isAppSkinSuppressed()

    const everyOptions = [1, 2, 3, 5, 10]

    async function installGarden() {
        const skin = await installAppSkinFromText(JSON.stringify(gardenSkin))
        if (skin) selectAppSkin(skin.id)
    }

    function setEvery(value: number) {
        easyPrefs.illustrateEvery = value
        saveEasyPrefs()
    }

    function setTopButtons(value: 'right' | 'left') {
        easyPrefs.topButtons = value
        saveEasyPrefs()
    }

    function setAuto(value: boolean) {
        easyPrefs.autoIllustrate = value
        saveEasyPrefs()
    }

    function openImageSettings() {
        openSettings(SettingsRoute.OtherBots)
        OtherBotsSubmenuIndex.set(3)
    }
</script>

<div class="mx-auto flex max-w-2xl flex-col gap-8 p-4 pb-12">
    <section aria-labelledby="easy-full-title">
        <h3 id="easy-full-title" class="text-base font-bold">전체 설정</h3>
        <p class="mt-1 text-sm text-textcolor2">AI 연결(모델·API 키), 모듈·플러그인 관리, 기존 리스 데이터 가져오기 같은 설정은 RisuBard 전체 설정에 있어요. 닫으면 간편 모드로 돌아와요.</p>
        <div class="mt-3 flex flex-col overflow-hidden rounded-xl border border-darkborderc bg-darkbg">
            <button type="button" class="easy-link" data-easy-open-ai onclick={() => openSettings(SettingsRoute.ModelPreset)}>
                <SparklesIcon size={18} class="shrink-0 text-textcolor2" />
                <span class="min-w-0 flex-1">AI 연결 · 모델 · API 키</span>
                <ChevronRightIcon size={16} class="shrink-0 text-textcolor2" />
            </button>
            <button type="button" class="easy-link" data-easy-open-modules onclick={() => openSettings(SettingsRoute.Module)}>
                <PuzzleIcon size={18} class="shrink-0 text-textcolor2" />
                <span class="min-w-0 flex-1">모듈 관리</span>
                <ChevronRightIcon size={16} class="shrink-0 text-textcolor2" />
            </button>
            <button type="button" class="easy-link" data-easy-open-plugins onclick={() => openSettings(SettingsRoute.Plugin)}>
                <PlugIcon size={18} class="shrink-0 text-textcolor2" />
                <span class="min-w-0 flex-1">플러그인 관리</span>
                <ChevronRightIcon size={16} class="shrink-0 text-textcolor2" />
            </button>
            <button type="button" class="easy-link" data-easy-open-migration onclick={() => openSettings(SettingsRoute.Migration)}>
                <ArchiveRestoreIcon size={18} class="shrink-0 text-textcolor2" />
                <span class="min-w-0 flex-1">기존 리스 데이터 가져오기 (.bin 백업)</span>
                <ChevronRightIcon size={16} class="shrink-0 text-textcolor2" />
            </button>
            <button type="button" class="easy-link" data-easy-open-settings onclick={() => openSettings(SettingsRoute.None)}>
                <SettingsIcon size={18} class="shrink-0 text-textcolor2" />
                <span class="min-w-0 flex-1">전체 설정 열기</span>
                <ChevronRightIcon size={16} class="shrink-0 text-textcolor2" />
            </button>
        </div>
    </section>

    <!-- 방주: AI 도우미가 쓸 모델의 기본값. 그 자리에서 바꾸는 것은 AI 소개 상자의 맨 앞에서 한다. -->
    <section aria-labelledby="easy-helper-title" data-easy-helper-section>
        <h3 id="easy-helper-title" class="text-base font-bold">AI 도우미 모델</h3>
        <p class="mt-1 text-sm text-textcolor2">
            모듈의 AI 소개글, 작품의 한 줄 소개·등장인물, 보관함의 이름 번역을 부탁할 모델이에요. 채팅에 쓰는 모델과는 따로 정해요.
            여기서 고른 것이 기본값이고, AI 소개 상자의 맨 앞에서 그때그때 다른 모델로 바꿀 수 있어요. 고르지 않으면 보내지 않아요.
            RisuBard의 페르소나 빌더 · 로어 빌더 · 첫 메시지 스튜디오의 번역 · 로어 분석도 이 기본값을 따르고, 그 화면마다 따로 고를 수 있어요(그 네 화면은 여기서 아무것도 고르지 않으면 전과 같이 채팅의 주 모델로 보내요).
            이 기기에 기억하므로, 다른 기기에서는 한 번 더 골라 주세요.
            여기서는 어느 모델 프리셋으로 보낼지만 정해요. API 키와 모델 프리셋 자체는 바꾸지 않아요(만들고 고치는 곳은 위의 'AI 연결 · 모델 · API 키').
        </p>
        <div class="mt-3 rounded-xl border border-darkborderc bg-darkbg p-3">
            <EasyHelperModel showLine />
        </div>
    </section>

    {#if archiveAvailable}
        <section aria-labelledby="easy-archive-title">
            <h3 id="easy-archive-title" class="text-base font-bold">업데이트</h3>
            <!-- 방주: 보관함은 여기 두지 않는다. 작품에 하는 일은 홈의 "작품 관리"(보관함으로 옮기기 · 보관함 열기)에 모았다. -->
            <p class="mt-1 text-sm text-textcolor2">새 버전이 있는지와 받는 순서를 보여 줘요. 보관함은 홈의 <strong class="text-textcolor">작품 관리</strong> → <strong class="text-textcolor">보관함 열기</strong>에 있어요.</p>
            <div class="mt-3 flex flex-col overflow-hidden rounded-xl border border-darkborderc bg-darkbg">
                <!-- 방주: 그냥 누르면 앱 위의 팝업 창으로 뜬다. Ctrl·Shift·가운데 버튼으로 누르면 원래대로 새 탭으로 간다. -->
                <a class="easy-link" data-easy-open-update href={UPDATE_PATH} target="_blank" rel="noopener"
                    onclick={(event) => { if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return; event.preventDefault(); openUpdateCheck() }}>
                    <RefreshCwIcon size={18} class="shrink-0 text-textcolor2" />
                    <span class="min-w-0 flex-1">업데이트 확인</span>
                </a>
            </div>
        </section>
    {/if}

    <!-- 방주: 앱을 여는 데 걸린 시간과 받은 양. 서버(NAS)로 쓸 때만 잰다. 이 기기에 적고, NAS에도 14일 동안 모아 다른 기기의 것도 본다. -->
    {#if isNodeServer}
        <section aria-labelledby="easy-startup-title" data-easy-startup-section>
            <h3 id="easy-startup-title" class="text-base font-bold">앱을 여는 데 걸린 시간</h3>
            <p class="mt-1 text-sm text-textcolor2">
                앱을 열 때마다 걸린 시간과 받은 저장 자료의 양을 한 줄씩 적어 둬요. 모듈이나 작품을 정리한 뒤에 정말 빨라졌는지 견줘 볼 수 있어요.
                적은 것은 NAS에도 14일 동안 모아 둬서, 휴대폰에서 연 기록을 PC에서도 볼 수 있어요. 숫자와 기기 종류, 어느 길로 열었는지(테일스케일·집 안)만 적고, 접속한 주소나 대화 내용은 적지 않아요.
                걸린 시간은 페이지를 열기 시작한 때부터 앱이 다 켜질 때까지예요.
            </p>
            <div class="mt-3"><EasyStartupLog /></div>
        </section>
    {/if}

    <section aria-labelledby="easy-skin-title">
        <h3 id="easy-skin-title" class="text-base font-bold">앱 스킨</h3>
        <p class="mt-1 text-sm text-textcolor2">스킨은 간편 모드와 기존 화면에 똑같이 적용돼요. .risuskin 파일도 가져올 수 있어요.</p>
        {#if suppressed}
            <p class="mt-2 rounded-lg bg-warning-bg px-3 py-2 text-sm text-on-warning">안전 모드(?safeskin)라 스킨이 꺼져 있어요.</p>
        {/if}
        <div class="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            <button type="button" class="easy-skin" class:is-active={!activeSkin} onclick={() => selectAppSkin('')}>
                <span class="easy-swatch" style:background={defaultSwatch.ground} style:border-color={defaultSwatch.border}>
                    <span style:background={defaultSwatch.surface}></span>
                    <span style:background={defaultSwatch.accent}></span>
                </span>
                <span class="flex items-center gap-1 text-sm">{#if !activeSkin}<CheckIcon size={14} />{/if}기본</span>
            </button>
            {#each skins as entry (entry.skin.id)}
                {@const swatch = appSkinSwatch(entry.skin)}
                <button type="button" class="easy-skin" class:is-active={activeSkin === entry.skin.id} onclick={() => selectAppSkin(entry.skin.id)}>
                    <span class="easy-swatch" style:background={swatch.ground} style:border-color={swatch.border}>
                        <span style:background={swatch.surface}></span>
                        <span style:background={swatch.accent}></span>
                    </span>
                    <span class="flex min-w-0 items-center gap-1 text-sm">
                        {#if activeSkin === entry.skin.id}<CheckIcon size={14} class="shrink-0" />{/if}
                        <span class="truncate">{entry.skin.name}</span>
                    </span>
                </button>
            {/each}
        </div>
        <div class="mt-3 flex flex-wrap gap-2">
            {#if !gardenInstalled}
                <button type="button" class="easy-action" onclick={installGarden}><DownloadIcon size={16} />'정원' 스킨 설치</button>
            {/if}
            <button type="button" class="easy-action" onclick={() => importAppSkinFile()}><UploadIcon size={16} />스킨 파일 가져오기</button>
        </div>
    </section>

    <section aria-labelledby="easy-illust-title">
        <h3 id="easy-illust-title" class="text-base font-bold">자동 삽화 (NovelAI)</h3>
        <p class="mt-1 text-sm text-textcolor2">
            AI 답변이 끝나면 바드 페인터가 보조 모델로 장면 프롬프트를 쓰고, NovelAI로 그려서 답변 아래에 넣어요.
            그림체·인물 외형은 바드 페인터 설정을 그대로 따라요. 그릴 때마다 Anlas가 들어요.
        </p>
        <div class="mt-3 flex items-center gap-3 rounded-xl border border-darkborderc bg-darkbg p-3">
            <ImageIcon size={18} class="shrink-0 text-textcolor2" />
            <span class="flex-1 text-sm">자동 삽화 켜기</span>
            <ShSwitch checked={easyPrefs.autoIllustrate} ariaLabel="자동 삽화 켜기" onCheckedChange={setAuto} />
        </div>
        <div class="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <span class="text-textcolor2">그리는 간격</span>
            {#each everyOptions as value (value)}
                <button type="button" class="rounded-full border px-3 py-1" class:border-primary={easyPrefs.illustrateEvery === value} class:bg-selected={easyPrefs.illustrateEvery === value} class:border-darkborderc={easyPrefs.illustrateEvery !== value} onclick={() => setEvery(value)}>
                    {value === 1 ? '매 답변' : `답변 ${value}개마다`}
                </button>
            {/each}
        </div>
        <div class="mt-3 flex flex-wrap items-center gap-2">
            <span class="text-sm" class:text-success={!!DBState.db.NAIApiKey?.trim()} class:text-draculared={!DBState.db.NAIApiKey?.trim()}>
                {DBState.db.NAIApiKey?.trim() ? 'NovelAI 키 등록됨' : 'NovelAI 키 없음'}
            </span>
            <button type="button" class="easy-action" onclick={openImageSettings}><SettingsIcon size={16} />이미지 생성 설정 열기</button>
        </div>
    </section>

    <section aria-labelledby="easy-mode-title">
        <h3 id="easy-mode-title" class="text-base font-bold">화면</h3>
        <!-- 방주: "기존 화면으로 전환" 버튼은 여기 두지 않는다(홈 왼쪽 위의 집 버튼이 같은 일을 한다). -->
        <p class="mt-1 text-sm text-textcolor2" data-easy-classic-note>
            기존 RisuBard 화면으로 가려면 홈 왼쪽 위의 <strong class="text-textcolor">집 버튼</strong>을 누르세요. 데이터는 같아요.
            기존 화면의 사이드바 메뉴나 설정 화면의 '간편 모드로 전환'으로 다시 올 수 있어요.
            주소 끝에 <code>?classic</code>을 붙이면 이번만 기존 화면으로 열려요.
        </p>

        <!-- 방주(g44): 저사양 모드. 이 기기에만 듣는다. -->
        <div class="mt-5" data-easy-light>
            <div class="flex items-center gap-3 rounded-xl border border-darkborderc bg-darkbg p-3">
                <span class="min-w-0 flex-1 text-sm font-semibold">저사양 모드</span>
                <ShSwitch checked={easyPrefs.light} ariaLabel="저사양 모드" onCheckedChange={setLightMode} />
            </div>
            <p class="mt-1 text-sm text-textcolor2">휴대폰처럼 느린 기기에서 켜 보세요. 뒤가 흐려 보이는 효과, 부드럽게 움직이는 효과, 그림자를 꺼서 화면이 덜 버벅여요. 이 기기에만 듣고, 대화나 저장 자료는 그대로예요.</p>
        </div>

        <!-- 방주: 윗줄 버튼 자리. 오른쪽 위에 표시를 띄우는 플러그인이 버튼을 가릴 때 왼쪽으로 옮긴다. -->
        <div class="mt-5" data-easy-top-buttons>
            <p class="text-sm font-semibold">윗줄 버튼 자리</p>
            <p class="mt-1 text-sm text-textcolor2">홈의 작품 추가·설정, 작품 화면의 작품 설정, 대화 화면의 세이브·채팅창 관리 버튼이 놓이는 쪽이에요. 플러그인이 화면 오른쪽 위에 띄우는 표시에 버튼이 가려지면 왼쪽으로 옮기세요. 옆에서 나오는 메뉴도 같은 쪽에서 나와요.</p>
            <div class="mt-2 inline-flex rounded-full bg-darkbg p-0.5 text-sm" role="group" aria-label="윗줄 버튼 자리">
                {#each [{ value: 'right', label: '오른쪽' }, { value: 'left', label: '왼쪽' }] as item (item.value)}
                    <button type="button" class="rounded-full px-4 py-1.5" class:bg-selected={easyPrefs.topButtons === item.value} class:font-semibold={easyPrefs.topButtons === item.value} class:text-textcolor2={easyPrefs.topButtons !== item.value}
                        aria-pressed={easyPrefs.topButtons === item.value} data-easy-top-buttons-choice={item.value} onclick={() => setTopButtons(item.value as 'right' | 'left')}>{item.label}</button>
                {/each}
            </div>
        </div>
    </section>
</div>

<style>
    .easy-skin {
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
        padding: 0.5rem;
        border: 1px solid var(--color-darkborderc);
        border-radius: var(--risu-radius-xl);
        background: var(--color-darkbg);
        text-align: start;
    }
    .easy-skin.is-active {
        border-color: var(--color-primary);
    }
    .easy-swatch {
        display: flex;
        gap: 0.35rem;
        align-items: flex-end;
        height: 3rem;
        padding: 0.4rem;
        border: 1px solid;
        border-radius: var(--risu-radius-lg);
    }
    .easy-swatch > span:first-child {
        flex: 1;
        height: 100%;
        border-radius: var(--risu-radius-md);
    }
    .easy-swatch > span:last-child {
        width: 1.25rem;
        height: 1.25rem;
        border-radius: 999px;
    }
    .easy-action {
        display: inline-flex;
        align-items: center;
        gap: 0.4rem;
        min-height: 2.25rem;
        padding: 0.35rem 0.85rem;
        border: 1px solid var(--color-darkborderc);
        border-radius: 999px;
        font-size: 0.85rem;
        background: var(--color-darkbg);
    }
    .easy-action:hover {
        border-color: var(--color-borderc);
    }
    .easy-link {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        min-height: 3rem;
        padding: 0.6rem 0.9rem;
        text-align: start;
        font-size: 0.9rem;
    }
    .easy-link + .easy-link {
        border-top: 1px solid var(--color-darkborderc);
    }
    .easy-link:hover {
        background: var(--color-selected);
    }
</style>
