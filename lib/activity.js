'use strict';
/**
 * 활동: 프로그램의 [활동] 화면이 하는 일을 한데 묶었습니다.
 *
 *   새 활동 만들기(폴더 + 메모.txt + 사진 복사) → 초안 만들기 → 제목·본문 고치기 → 사진 고르기·설명 → 승인
 *
 * 하는 일 자체는 기존 모듈이 합니다(folders·memo·photos·draft·post). 여기서는 화면에 맞게 묶고, 오류를 화면용 문구로 바꿉니다.
 * 사진은 "사진 판정"을 켰을 때만 AI 회사로 갑니다. 초안을 만들 때 가는 것은 메모의 글자뿐입니다.
 *
 * 활동 폴더의 .hongbo/ 에 두는 것(이 파일이 더하는 것):
 *   activity.json  새 활동을 만들 때 적은 날짜·대상·활동명 (폴더 이름을 다시 풀어 읽다가 틀리지 않게)
 *   picks.json     올리려고 체크한 사진의 파일 이름 (승인이 풀리거나 사진을 더 넣어도 남는다 — 뺀 사진이 다시 체크되지 않게)
 *   descs.json     적어 둔 사진 설명 (파일 이름별)
 */
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const config = require('./config');
const folders = require('./folders');
const memo = require('./memo');
const photos = require('./photos');
const draftMod = require('./draft');
const post = require('./post');
const engine = require('./engine/api');
const providers = require('./engine/providers');

const IMAGE_RE = /\.(jpe?g|png|webp)$/i;
const OUT_RE = /^\d{2}\.jpg$/;
const MEMO_NAMES = ['메모.txt', 'memo.txt', '메모.md', 'memo.md', '내용.txt'];
const POST_DIR = '올릴 사진';
const defaultDesc = post.defaultDesc;
const lf = s => String(s == null ? '' : s).replace(/\r\n?/g, '\n');

/** 폴더 이름 "YYYY-MM-DD 대상 활동명". 폴더 이름에 못 쓰는 글자는 빈칸으로 바꿉니다. */
function safeFolderName({ date, target, activity }) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || '').trim());
  const ok = m && (() => { const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])); return d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]); })();
  if (!ok) throw new Error('날짜를 확인해 주세요. (예: 2026-11-28)');
  const clean = s => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').trim();
  const act = clean(activity);
  if (!act) throw new Error('활동명을 적어 주세요.');
  return [m[0], clean(target), act].filter(Boolean).join(' ').slice(0, 80).replace(/[. ]+$/, '');   // 자른 끝이 점·빈칸이면 Windows 가 폴더를 못 연다
}

/** 정해 둔 사진 폴더가 지금 보이는지. USB·네트워크 드라이브가 빠졌을 때 몰래 다른 폴더를 쓰지 않고 알린다. */
function checkPhotoRoot(cfg) {
  if (!cfg.photoRoot) return false;
  let ok = false;
  try { ok = fs.statSync(cfg.photoRoot).isDirectory(); } catch (e) { ok = false; }
  if (!ok) throw new Error(`사진 폴더를 찾을 수 없습니다: ${cfg.photoRoot} (USB·네트워크 드라이브라면 연결한 뒤 다시 해 주세요. 폴더를 바꾸려면 [설정]에서 사진 폴더를 다시 골라 주세요.)`);
  return true;
}

/** 사진 폴더가 정해져 있지 않으면 fallbackDir 를 만들어 쓴다. */
function ensurePhotoRoot(cfg, fallbackDir) {
  if (checkPhotoRoot(cfg)) return { cfg, created: false };
  fs.mkdirSync(fallbackDir, { recursive: true });
  return { cfg: config.save({ photoRoot: fallbackDir }), created: true };
}

/** 화면에서 온 활동 이름 → 폴더. 사진 폴더 바로 아래의 폴더만 허용한다. */
function dirOf(cfg, name) {
  const fail = () => { throw new Error('활동을 찾을 수 없습니다: ' + name); };
  const n = String(name == null ? '' : name);
  if (!n || !cfg.photoRoot || /[\\/]/.test(n) || n === '.' || n === '..') fail();
  const dir = path.join(cfg.photoRoot, n);
  if (path.dirname(dir) !== path.resolve(cfg.photoRoot) && path.dirname(dir) !== cfg.photoRoot) fail();
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) fail();
  return dir;
}

function copyPhotos(dir, paths) {
  const skipped = [];
  let added = 0;
  for (const p of paths || []) {
    const base = path.basename(String(p || ''));
    let ok = false;
    try { ok = IMAGE_RE.test(base) && fs.statSync(p).isFile(); } catch (e) { ok = false; }
    if (!ok) { skipped.push(base); continue; }               // heic 등 못 쓰는 파일, 없는 파일
    const ext = path.extname(base), stem = base.slice(0, base.length - ext.length);
    let target = path.join(dir, base);
    for (let i = 2; fs.existsSync(target); i++) target = path.join(dir, `${stem} (${i})${ext}`);
    try { fs.copyFileSync(p, target); added++; }
    catch (e) {                                               // 뽑힌 USB, 내려받지 않은 클라우드 파일
      try { fs.unlinkSync(target); } catch (e2) { /* 만들어지지 않았으면 무시 */ }
      skipped.push(base);
    }
  }
  return { added, skipped };
}

/** 새 활동: 폴더와 메모.txt 를 만들고 사진을 복사한다. */
function create(cfg, p) {
  if (!cfg.photoRoot) throw new Error('사진 폴더가 정해지지 않았습니다. [설정]에서 사진 폴더를 골라 주세요.');
  const name = safeFolderName(p);
  const dir = path.join(cfg.photoRoot, name);
  if (fs.existsSync(dir)) throw new Error('같은 이름의 활동이 이미 있습니다: ' + name);
  fs.mkdirSync(dir, { recursive: true });
  const one = s => String(s || '').replace(/\s+/g, ' ').trim();
  const target = one(p.target), detail = lf(p.detail).trim();
  const lines = [];
  if (target) lines.push('대상: ' + target);
  if (detail) lines.push('내용:', detail);
  fs.writeFileSync(path.join(dir, '메모.txt'), lines.length ? lines.join('\n') + '\n' : '', 'utf8');
  folders.setState(dir, 'activity', { date: String(p.date).trim(), target, activity: one(p.activity) });
  const { skipped } = copyPhotos(dir, p.photos);
  return { name, skipped };
}

/** 승인한 사진만 "올릴 사진" 폴더에 있게 맞춘다. 승인이 없으면 폴더를 비우고 지운다. */
function syncPostFolder(dir) {
  const out = path.join(dir, POST_DIR);
  const approved = folders.state(dir, 'approved');
  const files = approved && Array.isArray(approved.photos) ? approved.photos.filter(p => OUT_RE.test(path.basename(p)) && fs.existsSync(p)) : [];
  try {
    if (fs.existsSync(out)) for (const old of fs.readdirSync(out)) if (OUT_RE.test(old)) fs.unlinkSync(path.join(out, old));
    if (files.length) {
      fs.mkdirSync(out, { recursive: true });
      for (const p of files) fs.copyFileSync(p, path.join(out, path.basename(p)));
    } else if (fs.existsSync(out) && !fs.readdirSync(out).length) fs.rmdirSync(out);
    return { ok: true, out, count: files.length };
  } catch (e) {                                               // 사진이 다른 프로그램에서 열려 있어 못 지울 때
    return { ok: false, out, count: files.length };
  }
}

/**
 * 사진이 늘거나 줄어 번호가 바뀌면 승인을 푼다(승인은 번호로 적혀 있다).
 * 고른 사진과 설명은 파일 이름으로 적혀 있어 그대로 둔다: 뺀 사진은 빠진 채로, 새로 들어온 사진은 체크하지 않은 채로 보인다.
 */
function dropApproval(dir) {
  folders.clearState(dir, 'approved');
  syncPostFolder(dir);
}

/** 사진 더 넣기. 사진이 바뀌면 사진 준비와 승인을 다시 해야 한다. */
function addPhotos(cfg, name, paths) {
  const dir = dirOf(cfg, name);
  const r = copyPhotos(dir, paths);
  if (r.added) { folders.clearState(dir, 'photos'); dropApproval(dir); }
  return r;
}

function usageText(u) {
  if (!u) return '';
  return `입력 ${(u.inputTokens || 0).toLocaleString('ko-KR')} · 출력 ${(u.outputTokens || 0).toLocaleString('ko-KR')} 토큰${typeof u.usd === 'number' ? ' · 약 $' + u.usd.toFixed(3) : ''}${u.modelLabel || u.providerLabel ? ' · ' + (u.modelLabel || u.providerLabel) : ''}`;   // 모델 이름에 회사 이름이 들어 있어 하나만 적는다
}

/**
 * 메모 + 새 활동 때 적어 둔 대상·활동명 → 글에 쓸 대상·활동명과 빠진 항목.
 * 메모에 적은 것이 먼저, 그다음 새 활동 때 적은 것. 프로그램으로 만들지 않은 폴더는 폴더 이름에서 읽는다.
 */
function formOf(dir) {
  const text = lf(folders.readMemo(dir)).replace(/\s+$/, '');
  const built = memo.buildForm(path.basename(dir), text, {});
  let typed = folders.state(dir, 'activity');
  try { if (typed && safeFolderName(typed) !== path.basename(dir)) typed = null; } catch (e) { typed = null; }   // 탐색기에서 폴더 이름을 바꿨으면 바뀐 이름을 따른다
  let target = built.form.target, activity = built.form.activity;
  if (typed) {
    const m = memo.parseMemo(text);
    target = String(m.target || typed.target || '').trim();
    activity = String(m.activity || typed.activity || built.form.activity || '').trim();
  }
  const missing = [];
  if (!target) missing.push('대상');
  if (!activity) missing.push('활동명');
  if (!built.form.detail) missing.push('내용');
  return { text, target, activity, missing };
}

const nameOf = p => p.srcName || path.basename(p.src || '');
const srcNames = ph => (ph && Array.isArray(ph.photos) ? ph.photos.map(nameOf) : []);

/** 게시용 사본이 지금 폴더의 사진과 맞는지. 사진을 넣거나 뺐으면(프로그램 밖에서도) 맞지 않는다. */
function preparedState(dir) {
  const files = folders.listPhotoFiles(dir).map(p => path.basename(p));
  const ph = folders.state(dir, 'photos');
  const sameFiles = ph && (Array.isArray(ph.sources) ? ph.sources.length === files.length && ph.sources.every((n, i) => n === files[i]) : srcNames(ph).length === files.length);
  const prepared = !!(files.length && ph && Array.isArray(ph.photos) && sameFiles && ph.photos.every(p => fs.existsSync(p.out)));
  return { files, ph, prepared };
}

/** 화면에 보낼 활동 하나의 모습 */
function detail(cfg, name) {
  const dir = dirOf(cfg, name);
  const d = folders.describe(dir);
  const f = formOf(dir);
  const { files, ph, prepared } = preparedState(dir);
  const approved = d.approved;
  const saved = folders.state(dir, 'descs') || {};
  const picks = folders.state(dir, 'picks');
  const pickedOuts = approved ? approved.photos
    : !prepared ? []
      : picks && Array.isArray(picks.names) ? ph.photos.filter(p => picks.names.includes(nameOf(p))).map(p => p.out)   // 사용자가 고른 것
        : ph.picked;                                                                                                  // 아직 고른 적이 없으면 추천
  const list = prepared ? ph.photos.map(p => {
    const at = approved ? approved.photos.indexOf(p.out) : -1;
    return {
      index: p.index, name: nameOf(p), picked: pickedOuts.includes(p.out),
      desc: (at >= 0 && approved.photoDescs && approved.photoDescs[at]) || saved[nameOf(p)] || defaultDesc(f.activity || d.name, p.index),
      faceCloseup: !!(p.analysis && p.analysis.facesCloseup), blurry: !!(p.analysis && p.analysis.blurry), caption: (p.analysis && p.analysis.caption) || ''
    };
  }) : [];
  const skipped = prepared && Array.isArray(ph.skipped) ? ph.skipped : [];
  const indexOfOut = out => { const hit = ph && ph.photos ? ph.photos.find(p => p.out === out) : null; return hit ? hit.index : 0; };
  return {
    name: d.name, date: d.date, target: f.target, activity: f.activity, state: d.state, photoCount: files.length,
    memo: { text: f.text, missing: f.missing },
    draft: d.draft ? {
      title: d.draft.title || '', body: d.draft.body || '', createdAt: d.draft.createdAt || null, editedAt: d.draft.editedAt || null,
      usageText: usageText(d.draft.usage), truncated: !!d.draft.truncated, warnings: d.draft.warnings || [],
      stale: lf(d.draft.memoText).replace(/\s+$/, '') !== f.text                                       // 초안을 만든 뒤 메모가 바뀜
    } : null,
    photos: list,
    photosPrepared: prepared,
    photosAt: prepared ? (ph.preparedAt || null) : null,          // 화면이 본 사진 묶음의 표. 체크·승인을 보낼 때 함께 보내 사진이 바뀌지 않았는지 확인한다
    photoProblems: { unreadable: skipped.filter(s => s.reason === 'unreadable').map(s => s.name), over: skipped.filter(s => s.reason === 'limit').length },
    approved: approved ? { approvedAt: approved.approvedAt, photos: approved.photos.map(indexOfOut), photoDescs: approved.photoDescs || [] } : null
  };
}

function saveMemo(cfg, name, text) {
  const dir = dirOf(cfg, name);
  const existing = MEMO_NAMES.find(n => fs.existsSync(path.join(dir, n)));
  fs.writeFileSync(path.join(dir, existing || '메모.txt'), lf(text).replace(/\s+$/, '') + '\n', 'utf8');
  return detail(cfg, name);
}

/**
 * 게시용 사본(upload/)을 만든다. 사진이 없으면 아무것도 하지 않는다. rank 면 사진을 AI 로 보내 얼굴 크게 나옴·흐림을 판정한다.
 * 사진이 달라져 번호가 바뀌었으면 승인을 푼다 — 승인한 번호가 다른 사진을 가리키지 않게.
 */
async function preparePhotos(cfg, name, o = {}) {
  const dir = dirOf(cfg, name);
  if (folders.listPhotoFiles(dir).length) {
    const rank = !!o.rank;
    const before = srcNames(folders.state(dir, 'photos'));
    await photos.prepare(dir, cfg, { rank, provider: cfg.provider, apiKey: rank ? config.apiKey(cfg.provider, cfg) : '', model: config.model(cfg.provider, cfg) });
    const after = srcNames(folders.state(dir, 'photos'));
    if (before.length !== after.length || before.some((n, i) => n !== after[i])) dropApproval(dir);
  }
  return detail(cfg, name);
}

/** 화면에 보일 작은 사진 (게시용 사본을 줄인 것) */
async function thumb(cfg, name, index) {
  const dir = dirOf(cfg, name);
  const n = Number(index);
  const file = Number.isInteger(n) && n >= 1 && n <= photos.MAX_PHOTOS ? path.join(dir, 'upload', String(n).padStart(2, '0') + '.jpg') : '';
  if (!file || !fs.existsSync(file)) throw new Error('사진을 찾을 수 없습니다: ' + index);
  const buf = await sharp(file).resize({ width: 320, height: 320, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 70 }).toBuffer();
  return 'data:image/jpeg;base64,' + buf.toString('base64');
}

/** AI 호출 오류를 화면용 문구로 */
function friendly(err, providerId) {
  let msg = '';
  try { msg = engine.describeError(err, providerId); } catch (e) { msg = (err && err.message) || String(err); }
  const raw = msg + ' ' + ((err && err.message) || '') + ' ' + ((err && err.cause && err.cause.code) || '');
  if (/인터넷 연결을 확인|접속하지 못했습니다|fetch failed|Connection error|ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN/i.test(raw)) {
    return 'AI 회사에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요(학교망에서 막혀 있을 수도 있습니다).';
  }
  return msg || '초안을 만들지 못했습니다.';
}

/**
 * 초안 만들기. 사진 준비가 안 됐으면 먼저 준비한다(사진이 없어도 초안은 만든다).
 * note(고칠 점)가 있고 초안이 이미 있으면 지금 초안을 함께 보내 그 글을 고치게 한다. 없으면 메모만으로 새로 쓴다.
 */
async function makeDraft(cfg, name, o = {}) {
  const dir = dirOf(cfg, name);
  const first = formOf(dir);
  if (first.missing.length) throw new Error(`메모에 ${first.missing.join('·')}을 적어 주세요.`);
  const providerId = providers.get(cfg.provider).id;
  if (!config.apiKey(providerId, cfg)) throw new Error('[설정]에서 AI 키를 먼저 넣어 주세요.');
  if (o.rank || !detail(cfg, name).photosPrepared) {
    try { await preparePhotos(cfg, name, { rank: o.rank }); } catch (e) { /* 사진 준비가 안 돼도 글은 만든다. 화면에서 사진 준비가 안 된 것으로 보인다 */ }
  }
  const f = formOf(dir);                                      // 사진을 준비하는 사이에 메모가 저장됐을 수 있어 다시 읽는다
  if (f.missing.length) throw new Error(`메모에 ${f.missing.join('·')}을 적어 주세요.`);
  const note = o.note ? String(o.note).trim() : '';
  const cur = folders.state(dir, 'draft');
  try {
    await draftMod.makeDraft(dir, cfg, { note, previous: note && cur ? { title: cur.title, body: cur.body } : null, form: { target: f.target, activity: f.activity } });
  } catch (e) { throw new Error(friendly(e, providerId)); }
  syncPostFolder(dir);                                        // 새 초안이 생기면 승인이 풀린다
  return detail(cfg, name);
}

function saveDraft(cfg, name, patch) {
  const dir = dirOf(cfg, name);
  draftMod.updateDraft(dir, { title: patch && patch.title, body: patch && patch.body });
  syncPostFolder(dir);                                        // 글을 고치면 승인이 풀린다
  return detail(cfg, name);
}

/**
 * 화면에서 온 사진 번호·설명을 지금 준비된 사진에 맞는 것만 남긴다.
 * 화면이 본 사진 묶음(photosAt)이 지금 것과 다르거나 준비가 낡았으면 받지 않는다 — 같은 번호가 다른 사진일 수 있다.
 */
function cleanChoices(dir, sel) {
  const { files, ph, prepared } = preparedState(dir);
  if (!files.length) throw new Error('사진이 없습니다. [사진 더 넣기]로 넣어 주세요.');
  if (!prepared || (sel && sel.photosAt != null && sel.photosAt !== ph.preparedAt)) {
    throw new Error('사진이 바뀌었습니다. ' + (prepared ? '' : '[사진 준비]를 누른 뒤 ') + '올릴 사진을 다시 확인해 주세요.');
  }
  const byIndex = new Map(ph.photos.map(p => [p.index, nameOf(p)]));
  const indexes = [...new Set((sel && Array.isArray(sel.photos) ? sel.photos : []).map(Number).filter(n => byIndex.has(n)))].sort((a, b) => a - b);
  const descs = {}, descsByName = {};
  for (const [k, v] of Object.entries((sel && sel.descs) || {})) {
    const t = String(v == null ? '' : v).trim().slice(0, 100);
    if (t && byIndex.has(Number(k))) { descs[Number(k)] = t; descsByName[byIndex.get(Number(k))] = t; }
  }
  return { indexes, descs, names: indexes.map(n => byIndex.get(n)), descsByName };
}
/** 고른 사진과 적은 설명을 파일 이름으로 적어 둔다. */
function rememberChoices(dir, c) {
  folders.setState(dir, 'picks', { names: c.names });
  folders.setState(dir, 'descs', c.descsByName);
}

/** 승인하기 전에 체크·설명을 바꿀 때마다 기억해 둔다. */
function savePicks(cfg, name, sel = {}) {
  const dir = dirOf(cfg, name);
  if (folders.state(dir, 'approved')) throw new Error('승인한 뒤에는 바꿀 수 없습니다. [승인 취소]를 누른 뒤에 바꿔 주세요.');
  rememberChoices(dir, cleanChoices(dir, sel));
  return detail(cfg, name);
}

/** 승인: 제목·본문·고른 사진·사진 설명을 고정한다. */
function approve(cfg, name, sel = {}) {
  const dir = dirOf(cfg, name);
  const c = cleanChoices(dir, sel);
  if (!c.indexes.length) throw new Error('올릴 사진을 한 장 이상 골라 주세요. (사진이 없으면 [사진 더 넣기]로 넣어 주세요)');
  const actName = formOf(dir).activity || path.basename(dir);
  const descs = {};
  for (const n of c.indexes) descs[n] = c.descs[n] || defaultDesc(actName, n);   // 적지 않은 설명은 "활동명 사진 N"
  post.approve(dir, cfg, { title: sel.title, body: sel.body, photos: c.indexes.map(String), descs });
  rememberChoices(dir, c);                                    // 승인이 풀려도 고른 사진과 적어 둔 설명(적은 것만)은 남긴다
  syncPostFolder(dir);
  return detail(cfg, name);
}

function unapprove(cfg, name) {
  const dir = dirOf(cfg, name);
  post.unapprove(dir);
  syncPostFolder(dir);
  return detail(cfg, name);
}

/**
 * 직접 올릴 때 열 폴더. 승인했으면 승인한 사진만 모은 "올릴 사진" 폴더(화면의 번호 그대로),
 * 아직 승인 전이면 게시용 사본 전체(upload).
 */
function postFolder(cfg, name) {
  const dir = dirOf(cfg, name);
  const s = syncPostFolder(dir);
  if (!s.ok) throw new Error('"올릴 사진" 폴더를 정리하지 못했습니다. 그 폴더의 사진을 열어 둔 프로그램을 닫고 다시 눌러 주세요.');
  if (s.count) return { dir: s.out, approvedOnly: true, count: s.count };
  const upload = path.join(dir, 'upload');
  const count = fs.existsSync(upload) ? fs.readdirSync(upload).filter(n => OUT_RE.test(n)).length : 0;
  if (!count) throw new Error('게시용 사진이 아직 없습니다. [초안 만들기]를 누르면 만들어집니다.');
  return { dir: upload, approvedOnly: false, count };
}

module.exports = { safeFolderName, checkPhotoRoot, ensurePhotoRoot, dirOf, create, addPhotos, detail, saveMemo, preparePhotos, thumb, makeDraft, saveDraft, savePicks, approve, unapprove, postFolder, defaultDesc };
