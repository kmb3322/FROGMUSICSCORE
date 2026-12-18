// 접속 기록 보내기 (worker/visits.js → 글쓰기 화면 아래 "접속자 정보")
// 탭 하나 = 세션 하나. 화면(주소, 시즌 뷰어에선 앨범)마다 머문 시간·스크롤·클릭을 재서
// 화면을 바꿀 때 · 탭을 숨길 때 · 보고 있는 동안 30초마다 보냄. 서버는 같은 줄을 더 큰 값으로 갱신
import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

const URL_ = `${import.meta.env.BASE_URL}api/visit`
const rand = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 24)
const stored = (storage, key) => {
  try {
    let v = storage.getItem(key)
    if (!v) storage.setItem(key, (v = rand()))
    return v
  } catch {
    return rand()
  }
}
const sid = stored(sessionStorage, 'fms.sid')
const vid = stored(localStorage, 'fms.vid')
const ref = document.referrer

let client
function clientInfo() {
  if (client) return client
  const nav = navigator
  let gpu = null
  try {
    const gl = document.createElement('canvas').getContext('webgl')
    const ext = gl?.getExtension('WEBGL_debug_renderer_info')
    gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  } catch {
    /* 없으면 생략 */
  }
  client = {
    lang: nav.language,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    screen: `${screen.width}x${screen.height}`,
    vp: `${innerWidth}x${innerHeight}`,
    dpr: devicePixelRatio,
    cores: nav.hardwareConcurrency,
    mem: nav.deviceMemory,
    touch: nav.maxTouchPoints,
    platform: nav.userAgentData?.platform || nav.platform,
    gpu,
    net: nav.connection?.effectiveType,
    dark: matchMedia('(prefers-color-scheme: dark)').matches,
    pwa: matchMedia('(display-mode: standalone)').matches || nav.standalone === true,
  }
  // 안드로이드 Chrome: 축소된 UA 대신 기종·OS 버전 (Windows는 13 이상이 11)
  nav.userAgentData?.getHighEntropyValues?.(['model', 'platformVersion']).then(
    (hi) => {
      if (hi.model) client.model = hi.model
      if (hi.platformVersion)
        client.osVer = client.platform === 'Windows' ? (parseInt(hi.platformVersion, 10) >= 13 ? '11' : '10') : hi.platformVersion
    },
    () => {},
  )
  return client
}

let view = null // { path, album, title, query, dur, act, acts, scroll, sent }
let lastTick = performance.now()
let lastInput = -Infinity
// 지난 tick 이후 구간이 보였는지는 그 구간이 시작될 때의 상태로 판단 (숨겨진 직후 tick에서도 그 앞 시간을 셈)
let shown = typeof document !== 'undefined' && document.visibilityState === 'visible'

function tick() {
  const now = performance.now()
  const dt = Math.min(now - lastTick, 60_000) // 잠든 기기에서 깨어난 큰 간격은 버림
  lastTick = now
  const wasShown = shown
  shown = document.visibilityState === 'visible'
  if (!view || !wasShown) return
  view.dur += dt
  if (now - lastInput < 60_000) view.act += dt
}

function send(final) {
  tick()
  if (!view || view.dur < 1000) return
  const sig = `${Math.round(view.dur / 5000)}|${view.acts}|${view.scroll}|${view.title}`
  if (!final && sig === view.sent) return
  view.sent = sig
  const body = JSON.stringify({
    sid, vid, ref, client: clientInfo(),
    path: view.path, album: view.album, title: view.title, query: view.query,
    dur: Math.round(view.dur), act: Math.round(view.act), acts: view.acts, scroll: view.scroll,
  })
  if (final && navigator.sendBeacon?.(URL_, new Blob([body], { type: 'text/plain' }))) return
  fetch(URL_, { method: 'POST', body, keepalive: true, headers: { 'content-type': 'text/plain' } }).catch(() => {})
}

function startView(path, extra = {}) {
  if (view && view.path === path && view.album === (extra.album || '')) {
    if (extra.title) view.title = extra.title
    return
  }
  send(true)
  view = { path, album: extra.album || '', title: extra.title || null, query: extra.query || null, dur: 0, act: 0, acts: 0, scroll: 0, sent: '' }
  lastTick = performance.now()
}

if (typeof window !== 'undefined') {
  for (const type of ['pointerdown', 'keydown', 'wheel']) {
    addEventListener(
      type,
      () => {
        tick()
        lastInput = performance.now()
        if (view) view.acts++
      },
      { passive: true, capture: true },
    )
  }
  addEventListener(
    'scroll',
    () => {
      if (!view) return
      const h = document.documentElement.scrollHeight - innerHeight
      const pct = h > 0 ? Math.round((scrollY / h) * 100) : 100
      if (pct > view.scroll) view.scroll = Math.min(100, pct)
    },
    { passive: true },
  )
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') send(true)
    else tick() // 숨겨져 있던 구간은 버리고 지금부터 다시 셈
  })
  addEventListener('pagehide', () => send(true))
  setInterval(() => document.visibilityState === 'visible' && send(false), 30_000)
}

// 라우터 안에 하나: 주소가 바뀌면 새 화면으로
export function VisitTracker() {
  const { pathname, search } = useLocation()
  useEffect(() => {
    const q = new URLSearchParams(search)
    const album = q.get('album') || ''
    q.delete('album')
    startView(pathname, { album, query: q.toString() || null })
  }, [pathname, search])
  return null
}

// 시즌 뷰어: 주소는 그대로인데 앨범을 넘길 때마다 따로 셈
export function trackAlbum(album, title) {
  if (view) startView(view.path, { album, title })
}
// 기획 게시물 등: 화면 제목
export function trackTitle(title) {
  if (view && title) view.title = title
}
