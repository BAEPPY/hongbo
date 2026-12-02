'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const diag = require('../lib/diag');

const FORM = `<div id="wrap"><span class="user">홍길동님</span><a href="/x/logout.do?t=abc">로그아웃</a>
<form id="frm" action="/halla-e/na/ntt/insertNtt.do?secret=1"><table><tr><th>제목</th><td><input type="text" name="nttSj" value="비밀 제목" placeholder="제목을 입력"></td></tr></table>
<textarea name="nttCn">본문 비밀</textarea><iframe id="ed" src="/editor/x.html?k=1"></iframe>
<label for="f">첨부파일</label><input type="file" name="file_1" id="f"><p>학생 김철수가 참여</p>
<select name="open"><option value="Y" selected>공개</option><option value="N">비공개</option></select>
<input type="hidden" name="token" value="tok-999"><input type="button" value="임시저장">
<a href="#" class="btn">글쓰기</a><a href="#">홍길동</a><button type="submit">등록</button>
<script>var pw = 'in-script-secret';</script><img src="/a.jpg"><img src="/b.jpg"></form></div>`;

test('구조만 남기고 값·글자·이름은 뺀다', () => {
  const o = diag.outlineHtml(FORM);
  for (const s of ['div#wrap', 'form#frm', 'input[name=nttSj][type=text]', 'textarea[name=nttCn]', 'iframe#ed', 'input#f[name=file_1][type=file]',
    'th "제목"', 'label[for=f] "첨부파일"', 'a.btn "글쓰기"', 'a "로그아웃"', 'button[type=submit] "등록"', 'select[name=open]', 'option "공개"',
    'input[name=token][type=hidden]', 'input[type=button] "임시저장"', 'img ×2', 'script'])
    assert.ok(o.includes(s), s + '\n' + o);
  for (const s of ['비밀 제목', '본문 비밀', '홍길동', '김철수', 't=abc', 'k=1', 'tok-999', 'in-script-secret', 'secret=1', '제목을 입력', 'a.jpg'])
    assert.ok(!o.includes(s), s + '\n' + o);
  assert.ok(o.includes('form#frm[action=/halla-e/na/ntt/insertNtt.do]'));      // 주소는 경로만
  assert.ok(o.includes('iframe#ed[src=/editor/x.html]'));
  const lines = o.split('\n');
  assert.ok(lines.find(l => l.includes('input[name=nttSj]')).startsWith('        '));   // 깊이만큼 들여쓰기
});

test('빈 상자는 건너뛰고, 너무 크면 자른다', () => {
  assert.equal(diag.outlineHtml('<div><div></div><span></span><p></p></div>'), 'div');
  const big = '<ul>' + '<li><a href="#">글쓰기</a></li>'.repeat(2000) + '</ul>';
  const lines = diag.outlineHtml(big).split('\n');
  assert.ok(lines.length <= 601, String(lines.length));
  assert.match(lines[lines.length - 1], /^… \(\d+개 더\)$/);
  assert.equal(diag.outlineHtml(big, { maxNodes: 5 }).split('\n').length, 6);
  assert.equal(diag.outlineHtml(''), '');
});

test('가리기', () => {
  assert.equal(diag.redact('id=teacher01 이름 홍길동 teacher01', ['teacher01', '', null, '홍길동']), 'id=[가림] 이름 [가림] [가림]');
  assert.equal(diag.redact('a.b', ['.']), 'a[가림]b');                          // 정규식 글자도 글자 그대로
  assert.equal(diag.redact('x', []), 'x');
});

const BOARD = {
  capturedAt: '2026-12-02T01:00:00.000Z', listUrlPath: '/halla-e/na/ntt/selectNttList.do', loginState: 'in', nameShown: true,
  autoLogout: { timerShown: true, extendButton: false }, certDialogSeen: null,
  editor: { kind: 'namo' }, writeForm: { found: true, titleInput: 'nttSj', fileInputs: 1, submitTexts: ['등록', '취소'] },
  frames: [{ urlPath: '/halla-e/na/ntt/write.do', outline: 'form#nttForm\n  input[name=nttSj][type=text]\n  span "teacher01"' }]
};
const DATA = {
  app: { version: '0.2.0' }, os: { platform: 'win32', release: '10.0.26100' }, generatedAt: '2026-12-02T01:02:03.000Z',
  browser: { launched: true, channel: 'chrome', version: '143.0.1', error: null },
  collect: { newsList: 'ok', noticeList: 'ok', noticeBody: 'ok', newsBody: 'none' },
  boards: { news: BOARD, notice: null }, errors: ['수집 실패: 예시'], secrets: ['teacher01', '866가나다001', '가나다']
};

test('보고서: 첫 줄 안내, 항목들, 가릴 글자가 없다', () => {
  const text = diag.buildReport(DATA);
  const lines = text.split('\n');
  assert.equal(lines[0], '홍보 도우미 진단 보고서');
  assert.equal(lines[1], '이 파일에는 암호, 쿠키, 글 내용, 사진, 이름, 아이디가 들어 있지 않습니다.');
  for (const s of ['프로그램 0.2.0', 'win32 10.0.26100', '크롬: 띄움 (chrome 143.0.1)', '학교소식 목록: ok', '공지사항 본문: ok', '학교소식 본문: none',
    '[학교소식]', '로그인 상태: in', '로그인한 사람 이름 표시: 있음', '남은 시간 표시: 있음', '연장 버튼: 없음', '인증서 창이 화면 안에서 보임: 모름',
    '편집기: namo', '제목 입력란: nttSj', '파일 입력란: 1개', '버튼: 등록, 취소', '/halla-e/na/ntt/write.do', 'input[name=nttSj][type=text]',
    '[공지사항]\n점검하지 않음', '수집 실패: 예시'])
    assert.ok(text.includes(s), s + '\n' + text);
  assert.ok(!text.includes('teacher01') && !text.includes('가나다'));
  assert.ok(text.includes('span "[가림]"'));
});

test('보고서: 크롬을 못 띄운 경우와 인증서 창 여부', () => {
  const failed = diag.buildReport(Object.assign({}, DATA, { browser: { launched: false, channel: null, version: null, error: '크롬을 띄우지 못했습니다: spawn ENOENT' }, boards: { news: null, notice: null } }));
  assert.ok(failed.includes('크롬: 띄우지 못함 — 크롬을 띄우지 못했습니다: spawn ENOENT'));
  const seen = diag.buildReport(Object.assign({}, DATA, { boards: { news: Object.assign({}, BOARD, { certDialogSeen: true }), notice: Object.assign({}, BOARD, { certDialogSeen: false, writeForm: { found: false, titleInput: null, fileInputs: 0, submitTexts: [] } }) } }));
  assert.ok(seen.includes('인증서 창이 화면 안에서 보임: 예'));
  assert.ok(seen.includes('인증서 창이 화면 안에서 보임: 아니오'));
  assert.ok(seen.includes('글쓰기 화면: 찾지 못함'));
  assert.doesNotThrow(() => diag.buildReport({}));                                 // 자료가 비어도 죽지 않는다
});

/* ── 검토에서 나온 개인정보 구멍 ─────────────────────────────────── */

test('이름표처럼 생긴 자리에 든 이름·번호·글 제목은 적지 않는다', () => {
  const o = diag.outlineHtml(`<form><button class="my">홍길동님</button><label for="c0">김영희()001</label><table><tr><th scope="row"><a href="#">우리 반 소식 글 제목</a></th><td>x</td></tr>
    <tr><th>제목</th><td><input name="nttSj"></td></tr></table><label>공공누리</label><label>연락처 010-1234-5678</label>
    <select name="writer">${Array.from({ length: 30 }, (_, i) => `<option>교사${'가나다라마바사아자차카타파하'[i % 14]}</option>`).join('')}</select>
    <select name="open"><option>공개</option><option>비공개</option></select></form>`);
  for (const s of ['홍길동', '김영희', '우리 반 소식', '010-1234', '교사가', '교사나']) assert.ok(!o.includes(s), s + '\n' + o);
  for (const s of ['th "제목"', 'label "공공누리"', 'option "공개"', 'button.my', 'label[for=c0]', 'select[name=writer]']) assert.ok(o.includes(s), s + '\n' + o);
});

test('엄격하게: 정해 둔 낱말만 적는다 (로그인 화면과 인증서 창)', () => {
  const html = `<div><label for="pw">인증서 암호</label><input type="password" id="pw" value="x"><table><tr><th>사용자</th><th>만료일</th></tr><tr><td>866홍길동001</td><td>2028-11-28</td></tr></table>
    <label>홍길동</label><button>확인</button><button>취소</button><button>이상한 버튼</button><a>인증서 보기</a></div>`;
  const o = diag.outlineHtml(html, { strict: true });
  for (const s of ['label[for=pw] "인증서 암호"', 'th "사용자"', 'th "만료일"', 'button "확인"', 'button "취소"', 'a "인증서 보기"', 'input#pw[type=password]']) assert.ok(o.includes(s), s + '\n' + o);
  for (const s of ['홍길동', '866', '2028', '이상한 버튼']) assert.ok(!o.includes(s), s + '\n' + o);
});

test('주소의 ;jsessionid 도 떼고, 컴퓨터 계정 이름이 든 경로도 가린다', () => {
  const o = diag.outlineHtml('<form action="/halla-e/na/ntt/insertNtt.do;jsessionid=ABC123?x=1"><iframe src="/ed/x.html;jsessionid=ZZ9"></iframe></form>');
  assert.ok(o.includes('form[action=/halla-e/na/ntt/insertNtt.do]') && o.includes('iframe[src=/ed/x.html]') && !/ABC123|ZZ9/.test(o), o);
  const text = diag.buildReport({ browser: { launched: false, error: '크롬을 띄우지 못했습니다: chrome: Failed to launch C:\\Users\\teacher kim\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe | msedge: spawn /home/kimteacher/.cache/x ENOENT' } });
  assert.ok(text.includes('C:\\Users\\[가림]\\AppData\\Local\\Google') && text.includes('/home/[가림]/.cache/x'), text);
  assert.ok(!text.includes('teacher kim') && !text.includes('kimteacher'));
});

test('보고서: 로그인 화면, 인증서 창, 로그인 표시 주변 구조', () => {
  const text = diag.buildReport({
    browser: { launched: true, channel: 'chrome', version: '1' },
    login: { page: { urlPath: '/common/lo/login/loginPage.do', outline: 'form#loginForm\n  input[name=userId][type=text]' }, certDialog: { urlPath: '/common/lo/login/loginPage.do', outline: 'div#ksign\n  label "인증서 암호"' } },
    boards: { news: null, notice: { loginState: 'in', nameShown: true, loginArea: 'div.util\n  span\n  a "로그아웃"', writeForm: { found: false }, frames: [] } }
  });
  for (const s of ['[로그인 화면]\n주소: /common/lo/login/loginPage.do\nform#loginForm', '[인증서 창]\n주소: /common/lo/login/loginPage.do\ndiv#ksign', '로그인 표시 주변:\ndiv.util\n  span\n  a "로그아웃"'])
    assert.ok(text.includes(s), s + '\n' + text);
  const none = diag.buildReport({ browser: { launched: true } });
  assert.ok(none.includes('[로그인 화면]\n보지 못함') && none.includes('[인증서 창]\n화면 안에서 보지 못함'));
});
