'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { makePhotos } = require('./helpers');
const { startFakeSite } = require('./fake-site');
const config = require('../lib/config');
const archive = require('../lib/archive');
const ss = require('../lib/schoolsite');
const scan = require('../lib/scan');

const NOW = new Date('2026-12-01T08:00:00+09:00').getTime();
const realNow = Date.now;
let site;

/** 시험마다 빈 홈과 새 가짜 사이트 */
async function fresh(siteOpts, patch) {
  if (site) await site.close();
  site = await startFakeSite(siteOpts || {});
  process.env.HONGBO_SITE_BASE = site.base;
  process.env.HONGBO_HOME = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hongbo-scan-')), 'home');
  return config.save(Object.assign({ collect: { delayMs: 0 } }, patch || {}));
}
const count = (method, re) => site.requests.filter(r => r.method === method && re.test(r.path + r.query)).length;

test.beforeEach(() => { Date.now = () => NOW; });
test.afterEach(() => { Date.now = realNow; });
test.after(async () => { if (site) await site.close(); delete process.env.HONGBO_SITE_BASE; });

test('처음 수집: 학교소식은 목록만, 공지사항은 본문까지', async () => {
  const cfg = await fresh();
  const r = await scan.runScan(cfg, { only: 'own' });
  assert.equal(r.own.school, '한라초등학교');
  assert.equal(r.own.news.newPosts.length, 18);            // 1쪽 9 + 2쪽 9, 3쪽은 빈 쪽
  assert.equal(r.own.news.bodies, 0); assert.equal(r.own.news.bodyAccess, 'none');
  assert.equal(r.own.notice.newPosts.length, 18);          // 고정 8 + 보통 10
  assert.equal(r.own.notice.bodies, 18); assert.equal(r.own.notice.bodyAccess, 'ok');             // 한도 20건 안쪽
  const post = archive.get('halla-e/114347/40782343');
  assert.ok(post.body.startsWith('한라초등학교(교장 오상남)는'));
  assert.equal(post.board, '공지사항'); assert.equal(post.school, '한라초등학교');
  assert.ok(post.url.endsWith('selectNttInfo.do?mi=104427&bbsId=114347&nttSn=40782343'));
  assert.equal(archive.get('halla-e/114350/40782345').board, '학교소식');
  assert.equal(count('POST', /114350/), 0);                // 학교소식 본문은 요청조차 안 함
  assert.equal(count('GET', /bbsId=114350/), 3);
  assert.equal(count('GET', /bbsId=114347/), 2);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.follow, []);
  assert.equal(r.archive.total, 36);
  assert.equal(r.lastScanAt, null);
  assert.equal(archive.readIndex().lastScanAt, r.scannedAt);
  assert.equal(site.requests.filter(q => /nttFile|\/upload\/|\/lo\/lo|FileDown/i.test(q.path)).length, 0);
});

test('두 번째 수집: 새 글이 없으면 1쪽만 읽고 끝', async () => {
  const cfg = await fresh();
  const first = await scan.runScan(cfg, { only: 'own' });
  const before = site.requests.length;
  const r = await scan.runScan(cfg, { only: 'own' });
  assert.equal(r.own.news.newPosts.length, 0);
  assert.equal(r.own.notice.newPosts.length, 0);
  assert.equal(site.requests.length - before, 2);          // 게시판마다 목록 1쪽
  assert.equal(r.lastScanAt, first.scannedAt);
});

test('본문 한도가 모자라면 고정 글보다 최근 글의 본문을 먼저 읽는다', async () => {
  const cfg = await fresh({}, { collect: { delayMs: 0, maxBodies: 4 } });
  const r = await scan.runScan(cfg, { only: 'own' });
  assert.equal(r.own.notice.bodies, 4);
  const withBody = archive.list({ sysId: 'halla-e', bbsId: '114347', hasBody: true, limit: 100 });
  assert.equal(withBody.length, 4);
  assert.ok(withBody.every(e => !e.pinned));
  assert.equal(withBody[0].nttSn, '40784686');             // 가장 최근 글
});

test('대조: 학교소식에만 있는 글을 알려 준다 (공지사항을 읽은 기간 안에서만)', async () => {
  const cfg = await fresh();
  const all = await scan.runScan(cfg, { only: 'own' });
  assert.deepEqual(all.own.missingOnNotice, []);           // 공지사항 1쪽이 닿는 날짜(11-20) 뒤의 학교소식 5건은 모두 공지사항에도 있다

  const cfg2 = await fresh();
  const fetchList = async (board, page, o) => {
    const r = await ss.fetchList(board, page, o);
    if (board.bbsId === '114347') r.items = r.items.filter(i => !/환경놀이판/.test(i.title));
    return r;
  };
  const r = await scan.runScan(cfg2, { only: 'own', fetchers: { fetchList } });
  assert.deepEqual(r.own.missingOnNotice.map(m => [m.title, m.date]), [['한라초 2학년, 환경놀이판 만들며 배우는 지속가능한 내일', '2026-11-24']]);
});

test('제목이 비슷하지만 다른 글은 같은 글로 치지 않는다', () => {
  assert.equal(scan.sameTitle('한라초등학교 축구부, 교육장배 학교스포츠클럽리그 축구대회 우승', '한라초등학교 축구부, 제19회 전국학교스포츠클럽 축구대회 우승 쾌거!'), false);
  assert.equal(scan.sameTitle("한라초 2학년, '함께 어울려요! 세계 음악 여행(네덜란드)' 운영", '한라초 2학년, 함께 어울려요 세계 음악여행 (네덜란드) 운영'), true);
  assert.equal(scan.sameTitle('', ''), false);
});

test('본문이 열람권한 없음이면 기억하고 다시 시도하지 않는다', async () => {
  const cfg = await fresh();
  const target = { sysId: 'halla-e', name: '한라초등학교', boards: [{ name: '학교소식', mi: '104437', bbsId: '114350' }] };
  const r = await scan.readSchoolOnce(cfg, target);
  assert.equal(r.boards[0].name, '학교소식');
  assert.equal(r.boards[0].newPosts.length, 9);            // 다른 학교는 1쪽만
  assert.equal(r.boards[0].bodies, 0);
  assert.equal(r.boards[0].bodyAccess, 'denied');
  assert.equal(count('POST', /114350/), 1);                // 한 번 거절당하면 그 게시판의 나머지 본문은 그만둔다
  assert.equal(archive.boardAccess('halla-e/114350'), 'denied');

  const idx = archive.readIndex(); delete idx.posts['halla-e/114350/40782345']; archive.writeIndex(idx);   // 새 글이 생긴 것처럼
  const r2 = await scan.readSchoolOnce(cfg, target);
  assert.equal(r2.boards[0].newPosts.length, 1);
  assert.equal(count('POST', /114350/), 1);                // 다시 시도하지 않음
});

test('한 게시판이 503 이어도 나머지는 수집하고 오류를 적는다', async () => {
  const cfg = await fresh({ fail: { path: /selectNttList.*bbsId=114350/, status: 503 } });
  const r = await scan.runScan(cfg, { only: 'own' });
  assert.match(r.own.news.error, /학교 홈페이지 응답 503/);
  assert.equal(r.own.news.newPosts.length, 0);
  assert.equal(r.own.notice.newPosts.length, 18);
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0], /^한라초등학교 학교소식: /);
  assert.ok(scan.formatDigest(r, cfg).includes('확인 못 한 것: 한라초등학교 학교소식: 학교 홈페이지 응답 503'));
});

test('구조를 모르는 게시판', async () => {
  const cfg = await fresh();
  const fetchList = async (board, page, o) => board.bbsId === '114350' ? { kind: 'unknown', total: null, items: [] } : ss.fetchList(board, page, o);
  const r = await scan.runScan(cfg, { only: 'own', fetchers: { fetchList } });
  assert.equal(r.own.news.error, '이 게시판은 읽지 못했습니다');
  assert.equal(r.own.notice.error, null);
});

test('본문 한 건이 실패해도 그 글은 제목만 보관하고 다음 글로 간다', async () => {
  const cfg = await fresh();
  const fetchView = async (board, nttSn, o) => { if (nttSn === '40782343') throw new Error('연결 끊김'); return ss.fetchView(board, nttSn, o); };
  const r = await scan.runScan(cfg, { only: 'own', fetchers: { fetchView } });
  assert.equal(r.own.notice.newPosts.length, 18);
  assert.equal(r.own.notice.bodies, 17);
  assert.match(r.own.notice.error, /본문 읽기 실패\(1건\): 연결 끊김/);
  assert.equal(archive.get('halla-e/114347/40782343').body, undefined);
});

test('본문이 비어 있는 글(첨부만 있는 공지)은 본문 수에 세지 않는다', async () => {
  const cfg = await fresh({}, { collect: { delayMs: 0, maxBodies: 12 } });
  const fetchView = async (board, nttSn, o) => {
    const v = await ss.fetchView(board, nttSn, o);
    return nttSn === '40784686' ? Object.assign(v, { body: '', paragraphs: [] }) : v;
  };
  const r = await scan.runScan(cfg, { only: 'own', fetchers: { fetchView } });
  assert.equal(count('POST', /114347/), 12);               // 한도는 요청 수로 센다
  assert.equal(r.own.notice.bodies, 11);
  assert.equal(archive.list({ sysId: 'halla-e', bbsId: '114347', hasBody: true, limit: 100 }).length, 11);
  assert.deepEqual(archive.get('halla-e/114347/40784686').files.map(f => f.name).length, 3);   // 첨부 이름은 남긴다
});

test('고른 다른 학교: 1쪽만, 본문은 5건까지. only: own 이면 읽지 않는다', async () => {
  const follow = [{ sysId: 'gosan-e', name: '고산초등학교', boards: [{ name: '공지사항', mi: '103525', bbsId: '115449' }] }];
  const cfg = await fresh({}, { follow });
  const own = await scan.runScan(cfg, { only: 'own' });
  assert.deepEqual(own.follow, []);
  const r = await scan.runScan(cfg, {});
  assert.equal(r.follow.length, 1);
  assert.deepEqual([r.follow[0].sysId, r.follow[0].name, r.follow[0].boards[0].name], ['gosan-e', '고산초등학교', '공지사항']);
  assert.equal(r.follow[0].boards[0].newPosts.length, 18);
  assert.equal(r.follow[0].boards[0].bodies, 5);
  assert.equal(count('GET', /gosan-e.*bbsId=115449/), 1);
  assert.equal(archive.list({ notSysId: 'halla-e', hasBody: true, limit: 100 }).length, 5);
  assert.equal(archive.get('gosan-e/115449/40784686').school, '고산초등학교');
});

test('과거 글 더 읽기: 보관한 쪽 다음부터 3쪽', async () => {
  const cfg = await fresh();
  await scan.runScan(cfg, { only: 'own', maxPages: 1 });
  assert.equal(archive.list({ sysId: 'halla-e', bbsId: '114350', limit: 100 }).length, 9);
  const before = site.requests.length;
  const more = await scan.readMore(cfg, 'news');
  assert.equal(more.newPosts.length, 9);
  assert.deepEqual(site.requests.slice(before).map(q => q.query), ['?mi=104437&bbsId=114350&currPage=2', '?mi=104437&bbsId=114350&currPage=3']);   // 3쪽이 비어 있어 거기서 멈춤
  await assert.rejects(scan.readMore(cfg, 'x'), /모르는 게시판/);
});

test('요약문', async () => {
  const dir = path.join(os.tmpdir(), 'hongbo-scan-photos-' + process.pid, '2026-11-28 3학년 감귤 따기 체험');
  await makePhotos(dir, 2);
  const cfg = await fresh({}, { photoRoot: path.dirname(dir), follow: [{ sysId: 'gosan-e', name: '고산초등학교', boards: [{ name: '공지사항', mi: '103525', bbsId: '115449' }] }] });
  const fetchList = async (board, page, o) => {
    const r = await ss.fetchList(board, page, o);
    if (board.sysId === 'halla-e' && board.bbsId === '114347') r.items = r.items.filter(i => !/환경놀이판/.test(i.title));
    return r;
  };
  const r = await scan.runScan(cfg, { fetchers: { fetchList } });
  assert.equal(r.activities[0].state, 'new');
  const text = scan.formatDigest(r, cfg);
  const lines = text.split('\n');
  assert.equal(lines[0], '[학교 홈페이지 수집 · 12월 1일(화)]');
  assert.ok(text.includes('한라초: 학교소식 새 글 18건 · 공지사항 새 글 17건(본문 17건)'), text);
  assert.ok(text.includes('공지사항에 아직 없는 학교소식 1건:\n  - 11/24(화) 한라초 2학년, 환경놀이판 만들며 배우는 지속가능한 내일'), text);
  assert.ok(text.includes('고른 학교: 고산초 공지사항 18건'), text);
  assert.ok(text.includes('사진 폴더의 새 활동: 「2026-11-28 3학년 감귤 따기 체험」(사진 2장, 메모 없음)'), text);
  assert.ok(!text.includes('교육청'));
  const quiet = scan.formatDigest(await scan.runScan(cfg, { only: 'own', fetchers: { fetchList } }), cfg);
  assert.ok(quiet.includes('한라초: 지난 수집 뒤 새 글 없음'), quiet);
});
