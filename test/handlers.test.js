'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const config = require('../lib/config');
const archive = require('../lib/archive');
const directory = require('../lib/directory');
const { createKeys } = require('../app/keys');
const { createScheduler } = require('../app/scheduler');
const { createHandlers } = require('../app/handlers');
const { startFakeSite } = require('./fake-site');

const fakeSafe = { isAsyncEncryptionAvailable: async () => true, encryptStringAsync: async s => Buffer.from('E:' + s), decryptStringAsync: async b => ({ result: b.toString().slice(2), shouldReEncrypt: false }) };
let site;

/** 시험마다 빈 홈, 새 가짜 사이트, 새 handlers */
async function fresh(deps) {
  if (site) await site.close();
  site = await startFakeSite();
  process.env.HONGBO_SITE_BASE = site.base;
  process.env.HONGBO_HOME = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hongbo-h-')), 'home');
  config.save({ collect: { delayMs: 0 } });
  const events = [], saved = [];
  const app = createHandlers(Object.assign({
    keys: createKeys(fakeSafe), appVersion: '0.2.0',
    emit: (event, payload) => events.push([event, payload]),
    pickFolder: async () => '/tmp/사진',
    saveFile: async (name, text) => { saved.push([name, text]); return '/tmp/' + name; }
  }, deps || {}));
  return { h: app.handlers, app, events, saved };
}
test.after(async () => { if (site) await site.close(); delete process.env.HONGBO_SITE_BASE; });

test('키: 암호화해서 저장하고 환경 변수로 싣는다', async () => {
  await fresh();
  const keys = createKeys(fakeSafe);
  config.save({ providers: { anthropic: { apiKey: 'old-plain', model: 'claude-haiku-4-5' } } });
  await keys.save('anthropic', '  sk-ant-test  ');
  const raw = JSON.parse(fs.readFileSync(config.file(), 'utf8'));
  assert.equal(raw.providers.anthropic.apiKey, undefined);                 // 평문은 지운다
  assert.equal(raw.providers.anthropic.model, 'claude-haiku-4-5');
  assert.ok(raw.providers.anthropic.apiKeyEnc);
  assert.ok(!fs.readFileSync(config.file(), 'utf8').includes('sk-ant-test'));
  assert.equal(keys.has('anthropic'), true); assert.equal(keys.has('openai'), false);
  const prev = process.env.ANTHROPIC_API_KEY;
  try {
    assert.equal(process.env.ANTHROPIC_API_KEY, 'sk-ant-test');               // 저장하면 바로 쓴다
    // 프로그램을 다시 켰을 때: 저장해 둔 키를 풀어 싣는다
    delete process.env.ANTHROPIC_API_KEY; await createKeys(fakeSafe).loadIntoEnv(); assert.equal(process.env.ANTHROPIC_API_KEY, 'sk-ant-test');
    // 사용자가 환경 변수로 직접 준 키가 있으면 건드리지 않는다
    process.env.ANTHROPIC_API_KEY = 'from-env'; const onStart = createKeys(fakeSafe); await onStart.loadIntoEnv();
    assert.equal(process.env.ANTHROPIC_API_KEY, 'from-env'); assert.equal(onStart.isFromStore('anthropic'), false);
  } finally { if (prev == null) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = prev; }
  await assert.rejects(keys.save('nope', 'x'), /모르는 AI 회사/);
  await assert.rejects(keys.save('anthropic', '   '), /키가 비어/);
});

test('키: 암호화를 쓸 수 없으면 지금처럼 저장하고, 못 푸는 키는 건너뛴다', async () => {
  await fresh();
  await createKeys({ isAsyncEncryptionAvailable: async () => false }).save('openai', 'sk-plain');
  assert.equal(JSON.parse(fs.readFileSync(config.file(), 'utf8')).providers.openai.apiKey, 'sk-plain');
  await createKeys(undefined).save('gemini', 'AIza-plain');                // Electron 밖(명령줄)에서도 죽지 않는다
  assert.equal(JSON.parse(fs.readFileSync(config.file(), 'utf8')).providers.gemini.apiKey, 'AIza-plain');
  config.save({ providers: { gemini: { apiKeyEnc: 'not-base64-of-anything' } } });
  const broken = createKeys({ isAsyncEncryptionAvailable: async () => true, encryptStringAsync: async s => Buffer.from(s), decryptStringAsync: async () => { throw new Error('다른 PC 의 키'); } });
  await assert.doesNotReject(broken.loadIntoEnv());
});

test('키: 저장소가 다시 암호화하라고 하면 새로 암호화해 둔다', async () => {
  await fresh();
  let gen = 1;
  const rotating = { isAsyncEncryptionAvailable: async () => true, encryptStringAsync: async s => Buffer.from(`E${gen}:` + s),
    decryptStringAsync: async b => { const t = b.toString(); return { result: t.slice(3), shouldReEncrypt: t.startsWith('E1:') && gen === 2 }; } };
  const keys = createKeys(rotating);
  await keys.save('openai', 'sk-rotate');
  const before = JSON.parse(fs.readFileSync(config.file(), 'utf8')).providers.openai.apiKeyEnc;
  gen = 2;
  const prev = process.env.OPENAI_API_KEY; delete process.env.OPENAI_API_KEY;
  try {
    await keys.loadIntoEnv();
    assert.equal(process.env.OPENAI_API_KEY, 'sk-rotate');
    const after = JSON.parse(fs.readFileSync(config.file(), 'utf8')).providers.openai.apiKeyEnc;
    assert.notEqual(after, before);
    assert.equal(Buffer.from(after, 'base64').toString(), 'E2:sk-rotate');
  } finally { if (prev == null) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = prev; }
});

test('주기: 겹쳐 돌지 않는다', async () => {
  let runs = 0, release;
  const s = createScheduler({ everyHours: 6, run: () => { runs++; return new Promise(r => { release = r; }); }, setTimer: () => 1, clearTimer: () => {} });
  const a = s.runNow(), b = s.runNow();
  assert.equal(runs, 1); assert.equal(s.running, true);
  release('x');
  assert.equal(await a, 'x'); assert.equal(await b, 'x'); assert.equal(s.running, false);
});

test('주기: run 이 던져도 다음 번이 돌고, start 는 바로 한 번 돌린 뒤 everyHours 마다 돌린다', async () => {
  let runs = 0; const timers = [];
  const s = createScheduler({ everyHours: 6, run: async () => { runs++; if (runs === 1) throw new Error('첫 번째 실패'); return runs; },
    setTimer: (fn, ms) => { timers.push([fn, ms]); return 7; }, clearTimer: id => { timers.push(['clear', id]); } });
  s.start(); s.start();                                                     // 두 번 눌러도 타이머는 하나
  await new Promise(r => setImmediate(r));
  assert.equal(runs, 1); assert.equal(timers.length, 1); assert.equal(timers[0][1], 6 * 3600000);
  timers[0][0]();                                                           // 6시간 뒤
  await new Promise(r => setImmediate(r));
  assert.equal(runs, 2);
  assert.equal(await s.runNow(), 3);
  s.stop(); assert.deepEqual(timers[1], ['clear', 7]);
});

test('설정: 허용한 경로만 바꾼다. 암호를 저장하는 설정은 없다', async () => {
  const { h } = await fresh();
  const out = await h['config:set']({ path: 'login.portalId', value: ' abc ' });
  assert.equal(config.load().login.portalId, 'abc');
  assert.equal(out.login.portalId, 'abc');
  await h['config:set']({ path: 'boards.notice.photos', value: 'both' });
  await h['config:set']({ path: 'collect.everyHours', value: '12' });
  await h['config:set']({ path: 'login.extend', value: false });
  assert.deepEqual([config.load().boards.notice.photos, config.load().collect.everyHours, config.load().login.extend], ['both', 12, false]);
  for (const [p, v] of [['providers.anthropic.apiKey', 'x'], ['__proto__.x', 1], ['login.password', 'pw'], ['login.certPassword', 'pw'], ['collect.delayMs', 0], ['board.listUrl', 'x'], ['', 'x']])
    await assert.rejects(h['config:set']({ path: p, value: v }), /바꿀 수 없는 설정/, p);
  await assert.rejects(h['config:set']({ path: 'boards.news.photos', value: 'zip' }), /쓸 수 없는 값/);
  await assert.rejects(h['config:set']({ path: 'collect.everyHours', value: 'abc' }), /쓸 수 없는 값/);
  await assert.rejects(h['config:set']({ path: 'login.method', value: 'auto' }), /쓸 수 없는 값/);
  const got = await h['config:get']();
  assert.equal(got.boards.news.bbsId, '114350'); assert.ok(got.providers.anthropic); assert.ok(!JSON.stringify(got).includes('apiKeyEnc'));
});

test('설정: 키와 사진 폴더', async () => {
  const { h } = await fresh();
  const prev = process.env.OPENAI_API_KEY; delete process.env.OPENAI_API_KEY;
  try {
    assert.deepEqual(await h['config:setKey']({ provider: 'openai', key: 'sk-test-1234567' }), { ok: true });
    assert.equal(process.env.OPENAI_API_KEY, 'sk-test-1234567');
    assert.equal((await h['config:get']()).providers.openai.hasKey, true);
  } finally { if (prev == null) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = prev; }
  assert.equal((await h['config:pickPhotoRoot']()).photoRoot, '/tmp/사진');
  const info = await h['app:info']();
  assert.equal(info.version, '0.2.0'); assert.equal(info.home, config.home()); assert.equal(info.hasBrowserProfile, false);
});

test('학교: 찾기, 게시판 보기, 우리 학교로 설정', async () => {
  const { h } = await fresh();
  directory.saveUser([
    { name: '한라초등학교', level: '초등학교', region: '제주시', phone: '064-740-9500', address: 'x', url: 'https://school.jje.go.kr/halla-e', sysId: 'halla-e' },
    { name: '고산초등학교', level: '초등학교', region: '제주시', phone: '064-793-1800', address: 'x', url: 'https://school.jje.go.kr/gosan-e', sysId: 'gosan-e' },
    { name: '없는중학교', level: '중학교', region: '제주시', phone: '', address: 'x', url: 'https://school.jje.go.kr/none-m', sysId: 'none-m' }
  ]);
  assert.deepEqual((await h['schools:search']({ q: '고산', level: '초등학교' })).map(s => s.sysId), ['gosan-e']);
  const b = await h['schools:boards']({ sysId: 'gosan-e' });
  assert.deepEqual(b.suggested.map(x => x.name), ['공지사항', '학교행사', '알림판']);
  assert.ok(b.boards.length > 10);
  const none = await h['schools:boards']({ sysId: 'none-m' });
  assert.deepEqual([none.boards, none.suggested], [[], []]); assert.match(none.error, /응답 404/);

  // 이름이 "학교소식"·"공지사항"인 게시판이 다 있으면 바로 바꾼다
  const same = await h['school:setOwn']({ sysId: 'halla-e' });
  assert.deepEqual([same.changed, same.needsPick], [true, undefined]);

  // 고산초에는 "학교소식"이 없다 → 바꾸지 않고, 고르라고 게시판 목록을 돌려준다
  const ask = await h['school:setOwn']({ sysId: 'gosan-e' });
  assert.deepEqual([ask.changed, ask.needsPick, ask.found.notice.bbsId], [false, ['news'], '115449']);
  assert.ok(ask.boards.some(x => x.name === '학교행사'));
  assert.equal(config.load().school.sysId, 'halla-e');                        // 학교ID 와 게시판 번호가 따로 놀지 않게, 아직 아무것도 바꾸지 않았다
  assert.equal(config.load().boards.notice.bbsId, '114347');

  await assert.rejects(h['school:setOwn']({ sysId: 'gosan-e', boards: { news: { bbsId: '115449' }, notice: { bbsId: '115449' } } }), /서로 다른/);
  await assert.rejects(h['school:setOwn']({ sysId: 'gosan-e', boards: { news: { bbsId: '999999' }, notice: { bbsId: '115449' } } }), /그 학교의 게시판이 아닙니다/);
  const set = await h['school:setOwn']({ sysId: 'gosan-e', boards: { news: { bbsId: '115452' }, notice: { bbsId: '115449' } } });
  assert.equal(set.changed, true);
  const c = config.load();
  assert.deepEqual([c.school.name, c.school.short, c.school.phone, c.school.sysId, c.school.principal], ['고산초등학교', '고산초', '064-793-1800', 'gosan-e', '']);
  assert.deepEqual([c.boards.news.name, c.boards.news.mi, c.boards.news.bbsId, c.boards.news.photos], ['학교행사', '103536', '115452', 'attach']);
  assert.deepEqual([c.boards.notice.mi, c.boards.notice.bbsId, c.boards.notice.photos], ['103525', '115449', 'body']);

  // 게시판 메뉴를 못 읽으면 학교를 바꾸지 않는다
  await assert.rejects(h['school:setOwn']({ sysId: 'none-m' }), /학교를 바꾸지 않았습니다/);
  assert.equal(config.load().school.sysId, 'gosan-e');
  await assert.rejects(h['school:setOwn']({ sysId: 'zzz' }), /학교 목록에 없는 학교/);
  await h['config:set']({ path: 'school.principal', value: '김가나' });
  assert.equal(config.load().school.principal, '김가나');
});

test('계속 읽는 학교는 10곳까지, 게시판은 3개까지', async () => {
  const { h } = await fresh();
  const boards = [{ name: '공지사항', mi: '1', bbsId: '2' }];
  for (let i = 1; i <= 10; i++) await h['follow:add']({ sysId: 's' + i, name: '학교' + i, boards });
  await assert.rejects(h['follow:add']({ sysId: 's11', name: '학교11', boards }), /계속 읽는 학교는 10곳까지입니다/);
  await h['follow:add']({ sysId: 's3', name: '학교3(바꿈)', boards });           // 같은 학교는 바꾸기
  assert.equal(config.load().follow.length, 10);
  assert.equal(config.load().follow.find(f => f.sysId === 's3').name, '학교3(바꿈)');
  await h['follow:remove']({ sysId: 's3' });
  assert.equal(config.load().follow.length, 9);
  await assert.rejects(h['follow:add']({ sysId: 'x', name: 'x', boards: [1, 2, 3, 4].map(n => ({ name: 'b' + n, mi: '1', bbsId: String(n) })) }), /게시판은 3개까지/);
  await assert.rejects(h['follow:add']({ sysId: '../x', name: 'x', boards }), /학교를 다시 골라/);
  await assert.rejects(h['follow:add']({ sysId: 'x', name: 'x', boards: [{ name: 'b', mi: 'a;b', bbsId: '1' }] }), /게시판을 다시 골라/);
  await assert.rejects(h['follow:add']({ sysId: 'x', name: 'x', boards: [] }), /게시판을 하나 이상/);
});

test('수집을 연달아 눌러도 한 번만 돌고, 끝나면 화면에 알린다', async () => {
  const { h, events } = await fresh();
  const [a, b] = await Promise.all([h['scan:run'](), h['scan:run']()]);
  assert.equal(a, b);
  assert.equal(a.own.news.newPosts.length, 18);
  assert.ok(a.digest.startsWith('[학교 홈페이지 수집'));
  assert.equal(site.requests.filter(r => r.method === 'GET' && /bbsId=114350/.test(r.query)).length, 3);     // 한 벌만
  assert.deepEqual(events.map(e => e[0]), ['scan:state', 'scan:done', 'scan:state']);
  assert.deepEqual([events[0][1], events[2][1]], [{ running: true }, { running: false }]);
  assert.equal((await h['scan:last']()).scannedAt, a.scannedAt);
  const list = await h['archive:list']({ sysId: 'halla-e', bbsId: '114347', hasBody: true });
  assert.equal(list.length, 18);
  assert.ok((await h['archive:get']({ key: list[0].key })).body);
  assert.equal(await h['archive:get']({ key: 'x/y/z' }), null);
  const more = await h['scan:more']({ board: 'news' });
  assert.equal(more.newPosts.length, 0);
  const once = await h['school:readOnce']({ sysId: 'gosan-e', name: '고산초등학교', boards: [{ name: '공지사항', mi: '103525', bbsId: '115449' }] });
  assert.equal(once.boards[0].newPosts.length, 18);
  assert.deepEqual(config.load().follow, []);                                 // 한 번 읽기는 계속 읽는 목록에 넣지 않는다
});

test('수집이 실패해도 다음에 다시 돌릴 수 있다', async () => {
  const { h, events } = await fresh();
  const scan = require('../lib/scan');
  const real = scan.runScan; let n = 0;
  scan.runScan = async (...args) => { if (++n === 1) throw new Error('인터넷 끊김'); return real(...args); };
  try {
    await assert.rejects(h['scan:run'](), /인터넷 끊김/);
    assert.deepEqual(events.map(e => e[0]), ['scan:state', 'scan:state']);
    assert.equal(events[1][1].running, false);
    assert.equal((await h['scan:run']()).own.notice.newPosts.length, 18);
  } finally { scan.runScan = real; }
});

test('학교 목록 새로 고침', async () => {
  const { h } = await fresh();
  const r = await h['schools:refresh']();
  assert.equal(r.count, 10);                                                  // 가짜 사이트는 어느 학교급이든 같은 10곳을 준다 → 합쳐서 10곳
  assert.equal(directory.find('gama').name, '가마초등학교');
  assert.ok(fs.existsSync(directory.userFile()));
});

test('점검: 결과는 화면으로 요약만 가고, 보고서는 파일로 저장한다', async () => {
  const calls = [];
  const fakeCheck = {
    start: async b => { calls.push(['start', b]); return { ok: true }; },
    poll: async () => ({ loginState: 'in', certDialogSeen: true }),
    capture: async b => { calls.push(['capture', b]); return { loginState: 'in', writeForm: { found: true, titleInput: 'nttSj' }, frames: [{ urlPath: '/x', outline: 'form' }] }; },
    report: collect => '보고서 ' + JSON.stringify(collect),
    stop: async () => { calls.push(['stop']); }
  };
  const { h, saved, app } = await fresh({ createCheck: () => fakeCheck });
  assert.deepEqual(await h['check:start']({ board: 'notice' }), { ok: true });
  assert.deepEqual(await h['check:poll'](), { loginState: 'in', certDialogSeen: true });
  const cap = await h['check:capture']({ board: 'notice' });
  assert.deepEqual(cap, { ok: true, loginState: 'in', writeFormFound: true });
  assert.equal(cap.frames, undefined);
  archive.setBoardAccess('halla-e/114347', 'ok');
  const file = await h['check:save']();
  assert.match(saved[0][0], /^홍보도우미-진단보고서-\d{8}-\d{4}\.txt$/);
  assert.equal(file, '/tmp/' + saved[0][0]);
  assert.deepEqual(JSON.parse(saved[0][1].replace('보고서 ', '')), { newsList: '확인 안 함', noticeList: '확인 안 함', noticeBody: 'ok', newsBody: '확인 안 함' });
  await assert.rejects(h['check:start']({ board: 'zzz' }), /모르는 게시판/);
  assert.deepEqual(await h['check:stop'](), { ok: true });
  await app.dispose();
  assert.deepEqual(calls.map(c => c[0]), ['start', 'capture', 'stop']);       // 이미 멈춘 점검을 또 멈추지 않는다
});

test('전체 읽기: 뒤에서 돌면서 진행 상황을 알리고, 그동안 수집은 쉰다', async () => {
  const { h, events, app } = await fresh();
  const started = await h['backfill:start']();
  assert.equal(started.running, true);
  assert.equal((await h['backfill:start']()).running, true);                   // 또 눌러도 하나만 돈다
  await assert.rejects(h['scan:run'](), /전체 읽는 중/);
  await app.backfillDone();
  const st = await h['backfill:status']();
  assert.deepEqual([st.running, st.news.done, st.notice.done, st.error], [false, true, true, null]);
  assert.equal(archive.list({ sysId: 'halla-e', bbsId: '114347', hasBody: true, limit: 100 }).length, 18);
  assert.equal(archive.list({ sysId: 'halla-e', bbsId: '114350', limit: 100 }).length, 18);
  assert.equal(site.requests.filter(r => r.method === 'GET' && /bbsId=114350/.test(r.query)).length, 3);   // 한 벌만
  const progress = events.filter(e => e[0] === 'backfill:progress').map(e => e[1]);
  assert.deepEqual(progress.map(p => [p.board, p.page]), [['news', 1], ['news', 2], ['notice', 1]]);
  assert.equal(progress[2].totalPages, 231);
  assert.equal(events[events.length - 1][0], 'backfill:done');
  assert.equal((await h['scan:run']()).own.notice.newPosts.length, 0);         // 끝난 뒤에는 수집이 다시 된다
});

test('전체 읽기: 멈추면 그 자리에서 서고, 다시 누르면 이어서 읽는다', async () => {
  const { h, events, app } = await fresh();
  const scan = require('../lib/scan');
  const real = scan.readAll;
  scan.readAll = (cfg, key, o) => real(cfg, key, Object.assign({}, o, { onProgress: p => { o.onProgress(p); if (p.board === 'news' && p.page === 1) h['backfill:stop'](); } }));
  try {
    await h['backfill:start']();
    await app.backfillDone();
    const st = await h['backfill:status']();
    assert.deepEqual([st.running, st.stopped, st.news.done, st.news.nextPage, st.notice.done], [false, true, false, 2, false]);
    assert.equal(site.requests.filter(r => /bbsId=114347/.test(r.query)).length, 0);   // 공지사항은 시작도 안 함
  } finally { scan.readAll = real; }
  await h['backfill:start']();
  await app.backfillDone();
  const st = await h['backfill:status']();
  assert.deepEqual([st.stopped, st.news.done, st.notice.done], [false, true, true]);
  assert.ok(events.some(e => e[0] === 'backfill:done' && e[1].stopped === true));
});

test('전체 읽기: 사이트가 실패하면 멈추고 이유를 알린다', async () => {
  const { h, app } = await fresh();
  const scan = require('../lib/scan');
  const real = scan.readAll;
  scan.readAll = async (cfg, key) => (key === 'news' ? { done: false, stopped: false, error: '학교 홈페이지 응답 503', pages: 3, saved: 27, bodies: 0, errors: 0, totalPages: 86 } : real(cfg, key));
  try {
    await h['backfill:start']();
    await app.backfillDone();
    const st = await h['backfill:status']();
    assert.equal(st.running, false);
    assert.match(st.error, /학교소식: 학교 홈페이지 응답 503/);
    assert.equal(st.notice.done, false);                                       // 앞 게시판이 실패하면 다음 게시판으로 넘어가지 않는다
  } finally { scan.readAll = real; }
});

test('키를 고쳐 저장하면 다시 켜지 않아도 새 키가 쓰이고, "환경 변수"라고 잘못 표시하지 않는다', async () => {
  const { h } = await fresh();
  const prev = process.env.OPENAI_API_KEY; delete process.env.OPENAI_API_KEY;
  try {
    await h['config:setKey']({ provider: 'openai', key: 'sk-first-1111111' });
    await h['config:setKey']({ provider: 'openai', key: 'sk-second-2222222' });
    assert.equal(process.env.OPENAI_API_KEY, 'sk-second-2222222');
    const got = await h['config:get']();
    assert.equal(got.providers.openai.keyHint, 'sk-seco…2222');
    assert.equal(got.providers.openai.fromEnv, false);
    assert.equal(got.providers.anthropic.fromEnv, !!process.env.ANTHROPIC_API_KEY);
  } finally { if (prev == null) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = prev; }
});

/* ── 활동: 새 활동 → 초안 → 승인 → 복사 ─────────────────────────────── */

test('활동: 새 활동을 만들고, 초안을 만들고, 승인하고, 복사한다', async () => {
  const { makePhotos, mockAnthropic } = require('./helpers');
  const ai = await mockAnthropic();
  const saved = { key: process.env.ANTHROPIC_API_KEY, url: process.env.ANTHROPIC_BASE_URL };
  process.env.ANTHROPIC_API_KEY = 'sk-ant-test'; process.env.ANTHROPIC_BASE_URL = ai.baseURL;
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'hongbo-h-act-'));
  const srcDir = path.join(base, '카메라'); await makePhotos(srcDir, 2);
  const picked = [path.join(srcDir, 'IMG_1.jpg'), path.join(srcDir, 'IMG_2.jpg')];
  const opened = [], copied = [];
  const fallback = path.join(base, '문서', '홍보사진');
  try {
    const { h } = await fresh({ pickFiles: async () => picked, openPath: async p => { opened.push(p); }, copyText: t => { copied.push(t); }, defaultPhotoRoot: fallback });
    assert.deepEqual(await h['activities:list'](), []);
    // 사진 경로는 [사진 고르기] 창에서 고른 것만 받는다 (화면이 보낸 아무 경로나 복사하지 않는다)
    await assert.rejects(h['activity:create']({ date: '2026-11-27', target: '3학년', activity: '고르지 않은 사진', detail: 'x', photos: [picked[0]] }), /사진 고르기/);
    assert.equal(fs.existsSync(path.join(fallback, '2026-11-27 3학년 고르지 않은 사진')), false);
    assert.deepEqual(await h['activity:pickPhotos'](), { paths: picked });

    // 사진 폴더를 정하지 않은 채 만들면 문서/홍보사진 을 만들어 쓰고 알려 준다
    const made = await h['activity:create']({ date: '2026-11-28', target: '3학년', activity: '감귤 따기 체험', detail: '감귤을 땄다', photos: picked });
    assert.equal(made.photoRootCreated, fallback);
    assert.deepEqual(made.skipped, []);
    const name = made.detail.name;
    assert.equal(name, '2026-11-28 3학년 감귤 따기 체험');
    assert.equal(config.load().photoRoot, fallback);
    assert.equal((await h['activity:create']({ date: '2026-11-29', target: '학부모', activity: '연수', detail: 'x' })).photoRootCreated, null);
    assert.deepEqual((await h['activities:list']()).map(a => [a.name, a.state, a.photoCount, a.hasMemo, a.title]), [['2026-11-29 학부모 연수', 'new', 0, true, null], [name, 'new', 2, true, null]]);

    // 초안을 만들지 않고 사진만 준비할 수 있다 (AI 를 부르지 않는다)
    const pr = await h['activity:prepare']({ name });
    assert.deepEqual([pr.state, pr.photosPrepared, pr.photos.length, ai.requests.length], ['new', true, 2, 0]);

    const d = await h['activity:draft']({ name, note: '', rank: false });
    assert.equal(d.state, 'drafted');
    assert.equal(d.photos.length, 2);
    assert.equal((await h['activities:list']()).find(a => a.name === name).title, d.draft.title);
    assert.ok((await h['activity:thumb']({ name, index: 1 })).startsWith('data:image/jpeg;base64,'));
    assert.equal((await h['activity:saveMemo']({ name, text: '대상: 3학년\n내용: 감귤을 땄다\n규모: 70명' })).draft.stale, true);
    // 체크를 바꾸면 그 자리에서 기억하고, 글을 고쳐 저장해도 그대로다
    const sp = await h['activity:savePicks']({ name, photos: [2], descs: { 1: '', 2: '귤을 따는 모습' } });
    assert.deepEqual(sp.photos.map(p => [p.picked, p.desc]), [[false, '감귤 따기 체험 사진 1'], [true, '귤을 따는 모습']]);
    await assert.rejects(h['activity:savePicks']({ name, photos: '2', descs: {} }), /쓸 수 없는 값/);
    await assert.rejects(h['activity:savePicks']({ name, photos: [2], descs: { 2: 5 } }), /쓸 수 없는 값/);
    // 화면이 본 사진 묶음(photosAt)이 지금 것과 다르면 받지 않는다
    await assert.rejects(h['activity:savePicks']({ name, photos: [1], descs: {}, photosAt: '2020-01-01T00:00:00.000Z' }), /사진이 바뀌었습니다/);
    await assert.rejects(h['activity:approve']({ name, title: 'a', body: 'b', photos: [1], descs: {}, photosAt: 5 }), /쓸 수 없는 값/);
    assert.deepEqual((await h['activity:savePicks']({ name, photos: [2], descs: { 2: '귤을 따는 모습' }, photosAt: sp.photosAt })).photos.map(p => p.picked), [false, true]);
    const sd = await h['activity:saveDraft']({ name, title: '고친 제목', body: d.draft.body });
    assert.equal(sd.draft.title, '고친 제목');
    assert.deepEqual(sd.photos.map(p => p.picked), [false, true]);
    const ap = await h['activity:approve']({ name, title: '고친 제목', body: d.draft.body, photos: [1], descs: { 1: '귤을 따는 모습' } });
    assert.deepEqual([ap.state, ap.approved.photoDescs], ['approved', ['귤을 따는 모습']]);
    assert.equal((await h['activity:unapprove']({ name })).state, 'drafted');
    const more = await h['activity:addPhotos']({ name });
    assert.deepEqual([more.added, more.skipped, more.detail.photoCount, more.detail.photosPrepared], [2, [], 4, true]);

    assert.deepEqual(await h['clipboard:write']({ text: '고친 제목' }), { ok: true });
    assert.deepEqual(copied, ['고친 제목']);
    assert.deepEqual(await h['activity:openFolder']({ name, upload: true }), { ok: true, approvedOnly: false, count: 4 });   // 승인 전: 게시용 사본 전체
    assert.deepEqual(await h['activity:openFolder']({ name }), { ok: true });
    await h['activity:approve']({ name, title: '고친 제목', body: d.draft.body, photos: [2, 3] });
    assert.deepEqual(await h['activity:openFolder']({ name, upload: true }), { ok: true, approvedOnly: true, count: 2 });    // 승인 뒤: 고른 사진만
    assert.deepEqual(opened, [path.join(fallback, name, 'upload'), path.join(fallback, name), path.join(fallback, name, '올릴 사진')]);
    assert.deepEqual(fs.readdirSync(path.join(fallback, name, '올릴 사진')).sort(), ['02.jpg', '03.jpg']);

    // 화면에서 온 값은 믿지 않는다
    await assert.rejects(h['activity:get']({ name: '../' + name }), /활동을 찾을 수 없습니다/);
    await assert.rejects(h['activity:saveDraft']({ name, title: '가'.repeat(201), body: 'x' }), /너무 깁니다/);
    await assert.rejects(h['activity:saveMemo']({ name, text: 'x'.repeat(20001) }), /너무 깁니다/);
    await assert.rejects(h['clipboard:write']({ text: 5 }), /쓸 수 없는 값/);
    await assert.rejects(h['activity:create']({ date: '2026-11-28', target: '3학년', activity: '감귤 따기 체험', detail: 'x' }), /같은 이름의 활동이 이미 있습니다/);
    await assert.rejects(h['activity:create']({ date: '2026-11-28', target: '3학년', activity: '다른 것', detail: 'x', photos: 'C:\\x.jpg' }), /쓸 수 없는 값/);

    // 깨진 사진을 넣어도 멈추지 않고, 뺐다고 알려 준다
    const broken = path.join(srcDir, 'IMG_0 깨진.jpg'); fs.writeFileSync(broken, 'jpg 가 아님');
    picked.length = 0; picked.push(broken);
    const bad = await h['activity:addPhotos']({ name });
    assert.deepEqual([bad.added, bad.detail.photosPrepared, bad.detail.photos.length, bad.detail.photoProblems], [1, true, 4, { unreadable: ['IMG_0 깨진.jpg'], over: 0 }]);

    // 정해 둔 사진 폴더가 안 보이면 "활동이 없습니다"가 아니라 이유를 알린다
    config.save({ photoRoot: path.join(base, '빠진 드라이브') });
    await assert.rejects(h['activities:list'](), /사진 폴더를 찾을 수 없습니다/);
  } finally {
    await ai.close();
    for (const [k, v] of [['ANTHROPIC_API_KEY', saved.key], ['ANTHROPIC_BASE_URL', saved.url]]) { if (v == null) delete process.env[k]; else process.env[k] = v; }
  }
});

test('활동: 초안은 한 번에 하나만 만든다', async () => {
  const { mockAnthropic } = require('./helpers');
  let release; const gate = new Promise(r => { release = r; });
  const ai = await mockAnthropic();
  const saved = { key: process.env.ANTHROPIC_API_KEY, url: process.env.ANTHROPIC_BASE_URL };
  process.env.ANTHROPIC_API_KEY = 'sk-ant-test'; process.env.ANTHROPIC_BASE_URL = ai.baseURL;
  const activity = require('../lib/activity');
  const real = activity.makeDraft;
  activity.makeDraft = async (...a) => { await gate; return real(...a); };
  try {
    let openDialog; const dialogOpen = new Promise(r => { openDialog = r; });
    const asked = [];
    const { h } = await fresh({ defaultPhotoRoot: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hongbo-h-act2-')), '홍보사진'),
      pickFiles: async () => { await dialogOpen; return []; }, confirm: async m => { asked.push(m); return m.includes('예'); } });
    const made = await h['activity:create']({ date: '2026-11-28', target: '3학년', activity: '체험', detail: '했다' });
    // 물어보기: 주 프로세스의 창으로 묻고 참·거짓만 돌려준다
    assert.deepEqual([await h['ui:confirm']({ message: '예라고 답할 물음' }), await h['ui:confirm']({ message: '아니오' }), asked.length], [true, false, 2]);
    await assert.rejects(h['ui:confirm']({ message: 5 }), /쓸 수 없는 값/);
    // 사진을 넣는(준비하는) 동안에는 그 활동의 초안을 만들지 않는다 — 같은 폴더에서 사진 준비가 둘 돌지 않게
    const adding = h['activity:addPhotos']({ name: made.detail.name });
    await assert.rejects(h['activity:draft']({ name: made.detail.name }), /사진을 준비하는 중입니다/);
    await assert.rejects(h['activity:prepare']({ name: made.detail.name }), /사진을 준비하는 중입니다/);
    openDialog();
    assert.equal((await adding).added, 0);
    const first = h['activity:draft']({ name: made.detail.name });
    await assert.rejects(h['activity:draft']({ name: made.detail.name }), /초안을 만드는 중입니다/);
    // 만드는 동안에는 그 활동의 글·사진·승인을 바꾸지 못한다 (끝나면서 덮어쓰거나 승인이 말없이 풀리지 않게)
    for (const [call, p] of [['activity:approve', { title: 'a', body: 'b', photos: [1], descs: {} }], ['activity:saveDraft', { title: 'a', body: 'b' }], ['activity:addPhotos', {}], ['activity:savePicks', { photos: [], descs: {} }], ['activity:unapprove', {}], ['activity:prepare', {}]]) {
      await assert.rejects(h[call](Object.assign({ name: made.detail.name }, p)), /초안을 만드는 중입니다/, call);
    }
    release();
    assert.equal((await first).state, 'drafted');
    assert.equal((await h['activity:draft']({ name: made.detail.name, note: '짧게' })).state, 'drafted');   // 끝난 뒤에는 다시 만들 수 있다
  } finally {
    activity.makeDraft = real; await ai.close();
    for (const [k, v] of [['ANTHROPIC_API_KEY', saved.key], ['ANTHROPIC_BASE_URL', saved.url]]) { if (v == null) delete process.env[k]; else process.env[k] = v; }
  }
});
