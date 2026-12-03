'use strict';
/**
 * 활동: 프로그램의 [활동] 화면이 하는 일을 한데 묶었습니다.
 *
 *   새 활동 만들기(폴더 + 메모.txt + 사진 복사) → 초안 만들기 → 제목·본문 고치기 → 사진 고르기·설명 → 승인
 *
 * 하는 일 자체는 기존 모듈이 합니다(folders·memo·photos·draft·post). 여기서는 화면에 맞게 묶고, 오류를 화면용 문구로 바꿉니다.
 * 사진은 "사진 판정"을 켰을 때만 AI 회사로 갑니다. 초안을 만들 때 가는 것은 메모의 글자뿐입니다.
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
const MEMO_NAMES = ['메모.txt', 'memo.txt', '메모.md', 'memo.md', '내용.txt'];
const defaultDesc = post.defaultDesc;

/** 폴더 이름 "YYYY-MM-DD 대상 활동명". 폴더 이름에 못 쓰는 글자는 빈칸으로 바꿉니다. */
function safeFolderName({ date, target, activity }) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || '').trim());
  const ok = m && (() => { const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])); return d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]); })();
  if (!ok) throw new Error('날짜를 확인해 주세요. (예: 2026-11-28)');
  const clean = s => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').trim();
  const act = clean(activity);
  if (!act) throw new Error('활동명을 적어 주세요.');
  return [m[0], clean(target), act].filter(Boolean).join(' ').slice(0, 80).trim();
}

/** 사진 폴더가 정해져 있지 않으면(또는 없어졌으면) fallbackDir 를 만들어 쓴다. */
function ensurePhotoRoot(cfg, fallbackDir) {
  if (cfg.photoRoot && fs.existsSync(cfg.photoRoot) && fs.statSync(cfg.photoRoot).isDirectory()) return { cfg, created: false };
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
    fs.copyFileSync(p, target);
    added++;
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
  const lines = [];
  const target = String(p.target || '').trim(), detail = String(p.detail || '').replace(/\r\n?/g, '\n').trim();
  if (target) lines.push('대상: ' + target);
  if (detail) lines.push('내용:', detail);
  fs.writeFileSync(path.join(dir, '메모.txt'), lines.length ? lines.join('\n') + '\n' : '', 'utf8');
  const { skipped } = copyPhotos(dir, p.photos);
  return { name, skipped };
}

/** 사진 더 넣기. 사진이 바뀌면 사진 준비와 승인을 다시 해야 한다. */
function addPhotos(cfg, name, paths) {
  const dir = dirOf(cfg, name);
  const r = copyPhotos(dir, paths);
  if (r.added) for (const s of ['photos', 'approved', 'descs']) folders.clearState(dir, s);
  return r;
}

function usageText(u) {
  if (!u) return '';
  return `입력 ${(u.inputTokens || 0).toLocaleString('ko-KR')} · 출력 ${(u.outputTokens || 0).toLocaleString('ko-KR')} 토큰${typeof u.usd === 'number' ? ' · 약 $' + u.usd.toFixed(3) : ''}${u.modelLabel || u.providerLabel ? ' · ' + (u.modelLabel || u.providerLabel) : ''}`;   // 모델 이름에 회사 이름이 들어 있어 하나만 적는다
}

/** 화면에 보낼 활동 하나의 모습 */
function detail(cfg, name) {
  const dir = dirOf(cfg, name);
  const d = folders.describe(dir);
  const text = (folders.readMemo(dir) || '').replace(/\s+$/, '');
  const built = memo.buildForm(d.name, text, {});
  const files = folders.listPhotoFiles(dir);
  const ph = d.photos;
  const prepared = !!(files.length && ph && Array.isArray(ph.photos) && ph.photos.length === files.length && ph.photos.every(p => fs.existsSync(p.out)));
  const approved = d.approved;
  const saved = folders.state(dir, 'descs') || {};
  const pickedOuts = approved ? approved.photos : (prepared ? ph.picked : []);
  const list = prepared ? ph.photos.map(p => {
    const at = approved ? approved.photos.indexOf(p.out) : -1;
    return {
      index: p.index, name: p.srcName || path.basename(p.src || ''), picked: pickedOuts.includes(p.out),
      desc: (at >= 0 && approved.photoDescs && approved.photoDescs[at]) || saved[p.index] || defaultDesc(d.activity || d.name, p.index),
      faceCloseup: !!(p.analysis && p.analysis.facesCloseup), blurry: !!(p.analysis && p.analysis.blurry), caption: (p.analysis && p.analysis.caption) || ''
    };
  }) : [];
  const indexOfOut = out => { const hit = ph && ph.photos ? ph.photos.find(p => p.out === out) : null; return hit ? hit.index : 0; };
  return {
    name: d.name, date: d.date, target: d.target, activity: d.activity, state: d.state, photoCount: files.length,
    memo: { text, missing: built.missing },
    draft: d.draft ? {
      title: d.draft.title || '', body: d.draft.body || '', createdAt: d.draft.createdAt || null, editedAt: d.draft.editedAt || null,
      usageText: usageText(d.draft.usage), truncated: !!d.draft.truncated, warnings: d.draft.warnings || [],
      stale: String(d.draft.memoText == null ? '' : d.draft.memoText).replace(/\s+$/, '') !== text      // 초안을 만든 뒤 메모가 바뀜
    } : null,
    photos: list,
    photosPrepared: prepared,
    approved: approved ? { approvedAt: approved.approvedAt, photos: approved.photos.map(indexOfOut), photoDescs: approved.photoDescs || [] } : null
  };
}

function saveMemo(cfg, name, text) {
  const dir = dirOf(cfg, name);
  const existing = MEMO_NAMES.find(n => fs.existsSync(path.join(dir, n)));
  fs.writeFileSync(path.join(dir, existing || '메모.txt'), String(text || '').replace(/\r\n?/g, '\n').replace(/\s+$/, '') + '\n', 'utf8');
  return detail(cfg, name);
}

/** 게시용 사본(upload/)을 만든다. 사진이 없으면 아무것도 하지 않는다. rank 면 사진을 AI 로 보내 얼굴 크게 나옴·흐림을 판정한다. */
async function preparePhotos(cfg, name, o = {}) {
  const dir = dirOf(cfg, name);
  if (folders.listPhotoFiles(dir).length) {
    const rank = !!o.rank;
    await photos.prepare(dir, cfg, { rank, provider: cfg.provider, apiKey: rank ? config.apiKey(cfg.provider, cfg) : '', model: config.model(cfg.provider, cfg) });
  }
  return detail(cfg, name);
}

/** 화면에 보일 작은 사진 (게시용 사본을 줄인 것) */
async function thumb(cfg, name, index) {
  const dir = dirOf(cfg, name);
  const n = Number(index);
  const file = Number.isInteger(n) && n >= 1 && n <= 99 ? path.join(dir, 'upload', String(n).padStart(2, '0') + '.jpg') : '';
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

/** 초안 만들기. 사진 준비가 안 됐으면 먼저 준비한다(사진이 없어도 초안은 만든다). */
async function makeDraft(cfg, name, o = {}) {
  const dir = dirOf(cfg, name);
  const { missing } = draftMod.formFor(dir, cfg, {});
  if (missing.length) throw new Error(`메모에 ${missing.join('·')}을 적어 주세요.`);
  const providerId = providers.get(cfg.provider).id;
  if (!config.apiKey(providerId, cfg)) throw new Error('[설정]에서 AI 키를 먼저 넣어 주세요.');
  if (o.rank || !detail(cfg, name).photosPrepared) {
    try { await preparePhotos(cfg, name, { rank: o.rank }); } catch (e) { /* 사진 준비가 안 돼도 글은 만든다. 화면에서 사진 준비가 안 된 것으로 보인다 */ }
  }
  try { await draftMod.makeDraft(dir, cfg, { note: o.note ? String(o.note).trim() : '' }); }
  catch (e) { throw new Error(friendly(e, providerId)); }
  return detail(cfg, name);
}

function saveDraft(cfg, name, patch) {
  draftMod.updateDraft(dirOf(cfg, name), { title: patch && patch.title, body: patch && patch.body });
  return detail(cfg, name);
}

/** 승인: 제목·본문·고른 사진·사진 설명을 고정한다. */
function approve(cfg, name, sel = {}) {
  const dir = dirOf(cfg, name);
  const picked = (sel.photos || []).map(Number).filter(n => Number.isInteger(n) && n > 0);
  if (!picked.length) throw new Error('올릴 사진을 한 장 이상 골라 주세요. (사진이 없으면 [사진 더 넣기]로 넣어 주세요)');
  if (!folders.state(dir, 'photos')) throw new Error('사진 준비가 안 됐습니다. [초안 만들기]를 다시 누르거나 사진을 다시 넣어 주세요.');
  const descs = {};
  for (const [k, v] of Object.entries(sel.descs || {})) { const t = String(v == null ? '' : v).trim().slice(0, 100); if (t) descs[k] = t; }
  post.approve(dir, cfg, { title: sel.title, body: sel.body, photos: picked.map(String), descs });
  folders.setState(dir, 'descs', descs);                    // 승인이 풀려도 적어 둔 설명은 남긴다
  return detail(cfg, name);
}

function unapprove(cfg, name) {
  post.unapprove(dirOf(cfg, name));
  return detail(cfg, name);
}

const POST_DIR = '올릴 사진';

/**
 * 직접 올릴 때 열 폴더. 승인했으면 승인한 사진만 "올릴 사진" 폴더에 모아(화면의 번호 그대로) 그 폴더를,
 * 아직 승인 전이면 게시용 사본 전체(upload)를 돌려준다. 승인이 풀렸으면 지난 묶음은 지운다 — 뺀 사진을 실수로 올리지 않게.
 */
function postFolder(cfg, name) {
  const dir = dirOf(cfg, name);
  const out = path.join(dir, POST_DIR);
  const approved = folders.state(dir, 'approved');
  const files = approved && Array.isArray(approved.photos) ? approved.photos.filter(p => /^\d{2}\.jpg$/.test(path.basename(p)) && fs.existsSync(p)) : [];
  if (fs.existsSync(out)) for (const old of fs.readdirSync(out)) if (/^\d{2}\.jpg$/.test(old)) fs.unlinkSync(path.join(out, old));
  if (files.length) {
    fs.mkdirSync(out, { recursive: true });
    for (const p of files) fs.copyFileSync(p, path.join(out, path.basename(p)));
    return { dir: out, approvedOnly: true, count: files.length };
  }
  if (fs.existsSync(out) && !fs.readdirSync(out).length) fs.rmdirSync(out);
  const upload = path.join(dir, 'upload');
  const count = fs.existsSync(upload) ? fs.readdirSync(upload).filter(n => /^\d{2}\.jpg$/.test(n)).length : 0;
  if (!count) throw new Error('게시용 사진이 아직 없습니다. [초안 만들기]를 누르면 만들어집니다.');
  return { dir: upload, approvedOnly: false, count };
}

module.exports = { safeFolderName, ensurePhotoRoot, dirOf, create, addPhotos, detail, saveMemo, preparePhotos, thumb, makeDraft, saveDraft, approve, unapprove, postFolder, defaultDesc };
