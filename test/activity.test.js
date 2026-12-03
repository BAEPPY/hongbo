'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');
const { tempHome, makePhotos, mockAnthropic } = require('./helpers');

const root = tempHome('hongbo-act-');
const config = require('../lib/config');
const folders = require('../lib/folders');
const activity = require('../lib/activity');

const photoRoot = path.join(root, '홍보사진');
const src = path.join(root, '카메라');
const NAME = '2026-11-28 3학년 감귤 따기 체험';
let cfg, ai;
const savedEnv = {};

test.before(async () => {
  for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL']) savedEnv[k] = process.env[k];
  ai = await mockAnthropic();
  process.env.ANTHROPIC_BASE_URL = ai.baseURL;
  process.env.ANTHROPIC_API_KEY = 'sk-ant-test';
  await makePhotos(src, 2);
  fs.writeFileSync(path.join(src, 'IMG_9.HEIC'), 'not a real photo');
  fs.mkdirSync(photoRoot, { recursive: true });
  cfg = config.save({ photoRoot });
});
test.after(async () => {
  await ai.close();
  for (const [k, v] of Object.entries(savedEnv)) { if (v == null) delete process.env[k]; else process.env[k] = v; }
});

test('폴더 이름: 못 쓰는 글자를 바꾸고, 활동명·날짜를 확인한다', () => {
  assert.equal(activity.safeFolderName({ date: '2026-11-28', target: '3학년', activity: '감귤: 따기/체험?. ' }), '2026-11-28 3학년 감귤 따기 체험');
  assert.equal(activity.safeFolderName({ date: '2026-11-28', target: '', activity: '  학부모   연수 ' }), '2026-11-28 학부모 연수');
  assert.equal(activity.safeFolderName({ date: '2026-11-28', target: '3학년', activity: '가'.repeat(200) }).length, 80);
  assert.throws(() => activity.safeFolderName({ date: '2026-11-28', target: '3학년', activity: ' ?/ ' }), /활동명을 적어 주세요/);
  assert.throws(() => activity.safeFolderName({ date: '11월 28일', target: '3학년', activity: '체험' }), /날짜를 확인해 주세요/);
  assert.throws(() => activity.safeFolderName({ date: '2026-13-40', target: '', activity: '체험' }), /날짜를 확인해 주세요/);
  assert.equal(activity.defaultDesc('감귤 따기 체험', 2), '감귤 따기 체험 사진 2');
});

test('사진 폴더를 정하지 않았으면 만들어서 쓴다', () => {
  const fallback = path.join(root, '문서', '홍보사진');
  const empty = Object.assign({}, cfg, { photoRoot: '' });
  const a = activity.ensurePhotoRoot(empty, fallback);
  assert.equal(a.created, true);
  assert.equal(a.cfg.photoRoot, fallback);
  assert.ok(fs.existsSync(fallback));
  assert.equal(config.load().photoRoot, fallback);
  assert.equal(activity.ensurePhotoRoot(a.cfg, fallback).created, false);
  const gone = activity.ensurePhotoRoot(Object.assign({}, cfg, { photoRoot: path.join(root, '없는 폴더') }), fallback);   // 지워진 폴더를 가리키고 있어도
  assert.equal(gone.cfg.photoRoot, fallback);
  cfg = config.save({ photoRoot });
});

test('새 활동: 폴더와 메모를 만들고 사진을 복사한다. 못 쓰는 파일은 건너뛰고 알린다', () => {
  const r = activity.create(cfg, { date: '2026-11-28', target: '3학년', activity: '감귤 따기 체험', detail: '감귤을 땄다\n- 농장 주인의 설명을 들었다',
    photos: [path.join(src, 'IMG_1.jpg'), path.join(src, 'IMG_2.jpg'), path.join(src, 'IMG_9.HEIC'), path.join(src, '없는 파일.jpg')] });
  assert.equal(r.name, NAME);
  assert.deepEqual(r.skipped, ['IMG_9.HEIC', '없는 파일.jpg']);
  const dir = path.join(photoRoot, NAME);
  assert.equal(fs.readFileSync(path.join(dir, '메모.txt'), 'utf8'), '대상: 3학년\n내용:\n감귤을 땄다\n- 농장 주인의 설명을 들었다\n');
  assert.deepEqual(fs.readdirSync(dir).filter(f => /jpg$/i.test(f)).sort(), ['IMG_1.jpg', 'IMG_2.jpg']);
  assert.ok(fs.existsSync(path.join(src, 'IMG_1.jpg')));                          // 원본은 그대로
  const d = activity.detail(cfg, NAME);
  assert.deepEqual([d.name, d.date, d.target, d.activity, d.state, d.photoCount], [NAME, '2026-11-28', '3학년', '감귤 따기 체험', 'new', 2]);
  assert.deepEqual(d.memo.missing, []);
  assert.equal(d.draft, null); assert.equal(d.approved, null); assert.equal(d.photosPrepared, false);

  assert.throws(() => activity.create(cfg, { date: '2026-11-28', target: '3학년', activity: '감귤 따기 체험', detail: '다른 내용' }), /같은 이름의 활동이 이미 있습니다/);
  assert.ok(fs.readFileSync(path.join(dir, '메모.txt'), 'utf8').includes('감귤을 땄다'));   // 덮어쓰지 않았다
});

test('활동 이름은 사진 폴더 바로 아래의 폴더여야 한다', () => {
  assert.equal(activity.dirOf(cfg, NAME), path.join(photoRoot, NAME));
  for (const bad of ['../x', 'a/b', 'a\\b', '..', '', '없는 활동', null]) assert.throws(() => activity.dirOf(cfg, bad), /활동을 찾을 수 없습니다/, String(bad));
});

test('초안: 메모로 글을 만들고 사진을 준비한다. 사진은 AI 로 보내지 않는다', async () => {
  const before = ai.requests.length;
  const d = await activity.makeDraft(cfg, NAME, {});
  assert.equal(d.state, 'drafted');
  assert.equal(d.draft.title, '한라초 2학년, 안전체험관 현장체험학습 실시');
  assert.ok(d.draft.body.startsWith('□ 한라초등학교(교장 오상남)는'));
  assert.equal(d.draft.stale, false);
  assert.ok(d.draft.usageText.length > 0);
  assert.equal(d.photosPrepared, true);
  assert.deepEqual(d.photos.map(p => [p.index, p.name, p.picked, p.desc]), [[1, 'IMG_1.jpg', true, '감귤 따기 체험 사진 1'], [2, 'IMG_2.jpg', true, '감귤 따기 체험 사진 2']]);
  assert.ok(fs.existsSync(path.join(photoRoot, NAME, 'upload', '01.jpg')));
  const sent = ai.requests.slice(before);
  assert.equal(sent.length, 1);
  assert.ok(!JSON.stringify(sent[0].json).includes('"type":"image"'));
  assert.ok(JSON.stringify(sent[0].json).includes('감귤을 땄다'));
});

test('사진이 없어도 초안은 만들 수 있다', async () => {
  const r = activity.create(cfg, { date: '2026-11-29', target: '학부모', activity: '진로 연수', detail: '진로 연수를 했다' });
  assert.deepEqual(r.skipped, []);
  const d = await activity.makeDraft(cfg, r.name, {});
  assert.equal(d.state, 'drafted');
  assert.deepEqual(d.photos, []);
  assert.equal(d.photosPrepared, false);
  assert.throws(() => activity.approve(cfg, r.name, { title: d.draft.title, body: d.draft.body, photos: [] }), /사진/);
});

test('초안을 못 만들 때: 무엇을 하면 되는지 알려 준다', async () => {
  const r = activity.create(cfg, { date: '2026-11-30', target: '', activity: '내용 없는 활동', detail: '' });
  assert.deepEqual(activity.detail(cfg, r.name).memo.missing, ['대상', '내용']);
  await assert.rejects(activity.makeDraft(cfg, r.name, {}), /메모에 대상·내용을 적어 주세요/);

  const key = process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_API_KEY;
  try { await assert.rejects(activity.makeDraft(cfg, NAME, {}), /\[설정\]에서 AI 키를 먼저 넣어 주세요/); }
  finally { process.env.ANTHROPIC_API_KEY = key; }

  const url = process.env.ANTHROPIC_BASE_URL; process.env.ANTHROPIC_BASE_URL = 'http://127.0.0.1:9';
  try { await assert.rejects(activity.makeDraft(cfg, NAME, {}), /AI 회사에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요/); }
  finally { process.env.ANTHROPIC_BASE_URL = url; }
  assert.equal(activity.detail(cfg, NAME).state, 'drafted');                       // 실패해도 앞의 초안은 그대로
});

test('메모를 고치면 초안이 낡았다고 알리고, 다시 만들 때 수정 요청을 전한다', async () => {
  const d = activity.saveMemo(cfg, NAME, '대상: 3학년\n내용: 감귤을 땄다\n규모: 3개 학급 70명');
  assert.equal(d.memo.text, '대상: 3학년\n내용: 감귤을 땄다\n규모: 3개 학급 70명');
  assert.equal(d.draft.stale, true);
  assert.equal(d.state, 'drafted');
  const before = ai.requests.length;
  const again = await activity.makeDraft(cfg, NAME, { note: '둘째 문단을 짧게' });
  assert.equal(again.draft.stale, false);
  const sent = JSON.stringify(ai.requests[before].json);
  assert.ok(sent.includes('둘째 문단을 짧게') && sent.includes('3개 학급 70명'));
});

test('승인: 고른 사진과 설명이 승인 내용에 들어가고, 글을 고치면 승인이 풀린다', async () => {
  const d0 = activity.detail(cfg, NAME);
  const a = activity.approve(cfg, NAME, { title: d0.draft.title, body: d0.draft.body, photos: [2], descs: { 2: '귤을 따는 모습' } });
  assert.equal(a.state, 'approved');
  assert.deepEqual([a.approved.photos, a.approved.photoDescs], [[2], ['귤을 따는 모습']]);
  assert.deepEqual(a.photos.map(p => [p.index, p.picked, p.desc]), [[1, false, '감귤 따기 체험 사진 1'], [2, true, '귤을 따는 모습']]);
  const raw = folders.state(path.join(photoRoot, NAME), 'approved');
  assert.deepEqual(raw.photos.map(p => path.basename(p)), ['02.jpg']);

  const b = activity.approve(cfg, NAME, { title: '고친 제목', body: d0.draft.body, photos: [1, 2], descs: { 1: '   ' } });
  assert.deepEqual(b.approved.photoDescs, ['감귤 따기 체험 사진 1', '감귤 따기 체험 사진 2']);          // 비워 두면 기본 설명
  assert.equal(b.draft.title, '고친 제목');
  assert.throws(() => activity.approve(cfg, NAME, { title: '고친 제목', body: d0.draft.body, photos: [] }), /사진을 한 장 이상/);
  assert.throws(() => activity.approve(cfg, NAME, { title: ' ', body: d0.draft.body, photos: [1] }), /제목과 본문/);
  assert.equal(activity.detail(cfg, NAME).state, 'approved');                      // 실패한 승인이 앞의 승인을 지우지 않는다

  const c = activity.saveDraft(cfg, NAME, { title: '또 고친 제목', body: d0.draft.body });
  assert.deepEqual([c.state, c.approved, c.draft.title], ['drafted', null, '또 고친 제목']);
  activity.approve(cfg, NAME, { title: c.draft.title, body: c.draft.body, photos: [1] });
  assert.deepEqual([activity.unapprove(cfg, NAME).state, activity.detail(cfg, NAME).approved], ['drafted', null]);
});

test('사진을 더 넣으면 다시 준비해야 하고 승인이 풀린다. 같은 이름의 파일은 이름을 바꿔 넣는다', async () => {
  const d0 = activity.detail(cfg, NAME);
  activity.approve(cfg, NAME, { title: d0.draft.title, body: d0.draft.body, photos: [1] });
  const r = activity.addPhotos(cfg, NAME, [path.join(src, 'IMG_1.jpg'), path.join(src, 'IMG_9.HEIC')]);
  assert.deepEqual([r.added, r.skipped], [1, ['IMG_9.HEIC']]);
  assert.ok(fs.existsSync(path.join(photoRoot, NAME, 'IMG_1 (2).jpg')));
  const d = activity.detail(cfg, NAME);
  assert.deepEqual([d.photoCount, d.photosPrepared, d.state, d.approved], [3, false, 'drafted', null]);
  const p = await activity.preparePhotos(cfg, NAME, {});
  assert.deepEqual([p.photosPrepared, p.photos.length], [true, 3]);
});

test('올릴 사진 폴더: 승인한 사진만 모은다. 승인 전에는 게시용 사본 전체를 연다', () => {
  const dir = path.join(photoRoot, NAME);
  const all = activity.postFolder(cfg, NAME);
  assert.deepEqual([all.dir, all.approvedOnly, all.count], [path.join(dir, 'upload'), false, 3]);
  const d = activity.detail(cfg, NAME);
  activity.approve(cfg, NAME, { title: d.draft.title, body: d.draft.body, photos: [1, 3] });
  const f = activity.postFolder(cfg, NAME);
  assert.deepEqual([f.dir, f.approvedOnly, f.count], [path.join(dir, '올릴 사진'), true, 2]);
  assert.deepEqual(fs.readdirSync(f.dir).sort(), ['01.jpg', '03.jpg']);             // 화면의 사진 번호 그대로
  activity.approve(cfg, NAME, { title: d.draft.title, body: d.draft.body, photos: [2] });
  assert.deepEqual(fs.readdirSync(activity.postFolder(cfg, NAME).dir), ['02.jpg']); // 다시 승인하면 다시 모은다
  assert.equal(activity.detail(cfg, NAME).photoCount, 3);                           // 모은 폴더는 활동 사진으로 세지 않는다
  activity.unapprove(cfg, NAME);
  assert.equal(activity.postFolder(cfg, NAME).approvedOnly, false);
  assert.equal(fs.existsSync(path.join(dir, '올릴 사진')), false);                   // 승인이 풀리면 지난 묶음을 남기지 않는다
});

test('작은 사진: 긴 쪽 320 이하의 data URL', async () => {
  const url = await activity.thumb(cfg, NAME, 1);
  assert.ok(url.startsWith('data:image/jpeg;base64,'));
  const meta = await sharp(Buffer.from(url.split(',')[1], 'base64')).metadata();
  assert.ok(Math.max(meta.width, meta.height) <= 320 && Math.max(meta.width, meta.height) > 100);
  await assert.rejects(activity.thumb(cfg, NAME, 99), /사진을 찾을 수 없습니다/);
  await assert.rejects(activity.thumb(cfg, NAME, '../1'), /사진을 찾을 수 없습니다/);
});
