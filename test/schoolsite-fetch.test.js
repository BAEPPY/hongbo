'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('../lib/http');
const ss = require('../lib/schoolsite');
const { startFakeSite } = require('./fake-site');

const NOTICE = { sysId: 'halla-e', mi: '104427', bbsId: '114347' };
const NEWS = { sysId: 'halla-e', mi: '104437', bbsId: '114350' };

async function withSite(opts, fn) {
  const site = await startFakeSite(opts);
  process.env.HONGBO_SITE_BASE = site.base;
  try { await fn(site); } finally { delete process.env.HONGBO_SITE_BASE; await site.close(); }
}

test('목록 가져오기: 쪽 번호', async () => {
  await withSite({}, async site => {
    const session = http.createSession({ delayMs: 0 });
    const p1 = await ss.fetchList(NEWS, 1, { session });
    const p2 = await ss.fetchList(NEWS, 2, { session });
    const p3 = await ss.fetchList(NEWS, 3, { session });
    assert.deepEqual([p1.kind, p1.items.length, p2.items.length, p3.items.length], ['photo', 9, 9, 0]);
    assert.equal(p2.items[0].nttSn, '40778267');
    assert.equal(site.requests[1].query, '?mi=104437&bbsId=114350&currPage=2');
    assert.equal(site.requests[0].ua, http.UA);
  });
});

test('목록 → 글 보기: 쿠키를 얻은 뒤 POST', async () => {
  await withSite({}, async site => {
    const session = http.createSession({ delayMs: 0 });
    const v = await ss.fetchView(NOTICE, '40782343', { session });
    assert.equal(v.denied, false);
    assert.equal(v.paragraphs.length, 4);
    assert.ok(v.url.endsWith('selectNttInfo.do?mi=104427&bbsId=114347&nttSn=40782343'));
    const post = site.requests.find(r => r.method === 'POST');
    assert.match(post.cookie, /JSESSIONID=t/);
    assert.match(post.body, /sysId=halla-e/);
    assert.match(post.body, /bbsId=114347/);
    assert.ok(post.referer.endsWith('selectNttList.do?mi=104427&bbsId=114347'));
    assert.equal(site.requests.filter(r => r.method === 'GET').length, 1);       // 목록은 한 번만
    await ss.fetchView(NOTICE, '40784686', { session });
    assert.equal(site.requests.filter(r => r.method === 'GET').length, 1);       // 두 번째 글은 목록을 다시 받지 않음
    await ss.fetchList(NOTICE, 1, { session });
    const s2 = http.createSession({ delayMs: 0 });
    await ss.fetchList(NOTICE, 1, { session: s2 });
    await ss.fetchView(NOTICE, '40784686', { session: s2 });
    assert.equal(site.requests.filter(r => r.method === 'GET').length, 3);       // 이미 목록을 받은 묶음은 글 보기 전에 다시 받지 않음
  });
});

test('학교소식 본문은 열람권한 없음', async () => {
  await withSite({}, async () => {
    const v = await ss.fetchView(NEWS, '40782345', { session: http.createSession({ delayMs: 0 }) });
    assert.equal(v.denied, true);
    assert.equal(v.reason, '게시글 열람권한이 없습니다.');
  });
});

test('게시판 메뉴 가져오기', async () => {
  await withSite({}, async site => {
    const boards = await ss.fetchBoards('gosan-e', { session: http.createSession({ delayMs: 0 }) });
    assert.ok(boards.some(b => b.name === '공지사항' && b.group === '교육소식'));
    assert.equal(site.requests[0].path, '/gosan-e/main.do');
  });
});

test('503 이면 오류를 던진다', async () => {
  await withSite({ fail: { path: /selectNttList/, status: 503 } }, async () => {
    await assert.rejects(ss.fetchList(NEWS, 1, { session: http.createSession({ delayMs: 0 }) }), /학교 홈페이지 응답 503/);
  });
});

test('금지 경로는 한 번도 요청하지 않는다', async () => {
  await withSite({}, async site => {
    const session = http.createSession({ delayMs: 0 });
    await ss.fetchList(NEWS, 1, { session });
    await ss.fetchView(NOTICE, '40782343', { session });
    await ss.fetchBoards('halla-e', { session });
    assert.equal(site.requests.filter(r => /nttFile|\/upload\/|\/lo\/lo|FileDown/i.test(r.path)).length, 0);
    assert.equal(site.requests.length, 4);
  });
});
