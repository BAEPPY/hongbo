'use strict';
/**
 * 수집: 학교 홈페이지에서 새 글을 모아 보관하고, 요약 JSON 과 한국어 요약문을 만듭니다.
 *
 *   우리 학교   학교소식 게시판은 목록(제목·날짜)만, 공지사항 게시판은 본문까지 읽습니다.
 *              (같은 홍보글이 두 게시판에 올라가는데, 학교소식은 로그인해야 본문이 열리고 공지사항은 로그인 없이 열립니다.)
 *   고른 학교   사용자가 "계속 읽기"로 넣어 둔 학교의 게시판 목록 1쪽과, 로그인 없이 읽히는 본문 몇 건.
 *
 * 로그인 없이 읽히는 것만 읽습니다. 첨부 파일과 사진은 읽지 않습니다.
 * 다른 학교 글은 "주제·문체 참고"용입니다. 그 내용을 우리 글에 옮겨 쓰지 않습니다.
 */
const ss = require('./schoolsite');
const config = require('./config');
const folders = require('./folders');
const archive = require('./archive');
const { createSession } = require('./http');

const norm = s => String(s || '').replace(/\s+|[.,·'"“”‘’!?~…\-–—()\[\]<>:]/g, '').toLowerCase();
function bigrams(s) { const out = new Set(); for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2)); return out; }
/** 두 제목이 얼마나 닮았는지 0~1 (띄어쓰기·문장부호 차이는 무시) */
function similar(a, b) {
  const A = norm(a), B = norm(b);
  if (!A || !B) return 0;
  if (A.includes(B) || B.includes(A)) return 1;
  const x = bigrams(A), y = bigrams(B);
  let both = 0; for (const g of x) if (y.has(g)) both++;
  return (2 * both) / (x.size + y.size);
}
/** 같은 글을 두 게시판에 올린 것으로 볼 만큼 제목이 같은지. (같은 동아리의 다른 대회 소식처럼 닮기만 한 제목은 다른 글입니다.) */
function sameTitle(a, b) { return similar(a, b) >= 0.85; }

function daysAgo(ymd) {
  if (!ymd) return null;
  return Math.round((Date.now() - new Date(ymd + 'T00:00:00').getTime()) / 86400000);
}

function setPerPage(key2, n) {
  const idx = archive.readIndex();
  idx.perPage = idx.perPage || {};
  if (idx.perPage[key2] === n) return;
  idx.perPage[key2] = n;
  archive.writeIndex(idx);
}

/** 글 보기에서 보관할 것. 본문이 비어 있어도(첨부만 있는 글) 읽어 봤다는 표시(viewedAt)는 남긴다. */
function viewFields(v) {
  return Object.assign({ files: v.files, bodyImages: v.bodyImages, viewedAt: new Date(Date.now()).toISOString() }, v.body ? { body: v.body, paragraphs: v.paragraphs } : {});
}

/**
 * 본문 읽기 도우미. 게시판이 "로그인해야 읽힘"인지 신중하게 판단합니다.
 *   - 처음 보는 게시판: 서로 다른 글 두 개가 연달아 막혀야 "로그인 필요"로 적는다.
 *   - 읽히던 게시판: 글 하나가 막힌 것은 그 글의 실패로 치고, 한 번도 읽히지 않은 채 세 번 연달아 막히면 그때 바꾼다.
 * view() 는 { fields, hasBody } 를 돌려주거나, 게시판이 막혔으면 { blocked: true }, 그 글만 실패면 던진다.
 */
function makeViewer(f, board, key2, session) {
  let access = archive.boardAccess(key2);
  let deniedRun = 0, okRun = 0;
  return {
    get access() { return access; },
    async view(nttSn) {
      if (access === 'denied') return { blocked: true };
      const v = await f.fetchView(board, nttSn, { session });
      if (v.denied) {
        deniedRun++;
        if (okRun === 0 && deniedRun >= (access === 'ok' ? 3 : 2)) {
          access = 'denied';
          archive.setBoardAccess(key2, 'denied');
          return { blocked: true };
        }
        throw new Error('열람권한이 없다는 응답');
      }
      okRun++; deniedRun = 0;
      if (access !== 'ok') { access = 'ok'; archive.setBoardAccess(key2, 'ok'); }
      return { fields: viewFields(v), hasBody: !!v.body };   // 지워진 글(missing)도 "읽어 본 글"로 남겨 다시 읽지 않는다
    }
  };
}

/**
 * 게시판 하나에서 새 글을 모아 보관한다.
 * @param {{sysId:string, school:string, name:string, mi:string, bbsId:string, maxPages:number, maxBodies:number, startPage?:number, keepGoing?:boolean}} target
 *        maxBodies 가 0 이면 본문을 읽지 않는다. keepGoing 이면 새 글이 없는 쪽을 만나도 멈추지 않는다(과거 글 더 읽기).
 * @param {{session?:object, fetchers?:{fetchList?:Function, fetchView?:Function}}} o
 */
async function collectBoard(target, o = {}) {
  const f = Object.assign({ fetchList: ss.fetchList, fetchView: ss.fetchView }, o.fetchers || {});
  const session = o.session || createSession();
  const board = { sysId: target.sysId, mi: target.mi, bbsId: target.bbsId };
  const key2 = target.sysId + '/' + target.bbsId;
  const result = { newPosts: [], bodies: 0, bodyAccess: 'none', pages: 0, error: null };
  const start = target.startPage || 1;
  const fresh = [];

  try {
    for (let p = start; p < start + Math.max(1, target.maxPages || 1); p++) {
      const r = await f.fetchList(board, p, { session });
      result.pages++;
      if (r.kind === 'unknown') { result.error = '이 게시판은 읽지 못했습니다'; break; }
      if (!r.items.length) break;
      if (p === 1) setPerPage(key2, r.items.filter(it => !it.pinned).length || r.items.length);
      const newOnes = r.items.filter(it => !archive.has(archive.keyOf({ sysId: target.sysId, bbsId: target.bbsId, nttSn: it.nttSn })) && !fresh.some(x => x.nttSn === it.nttSn));
      fresh.push(...newOnes);
      if (!target.keepGoing && !newOnes.some(it => !it.pinned)) break;      // 이 쪽에 새 글이 없으면 그 뒤도 본 글 (늘 맨 위에 있는 고정 글은 빼고 판단)
    }
  } catch (e) { result.error = e.message; }

  // 본문: 한도 안에서 고정 글보다 보통 글(최근 글)을 먼저 읽는다.
  // 새 글을 읽고 한도가 남으면, 예전에 본문을 못 읽은 글(실패했거나 한도에 걸린 글)을 최근 것부터 다시 읽는다.
  const wantBodies = (target.maxBodies || 0) > 0;
  const viewer = makeViewer(f, board, key2, session);
  const bodyOf = new Map();
  let failed = 0, failMsg = '', tried = 0;
  const readBody = async nttSn => {
    if (viewer.access === 'denied' || tried >= target.maxBodies) return false;
    tried++;
    try {
      const r = await viewer.view(nttSn);
      if (r.blocked) return false;
      bodyOf.set(nttSn, r.fields);
      if (r.hasBody) result.bodies++;                                    // 첨부만 있는 글은 본문 수에 세지 않는다
    } catch (e) { failed++; failMsg = failMsg || e.message; }
    return true;
  };
  const backlog = [];
  if (wantBodies) {
    for (const it of fresh.slice().sort((a, b) => Number(a.pinned) - Number(b.pinned))) if (!(await readBody(it.nttSn))) break;
    if (viewer.access !== 'denied' && tried < target.maxBodies) {
      const waiting = archive.list({ sysId: target.sysId, bbsId: target.bbsId, hasBody: false, limit: 500 })
        .filter(e => !fresh.some(x => x.nttSn === e.nttSn))
        .sort((a, b) => Number(a.pinned) - Number(b.pinned))
        .filter(e => { const rec = archive.get(e.key); return rec && !rec.viewedAt; });
      for (const e of waiting) { if (!(await readBody(e.nttSn))) break; if (bodyOf.has(e.nttSn)) backlog.push(e.nttSn); }
    }
    result.bodyAccess = viewer.access || 'none';
  }
  if (failed) result.error = [result.error, `본문 읽기 실패(${failed}건): ${failMsg}`].filter(Boolean).join(' / ');

  await archive.batch(async () => {
    for (const it of fresh) {
      const rec = archive.save(Object.assign({
        sysId: target.sysId, bbsId: target.bbsId, nttSn: it.nttSn, school: target.school, board: target.name,
        title: it.title, date: it.date, pinned: !!it.pinned, url: ss.viewUrl(board, it.nttSn)
      }, it.photoDesc ? { photoDesc: it.photoDesc } : {}, bodyOf.get(it.nttSn) || {}));
      result.newPosts.push({ key: rec.key, title: rec.title, date: rec.date, hasBody: !!rec.body });
    }
    for (const nttSn of backlog) archive.save(Object.assign({ sysId: target.sysId, bbsId: target.bbsId, nttSn }, bodyOf.get(nttSn)));
  });
  return result;
}

/** 학교소식에는 있는데 공지사항에 같은 제목이 없는 최근 글. 공지사항을 읽어 둔 기간(가장 오래된 보통 글의 날짜 뒤)만 본다. */
function missingOnNotice(cfg) {
  const sysId = cfg.school.sysId;
  const notice = archive.list({ sysId, bbsId: cfg.boards.notice.bbsId, limit: 100000 });
  const covered = notice.filter(e => !e.pinned && e.date).map(e => e.date).sort()[0];
  if (!covered) return [];
  return archive.list({ sysId, bbsId: cfg.boards.news.bbsId, limit: 100000 })
    .filter(n => n.date > covered && daysAgo(n.date) != null && daysAgo(n.date) <= 21)
    .filter(n => !notice.some(x => sameTitle(x.title, n.title)))
    .map(n => ({ title: n.title, date: n.date, nttSn: n.nttSn }));
}

async function readSchool(cfg, school, o, errors) {
  const boards = [];
  for (const b of school.boards || []) {
    const r = await collectBoard({ sysId: school.sysId, school: school.name, name: b.name, mi: b.mi, bbsId: b.bbsId, maxPages: 1,
      maxBodies: o.fetchBodies === false ? 0 : cfg.collect.followMaxBodies }, o);
    if (r.error && errors) errors.push(`${school.name} ${b.name}: ${r.error}`);
    boards.push(Object.assign({ name: b.name }, r));
  }
  return { sysId: school.sysId, name: school.name, boards };
}

/** [이 학교 글 읽기]: 계속 읽는 목록에 넣지 않고 한 번 읽는다. */
async function readSchoolOnce(cfg, school, o = {}) {
  const session = o.session || createSession({ delayMs: cfg.collect.delayMs });
  return readSchool(cfg, school, Object.assign({}, o, { session }));
}

/** [과거 글 더 읽기]: 우리 학교 게시판에서 보관해 둔 쪽 다음부터 3쪽. */
async function readMore(cfg, key, o = {}) {
  const b = config.ownBoard(cfg, key);
  const key2 = b.sysId + '/' + b.bbsId;
  const perPage = (archive.readIndex().perPage || {})[key2] || 10;
  const have = archive.list({ sysId: b.sysId, bbsId: b.bbsId, pinned: false, limit: 100000 }).length;
  const session = o.session || createSession({ delayMs: cfg.collect.delayMs });
  return collectBoard(Object.assign({}, b, { startPage: Math.floor(have / perPage) + 1, maxPages: 3, keepGoing: true,
    maxBodies: key === 'notice' ? cfg.collect.maxBodies : 0 }), { session, fetchers: o.fetchers });
}

/* ── 우리 학교 글 전체 읽기 ───────────────────────────────────────────
 * 우리 학교 게시판을 처음부터 끝까지 한 번 읽어 둡니다(사용자가 눌렀을 때만, 다른 학교는 하지 않음).
 * 요청 사이 쉬는 시간은 평소와 같고, 멈췄다가 이어 읽을 수 있습니다. 공지사항은 본문까지, 학교소식은 제목만.
 */
function readAllState(cfg, key) {
  const b = config.ownBoard(cfg, key);
  return Object.assign({ nextPage: 1, done: false, totalPages: null, finishedAt: null }, (archive.readIndex().backfill || {})[b.sysId + '/' + b.bbsId]);
}
function setReadAllState(key2, patch) {
  const idx = archive.readIndex();
  idx.backfill = idx.backfill || {};
  idx.backfill[key2] = Object.assign({}, idx.backfill[key2], patch);
  archive.writeIndex(idx);
}

/**
 * @param {object} cfg
 * @param {'news'|'notice'} key
 * @param {{restart?:boolean, shouldStop?:Function, onProgress?:Function, session?:object, fetchers?:object}} o
 * @returns {Promise<{done:boolean, already:boolean, stopped:boolean, pages:number, saved:number, bodies:number, errors:number, error:string|null, totalPages:number|null}>}
 */
async function readAll(cfg, key, o = {}) {
  const b = config.ownBoard(cfg, key);
  const board = { sysId: b.sysId, mi: b.mi, bbsId: b.bbsId };
  const key2 = b.sysId + '/' + b.bbsId;
  const state = readAllState(cfg, key);
  const result = { done: false, already: false, stopped: false, pages: 0, saved: 0, bodies: 0, errors: 0, error: null, totalPages: state.totalPages };
  if (state.done && !o.restart) return Object.assign(result, { done: true, already: true });

  const f = Object.assign({ fetchList: ss.fetchList, fetchView: ss.fetchView }, o.fetchers || {});
  const session = o.session || createSession({ delayMs: cfg.collect.delayMs });
  const wantBodies = key === 'notice';
  const stop = () => !!(o.shouldStop && o.shouldStop());
  const viewer = makeViewer(f, board, key2, session);
  let page = o.restart ? 1 : state.nextPage || 1;
  try {
    pages: for (;;) {
      if (stop()) { result.stopped = true; break; }
      const r = await f.fetchList(board, page, { session });
      if (r.kind === 'unknown') { result.error = '이 게시판은 읽지 못했습니다'; break; }
      if (!r.items.length) { result.done = true; break; }
      const perPage = r.items.filter(it => !it.pinned).length || r.items.length;
      if (r.total) result.totalPages = Math.ceil(r.total / perPage);
      let halted = false;
      await archive.batch(async () => {                       // 목록 파일은 한 쪽에 한 번만 쓴다
        for (const it of r.items) {
          const prev = archive.get(archive.keyOf({ sysId: b.sysId, bbsId: b.bbsId, nttSn: it.nttSn }));
          const needView = wantBodies && viewer.access !== 'denied' && !(prev && (prev.body || prev.viewedAt));
          if (prev && !needView) continue;                    // 이미 보관했고 더 읽을 것이 없는 글 (쪽마다 다시 나오는 고정 글 포함)
          if (stop()) { halted = true; return; }              // 쪽을 다 읽지 못했으니 다음에 이 쪽부터
          let extra = {};
          if (needView) {
            try {
              const v = await viewer.view(it.nttSn);
              if (!v.blocked) { extra = v.fields; if (v.hasBody) result.bodies++; }
            } catch (e) { result.errors++; }
          }
          archive.save(Object.assign({ sysId: b.sysId, bbsId: b.bbsId, nttSn: it.nttSn, school: b.school, board: b.name,
            title: it.title, date: it.date, pinned: !!it.pinned, url: ss.viewUrl(board, it.nttSn) }, it.photoDesc ? { photoDesc: it.photoDesc } : {}, extra));
          result.saved++;
        }
      });
      if (halted) { result.stopped = true; break pages; }
      result.pages++;
      page++;
      setReadAllState(key2, { nextPage: page, done: false, totalPages: result.totalPages });
      if (o.onProgress) o.onProgress({ board: key, page: page - 1, totalPages: result.totalPages, saved: result.saved, bodies: result.bodies, errors: result.errors });
    }
  } catch (e) { result.error = e.message; }
  if (result.done) setReadAllState(key2, { nextPage: 1, done: true, totalPages: result.totalPages, finishedAt: new Date(Date.now()).toISOString() });
  return result;
}

/**
 * @param {object} cfg
 * @param {{only?:'own'|'all', maxPages?:number, fetchBodies?:boolean, session?:object, fetchers?:object}} o  fetchers 는 시험용 대체 함수
 */
async function runScan(cfg, o = {}) {
  const session = o.session || createSession({ delayMs: cfg.collect.delayMs });
  const opts = { session, fetchers: o.fetchers, fetchBodies: o.fetchBodies };
  const before = archive.readIndex();
  const errors = [];
  const maxPages = o.maxPages || cfg.collect.maxPages;

  const own = { school: cfg.school.name };
  for (const key of ['news', 'notice']) {
    const b = config.ownBoard(cfg, key);
    own[key] = await collectBoard(Object.assign({}, b, { maxPages, maxBodies: key === 'notice' && o.fetchBodies !== false ? cfg.collect.maxBodies : 0 }), opts);
    if (own[key].error) errors.push(`${b.school} ${b.name}: ${own[key].error}`);
  }
  own.missingOnNotice = missingOnNotice(cfg);

  const follow = [];
  if (o.only !== 'own') for (const school of cfg.follow || []) follow.push(await readSchool(cfg, school, opts, errors));

  const scannedAt = new Date(Date.now()).toISOString();
  const stats = archive.stats({});
  const result = {
    scannedAt,
    lastScanAt: before.lastScanAt,
    own,
    follow,
    archive: { total: stats.total, schools: stats.schools, from: stats.from, to: stats.to },
    activities: folders.listActivities(cfg).map(a => ({ name: a.name, date: a.date, state: a.state, photoCount: a.photoCount, hasMemo: a.hasMemo })),
    errors
  };
  const idx = archive.readIndex();
  idx.lastScanAt = scannedAt;
  archive.writeIndex(idx);
  return result;
}

const KD = ['일', '월', '화', '수', '목', '금', '토'];
function kdate(ymd) { if (!ymd) return '?'; const [y, m, d] = ymd.split('-').map(Number); return `${m}/${d}(${KD[new Date(y, m - 1, d).getDay()]})`; }
/** 컴퓨터 시간대와 상관없이 한국 시간 기준의 월·일·요일 */
function kst(iso) { return new Date(new Date(iso).toLocaleString('en-US', { timeZone: 'Asia/Seoul' })); }
const shortName = s => String(s || '').replace(/등학교$/, '').replace(/초등$/, '초');

/** 사람이 읽는 요약문 (채팅으로 그대로 보낼 수 있는 길이) */
function formatDigest(r, cfg) {
  const short = (cfg && cfg.school && cfg.school.short) || shortName(r.own.school) || '우리 학교';
  const newsName = (cfg && cfg.boards && cfg.boards.news.name) || '학교소식';
  const noticeName = (cfg && cfg.boards && cfg.boards.notice.name) || '공지사항';
  const L = [];
  const now = kst(r.scannedAt);
  L.push(`[학교 홈페이지 수집 · ${now.getMonth() + 1}월 ${now.getDate()}일(${KD[now.getDay()]})]`);
  const n1 = r.own.news.newPosts.length, n2 = r.own.notice.newPosts.length;
  if (!n1 && !n2 && r.lastScanAt) L.push(`${short}: 지난 수집 뒤 새 글 없음`);
  else L.push(`${short}: ${newsName} 새 글 ${n1}건 · ${noticeName} 새 글 ${n2}건${r.own.notice.bodies ? `(본문 ${r.own.notice.bodies}건)` : ''}`);
  if (r.own.missingOnNotice.length) {
    L.push(`${noticeName}에 아직 없는 ${newsName} ${r.own.missingOnNotice.length}건:`);
    for (const p of r.own.missingOnNotice.slice(0, 6)) L.push(`  - ${kdate(p.date)} ${p.title}`);
  }
  const followed = [];
  for (const s of r.follow) for (const b of s.boards) if (b.newPosts.length) followed.push(`${shortName(s.name)} ${b.name} ${b.newPosts.length}건`);
  if (followed.length) L.push('고른 학교: ' + followed.join(', '));
  L.push(`보관함 누적 ${r.archive.total.toLocaleString('ko-KR')}건/${r.archive.schools}개교`);
  const fresh = r.activities.filter(a => a.state === 'new');
  const drafted = r.activities.filter(a => a.state === 'drafted' || a.state === 'approved');
  if (fresh.length) L.push('사진 폴더의 새 활동: ' + fresh.map(a => `「${a.name}」(사진 ${a.photoCount}장${a.hasMemo ? ', 메모 있음' : ', 메모 없음'})`).join(', ') + ' → "초안 만들어 줘"');
  if (drafted.length) L.push('초안이 있는 활동: ' + drafted.map(a => `「${a.name}」(${a.state === 'approved' ? '승인됨, 올리기 대기' : '승인 대기'})`).join(', '));
  if (r.errors.length) L.push('확인 못 한 것: ' + r.errors.join(' / '));
  return L.join('\n');
}

module.exports = { runScan, collectBoard, readSchoolOnce, readMore, readAll, readAllState, missingOnNotice, formatDigest, similar, sameTitle };
