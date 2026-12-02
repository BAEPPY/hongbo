'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tempHome } = require('./helpers');
tempHome('hongbo-arc-');
const archive = require('../lib/archive');

const N = (nttSn, title, date, extra) => Object.assign({ sysId: 'halla-e', bbsId: '114347', nttSn, school: '한라초등학교', board: '공지사항', title, date }, extra || {});

test('보관함: 저장·조회', () => {
  // 예전 판의 보관함이 있어도 건드리지 않는다
  fs.mkdirSync(path.join(archive.root(), 'jje', '2026-09'), { recursive: true });
  fs.writeFileSync(path.join(archive.root(), 'index.json'), '{"posts":{"1":{"dataSid":"1"}}}');
  fs.writeFileSync(path.join(archive.root(), 'jje', '2026-09', '1.json'), '{}');

  assert.equal(archive.keyOf({ sysId: 'halla-e', bbsId: '114347', nttSn: '40782343' }), 'halla-e/114347/40782343');
  const rec = archive.save(N('40782343', '한라초 2학년, 세계 음악 여행 운영', '2026-11-25', { body: '첫 문단\n\n□ 둘째\n\n□ 셋째', paragraphs: ['첫 문단', '□ 둘째', '□ 셋째'], bodyImages: 1, files: [{ name: 'a.jpg' }] }));
  assert.equal(rec.key, 'halla-e/114347/40782343');
  archive.save(N('40784686', '2027학년도 취학 등록 공고', '2026-11-30'));
  archive.save(N('40672184', '2026학년도 학사력', '2026-03-06', { pinned: true }));
  archive.save({ sysId: 'halla-e', bbsId: '114350', nttSn: '40782345', school: '한라초등학교', board: '학교소식', title: '한라초 2학년, 세계 음악 여행 운영', date: '2026-11-25' });
  archive.save({ sysId: 'gosan-e', bbsId: '115449', nttSn: '5', school: '고산초등학교', board: '공지사항', title: '고산초, 진로 체험의 날 운영', date: '2026-11-20', body: '□ 하나\n\n□ 둘\n\n○ 관련사진 4매. 끝.' });

  assert.equal(archive.has('halla-e/114347/40782343'), true);
  assert.equal(archive.has('halla-e/114347/1'), false);
  assert.equal(archive.get('halla-e/114347/40782343').body, '첫 문단\n\n□ 둘째\n\n□ 셋째');
  assert.equal(archive.get('nope'), null);
  assert.ok(fs.existsSync(path.join(archive.root(), 'school', 'halla-e', '114347', '2026-11', '40782343.json')));
  assert.ok(fs.existsSync(path.join(archive.root(), 'school-index.json')));

  assert.deepEqual(archive.list({}).map(e => e.nttSn), ['40784686', '40782345', '40782343', '5', '40672184']);          // 날짜 내림차순, 같으면 글번호 내림차순
  assert.deepEqual(archive.list({ sysId: 'halla-e', bbsId: '114347' }).map(e => e.nttSn), ['40784686', '40782343', '40672184']);
  assert.deepEqual(archive.list({ sysId: 'halla-e', bbsId: '114347', hasBody: true }).map(e => e.nttSn), ['40782343']);
  assert.deepEqual(archive.list({ sysId: 'halla-e', bbsId: '114347', pinned: false }).map(e => e.nttSn), ['40784686', '40782343']);
  assert.deepEqual(archive.list({ notSysId: 'halla-e' }).map(e => e.key), ['gosan-e/115449/5']);
  assert.deepEqual(archive.list({ school: '고산초' }).map(e => e.nttSn), ['5']);
  assert.deepEqual(archive.list({ since: '2026-11-26' }).map(e => e.nttSn), ['40784686']);
  assert.deepEqual(archive.list({ topic: '진로' }).map(e => e.nttSn), ['5']);
  assert.equal(archive.list({ limit: 2 }).length, 2);
  const e = archive.list({ sysId: 'halla-e', bbsId: '114347', hasBody: true })[0];
  assert.deepEqual(Object.keys(e).sort(), ['bbsId', 'board', 'date', 'file', 'hasBody', 'key', 'nttSn', 'pinned', 'school', 'sysId', 'title', 'topics']);

  // 예전 자료는 그대로
  assert.equal(fs.readFileSync(path.join(archive.root(), 'index.json'), 'utf8'), '{"posts":{"1":{"dataSid":"1"}}}');
  assert.ok(fs.existsSync(path.join(archive.root(), 'jje', '2026-09', '1.json')));
});

test('본문이 있는 글을 본문 없는 글로 덮지 않는다', () => {
  archive.save(N('40782343', '한라초 2학년, 세계 음악 여행 운영(수정)', '2026-11-25'));
  const p = archive.get('halla-e/114347/40782343');
  assert.equal(p.title, '한라초 2학년, 세계 음악 여행 운영(수정)');
  assert.equal(p.body, '첫 문단\n\n□ 둘째\n\n□ 셋째');
  assert.equal(archive.list({ sysId: 'halla-e', bbsId: '114347', hasBody: true }).length, 1);
});

test('게시판 본문 읽기 상태', () => {
  assert.equal(archive.boardAccess('halla-e/114350'), undefined);
  archive.setBoardAccess('halla-e/114350', 'denied');
  archive.setBoardAccess('halla-e/114347', 'ok');
  assert.equal(archive.boardAccess('halla-e/114350'), 'denied');
  assert.equal(archive.boardAccess('halla-e/114347'), 'ok');
  assert.equal(archive.list({}).length, 5);                                   // 목록은 그대로
});

test('통계와 예시 내보내기', () => {
  const st = archive.stats({});
  assert.equal(st.total, 5); assert.equal(st.schools, 2);
  assert.equal(st.bySchool[0].name, '한라초등학교');
  assert.deepEqual(archive.schools().map(s => s.school), ['한라초등학교', '고산초등학교']);
  const ex = archive.exportExamples({ max: 5, minParagraphs: 2 });
  assert.ok(ex.startsWith('─── 한라초등학교 · 2026-11-25'));
  assert.ok(ex.includes('제목: 한라초 2학년, 세계 음악 여행 운영(수정)\n첫 문단\n\n□ 둘째\n\n□ 셋째'));
  assert.ok(ex.includes('─── 고산초등학교 · 2026-11-20 · 진로'));
  assert.ok(!ex.includes('관련사진'));
  assert.deepEqual(archive.topicsOf('한라초 4학년, 생존수영교육 실시'), ['체육·스포츠']);
});

test('목록 파일은 임시 파일에 쓴 뒤 바꿔치기한다 (쓰다 꺼져도 깨지지 않게)', () => {
  const dir = archive.root();
  archive.save(N('7', '가', '2026-12-01'));
  assert.deepEqual(fs.readdirSync(dir).filter(f => /school-index.*tmp/.test(f)), []);
  JSON.parse(fs.readFileSync(path.join(dir, 'school-index.json'), 'utf8'));
  // 목록 파일이 깨져 있으면 빈 목록으로 시작한다 (프로그램이 죽지 않는다)
  fs.writeFileSync(path.join(dir, 'school-index.json'), '{"posts":');
  assert.deepEqual(archive.list({}), []);
  assert.equal(archive.has('halla-e/114347/7'), false);
});
