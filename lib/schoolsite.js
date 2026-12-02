'use strict';
/**
 * 학교 홈페이지(school.jje.go.kr/<학교ID>) 게시판 읽기.
 *
 *   목록은 두 가지 모양이 있습니다.
 *     사진 목록형  .photo_list li a.selectNttInfo[data-param=글번호]   (예: 한라초 학교소식)
 *     표 목록형    table tbody tr a.nttInfoBtn[data-id=글번호]        (예: 한라초 공지사항)
 *   글 보기는 div.bbs_ViewA 안에 h3(제목), ul.bbsV_data(작성자·등록일·조회수), div.bbsV_cont(본문), ul.bbsV_file(첨부 이름).
 *   로그인해야 읽히는 게시판은 글 보기 대신 alert('게시글 열람권한이 없습니다.') 만 있는 페이지가 옵니다.
 *
 * 첨부 파일과 사진은 읽지 않습니다. 이름과 개수만 적습니다.
 */
const cheerio = require('cheerio');
const { siteBase, normDate, createSession } = require('./http');

const squash = s => String(s || '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();

/** 목록 페이지 HTML → { kind, total, items } */
function parseList(html) {
  const $ = cheerio.load(html || '');
  const tm = /전체\s*([\d,]+)\s*건/.exec($('body').text());
  const total = tm ? Number(tm[1].replace(/,/g, '')) : null;

  if ($('.photo_list').length) {
    const items = [];
    $('.photo_list li a.selectNttInfo, .photo_list li a[data-nm="nttSn"]').each((i, a) => {
      const nttSn = $(a).attr('data-param') || '';
      const title = squash($(a).find('.lst_tit').text()) || squash($(a).attr('title'));
      if (!nttSn || !title) return;
      items.push({ nttSn, title, date: normDate($(a).find('.date').text()), pinned: false, photoDesc: squash($(a).find('p.hid').text()) });
    });
    return { kind: 'photo', total, items };
  }

  const table = $('table').filter((i, t) => $(t).find('a.nttInfoBtn').length > 0 || /제목/.test($(t).find('thead th').text())).first();
  if (table.length) {
    const items = [];
    table.find('tbody tr').each((i, tr) => {
      const a = $(tr).find('a.nttInfoBtn[data-id]').first();
      const nttSn = a.attr('data-id') || '';
      const title = squash(a.text());
      if (!nttSn || !title) return;
      const cells = $(tr).find('td').map((j, td) => squash($(td).text())).get();
      items.push({ nttSn, title, date: cells.map(normDate).find(Boolean) || '', pinned: !/^\d+$/.test(cells[0] || '') });
    });
    return { kind: 'table', total, items };
  }
  return { kind: 'unknown', total: null, items: [] };
}

/** 본문 영역 → 문단들. 글자가 있는 줄이 이어지면 한 문단, 빈 <p> 나 <br> 을 만나면 끊는다. */
function paragraphsOf($, cont) {
  const paragraphs = [];
  let cur = [];
  const flush = () => { if (cur.length) paragraphs.push(cur.join('\n')); cur = []; };
  cont.find('script, style').remove();
  cont.find('br').replaceWith('\n');
  cont.contents().each((i, node) => {
    const raw = node.type === 'text' ? node.data : $(node).text();
    const lines = String(raw || '').replace(/ /g, ' ').split('\n').map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (!lines.length) { if (node.type !== 'text') flush(); return; }
    cur.push(...lines);
  });
  flush();
  return paragraphs;
}

/** 글 보기 페이지 HTML → 글, 또는 { denied: true, reason } */
function parseView(html) {
  const $ = cheerio.load(html || '');
  const wrap = $('div.bbs_ViewA').first();
  if (!wrap.length) {
    // 글 보기 대신 안내창만 오는 경우. "권한"·"로그인" 안내만 게시판이 막힌 것이고, 그 밖(지워진 글 등)은 그 글이 없는 것입니다.
    const m = /alert\(\s*['"]([^'"]+)['"]\s*\)/.exec(html || '');
    if (!m) return { denied: false, unreadable: true, reason: '글 보기 화면을 읽지 못했습니다.' };
    return /권한|로그인/.test(m[1]) ? { denied: true, reason: m[1] } : { denied: false, missing: true, reason: m[1] };
  }
  const data = {};
  wrap.find('ul.bbsV_data li').each((i, li) => {
    const label = squash($(li).find('strong').first().text());
    if (label) data[label] = squash($(li).clone().find('strong').remove().end().text());
  });
  const cont = wrap.find('div.bbsV_cont').first();
  const bodyImages = cont.find('img').length;
  const paragraphs = paragraphsOf($, cont);
  const files = wrap.find('ul.bbsV_file li').map((i, li) => {
    const name = squash($(li).find('a').first().text()) || squash($(li).text()).replace(/\s*\(\s*\d+\s*회\s*\).*$/, '');
    return name ? { name } : null;
  }).get().filter(Boolean);
  const views = /\d/.test(data['조회수'] || '') ? Number(data['조회수'].replace(/[^\d]/g, '')) : null;
  return {
    denied: false,
    title: squash(wrap.find('h3').first().text()),
    author: data['작성자'] || '',
    date: normDate(data['등록일']),
    views,
    body: paragraphs.join('\n\n'),
    paragraphs,
    bodyImages,
    files
  };
}

/**
 * 학교 첫 화면(또는 아무 화면)의 메뉴 → 게시판 목록 (문서 순서).
 * 같은 게시판이 여러 이름으로 나옵니다: 먼저 묶음 이름(알림마당), 그다음 게시판 이름(공지사항), 첫 화면의 "… 더보기".
 * 그래서 "더보기"를 뺀 이름이 둘 이상이면 첫 번째를 묶음(group), 두 번째를 게시판 이름으로 봅니다.
 */
function parseBoards(html, sysId) {
  const $ = cheerio.load(html || '');
  const seen = new Map();                                   // bbsId → [{ name, mi, more }]
  $('a[href*="selectNttList.do"]').each((i, a) => {
    const href = ($(a).attr('href') || '').replace(/&amp;/g, '&');
    if (!href.includes('/' + sysId + '/na/ntt/selectNttList.do')) return;
    const mi = (/[?&]mi=(\d+)/.exec(href) || [])[1];
    const bbsId = (/[?&]bbsId=(\d+)/.exec(href) || [])[1];
    const text = squash($(a).text());
    if (!mi || !bbsId || !text) return;
    const more = /더보기$/.test(text);
    const name = more ? squash(text.replace(/더보기$/, '')) : text;
    if (!name) return;
    if (!seen.has(bbsId)) seen.set(bbsId, []);
    const list = seen.get(bbsId);
    if (!list.some(x => x.name === name)) list.push({ name, mi, more });
  });
  const out = [];
  for (const [bbsId, list] of seen) {
    const real = list.filter(x => !x.more);
    const pick = real.length >= 2 ? real[1] : (real[0] || list[0]);
    out.push({ name: pick.name, mi: pick.mi, bbsId, group: real.length >= 2 ? real[0].name : '' });
  }
  return out;
}

/** 읽을 만한 게시판 추천: 소식·행사·공지·알림, 앞에서 3개 */
function suggestBoards(boards) {
  return (boards || []).filter(b => /소식|행사|공지|알림/.test(b.name) && !/유치원|영양|보건|방과후|돌봄|가정통신/.test(b.name)).slice(0, 3);
}

function listUrl(board, page = 1) {
  const u = `${siteBase()}/${board.sysId}/na/ntt/selectNttList.do?mi=${board.mi}&bbsId=${board.bbsId}`;
  return page > 1 ? u + '&currPage=' + page : u;
}
function viewUrl(board, nttSn) {
  return `${siteBase()}/${board.sysId}/na/ntt/selectNttInfo.do?mi=${board.mi}&bbsId=${board.bbsId}&nttSn=${nttSn}`;
}

/* ── 가져오기 ─────────────────────────────────────────────────────────── */

// 글 보기는 그 게시판 목록을 먼저 받아 쿠키를 얻은 묶음(session)에서만 열립니다. 묶음마다 어느 게시판 목록을 받았는지 적어 둡니다.
const primed = new WeakMap();
const boardKey = b => b.sysId + '/' + b.bbsId;
function markPrimed(session, board) {
  if (!primed.has(session)) primed.set(session, new Set());
  primed.get(session).add(boardKey(board));
}

async function fetchList(board, page = 1, o = {}) {
  const session = o.session || createSession();
  const html = await session.get(listUrl(board, page));
  markPrimed(session, board);
  return parseList(html);
}

/**
 * 글 하나 읽기. 돌려주는 것은 parseView 의 결과에 url 을 더한 것:
 *   { denied: false, title, body, … }      읽음
 *   { denied: true, reason }               그 게시판은 로그인해야 본문이 열림
 *   { denied: false, missing: true, … }    지워졌거나 없는 글
 * 알 수 없는 화면(점검 안내 등)이면 던집니다.
 */
async function fetchView(board, nttSn, o = {}) {
  const session = o.session || createSession();
  const url = viewUrl(board, nttSn);
  const prime = async () => { await session.get(listUrl(board)); markPrimed(session, board); };
  const ask = async () => {
    try {
      return parseView(await session.post(url, { mi: board.mi, bbsId: board.bbsId, currPage: '', sysId: board.sysId }, { referer: listUrl(board) }));
    } catch (e) {
      // 글을 열면 로그인 화면으로 넘기는 게시판: 로그인 화면에는 가지 않고 "로그인 필요"로 본다
      if (e.code === 'REDIRECT_BLOCKED' && /\/lo\/|login/i.test(String(e.location))) return { denied: true, reason: '글을 열면 로그인 화면으로 넘어갑니다.', redirected: true };
      throw e;
    }
  };
  if (!(primed.get(session) || new Set()).has(boardKey(board))) await prime();
  let v = await ask();
  if (v.denied && !v.redirected) { await prime(); v = await ask(); }      // 쿠키가 낡아서일 수 있으니 목록을 다시 받고 한 번 더
  if (v.unreadable) throw new Error(v.reason);
  delete v.redirected;
  return Object.assign({ url }, v);
}

async function fetchBoards(sysId, o = {}) {
  const session = o.session || createSession();
  return parseBoards(await session.get(`${siteBase()}/${sysId}/main.do`), sysId);
}

module.exports = { parseList, parseView, parseBoards, suggestBoards, listUrl, viewUrl, fetchList, fetchView, fetchBoards };
