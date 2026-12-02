'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const nodeHttp = require('node:http');
const http = require('../lib/http');

/** 받은 요청을 그대로 돌려주는 작은 서버 */
function echoServer(handler) {
  const server = nodeHttp.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => handler(req, res, body));
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({
    base: 'http://127.0.0.1:' + server.address().port,
    close: () => new Promise(r => server.close(r))
  })));
}

test('허용 주소', () => {
  delete process.env.HONGBO_SITE_BASE;
  http.assertAllowed('https://school.jje.go.kr/halla-e/na/ntt/selectNttList.do?mi=1&bbsId=2');
  for (const bad of ['https://www.jje.go.kr/board/list.jje', 'https://school.jje.go.kr/common/nttFile/x.jpg',
    'https://school.jje.go.kr/upload/editor/a.jpg', 'https://school.jje.go.kr/common/lo/login/loginPage.do',
    'https://school.jje.go.kr/exc/x', 'http://school.jje.go.kr/halla-e/main.do', 'https://evil.example/halla-e/main.do', 'not a url'])
    assert.throws(() => http.assertAllowed(bad), /허용되지 않은 주소/, bad);
});

test('날짜', () => {
  assert.equal(http.normDate('등록일 2026.11.25'), '2026-11-25');
  assert.equal(http.normDate('2026-3-6'), '2026-03-06');
  assert.equal(http.normDate('x'), '');
  assert.equal(http.normDate(undefined), '');
});

test('쿠키를 기억하고 요청 사이에 쉰다', async () => {
  const srv = await echoServer((req, res, body) => {
    if (req.url === '/a') { res.writeHead(200, { 'set-cookie': ['S=1; Path=/; HttpOnly', 'W=x; Path=/'] }); return res.end('ok'); }
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    res.end([req.method, req.headers.cookie, body, req.headers['user-agent'], req.headers.referer, req.headers['content-type']].join('|'));
  });
  process.env.HONGBO_SITE_BASE = srv.base;
  try {
    const slept = [];
    const s = http.createSession({ sleep: async ms => { slept.push(ms); } });
    assert.equal(await s.get(srv.base + '/a'), 'ok');
    const out = await s.post(srv.base + '/b', { x: '1', y: '한' }, { referer: srv.base + '/a' });
    const [method, cookie, body, ua, referer, ctype] = out.split('|');
    assert.equal(method, 'POST');
    assert.match(cookie, /S=1/); assert.match(cookie, /W=x/);
    assert.equal(body, 'x=1&y=%ED%95%9C');
    assert.equal(ua, http.UA);
    assert.equal(referer, srv.base + '/a');
    assert.match(ctype, /application\/x-www-form-urlencoded/);
    assert.equal(slept.length, 1);                       // 첫 요청 전에는 쉬지 않고, 두 번째 요청 전에 한 번 쉰다
    assert.ok(slept[0] > 1000 && slept[0] <= 1500, String(slept[0]));
  } finally { delete process.env.HONGBO_SITE_BASE; await srv.close(); }
});

test('시험용 주소에도 금지 경로는 그대로 적용된다', async () => {
  process.env.HONGBO_SITE_BASE = 'http://127.0.0.1:9';
  try {
    http.assertAllowed('http://127.0.0.1:9/halla-e/main.do');
    assert.throws(() => http.assertAllowed('http://127.0.0.1:9/common/nttFile/a.jpg'), /허용되지 않은 주소/);
    const s = http.createSession({ delayMs: 0 });
    await assert.rejects(s.get('http://127.0.0.1:9/upload/editor/a.jpg'), /허용되지 않은 주소/);
  } finally { delete process.env.HONGBO_SITE_BASE; }
});

test('잠깐의 503 은 한 번 쉬었다가 다시 요청한다', async () => {
  let n = 0;
  const srv = await echoServer((req, res) => { n++; if (n === 1) { res.writeHead(503); return res.end('x'); } res.writeHead(200); res.end('ok ' + req.method); });
  process.env.HONGBO_SITE_BASE = srv.base;
  try {
    const slept = [];
    const s = http.createSession({ delayMs: 1500, sleep: async ms => { slept.push(ms); } });
    assert.equal(await s.get(srv.base + '/halla-e/main.do'), 'ok GET');
    assert.equal(n, 2);
    assert.deepEqual(slept, [3000]);                    // 다시 요청하기 전에 평소의 두 배를 쉰다
  } finally { delete process.env.HONGBO_SITE_BASE; await srv.close(); }
});

test('200 이 아니면 오류 (503 은 한 번만 다시 해 본다)', async () => {
  let n = 0;
  const srv = await echoServer((req, res) => { n++; res.writeHead(req.url === '/halla-e/404.do' ? 404 : 503); res.end('x'); });
  process.env.HONGBO_SITE_BASE = srv.base;
  try {
    const s = http.createSession({ delayMs: 0, sleep: async () => {} });
    await assert.rejects(s.get(srv.base + '/halla-e/main.do'), /학교 홈페이지 응답 503/);
    assert.equal(n, 2);
    await assert.rejects(s.get(srv.base + '/halla-e/404.do'), /학교 홈페이지 응답 404/);
    assert.equal(n, 3);                                 // 404 는 다시 하지 않는다
  } finally { delete process.env.HONGBO_SITE_BASE; await srv.close(); }
});

test('다른 주소로 넘기는 응답(redirect)도 넘어갈 주소를 확인한다', async () => {
  const hits = [];
  const other = await echoServer((req, res) => { hits.push('other ' + req.url); res.writeHead(200); res.end('다른 사이트'); });
  const srv = await echoServer((req, res) => {
    hits.push(req.method + ' ' + req.url);
    const to = { '/halla-e/a.do': '/halla-e/b.do', '/halla-e/login.do': '/common/lo/login/loginPage.do?retUrl=x', '/halla-e/out.do': other.base + '/x', '/halla-e/loop.do': '/halla-e/loop.do', '/halla-e/post.do': '/halla-e/b.do' }[req.url];
    if (to) { res.writeHead(302, { location: to, 'set-cookie': 'R=1; Path=/' }); return res.end(); }
    res.writeHead(200); res.end(req.method + ' ' + req.url + ' ' + (req.headers.cookie || ''));
  });
  process.env.HONGBO_SITE_BASE = srv.base;
  try {
    const s = http.createSession({ delayMs: 0 });
    assert.equal(await s.get(srv.base + '/halla-e/a.do'), 'GET /halla-e/b.do R=1');             // 허용된 곳으로는 따라가고, 쿠키도 이어진다
    assert.equal(await s.post(srv.base + '/halla-e/post.do', { a: '1' }), 'GET /halla-e/b.do R=1'); // POST 뒤에 넘기면 GET 으로
    const blocked = await s.get(srv.base + '/halla-e/login.do').catch(e => e);
    assert.match(blocked.message, /허용되지 않은 주소로 넘기려 해서 읽지 않았습니다/);
    assert.equal(blocked.code, 'REDIRECT_BLOCKED');
    assert.match(blocked.location, /\/common\/lo\/login\/loginPage\.do/);
    await assert.rejects(s.get(srv.base + '/halla-e/out.do'), /허용되지 않은 주소로 넘기려 해서/);
    await assert.rejects(s.get(srv.base + '/halla-e/loop.do'), /너무 여러 번 넘깁니다/);
    assert.ok(!hits.some(h => /lo\/login|^other/.test(h)), hits.join(' | '));                     // 로그인 화면과 다른 사이트에는 요청이 가지 않았다
  } finally { delete process.env.HONGBO_SITE_BASE; await srv.close(); await other.close(); }
});

test('금지 경로는 모양을 바꿔도 막는다', () => {
  delete process.env.HONGBO_SITE_BASE;
  for (const bad of ['https://school.jje.go.kr/%75pload/editor/a.jpg', 'https://school.jje.go.kr//upload/a.jpg', 'https://school.jje.go.kr/Upload/a.jpg', 'https://school.jje.go.kr/common//nttFile/a',
    'https://school.jje.go.kr/common/LO/lo/x', 'https://school.jje.go.kr/halla-e/../upload/a.jpg', 'https://school.jje.go.kr/excel/x', 'https://school.jje.go.kr/halla-e/x;jsessionid=1/../../upload/a',
    'https://user:pw@school.jje.go.kr/halla-e/main.do', 'https://school.jje.go.kr:8443/halla-e/main.do'])
    assert.throws(() => http.assertAllowed(bad), /허용되지 않은 주소/, bad);
  http.assertAllowed('https://school.jje.go.kr/halla-e/main.do');
  http.assertAllowed('https://school.jje.go.kr/exciting-e/main.do'.replace('exciting', 'ex'));    // 학교ID 가 ex 로 시작해도(/ex-e) 금지 경로(/exc)가 아니다
});

test('시험용 주소는 이 컴퓨터 안(127.0.0.1)일 때만 통한다', () => {
  process.env.HONGBO_SITE_BASE = 'https://evil.example';
  try {
    assert.equal(http.siteBase(), 'https://school.jje.go.kr');
    assert.throws(() => http.assertAllowed('https://evil.example/halla-e/main.do'), /허용되지 않은 주소/);
  } finally { delete process.env.HONGBO_SITE_BASE; }
});
