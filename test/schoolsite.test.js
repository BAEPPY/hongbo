'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ss = require('../lib/schoolsite');
const http = require('../lib/http');
const fx = n => fs.readFileSync(path.join(__dirname, 'fixtures', 'site', n), 'utf8');

test('사진 목록형', () => {
  const r = ss.parseList(fx('news-list.html'));
  assert.equal(r.kind, 'photo');
  assert.equal(r.total, 773);
  assert.equal(r.items.length, 9);
  assert.deepEqual(r.items[0], { nttSn: '40782345', title: "한라초 2학년, '함께 어울려요! 세계 음악 여행(네덜란드)' 운영", date: '2026-11-25', pinned: false, photoDesc: r.items[0].photoDesc });
  assert.equal(r.items[7].photoDesc, '장애인식개선교육 사진');
  assert.equal(ss.parseList(fx('news-list-p2.html')).items[0].nttSn, '40778267');
});

test('표 목록형: 고정 글과 보통 글', () => {
  const r = ss.parseList(fx('notice-list.html'));
  assert.equal(r.kind, 'table');
  assert.equal(r.total, 2309);
  assert.equal(r.items.length, 18);
  assert.equal(r.items.filter(i => i.pinned).length, 8);
  const first = r.items.find(i => !i.pinned);
  assert.deepEqual([first.nttSn, first.title, first.date], ['40784686', '2027학년도 취학 등록 공고', '2026-11-30']);
  assert.ok(r.items.some(i => i.nttSn === '40782343' && i.date === '2026-11-25' && !i.pinned));
  assert.equal(r.items[0].title, '2026학년도 학사력(노동절변경)');
  assert.equal(r.items[0].date, '2026-03-06');
});

test('모르는 구조', () => {
  assert.deepEqual(ss.parseList('<html><body><p>x</p></body></html>'), { kind: 'unknown', total: null, items: [] });
  assert.deepEqual(ss.parseList(''), { kind: 'unknown', total: null, items: [] });
});

test('글이 하나도 없는 목록도 구조는 안다', () => {
  assert.deepEqual(ss.parseList('<div class="photo_list"><ul></ul></div>'), { kind: 'photo', total: null, items: [] });
  assert.equal(ss.parseList('<table><thead><tr><th>번호</th><th>제목</th></tr></thead><tbody><tr><td colspan="5">등록된 게시물이 없습니다.</td></tr></tbody></table>').kind, 'table');
});

test('글 보기', () => {
  const v = ss.parseView(fx('notice-view.html'));
  assert.equal(v.denied, false);
  assert.equal(v.title, "한라초 2학년, '함께 어울려요! 세계 음악 여행(네덜란드)' 운영");
  assert.deepEqual([v.author, v.date, v.views, v.bodyImages], ['익명', '2026-11-25', 106, 1]);
  assert.equal(v.paragraphs.length, 4);
  assert.ok(v.paragraphs[0].startsWith('한라초등학교(교장 오상남)는 11월 16일부터 24일까지'));
  assert.ok(v.paragraphs[1].startsWith('□ 인사말부터') && v.paragraphs[1].includes('\n총 2회차로'));
  assert.ok(v.paragraphs[3].startsWith('□ 한라초등학교는 앞으로도'));
  assert.equal(v.body, v.paragraphs.join('\n\n'));
  assert.ok(!/ /.test(v.body));
  assert.deepEqual(v.files.map(f => f.name), ['20261117_092804 (1).jpg', '20261117_093556.jpg', 'temp_1795561167815.2055935005.jpeg']);
});

test('열람권한 페이지', () => {
  assert.deepEqual(ss.parseView(fx('view-denied.html')), { denied: true, reason: '게시글 열람권한이 없습니다.' });
});

test('열람권한이 아닌 안내(지워진 글 등)는 "없는 글"이지 게시판이 막힌 것이 아니다', () => {
  assert.deepEqual(ss.parseView("<html><head><script>alert('삭제된 게시글입니다.');history.back();</script></head></html>"), { denied: false, missing: true, reason: '삭제된 게시글입니다.' });
  assert.deepEqual(ss.parseView("<script>alert('게시물이 존재하지않습니다.');</script>"), { denied: false, missing: true, reason: '게시물이 존재하지않습니다.' });
  assert.deepEqual(ss.parseView("<script>alert('로그인 후 이용하실 수 있습니다.');</script>"), { denied: true, reason: '로그인 후 이용하실 수 있습니다.' });
});

test('글 보기 구조가 아니고 안내도 없으면 읽지 못한 것으로 본다 (막힌 것으로 보지 않는다)', () => {
  assert.deepEqual(ss.parseView('<html><body><p>점검 중</p></body></html>'), { denied: false, unreadable: true, reason: '글 보기 화면을 읽지 못했습니다.' });
  assert.deepEqual(ss.parseView(''), { denied: false, unreadable: true, reason: '글 보기 화면을 읽지 못했습니다.' });
});

test('게시판 메뉴: 묶음 이름 다음에 나오는 것이 게시판 이름이다', () => {
  const h = ss.parseBoards(fx('halla-menu.html'), 'halla-e');
  assert.deepEqual(h.find(b => b.name === '공지사항'), { name: '공지사항', mi: '104427', bbsId: '114347', group: '알림마당' });
  assert.deepEqual(h.find(b => b.name === '학교소식'), { name: '학교소식', mi: '104437', bbsId: '114350', group: '' });
  assert.deepEqual(h.filter(b => b.name === '공지사항').map(b => b.group), ['알림마당', '영재학급', '돌봄교실']);
  assert.equal(h.find(b => b.bbsId === '128972').mi, '104510');                 // 게시판 이름이 붙은 링크의 mi 를 쓴다
  const g = ss.parseBoards(fx('other-main.html'), 'gosan-e');
  assert.equal(new Set(g.map(b => b.bbsId)).size, g.length);
  assert.deepEqual(g.find(b => b.bbsId === '115452'), { name: '학교행사', mi: '103536', bbsId: '115452', group: '' });   // "행사사진 더보기"는 이름으로 치지 않는다
  assert.deepEqual(g.find(b => b.bbsId === '115449'), { name: '공지사항', mi: '103525', bbsId: '115449', group: '교육소식' });
  assert.ok(!g.some(b => /더보기$/.test(b.name)));
  assert.deepEqual(ss.suggestBoards(g).map(b => b.name), ['공지사항', '학교행사', '알림판']);
  assert.deepEqual(ss.parseBoards(fx('halla-menu.html'), 'gosan-e'), []);       // 다른 학교의 링크는 세지 않는다
  assert.deepEqual(ss.parseBoards('<a href="/x-e/na/ntt/selectNttList.do?mi=1&bbsId=2">사진 더보기</a>', 'x-e'), [{ name: '사진', mi: '1', bbsId: '2', group: '' }]);
});

test('주소', () => {
  delete process.env.HONGBO_SITE_BASE;
  const b = { sysId: 'halla-e', mi: '104437', bbsId: '114350' };
  assert.equal(ss.listUrl(b), 'https://school.jje.go.kr/halla-e/na/ntt/selectNttList.do?mi=104437&bbsId=114350');
  assert.equal(ss.listUrl(b, 1), ss.listUrl(b));
  assert.ok(ss.listUrl(b, 2).endsWith('&currPage=2'));
  assert.ok(ss.viewUrl(b, '7').endsWith('/halla-e/na/ntt/selectNttInfo.do?mi=104437&bbsId=114350&nttSn=7'));
  http.assertAllowed(ss.listUrl(b, 2));
  http.assertAllowed(ss.viewUrl(b, '7'));
});

test('목록의 작은 사진 주소는 허용 주소가 아니다', () => {
  delete process.env.HONGBO_SITE_BASE;
  assert.throws(() => http.assertAllowed('https://school.jje.go.kr/halla-e/common/nttImgThumbFileDownload.do?fileKey=x'), /허용되지 않은 주소/);
});
