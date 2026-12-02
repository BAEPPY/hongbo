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
  assert.ok((await page.textContent('#view-activities')).includes('2단계'));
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
