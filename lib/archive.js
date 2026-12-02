'use strict';
/**
 * 학교소식 보관함: 학교 홈페이지에서 읽은 글을 학교·게시판별로 모아 둡니다.
 *
 *   <홈>/archive/school-index.json                               글 목록과 게시판별 본문 읽기 상태
 *   <홈>/archive/school/<학교ID>/<게시판ID>/YYYY-MM/<글번호>.json  글 하나 (제목, 날짜, 본문, 첨부 이름)
 *
 * 글의 열쇠는 "학교ID/게시판ID/글번호"입니다 (예: halla-e/114347/40782343).
 * 예전 판이 교육청 게시판에서 모은 자료(archive/index.json, archive/jje/)는 읽지도 지우지도 않습니다.
 * 다른 학교 글은 주제·문체 참고용입니다. 우리 글의 사실은 언제나 메모에서만 옵니다.
 */
const fs = require('fs');
const path = require('path');
const config = require('./config');

const TOPICS = [
  ['진로', /진로|직업|꿈/], ['안전', /안전|재난|대피|소방|교통/], ['독서·인문', /독서|책|도서|인문|글쓰기|토론/], ['예술', /미술|음악|합창|공연|예술|국악|연극|오케스트라/],
  ['체육·스포츠', /체육|스포츠|운동|육상|축구|씨름|수영|달리기|런|줄넘기/], ['환경·생태', /환경|생태|바다|텃밭|숲|기후|자연|농장/], ['다문화·세계', /다문화|세계|글로벌|외국|국제/],
  ['학부모', /학부모|가족|보호자/], ['교원 연수', /교원|교사|연수|장학|컨설팅/], ['캠페인', /캠페인|주간/], ['대회·수상', /대회|수상|우승|메달|입상|표창/],
  ['건강·급식', /건강|급식|흡연|금연|영양|성교육|비만/], ['인성·인권', /인성|인권|폭력|예방|존중|배려|평화/], ['디지털·AI', /디지털|AI|인공지능|코딩|SW|소프트웨어|스마트폰|미디어|로봇/],
  ['과학·수학', /과학|수학|실험|메이커|발명/], ['전통·명절', /추석|송편|명절|전통|한복|세배|제주어|제주문화/], ['학생자치', /학생회|자치|선거|임원|다모임/], ['현장체험', /현장|체험학습|나들이|탐방|수학여행/],
  ['유·초 이음', /유치원|이음|유아/], ['특수교육', /특수|통합교육/]
];

function topicsOf(text) {
  const out = [];
  for (const [name, re] of TOPICS) if (re.test(text || '')) out.push(name);
  return out;
}

function root() { return path.join(config.home(), 'archive'); }
function indexFile() { return path.join(root(), 'school-index.json'); }

const EMPTY = () => ({ posts: {}, boardAccess: {}, lastScanAt: null });
const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES']);
/** 잠깐 멈춤 (동기). Windows 에서 백신 등이 파일을 잠깐 잡고 있을 때 다시 해 보려고 씁니다. */
function pause(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }
function retryBusy(fn) {
  for (let i = 0; ; i++) {
    try { return fn(); } catch (e) { if (!BUSY.has(e.code) || i >= 4) throw e; pause(40 * (i + 1)); }
  }
}

// 묶어서 저장하는 동안에는 목록을 메모리에 들고 있다가 한 번에 씁니다.
let batchDepth = 0;
let cache = null;
let dirty = false;

function loadIndex() {
  let text;
  try { text = retryBusy(() => fs.readFileSync(indexFile(), 'utf8')); }
  catch (e) {
    if (e.code === 'ENOENT') return EMPTY();
    throw new Error('보관함 목록을 읽지 못했습니다: ' + e.message);        // 잠깐 못 읽는 것을 "비어 있음"으로 치면 다음 저장이 목록을 덮어써 버린다
  }
  try {
    const i = JSON.parse(text);
    if (i && i.posts && typeof i.posts === 'object') return Object.assign(EMPTY(), i);
  } catch (e) { /* 아래에서 처리 */ }
  // 깨진 목록: 지우지 않고 옆에 옮겨 둔 뒤 빈 목록으로 시작한다 (글 파일들은 그대로 있다)
  try { fs.renameSync(indexFile(), indexFile() + '.broken-' + Date.now()); } catch (e) { /* 옮기지 못해도 계속 */ }
  return EMPTY();
}
function readIndex() { return cache || loadIndex(); }

/** 임시 파일에 쓴 뒤 이름을 바꿉니다. 쓰는 도중에 꺼져도 목록 파일이 반쯤 쓰인 채 남지 않습니다. */
function writeNow(idx) {
  fs.mkdirSync(root(), { recursive: true });
  const tmp = indexFile() + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(idx, null, 1), 'utf8');
  try { retryBusy(() => fs.renameSync(tmp, indexFile())); }
  catch (e) { try { fs.unlinkSync(tmp); } catch (e2) { /* 무시 */ } throw new Error('보관함 목록을 저장하지 못했습니다: ' + e.message); }
}
function writeIndex(idx) {
  if (batchDepth > 0) { cache = idx; dirty = true; return; }
  writeNow(idx);
}

/**
 * 묶어서 저장: fn 안에서 하는 저장은 목록 파일을 끝에 한 번만 씁니다(글 파일은 그때그때 씀).
 * fn 이 실패해도 그때까지 넣은 것은 목록에 남깁니다.
 */
async function batch(fn) {
  if (batchDepth === 0) { cache = loadIndex(); dirty = false; }
  batchDepth++;
  try { return await fn(); }
  finally {
    batchDepth--;
    if (batchDepth === 0) {
      const idx = cache, wasDirty = dirty;
      cache = null; dirty = false;
      if (wasDirty) writeNow(idx);
    }
  }
}

function keyOf(p) { return `${p.sysId}/${p.bbsId}/${p.nttSn}`; }
const safe = s => String(s).replace(/[^\w.-]/g, '_');
function fileFor(post) {
  const ym = (post.date || '0000-00').slice(0, 7);
  return path.join(root(), 'school', safe(post.sysId), safe(post.bbsId), ym, safe(post.nttSn) + '.json');
}

function get(key) {
  const e = readIndex().posts[key];
  if (!e) return null;
  try { return JSON.parse(fs.readFileSync(path.join(root(), e.file), 'utf8')); } catch (err) { return null; }
}
function has(key) { return !!readIndex().posts[key]; }

/** 글 하나 저장(있으면 덧씌움). 이미 본문이 있는 글을 본문 없는 것으로 덮지는 않습니다. */
function save(post) {
  const idx = readIndex();
  const key = keyOf(post);
  const prev = get(key) || {};
  const rec = Object.assign({}, prev, post, { key, savedAt: new Date(Date.now()).toISOString() });
  if (!post.body && prev.body) Object.assign(rec, { body: prev.body, paragraphs: prev.paragraphs, files: prev.files, bodyImages: prev.bodyImages });
  rec.pinned = !!rec.pinned;
  if (!rec.topics || !rec.topics.length) rec.topics = topicsOf(rec.title);
  const file = fileFor(rec);
  const old = idx.posts[key] && path.join(root(), idx.posts[key].file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(rec, null, 1), 'utf8');
  if (old && old !== file) { try { fs.unlinkSync(old); } catch (e) { /* 날짜가 바뀌어 옮긴 경우 */ } }
  idx.posts[key] = { key, sysId: rec.sysId, bbsId: rec.bbsId, nttSn: rec.nttSn, school: rec.school, board: rec.board, title: rec.title, date: rec.date, pinned: rec.pinned, topics: rec.topics, hasBody: !!rec.body, file: path.relative(root(), file) };
  writeIndex(idx);
  return rec;
}

const DENIED_DAYS = 7;
/**
 * 게시판의 본문 읽기 상태: 'ok' | 'denied'(로그인해야 읽힘) | undefined(아직 모름). key2 는 "학교ID/게시판ID".
 * 'denied' 는 7일 뒤에 "모름"으로 돌아가 다시 확인합니다(학교가 게시판 설정을 바꿨을 수 있으므로).
 */
function boardAccess(key2) {
  const idx = readIndex();
  const v = idx.boardAccess[key2];
  if (v !== 'denied') return v;
  const at = (idx.boardAccessAt || {})[key2];
  return at && Date.now() - new Date(at).getTime() > DENIED_DAYS * 86400000 ? undefined : v;
}
function setBoardAccess(key2, value) {
  const idx = readIndex();
  idx.boardAccess[key2] = value;
  idx.boardAccessAt = idx.boardAccessAt || {};
  idx.boardAccessAt[key2] = new Date(Date.now()).toISOString();
  writeIndex(idx);
}

const norm = s => String(s || '').replace(/\s+/g, '');
function schoolMatches(entry, q) {
  if (!q) return true;
  const a = norm(entry.school), b = norm(q);
  return a === b || a.startsWith(b) || a.replace(/등학교$/, '').replace(/학교$/, '') === b.replace(/등학교$/, '').replace(/학교$/, '');
}

/** 목록 조회 (날짜 내림차순, 같으면 글번호 내림차순) */
function list(q = {}) {
  return Object.values(readIndex().posts)
    .filter(e => !q.sysId || e.sysId === q.sysId)
    .filter(e => !q.notSysId || e.sysId !== q.notSysId)
    .filter(e => !q.bbsId || e.bbsId === q.bbsId)
    .filter(e => schoolMatches(e, q.school))
    .filter(e => !q.board || e.board === q.board)
    .filter(e => !q.since || (e.date || '') >= q.since)
    .filter(e => !q.until || (e.date || '') <= q.until)
    .filter(e => !q.topic || (e.topics || []).includes(q.topic))
    .filter(e => q.hasBody == null || e.hasBody === q.hasBody)
    .filter(e => q.pinned == null || !!e.pinned === q.pinned)
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || Number(b.nttSn) - Number(a.nttSn))
    .slice(0, q.limit || 50);
}

function schools() {
  const counts = {};
  for (const e of Object.values(readIndex().posts)) counts[e.school] = (counts[e.school] || 0) + 1;
  return Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko')).map(([school, count]) => ({ school, count }));
}

function stats(q = {}) {
  const items = list(Object.assign({ limit: 100000 }, q));
  const bySchool = {}, byTopic = {}, byDate = {};
  for (const e of items) {
    bySchool[e.school] = (bySchool[e.school] || 0) + 1;
    for (const t of e.topics || []) byTopic[t] = (byTopic[t] || 0) + 1;
    byDate[e.date] = (byDate[e.date] || 0) + 1;
  }
  const top = o => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ name: k, count: v }));
  return { total: items.length, schools: Object.keys(bySchool).length, bySchool: top(bySchool), byTopic: top(byTopic), byDate: top(byDate).sort((a, b) => b.name.localeCompare(a.name)), from: items.length ? items[items.length - 1].date : null, to: items.length ? items[0].date : null };
}

/** 글 하나를 글 엔진 예시 형식으로 (본문이 없거나 문단이 모자라면 null) */
function exampleOf(p, minParagraphs = 2) {
  if (!p || !p.body) return null;
  const body = p.body.replace(/\n?○\s*관련\s*사진.*$/s, '').trim();     // "○ 관련사진 4매. 끝." 은 예시에서 뺀다
  const paras = body.split(/\n\s*\n/).filter(Boolean);
  if (paras.length < minParagraphs) return null;
  return `─── ${p.school} · ${p.date}${p.topics && p.topics.length ? ' · ' + p.topics.slice(0, 3).join('·') : ''} ───\n제목: ${p.title}\n${paras.join('\n\n')}`;
}

/**
 * 글 엔진 예시 형식으로 내보내기.
 *   ─── 학교명 · 날짜 · 주제 ───
 *   제목: …
 *   본문 문단 …
 * 본문이 있는 글만, 최신순으로 max 개.
 */
function exportExamples(q = {}) {
  const items = list(Object.assign({ limit: 100000 }, q, { hasBody: true }));
  const out = [];
  for (const e of items) {
    if (out.length >= (q.max || 20)) break;
    const ex = exampleOf(get(e.key), q.minParagraphs || 2);
    if (ex) out.push(ex);
  }
  return out.join('\n\n');
}

module.exports = { root, readIndex, writeIndex, batch, keyOf, save, has, get, list, boardAccess, setBoardAccess, schools, stats, exampleOf, exportExamples, topicsOf, TOPICS };
