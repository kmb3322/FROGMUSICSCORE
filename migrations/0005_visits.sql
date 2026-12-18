-- 접속 기록 (글쓰기 화면 아래 "접속자 정보"에서 봄). minbeomkim.com과 같은 방식:
-- 탭(세션) × 주소 한 줄. 머문 시간·스크롤·클릭은 같은 줄을 더 큰 값으로 갱신
-- 위치·통신사는 Cloudflare가 붙여 주는 값(req.cf), 기기 정보는 브라우저가 보낸 값
CREATE TABLE IF NOT EXISTS visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at INTEGER NOT NULL,       -- 처음 연 시각 (ms)
  updated_at INTEGER NOT NULL,       -- 마지막으로 받은 시각 (ms)
  session_id TEXT NOT NULL,
  visitor TEXT,                      -- 브라우저 쿠키 id 해시 (같은 브라우저의 다른 날 방문을 이음)
  path TEXT NOT NULL,                -- /26FW, /post/xxx, /write ...
  album TEXT NOT NULL DEFAULT '',    -- ?album= (시즌 뷰어에서 본 리뷰). UNIQUE에 들어가므로 NULL 대신 ''
  title TEXT,                        -- 그때 화면 제목
  referrer TEXT,
  query TEXT,                        -- 그 밖의 ?r= 같은 주소 꼬리
  duration_ms INTEGER NOT NULL DEFAULT 0,  -- 화면에 보인 시간
  active_ms INTEGER NOT NULL DEFAULT 0,    -- 그중 1분 안에 입력이 있던 시간
  max_scroll INTEGER NOT NULL DEFAULT 0,   -- %
  interactions INTEGER NOT NULL DEFAULT 0,
  admin INTEGER NOT NULL DEFAULT 0,        -- 글쓰기 로그인 상태였는지 (내 방문 거르기용)
  ip TEXT, country TEXT, region TEXT, city TEXT, postal_code TEXT, lat TEXT, lon TEXT, timezone TEXT,
  asn INTEGER, org TEXT, colo TEXT, http TEXT, tls TEXT,
  ua TEXT, device TEXT, os TEXT, os_ver TEXT, browser TEXT, browser_ver TEXT, in_app TEXT, model TEXT,
  lang TEXT, accept_lang TEXT, client_tz TEXT, screen TEXT, viewport TEXT, dpr REAL, cores INTEGER, mem REAL,
  touch_points INTEGER, platform TEXT, gpu TEXT, net TEXT, dark INTEGER, pwa INTEGER,
  UNIQUE (session_id, path, album)
);
CREATE INDEX IF NOT EXISTS visits_updated ON visits (updated_at);
CREATE INDEX IF NOT EXISTS visits_ip ON visits (ip, updated_at);
