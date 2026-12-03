'use strict';
/**
 * 화면 시험: app/ui/index.html 을 실제 브라우저로 열고, 주 프로세스와의 통로(window.hongbo)를 가짜로 바꿔 끼웁니다.
 * 가짜는 부른 이름·payload 를 window.__calls 에 모으고 정해 둔 답을 줍니다.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const TEST_BROWSER = process.env.HONGBO_TEST_BROWSER || '/opt/pw-browsers/chromium';
const HAS_BROWSER = fs.existsSync(TEST_BROWSER);
const skip = !HAS_BROWSER && '시험용 브라우저가 없음';
const INDEX = pathToFileURL(path.join(__dirname, '..', 'app', 'ui', 'index.html')).href;

const CONFIG = {
  provider: 'anthropic',
  providers: { anthropic: { hasKey: true, keyHint: 'sk-ant-…abcd', fromEnv: false, model: 'claude-sonnet-5' }, openai: { hasKey: false, keyHint: '', fromEnv: false, model: 'gpt-5.6-terra' }, gemini: { hasKey: false, keyHint: '', fromEnv: false, model: 'gemini-3.8-flash' } },
  school: { name: '한라초등학교', short: '한라초', phone: '064-740-9500', principal: '오상남', sysId: 'halla-e' },
  boards: { news: { name: '학교소식', mi: '104437', bbsId: '114350', photos: 'attach' }, notice: { name: '공지사항', mi: '104427', bbsId: '114347', photos: 'body' } },
  follow: [{ sysId: 'gosan-e', name: '고산초등학교', boards: [{ name: '공지사항', mi: '103525', bbsId: '115449' }] }],
  collect: { everyHours: 6 }, login: { method: 'cert', portalId: '', certUser: '', expectName: '', extend: true }, photoRoot: ''
};
const POSTS = [
  { key: 'halla-e/114347/2', sysId: 'halla-e', bbsId: '114347', nttSn: '2', school: '한라초등학교', board: '공지사항', title: '<img src=x onerror=window.__x=1> 꺾쇠가 든 제목', date: '2026-11-25', hasBody: true, pinned: false },
  { key: 'halla-e/114350/1', sysId: 'halla-e', bbsId: '114350', nttSn: '1', school: '한라초등학교', board: '학교소식', title: '한라초 3학년, 감귤 따기 체험 실시', date: '2026-11-24', hasBody: false, pinned: false }
];
const ACT = '2026-11-28 3학년 감귤 따기 체험';
const DETAIL = { name: ACT, date: '2026-11-28', target: '3학년', activity: '감귤 따기 체험', state: 'drafted', photoCount: 2,
  memo: { text: '대상: 3학년\n내용: 감귤을 땄다', missing: [] },
  draft: { title: '한라초 3학년, 감귤 따기 체험 실시', body: '첫 문단 <b>굵게</b>\n\n□ 둘째 문단', createdAt: '2026-12-03T01:00:00.000Z', editedAt: null, usageText: '입력 1,000 · 출력 400 토큰 · 약 $0.012 · Claude Sonnet 5', truncated: false, warnings: [], stale: false },
  photos: [{ index: 1, name: 'IMG_1.jpg', picked: true, desc: '감귤 따기 체험 사진 1', faceCloseup: false, blurry: false, caption: '' }, { index: 2, name: '<i>IMG_2</i>.jpg', picked: false, desc: '감귤 따기 체험 사진 2', faceCloseup: true, blurry: false, caption: '' }],
  photosPrepared: true, photoProblems: { unreadable: [], over: 0 }, approved: null };
const APPROVED = Object.assign({}, DETAIL, { state: 'approved', approved: { approvedAt: '2026-12-03T02:00:00.000Z', photos: [1, 2], photoDescs: ['감귤 따기 체험 사진 1', '귤을 따는 모습'] },
  photos: [Object.assign({}, DETAIL.photos[0]), Object.assign({}, DETAIL.photos[1], { picked: true, desc: '귤을 따는 모습' })] });
const ANSWERS = {
  'app:info': { version: '0.2.0', home: '/h', hasBrowserProfile: false },
  'config:get': CONFIG, 'config:set': CONFIG, 'config:setKey': { ok: true }, 'config:pickPhotoRoot': Object.assign({}, CONFIG, { photoRoot: 'C:\\사진' }),
  'scan:last': { scannedAt: '2026-12-01T23:00:00.000Z', lastScanAt: null, digest: '요약',
    own: { school: '한라초등학교', news: { newPosts: [{}, {}], bodies: 0, error: null }, notice: { newPosts: [{}, {}, {}], bodies: 3, error: null }, missingOnNotice: [{ title: '가 나 다 글', date: '2026-11-24', nttSn: '9' }] },
    follow: [{ sysId: 'gosan-e', name: '고산초등학교', boards: [{ name: '공지사항', newPosts: [{}, {}, {}, {}], error: null }] }],
    archive: { total: 40, schools: 2 }, activities: [], errors: ['한라초등학교 학교소식: 예시 오류'] },
  'archive:list': POSTS,
  'archive:get': { key: 'halla-e/114347/2', school: '한라초등학교', board: '공지사항', title: '<img src=x onerror=window.__x=1> 꺾쇠가 든 제목', date: '2026-11-25', body: '첫 문단 <b>굵게</b>\n\n□ 둘째 문단', paragraphs: ['첫 문단 <b>굵게</b>', '□ 둘째 문단'], files: [{ name: 'a.jpg' }, { name: 'b.jpg' }], url: 'https://school.jje.go.kr/halla-e/x' },
  'scan:more': { newPosts: [{}, {}], bodies: 0, error: null },
  'schools:search': [{ name: '고산초등학교', level: '초등학교', region: '제주시', phone: '064-793-1800', sysId: 'gosan-e', url: 'https://school.jje.go.kr/gosan-e' }, { name: '고산중학교', level: '중학교', region: '제주시', phone: '', sysId: 'gosan', url: '' }],
  'schools:boards': { boards: [{ name: '공지사항', mi: '103525', bbsId: '115449', group: '교육소식' }, { name: '가정통신문', mi: '103527', bbsId: '115450', group: '' }, { name: '학교행사', mi: '103536', bbsId: '115452', group: '' }, { name: '알림판', mi: '103555', bbsId: '115466', group: '' }, { name: '게시판', mi: '103561', bbsId: '115470', group: '' }],
    suggested: [{ name: '공지사항', mi: '103525', bbsId: '115449', group: '교육소식' }, { name: '학교행사', mi: '103536', bbsId: '115452', group: '' }] },
  'school:readOnce': { sysId: 'gosan-e', name: '고산초등학교', boards: [{ name: '공지사항', newPosts: [{}, {}], bodies: 2, error: null }] },
  'follow:add': [], 'follow:remove': [], 'school:setOwn': { changed: false, needsPick: ['news'], found: { notice: { name: '공지사항', mi: '103525', bbsId: '115449' } }, school: { sysId: 'gosan-e', name: '고산초등학교' },
    boards: [{ name: '공지사항', mi: '103525', bbsId: '115449', group: '교육소식' }, { name: '학교행사', mi: '103536', bbsId: '115452', group: '' }, { name: '알림판', mi: '103555', bbsId: '115466', group: '' }] }, 'schools:refresh': { count: 215 },
  'backfill:status': { running: false, stopped: false, error: null, board: null, page: 0, totalPages: null, saved: 0, bodies: 0, errors: 0, news: { done: false, nextPage: 1 }, notice: { done: false, nextPage: 1 } },
  'backfill:start': Object.assign({ running: false, stopped: false, error: null, board: null, page: 0, totalPages: null, saved: 0, bodies: 0, errors: 0, news: { done: false, nextPage: 1 }, notice: { done: false, nextPage: 1 } }, { running: true, board: 'news' }),
  'backfill:stop': Object.assign({ running: false, stopped: false, error: null, board: null, page: 0, totalPages: null, saved: 0, bodies: 0, errors: 0, news: { done: false, nextPage: 1 }, notice: { done: false, nextPage: 1 } }, { running: true, board: 'news' }),
  'activities:list': [{ name: ACT, date: '2026-11-28', target: '3학년', activity: '감귤 따기 체험', state: 'drafted', photoCount: 2, hasMemo: true, title: '<img src=x onerror=window.__y=1> 제목' },
    { name: '2026-11-20 학부모 연수', date: '2026-11-20', target: '학부모', activity: '연수', state: 'new', photoCount: 0, hasMemo: true, title: null }],
  'activity:get': DETAIL, 'activity:saveMemo': Object.assign({}, DETAIL, { draft: Object.assign({}, DETAIL.draft, { stale: true }) }),
  'activity:draft': Object.assign({}, DETAIL, { draft: Object.assign({}, DETAIL.draft, { title: '다시 만든 제목' }) }),
  'activity:saveDraft': DETAIL, 'activity:savePicks': DETAIL, 'activity:prepare': DETAIL, 'activity:approve': APPROVED, 'activity:unapprove': DETAIL, 'activity:thumb': 'data:image/jpeg;base64,/9j/AA==',
  'activity:pickPhotos': { paths: ['C:\\a\\1.jpg', 'C:\\a\\2.jpg'] },
  'activity:create': { detail: Object.assign({}, DETAIL, { state: 'new', draft: null }), skipped: ['IMG_9.HEIC'], photoRootCreated: 'C:\\Users\\x\\Documents\\홍보사진' },
  'activity:addPhotos': { detail: DETAIL, added: 1, skipped: [] }, 'ui:confirm': true, 'activity:openFolder': { ok: true, approvedOnly: false, count: 2 }, 'clipboard:write': { ok: true },
  'check:start': { ok: true }, 'check:poll': { loginState: 'in', certDialogSeen: false }, 'check:capture': { ok: true, loginState: 'in', writeFormFound: true }, 'check:save': 'C:\\보고서.txt', 'check:stop': { ok: true }
};

let browser, page;
const calls = name => page.evaluate(n => window.__calls.filter(c => c[0] === n).map(c => c[1]), name);

async function open(overrides) {
  if (page) await page.close();
  page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
  await page.addInitScript(answers => {
    window.__calls = []; window.__on = {};
    window.hongbo = {
      call: async (name, payload) => {
        window.__calls.push([name, payload === undefined ? null : payload]);
        if (name === 'scan:run') { await new Promise(r => setTimeout(r, 200)); return answers['scan:last']; }
        if (name === 'activity:draft') await new Promise(r => setTimeout(r, 200));
        if (name === 'school:setOwn' && payload && payload.boards) return Object.assign({ changed: true }, JSON.parse(JSON.stringify(answers['config:get'])));
        if (answers[name] && answers[name].__error) throw new Error(answers[name].__error);
        return name in answers ? JSON.parse(JSON.stringify(answers[name])) : null;
      },
      on: (event, cb) => { window.__on[event] = cb; }
    };
  }, Object.assign({}, ANSWERS, overrides || {}));
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(INDEX);
  await page.waitForSelector('#view-today:not([hidden])');
  return errors;
}

test.before(async () => { if (HAS_BROWSER) browser = await require('playwright-core').chromium.launch({ executablePath: TEST_BROWSER }); });
test.after(async () => { if (browser) await browser.close(); });

test('메뉴를 누르면 화면이 바뀐다', { skip }, async () => {
  const errors = await open();
  for (const v of ['activities', 'archive', 'schools', 'settings', 'today']) {
    await page.click(`[data-view=${v}]`);
    assert.equal(await page.isVisible(`#view-${v}`), true, v);
    assert.equal(await page.locator('main > section:visible').count(), 1, v);
    assert.equal(await page.getAttribute(`[data-view=${v}]`, 'aria-current'), 'page');
  }
  assert.ok((await page.textContent('#app-version')).includes('0.2.0'));
  assert.deepEqual(errors, []);
});

test('오늘: 수집 결과를 보여 주고 [지금 수집]은 한 번만 부른다', { skip }, async () => {
  await open();
  const text = await page.textContent('#view-today');
  for (const s of ['학교소식 2', '공지사항 3', '고산초등학교 4', '가 나 다 글', '한라초등학교 학교소식: 예시 오류', '보관함 40건']) assert.ok(text.includes(s), s);
  await page.evaluate(() => { const b = document.querySelector('#scan-now'); b.click(); b.click(); });
  assert.equal(await page.isDisabled('#scan-now'), true);
  await page.waitForFunction(() => !document.querySelector('#scan-now').disabled);
  assert.equal((await calls('scan:run')).length, 1);
  // 주기 수집이 도는 동안에도 버튼이 잠긴다
  await page.evaluate(() => window.__on['scan:state']({ running: true }));
  assert.equal(await page.isDisabled('#scan-now'), true);
  await page.evaluate(() => { window.__on['scan:done'](Object.assign({}, window.__last || {}, { scannedAt: '2026-12-02T01:00:00.000Z', own: { school: '한라초등학교', news: { newPosts: [], error: null }, notice: { newPosts: [{}], error: null }, missingOnNotice: [] }, follow: [], archive: { total: 41, schools: 2 }, activities: [], errors: [] })); window.__on['scan:state']({ running: false }); });
  assert.ok((await page.textContent('#view-today')).includes('공지사항 1'));
  assert.equal(await page.isDisabled('#scan-now'), false);
});

test('아직 수집한 적이 없을 때', { skip }, async () => {
  await open({ 'scan:last': null });
  assert.ok((await page.textContent('#view-today')).includes('아직 수집하지 않았습니다'));
});

test('보관함: 목록과 본문', { skip }, async () => {
  await open();
  await page.click('[data-view=archive]');
  await page.waitForSelector('#arc-list tbody tr');
  assert.equal(await page.locator('#arc-list tbody tr').count(), 2);
  assert.ok((await page.textContent('#arc-list')).includes('제목만'));
  await page.locator('#arc-list tbody tr').first().click();
  await page.waitForSelector('#arc-post p');
  assert.deepEqual(await calls('archive:get'), [{ key: 'halla-e/114347/2' }]);
  assert.equal(await page.locator('#arc-post p').count(), 2);
  assert.ok((await page.textContent('#arc-post')).includes('□ 둘째 문단'));
  assert.ok((await page.textContent('#arc-post')).includes('a.jpg, b.jpg'));
  // 우리 학교 게시판을 고르면 그 게시판만 묻고, [과거 글 더 읽기]가 보인다
  assert.equal(await page.isVisible('#arc-more'), false);
  await page.selectOption('#arc-school', 'halla-e');
  await page.selectOption('#arc-board', '114350');
  await page.waitForFunction(() => window.__calls.filter(c => c[0] === 'archive:list').some(c => c[1] && c[1].bbsId === '114350'));
  assert.equal(await page.isVisible('#arc-more'), true);
  await page.click('#arc-more');
  await page.waitForFunction(() => window.__calls.some(c => c[0] === 'scan:more'));
  assert.deepEqual(await calls('scan:more'), [{ board: 'news' }]);
});

test('보관함: 우리 학교 글 전체 읽기 — 시작, 진행 표시, 멈춤, 끝', { skip }, async () => {
  await open();
  await page.click('[data-view=archive]');
  assert.equal(await page.isVisible('#arc-all-stop'), false);
  assert.equal((await page.textContent('#arc-all')).trim(), '우리 학교 글 전체 읽기');
  await page.click('#arc-all');
  await page.waitForSelector('#arc-all-stop:visible');
  assert.deepEqual(await calls('backfill:start'), [{ restart: false }]);
  assert.equal(await page.isDisabled('#arc-all'), true);
  await page.evaluate(() => window.__on['backfill:progress']({ running: true, board: 'notice', page: 12, totalPages: 231, saved: 120, bodies: 110, errors: 0, error: null, news: { done: true }, notice: { done: false, nextPage: 13 } }));
  const text = await page.textContent('#arc-all-status');
  assert.ok(text.includes('공지사항 12/231쪽') && text.includes('120건'), text);
  await page.click('#arc-all-stop');
  assert.equal((await calls('backfill:stop')).length, 1);
  await page.evaluate(() => window.__on['backfill:done']({ running: false, stopped: true, error: null, board: 'notice', page: 12, totalPages: 231, saved: 120, news: { done: true }, notice: { done: false, nextPage: 13 } }));
  assert.ok((await page.textContent('#arc-all-status')).includes('다시 누르면 이어서 읽습니다'));
  assert.equal(await page.isDisabled('#arc-all'), false);
  assert.equal(await page.isVisible('#arc-all-stop'), false);
  await page.evaluate(() => window.__on['backfill:done']({ running: false, stopped: false, error: '공지사항: 학교 홈페이지 응답 503', news: { done: true }, notice: { done: false, nextPage: 40 } }));
  assert.ok((await page.textContent('#arc-all-status')).includes('학교 홈페이지 응답 503'));
  await page.evaluate(() => window.__on['backfill:done']({ running: false, stopped: false, error: null, saved: 2309, news: { done: true }, notice: { done: true, finishedAt: '2026-12-02T03:00:00.000Z' } }));
  assert.ok((await page.textContent('#arc-all-status')).includes('전체 읽기 끝남'));
  assert.equal((await page.textContent('#arc-all')).trim(), '처음부터 다시 훑기');
  await page.click('#arc-all');
  await page.waitForFunction(() => window.__calls.filter(c => c[0] === 'backfill:start').length === 2);
  assert.deepEqual((await calls('backfill:start'))[1], { restart: true });
});

test('보관함: 읽다 만 전체 읽기가 있으면 켰을 때 알려 준다', { skip }, async () => {
  await open({ 'backfill:status': { running: false, stopped: false, error: null, news: { done: true, nextPage: 1 }, notice: { done: false, nextPage: 40, totalPages: 231 } } });
  await page.click('[data-view=archive]');
  assert.ok((await page.textContent('#arc-all-status')).includes('공지사항 39/231쪽까지 읽었습니다'));
  assert.equal((await page.textContent('#arc-all')).trim(), '이어서 읽기');
});

test('받은 글자를 HTML 로 해석하지 않는다', { skip }, async () => {
  await open();
  await page.click('[data-view=archive]');
  await page.waitForSelector('#arc-list tbody tr');
  await page.locator('#arc-list tbody tr').first().click();
  await page.waitForSelector('#arc-post p');
  assert.equal(await page.evaluate(() => window.__x), undefined);
  assert.equal(await page.locator('#arc-list img, #arc-post img, #arc-post b').count(), 0);
  assert.ok((await page.textContent('#arc-list')).includes('<img src=x onerror=window.__x=1> 꺾쇠가 든 제목'));
  assert.ok((await page.textContent('#arc-post')).includes('첫 문단 <b>굵게</b>'));
});

test('학교: 검색 → 게시판 보기 → 계속 읽기', { skip }, async () => {
  await open();
  await page.click('[data-view=schools]');
  await page.fill('#sch-q', '고산');
  await page.waitForFunction(() => window.__calls.some(c => c[0] === 'schools:search' && c[1].q === '고산'));
  await page.waitForSelector('#sch-list li');
  assert.equal(await page.locator('#sch-list li').count(), 2);
  await page.locator('#sch-list li').first().locator('.sch-boards').click();
  await page.waitForSelector('#sch-boards input[type=checkbox]');
  assert.deepEqual(await calls('schools:boards'), [{ sysId: 'gosan-e' }]);
  assert.equal(await page.locator('#sch-boards input[type=checkbox]').count(), 5);
  assert.equal(await page.locator('#sch-boards input[type=checkbox]:checked').count(), 2);         // 추천된 것은 미리 체크
  assert.ok((await page.textContent('#sch-boards')).includes('교육소식 > 공지사항'));
  // 3개까지만 고를 수 있다
  await page.locator('#sch-boards input[type=checkbox]:not(:checked)').first().check();
  assert.equal(await page.locator('#sch-boards input[type=checkbox]:not(:checked):disabled').count(), 2);
  await page.locator('#sch-boards input[type=checkbox]:checked').last().uncheck();
  await page.click('#sch-follow');
  await page.waitForFunction(() => window.__calls.some(c => c[0] === 'follow:add'));
  const add = (await calls('follow:add'))[0];
  assert.equal(add.sysId, 'gosan-e'); assert.equal(add.name, '고산초등학교');
  assert.deepEqual(add.boards, [{ name: '공지사항', mi: '103525', bbsId: '115449' }, { name: '가정통신문', mi: '103527', bbsId: '115450' }]);
  await page.click('#sch-read-once');
  await page.waitForFunction(() => window.__calls.some(c => c[0] === 'school:readOnce'));
  assert.ok((await page.textContent('#sch-result')).includes('공지사항 2건'));
  // 계속 읽는 학교 목록과 그만 읽기
  assert.ok((await page.textContent('#follow-list')).includes('고산초등학교'));
  await page.locator('#follow-list .follow-remove').first().click();
  await page.waitForFunction(() => window.__calls.some(c => c[0] === 'follow:remove'));
  assert.deepEqual(await calls('follow:remove'), [{ sysId: 'gosan-e' }]);
  // 우리 학교로 설정: 이름이 맞는 게시판이 없으면 바꾸지 않고, 두 게시판을 고르게 한다
  assert.equal(await page.isVisible('#own-pick-box'), false);
  await page.locator('#sch-list li').first().locator('.sch-own').click();
  await page.waitForSelector('#own-pick-box:visible');
  assert.deepEqual(await calls('school:setOwn'), [{ sysId: 'gosan-e' }]);
  assert.ok((await page.textContent('#own-pick-help')).includes('"학교소식"'));
  assert.equal(await page.inputValue('#own-pick-notice'), '115449');           // 찾은 게시판은 미리 골라 둔다
  assert.equal(await page.inputValue('#own-pick-news'), '');
  await page.click('#own-pick-save');                                            // 고르지 않고 누르면 보내지 않는다
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('골라 주세요'));
  assert.equal((await calls('school:setOwn')).length, 1);
  await page.selectOption('#own-pick-news', '115452');
  await page.click('#own-pick-save');
  await page.waitForFunction(() => window.__calls.filter(c => c[0] === 'school:setOwn').length === 2);
  assert.deepEqual((await calls('school:setOwn'))[1], { sysId: 'gosan-e', boards: { news: { bbsId: '115452' }, notice: { bbsId: '115449' } } });
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('설정했습니다'));
  assert.equal(await page.isVisible('#own-pick-box'), false);
});

test('설정: 키는 저장 뒤 입력란에서 사라지고, 암호 칸은 없다', { skip }, async () => {
  await open();
  await page.click('[data-view=settings]');
  assert.ok((await page.textContent('#key-hint')).includes('sk-ant-…abcd'));
  assert.equal(await page.getAttribute('#key', 'type'), 'password');
  await page.fill('#key', 'sk-ant-new-key');
  await page.click('#key-save');
  await page.waitForFunction(() => window.__calls.some(c => c[0] === 'config:setKey'));
  assert.deepEqual(await calls('config:setKey'), [{ provider: 'anthropic', key: 'sk-ant-new-key' }]);
  assert.equal(await page.inputValue('#key'), '');
  await page.fill('#portal-id', 'teacher01');
  await page.locator('#portal-id').blur();
  await page.waitForFunction(() => window.__calls.some(c => c[0] === 'config:set'));
  assert.deepEqual((await calls('config:set'))[0], { path: 'login.portalId', value: 'teacher01' });
  assert.equal(await page.inputValue('#principal'), '오상남');
  await page.fill('#principal', '김가나'); await page.locator('#principal').blur();
  await page.selectOption('.photos-mode[data-board=notice]', 'both');
  await page.uncheck('#login-extend');
  await page.click('#pick-photo-root');
  await page.waitForFunction(() => document.querySelector('#photo-root').textContent.includes('사진'));
  const sets = await calls('config:set');
  assert.ok(sets.some(c => c.path === 'boards.notice.photos' && c.value === 'both'));
  assert.ok(sets.some(c => c.path === 'login.extend' && c.value === false));
  assert.ok(sets.some(c => c.path === 'school.principal' && c.value === '김가나'));
  // 인증서 암호를 넣는 칸은 없다 (AI 키 칸 하나만 password 형식)
  assert.equal(await page.locator('#view-settings input[type=password]').count(), 1);
  assert.ok((await page.textContent('#view-settings')).includes('인증서 암호를 넣는 칸은 없습니다'));
});

test('점검 순서', { skip }, async () => {
  await open();
  await page.click('[data-view=settings]');
  assert.equal(await page.isVisible('.check-capture[data-board=notice]'), false);
  await page.click('.check-start[data-board=notice]');
  await page.waitForSelector('.check-capture[data-board=notice]:visible');
  assert.deepEqual(await calls('check:start'), [{ board: 'notice' }]);
  assert.ok((await page.textContent('#check-help')).includes('프로그램은 아무것도 입력하거나 등록하지 않습니다'));
  await page.click('.check-capture[data-board=notice]');
  await page.waitForFunction(() => window.__calls.some(c => c[0] === 'check:capture'));
  assert.deepEqual(await calls('check:capture'), [{ board: 'notice' }]);
  await page.waitForFunction(() => document.querySelector('.check-status[data-board=notice]').textContent.includes('글쓰기 화면을 찾았습니다'));
  await page.click('#check-save');
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('보고서.txt'));
  assert.equal((await calls('check:save')).length, 1);
});

test('크롬을 못 띄웠을 때 알려 준다', { skip }, async () => {
  await open({ 'check:start': { ok: false, error: '크롬을 띄우지 못했습니다: spawn ENOENT' } });
  await page.click('[data-view=settings]');
  await page.click('.check-start[data-board=news]');
  await page.waitForFunction(() => document.querySelector('.check-status[data-board=news]').textContent.includes('크롬을 띄우지 못했습니다'));
  assert.equal(await page.isVisible('.check-capture[data-board=news]'), false);
});

test('요청이 실패하면 화면이 멈추지 않고 알려 준다', { skip }, async () => {
  const errors = await open({ 'archive:list': { __error: '보관함을 읽지 못했습니다' } });
  await page.click('[data-view=archive]');
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('보관함을 읽지 못했습니다'));
  await page.click('[data-view=today]');
  assert.equal(await page.isVisible('#view-today'), true);
  assert.deepEqual(errors, []);
});

/* ── 활동: 글 쓰는 화면 ─────────────────────────────────────────────── */

async function openActivity(overrides) {
  const errors = await open(overrides);
  await page.click('[data-view=activities]');
  await page.waitForSelector('#act-list li');
  await page.locator('#act-list li').first().click();
  await page.waitForSelector('#act-detail:visible');
  await page.waitForFunction(() => document.querySelectorAll('#act-photos img[src^="data:image/jpeg"]').length === 2 || document.querySelectorAll('#act-photos .card').length === 0);
  return errors;
}

test('활동: 목록에 상태가 보이고, 받은 글자를 HTML 로 해석하지 않는다', { skip }, async () => {
  const errors = await open();
  await page.click('[data-view=activities]');
  await page.waitForSelector('#act-list li');
  assert.equal(await page.locator('#act-list li').count(), 2);
  const text = await page.textContent('#act-list');
  for (const s of ['감귤 따기 체험', '초안 있음', '새 활동', '사진 2장', '<img src=x onerror=window.__y=1> 제목']) assert.ok(text.includes(s), s);
  assert.equal(await page.evaluate(() => window.__y), undefined);
  assert.equal(await page.isVisible('#act-detail'), false);
  assert.deepEqual(errors, []);
});

test('활동: 새 활동 만들기', { skip }, async () => {
  await open();
  await page.click('[data-view=activities]');
  assert.equal(await page.isVisible('#act-new-box'), false);
  await page.click('#act-new');
  await page.waitForSelector('#act-new-box:visible');
  const today = await page.evaluate(() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); });
  assert.equal(await page.inputValue('#new-date'), today);
  await page.click('#new-create');                                               // 활동명 없이 누르면 보내지 않는다
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('활동명'));
  assert.equal((await calls('activity:create')).length, 0);
  await page.fill('#new-date', '2026-11-28'); await page.fill('#new-target', '3학년'); await page.fill('#new-activity', '감귤 따기 체험'); await page.fill('#new-detail', '감귤을 땄다\n즐거웠다');
  await page.click('#new-pick');
  await page.waitForFunction(() => document.querySelector('#new-photos').textContent.includes('2장'));
  await page.click('#new-create');
  await page.waitForSelector('#act-detail:visible');
  assert.deepEqual(await calls('activity:create'), [{ date: '2026-11-28', target: '3학년', activity: '감귤 따기 체험', detail: '감귤을 땄다\n즐거웠다', photos: ['C:\\a\\1.jpg', 'C:\\a\\2.jpg'] }]);
  const toast = await page.textContent('#toast');
  assert.ok(toast.includes('홍보사진') && toast.includes('IMG_9.HEIC'), toast);
  assert.equal(await page.isVisible('#act-new-box'), false);
  assert.equal((await page.textContent('#act-name')).trim(), ACT);
  assert.equal((await page.textContent('#act-draft')).trim(), '초안 만들기');
});

test('활동 열기: 메모, 초안, 사진 카드', { skip }, async () => {
  const errors = await openActivity();
  assert.deepEqual(await calls('activity:get'), [{ name: ACT }]);
  assert.equal(await page.inputValue('#act-memo'), '대상: 3학년\n내용: 감귤을 땄다');
  assert.equal(await page.inputValue('#act-title'), '한라초 3학년, 감귤 따기 체험 실시');
  assert.equal(await page.inputValue('#act-body'), '첫 문단 <b>굵게</b>\n\n□ 둘째 문단');
  assert.ok((await page.textContent('#act-usage')).includes('약 $0.012'));
  assert.ok((await page.textContent('#act-state')).includes('초안 있음'));
  assert.equal((await page.textContent('#act-draft')).trim(), '다시 만들기');
  assert.equal(await page.locator('#act-photos .card').count(), 2);
  assert.deepEqual(await page.locator('#act-photos .card input[type=checkbox]').evaluateAll(els => els.map(e => e.checked)), [true, false]);
  assert.deepEqual(await page.locator('#act-photos .card input.desc').evaluateAll(els => els.map(e => e.value)), ['감귤 따기 체험 사진 1', '감귤 따기 체험 사진 2']);
  assert.ok((await page.locator('#act-photos .card').nth(1).textContent()).includes('얼굴 크게 나옴'));
  assert.deepEqual(await calls('activity:thumb'), [{ name: ACT, index: 1 }, { name: ACT, index: 2 }]);
  assert.ok((await page.textContent('#act-post-note')).includes('다음 판'));
  assert.equal(await page.isVisible('#act-unapprove'), false);
  assert.equal(await page.locator('#act-photos i').count(), 0);                    // 파일 이름을 HTML 로 해석하지 않는다
  assert.ok((await page.locator('#act-photos .card').nth(1).textContent()).includes('<i>IMG_2</i>.jpg'));
  assert.equal((await page.textContent('#act-photo-problems')).trim(), '');
  assert.deepEqual(errors, []);
});

test('초안 만들기: 도는 동안 잠기고, 끝나면 글이 바뀐다', { skip }, async () => {
  await openActivity();
  await page.fill('#act-note', '둘째 문단을 짧게');
  await page.click('#act-draft');
  assert.equal(await page.isDisabled('#act-draft'), true);
  assert.ok((await page.textContent('#act-busy')).includes('초안을 만드는 중입니다'));
  // 만드는 동안에는 글·사진·승인을 건드리지 못한다 (끝나면서 덮어쓰이지 않게)
  for (const id of ['#act-approve', '#act-add-photos', '#act-save']) assert.equal(await page.isDisabled(id), true, id);
  assert.equal(await page.evaluate(() => document.querySelector('#act-body').readOnly), true);
  assert.equal(await page.locator('#act-photos .card input[type=checkbox]').first().isDisabled(), true);
  await page.waitForFunction(() => !document.querySelector('#act-draft').disabled);
  for (const id of ['#act-approve', '#act-add-photos', '#act-save']) assert.equal(await page.isDisabled(id), false, id);
  assert.equal(await page.evaluate(() => document.querySelector('#act-body').readOnly), false);
  assert.deepEqual(await calls('activity:draft'), [{ name: ACT, note: '둘째 문단을 짧게', rank: false }]);
  assert.equal(await page.inputValue('#act-title'), '다시 만든 제목');
  assert.equal((await page.textContent('#act-busy')).trim(), '');
  assert.equal(await page.inputValue('#act-note'), '');
  await page.check('#act-rank');
  await page.click('#act-draft');
  await page.waitForFunction(() => window.__calls.filter(c => c[0] === 'activity:draft').length === 2 && !document.querySelector('#act-draft').disabled);
  assert.equal((await calls('activity:draft'))[1].rank, true);
  assert.ok((await page.textContent('#view-activities')).includes('사진이 AI 회사로 전송됩니다'));
});

test('초안을 못 만들면 이유를 알리고 다시 누를 수 있다', { skip }, async () => {
  await openActivity({ 'activity:draft': { __error: '[설정]에서 AI 키를 먼저 넣어 주세요.' } });
  await page.click('#act-draft');
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('AI 키를 먼저'));
  assert.equal(await page.isDisabled('#act-draft'), false);
  assert.equal(await page.inputValue('#act-title'), '한라초 3학년, 감귤 따기 체험 실시');   // 앞의 글은 그대로
  // 글은 못 만들었어도 그 사이 사진이 다시 준비됐을 수 있으니 활동을 다시 읽어 카드를 맞춘다
  await page.waitForFunction(() => window.__calls.filter(c => c[0] === 'activity:get').length === 2);
});

test('승인: 고친 글, 체크한 사진, 사진 설명을 보낸다', { skip }, async () => {
  await openActivity();
  await page.fill('#act-title', '고친 제목');
  await page.locator('#act-photos .card input[type=checkbox]').nth(1).check();
  await page.locator('#act-photos .card input.desc').nth(1).fill('귤을 따는 모습');
  await page.click('#act-approve');
  await page.waitForSelector('#act-unapprove:visible');
  assert.deepEqual(await calls('activity:approve'), [{ name: ACT, title: '고친 제목', body: '첫 문단 <b>굵게</b>\n\n□ 둘째 문단', photos: [1, 2], descs: { 1: '감귤 따기 체험 사진 1', 2: '귤을 따는 모습' } }]);
  assert.ok((await page.textContent('#act-state')).includes('승인됨'));
  assert.equal(await page.isVisible('#act-approve'), false);
  // 승인한 뒤에는 글·사진을 잠근다. 고치려면 [승인 취소]
  assert.deepEqual(await page.evaluate(() => [document.querySelector('#act-title').readOnly, document.querySelector('#act-body').readOnly]), [true, true]);
  assert.deepEqual(await page.locator('#act-photos .card input').evaluateAll(els => els.map(e => e.disabled)), [true, true, true, true]);
  for (const id of ['#act-draft', '#act-save', '#act-add-photos']) assert.equal(await page.isDisabled(id), true, id);
  assert.ok((await page.textContent('#act-approved')).includes('승인 취소'));
  await page.evaluate(() => { const call = window.hongbo.call; window.hongbo.call = (n, p) => (n === 'activity:openFolder' ? (window.__calls.push([n, p]), Promise.resolve({ ok: true, approvedOnly: true, count: 2 })) : call(n, p)); });
  await page.click('#act-open-upload');
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('승인한 사진 2장'));
  await page.click('#act-unapprove');
  await page.waitForSelector('#act-approve:visible');
  assert.deepEqual(await calls('activity:unapprove'), [{ name: ACT }]);
  assert.equal(await page.evaluate(() => document.querySelector('#act-body').readOnly), false);
  assert.equal(await page.isDisabled('#act-draft'), false);
});

test('체크와 사진 설명은 바꾸는 즉시 기억한다 (승인하지 않아도, 글을 고쳐도 뺀 사진이 다시 체크되지 않게)', { skip }, async () => {
  await openActivity();
  await page.locator('#act-photos .card input[type=checkbox]').nth(0).uncheck();
  await page.waitForFunction(() => window.__calls.some(c => c[0] === 'activity:savePicks'));
  assert.deepEqual(await calls('activity:savePicks'), [{ name: ACT, photos: [], descs: { 1: '감귤 따기 체험 사진 1', 2: '감귤 따기 체험 사진 2' } }]);
  await page.locator('#act-photos .card input[type=checkbox]').nth(1).check();
  await page.locator('#act-photos .card input.desc').nth(1).fill('귤을 따는 모습');
  await page.locator('#act-photos .card input.desc').nth(1).blur();
  await page.waitForFunction(() => window.__calls.filter(c => c[0] === 'activity:savePicks').length === 3);
  assert.deepEqual((await calls('activity:savePicks'))[2], { name: ACT, photos: [2], descs: { 1: '감귤 따기 체험 사진 1', 2: '귤을 따는 모습' } });
  // 기억했다는 답이 와도 고르던 화면을 다시 그리지 않는다 (가짜 답은 "1번만 체크"지만 화면은 그대로)
  assert.deepEqual(await page.locator('#act-photos .card input[type=checkbox]').evaluateAll(els => els.map(e => e.checked)), [false, true]);
  assert.equal(await page.locator('#act-photos .card input.desc').nth(1).inputValue(), '귤을 따는 모습');
});

test('고치던 메모와 글은 칸을 벗어나면 저장한다. 초안을 만들기 전에 메모가 먼저 저장된다', { skip }, async () => {
  const fresh = Object.assign({}, DETAIL, { state: 'new', draft: null, memo: { text: '', missing: ['대상', '내용'] } });
  await openActivity({ 'activity:get': fresh, 'activity:saveMemo': Object.assign({}, fresh, { memo: { text: '대상: 3학년\n내용: 감귤을 땄다', missing: [] } }) });
  await page.fill('#act-memo', '대상: 3학년\n내용: 감귤을 땄다');
  await page.click('#act-draft');                                               // [메모 저장]을 누르지 않고 바로
  await page.waitForFunction(() => window.__calls.some(c => c[0] === 'activity:draft'));
  const order = await page.evaluate(() => window.__calls.map(c => c[0]).filter(n => n === 'activity:saveMemo' || n === 'activity:draft'));
  assert.deepEqual(order, ['activity:saveMemo', 'activity:draft']);              // 한 번만, 초안보다 먼저
  assert.deepEqual(await calls('activity:saveMemo'), [{ name: ACT, text: '대상: 3학년\n내용: 감귤을 땄다' }]);
  await page.waitForFunction(() => !document.querySelector('#act-draft').disabled);

  await openActivity();
  await page.fill('#act-body', '직접 고친 본문');
  await page.locator('#act-body').blur();
  await page.waitForFunction(() => window.__calls.some(c => c[0] === 'activity:saveDraft'));
  assert.deepEqual(await calls('activity:saveDraft'), [{ name: ACT, title: '한라초 3학년, 감귤 따기 체험 실시', body: '직접 고친 본문' }]);
  assert.equal(await page.inputValue('#act-body'), '직접 고친 본문');             // 저장했다는 답이 와도 쓰던 칸을 덮어쓰지 않는다
  await page.fill('#act-memo', '대상: 3학년\n내용: 감귤을 땄다\n소감: 재미있었다');
  await page.locator('#act-list li').nth(1).click();                             // 저장하지 않고 다른 활동으로
  await page.waitForFunction(() => window.__calls.some(c => c[0] === 'activity:saveMemo'));
  assert.equal((await calls('activity:saveMemo'))[0].text, '대상: 3학년\n내용: 감귤을 땄다\n소감: 재미있었다');
});

test('직접 고친 글이 있으면 [다시 만들기]가 지우기 전에 묻는다. 고칠 점을 적었으면 묻지 않고 그 글을 고친다', { skip }, async () => {
  await openActivity({ 'ui:confirm': false });
  await page.fill('#act-body', '직접 고친 본문');
  await page.click('#act-draft');
  await page.waitForFunction(() => window.__calls.some(c => c[0] === 'ui:confirm') && !document.querySelector('#act-draft').disabled);
  const asked = await calls('ui:confirm');
  assert.equal(asked.length, 1);
  assert.ok(asked[0].message.includes('고친 내용'), asked[0].message);
  assert.equal((await calls('activity:draft')).length, 0);                       // 아니오 → 만들지 않는다
  assert.equal(await page.inputValue('#act-body'), '직접 고친 본문');
  assert.equal(await page.evaluate(() => document.querySelector('#act-body').readOnly), false);   // 잠긴 채로 남지 않는다
  await page.evaluate(() => { const call = window.hongbo.call; window.hongbo.call = (n, p) => (n === 'ui:confirm' ? (window.__calls.push([n, p]), Promise.resolve(true)) : call(n, p)); });
  await page.click('#act-draft');
  await page.waitForFunction(() => window.__calls.some(c => c[0] === 'activity:draft') && !document.querySelector('#act-draft').disabled);
  assert.equal((await calls('ui:confirm')).length, 2);
  assert.equal(await page.inputValue('#act-title'), '다시 만든 제목');

  await openActivity({ 'ui:confirm': false });
  await page.fill('#act-body', '직접 고친 본문');
  await page.fill('#act-note', '첫 문장을 짧게');
  await page.click('#act-draft');
  await page.waitForFunction(() => window.__calls.some(c => c[0] === 'activity:draft'));
  assert.deepEqual(await calls('ui:confirm'), []);
  const order = await page.evaluate(() => window.__calls.filter(c => c[0] === 'activity:saveDraft' || c[0] === 'activity:draft').map(c => [c[0], c[1].body || c[1].note]));
  assert.deepEqual(order, [['activity:saveDraft', '직접 고친 본문'], ['activity:draft', '첫 문장을 짧게']]);   // 고친 글을 먼저 저장해야 그 글을 고친다
});

test('사진 묶음이 바뀌었다는 답이 오면 카드를 다시 그리고, 체크·승인에는 화면이 본 묶음의 표를 붙인다', { skip }, async () => {
  const A = Object.assign({}, DETAIL, { photosAt: '2026-12-03T01:00:00.000Z' });
  const B = Object.assign({}, DETAIL, { photosAt: '2026-12-03T02:00:00.000Z', photoCount: 3,
    photos: [{ index: 1, name: 'AAA.jpg', picked: true, desc: '사진 1', faceCloseup: false, blurry: false, caption: '' }, ...DETAIL.photos.map(p => Object.assign({}, p, { index: p.index + 1 }))] });
  await openActivity({ 'activity:get': A, 'activity:savePicks': A, 'activity:saveMemo': B });
  await page.locator('#act-photos .card input[type=checkbox]').nth(1).check();
  await page.waitForFunction(() => window.__calls.some(c => c[0] === 'activity:savePicks'));
  assert.equal((await calls('activity:savePicks'))[0].photosAt, '2026-12-03T01:00:00.000Z');
  // 메모를 저장했더니 사진이 바뀌어 있었다(폴더에 손으로 넣은 사진을 다른 일이 준비함) → 낡은 번호의 카드를 그대로 두지 않는다
  await page.fill('#act-memo', '대상: 3학년\n내용: 고침');
  await page.locator('#act-memo').blur();
  await page.waitForFunction(() => document.querySelectorAll('#act-photos .card').length === 3);
  assert.ok((await page.locator('#act-photos .card').first().textContent()).includes('AAA.jpg'));
  assert.equal(await page.inputValue('#act-memo'), '대상: 3학년\n내용: 고침');      // 쓰던 메모는 그대로
  await page.click('#act-approve');
  await page.waitForFunction(() => window.__calls.some(c => c[0] === 'activity:approve'));
  assert.equal((await calls('activity:approve'))[0].photosAt, '2026-12-03T02:00:00.000Z');
});

test('승인·체크를 받지 않으면(사진이 바뀌었으면) 활동을 다시 읽어 그린다', { skip }, async () => {
  await openActivity({ 'activity:approve': { __error: '사진이 바뀌었습니다. 올릴 사진을 다시 확인해 주세요.' } });
  await page.click('#act-approve');
  await page.waitForFunction(() => window.__calls.filter(c => c[0] === 'activity:get').length === 2);
  assert.ok((await page.textContent('#toast')).includes('사진이 바뀌었습니다'));
  assert.equal(await page.isVisible('#act-approve'), true);
});

test('글을 고친 뒤 다른 활동을 누르면 첫 클릭에 넘어간다 (자동 저장의 답이 목록을 갈아 끼워 클릭을 삼키지 않는다)', { skip }, async () => {
  await openActivity();
  await page.fill('#act-body', '직접 고친 본문');
  const box = await page.locator('#act-list li').nth(1).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();                                                       // 누르는 순간 본문 칸을 벗어나 자동 저장이 나간다
  await page.waitForFunction(() => window.__calls.some(c => c[0] === 'activity:saveDraft'));
  await page.waitForTimeout(150);                                                // 답이 온 뒤에 손을 뗀다
  await page.mouse.up();
  await page.waitForFunction(() => window.__calls.filter(c => c[0] === 'activity:get').length === 2);
  assert.ok((await page.locator('#act-list li').first().textContent()).includes('한라초 3학년, 감귤 따기 체험 실시'));   // 목록의 제목은 그 자리에서 고쳐진다
});

test('쓰던 것을 저장하지 못하면 넘어가기 전에 묻고, 입력이 멈추면 칸을 벗어나지 않아도 저장한다', { skip }, async () => {
  await openActivity({ 'activity:saveMemo': { __error: '활동을 찾을 수 없습니다' }, 'ui:confirm': false });
  await page.fill('#act-memo', '저장이 안 되는 메모');
  await page.locator('#act-list li').nth(1).click();
  await page.waitForFunction(() => window.__calls.some(c => c[0] === 'ui:confirm'));
  assert.ok((await calls('ui:confirm'))[0].message.includes('저장하지 못했습니다'));
  await page.waitForTimeout(100);
  assert.equal((await calls('activity:get')).length, 1);                         // 아니오 → 넘어가지 않는다
  assert.equal(await page.inputValue('#act-memo'), '저장이 안 되는 메모');

  await openActivity();
  await page.fill('#act-body', '멈추면 저장되는 본문');                           // 칸을 벗어나지 않는다
  assert.equal((await calls('activity:saveDraft')).length, 0);
  await page.waitForFunction(() => window.__calls.some(c => c[0] === 'activity:saveDraft'), null, { timeout: 5000 });
  assert.equal((await calls('activity:saveDraft'))[0].body, '멈추면 저장되는 본문');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'act-body');
});

test('다른 활동으로 가면 AI 사진 판정 체크와 고칠 점을 지운다', { skip }, async () => {
  await openActivity();
  await page.check('#act-rank');
  await page.fill('#act-note', '짧게');
  await page.locator('#act-list li').nth(1).click();
  await page.waitForFunction(() => window.__calls.filter(c => c[0] === 'activity:get').length === 2);
  await page.waitForFunction(() => document.querySelector('#act-note').value === '');
  assert.equal(await page.isChecked('#act-rank'), false);
});

test('읽을 수 없는 사진은 뺐다고 알리고, 준비 안 된 사진은 [사진 준비]로 준비한다', { skip }, async () => {
  await openActivity({ 'activity:get': Object.assign({}, DETAIL, { photoCount: 4, photoProblems: { unreadable: ['깨진 <b>사진</b>.jpg'], over: 3 } }) });
  const text = await page.textContent('#act-photo-problems');
  assert.ok(text.includes('깨진 <b>사진</b>.jpg') && text.includes('99장') && text.includes('3장'), text);
  assert.equal(await page.isVisible('#act-prepare'), false);

  await openActivity({ 'activity:get': Object.assign({}, DETAIL, { photos: [], photosPrepared: false }) });
  assert.ok((await page.textContent('#act-photos')).includes('사진 2장이 있습니다'));
  await page.click('#act-prepare');
  await page.waitForFunction(() => document.querySelectorAll('#act-photos .card').length === 2);
  assert.deepEqual(await calls('activity:prepare'), [{ name: ACT }]);
  assert.equal(await page.isVisible('#act-prepare'), false);
});

test('복사, 폴더 열기, 사진 더 넣기, 글 저장', { skip }, async () => {
  await openActivity();
  await page.click('#act-copy-title');
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('복사했습니다'));
  await page.fill('#act-body', '고친 본문');
  await page.click('#act-copy-body');
  await page.waitForFunction(() => window.__calls.filter(c => c[0] === 'clipboard:write').length === 2);
  assert.deepEqual(await calls('clipboard:write'), [{ text: '한라초 3학년, 감귤 따기 체험 실시' }, { text: '고친 본문' }]);
  await page.click('#act-open-upload');
  await page.waitForFunction(() => window.__calls.some(c => c[0] === 'activity:openFolder'));
  assert.deepEqual(await calls('activity:openFolder'), [{ name: ACT, upload: true }]);
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('승인 전'));   // 뺀 사진도 들어 있다고 알린다
  await page.click('#act-open-dir');
  await page.waitForFunction(() => window.__calls.filter(c => c[0] === 'activity:openFolder').length === 2);
  assert.deepEqual((await calls('activity:openFolder'))[1], { name: ACT });
  await page.click('#act-add-photos');
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('1장'));
  assert.deepEqual(await calls('activity:addPhotos'), [{ name: ACT }]);
  await page.fill('#act-title', '저장할 제목');
  await page.click('#act-save');
  await page.waitForFunction(() => window.__calls.some(c => c[0] === 'activity:saveDraft'));
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('글을 저장했습니다'));
  // 본문은 칸을 벗어날 때 이미 저장됐고, [글 저장]은 바뀐 것(제목)만 한 번 더 보낸다
  assert.deepEqual(await calls('activity:saveDraft'), [{ name: ACT, title: '한라초 3학년, 감귤 따기 체험 실시', body: '고친 본문' }, { name: ACT, title: '저장할 제목', body: '고친 본문' }]);
});

test('메모: 빠진 항목을 알려 주고, 저장하면 초안이 낡았다고 알린다', { skip }, async () => {
  await openActivity({ 'activity:get': Object.assign({}, DETAIL, { state: 'new', draft: null, photos: [], photosPrepared: false, photoCount: 0, memo: { text: '', missing: ['대상', '내용'] } }) });
  assert.ok((await page.textContent('#act-missing')).includes('대상·내용'));
  assert.equal((await page.textContent('#act-draft')).trim(), '초안 만들기');
  assert.equal(await page.isVisible('#act-approve'), false);                      // 초안이 없으면 승인할 것이 없다
  assert.ok((await page.textContent('#act-photos')).includes('사진이 없습니다'));
  await page.fill('#act-memo', '대상: 3학년\n내용: 감귤을 땄다\n규모: 70명');
  await page.click('#act-memo-save');
  await page.waitForFunction(() => window.__calls.some(c => c[0] === 'activity:saveMemo'));
  assert.deepEqual(await calls('activity:saveMemo'), [{ name: ACT, text: '대상: 3학년\n내용: 감귤을 땄다\n규모: 70명' }]);
  await page.waitForFunction(() => document.querySelector('#act-missing').textContent.includes('메모가 바뀌었습니다'));
});
