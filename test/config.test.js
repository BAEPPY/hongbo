'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tempHome } = require('./helpers');
tempHome('hongbo-cfg-');
const config = require('../lib/config');

const writeRaw = text => { fs.mkdirSync(config.home(), { recursive: true }); fs.writeFileSync(config.file(), text, 'utf8'); };

test('새 기본값', () => {
  const c = config.load();
  assert.equal(c.school.sysId, 'halla-e');
  assert.deepEqual(c.boards.news, { name: '학교소식', mi: '104437', bbsId: '114350', photos: 'attach' });
  assert.deepEqual(c.boards.notice, { name: '공지사항', mi: '104427', bbsId: '114347', photos: 'body' });
  assert.deepEqual(c.collect, { everyHours: 6, maxPages: 3, maxBodies: 20, delayMs: 1500, followMaxBodies: 5, followMax: 10 });
  assert.deepEqual(c.login, { method: 'cert', portalId: '', certUser: '', expectName: '', waitMinutes: 5, extend: true, extendMinutes: 10, extendMaxHours: 8, idleMinutes: 10 });
  assert.deepEqual(c.draft, { recentExamples: 12, ownExamples: 8 });
  assert.deepEqual(c.follow, []);
  assert.equal(c.scan, undefined);
  assert.equal(c.schoolSite, undefined);
  assert.ok(c.board);                                    // 게시 설정은 3단계에서 바꾼다
});

test('예전(0.1.0) 설정 파일을 읽어도 된다', () => {
  writeRaw(JSON.stringify({ provider: 'openai', scan: { maxPages: 6, delayMs: 2000 }, schoolSite: { newsUrl: 'x' }, school: { phone: '064-1' }, draft: { recentExamples: 5 } }));
  const c = config.load();
  assert.equal(c.provider, 'openai');
  assert.equal(c.collect.delayMs, 2000);
  assert.equal(c.collect.maxPages, 3);
  assert.equal(c.school.phone, '064-1');
  assert.equal(c.school.sysId, 'halla-e');
  assert.deepEqual(c.draft, { recentExamples: 5, ownExamples: 8 });
  assert.equal(c.scan, undefined);
  assert.equal(c.schoolSite, undefined);
});

test('새 설정이 있으면 예전 값으로 덮지 않는다', () => {
  writeRaw(JSON.stringify({ scan: { delayMs: 2000 }, collect: { delayMs: 3000 } }));
  assert.equal(config.load().collect.delayMs, 3000);
});

test('깨진 설정 파일이면 기본값으로 뜬다', () => {
  writeRaw('{');
  assert.equal(config.load().school.sysId, 'halla-e');
  writeRaw('[1,2]');
  assert.equal(config.load().boards.news.bbsId, '114350');
  writeRaw('null');
  assert.equal(config.load().collect.everyHours, 6);
});

test('계속 읽는 학교 목록은 통째로 바뀐다', () => {
  writeRaw('{}');
  config.save({ follow: [{ sysId: 'a', name: 'A', boards: [] }, { sysId: 'b', name: 'B', boards: [] }] });
  config.save({ follow: [{ sysId: 'b', name: 'B', boards: [] }] });
  assert.deepEqual(config.load().follow.map(f => f.sysId), ['b']);
});

test('ownBoard', () => {
  writeRaw('{}');
  assert.deepEqual(config.ownBoard(config.load(), 'news'), { sysId: 'halla-e', school: '한라초등학교', key: 'news', name: '학교소식', mi: '104437', bbsId: '114350' });
  assert.equal(config.ownBoard(config.load(), 'notice').bbsId, '114347');
  assert.throws(() => config.ownBoard(config.load(), 'x'), /모르는 게시판/);
});
