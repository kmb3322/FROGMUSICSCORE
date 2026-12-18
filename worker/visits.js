// 접속 기록 — 글쓰기 화면 아래 "접속자 정보"용 (migrations/0005_visits.sql)
// 받는 쪽: POST /api/visit (누구나, src/analytics.js가 보냄)
// 보는 쪽: GET /api/visits?days=7 (로그인 필요) → IP별로 묶은 목록
// 위치·통신사는 Cloudflare가 요청마다 붙여 주는 req.cf 값이라 따로 DB가 필요 없음

const MAX_BODY = 4096
const KEEP_DAYS = 90
const ALLOWED_HOSTS = new Set(['frogmusicscore.com', 'www.frogmusicscore.com', 'localhost', '127.0.0.1'])

const BOT_UA = [
  /bot|spider|crawl|slurp|preview|headless|playwright|puppeteer|selenium|phantomjs|lighthouse/i,
  /curl|wget|python|go-http-client|axios|\bnode\b|undici|scrapy|postmanruntime/i,
  /facebookexternalhit|mediapartners-google|pingdom|chatgpt-user|perplexity-user|claude-user|claude-search/i,
]
// 클라우드·호스팅 망: 사람이 아닐 가능성이 높아 기록은 하되 표시만
const CLOUD_ASNS = new Set([
  14618, 16509, 396982, 15169, 8075, 14061, 393406, 24940, 16276, 20473, 63949, 20940, 31898, 45102, 132203,
  13335, 54113, 12876, 16265, 28753, 30633, 7203, 36351, 51167, 9009, 33425,
])
const CLOUD_ORG = /\b(?:aws|amazon|google cloud|azure|microsoft|oracle|alibaba|aliyun|tencent|digital\s?ocean|hetzner|ovh|vultr|choopa|linode|akamai|cloudflare|fastly|scaleway|leaseweb|contabo|m247|coreweave|data ?cent(?:er|re)|hosting)\b/i
// 한국 통신사 ASN → 이름 · 망 종류 (mobile이면 LTE/5G로 접속)
const KR_CARRIERS = {
  9644: ['SKT', 'mobile'], 17853: ['LG U+', 'mobile'], 4766: ['KT', ''], 9318: ['SK브로드밴드', 'wired'],
  17858: ['LG U+', 'wired'], 3786: ['LG U+(데이콤)', 'wired'], 9286: ['KT', 'wired'], 10036: ['딜라이브', 'wired'],
  38091: ['LG헬로비전', 'wired'], 17839: ['LG헬로비전', 'wired'], 9848: ['세종텔레콤', 'wired'],
  1237: ['KREONET(연구망)', 'research'], 17579: ['KREONET(연구망)', 'research'], 9270: ['KOREN(연구망)', 'research'],
}

const OS_PATTERNS = [
  ['Windows', /\bWindows\b/i],
  ['iOS', /\b(?:iPhone|iPad|iPod)\b/i],
  ['Android', /\bAndroid\b/i],
  ['ChromeOS', /\bCrOS\b/i],
  ['macOS', /\b(?:Macintosh|Mac OS X)\b/i],
  ['Linux', /\bLinux\b/i],
]
const BROWSER_PATTERNS = [
  ['Whale', /\bWhale\/(\d+)/i],
  ['Samsung', /\bSamsungBrowser\/(\d+)/i],
  ['Edge', /\b(?:Edge|Edg|EdgA|EdgiOS)\/(\d+)/i],
  ['Opera', /\b(?:OPR|OPiOS)\/(\d+)/i],
  ['Chrome', /\b(?:Chrome|CriOS)\/(\d+)/i],
  ['Firefox', /\b(?:Firefox|FxiOS)\/(\d+)/i],
  ['Safari', /\bVersion\/([\d.]+).*Safari\//i],
]
const IN_APP = [
  ['카카오톡', /KAKAOTALK/i], ['인스타그램', /Instagram/i], ['페이스북', /FBAN|FBAV|FB_IAB/i],
  ['네이버', /NAVER\(inapp|NAVER\//i], ['라인', /\bLine\//i], ['에브리타임', /everytime/i], ['디스코드', /Discord/i],
  ['텔레그램', /Telegram/i], ['X(트위터)', /Twitter/i], ['밴드', /BAND\//i], ['틱톡', /musical_ly|TikTok|BytedanceWebview/i],
]

function parseUa(ua) {
  const pick = (re) => re.exec(ua)?.[1]?.replace(/_/g, '.') || null
  const os = OS_PATTERNS.find(([, re]) => re.test(ua))?.[0] || 'Other'
  const osVer =
    pick(/(?:iPhone OS|CPU OS) ([\d_]+)/) || pick(/Android ([\d.]+)/) || pick(/Mac OS X ([\d_.]+)/) ||
    ({ '10.0': '10/11', '6.3': '8.1', '6.1': '7' })[pick(/Windows NT ([\d.]+)/)] || null
  let browser = 'Other'
  let browserVer = null
  for (const [name, re] of BROWSER_PATTERNS) {
    const m = re.exec(ua)
    if (m) {
      browser = name
      browserVer = m[1]
      break
    }
  }
  let model = /Android [\d.]+; (?:[a-z]{2}[-_][a-z]{2}; )?([^;)]+?)(?: Build\/[^;)]*)?[;)]/i.exec(ua)?.[1]?.trim() || null
  if (model === 'K' || /^wv$/i.test(model || '')) model = null // 축소된 UA라 기종이 가려짐
  if (!model && /iPad/.test(ua)) model = 'iPad'
  else if (!model && /iPhone/.test(ua)) model = 'iPhone'
  const device =
    /ipad|tablet|kindle|silk|playbook/i.test(ua) || (/android/i.test(ua) && !/mobile/i.test(ua))
      ? 'tablet'
      : /mobi|iphone|ipod|android|windows phone/i.test(ua) ? 'mobile' : 'desktop'
  return { os, osVer, browser, browserVer, model, device, inApp: IN_APP.find(([, re]) => re.test(ua))?.[0] || null }
}

const text = (v, limit) =>
  typeof v === 'string' ? v.replace(/[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/gu, ' ').trim().slice(0, limit) || null : null
const num = (v, min, max) => (Number.isFinite(v) && v >= min && v <= max ? v : null)
const int = (v, max) => (Number.isFinite(v) && v >= 0 ? Math.min(Math.round(v), max) : 0)
function refUrl(v) {
  if (typeof v !== 'string' || !URL.canParse(v)) return null
  const u = new URL(v)
  if (!/^https?:$/.test(u.protocol) || ALLOWED_HOSTS.has(u.hostname)) return null // 사이트 안 이동은 유입이 아님
  return (u.origin + u.pathname).slice(0, 200)
}

function allowedOrigin(origin) {
  if (!origin) return true
  if (!URL.canParse(origin)) return false
  return ALLOWED_HOSTS.has(new URL(origin).hostname)
}

async function readPayload(req) {
  if (Number(req.headers.get('content-length')) > MAX_BODY) return null
  try {
    const body = await req.text()
    return body.length > MAX_BODY ? null : JSON.parse(body)
  } catch {
    return null
  }
}

async function hash(env, value) {
  const data = new TextEncoder().encode(`visit:${env.ADMIN_PASSWORD || 'fms'}:${value}`)
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  return Array.from(digest.subarray(0, 8), (b) => b.toString(16).padStart(2, '0')).join('')
}

const UPSERT = `
  INSERT INTO visits (
    created_at, updated_at, session_id, visitor, path, album, title, referrer, query,
    duration_ms, active_ms, max_scroll, interactions, admin,
    ip, country, region, city, postal_code, lat, lon, timezone, asn, org, colo, http, tls,
    ua, device, os, os_ver, browser, browser_ver, in_app, model,
    lang, accept_lang, client_tz, screen, viewport, dpr, cores, mem, touch_points, platform, gpu, net, dark, pwa
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(session_id, path, album) DO UPDATE SET
    updated_at = excluded.updated_at,
    duration_ms = MAX(visits.duration_ms, excluded.duration_ms),
    active_ms = MAX(visits.active_ms, excluded.active_ms),
    max_scroll = MAX(visits.max_scroll, excluded.max_scroll),
    interactions = MAX(visits.interactions, excluded.interactions),
    admin = MAX(visits.admin, excluded.admin),
    title = COALESCE(excluded.title, visits.title),
    viewport = COALESCE(excluded.viewport, visits.viewport),
    ip = excluded.ip`

// POST /api/visit — 항상 204 (실패해도 사이트에 영향 없음)
export async function recordVisit(req, env, ctx, isAdmin) {
  try {
    if (!env.DB || !allowedOrigin(req.headers.get('origin'))) return
    const ua = req.headers.get('user-agent') || ''
    if (!ua || BOT_UA.some((re) => re.test(ua)) || req.cf?.botManagement?.verifiedBot) return
    const p = await readPayload(req)
    if (!p || typeof p.sid !== 'string' || !/^[a-z0-9]{12,40}$/.test(p.sid)) return
    if (typeof p.path !== 'string' || !/^\/(?!\/)/.test(p.path)) return
    // 열자마자 닫은 것(1초 미만)은 빼고 (단, 이미 있는 줄 갱신은 받음)
    if (!(p.dur >= 1000)) return

    const cf = req.cf || {}
    const u = parseUa(ua)
    const now = Date.now()
    const c = p.client && typeof p.client === 'object' ? p.client : {}
    await env.DB.prepare(UPSERT)
      .bind(
        now, now, p.sid, typeof p.vid === 'string' ? await hash(env, p.vid.slice(0, 64)) : null,
        p.path.split(/[?#]/, 1)[0].slice(0, 200), text(p.album, 90) || '', text(p.title, 200), refUrl(p.ref), text(p.query, 200),
        int(p.dur, 7 * 86400e3), int(p.act, 7 * 86400e3), int(p.scroll, 100), int(p.acts, 1e7), (await isAdmin()) ? 1 : 0,
        req.headers.get('cf-connecting-ip') || null, cf.country ?? null, cf.region ?? null, cf.city ?? null, cf.postalCode ?? null,
        cf.latitude != null ? String(cf.latitude) : null, cf.longitude != null ? String(cf.longitude) : null, cf.timezone ?? null,
        Number.isInteger(cf.asn) ? cf.asn : null, cf.asOrganization ?? null, cf.colo ?? null, cf.httpProtocol ?? null, cf.tlsVersion ?? null,
        ua.slice(0, 400), u.device, u.os, text(c.osVer, 24) || u.osVer, u.browser, u.browserVer, u.inApp, text(c.model, 60) || u.model,
        text(c.lang, 24), (req.headers.get('accept-language') || '').slice(0, 100) || null, text(c.tz, 48),
        text(c.screen, 24), text(c.vp, 24), num(c.dpr, 0.1, 10), num(c.cores, 1, 512), num(c.mem, 0.1, 1024), num(c.touch, 0, 64),
        text(c.platform, 40), text(c.gpu, 120), text(c.net, 12),
        typeof c.dark === 'boolean' ? Number(c.dark) : null, c.pwa === true ? 1 : null,
      )
      .run()
    // 가끔 오래된 기록 정리
    if (Math.random() < 0.01) {
      ctx.waitUntil(env.DB.prepare('DELETE FROM visits WHERE updated_at < ?').bind(now - KEEP_DAYS * 86400e3).run())
    }
  } catch (err) {
    console.warn('visit not stored', err?.message)
  }
}

const network = (asn, org) => {
  const [name, kind] = KR_CARRIERS[asn] || [org, '']
  const cloud = !KR_CARRIERS[asn] && (CLOUD_ASNS.has(asn) || CLOUD_ORG.test(org || ''))
  return { name: name || null, kind: kind || (cloud ? 'cloud' : '') }
}

// GET /api/visits?days=7&mine=0 — IP별로 묶은 접속자 목록
export async function visitStats(env, url) {
  const days = Math.max(1, Math.min(KEEP_DAYS, Math.trunc(Number(url.searchParams.get('days')) || 7)))
  const mine = url.searchParams.get('mine') === '1' // 1이면 내(로그인 상태) 방문도 포함
  const since = Date.now() - days * 86400e3
  const { results: rows } = await env.DB.prepare(
    `SELECT * FROM visits WHERE updated_at >= ? ${mine ? '' : 'AND admin = 0'} ORDER BY created_at DESC LIMIT 5000`,
  )
    .bind(since)
    .all()

  const byIp = new Map()
  const totals = { ips: 0, sessions: new Set(), visitors: new Set(), pageviews: rows.length, duration: 0 }
  const pages = new Map()
  const add = (map, key, n = 1) => key && map.set(key, (map.get(key) || 0) + n)
  for (const r of rows) {
    const ip = r.ip || '(알 수 없음)'
    let g = byIp.get(ip)
    if (!g) {
      g = { ip, rows: [], sessions: new Map(), visitors: new Set(), pages: new Map(), referrers: new Map(), first: Infinity, last: 0 }
      byIp.set(ip, g)
    }
    g.rows.push(r)
    g.first = Math.min(g.first, r.created_at)
    g.last = Math.max(g.last, r.updated_at)
    if (r.visitor) g.visitors.add(r.visitor)
    add(g.pages, r.title || (r.album ? `${r.path} · ${r.album}` : r.path), r.duration_ms)
    add(g.referrers, r.referrer)
    let s = g.sessions.get(r.session_id)
    if (!s) g.sessions.set(r.session_id, (s = { sid: r.session_id, start: r.created_at, last: r.updated_at, duration: 0, active: 0, acts: 0, pages: [], referrer: null }))
    s.start = Math.min(s.start, r.created_at)
    s.last = Math.max(s.last, r.updated_at)
    s.duration += r.duration_ms
    s.active += r.active_ms
    s.acts += r.interactions
    s.referrer ||= r.referrer
    s.pages.push({ path: r.path, album: r.album || null, title: r.title, at: r.created_at, duration: r.duration_ms, scroll: r.max_scroll, acts: r.interactions })
    totals.sessions.add(r.session_id)
    if (r.visitor) totals.visitors.add(r.visitor)
    totals.duration += r.duration_ms
    add(pages, r.title || (r.album ? `${r.path} · ${r.album}` : r.path))
  }

  const visitors = [...byIp.values()].map((g) => {
    const latest = g.rows[0] // created_at DESC
    const withClient = g.rows.find((r) => r.screen) || latest
    const sessions = [...g.sessions.values()].sort((a, b) => b.start - a.start)
    for (const s of sessions) s.pages.sort((a, b) => a.at - b.at)
    const duration = sessions.reduce((n, s) => n + s.duration, 0)
    const devices = new Map()
    for (const r of g.rows) add(devices, [r.model, [r.os, r.os_ver].filter(Boolean).join(' '), [r.browser, r.browser_ver].filter(Boolean).join(' '), r.in_app && `${r.in_app} 앱`].filter(Boolean).join(' · '))
    return {
      ip: g.ip,
      first: g.first,
      last: g.last,
      geo: {
        country: latest.country, region: latest.region, city: latest.city, postal: latest.postal_code,
        lat: latest.lat, lon: latest.lon, timezone: latest.timezone, colo: latest.colo,
      },
      asn: latest.asn,
      org: latest.org,
      network: network(latest.asn, latest.org),
      http: latest.http,
      tls: latest.tls,
      device: latest.device,
      devices: [...devices].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count })),
      client: {
        lang: withClient.lang, acceptLang: withClient.accept_lang, tz: withClient.client_tz, screen: withClient.screen,
        viewport: withClient.viewport, dpr: withClient.dpr, cores: withClient.cores, mem: withClient.mem,
        touch: withClient.touch_points, platform: withClient.platform, gpu: withClient.gpu, net: withClient.net,
        dark: withClient.dark, pwa: withClient.pwa,
      },
      ua: latest.ua,
      browsers: g.visitors.size,
      pageviews: g.rows.length,
      duration,
      active: sessions.reduce((n, s) => n + s.active, 0),
      acts: sessions.reduce((n, s) => n + s.acts, 0),
      admin: g.rows.some((r) => r.admin),
      referrers: [...g.referrers].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count })),
      topPages: [...g.pages].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([path, ms]) => ({ path, ms })),
      sessionCount: sessions.length,
      sessions: sessions.slice(0, 20),
    }
  }).sort((a, b) => b.last - a.last)

  return {
    days,
    summary: {
      ips: visitors.length,
      visitors: totals.visitors.size,
      sessions: totals.sessions.size,
      pageviews: totals.pageviews,
      avgSession: totals.sessions.size ? Math.round(totals.duration / totals.sessions.size) : 0,
    },
    topPages: [...pages].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, count]) => ({ name, count })),
    visitors: visitors.slice(0, 200),
  }
}
