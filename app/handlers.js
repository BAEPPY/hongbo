'use strict';
/**
 * 화면이 부르는 일들. Electron 없이도 돌 수 있게 순수 Node 로 두고, 창·파일 고르기 같은 것은 deps 로 받습니다.
 *   createHandlers(deps) → { handlers, scheduler, dispose }
 *   handlers[name](payload) → Promise<결과>
 * 화면에서 온 값은 믿지 않습니다: 바꿀 수 있는 설정 경로를 정해 두고, 값의 모양을 확인합니다.
 */
const fs = require('fs');
const config = require('../lib/config');
const archive = require('../lib/archive');
const directory = require('../lib/directory');
const ss = require('../lib/schoolsite');
const scan = require('../lib/scan');
const browser = require('../lib/browser');
const { createSession } = require('../lib/http');
const activity = require('../lib/activity');
const folders = require('../lib/folders');
const { createScheduler } = require('./scheduler');

const text = (max = 200) => v => { if (typeof v !== 'string' || v.length > max) throw new Error('쓸 수 없는 값입니다.'); return v.trim(); };
const oneOf = list => v => { if (!list.includes(v)) throw new Error('쓸 수 없는 값입니다: ' + v); return v; };
const number = (min, max) => v => { const n = Number(v); if (v === '' || v == null || !Number.isFinite(n) || n < min || n > max) throw new Error('쓸 수 없는 값입니다: ' + v); return n; };
const bool = v => { if (typeof v !== 'boolean') throw new Error('쓸 수 없는 값입니다: ' + v); return v; };
const digits = v => { if (!/^\d{1,12}$/.test(String(v))) throw new Error('쓸 수 없는 값입니다: ' + v); return String(v); };

/** 화면에서 바꿀 수 있는 설정과 그 값의 모양. 여기에 없는 경로는 바꿀 수 없습니다. (암호를 넣는 항목은 없습니다.) */
const SETTABLE = [
  [/^school\.(name|short|phone|principal)$/, text(60)],
  [/^boards\.(news|notice)\.name$/, text(40)],
  [/^boards\.(news|notice)\.(mi|bbsId)$/, digits],
  [/^boards\.(news|notice)\.photos$/, oneOf(['attach', 'body', 'both'])],
  [/^collect\.everyHours$/, number(1, 48)],
  [/^login\.method$/, oneOf(['cert', 'member'])],
  [/^login\.(portalId|certUser|expectName)$/, text(60)],
  [/^login\.extend$/, bool],
  [/^login\.waitMinutes$/, number(1, 30)],
  [/^login\.extendMinutes$/, number(5, 60)],
  [/^login\.extendMaxHours$/, number(1, 12)],
  [/^login\.idleMinutes$/, number(1, 60)],
  [/^photoRoot$/, text(500)],
  [/^provider$/, oneOf(['anthropic', 'openai', 'gemini'])],
  [/^providers\.(anthropic|openai|gemini)\.model$/, text(80)],
  [/^draft\.(recentExamples|ownExamples)$/, number(0, 30)]
];

function shortNameOf(name) {
  return String(name || '').replace(/초등학교$/, '초').replace(/중학교$/, '중').replace(/고등학교$/, '고');
}
function checkBoards(boards) {
  if (!Array.isArray(boards) || !boards.length) throw new Error('읽을 게시판을 하나 이상 골라 주세요.');
  if (boards.length > 3) throw new Error('게시판은 3개까지 고를 수 있습니다.');
  return boards.map(b => {
    if (!b || typeof b.name !== 'string' || !b.name.trim() || !/^\d{1,12}$/.test(String(b.mi)) || !/^\d{1,12}$/.test(String(b.bbsId))) throw new Error('게시판을 다시 골라 주세요.');
    return { name: b.name.trim().slice(0, 40), mi: String(b.mi), bbsId: String(b.bbsId) };
  });
}
function checkSchool(p) {
  if (!p || !/^[A-Za-z0-9_-]{1,40}$/.test(String(p.sysId)) || typeof p.name !== 'string' || !p.name.trim()) throw new Error('학교를 다시 골라 주세요.');
  return { sysId: String(p.sysId), name: p.name.trim().slice(0, 60), boards: checkBoards(p.boards) };
}
const pad = n => String(n).padStart(2, '0');

/** 화면에서 온 글자: 문자열이어야 하고 너무 길면 안 된다 */
function str(v, max, what) {
  if (v == null) return '';
  if (typeof v !== 'string') throw new Error('쓸 수 없는 값입니다.');
  if (v.length > max) throw new Error(`${what}이(가) 너무 깁니다 (${max.toLocaleString('ko-KR')}자까지).`);
  return v;
}
function paths(v) {
  if (v == null) return [];
  if (!Array.isArray(v) || v.length > 200 || v.some(p => typeof p !== 'string' || p.length > 1000)) throw new Error('쓸 수 없는 값입니다.');
  return v;
}

function createHandlers(deps = {}) {
  const emit = deps.emit || (() => {});
  const makeCheck = deps.createCheck || (cfg => require('../lib/check').createCheck(cfg));
  let check = null;
  let last = null;
  let draftingName = null;                                    // 초안은 한 번에 하나만 만든다. 만드는 동안 그 활동은 잠근다
  const notWhileDrafting = name => { if (draftingName !== null && draftingName === String(name)) throw new Error('초안을 만드는 중입니다. 끝난 뒤에 해 주세요.'); };
  const preparing = new Set();                                // 사진을 넣거나 준비하는 중인 활동
  /** 한 활동의 사진 준비는 한 번에 하나만. 초안을 만드는 중이거나 이미 준비 중이면 받지 않는다. */
  const whilePreparing = async (name, fn) => {
    notWhileDrafting(name);
    const key = String(name);
    if (preparing.has(key)) throw new Error('사진을 준비하는 중입니다. 끝난 뒤에 다시 눌러 주세요.');
    preparing.add(key);
    try { return await fn(); } finally { preparing.delete(key); }
  };
  const pickedPaths = new Set();                              // [사진 고르기] 창에서 사용자가 고른 경로. 이것만 복사한다
  const choices = (photos, descs, photosAt) => {
    if (!Array.isArray(photos) || photos.length > 99 || (descs != null && typeof descs !== 'object')) throw new Error('쓸 수 없는 값입니다.');
    const d = {};
    for (const [k, v] of Object.entries(descs || {})) d[k] = str(v, 100, '사진 설명');
    return { photos, descs: d, photosAt: photosAt == null ? null : str(photosAt, 40, '사진 묶음') };
  };
  // 사이트에 보내는 일은 한 줄로 세워 하나씩 한다 (수집과 "한 번 읽기"가 겹치지 않게)
  let queue = Promise.resolve();
  const inLine = fn => { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p; };
  const session = () => createSession({ delayMs: config.load().collect.delayMs });
  /** 화면에 보내는 설정 요약. 프로그램이 저장해 둔 키를 "환경 변수"라고 표시하지 않는다. */
  const summary = () => {
    const out = config.summary();
    for (const id of Object.keys(out.providers)) if (deps.keys && deps.keys.isFromStore && deps.keys.isFromStore(id)) out.providers[id].fromEnv = false;
    return out;
  };

  async function runScan() {
    emit('scan:state', { running: true });
    try {
      const cfg = config.load();
      const r = await scan.runScan(cfg, {});
      last = Object.assign({ digest: scan.formatDigest(r, cfg) }, r);
      emit('scan:done', last);
      return last;
    } finally { emit('scan:state', { running: false }); }
  }
  // 우리 학교 글 전체 읽기(한 시간쯤 걸리는 일)는 뒤에서 돌고, 그동안 주기 수집은 쉰다
  const fill = { running: false, stop: false, stopped: false, board: null, page: 0, totalPages: null, saved: 0, bodies: 0, errors: 0, error: null, job: null };
  const fillStatus = () => {
    const cfg = config.load();
    return { running: fill.running, stopped: fill.stopped, board: fill.board, page: fill.page, totalPages: fill.totalPages, saved: fill.saved, bodies: fill.bodies, errors: fill.errors, error: fill.error,
      news: scan.readAllState(cfg, 'news'), notice: scan.readAllState(cfg, 'notice') };
  };
  async function runFill(restart) {
    const names = { news: '학교소식', notice: '공지사항' };
    try {
      for (const key of ['news', 'notice']) {                 // 학교소식 제목을 먼저(금방 끝남), 그다음 공지사항 본문
        if (fill.stop) { fill.stopped = true; break; }
        const cfg = config.load();
        fill.board = key; fill.page = 0;
        const r = await scan.readAll(cfg, key, { restart, shouldStop: () => fill.stop,
          onProgress: p => { fill.page = p.page; fill.totalPages = p.totalPages; emit('backfill:progress', Object.assign(fillStatus(), { saved: fill.saved + p.saved, bodies: fill.bodies + p.bodies })); } });
        fill.saved += r.saved || 0; fill.bodies += r.bodies || 0; fill.errors += r.errors || 0;
        if (r.totalPages) fill.totalPages = r.totalPages;
        if (r.stopped) { fill.stopped = true; break; }
        if (r.error) { fill.error = `${names[key]}: ${r.error}`; break; }
      }
    } catch (e) { fill.error = (e && e.message) || String(e); }
    fill.running = false;
    emit('backfill:done', fillStatus());
  }
  const scheduler = deps.scheduler || createScheduler({ everyHours: config.load().collect.everyHours, run: () => (fill.running ? Promise.resolve(last) : inLine(runScan)) });

  function collectSummary() {
    const cfg = config.load();
    const own = last && last.own;
    const key2 = k => cfg.school.sysId + '/' + cfg.boards[k].bbsId;
    return {
      newsList: own ? (own.news.error || 'ok') : '확인 안 함',
      noticeList: own ? (own.notice.error || 'ok') : '확인 안 함',
      noticeBody: archive.boardAccess(key2('notice')) || '확인 안 함',
      newsBody: archive.boardAccess(key2('news')) || '확인 안 함'
    };
  }
  const ensureCheck = () => { if (!check) check = makeCheck(config.load()); return check; };

  const handlers = {
    'app:info': async () => ({ version: deps.appVersion || require('../package.json').version, home: config.home(), hasBrowserProfile: fs.existsSync(browser.profileDir()) }),

    'config:get': async () => summary(),
    'config:set': async ({ path, value } = {}) => {
      const rule = SETTABLE.find(([re]) => re.test(String(path || '')));
      if (!rule) throw new Error('바꿀 수 없는 설정입니다: ' + path);
      config.setPath(path, rule[1](value));
      return summary();
    },
    'config:setKey': async ({ provider, key } = {}) => {
      await deps.keys.save(provider, key);
      await deps.keys.loadIntoEnv();
      return { ok: true };
    },
    'config:pickPhotoRoot': async () => {
      const dir = deps.pickFolder ? await deps.pickFolder() : null;
      if (dir) config.save({ photoRoot: dir });
      return summary();
    },

    'schools:search': async ({ q, level } = {}) => directory.search(String(q || '').slice(0, 40), { level: level || undefined, limit: 50 }),
    'schools:refresh': async () => inLine(async () => {
      const schools = await directory.fetchAll({ session: session() });
      if (!schools.length) throw new Error('학교 목록을 읽지 못했습니다.');
      directory.saveUser(schools);
      return { count: schools.length };
    }),
    'schools:boards': async ({ sysId } = {}) => inLine(async () => {
      try {
        if (!/^[A-Za-z0-9_-]{1,40}$/.test(String(sysId))) throw new Error('학교를 다시 골라 주세요.');
        const boards = await ss.fetchBoards(sysId, { session: session() });
        return { boards, suggested: ss.suggestBoards(boards) };
      } catch (e) { return { boards: [], suggested: [], error: e.message }; }
    }),
    /**
     * 우리 학교 바꾸기. 학교ID 와 두 게시판 번호가 따로 놀지 않게, 두 게시판이 모두 정해졌을 때만 한꺼번에 바꾼다.
     *   이름이 "학교소식"·"공지사항"인 게시판이 다 있으면 바로 바꾸고 { changed: true },
     *   없는 것이 있으면 아무것도 바꾸지 않고 { changed: false, needsPick, boards } 를 돌려준다 → 화면에서 골라 boards 와 함께 다시 부른다.
     */
    'school:setOwn': async ({ sysId, boards } = {}) => inLine(async () => {
      const school = directory.find(String(sysId || ''));
      if (!school) throw new Error('학교 목록에 없는 학교입니다: ' + sysId);
      let menu;
      try { menu = await ss.fetchBoards(school.sysId, { session: session() }); }
      catch (e) { throw new Error('그 학교의 게시판을 읽지 못해 학교를 바꾸지 않았습니다: ' + e.message); }
      if (!menu.length) throw new Error('그 학교의 게시판을 찾지 못해 학교를 바꾸지 않았습니다.');
      const pick = {};
      for (const [key, name] of [['news', '학교소식'], ['notice', '공지사항']]) {
        const want = boards && boards[key] && String(boards[key].bbsId);
        const hit = want ? menu.find(b => b.bbsId === want) : menu.find(b => b.name === name);
        if (want && !hit) throw new Error('그 학교의 게시판이 아닙니다. 게시판을 다시 골라 주세요.');
        if (hit) pick[key] = { name: hit.name, mi: hit.mi, bbsId: hit.bbsId };
      }
      const needsPick = ['news', 'notice'].filter(k => !pick[k]);
      if (needsPick.length) return { changed: false, needsPick, found: pick, boards: menu, school: { sysId: school.sysId, name: school.name } };
      if (pick.news.bbsId === pick.notice.bbsId) throw new Error('두 게시판을 서로 다른 것으로 골라 주세요.');
      const cfg = config.load();
      config.save({
        school: { name: school.name, short: shortNameOf(school.name), phone: school.phone || '', sysId: school.sysId, principal: cfg.school.sysId === school.sysId ? cfg.school.principal : '' },
        boards: { news: pick.news, notice: pick.notice }
      });
      return Object.assign({ changed: true }, summary());
    }),

    'follow:add': async (p) => {
      const school = checkSchool(p);
      const cfg = config.load();
      const rest = cfg.follow.filter(f => f.sysId !== school.sysId);
      if (rest.length >= cfg.collect.followMax) throw new Error(`계속 읽는 학교는 ${cfg.collect.followMax}곳까지입니다`);
      config.save({ follow: rest.concat([school]) });
      return config.load().follow;
    },
    'follow:remove': async ({ sysId } = {}) => {
      config.save({ follow: config.load().follow.filter(f => f.sysId !== sysId) });
      return config.load().follow;
    },
    'school:readOnce': async (p) => { const school = checkSchool(p); return inLine(() => scan.readSchoolOnce(config.load(), school)); },

    'scan:run': async () => {
      if (fill.running) throw new Error('우리 학교 글을 전체 읽는 중입니다. 끝나거나 멈춘 뒤에 수집할 수 있습니다.');
      return scheduler.runNow();
    },

    'backfill:start': async ({ restart } = {}) => {
      if (!fill.running) {
        Object.assign(fill, { running: true, stop: false, stopped: false, board: null, page: 0, saved: 0, bodies: 0, errors: 0, error: null });
        fill.job = inLine(() => runFill(!!restart));
      }
      return fillStatus();
    },
    'backfill:stop': async () => { if (fill.running) fill.stop = true; return fillStatus(); },
    'backfill:status': async () => fillStatus(),
    'scan:last': async () => last,
    'scan:more': async ({ board } = {}) => { const cfg = config.load(); config.ownBoard(cfg, board); return inLine(() => scan.readMore(cfg, board)); },

    'archive:list': async (q = {}) => archive.list(Object.assign({}, q, { limit: Math.min(Number(q && q.limit) || 100, 500) })),
    'archive:get': async ({ key } = {}) => archive.get(String(key || '')),

    /* ── 활동: 새 활동 → 초안 → 고치기 → 승인 → 복사 ── */
    'activities:list': async () => { const cfg = config.load(); activity.checkPhotoRoot(cfg); return folders.listActivities(cfg).map(a => ({ name: a.name, date: a.date, target: a.target, activity: a.activity,
      state: a.state, photoCount: a.photoCount, hasMemo: a.hasMemo, title: a.draft ? a.draft.title : null })); },
    'activity:pickPhotos': async () => {
      const got = deps.pickFiles ? await deps.pickFiles() : [];
      for (const p of got) pickedPaths.add(p);
      return { paths: got };
    },
    'activity:create': async (p = {}) => {
      const input = { date: str(p.date, 10, '날짜'), target: str(p.target, 40, '대상'), activity: str(p.activity, 80, '활동명'), detail: str(p.detail, 20000, '내용'), photos: paths(p.photos) };
      if (input.photos.some(x => !pickedPaths.has(x))) throw new Error('사진은 [사진 고르기]로 고른 것만 넣을 수 있습니다.');
      activity.safeFolderName(input);                           // 사진 폴더를 만들기 전에 날짜·활동명부터 확인
      const root = activity.ensurePhotoRoot(config.load(), deps.defaultPhotoRoot || require('path').join(config.home(), '홍보사진'));
      const made = activity.create(root.cfg, input);
      pickedPaths.clear();
      return { detail: activity.detail(root.cfg, made.name), skipped: made.skipped, photoRootCreated: root.created ? root.cfg.photoRoot : null };
    },
    'activity:get': async ({ name } = {}) => activity.detail(config.load(), name),
    'activity:saveMemo': async ({ name, text } = {}) => activity.saveMemo(config.load(), name, str(text, 20000, '메모')),
    'activity:addPhotos': async ({ name } = {}) => {
      const cfg = config.load();
      activity.dirOf(cfg, name);
      return whilePreparing(name, async () => {
        const picked = deps.pickFiles ? await deps.pickFiles() : [];
        const r = activity.addPhotos(cfg, name, picked);
        const detail = r.added ? await activity.preparePhotos(cfg, name, {}) : activity.detail(cfg, name);
        return { detail, added: r.added, skipped: r.skipped };
      });
    },
    'activity:prepare': async ({ name } = {}) => whilePreparing(name, () => activity.preparePhotos(config.load(), name, {})),   // 사진은 AI 로 보내지 않는다
    'activity:draft': async ({ name, note, rank } = {}) => {
      if (draftingName !== null) throw new Error('초안을 만드는 중입니다. 끝난 뒤에 다시 눌러 주세요.');
      if (preparing.has(String(name))) throw new Error('사진을 준비하는 중입니다. 끝난 뒤에 다시 눌러 주세요.');
      const clean = { note: str(note, 500, '고칠 점'), rank: rank === true };
      draftingName = String(name);
      try { return await activity.makeDraft(config.load(), name, clean); }
      finally { draftingName = null; }
    },
    'activity:saveDraft': async ({ name, title, body } = {}) => { notWhileDrafting(name); return activity.saveDraft(config.load(), name, { title: str(title, 200, '제목'), body: str(body, 20000, '본문') }); },
    'activity:savePicks': async ({ name, photos, descs, photosAt } = {}) => { notWhileDrafting(name); return activity.savePicks(config.load(), name, choices(photos, descs, photosAt)); },
    'activity:approve': async ({ name, title, body, photos, descs, photosAt } = {}) => {
      notWhileDrafting(name);
      return activity.approve(config.load(), name, Object.assign({ title: str(title, 200, '제목'), body: str(body, 20000, '본문') }, choices(photos, descs, photosAt)));
    },
    'activity:unapprove': async ({ name } = {}) => { notWhileDrafting(name); return activity.unapprove(config.load(), name); },
    'activity:thumb': async ({ name, index } = {}) => activity.thumb(config.load(), name, index),
    'activity:openFolder': async ({ name, upload } = {}) => {
      const cfg = config.load();
      if (!upload) { if (deps.openPath) await deps.openPath(activity.dirOf(cfg, name)); return { ok: true }; }
      const f = activity.postFolder(cfg, name);              // 승인했으면 승인한 사진만 모은 폴더
      if (deps.openPath) await deps.openPath(f.dir);
      return { ok: true, approvedOnly: f.approvedOnly, count: f.count };
    },
    // 화면이 묻는 예/아니오. 화면의 confirm() 은 Windows 에서 입력란이 먹통이 되는 일이 있어 주 프로세스의 창으로 묻는다
    'ui:confirm': async ({ message } = {}) => {
      if (typeof message !== 'string') throw new Error('쓸 수 없는 값입니다.');
      return deps.confirm ? (await deps.confirm(str(message, 500, '물음'))) === true : true;
    },
    'clipboard:write': async ({ text } = {}) => {
      if (typeof text !== 'string') throw new Error('쓸 수 없는 값입니다.');
      if (deps.copyText) deps.copyText(str(text, 200000, '복사할 글'));
      return { ok: true };
    },

    'check:start': async ({ board } = {}) => { config.ownBoard(config.load(), board); return ensureCheck().start(board); },
    'check:poll': async () => (check ? check.poll() : { loginState: 'unknown', certDialogSeen: false }),
    'check:capture': async ({ board } = {}) => {
      config.ownBoard(config.load(), board);
      const b = await ensureCheck().capture(board);
      return { ok: true, loginState: b.loginState, writeFormFound: !!(b.writeForm && b.writeForm.found) };   // 화면 구조 전체는 화면으로 보내지 않는다
    },
    'check:save': async () => {
      const d = new Date();
      const name = `홍보도우미-진단보고서-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.txt`;
      const report = ensureCheck().report(collectSummary());
      return deps.saveFile ? deps.saveFile(name, report) : null;
    },
    'check:stop': async () => { if (check) { const c = check; check = null; await c.stop(); } return { ok: true }; }
  };

  return {
    handlers, scheduler,
    /** 전체 읽기가 끝날 때까지 기다린다 (시험과 종료 처리용) */
    async backfillDone() { if (fill.job) await fill.job; },
    async dispose() { scheduler.stop(); fill.stop = true; await handlers['check:stop'](); }
  };
}

module.exports = { createHandlers, SETTABLE };
