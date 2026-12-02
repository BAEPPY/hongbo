'use strict';
/**
 * 제주 학교 목록. 학교 홈페이지 사이트의 "제주학교찾기"(/common/schoolList.do)에서 읽습니다.
 *
 *   저장소의 data/schools.json   프로그램에 넣어 두는 목록 (scripts/build-school-list.js 가 만듦)
 *   <홈>/schools.json            프로그램에서 [학교 목록 새로 고침]을 했을 때의 목록 (있으면 이것을 씀)
 */
const fs = require('fs');
const path = require('path');
const cheerio = require('cheerio');
const config = require('./config');
const { siteBase, createSession } = require('./http');

const LEVELS = { '01': '유치원', '02': '초등학교', '03': '중학교', '04': '고등학교', '05': '특수학교', '06': '기타' };
const squash = s => String(s || '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();

/** 누리집 주소 정리. 학교 홈페이지 사이트의 주소면 https://school.jje.go.kr/<학교ID> 로 맞추고 학교ID 를 뽑는다. */
function normalizeHomepage(raw) {
  const text = String(raw || '').trim();
  if (!text) return { url: '', sysId: '' };
  let u;
  try { u = new URL(text, 'https://school.jje.go.kr'); } catch (e) { return { url: '', sysId: '' }; }
  if (u.hostname !== 'school.jje.go.kr') return { url: text.replace(/\/+$/, ''), sysId: '' };
  const sysId = u.pathname.split('/').filter(Boolean)[0] || '';
  return sysId ? { url: 'https://school.jje.go.kr/' + sysId, sysId } : { url: '', sysId: '' };
}

/** 목록 한 쪽 → { total, items } */
function parseDirectory(html) {
  const $ = cheerio.load(html || '');
  const tm = /전체\s*([\d,]+)\s*건/.exec($('body').text());
  const items = [];
  $('table tbody tr').each((i, tr) => {
    const cell = {};
    $(tr).find('td').each((j, td) => {
      const label = squash($(td).find('em.mTit').first().text());
      if (label) cell[label] = squash($(td).clone().find('em.mTit').remove().end().text());
    });
    const name = cell['학교명'];
    if (!name) return;
    const onclick = $(tr).find('a[onclick*="hmpgBtn"]').attr('onclick') || '';
    const { url, sysId } = normalizeHomepage((/hmpgBtn\(\s*'([^']*)'/.exec(onclick) || [])[1]);
    items.push({ name, phone: cell['대표번호'] || '', address: cell['주소'] || '', url, sysId });
  });
  return { total: tm ? Number(tm[1].replace(/,/g, '')) : null, items };
}

/** 학교급마다 빈 쪽이 나올 때까지 읽어 전체 목록을 만든다. */
async function fetchAll(o = {}) {
  const session = o.session || createSession();
  const out = [];
  for (const code of o.levels || Object.keys(LEVELS)) {
    let got = 0;
    for (let page = 1; page <= 20; page++) {
      const html = await session.post(siteBase() + '/common/schoolList.do', { currPage: String(page), listCo: '50', enfsSe: code, sgnrSe: '', inpSrchwrd: '' });
      const { total, items } = parseDirectory(html);
      if (!items.length) break;
      got += items.length;
      for (const it of items) {
        if (out.some(x => x.name === it.name && x.sysId === it.sysId)) continue;
        out.push({ name: it.name, level: LEVELS[code], region: /서귀포시/.test(it.address) ? '서귀포시' : '제주시', phone: it.phone, address: it.address, url: it.url, sysId: it.sysId });
      }
      if (total != null && got >= total) break;            // 그 학교급을 다 읽었으면 빈 쪽을 확인하러 가지 않는다
    }
  }
  return out;
}

function userFile() { return path.join(config.home(), 'schools.json'); }
function bundledFile() { return path.join(__dirname, '..', 'data', 'schools.json'); }

function load() {
  for (const f of [userFile(), bundledFile()]) {
    try {
      const d = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (d && Array.isArray(d.schools)) return d;
    } catch (e) { /* 다음 것 */ }
  }
  return { fetchedAt: null, schools: [] };
}

function saveUser(schools) {
  fs.mkdirSync(config.home(), { recursive: true });
  fs.writeFileSync(userFile(), JSON.stringify({ fetchedAt: new Date().toISOString(), schools }, null, 1) + '\n', 'utf8');
  return userFile();
}

const norm = s => String(s || '').replace(/\s+/g, '');
function search(q, o = {}) {
  const key = norm(q);
  return load().schools
    .filter(s => !o.level || s.level === o.level)
    .filter(s => !key || norm(s.name).includes(key))
    .slice(0, o.limit || 50);
}
function find(sysId) {
  return load().schools.find(s => s.sysId && s.sysId === sysId) || null;
}

module.exports = { LEVELS, normalizeHomepage, parseDirectory, fetchAll, load, saveUser, search, find, userFile, bundledFile };
