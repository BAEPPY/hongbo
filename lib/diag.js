'use strict';
/**
 * 진단 보고서: 학교 PC 에서만 볼 수 있는 화면(로그인, 글쓰기)의 "구조"를 글로 적어, 프로그램을 맞추는 데 씁니다.
 *
 * 보고서에 들어가는 것   요소 이름·id·class·name·type, 입력란 이름표(label·th·버튼 글자), 주소의 경로
 * 절대 들어가지 않는 것  입력란에 들어 있는 값, 본문·표·문단의 글자, 주소의 쿼리, 스크립트 내용, 사진 주소
 *                       → 그래서 암호, 쿠키, 글 내용, 이름, 아이디가 섞여 들어갈 길이 없습니다.
 * 링크(a)와 span 의 글자는 "글쓰기", "로그아웃"처럼 정해 둔 낱말일 때만 적습니다(로그인한 사람 이름이 이런 자리에 나오기 때문).
 * 마지막으로 설정에 적힌 아이디·인증서 사용자·이름을 한 번 더 가립니다.
 */
const cheerio = require('cheerio');

const TEXT_OK = new Set(['label', 'th', 'legend', 'button', 'option']);
const WORDS = /^(글쓰기|쓰기|등록|저장|확인|취소|목록|수정|삭제|로그인|로그아웃|연장|시간연장|파일선택|찾아보기|파일 ?추가|첨부|사진|이미지|삽입)$/;
const OPAQUE = new Set(['script', 'style', 'svg', 'noscript']);
const SKIP = new Set(['br', 'hr', 'wbr', 'col', 'colgroup', 'link', 'meta', 'title', 'head']);
const EMPTY_SKIP = new Set(['div', 'span', 'p', 'li']);
const squash = s => String(s || '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
const clip = (s, n) => (s.length > n ? s.slice(0, n) : s);
const pathOnly = s => String(s || '').split(/[?#]/)[0];

/** HTML → 구조 요약 (한 줄에 요소 하나, 깊이만큼 두 칸 들여쓰기) */
function outlineHtml(html, o = {}) {
  const maxNodes = o.maxNodes || 600;
  const $ = cheerio.load(html || '');
  const lines = [];
  let extra = 0;

  function describe(el) {
    const tag = el.tagName.toLowerCase();
    const a = el.attribs || {};
    let s = tag;
    if (a.id) s += '#' + clip(a.id, 40);
    if (a.class) s += squash(a.class).split(' ').filter(Boolean).slice(0, 3).map(c => '.' + clip(c, 30)).join('');
    if (a.name) s += `[name=${clip(a.name, 40)}]`;
    if (a.type) s += `[type=${clip(a.type, 20)}]`;
    if (tag === 'form' && a.action) s += `[action=${clip(pathOnly(a.action), 80)}]`;
    if (tag === 'iframe' && a.src) s += `[src=${clip(pathOnly(a.src), 80)}]`;
    let text = '';
    if (TEXT_OK.has(tag)) text = squash($(el).text());
    else if (tag === 'input' && /^(button|submit|reset)$/i.test(a.type || '')) text = squash(a.value);
    else if (tag === 'a' || tag === 'span') { const t = squash($(el).text()); if (WORDS.test(t)) text = t; }
    if (text) s += ` "${clip(text, 20)}"`;
    return { tag, line: s, hasText: !!text };
  }

  function walk(el, depth) {
    const kids = (el.children || []).filter(c => c.type === 'tag' || c.type === 'script' || c.type === 'style');
    for (let i = 0; i < kids.length; i++) {
      const kid = kids[i];
      const tag = kid.tagName.toLowerCase();
      if (SKIP.has(tag)) continue;
      if (tag === 'img') {                                      // 이어진 사진은 개수로 합친다
        let n = 1;
        while (i + 1 < kids.length && kids[i + 1].tagName.toLowerCase() === 'img') { n++; i++; }
        push(depth, n > 1 ? `img ×${n}` : 'img');
        continue;
      }
      const d = describe(kid);
      const inner = (kid.children || []).some(c => c.type === 'tag');
      if (EMPTY_SKIP.has(tag) && !inner && !d.hasText) continue;   // 빈 상자는 건너뛴다
      push(depth, d.line);
      if (!OPAQUE.has(tag)) walk(kid, depth + 1);
    }
  }
  function push(depth, text) {
    if (lines.length >= maxNodes) { extra++; return; }
    lines.push('  '.repeat(depth) + text);
  }

  const body = $('body').get(0);
  if (body) walk(body, 0);
  if (extra) lines.push(`… (${extra}개 더)`);
  return lines.join('\n');
}

/** 가릴 글자들을 모두 [가림] 으로 */
function redact(text, secrets) {
  let out = String(text == null ? '' : text);
  for (const s of secrets || []) {
    if (typeof s !== 'string' || !s) continue;
    out = out.split(s).join('[가림]');
  }
  return out;
}

const yn = v => (v ? '있음' : '없음');
const BOARD_NAMES = { news: '학교소식', notice: '공지사항' };

function boardSection(name, b) {
  const L = ['', `[${name}]`];
  if (!b) { L.push('점검하지 않음'); return L; }
  const lo = b.autoLogout || {};
  const wf = b.writeForm || {};
  L.push(`점검한 때: ${b.capturedAt || '?'}`);
  L.push(`목록 주소: ${b.listUrlPath || '?'}`);
  L.push(`로그인 상태: ${b.loginState || 'unknown'}`);
  L.push(`로그인한 사람 이름 표시: ${yn(b.nameShown)}`);
  L.push(`남은 시간 표시: ${yn(lo.timerShown)}`);
  L.push(`연장 버튼: ${yn(lo.extendButton)}`);
  L.push(`인증서 창이 화면 안에서 보임: ${b.certDialogSeen == null ? '모름' : b.certDialogSeen ? '예' : '아니오'}`);
  L.push(`편집기: ${(b.editor && b.editor.kind) || 'unknown'}`);
  L.push(`글쓰기 화면: ${wf.found ? '찾음' : '찾지 못함'}`);
  if (wf.found) {
    L.push(`제목 입력란: ${wf.titleInput || '찾지 못함'}`);
    L.push(`파일 입력란: ${wf.fileInputs || 0}개`);
    L.push(`버튼: ${(wf.submitTexts || []).join(', ') || '없음'}`);
  }
  (b.frames || []).forEach((f, i) => {
    L.push(`── 화면 ${i + 1}: ${f.urlPath || '?'}`);
    L.push(f.outline || '(비어 있음)');
  });
  return L;
}

/** 진단 보고서 글 */
function buildReport(data) {
  const d = data || {};
  const br = d.browser || {};
  const c = d.collect || {};
  const L = [
    '홍보 도우미 진단 보고서',
    '이 파일에는 암호, 쿠키, 글 내용, 사진, 이름, 아이디가 들어 있지 않습니다.',
    `만든 때: ${d.generatedAt || new Date().toISOString()}`,
    `프로그램 ${(d.app && d.app.version) || '?'} · ${(d.os && d.os.platform) || '?'} ${(d.os && d.os.release) || ''}`.trim(),
    br.launched ? `크롬: 띄움 (${br.channel || '?'} ${br.version || '?'})` : `크롬: 띄우지 못함 — ${br.error || '점검을 시작하지 않음'}`,
    '',
    '[수집]',
    `학교소식 목록: ${c.newsList || '확인 안 함'}`,
    `공지사항 목록: ${c.noticeList || '확인 안 함'}`,
    `공지사항 본문: ${c.noticeBody || '확인 안 함'}`,
    `학교소식 본문: ${c.newsBody || '확인 안 함'}`
  ];
  const boards = d.boards || {};
  for (const key of ['news', 'notice']) L.push(...boardSection(BOARD_NAMES[key], boards[key]));
  if (d.errors && d.errors.length) { L.push('', '[오류]'); for (const e of d.errors) L.push('- ' + e); }
  return redact(L.join('\n'), d.secrets) + '\n';
}

module.exports = { outlineHtml, redact, buildReport };
