import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import Ko from '../Ko'

// 글쓰기 화면 아래: 접속자 정보 (IP별). 데이터는 worker/visits.js, 수집은 src/analytics.js
// 기본은 내 방문(글쓰기 로그인 상태였던 방문)을 뺌

const PERIODS = [
  [1, '오늘'],
  [7, '7일'],
  [30, '30일'],
  [90, '90일'],
]
const NET_KIND = { mobile: '모바일망', wired: '유선', research: '연구망', cloud: '클라우드·서버' }
const COUNTRY = new Intl.DisplayNames(['ko'], { type: 'region' })
const country = (cc) => {
  try {
    return cc ? COUNTRY.of(cc) : ''
  } catch {
    return cc
  }
}
const flag = (cc) => (/^[A-Z]{2}$/.test(cc || '') ? String.fromCodePoint(...[...cc].map((c) => 0x1f1a5 + c.charCodeAt(0))) : '')
const dur = (ms) => {
  const s = Math.round((ms || 0) / 1000)
  if (s < 60) return `${s}초`
  const m = Math.floor(s / 60)
  const h = Math.floor(m / 60)
  if (h) return `${h}시간 ${m % 60}분`
  return s % 60 && m < 10 ? `${m}분 ${s % 60}초` : `${m}분`
}
const kst = (ts) =>
  new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
    .format(new Date(ts))
const ago = (ts) => {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000))
  if (s < 90) return '방금'
  if (s < 3600) return `${Math.round(s / 60)}분 전`
  if (s < 86400) return `${Math.round(s / 3600)}시간 전`
  return `${Math.round(s / 86400)}일 전`
}
const host = (u) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '')
  } catch {
    return u
  }
}
const join = (...xs) => xs.filter(Boolean).join(' · ')
const place = (v) => join(`${flag(v.geo.country)} ${v.geo.country === 'KR' ? '' : country(v.geo.country)}`.trim(), v.geo.region, v.geo.city)
const pageName = (p) => p.title || (p.album ? `${p.path} · ${p.album}` : p.path)

function Row({ k, children }) {
  if (!children) return null
  return (
    <div className="visitor-kv">
      <span>
        <Ko>{k}</Ko>
      </span>
      <span>{typeof children === 'string' ? <Ko>{children}</Ko> : children}</span>
    </div>
  )
}

function Detail({ v }) {
  const c = v.client
  const lat = Number(v.geo.lat)
  const lon = Number(v.geo.lon)
  return (
    <div className="visitor-detail">
      <Row k="위치">
        {place(v) || v.geo.postal ? (
          <>
            <Ko>{join(place(v), v.geo.postal && `우편 ${v.geo.postal}`, v.geo.timezone)}</Ko>
            {Number.isFinite(lat) && Number.isFinite(lon) && (
              <>
                {' · '}
                <a href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=12/${lat}/${lon}`} target="_blank" rel="noreferrer">
                  <Ko>지도</Ko>
                </a>
              </>
            )}
          </>
        ) : null}
      </Row>
      <Row k="통신사">{join(v.network.name !== v.org && v.network.name, v.org && `${v.org}${v.asn ? ` (AS${v.asn})` : ''}`, NET_KIND[v.network.kind])}</Row>
      <Row k="기간">{join(`${kst(v.first)} ~ ${kst(v.last)}`)}</Row>
      <Row k="방문">
        {join(`세션 ${v.sessionCount}`, `페이지 ${v.pageviews}`, v.browsers > 1 && `브라우저 ${v.browsers}개`, v.admin && '내 방문 포함')}
      </Row>
      <Row k="체류">{join(`화면 ${dur(v.duration)}`, `활동 ${dur(v.active)}`, `세션 평균 ${dur(v.duration / (v.sessionCount || 1))}`, `클릭·입력 ${v.acts}회`)}</Row>
      <Row k="기기">
        {v.devices.length ? (
          <>
            {v.devices.map((d, i) => (
              <span key={d.name}>
                {i > 0 && <br />}
                <Ko>{d.name}</Ko>
                {v.devices.length > 1 && <span className="visitor-muted"> ×{d.count}</span>}
              </span>
            ))}
            {c.gpu && (
              <>
                <br />
                {c.gpu}
              </>
            )}
          </>
        ) : null}
      </Row>
      <Row k="화면">
        {join(
          c.screen && `화면 ${c.screen}`,
          c.viewport && `창 ${c.viewport}`,
          c.dpr && `배율 ${c.dpr}`,
          c.touch ? `터치 ${c.touch}점` : '',
          c.dark != null && (c.dark ? '다크 모드' : '라이트 모드'),
          c.pwa && '홈 화면 앱',
        )}
      </Row>
      <Row k="사양">{join(c.platform, c.cores && `CPU ${c.cores}코어`, c.mem && `메모리 ${c.mem}GB+`)}</Row>
      <Row k="언어·시간대">{join(c.lang, c.acceptLang && c.acceptLang.split(',').slice(0, 3).join(','), c.tz && (c.tz === 'Asia/Seoul' ? c.tz : `${c.tz} (한국 외)`))}</Row>
      <Row k="연결">{join(c.net && c.net.toUpperCase(), v.http, v.tls, v.geo.colo && `Cloudflare ${v.geo.colo}`)}</Row>
      <Row k="유입">{v.referrers.length ? join(...v.referrers.map((r) => `${host(r.name)}${r.count > 1 ? ` ×${r.count}` : ''}`)) : '직접 접속'}</Row>
      <Row k="오래 본 화면">{join(...v.topPages.map((p) => `${p.path} ${dur(p.ms)}`))}</Row>
      <Row k="UA">{v.ua ? <span className="visitor-ua">{v.ua}</span> : null}</Row>

      <div className="visitor-sessions">
        {v.sessions.map((s) => (
          <div key={s.sid} className="visitor-session">
            <div>
              <Ko>{join(kst(s.start), `체류 ${dur(s.duration)}`, `활동 ${dur(s.active)}`, `클릭 ${s.acts}`, s.referrer && `← ${host(s.referrer)}`)}</Ko>
            </div>
            {s.pages.map((p) => (
              <div key={`${p.path}|${p.album}`} className="visitor-page">
                <Ko>{join(pageName(p), dur(p.duration), p.scroll ? `스크롤 ${p.scroll}%` : '', p.acts ? `클릭 ${p.acts}` : '')}</Ko>
              </div>
            ))}
          </div>
        ))}
        {v.sessionCount > v.sessions.length && (
          <div className="visitor-muted">
            <Ko>{`이전 세션 ${v.sessionCount - v.sessions.length}개 생략`}</Ko>
          </div>
        )}
      </div>
    </div>
  )
}

export default function VisitorPanel() {
  const [days, setDays] = useState(7)
  const [mine, setMine] = useState(false)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(() => new Set())
  const [query, setQuery] = useState('')

  const load = useCallback(() => {
    setError('')
    api.visits(days, mine).then(setData, (e) => setError(e.status === 401 ? '로그인이 풀렸습니다' : '불러오지 못했습니다'))
  }, [days, mine])
  useEffect(load, [load])

  const toggle = (ip) =>
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(ip)) next.delete(ip)
      else next.add(ip)
      return next
    })

  const q = query.trim().toLowerCase()
  const list = (data?.visitors || []).filter(
    (v) => !q || [v.ip, v.geo.city, v.geo.region, country(v.geo.country), v.org, v.network.name].some((x) => String(x || '').toLowerCase().includes(q)),
  )
  const s = data?.summary

  return (
    <div className="visitors">
      <div className="visitor-head">
        <Ko>접속자 정보</Ko>
        {PERIODS.map(([d, label]) => (
          <button key={d} type="button" className={days === d ? 'is-on' : ''} onClick={() => setDays(d)}>
            <Ko>{label}</Ko>
          </button>
        ))}
        <button type="button" className={mine ? 'is-on' : ''} onClick={() => setMine(!mine)}>
          <Ko>내 방문 포함</Ko>
        </button>
        <button type="button" onClick={load}>
          <Ko>새로고침</Ko>
        </button>
      </div>

      {error && (
        <div className="visitor-muted">
          <Ko>{error}</Ko>
        </div>
      )}
      {!data && !error && (
        <div className="visitor-muted">
          <Ko>불러오는 중…</Ko>
        </div>
      )}
      {s && (
        <>
          <div>
            <Ko>{join(`IP ${s.ips}`, `방문자 ${s.visitors}`, `세션 ${s.sessions}`, `페이지 ${s.pageviews}`, `평균 체류 ${dur(s.avgSession)}`)}</Ko>
          </div>
          {data.topPages.length > 0 && (
            <div className="visitor-muted">
              <Ko>{`많이 본 화면 — ${data.topPages.slice(0, 5).map((p) => `${p.name} ${p.count}`).join(' · ')}`}</Ko>
            </div>
          )}
          <input
            className="field visitor-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="IP · 지역 · 통신사 검색"
            aria-label="접속자 검색"
          />
          {list.length === 0 && (
            <div className="visitor-muted">
              <Ko>기록 없음</Ko>
            </div>
          )}
          {list.map((v) => (
            <div key={v.ip} className={open.has(v.ip) ? 'visitor is-open' : 'visitor'}>
              <button type="button" className="visitor-sum" onClick={() => toggle(v.ip)} aria-expanded={open.has(v.ip)}>
                <span>
                  {v.ip}
                  {'  '}
                  <Ko>{join(place(v), v.network.name, NET_KIND[v.network.kind], v.devices[0]?.name)}</Ko>
                </span>
                <span className="visitor-muted">
                  <Ko>{join(`체류 ${dur(v.duration)}`, `세션 ${v.sessionCount}`, ago(v.last))}</Ko>
                </span>
              </button>
              {open.has(v.ip) && <Detail v={v} />}
            </div>
          ))}
          <div className="visitor-muted visitor-note">
            <Ko>체류 = 화면에 보인 시간, 활동 = 그중 1분 안에 클릭·입력이 있던 시간. 위치는 IP 기준 추정(통신사 위치일 수 있음).</Ko>
          </div>
        </>
      )}
    </div>
  )
}
