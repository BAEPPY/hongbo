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
