'use strict';
/**
 * 설정 파일: <홈>/.hongbo/config.json
 *
 *   provider          글을 만들 AI 회사 (anthropic | openai | gemini)
 *   providers.<id>    { apiKey, model }
 *   school            { name, short, phone, principal, sysId }  ← 다른 학교에서 쓰려면 여기를 바꿉니다 (규칙·예시의 학교명이 따라 바뀜)
 *   boards            우리 학교 홈페이지의 두 게시판 { news, notice } = { name, mi, bbsId, photos: 'attach'|'body'|'both' }
 *   follow            계속 읽는 다른 학교 [{ sysId, name, boards: [{ name, mi, bbsId }] }]
 *   collect           수집 { everyHours, maxPages, maxBodies, delayMs, followMaxBodies, followMax }
 *   login             로그인 { method: 'cert'|'member', portalId, certUser, expectName, waitMinutes, extend, extendMinutes, extendMaxHours, idleMinutes }
 *                     ※ 인증서 암호를 넣는 칸은 없습니다. 암호는 저장하지 않습니다.
 *   photoRoot         활동 사진 폴더(그 아래 활동별 하위 폴더)
 *   board             (예전 판) 교육청 게시판 게시 설정. 게시 부분을 바꿀 때까지만 남겨 둡니다.
 *   photos            { max, maxSide }
 *
 * API 키는 환경 변수(ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY|GOOGLE_API_KEY)가 있으면 그것을 우선합니다.
 * 키는 이 컴퓨터의 사용자 폴더에 평문으로 저장되므로, 공용 컴퓨터에서는 환경 변수 방식을 쓰세요.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const providers = require('./engine/providers');

const DEFAULTS = {
  provider: 'anthropic',
  providers: {},
  school: { name: '한라초등학교', short: '한라초', phone: '064-740-9500', principal: '오상남', sysId: 'halla-e' },
  boards: {
    news: { name: '학교소식', mi: '104437', bbsId: '114350', photos: 'attach' },
    notice: { name: '공지사항', mi: '104427', bbsId: '114347', photos: 'body' }
  },
  follow: [],
  collect: { everyHours: 6, maxPages: 3, maxBodies: 20, delayMs: 1500, followMaxBodies: 5, followMax: 10 },
  login: { method: 'cert', portalId: '', certUser: '', expectName: '', waitMinutes: 5, extend: true, extendMinutes: 10, extendMaxHours: 8, idleMinutes: 10 },
  photoRoot: '',
  board: {
    listUrl: 'https://www.jje.go.kr/board/list.jje?boardId=BBS_0000217&menuCd=DOM_000000202001000000',
    searchUrl: 'https://www.jje.go.kr/board/list.jje?boardId=BBS_0000217&menuCd=DOM_000000202001000000&searchType=DATA_TITLE&keyword=',
    category: '유치원/초등학교',
    region: '제주시',
    trailer: true
  },
  photos: { max: 4, maxSide: 1600 },
  // 초안: 참고 예시를 몇 편 붙일지 (0 이면 안 붙임). 그 가운데 ownExamples 편은 우리 학교의 최근 홍보글에서 고릅니다.
  draft: { recentExamples: 12, ownExamples: 8 }
};

function home() {
  return process.env.HONGBO_HOME || path.join(os.homedir(), '.hongbo');
}
function file() { return path.join(home(), 'config.json'); }

function deepMerge(base, over) {
  const out = Object.assign({}, base);
  for (const [k, v] of Object.entries(over || {})) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object'
      ? deepMerge(base[k], v) : v;
  }
  return out;
}

function readRaw() {
  try {
    const raw = JSON.parse(fs.readFileSync(file(), 'utf8'));
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch (e) { return {}; }
}
/** 예전 판(0.1.0) 설정을 새 이름으로 옮긴다. 교육청 게시판 수집 설정(scan, schoolSite)은 버린다. */
function migrate(raw) {
  const out = Object.assign({}, raw);
  if (out.scan && out.scan.delayMs != null && !(out.collect && out.collect.delayMs != null)) out.collect = Object.assign({}, out.collect, { delayMs: out.scan.delayMs });
  delete out.scan;
  delete out.schoolSite;
  return out;
}
function load() { return deepMerge(DEFAULTS, migrate(readRaw())); }
function save(patch) {
  fs.mkdirSync(home(), { recursive: true });
  const next = deepMerge(readRaw(), patch);
  fs.writeFileSync(file(), JSON.stringify(next, null, 2) + '\n', 'utf8');
  return load();
}

/** 점 표기 경로로 값 설정: set('school.phone', '064-…') */
function setPath(dotted, value) {
  const keys = dotted.split('.');
  const patch = {};
  let cur = patch;
  keys.forEach((k, i) => { if (i === keys.length - 1) cur[k] = value; else cur = cur[k] = {}; });
  return save(patch);
}

/** 우리 학교 게시판 하나 (key: 'news' | 'notice') */
function ownBoard(cfg, key) {
  const b = cfg.boards && cfg.boards[key];
  if (!b) throw new Error('모르는 게시판입니다: ' + key);
  return { sysId: cfg.school.sysId, school: cfg.school.name, key, name: b.name, mi: b.mi, bbsId: b.bbsId };
}

function apiKey(providerId, cfg) {
  const c = cfg || load();
  const p = providers.get(providerId || c.provider);
  for (const env of p.envKeys) if (process.env[env]) return process.env[env].trim();
  return ((c.providers[p.id] || {}).apiKey || '').trim();
}
function model(providerId, cfg) {
  const c = cfg || load();
  const p = providers.get(providerId || c.provider);
  return ((c.providers[p.id] || {}).model || '').trim() || p.defaultModel;
}

/** 키 원문을 감춘 요약 (화면·채팅 출력용) */
function summary(cfg) {
  const c = cfg || load();
  const out = Object.assign({}, c, { providers: {} });
  for (const p of providers.PROVIDERS) {
    const key = apiKey(p.id, c);
    out.providers[p.id] = {
      hasKey: !!key,
      keyHint: key ? key.slice(0, 7) + '…' + key.slice(-4) : '',
      fromEnv: p.envKeys.some(e => !!process.env[e]),
      model: model(p.id, c)
    };
  }
  out.configPath = file();
  return out;
}

module.exports = { DEFAULTS, home, file, load, save, setPath, ownBoard, apiKey, model, summary };
