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
    delete process.env.ANTHROPIC_API_KEY; await keys.loadIntoEnv(); assert.equal(process.env.ANTHROPIC_API_KEY, 'sk-ant-test');
    process.env.ANTHROPIC_API_KEY = 'from-env'; await keys.loadIntoEnv(); assert.equal(process.env.ANTHROPIC_API_KEY, 'from-env');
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

  const set = await h['school:setOwn']({ sysId: 'gosan-e' });
  assert.deepEqual(set.missing, ['news']);                                   // 고산초에는 "학교소식"이라는 게시판이 없다
  const c = config.load();
  assert.deepEqual([c.school.name, c.school.short, c.school.phone, c.school.sysId, c.school.principal], ['고산초등학교', '고산초', '064-793-1800', 'gosan-e', '']);
  assert.deepEqual([c.boards.notice.mi, c.boards.notice.bbsId, c.boards.notice.photos], ['103525', '115449', 'body']);
  const back = await h['school:setOwn']({ sysId: 'halla-e' });
  assert.deepEqual(back.missing, []);
  assert.deepEqual([config.load().boards.news.bbsId, config.load().boards.notice.bbsId], ['114350', '114347']);
  await assert.rejects(h['school:setOwn']({ sysId: 'zzz' }), /학교 목록에 없는 학교/);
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
