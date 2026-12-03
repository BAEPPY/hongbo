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
  const cut = activity.safeFolderName({ date: '2026-11-28', target: '3학년', activity: '가'.repeat(64) + '. 나나나' });   // 80자에서 자른 끝이 점이면 Windows 탐색기가 못 연다
  assert.equal(cut, '2026-11-28 3학년 ' + '가'.repeat(64));
  assert.throws(() => activity.safeFolderName({ date: '2026-11-28', target: '3학년', activity: ' ?/ ' }), /활동명을 적어 주세요/);
  assert.throws(() => activity.safeFolderName({ date: '11월 28일', target: '3학년', activity: '체험' }), /날짜를 확인해 주세요/);
  assert.throws(() => activity.safeFolderName({ date: '2026-13-40', target: '', activity: '체험' }), /날짜를 확인해 주세요/);
  assert.equal(activity.defaultDesc('감귤 따기 체험', 2), '감귤 따기 체험 사진 2');
});

test('사진 폴더를 정하지 않았으면 만들어서 쓴다. 정해 둔 폴더가 안 보이면 알린다', () => {
  const fallback = path.join(root, '문서', '홍보사진');
  const empty = Object.assign({}, cfg, { photoRoot: '' });
  const a = activity.ensurePhotoRoot(empty, fallback);
  assert.equal(a.created, true);
  assert.equal(a.cfg.photoRoot, fallback);
  assert.ok(fs.existsSync(fallback));
  assert.equal(config.load().photoRoot, fallback);
  assert.equal(activity.ensurePhotoRoot(a.cfg, fallback).created, false);
  // 정해 둔 폴더가 안 보이면(USB·네트워크 드라이브가 빠졌을 때) 몰래 다른 폴더로 바꾸지 않고 알린다
  assert.throws(() => activity.ensurePhotoRoot(Object.assign({}, cfg, { photoRoot: path.join(root, '없는 폴더') }), fallback), /사진 폴더를 찾을 수 없습니다.*설정/);
  assert.equal(config.load().photoRoot, fallback);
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

test('적은 대상·활동명을 그대로 쓴다 (폴더 이름을 다시 풀어 "기부 캠페인"을 대상 "기부"로 읽지 않는다)', async () => {
  const r = activity.create(cfg, { date: '2026-12-01', target: '', activity: '기부 캠페인', detail: '모금함을 만들었다' });
  let d = activity.detail(cfg, r.name);
  assert.deepEqual([d.target, d.activity, d.memo.missing], ['', '기부 캠페인', ['대상']]);
  await assert.rejects(activity.makeDraft(cfg, r.name, {}), /메모에 대상을 적어 주세요/);
  d = activity.saveMemo(cfg, r.name, '대상: 전교생\n내용: 모금함을 만들었다');
  assert.deepEqual([d.target, d.activity, d.memo.missing], ['전교생', '기부 캠페인', []]);
  const before = ai.requests.length;
  await activity.makeDraft(cfg, r.name, {});
  const input = JSON.stringify(ai.requests[before].json.messages);
  assert.ok(input.includes('대상: 전교생') && input.includes('활동명: 기부 캠페인'), input.slice(0, 300));
  const r2 = activity.create(cfg, { date: '2026-12-02', target: '3학년 2반', activity: '독서 토론', detail: '책을 읽고 토론했다' });
  assert.deepEqual([activity.detail(cfg, r2.name).target, activity.detail(cfg, r2.name).activity], ['3학년 2반', '독서 토론']);
});

test('사진을 복사하다 실패한 파일은 건너뛰고 알린다 (활동은 만들어진다)', () => {
  const orig = fs.copyFileSync;
  fs.copyFileSync = (a, b) => { if (path.basename(a) === 'IMG_2.jpg') throw new Error('EIO: i/o error'); return orig(a, b); };
  try {
    const r = activity.create(cfg, { date: '2026-12-03', target: '4학년', activity: '복사 실패', detail: 'x', photos: [path.join(src, 'IMG_1.jpg'), path.join(src, 'IMG_2.jpg')] });
    assert.deepEqual(r.skipped, ['IMG_2.jpg']);
    assert.equal(activity.detail(cfg, r.name).photoCount, 1);
  } finally { fs.copyFileSync = orig; }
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
  // "둘째 문단"이 무엇인지 알 수 있게 지금 초안을 함께 보낸다. 수정 요청이 없으면 메모만으로 새로 쓴다
  const input = JSON.stringify(ai.requests[before].json.messages);
  assert.ok(input.includes('지금 초안') && input.includes('한라초 2학년, 안전체험관 현장체험학습 실시') && input.includes('심폐소생술 실습에 참여하였다'));
  await activity.makeDraft(cfg, NAME, {});
  assert.ok(!JSON.stringify(ai.requests[ai.requests.length - 1].json.messages).includes('지금 초안'));
});

test('메모장으로 고친 메모(줄 끝이 CRLF)를 그대로 저장해도 "메모가 바뀌었습니다"라고 하지 않는다', async () => {
  const file = path.join(photoRoot, NAME, '메모.txt');
  fs.writeFileSync(file, '대상: 3학년\r\n내용: 감귤을 땄다\r\n규모: 3개 학급 70명\r\n');
  const d = await activity.makeDraft(cfg, NAME, {});
  assert.equal(d.memo.text, '대상: 3학년\n내용: 감귤을 땄다\n규모: 3개 학급 70명');
  assert.equal(activity.saveMemo(cfg, NAME, d.memo.text).draft.stale, false);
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

test('뺀 사진은 승인이 풀려도 빠진 채로 남는다 (글을 고치거나 승인을 취소해도 다시 체크되지 않는다)', () => {
  const d0 = activity.detail(cfg, NAME);
  activity.approve(cfg, NAME, { title: d0.draft.title, body: d0.draft.body, photos: [2], descs: { 2: '귤을 따는 모습' } });
  const picks = d => d.photos.map(p => [p.index, p.picked, p.desc]);
  const want = [[1, false, '감귤 따기 체험 사진 1'], [2, true, '귤을 따는 모습']];
  assert.deepEqual(picks(activity.saveDraft(cfg, NAME, { title: '글만 고침', body: d0.draft.body })), want);
  assert.deepEqual(picks(activity.saveMemo(cfg, NAME, activity.detail(cfg, NAME).memo.text + '\n소감: 재미있었다')), want);
  activity.approve(cfg, NAME, { title: '글만 고침', body: d0.draft.body, photos: [2], descs: { 2: '귤을 따는 모습' } });
  assert.deepEqual(picks(activity.unapprove(cfg, NAME)), want);

  // 승인하지 않고 체크만 바꿔도 기억한다
  const s = activity.savePicks(cfg, NAME, { photos: [1], descs: { 1: '농장 전경', 2: '' } });
  assert.deepEqual(picks(s), [[1, true, '농장 전경'], [2, false, '감귤 따기 체험 사진 2']]);
  assert.deepEqual(picks(activity.savePicks(cfg, NAME, { photos: [], descs: {} })), [[1, false, '감귤 따기 체험 사진 1'], [2, false, '감귤 따기 체험 사진 2']]);   // 다 빼도 기억한다
  activity.savePicks(cfg, NAME, { photos: [2, 7, 'x'], descs: {} });                                  // 없는 번호는 버린다
  assert.deepEqual(activity.detail(cfg, NAME).photos.map(p => p.picked), [false, true]);
  activity.approve(cfg, NAME, { title: '글만 고침', body: d0.draft.body, photos: [2] });
  assert.throws(() => activity.savePicks(cfg, NAME, { photos: [1], descs: {} }), /승인 취소/);       // 승인한 뒤에는 승인을 취소해야 바꿀 수 있다
  activity.unapprove(cfg, NAME);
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
  // 번호는 바뀌어도 체크는 사진(파일 이름)을 따라간다: 전에 고른 IMG_1.jpg 만 체크, 뺀 IMG_2.jpg 는 빠진 채, 새로 넣은 사진은 체크하지 않은 채
  assert.deepEqual(p.photos.map(x => [x.name, x.picked]), [['IMG_1 (2).jpg', false], ['IMG_1.jpg', true], ['IMG_2.jpg', false]]);
});

test('올릴 사진 폴더: 승인한 사진만 모으고, 승인이 바뀌거나 풀리면 그 자리에서 맞춘다', () => {
  const dir = path.join(photoRoot, NAME), out = path.join(dir, '올릴 사진');
  const all = activity.postFolder(cfg, NAME);
  assert.deepEqual([all.dir, all.approvedOnly, all.count], [path.join(dir, 'upload'), false, 3]);
  const d = activity.detail(cfg, NAME);
  activity.approve(cfg, NAME, { title: d.draft.title, body: d.draft.body, photos: [1, 3] });
  assert.deepEqual(fs.readdirSync(out).sort(), ['01.jpg', '03.jpg']);               // 승인하는 순간 모은다. 화면의 사진 번호 그대로
  const f = activity.postFolder(cfg, NAME);
  assert.deepEqual([f.dir, f.approvedOnly, f.count], [out, true, 2]);
  activity.approve(cfg, NAME, { title: d.draft.title, body: d.draft.body, photos: [2] });
  assert.deepEqual(fs.readdirSync(out), ['02.jpg']);                                // 다시 승인하면 버튼을 누르지 않아도 바뀐다 (열어 둔 탐색기 창에 뺀 사진이 남지 않게)
  assert.equal(activity.detail(cfg, NAME).photoCount, 3);                           // 모은 폴더는 활동 사진으로 세지 않는다
  activity.unapprove(cfg, NAME);
  assert.equal(fs.existsSync(out), false);                                          // 승인이 풀리면 지난 묶음을 남기지 않는다
  assert.equal(activity.postFolder(cfg, NAME).approvedOnly, false);
  activity.approve(cfg, NAME, { title: d.draft.title, body: d.draft.body, photos: [2] });
  activity.saveDraft(cfg, NAME, { title: '글을 고치면 승인이 풀린다', body: d.draft.body });
  assert.equal(fs.existsSync(out), false);
});

test('읽을 수 없는 사진이 섞여 있어도 나머지로 계속한다', async () => {
  const dir = path.join(photoRoot, NAME);
  fs.writeFileSync(path.join(dir, 'IMG_0 깨진 사진.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]));   // 이름순으로 맨 앞
  const d = await activity.preparePhotos(cfg, NAME, {});
  assert.equal(d.photosPrepared, true);
  assert.deepEqual(d.photos.map(p => [p.index, p.name]), [[1, 'IMG_1 (2).jpg'], [2, 'IMG_1.jpg'], [3, 'IMG_2.jpg']]);
  assert.deepEqual(d.photoProblems, { unreadable: ['IMG_0 깨진 사진.jpg'], over: 0 });
  assert.deepEqual(fs.readdirSync(path.join(dir, 'upload')).sort(), ['01.jpg', '02.jpg', '03.jpg']);
  assert.equal(activity.approve(cfg, NAME, { title: d.draft.title, body: d.draft.body, photos: [1] }).state, 'approved');
  activity.unapprove(cfg, NAME);
  fs.unlinkSync(path.join(dir, 'IMG_0 깨진 사진.jpg'));
  assert.deepEqual((await activity.preparePhotos(cfg, NAME, {})).photoProblems, { unreadable: [], over: 0 });
});

test('사진이 바뀌어 번호가 달라지면 승인을 푼다 (승인한 번호가 다른 사진을 가리키지 않게)', async () => {
  const dir = path.join(photoRoot, NAME);
  const d = activity.detail(cfg, NAME);
  activity.approve(cfg, NAME, { title: d.draft.title, body: d.draft.body, photos: [2, 3], descs: { 2: '둘째' } });
  await sharp({ create: { width: 400, height: 300, channels: 3, background: '#aa0000' } }).jpeg().toFile(path.join(dir, 'AAA 손으로 넣은 사진.jpg'));
  const p = await activity.preparePhotos(cfg, NAME, {});
  assert.deepEqual([p.state, p.approved, p.photos.length], ['drafted', null, 4]);
  // 승인은 풀리지만, 고른 사진과 적어 둔 설명은 번호가 밀려도 그 사진을 따라간다. 손으로 넣은 사진은 체크하지 않은 채로 온다
  assert.deepEqual(p.photos.map(x => [x.index, x.name, x.picked, x.desc]), [[1, 'AAA 손으로 넣은 사진.jpg', false, '감귤 따기 체험 사진 1'], [2, 'IMG_1 (2).jpg', false, '감귤 따기 체험 사진 2'],
    [3, 'IMG_1.jpg', true, '둘째'], [4, 'IMG_2.jpg', true, '감귤 따기 체험 사진 4']]);
  assert.equal(fs.existsSync(path.join(dir, '올릴 사진')), false);
  // 사진이 그대로면(AI 판정만 다시 할 때) 승인을 건드리지 않는다
  activity.approve(cfg, NAME, { title: d.draft.title, body: d.draft.body, photos: [1] });
  assert.equal((await activity.preparePhotos(cfg, NAME, {})).state, 'approved');
  activity.unapprove(cfg, NAME);
  fs.unlinkSync(path.join(dir, 'AAA 손으로 넣은 사진.jpg'));
  await activity.preparePhotos(cfg, NAME, {});
});

test('명령줄이나 확인 창에서 한 승인도 풀리면 고른 사진·설명이 남는다', () => {
  const dir = path.join(photoRoot, NAME);
  for (const k of ['picks', 'descs']) folders.clearState(dir, k);
  require('../lib/post').approve(dir, cfg, { photos: ['2'], descs: { 2: '명령줄에서 적은 설명' } });      // hongbo approve 가 하는 일
  const u = activity.unapprove(cfg, NAME);
  assert.deepEqual(u.photos.map(p => [p.picked, p.desc]), [[false, '감귤 따기 체험 사진 1'], [true, '명령줄에서 적은 설명'], [false, '감귤 따기 체험 사진 3']]);
});

test('화면이 본 사진과 지금 사진이 다르면 승인·체크를 받지 않는다 (번호가 다른 사진을 가리키지 않게)', async () => {
  const dir = path.join(photoRoot, NAME);
  const d = activity.detail(cfg, NAME);
  assert.equal(d.photosAt, folders.state(dir, 'photos').preparedAt);
  const sel = { title: d.draft.title, body: d.draft.body, photos: [2], descs: {} };
  assert.throws(() => activity.approve(cfg, NAME, Object.assign({ photosAt: '2020-01-01T00:00:00.000Z' }, sel)), /사진이 바뀌었습니다/);
  assert.throws(() => activity.savePicks(cfg, NAME, { photos: [2], descs: {}, photosAt: '2020-01-01T00:00:00.000Z' }), /사진이 바뀌었습니다/);
  assert.equal(activity.detail(cfg, NAME).state, 'drafted');
  // 폴더에 사진을 손으로 넣어 준비가 낡았을 때도 받지 않는다
  await sharp({ create: { width: 400, height: 300, channels: 3, background: '#00aa00' } }).jpeg().toFile(path.join(dir, 'AAA 손으로.jpg'));
  assert.equal(activity.detail(cfg, NAME).photosPrepared, false);
  assert.equal(activity.detail(cfg, NAME).photosAt, null);
  assert.throws(() => activity.approve(cfg, NAME, sel), /사진이 바뀌었습니다.*사진 준비/);
  assert.throws(() => activity.savePicks(cfg, NAME, { photos: [2], descs: {} }), /사진이 바뀌었습니다/);
  fs.unlinkSync(path.join(dir, 'AAA 손으로.jpg'));
  const now = activity.detail(cfg, NAME);
  assert.equal(activity.approve(cfg, NAME, Object.assign({ photosAt: now.photosAt }, sel)).state, 'approved');
  activity.unapprove(cfg, NAME);
});

test('탐색기에서 폴더 이름을 바꾸면 새 활동 때 적어 둔 이름 대신 바뀐 폴더 이름을 따른다', () => {
  const r = activity.create(cfg, { date: '2026-12-04', target: '', activity: '기부 캠페인 둘째 날', detail: 'x' });
  assert.equal(activity.detail(cfg, r.name).activity, '기부 캠페인 둘째 날');
  fs.renameSync(path.join(photoRoot, r.name), path.join(photoRoot, '2026-12-04 5학년 나눔 장터'));
  const d = activity.detail(cfg, '2026-12-04 5학년 나눔 장터');
  assert.deepEqual([d.target, d.activity], ['5학년', '나눔 장터']);
});

test('사진은 "AI 로 얼굴이 크게 나온 사진 표시"를 켰을 때만 AI 회사로 간다', async () => {
  const vision = await mockAnthropic(json => (JSON.stringify(json).includes('"type":"image"')
    ? '{"facesCloseup": true, "people": 1, "blurry": false, "showsActivity": true, "caption": "얼굴"}' : require('./helpers').ARTICLE));
  const url = process.env.ANTHROPIC_BASE_URL; process.env.ANTHROPIC_BASE_URL = vision.baseURL;
  try {
    const off = await activity.makeDraft(cfg, NAME, {});
    assert.equal(vision.requests.filter(r => JSON.stringify(r.json).includes('"type":"image"')).length, 0);
    assert.ok(off.photos.every(p => !p.faceCloseup));
    const on = await activity.makeDraft(cfg, NAME, { rank: true });
    assert.equal(vision.requests.filter(r => JSON.stringify(r.json).includes('"type":"image"')).length, 3);   // 사진 3장
    assert.deepEqual(on.photos.map(p => p.faceCloseup), [true, true, true]);
  } finally { process.env.ANTHROPIC_BASE_URL = url; await vision.close(); }
});

test('작은 사진: 긴 쪽 320 이하의 data URL', async () => {
  const url = await activity.thumb(cfg, NAME, 1);
  assert.ok(url.startsWith('data:image/jpeg;base64,'));
  const meta = await sharp(Buffer.from(url.split(',')[1], 'base64')).metadata();
  assert.ok(Math.max(meta.width, meta.height) <= 320 && Math.max(meta.width, meta.height) > 100);
  await assert.rejects(activity.thumb(cfg, NAME, 99), /사진을 찾을 수 없습니다/);
  await assert.rejects(activity.thumb(cfg, NAME, '../1'), /사진을 찾을 수 없습니다/);
});
