'use strict';
/**
 * 시험용 가짜 학교 사이트. 실제 사이트(school.jje.go.kr)에서 받아 줄인 화면(test/fixtures/site)을 돌려줍니다.
 * HONGBO_SITE_BASE 를 이 서버 주소로 두고 씁니다.
 *
 *   GET  /<학교>/na/ntt/selectNttList.do   목록 (쿠키 JSESSIONID 를 줌). 로그인 쿠키(LOGIN=1)가 있으면 위쪽에 로그아웃·글쓰기가 보임
 *   POST /<학교>/na/ntt/selectNttInfo.do   글 보기. 쿠키가 없거나 학교소식(114350)이면 열람권한 페이지
 *   GET  /<학교>/main.do                   메뉴
 *   POST /common/schoolList.do             제주학교찾기
 *   GET  /fake-login                       로그인 화면(시험이 버튼을 눌러 사용자를 흉내 냄)
 *   GET  /<학교>/na/ntt/write.do           글쓰기 화면
 */
const fs = require('fs');
const path = require('path');
const http = require('http');

const fx = n => fs.readFileSync(path.join(__dirname, 'fixtures', 'site', n), 'utf8');
const page = body => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>시험</title></head><body>${body}</body></html>`;
const EMPTY_PHOTO = page('<form id="srchForm" method="post"></form><div class="photo_list"><ul></ul></div>');
const EMPTY_TABLE = page('<form id="srchForm" method="post"></form><table><thead><tr><th>번호</th><th>제목</th><th>작성자</th><th>등록일</th><th>조회</th></tr></thead><tbody><tr><td colspan="5">등록된 게시물이 없습니다.</td></tr></tbody></table>');

function header(sys, loggedIn, bbsId) {
  return loggedIn
    ? `<div id="top"><span>시험교사님</span><a href="/fake-logout">로그아웃</a><span id="timer">자동 로그아웃까지 남은 시간 29분 59초</span><a href="#" id="ext">연장</a><a class="btn" href="/${sys}/na/ntt/write.do?bbsId=${bbsId}">글쓰기</a></div>`
    : `<div id="top"><a href="javascript:totalLogin('${sys}','')">로그인</a></div>`;
}

function startFakeSite(opts = {}) {
  const requests = [];
  const state = { posts: [] };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      const u = new URL(req.url, 'http://x');
      const cookie = req.headers.cookie || '';
      requests.push({ method: req.method, path: u.pathname, query: u.search, cookie, ua: req.headers['user-agent'] || '', referer: req.headers.referer || '', body });
      const send = (status, html, headers) => { res.writeHead(status, Object.assign({ 'content-type': 'text/html; charset=utf-8' }, headers || {})); res.end(html); };
      if (opts.fail && opts.fail.path.test(u.pathname + u.search)) return send(opts.fail.status || 503, 'x');
      const loggedIn = /LOGIN=1/.test(cookie);
      let m;

      if (req.method === 'GET' && (m = /^\/([\w-]+)\/na\/ntt\/selectNttList\.do$/.exec(u.pathname))) {
        const sys = m[1], bbsId = u.searchParams.get('bbsId'), p = Number(u.searchParams.get('currPage') || 1);
        let html;
        if (bbsId === '114350') html = p === 1 ? fx('news-list.html') : p === 2 ? fx('news-list-p2.html') : EMPTY_PHOTO;
        else html = p === 1 ? fx('notice-list.html') : EMPTY_TABLE;
        html = html.replace('<body>', '<body>' + header(sys, loggedIn, bbsId));
        return send(200, html, { 'set-cookie': 'JSESSIONID=t; Path=/; HttpOnly' });
      }
      if (req.method === 'POST' && /^\/[\w-]+\/na\/ntt\/selectNttInfo\.do$/.test(u.pathname)) {
        state.views = (state.views || 0) + 1;
        const custom = opts.onView ? opts.onView({ bbsId: u.searchParams.get('bbsId'), nttSn: u.searchParams.get('nttSn'), n: state.views, cookie }) : null;
        if (custom && custom.redirect) return send(302, '', { location: custom.redirect });
        if (custom && custom.html != null) return send(200, custom.html);
        if (!/JSESSIONID=t/.test(cookie) || u.searchParams.get('bbsId') === '114350') return send(200, fx('view-denied.html'));
        return send(200, fx('notice-view.html'));
      }
      if (req.method === 'GET' && (m = /^\/([\w-]+)\/main\.do$/.exec(u.pathname))) {
        if (m[1] === 'halla-e') return send(200, fx('halla-menu.html'));
        if (m[1] === 'gosan-e') return send(200, fx('other-main.html'));
        return send(404, 'x');
      }
      if (req.method === 'POST' && u.pathname === '/common/schoolList.do') {
        const p = Number(new URLSearchParams(body).get('currPage') || 1);
        return send(200, p <= 1 ? fx('directory-page.html') : page('<form id="srchForm" method="post"></form><table><thead><tr><th>순번</th><th>학교명</th></tr></thead><tbody></tbody></table>'));
      }
      if (req.method === 'GET' && u.pathname === '/fake-login') {
        return send(200, page(`<h1>사용자 로그인</h1><div id="cert"><label for="pw">인증서 암호</label><input type="password" id="pw" name="pw"></div>
<button id="do-login" onclick="document.cookie='LOGIN=1; path=/'; location.href='${u.searchParams.get('ret') || '/halla-e/na/ntt/selectNttList.do?mi=104427&bbsId=114347'}'">확인</button>`));
      }
      if (req.method === 'GET' && u.pathname === '/fake-logout') return send(200, page('<p>로그아웃</p>'), { 'set-cookie': 'LOGIN=; Path=/; Max-Age=0' });
      if (req.method === 'GET' && u.pathname === '/fake-editor') return send(200, page('<div class="NamoSE_editarea" contenteditable="true"></div>'));
      if (req.method === 'GET' && (m = /^\/([\w-]+)\/na\/ntt\/write\.do$/.exec(u.pathname))) {
        if (!loggedIn) return send(200, '<!DOCTYPE html><html><head><script>alert(\'로그인이 필요합니다.\');</script></head></html>');
        return send(200, page(`${header(m[1], true, u.searchParams.get('bbsId'))}
<form id="nttForm" method="post" action="/${m[1]}/na/ntt/insertNtt.do"><table>
<tr><th><label for="nttSj">제목</label></th><td><input type="text" id="nttSj" name="nttSj" value=""></td></tr>
<tr><td colspan="2"><textarea name="nttCn" style="display:none"></textarea><iframe id="editorFrame" src="/fake-editor" title="본문 편집기"></iframe></td></tr>
<tr><th>첨부파일</th><td><input type="file" name="file_1" multiple><a href="#" class="btn_file">파일선택</a></td></tr>
</table><a href="#" class="btn save">등록</a><a href="#" class="btn">취소</a></form>`));
      }
      send(404, 'x');
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({
    base: 'http://127.0.0.1:' + server.address().port,
    requests, state,
    close: () => new Promise(r => { server.closeAllConnections && server.closeAllConnections(); server.close(r); })
  })));
}

module.exports = { startFakeSite };
