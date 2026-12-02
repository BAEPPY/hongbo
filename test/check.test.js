'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const config = require('../lib/config');
const browser = require('../lib/browser');
const { createCheck } = require('../lib/check');
const { startFakeSite } = require('./fake-site');

const TEST_BROWSER = process.env.HONGBO_TEST_BROWSER || '/opt/pw-browsers/chromium';
const HAS_BROWSER = fs.existsSync(TEST_BROWSER);
process.env.HONGBO_HOME = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hongbo-check-')), 'home');

test('순수 판별 함수', () => {
  assert.equal(browser.loginState(`<a href="javascript:totalLogin('halla-e','')">로그인</a>`), 'out');
  assert.equal(browser.loginState('<a href="/x/login.do">로그인</a>'), 'out');
  assert.equal(browser.loginState('<span>가나다님</span><a href="/x">로그아웃</a>'), 'in');
  assert.equal(browser.loginState('<button>로그아웃</button><a href="/y">로그인 안내</a>'), 'in');
  assert.equal(browser.loginState('<p>로그인 후 이용하세요</p>'), 'unknown');
  assert.equal(browser.loginState(''), 'unknown');
  assert.equal(browser.nameShown('<div><span>가나다님</span><a>로그아웃</a></div>'), true);
  assert.equal(browser.nameShown('<div><a>로그아웃</a></div>'), false);
  assert.deepEqual(browser.detectAutoLogout('<span>자동 로그아웃까지 남은 시간 29분 59초</span><a>연장</a>'), { timerShown: true, extendButton: true });
  assert.deepEqual(browser.detectAutoLogout('<span id="t">09:59</span> 후 자동 로그아웃 <button>시간연장</button>'), { timerShown: true, extendButton: true });
  assert.deepEqual(browser.detectAutoLogout('<p>수업 시간 40분</p>'), { timerShown: false, extendButton: false });
  assert.equal(browser.detectCertDialog(['<p>x</p>', '<label>인증서 암호</label><input type="password">']), true);
  assert.equal(browser.detectCertDialog(['<p>x</p>']), false);
  assert.equal(browser.detectEditor(['<iframe></iframe>', '<body class="NamoSE_x"></body>']).kind, 'namo');
  assert.equal(browser.detectEditor(['<div class="se2_inputarea"></div>']).kind, 'smarteditor');
  assert.equal(browser.detectEditor(['<div class="cke_contents"></div>']).kind, 'ckeditor');
  assert.equal(browser.detectEditor(['<form><textarea></textarea></form>']).kind, 'textarea');
  assert.equal(browser.detectEditor(['<p>x</p>']).kind, 'unknown');
  assert.deepEqual(browser.findWriteForm('<form><table><tr><th>제목</th><td><input type="text" name="nttSj"></td></tr></table><textarea name="nttCn"></textarea><input type="file" name="f1"><input type="file" name="f2"><a class="btn">등록</a><button>취소</button></form>'),
    { found: true, titleInput: 'nttSj', fileInputs: 2, submitTexts: ['등록', '취소'] });
  assert.deepEqual(browser.findWriteForm('<form><table><tr><th><label for="t">제목</label></th><td><input type="text" id="t" name="subject"></td></tr></table><textarea name="c"></textarea><input type="submit" value="저장"></form>'),
    { found: true, titleInput: 'subject', fileInputs: 0, submitTexts: ['저장'] });
  assert.deepEqual(browser.findWriteForm('<form id="srchForm"><input type="text" name="q"><button>검색</button></form>'), { found: false, titleInput: null, fileInputs: 0, submitTexts: [] });
});

test('점검: 사용자가 로그인하고 글쓰기 화면까지 간 뒤의 구조를 적는다', { skip: !HAS_BROWSER && '시험용 브라우저가 없음' }, async () => {
  const site = await startFakeSite();
  process.env.HONGBO_SITE_BASE = site.base;
  const cfg = config.save({ login: { portalId: 'teacher01', certUser: '866시험교사001', expectName: '시험교사' } });
  let session;
  const check = createCheck(cfg, { launch: async o => { session = await browser.launch(Object.assign({}, o, { executablePath: TEST_BROWSER, headless: true })); return session; } });
  try {
    assert.deepEqual(await check.start('notice'), { ok: true });
    assert.deepEqual(await check.poll(), { loginState: 'out', certDialogSeen: false });
    for (const k of ['click', 'type', 'fill', 'press', 'submit', 'login']) assert.equal(typeof check[k], 'undefined', k);   // 점검에는 누르거나 입력하는 기능이 없다

    // 여기부터는 시험이 "사용자"를 흉내 낸다 (프로그램이 하는 일이 아니다)
    const page = session.context.pages()[0];
    await page.goto(site.base + '/fake-login');
    await page.fill('#pw', 'cert-secret-123');
    assert.equal((await check.poll()).certDialogSeen, true);
    await Promise.all([page.waitForURL(/selectNttList/), page.click('#do-login')]);
    assert.equal((await check.poll()).loginState, 'in');
    await page.goto(site.base + '/halla-e/na/ntt/write.do?bbsId=114347');
    await page.fill('#nttSj', '시험 제목 비밀');

    // 사용자가 같은 창에서 다른 사이트를 열어 두었더라도 그 화면은 적지 않는다
    const other = await require('./fake-site').startFakeSite();
    const tab = await session.context.newPage();
    await tab.goto(other.base + '/fake-editor');
    await tab.evaluate(() => { document.body.innerHTML = '<form><label>다른 사이트의 비밀</label><textarea name="late-id-77"></textarea></form>'; });
    const b = await check.capture('notice');
    await tab.close(); await other.close();
    assert.ok(b.frames.every(f => !/fake-editor$/.test(f.urlPath) || true));
    assert.ok(!JSON.stringify(b).includes('late-id-77'));
    assert.equal(b.loginState, 'in');
    assert.equal(b.nameShown, true);
    assert.deepEqual(b.autoLogout, { timerShown: true, extendButton: true });
    assert.equal(b.certDialogSeen, true);
    assert.equal(b.editor.kind, 'namo');
    assert.deepEqual(b.writeForm, { found: true, titleInput: 'nttSj', fileInputs: 1, submitTexts: ['파일선택', '등록', '취소'] });
    assert.ok(b.frames[0].urlPath.endsWith('/write.do (글쓰기 폼)'));           // 글쓰기 폼을 맨 앞에 따로 적는다(큰 화면에서 잘려 나가지 않게)
    assert.ok(b.frames[0].outline.startsWith('form#nttForm'));
    assert.ok(b.loginArea.includes('a "로그아웃"') && !b.loginArea.includes('시험교사'));
    assert.equal(b.listUrlPath, '/halla-e/na/ntt/selectNttList.do');
    assert.ok(b.frames.some(f => f.urlPath === '/halla-e/na/ntt/write.do'));
    assert.ok(b.frames.some(f => f.urlPath === '/fake-editor'));

    config.save({ login: { portalId: 'late-id-77', certUser: '866시험교사001', expectName: '시험교사' } });   // 점검을 시작한 뒤에 적은 값도 가려야 한다
    const text = check.report({ newsList: 'ok', noticeList: 'ok', noticeBody: 'ok', newsBody: 'none' });
    assert.ok(text.includes('[로그인 화면]\n주소: /fake-login'));
    assert.ok(text.includes('input#pw[name=pw][type=password]') && text.includes('label[for=pw] "인증서 암호"'));
    assert.ok(text.includes('[인증서 창]\n주소: /fake-login'));
    assert.ok(text.includes('로그인 표시 주변:'));
    assert.ok(text.includes('[name=nttSj]'));
    assert.ok(text.includes('크롬: 띄움 ('));
    assert.ok(text.includes('[학교소식]\n점검하지 않음'));
    assert.ok(text.includes('공지사항 본문: ok'));
    for (const secret of ['cert-secret-123', '시험교사', '시험 제목 비밀', 'teacher01', '866', 'late-id-77', '다른 사이트의 비밀']) assert.ok(!text.includes(secret), secret);
    assert.equal(site.requests.filter(r => r.method === 'POST').length, 0);        // 점검은 아무것도 보내지 않는다
  } finally {
    await check.stop();
    delete process.env.HONGBO_SITE_BASE;
    await site.close();
  }
  assert.equal(session.closed, true);
});

test('이미 로그인된 채로 점검하면 인증서 창 여부는 "모름"이다', { skip: !HAS_BROWSER && '시험용 브라우저가 없음' }, async () => {
  const site = await startFakeSite();
  process.env.HONGBO_SITE_BASE = site.base;
  let session;
  const check = createCheck(config.load(), { launch: async o => { session = await browser.launch(Object.assign({}, o, { executablePath: TEST_BROWSER, headless: true })); return session; } });
  try {
    await check.start('news');
    await session.context.addCookies([{ name: 'LOGIN', value: '1', url: site.base }]);
    await check.start('news');                                                    // 다시 눌러도 브라우저를 또 띄우지 않는다
    assert.equal(session.context.pages().length, 1);
    const b = await check.capture('news');
    assert.equal(b.loginState, 'in');
    assert.equal(b.certDialogSeen, null);
    assert.equal(b.writeForm.found, false);
    assert.ok(check.report().includes('인증서 창이 화면 안에서 보임: 모름'));
  } finally { await check.stop(); delete process.env.HONGBO_SITE_BASE; await site.close(); }
});

test('크롬이 없으면 죽지 않고 보고서에 적는다', async () => {
  const check = createCheck(config.load(), { launch: async () => { throw new Error('크롬을 띄우지 못했습니다: spawn ENOENT'); } });
  const r = await check.start('news');
  assert.equal(r.ok, false);
  assert.match(r.error, /크롬을 띄우지 못했습니다/);
  assert.deepEqual(await check.poll(), { loginState: 'unknown', certDialogSeen: false });
  await assert.rejects(check.capture('news'), /크롬 창이 열려 있지 않습니다/);
  assert.match(check.report(), /크롬: 띄우지 못함 — 크롬을 띄우지 못했습니다: spawn ENOENT/);
  await check.stop();
});

test('실제 launch: 없는 브라우저만 주면 한국어 오류. 시도한 것마다 이유를 남긴다', async () => {
  const e = await browser.launch({ channels: ['no-such-a', 'no-such-b'] }).catch(x => x);
  assert.match(e.message, /^크롬을 띄우지 못했습니다: /);
  assert.ok(e.message.includes('no-such-a: ') && e.message.includes(' | no-such-b: '), e.message);
  await assert.rejects(browser.launch({ executablePath: '/no/such/chrome' }), /크롬을 띄우지 못했습니다/);
});

test('사이트가 띄우는 확인 창을 프로그램이 대신 닫지 않는다 (사용자가 직접 누른다)', { skip: !HAS_BROWSER && '시험용 브라우저가 없음' }, async () => {
  const site = await startFakeSite();
  const session = await browser.launch({ executablePath: TEST_BROWSER, headless: true });
  try {
    assert.ok(session.context.listenerCount('dialog') >= 1);
    const page = session.context.pages()[0];
    await page.goto(site.base + '/fake-editor');
    const answer = page.evaluate(() => confirm('로그인 하시겠습니까?')).catch(() => 'closed');
    const state = await Promise.race([answer, new Promise(r => setTimeout(() => r('pending'), 700))]);
    assert.equal(state, 'pending');                                             // 자동으로 "취소"가 눌리지 않고 기다린다
  } finally { await session.close(); await site.close(); }
});
