'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { tempHome, makePhotos, mockAnthropic } = require('./helpers');

const root = tempHome();
const photoRoot = path.join(root, '홍보사진');
const dir = path.join(photoRoot, '2026-09-17 2학년 안전체험관 현장체험학습');
const BIN = path.join(__dirname, '..', 'bin', 'hongbo.js');

/** 자식 프로세스로 명령 실행. (spawnSync 를 쓰면 같은 프로세스의 가짜 서버가 응답할 수 없어 멈춘다) */
function run(args, env) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, [BIN, ...args], { env: Object.assign({}, process.env, env || {}) });
    let out = '', err = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('close', code => {
      let json = null;
      try { json = JSON.parse(out); } catch (e) { /* 텍스트 출력 */ }
      resolve({ code, out, err, json });
    });
  });
}

test('명령줄: 설정 → 초안 → 승인 → 계획 → 게시 기록', async () => {
  await makePhotos(dir, 3);
  fs.writeFileSync(path.join(dir, '메모.txt'), '내용: 지진·화재 체험, 심폐소생술 실습\n담당자: 교감 김영숙\n');
  assert.equal((await run(['config', 'set-photo-root', photoRoot])).code, 0);
  assert.equal((await run(['config', 'set-key', 'anthropic', 'sk-ant-test'])).code, 0);
  assert.equal((await run(['config', 'set', 'photos.max', '2'])).code, 0);
  const show = (await run(['config', 'show', '--json'])).json;
  assert.equal(show.providers.anthropic.hasKey, true);
  assert.ok(!JSON.stringify(show).includes('sk-ant-test'));                  // 키 원문 노출 없음
  assert.equal(show.photos.max, 2);

  const list = (await run(['list', '--json'])).json;
  assert.equal(list.activities[0].state, 'new');

  const noDraft = await run(['approve', '안전체험관', '--json']);
  assert.equal(noDraft.code, 1); assert.match(noDraft.json.error, /초안이 없습니다/);

  const mock = await mockAnthropic();
  try {
    const d = await run(['draft', '안전체험관', '--json'], { ANTHROPIC_BASE_URL: mock.baseURL });
    assert.equal(d.code, 0, d.err);
    assert.equal(d.json.title, '한라초 2학년, 안전체험관 현장체험학습 실시');
    assert.equal(d.json.photos.picked.length, 2);
    assert.ok(mock.requests[0].json.messages[0].content.includes('마지막 문단 끝에 "(교감 김영숙)"를 붙일 것'));
  } finally { await mock.close(); }

  const st = (await run(['status', '2026-09-17', '--json'])).json;
  assert.equal(st.state, 'drafted');

  const ed = (await run(['edit', '안전체험관', '--title', '고친 제목', '--json'])).json;
  assert.equal(ed.title, '고친 제목');

  const ap = (await run(['approve', '안전체험관', '--photos', '1,3', '--json'])).json;
  assert.equal(ap.ok, true); assert.equal(ap.photos.length, 2);

  const plan = (await run(['plan', '안전체험관', '--json'])).json;
  assert.equal(plan.ok, true);
  assert.equal(plan.title, '고친 제목');
  assert.equal(plan.paragraphs[plan.paragraphs.length - 1], '○ 관련사진 2매. 끝.');
  assert.deepEqual(plan.files.map(f => f.name), ['01.jpg', '03.jpg']);

  const posted = (await run(['posted', '안전체험관', '--url', 'https://www.jje.go.kr/board/view.jje?dataSid=9', '--json'])).json;
  assert.equal(posted.ok, true);
  assert.equal((await run(['status', '안전체험관', '--json'])).json.state, 'posted');
  const again = await run(['plan', '안전체험관', '--json']);
  assert.equal(again.code, 1); assert.match(again.json.error, /이미 게시된/);

  const text = await run(['status', '안전체험관']);
  assert.ok(text.out.includes('게시 완료'));
  assert.ok((await run(['help'])).out.includes('hongbo — 제주 초등학교 홍보 도우미'));

  // 보관함 명령
  const archive = require('../lib/archive');
  archive.save({ sysId: 'hallim-e', bbsId: '1', nttSn: '5', board: '학교소식', title: '한림초, 디지털 진로 체험의 날 운영', school: '한림초등학교', date: '2026-09-18', body: '□ 하나\n\n□ 둘\n\n□ 셋' });
  archive.save({ sysId: 'halla-e', bbsId: '114347', nttSn: '6', board: '공지사항', title: '2027학년도 취학 등록 공고', school: '한라초등학교', date: '2026-11-30' });
  const al = (await run(['archive', 'list', '--json'])).json;
  assert.equal(al.count, 2); assert.equal(al.items[0].key, 'halla-e/114347/6');
  assert.equal((await run(['archive', 'list', '--school', '한림초', '--json'])).json.count, 1);
  assert.equal((await run(['archive', 'list', '--board', '공지사항', '--json'])).json.items[0].nttSn, '6');
  assert.ok((await run(['archive', 'list'])).out.includes('2026-11-30 · 한라초등학교 공지사항 · 「2027학년도 취학 등록 공고」 (halla-e/114347/6 · 제목만)'));
  assert.equal((await run(['archive', 'show', 'hallim-e/1/5', '--json'])).json.title, '한림초, 디지털 진로 체험의 날 운영');
  assert.ok((await run(['archive', 'show', 'hallim-e/1/5'])).out.includes('□ 셋'));
  assert.equal((await run(['archive', 'stats', '--json'])).json.schools, 2);
  assert.ok((await run(['archive', 'schools', '--json'])).json.schools.some(x => x.school === '한림초등학교'));
  const exp = await run(['archive', 'export', '--max', '5', '--out', path.join(root, 'ex.txt'), '--json']);
  assert.equal(exp.json.ok, true); assert.ok(fs.readFileSync(path.join(root, 'ex.txt'), 'utf8').includes('제목: 한림초, 디지털 진로 체험의 날 운영'));
  const nf = await run(['archive', 'show', 'x/1/404', '--json']);
  assert.equal(nf.code, 1); assert.match(nf.json.error, /글을 찾을 수 없습니다/);

  // 수집 명령 (가짜 학교 사이트)
  const { startFakeSite } = require('./fake-site');
  const site = await startFakeSite();
  try {
    require('../lib/config').save({ collect: { delayMs: 0 } });
    const sc = await run(['scan', '--own', '--json'], { HONGBO_SITE_BASE: site.base });
    assert.equal(sc.json.ok, true);
    assert.equal(sc.json.own.news.newPosts.length, 18);
    assert.equal(sc.json.own.notice.bodies, 19);                       // 새 글 18건 + 위에서 제목만 넣어 둔 글 1건(못 읽은 본문은 다음 수집 때 채운다)
    assert.ok(sc.json.digest.startsWith('[학교 홈페이지 수집'));
    const before = site.requests.length;
    const again = await run(['scan', '--own', '--max-pages', '1', '--no-bodies'], { HONGBO_SITE_BASE: site.base });
    assert.ok(again.out.startsWith('[학교 홈페이지 수집'));
    assert.equal(site.requests.length - before, 2);
  } finally { await site.close(); }
  const help = (await run(['help'])).out;
  assert.ok(help.includes('hongbo scan [--own]') && !help.includes('교육청 학교소식 새 글'));
  const unknown = await run(['zzz']);
  assert.equal(unknown.code, 1); assert.match(unknown.err, /모르는 명령/);
});
