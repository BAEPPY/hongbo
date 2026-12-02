'use strict';
/**
 * 학교 홈페이지(school.jje.go.kr)에 보내는 요청의 공통 규칙.
 *
 *   - 접속하는 곳은 학교 홈페이지뿐입니다. 교육청 누리집(www.jje.go.kr)은 자동 수집을 막고 있어 읽지 않습니다.
 *   - 그 사이트의 robots.txt 가 막은 경로(로그인, 첨부파일 등)와 본문 사진(/upload/)은 요청하지 않습니다.
 *   - 요청 사이에 쉬고(기본 1.5초), 프로그램 이름을 밝힌 User-Agent 를 씁니다.
 *
 * 시험에서는 HONGBO_SITE_BASE 로 가짜 사이트 주소를 줍니다. 금지 경로는 그때도 그대로 적용됩니다.
 */
const UA = 'Mozilla/5.0 (compatible; HallaHongbo/0.2; school PR helper)';
const REAL_BASE = 'https://school.jje.go.kr';
const FORBIDDEN_PREFIX = ['/common/nttFile', '/upload/', '/exc', '/edi', '/kca', '/sea', '/syn', '/tig'];

function siteBase() {
  return (process.env.HONGBO_SITE_BASE || REAL_BASE).replace(/\/+$/, '');
}

function assertAllowed(url) {
  const fail = () => { throw new Error('허용되지 않은 주소입니다: ' + url); };
  let u;
  try { u = new URL(url); } catch (e) { fail(); }
  if (u.origin !== new URL(siteBase()).origin) fail();
  const p = u.pathname;
  if (p.includes('/lo/lo') || /FileDown/i.test(p) || FORBIDDEN_PREFIX.some(x => p === x || p.startsWith(x.endsWith('/') ? x : x + '/'))) fail();
}

function normDate(s) {
  const m = /(\d{4})[.\-/]\s*(\d{1,2})[.\-/]\s*(\d{1,2})/.exec(s || '');
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : '';
}

/**
 * 쿠키를 기억하는 요청 묶음. 글 보기는 목록에서 받은 쿠키가 있어야 열리므로 같은 묶음으로 이어서 요청합니다.
 * @param {{delayMs?:number, fetch?:Function, sleep?:Function, timeoutMs?:number}} opts  fetch·sleep 은 시험용 대체 함수
 */
function createSession(opts = {}) {
  const delayMs = opts.delayMs == null ? 1500 : opts.delayMs;
  const doFetch = opts.fetch || fetch;
  const sleep = opts.sleep || (ms => new Promise(r => setTimeout(r, ms)));
  const cookies = new Map();
  let lastAt = 0;

  async function request(method, url, fields, o = {}) {
    assertAllowed(url);
    const wait = lastAt ? lastAt + delayMs - Date.now() : 0;
    if (wait > 0) await sleep(wait);
    lastAt = Date.now();
    const headers = { 'user-agent': UA, accept: 'text/html' };
    if (cookies.size) headers.cookie = [...cookies].map(([k, v]) => k + '=' + v).join('; ');
    if (o.referer) headers.referer = o.referer;
    let body;
    if (method === 'POST') {
      headers['content-type'] = 'application/x-www-form-urlencoded';
      body = new URLSearchParams(fields || {}).toString();
    }
    let res;
    for (let attempt = 0; ; attempt++) {
      res = await doFetch(url, { method, headers, body, redirect: 'follow', signal: AbortSignal.timeout(opts.timeoutMs || 20000) });
      // 사이트가 가끔 잠깐 503 을 줍니다. 평소의 두 배를 쉬었다가 한 번만 다시 요청합니다.
      if (attempt === 0 && [502, 503, 504].includes(res.status)) {
        if (delayMs > 0) await sleep(delayMs * 2);
        lastAt = Date.now();
        continue;
      }
      break;
    }
    const set = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const line of set) {
      const m = /^([^=;\s]+)=([^;]*)/.exec(line);
      if (m) cookies.set(m[1], m[2]);
    }
    if (!res.ok) throw new Error('학교 홈페이지 응답 ' + res.status + ' (' + url + ')');
    return res.text();
  }

  return {
    get: (url, o) => request('GET', url, null, o),
    post: (url, fields, o) => request('POST', url, fields, o)
  };
}

module.exports = { UA, siteBase, assertAllowed, normDate, createSession };
