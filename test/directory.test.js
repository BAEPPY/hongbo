'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tempHome } = require('./helpers');
const http = require('../lib/http');
const dir = require('../lib/directory');
const { startFakeSite } = require('./fake-site');
const fx = n => fs.readFileSync(path.join(__dirname, 'fixtures', 'site', n), 'utf8');

tempHome('hongbo-dir-');

test('학교 목록 한 쪽 읽기', () => {
  const r = dir.parseDirectory(fx('directory-page.html'));
  assert.equal(r.total, 215);
  assert.equal(r.items.length, 10);
  assert.deepEqual(r.items[0], { name: '가마초등학교', phone: '064-780-9500', address: r.items[0].address, url: 'https://school.jje.go.kr/gama', sysId: 'gama' });
  assert.ok(r.items[0].address.startsWith('제주특별자치도 서귀포시 표선면'));
  assert.ok(r.items.every(i => i.name && !/학교명/.test(i.name) && !/주소/.test(i.address)));
});

test('누리집 주소가 없는 학교', () => {
  const r = dir.parseDirectory(`<table><tbody><tr><td><em class="mTit">순번</em>1</td><td><em class="mTit">학교명</em>가나유치원</td><td><em class="mTit">대표번호</em></td>
    <td><em class="mTit">주소</em>제주특별자치도 제주시 가나로 1</td><td><a onclick="hmpgBtn('')">누리집 바로가기</a></td></tr></tbody></table>`);
  assert.deepEqual(r.items, [{ name: '가나유치원', phone: '', address: '제주특별자치도 제주시 가나로 1', url: '', sysId: '' }]);
});

test('누리집 주소 정리: 호스트 없는 주소, main.do 가 붙은 주소', () => {
  assert.deepEqual(dir.normalizeHomepage('/wollang-kg/main.do'), { url: 'https://school.jje.go.kr/wollang-kg', sysId: 'wollang-kg' });
  assert.deepEqual(dir.normalizeHomepage('https://school.jje.go.kr/gama/'), { url: 'https://school.jje.go.kr/gama', sysId: 'gama' });
  assert.deepEqual(dir.normalizeHomepage('http://school.jje.go.kr/gama/main.do'), { url: 'https://school.jje.go.kr/gama', sysId: 'gama' });
  assert.deepEqual(dir.normalizeHomepage(''), { url: '', sysId: '' });
  assert.deepEqual(dir.normalizeHomepage('https://other.example.kr/abc'), { url: 'https://other.example.kr/abc', sysId: '' });   // 다른 사이트의 누리집은 수집 대상이 아니다
});

test('학교급별로 빈 쪽이 나올 때까지 읽는다', async () => {
  const site = await startFakeSite();
  process.env.HONGBO_SITE_BASE = site.base;
  try {
    const all = await dir.fetchAll({ session: http.createSession({ delayMs: 0 }), levels: ['02'] });
    assert.equal(all.length, 10);
    assert.ok(all.every(s => s.level === '초등학교'));
    assert.deepEqual([all[0].name, all[0].region, all[0].sysId], ['가마초등학교', '서귀포시', 'gama']);
    assert.equal(all.find(s => s.name === '고산초등학교').region, '제주시');
    const posts = site.requests.filter(r => r.method === 'POST' && r.path === '/common/schoolList.do');
    assert.equal(posts.length, 2);
    assert.match(posts[0].body, /enfsSe=02/); assert.match(posts[0].body, /listCo=50/); assert.match(posts[0].body, /currPage=1/);
    assert.match(posts[1].body, /currPage=2/);
  } finally { delete process.env.HONGBO_SITE_BASE; await site.close(); }
});

test('검색과 찾기', () => {
  dir.saveUser([
    { name: '한라초등학교', level: '초등학교', region: '제주시', phone: '064-740-9500', address: 'x', url: 'https://school.jje.go.kr/halla-e', sysId: 'halla-e' },
    { name: '한라중학교', level: '중학교', region: '제주시', phone: '', address: 'x', url: 'https://school.jje.go.kr/halla-m', sysId: 'halla-m' },
    { name: '고산초등학교', level: '초등학교', region: '제주시', phone: '', address: 'x', url: 'https://school.jje.go.kr/gosan-e', sysId: 'gosan-e' }
  ]);
  assert.deepEqual(dir.search('한라 초').map(s => s.sysId), ['halla-e']);
  assert.deepEqual(dir.search('한라', { level: '중학교' }).map(s => s.sysId), ['halla-m']);
  assert.equal(dir.search('').length, 3);
  assert.equal(dir.search('', { limit: 2 }).length, 2);
  assert.equal(dir.find('halla-e').name, '한라초등학교');
  assert.equal(dir.find('nope'), null);
  assert.ok(dir.load().fetchedAt);
});

test('저장소의 data/schools.json: 한라초가 들어 있다', () => {
  const prev = process.env.HONGBO_HOME;
  process.env.HONGBO_HOME = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'hongbo-empty-'));
  try {
    const d = dir.load();
    assert.ok(d.schools.length >= 150, String(d.schools.length));
    const halla = d.schools.find(s => s.sysId === 'halla-e');
    assert.equal(halla.name, '한라초등학교');
    assert.equal(halla.level, '초등학교');
    assert.ok(d.schools.every(s => s.name && s.level));
    assert.ok(d.schools.every(s => !s.url || /^https:\/\//.test(s.url)));
    assert.equal(d.schools.find(s => s.name === '제주첨단초등학교').sysId, 'cheomdan-e');
  } finally { process.env.HONGBO_HOME = prev; }
});

test('명령줄: hongbo schools', () => {
  const { execFileSync } = require('node:child_process');
  const env = Object.assign({}, process.env, { HONGBO_HOME: fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'hongbo-cli-')) });
  const run = args => execFileSync(process.execPath, [path.join(__dirname, '..', 'bin', 'hongbo.js'), ...args], { env, encoding: 'utf8' });
  const r = JSON.parse(run(['schools', '한라초', '--json']));
  assert.equal(r.ok, true);
  assert.ok(r.schools.some(s => s.sysId === 'halla-e'));
  assert.match(run(['schools', '한라', '--level', '중학교']), /한라중학교 · 중학교 · 제주시/);
  assert.match(run(['schools', '없는학교이름']), /찾는 학교가 없습니다/);
});
