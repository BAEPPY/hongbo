'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tempHome, makePhotos, mockAnthropic, ARTICLE } = require('./helpers');
const config = require('../lib/config');
const draft = require('../lib/draft');
const folders = require('../lib/folders');
const builtin = require('../lib/engine/prompt');

const root = tempHome();
const photoRoot = path.join(root, '홍보사진');
const dir = path.join(photoRoot, '2026-09-17 2학년 안전체험관 현장체험학습');

test('초안: 메모·폴더 이름으로 글을 만들고 draft.json 에 저장', async () => {
  await makePhotos(dir, 2);
  fs.writeFileSync(path.join(dir, '메모.txt'), '내용:\n- 지진·화재·태풍 체험\n- 심폐소생술 실습\n규모: 8개 학급 210명\n연구학교: 예\n');
  const cfg = config.save({ provider: 'anthropic', providers: { anthropic: { apiKey: 'sk-ant-test', model: 'claude-sonnet-5' } }, photoRoot });
  const mock = await mockAnthropic();
  try {
    const d = await draft.makeDraft(dir, cfg, { baseURL: mock.baseURL });
    assert.equal(d.title, '한라초 2학년, 안전체험관 현장체험학습 실시');
    assert.ok(d.body.startsWith('□ 한라초등학교(교장 오상남)는'));
    assert.equal(d.form.target, '2학년');
    assert.equal(folders.state(dir, 'draft').title, d.title);
    const req = mock.requests[0].json;
    assert.equal(req.model, 'claude-sonnet-5');
    assert.ok(req.system[0].text.startsWith(builtin.RULES));                 // 내장 규칙·예시 그대로
    const input = req.messages[0].content;
    assert.ok(input.includes('대상: 2학년') && input.includes('활동명: 안전체험관 현장체험학습') && input.includes('- 심폐소생술 실습'));
    assert.ok(input.includes('규모·시수·장소: 8개 학급 210명'));
    assert.ok(input.includes('[연구학교 참고자료]'));                          // 연구학교: 예
    assert.equal(folders.describe(dir).state, 'drafted');

    // 수정 요청은 입력에 덧붙고, 승인은 무효화된다
    folders.setState(dir, 'approved', { approvedAt: 'x' });
    await draft.makeDraft(dir, cfg, { baseURL: mock.baseURL, note: '소감 문장은 빼 주세요' });
    assert.ok(mock.requests[1].json.messages[0].content.includes('(수정 요청: 소감 문장은 빼 주세요)'));
    assert.equal(folders.state(dir, 'approved'), null);
  } finally { await mock.close(); }
});

test('초안 고치기와 사용자 규칙 파일', async () => {
  const d = draft.updateDraft(dir, { title: ' 고친 제목 ', body: '□ 고친 본문\r\n\r\n□ 둘째' });
  assert.equal(d.title, '고친 제목');
  assert.equal(d.body, '□ 고친 본문\n\n□ 둘째');
  const pdir = draft.ensurePromptFiles();
  assert.ok(fs.existsSync(path.join(pdir, 'rules.txt')) && fs.existsSync(path.join(pdir, 'research.txt')));
  fs.writeFileSync(path.join(pdir, 'rules.txt'), '내가 고친 규칙');
  const p = draft.promptFiles();
  assert.equal(p.rules, '내가 고친 규칙');
  assert.deepEqual(p.custom, ['rules', 'examples', 'research']);
  assert.equal(p.examples, builtin.EXAMPLES);
});

test('다른 학교 설정이면 규칙·예시의 학교명·교장이 바뀌고, 연구학교 자료는 직접 채웠을 때만 쓴다', async () => {
  const archive = require('../lib/archive');
  archive.save({ sysId: 'hallim-e', bbsId: '1', nttSn: '77', board: '학교소식', title: '한림초, 디지털 진로 체험의 날 운영', school: '한림초등학교', date: '2026-09-18', body: '□ 하나\n\n□ 둘\n\n□ 셋' });
  const cfg = Object.assign({}, config.load(), { school: { name: '한림초등학교', short: '한림초', principal: '홍길동', phone: '064-000-0000' } });
  fs.rmSync(path.join(config.home(), 'prompt'), { recursive: true, force: true });    // 사용자 규칙 파일 없음
  const p = draft.promptFiles();
  const form = draft.formFor(dir, cfg).form;                                            // 메모에 연구학교: 예
  const b = draft.buildPrompt(form, cfg, p);
  assert.equal(b.school.isHalla, false);
  assert.ok(b.system.startsWith('당신은 제주 한림초등학교의'));
  assert.ok(b.system.includes('"한림초등학교(교장 홍길동)"') && !b.system.includes('오상남') && !b.system.includes('한라초'));
  assert.ok(b.system.includes('─── 아래는 제주의 다른 학교들이 최근 학교 홈페이지에 올린 글입니다. 주제와 표현만 참고하고, 학교명·인물·사실은 절대 옮기지 마십시오 ───'));
  assert.ok(!b.system.includes('교육청 학교소식에 올린'));
  assert.ok(b.system.includes('제목: 한림초, 디지털 진로 체험의 날 운영'));
  assert.ok(!b.input.includes('I-E.U.M') && !b.input.includes('[연구학교 참고자료]'));       // 한라초 전용 자료는 안 붙음
  assert.equal(b.warnings.length, 1);
  assert.match(b.warnings[0], /한라초 전용/);

  fs.mkdirSync(path.join(config.home(), 'prompt'), { recursive: true });
  fs.writeFileSync(path.join(config.home(), 'prompt', 'research.txt'), '[연구 주제] 한림초 독서교육 연구학교');
  const b2 = draft.buildPrompt(form, cfg, draft.promptFiles());
  assert.ok(b2.input.includes('연구학교·특색교육 글:') && b2.input.endsWith('[연구학교 참고자료]\n[연구 주제] 한림초 독서교육 연구학교'));
  assert.equal(b2.warnings.length, 0);

  const halla = draft.buildPrompt(form, config.load(), draft.promptFiles());
  assert.ok(halla.system.startsWith('당신은 제주 한라초등학교') && halla.input.includes('[연구학교 참고자료]'));
  const off = draft.buildPrompt(form, Object.assign({}, config.load(), { draft: { recentExamples: 0 } }), draft.promptFiles());
  assert.ok(!off.system.includes('아래는 제주의 다른 학교들이') && !off.system.includes('아래는 우리 학교가'));
  fs.rmSync(path.join(config.home(), 'prompt'), { recursive: true, force: true });
});

test('참고 예시: 우리 학교의 최근 홍보글을 먼저, 모자라면 다른 학교 글로 채운다', () => {
  const archive = require('../lib/archive');
  const body = '한라초등학교(교장 오상남)는 체험을 실시했다.\n\n□ 학생들은 즐겁게 참여했다.\n\n□ 앞으로도 이어 갈 계획이다.';
  const notice = (nttSn, title, date) => archive.save({ sysId: 'halla-e', bbsId: '114347', nttSn, school: '한라초등학교', board: '공지사항', title, date, body });
  const news = (nttSn, title, date) => archive.save({ sysId: 'halla-e', bbsId: '114350', nttSn, school: '한라초등학교', board: '학교소식', title, date });
  notice('11', '한라초 3학년, 감귤 따기 체험 실시', '2026-11-28'); news('21', '한라초 3학년, 감귤 따기 체험 실시', '2026-11-28');
  notice('12', '한라초 4학년, 생존수영교육 실시', '2026-11-26'); news('22', '한라초 4학년,  생존수영교육 실시', '2026-11-26');
  notice('13', '2027학년도 취학 등록 공고', '2026-11-30');                                  // 학교소식에 없는 일반 공지 → 예시가 아님
  notice('14', '한라초 5학년, 진로 캠프 운영', '2026-11-20'); news('24', '한라초 5학년, 진로 캠프 운영', '2026-11-20');
  archive.save({ sysId: 'gosan-e', bbsId: '115449', nttSn: '31', school: '고산초등학교', board: '공지사항', title: '고산초, 바다 생태 탐방', date: '2026-11-30', body: '□ 가\n\n□ 나\n\n□ 다' });
  archive.save({ sysId: 'gosan-e', bbsId: '115449', nttSn: '32', school: '고산초등학교', board: '공지사항', title: '고산초, 마을 걷기', date: '2026-11-10', body: '□ 가\n\n□ 나\n\n□ 다' });
  const base = config.load();
  const school = draft.schoolProfile(base);

  const b = draft.recentExamplesBlock(Object.assign({}, base, { draft: { recentExamples: 3, ownExamples: 2 } }), school);
  assert.ok(b.includes('─── 아래는 우리 학교가 최근 학교 홈페이지에 올린 글입니다. 문체와 형식은 이 글들을 따르되, 날짜·인물·사실은 이번 메모의 것만 쓰십시오 ───'));
  assert.ok(b.includes('제목: 한라초 3학년, 감귤 따기 체험 실시') && b.includes('제목: 한라초 4학년, 생존수영교육 실시'));
  assert.ok(!b.includes('진로 캠프'));                                                       // 우리 글은 2편까지
  assert.ok(!b.includes('취학 등록 공고'));
  assert.ok(b.includes('제목: 고산초, 바다 생태 탐방') && !b.includes('마을 걷기') && !b.includes('한림초'));   // 다른 학교는 남은 1편, 최신 것
  assert.ok(b.indexOf('아래는 우리 학교가') < b.indexOf('아래는 제주의 다른 학교들이'));
  assert.equal((b.match(/^제목: /gm) || []).length, 3);

  // 우리 글 몫(8)보다 우리 글이 적으면 다른 학교 글로 채우고, 다른 학교 글이 모자라면 우리 글로 채운다
  const many = draft.recentExamplesBlock(Object.assign({}, base, { draft: { recentExamples: 12, ownExamples: 8 } }), school);
  assert.equal((many.match(/^제목: /gm) || []).length, 6);                                   // 우리 3 + 다른 학교 3
  const ownOnly = draft.recentExamplesBlock(Object.assign({}, base, { draft: { recentExamples: 3, ownExamples: 0 } }), school);
  assert.ok(!ownOnly.includes('아래는 우리 학교가') && (ownOnly.match(/^제목: /gm) || []).length === 3);
  assert.equal(draft.recentExamplesBlock(Object.assign({}, base, { draft: { recentExamples: 0, ownExamples: 8 } }), school), '');
});

test('참고 예시: 비슷한 글을 먼저, 많이 — 같은 행사의 지난 글 → 같은 주제의 글 → 최근 글', () => {
  const archive = require('../lib/archive');
  const body = '한라초등학교(교장 오상남)는 교육을 실시했다.\n\n□ 학생들은 즐겁게 참여했다.\n\n□ 앞으로도 이어 갈 계획이다.';
  const both = (n, title, date) => {
    archive.save({ sysId: 'halla-e', bbsId: '114347', nttSn: '5' + n, school: '한라초등학교', board: '공지사항', title, date, body });
    archive.save({ sysId: 'halla-e', bbsId: '114350', nttSn: '6' + n, school: '한라초등학교', board: '학교소식', title, date });
  };
  both(1, '한라초 5학년, 독도 사랑 골든벨 개최', '2025-10-24');                 // 1년 전의 같은 행사
  both(2, '한라초 6학년, 독도사랑 골든벨 대회 운영', '2024-10-25');             // 띄어쓰기·낱말이 조금 다른 같은 행사
  both(3, '한라초 6학년, 금연 캠페인 실시', '2025-05-30');                      // 흡연예방과 같은 주제(건강)
  archive.save({ sysId: 'gosan-e', bbsId: '115449', nttSn: '41', school: '고산초등학교', board: '공지사항', title: '고산초, 독도 사랑 골든벨 운영', date: '2025-10-20', body: '□ 가\n\n□ 나\n\n□ 다' });
  const base = config.load();
  const school = draft.schoolProfile(base);
  const cfg = Object.assign({}, base, { draft: { recentExamples: 4, ownExamples: 3 } });
  const titles = block => (block.match(/^제목: .*$/gm) || []).map(t => t.slice(4));

  // 활동을 모르면 최근 글 순서 (앞 시험에서 넣은 2026-11 글들)
  assert.deepEqual(titles(draft.recentExamplesBlock(cfg, school)), ['한라초 3학년, 감귤 따기 체험 실시', '한라초 4학년, 생존수영교육 실시', '한라초 5학년, 진로 캠프 운영', '고산초, 바다 생태 탐방']);
  // 같은 행사의 지난 글이 우리 글 자리를 먼저 채우고, 다른 학교 글도 같은 행사가 먼저다
  assert.deepEqual(titles(draft.recentExamplesBlock(cfg, school, { activity: '독도 사랑 골든벨', target: '5학년' })),
    ['한라초 5학년, 독도 사랑 골든벨 개최', '한라초 6학년, 독도사랑 골든벨 대회 운영', '한라초 3학년, 감귤 따기 체험 실시', '고산초, 독도 사랑 골든벨 운영']);
  // 같은 행사가 없으면 같은 주제의 글이 먼저다
  assert.deepEqual(titles(draft.recentExamplesBlock(cfg, school, { activity: '흡연예방교육', target: '6학년' })).slice(0, 2),
    ['한라초 6학년, 금연 캠페인 실시', '한라초 3학년, 감귤 따기 체험 실시']);
  // 학년만 같은 글은 비슷한 글이 아니다
  assert.deepEqual(titles(draft.recentExamplesBlock(cfg, school, { activity: '코딩 교실', target: '5학년' })).slice(0, 3),
    ['한라초 3학년, 감귤 따기 체험 실시', '한라초 4학년, 생존수영교육 실시', '한라초 5학년, 진로 캠프 운영']);
  // 비슷한 글이 우리 글 자리보다 많으면 그 자리를 모두 비슷한 글로 채운다
  both(4, '한라초 4학년, 독도 사랑 골든벨 실시', '2023-10-27');
  both(5, '한라초, 독도사랑 골든벨 열어', '2022-10-28');
  assert.deepEqual(titles(draft.recentExamplesBlock(cfg, school, { activity: '독도 사랑 골든벨' })).slice(0, 3),
    ['한라초 5학년, 독도 사랑 골든벨 개최', '한라초 6학년, 독도사랑 골든벨 대회 운영', '한라초 4학년, 독도 사랑 골든벨 실시']);
  // buildPrompt 가 활동을 넘겨준다
  const built = draft.buildPrompt({ activity: '독도 사랑 골든벨', target: '5학년', detail: 'x' }, cfg, draft.promptFiles());
  assert.ok(built.system.includes('제목: 한라초 5학년, 독도 사랑 골든벨 개최'));
});

test('메모가 부족하면 무엇을 적을지 알려 주고, 키가 없으면 안내한다', async () => {
  const bare = path.join(photoRoot, '사진만'); await makePhotos(bare, 1);
  const cfg = config.load();
  await assert.rejects(draft.makeDraft(bare, cfg, {}), /메모에 대상·내용이\(가\) 없어 글을 만들 수 없습니다. 폴더에 메모.txt 를 만들어 "대상: …", "내용: …"/);
  await assert.rejects(draft.makeDraft(dir, Object.assign({}, cfg, { providers: {} }), {}), /anthropic API 키가 없습니다/);
});
