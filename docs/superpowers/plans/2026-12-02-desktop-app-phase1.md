# 홍보 도우미 데스크톱 프로그램 — 1단계 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 학교 PC 에 설치해 열 수 있는 프로그램의 첫 판을 만든다 — 설정, 제주 학교 목록, 학교 홈페이지 수집, 보관함 화면, 그리고 학교 PC 에서만 알 수 있는 것을 적어 오는 "점검"과 진단 보고서.

**Architecture:** 기존 `lib/`(CommonJS, Node 22)를 Electron 주 프로세스가 그대로 불러 쓴다. 교육청 누리집 읽기(`lib/jje.js`)를 없애고 학교 홈페이지 읽기(`lib/schoolsite.js`)로 바꾼다. 화면은 프레임워크 없는 HTML·JS 이고 `preload` 의 `window.hongbo.call(name, payload)` 하나로만 주 프로세스와 이야기한다. 점검은 `playwright-core` 로 PC 에 설치된 크롬을 띄워 사용자가 직접 로그인한 화면의 **구조만** 적는다.

**Tech Stack:** Node 22, Electron 45, electron-builder 26, playwright-core 1.63.0(브라우저 내려받지 않음), cheerio, sharp, node:test.

**Spec:** `docs/superpowers/specs/2026-12-02-desktop-app-design.md` (이 계획은 그 문서의 8.5 "1단계"다. 2단계 활동·초안 화면, 3단계 로그인·게시, 4단계 `hongbo post`·스킬·README 는 별도 계획으로 쓴다.)

## Global Constraints

- CommonJS, 파일 첫 줄 `'use strict';`, 주석과 화면 글자는 한국어. 기존 코드 방식(작은 함수, 의존성 주입으로 시험)을 따른다.
- 시험은 `node --test test/*.test.js`. 시험은 실제 사이트에 접속하지 않는다. 가짜 사이트는 `HONGBO_SITE_BASE` 로 주소를 바꿔 쓴다.
- 수집이 접속하는 곳은 `https://school.jje.go.kr` 뿐이다. 요청 사이 1.5초(`collect.delayMs`), User-Agent `Mozilla/5.0 (compatible; HallaHongbo/0.2; school PR helper)`.
- 절대 요청하지 않는 경로: `/common/nttFile`, `/upload/`, 경로에 `/lo/lo` 가 들어간 것, `/exc` `/edi` `/kca` `/sea` `/syn` `/tig` 로 시작하는 것.
- 수집은 로그인 없이 읽히는 것만 읽는다. 브라우저(로그인 세션)를 수집에 쓰지 않는다.
- 인증서 암호를 읽거나 넣거나 저장하는 코드는 어디에도 없다. 진단 보고서에는 입력값·본문 글자·이름·아이디가 들어가지 않는다.
- 설정·자료는 `~/.hongbo/`(`HONGBO_HOME` 으로 바꿈). 예전 `archive/index.json`, `archive/jje/` 는 건드리지 않는다.
- 저장소가 공개다. 시험 자료와 문서에 인증서 사용자 이름, 업무포털 아이디, 이메일을 넣지 않는다.
- 버전 `0.2.0`.
- 이 단계에서 `lib/post.js`, `lib/review.js`, `lib/photos.js`, `lib/vision.js`, `lib/memo.js`, `lib/folders.js`, `lib/engine/`, `skills/` 는 고치지 않는다(설정의 `board` 값도 그대로 둔다. 3·4단계에서 바꾼다).

## Review Focus

1. 사이트가 평소와 다른 것을 돌려줄 때(빈 목록, 구조가 다른 게시판, 열람권한 페이지, 5xx, 시간 초과): 수집이 멈추지 않고 그 게시판만 오류로 적고 넘어가야 한다. → Task 3, Task 6 시험.
2. 설정 파일이 예전 판(0.1.0)의 것일 때: 프로그램이 뜨고 새 기본값이 채워져야 한다. → Task 5 시험.
3. 진단 보고서에 개인정보가 섞이는 경우(로그인한 사람 이름이 버튼 옆 글자로 나옴, 입력란 `value` 에 아이디가 남아 있음): 보고서에 나오면 안 된다. → Task 7 시험.
4. PC 에 크롬도 엣지도 없거나 실행이 막힐 때: 프로그램이 죽지 않고 "크롬을 띄우지 못했습니다"를 보여 주고 그 사실이 보고서에 적혀야 한다. → Task 8 시험.
5. 수집 도중 프로그램을 끄거나 [지금 수집]을 연달아 누를 때: 수집이 겹쳐 돌지 않고, 보관함 목록 파일이 깨지지 않아야 한다. → Task 9 시험.

---

## 파일 구성

| 파일 | 맡는 일 |
|---|---|
| `lib/http.js` (새로) | 허용 주소 확인, 쉬는 시간, 쿠키를 기억하는 요청 묶음, 날짜 정리 |
| `lib/schoolsite.js` (새로, `lib/school.js` 대체) | 목록·글 보기·게시판 메뉴 읽기(순수 함수)와 가져오기 |
| `lib/directory.js` (새로) | 제주학교찾기 읽기, `data/schools.json` 읽기·검색 |
| `data/schools.json` (새로, 생성물) | 제주 학교 목록 |
| `scripts/build-school-list.js` (새로) | 위 파일을 만드는 스크립트 |
| `lib/config.js` (고침) | 새 기본값, 예전 설정 옮기기 |
| `lib/archive.js` (고침) | 열쇠를 `학교ID/게시판ID/글번호`로 |
| `lib/scan.js` (다시 씀) | 우리 학교 두 게시판 + 고른 학교 수집, 대조, 요약문 |
| `lib/draft.js` (고침) | 참고 예시 고르기 |
| `lib/diag.js` (새로) | 화면 구조 요약(값 없이), 가리기, 진단 보고서 글 |
| `lib/browser.js` (새로) | 설치된 크롬 띄우기, 화면 읽기, 로그인·편집기·자동 로그아웃 판별 |
| `lib/check.js` (새로) | 점검 절차 |
| `app/handlers.js`, `app/keys.js`, `app/scheduler.js` (새로) | 화면이 부르는 일들, API 키 암호화, 수집 주기 |
| `app/main.js`, `app/preload.js` (새로) | Electron 창과 통로 |
| `app/ui/index.html`, `app/ui/app.js`, `app/ui/style.css` (새로) | 화면 |
| `bin/hongbo.js` (고침) | `scan`·`archive` 명령을 새 수집에 맞춤, `schools` 명령 |
| `test/fake-site.js` (새로) | 시험용 가짜 학교 사이트 |
| `.github/workflows/build-windows.yml` (새로) | Windows 설치 파일 만들기 |
| `docs/처음_점검.md` (새로) | 설치와 점검 안내 |
| 지움 | `lib/jje.js`, `lib/school.js`, `test/jje.test.js`, `test/fixtures/jje-list.html`, `test/fixtures/jje-view.html` |

---

### Task 1: 시험 자료와 `lib/http.js`

**Files:**
- Create: `lib/http.js`, `test/http.test.js`, `test/fixtures/site/news-list.html`, `news-list-p2.html`, `notice-list.html`, `notice-view.html`, `view-denied.html`, `halla-menu.html`, `other-main.html`, `directory-page.html`
- Source: 2026-12-02 에 받아 둔 임시 폴더의 `halla-news.html`, `halla-news-p2.html`, `halla-notice.html`, `halla-notice-view.html`, `halla-news-view.html`(열람권한), `other-main.html`, `school-list.html`(학교 목록). 없으면 설계 문서 3절의 주소에서 한 번씩 다시 받는다(요청 사이 2초).

**Interfaces:**
- Produces:
  - `UA: string`
  - `siteBase(): string` — `process.env.HONGBO_SITE_BASE || 'https://school.jje.go.kr'`
  - `assertAllowed(url: string): void` — 허용되지 않으면 `Error('허용되지 않은 주소입니다: ' + url)`
  - `normDate(s: string): string` — `'2026.11.25'` → `'2026-11-25'`, 못 읽으면 `''`
  - `createSession(opts?: { delayMs?: number, fetch?: Function, sleep?: Function }): { get(url, o?: { referer?: string }): Promise<string>, post(url, fields: object, o?: { referer?: string }): Promise<string> }` — 쿠키를 기억하고(`Set-Cookie` → `Cookie`), 요청마다 `assertAllowed`, 요청 사이 `delayMs`(기본 1500), 응답이 200 이 아니면 `Error('학교 홈페이지 응답 ' + status + ' (' + url + ')')`, 20초 시간 초과.

- [ ] **Step 1: 시험 자료 만들기.** 각 원본에서 필요한 부분만 남겨 `test/fixtures/site/` 에 저장한다(파일당 40KB 이하, `<script>` 는 `view-denied.html` 것만 남김).
  - `news-list.html`, `news-list-p2.html`: `form#srchForm` 과 `.photo_list` 와 "전체 N 건" 글자가 든 요소.
  - `notice-list.html`: `form#srchForm` 과 목록 `table`.
  - `notice-view.html`: `div.bbs_ViewA` 전체.
  - `view-denied.html`: 212바이트 원본 그대로.
  - `halla-menu.html`: `halla-news.html` 에서 `selectNttList.do` 링크가 든 메뉴(`header` 또는 `nav`)만.
  - `other-main.html`: 고산초 첫 화면에서 `selectNttList.do` 링크가 든 메뉴만.
  - `directory-page.html`: 학교 목록 원본에서 `form#srchForm`, 목록 `table`, `form#pagingForm`, "전체 215 건" 글자.
- [ ] **Step 2: 실패하는 시험 쓰기** (`test/http.test.js`)

```js
test('허용 주소', () => {
  http.assertAllowed('https://school.jje.go.kr/halla-e/na/ntt/selectNttList.do?mi=1&bbsId=2');
  for (const bad of ['https://www.jje.go.kr/board/list.jje', 'https://school.jje.go.kr/common/nttFile/x.jpg',
    'https://school.jje.go.kr/upload/editor/a.jpg', 'https://school.jje.go.kr/common/lo/login/loginPage.do',
    'https://school.jje.go.kr/exc/x', 'http://school.jje.go.kr/halla-e/main.do', 'https://evil.example/halla-e/main.do'])
    assert.throws(() => http.assertAllowed(bad), /허용되지 않은 주소/);
});
test('날짜', () => { assert.equal(http.normDate('등록일 2026.11.25'), '2026-11-25'); assert.equal(http.normDate('x'), ''); });
test('쿠키를 기억하고 요청 사이에 쉰다', async () => {
  // 로컬 http 서버: GET /a 는 Set-Cookie: S=1, POST /b 는 받은 cookie·본문·user-agent·referer 를 그대로 돌려준다
  // HONGBO_SITE_BASE 를 그 서버로. sleep 을 가짜로 주입해 기다린 ms 를 모은다
  // 기대: post 응답에 'S=1', 'x=1&y=%ED%95%9C', UA 문자열, referer 가 들어 있다. 두 번째 요청 전에 sleep 이 1500 근처로 한 번 불렸다
});
test('200 이 아니면 오류', async () => { /* 서버가 503 → /학교 홈페이지 응답 503/ */ });
```

- [ ] **Step 3: 실패 확인** — `node --test test/http.test.js` → `Cannot find module '../lib/http'`.
- [ ] **Step 4: `lib/http.js` 구현.** `HONGBO_SITE_BASE` 가 있으면 그 origin 도 허용한다(경로 금지는 그대로 적용). `fetch` 는 Node 내장, `redirect: 'follow'`.
- [ ] **Step 5: 통과 확인** — `node --test test/http.test.js` → 4 pass.
- [ ] **Step 6: Commit** — `시험 자료(학교 홈페이지 2026-12-02)와 lib/http.js`

### Task 2: `lib/schoolsite.js` — 읽기(순수 함수)

**Files:**
- Create: `lib/schoolsite.js`, `test/schoolsite.test.js`

**Interfaces:**
- Consumes: `normDate` (Task 1)
- Produces:
  - `parseList(html): { kind: 'photo'|'table'|'unknown', total: number|null, items: Array<{ nttSn: string, title: string, date: string, pinned: boolean, photoDesc?: string }> }`
    - photo: `.photo_list li a.selectNttInfo[data-param]`, 제목은 `.lst_tit` 글자 또는 `title` 속성, 날짜는 `.date`, `photoDesc` 는 `p.hid`.
    - table: `table tbody tr` 의 `a.nttInfoBtn[data-id]`, 첫 칸이 숫자가 아니면 `pinned: true`, 날짜는 "등록일" 칸.
    - `total` 은 "전체 N 건".
  - `parseView(html): { denied: true, reason: string } | { denied: false, title, author, date, views: number|null, body: string, paragraphs: string[], bodyImages: number, files: Array<{ name: string }> }`
    - `div.bbs_ViewA` 가 없고 `alert('…')` 가 있으면 `denied`(reason 은 alert 글자).
    - `div.bbsV_cont` 의 자식 `<p>` 를 차례로 읽어, 글자가 있는 `<p>` 가 이어지면 `\n` 으로 붙여 한 문단, 빈 `<p>` 를 만나면 문단을 끊는다. `paragraphs` 는 그 문단들, `body` 는 `paragraphs.join('\n\n')`. `&nbsp;` 는 빈칸.
    - 첨부 이름은 `ul.bbsV_file li` 글자에서 `( N회 )` 앞부분.
  - `parseBoards(html, sysId): Array<{ name: string, mi: string, bbsId: string }>` — `a[href*="/<sysId>/na/ntt/selectNttList.do"]`, 문서 순서, `bbsId` 가 같은 것은 첫 번째만.
  - `suggestBoards(boards): Array<board>` — 이름에 `소식|행사|공지|알림` 이 있고 `유치원|영양|보건|방과후|돌봄|가정통신` 이 없는 것, 앞에서 3개.
  - `listUrl(board: { sysId, mi, bbsId }, page = 1): string` — `${siteBase()}/${sysId}/na/ntt/selectNttList.do?mi=${mi}&bbsId=${bbsId}`, 2쪽부터 `&currPage=${page}`.
  - `viewUrl(board, nttSn): string` — `…/selectNttInfo.do?mi=…&bbsId=…&nttSn=…`

- [ ] **Step 1: 실패하는 시험 쓰기**

```js
const fx = n => fs.readFileSync(path.join(__dirname, 'fixtures', 'site', n), 'utf8');
test('사진 목록형', () => {
  const r = ss.parseList(fx('news-list.html'));
  assert.equal(r.kind, 'photo'); assert.equal(r.total, 773); assert.equal(r.items.length, 9);
  assert.deepEqual(r.items[0], { nttSn: '40782345', title: "한라초 2학년, '함께 어울려요! 세계 음악 여행(네덜란드)' 운영", date: '2026-11-25', pinned: false, photoDesc: r.items[0].photoDesc });
  assert.equal(r.items[7].photoDesc, '장애인식개선교육 사진');
});
test('표 목록형: 고정 글과 보통 글', () => {
  const r = ss.parseList(fx('notice-list.html'));
  assert.equal(r.kind, 'table'); assert.equal(r.items.length, 18);
  assert.equal(r.items.filter(i => i.pinned).length, 8);
  const first = r.items.find(i => !i.pinned);
  assert.deepEqual([first.nttSn, first.title, first.date], ['40784686', '2027학년도 취학 등록 공고', '2026-11-30']);
  assert.ok(r.items.some(i => i.nttSn === '40782343' && i.date === '2026-11-25'));
});
test('모르는 구조', () => { assert.deepEqual(ss.parseList('<html><body><p>x</p></body></html>'), { kind: 'unknown', total: null, items: [] }); });
test('글 보기', () => {
  const v = ss.parseView(fx('notice-view.html'));
  assert.equal(v.denied, false);
  assert.equal(v.title, "한라초 2학년, '함께 어울려요! 세계 음악 여행(네덜란드)' 운영");
  assert.deepEqual([v.author, v.date, v.views, v.bodyImages], ['익명', '2026-11-25', 106, 1]);
  assert.equal(v.paragraphs.length, 4);
  assert.ok(v.paragraphs[0].startsWith('한라초등학교(교장 오상남)는 11월 16일부터 24일까지'));
  assert.ok(v.paragraphs[1].startsWith('□ 인사말부터') && v.paragraphs[1].includes('\n총 2회차로'));
  assert.ok(v.paragraphs[3].startsWith('□ 한라초등학교는 앞으로도'));
  assert.equal(v.body, v.paragraphs.join('\n\n'));
  assert.deepEqual(v.files.map(f => f.name), ['20261117_092804 (1).jpg', '20261117_093556.jpg', 'temp_1795561167815.2055935005.jpeg']);
});
test('열람권한 페이지', () => { assert.deepEqual(ss.parseView(fx('view-denied.html')), { denied: true, reason: '게시글 열람권한이 없습니다.' }); });
test('게시판 메뉴', () => {
  const h = ss.parseBoards(fx('halla-menu.html'), 'halla-e');
  assert.deepEqual(h.find(b => b.name === '공지사항'), { name: '공지사항', mi: '104427', bbsId: '114347' });
  assert.deepEqual(h.find(b => b.name === '학교소식'), { name: '학교소식', mi: '104437', bbsId: '114350' });
  const g = ss.parseBoards(fx('other-main.html'), 'gosan-e');
  assert.equal(new Set(g.map(b => b.bbsId)).size, g.length);
  assert.deepEqual(g.find(b => b.bbsId === '115452').name, '학교행사');
  assert.deepEqual(ss.suggestBoards(g).map(b => b.name), ['교육소식', '학교행사', '알림판']);
});
test('주소', () => {
  const b = { sysId: 'halla-e', mi: '104437', bbsId: '114350' };
  assert.equal(ss.listUrl(b), 'https://school.jje.go.kr/halla-e/na/ntt/selectNttList.do?mi=104437&bbsId=114350');
  assert.ok(ss.listUrl(b, 2).endsWith('&currPage=2'));
  assert.ok(ss.viewUrl(b, '7').endsWith('selectNttInfo.do?mi=104437&bbsId=114350&nttSn=7'));
});
```

- [ ] **Step 2: 실패 확인** — `node --test test/schoolsite.test.js`
- [ ] **Step 3: 구현** (cheerio). 시험 자료의 실제 값이 위 기대와 다르면(예: 고정 글 수) 자료를 다시 보고 **자료에 맞게 시험 숫자를 고친 뒤** 그 사실을 커밋 메시지에 적는다. 구조 규칙은 바꾸지 않는다.
- [ ] **Step 4: 통과 확인**
- [ ] **Step 5: Commit** — `lib/schoolsite.js: 학교 홈페이지 목록·글 보기·게시판 메뉴 읽기`

### Task 3: `lib/schoolsite.js` — 가져오기, 가짜 사이트

**Files:**
- Modify: `lib/schoolsite.js`
- Create: `test/fake-site.js`, `test/schoolsite-fetch.test.js`

**Interfaces:**
- Consumes: `createSession` (Task 1), 읽기 함수 (Task 2)
- Produces:
  - `fetchList(board, page, o?: { session }): Promise<{ kind, total, items }>`
  - `fetchView(board, nttSn, o?: { session }): Promise<parseView 결과 & { url }>` — 같은 session 으로 목록을 먼저 GET 한 뒤(같은 session 이 그 게시판 목록을 이미 받았으면 생략) `viewUrl` 에 POST `{ mi, bbsId, currPage: '', sysId }`, `referer` 는 목록 주소.
  - `fetchBoards(sysId, o?: { session }): Promise<board[]>` — `${siteBase()}/${sysId}/main.do`
  - `test/fake-site.js`: `startFakeSite(opts?): Promise<{ base: string, requests: Array<{ method, path, query, cookie, ua, body }>, close(): Promise<void>, state: object }>` — `HONGBO_SITE_BASE` 로 쓸 로컬 서버.
    - `GET /halla-e/na/ntt/selectNttList.do`: `bbsId=114350` → `news-list.html`(`currPage=2` 면 `news-list-p2.html`, 3 이상은 빈 `.photo_list`), `bbsId=114347` → `notice-list.html`(2쪽부터 빈 표). 쿠키 `JSESSIONID=t` 를 준다.
    - `POST …/selectNttInfo.do`: 쿠키가 없으면 열람권한 페이지. `bbsId=114350` 은 항상 열람권한 페이지. `bbsId=114347` 은 `notice-view.html`.
    - `GET /gosan-e/main.do` → `other-main.html`. `GET /halla-e/main.do` → `halla-menu.html`.
    - `POST /common/schoolList.do` → `directory-page.html`(1쪽), 그 밖의 쪽은 행이 없는 표.
    - `opts.fail = { path: 정규식, status: 503 }` 로 특정 경로를 실패시킬 수 있다.
    - (Task 8 에서 로그인·글쓰기 화면을 더한다.)

- [ ] **Step 1: 실패하는 시험 쓰기**

```js
test('목록 → 글 보기: 쿠키를 얻은 뒤 POST', async () => {
  const site = await startFakeSite(); process.env.HONGBO_SITE_BASE = site.base;
  const session = http.createSession({ delayMs: 0 });
  const notice = { sysId: 'halla-e', mi: '104427', bbsId: '114347' };
  const v = await ss.fetchView(notice, '40782343', { session });
  assert.equal(v.denied, false); assert.equal(v.paragraphs.length, 4);
  const post = site.requests.find(r => r.method === 'POST');
  assert.match(post.cookie, /JSESSIONID=t/); assert.match(post.body, /sysId=halla-e/);
  assert.equal(site.requests.filter(r => r.method === 'GET').length, 1);       // 목록은 한 번만
  await ss.fetchView(notice, '40784686', { session });
  assert.equal(site.requests.filter(r => r.method === 'GET').length, 1);       // 두 번째 글은 목록을 다시 받지 않음
});
test('학교소식 본문은 열람권한 없음', async () => { /* bbsId 114350 → { denied: true } */ });
test('게시판 메뉴 가져오기', async () => { /* fetchBoards('gosan-e') 에 교육소식 */ });
test('503 이면 오류를 던진다', async () => { /* fail: { path: /selectNttList/, status: 503 } → /응답 503/ */ });
test('금지 경로는 한 번도 요청하지 않는다', async () => { /* 위 시험들을 돈 뒤 site.requests 에 nttFile|upload|lo\/lo 없음 */ });
```

- [ ] **Step 2: 실패 확인 → Step 3: 구현 → Step 4: 통과 확인** — `node --test test/schoolsite-fetch.test.js`
- [ ] **Step 5: Commit** — `학교 홈페이지 가져오기와 시험용 가짜 사이트`

### Task 4: 제주 학교 목록

**Files:**
- Create: `lib/directory.js`, `scripts/build-school-list.js`, `data/schools.json`, `test/directory.test.js`
- Modify: `package.json`(scripts 에 `"schools": "node scripts/build-school-list.js"`), `bin/hongbo.js`(`hongbo schools [검색어] [--level 초등학교] [--json]`)

**Interfaces:**
- Consumes: `createSession`, `siteBase` (Task 1)
- Produces:
  - `LEVELS = { '01': '유치원', '02': '초등학교', '03': '중학교', '04': '고등학교', '05': '특수학교', '06': '기타' }`
  - `parseDirectory(html): { total: number|null, items: Array<{ name, phone, address, url, sysId }> }` — 행의 `hmpgBtn('…')` 에서 주소, 주소의 마지막 경로 조각이 `sysId`. 누리집 주소가 없는 행은 `url: ''`, `sysId: ''`.
  - `fetchAll(o?: { session, levels?: string[] }): Promise<Array<{ name, level, region, phone, address, url, sysId }>>` — 학교급마다 `POST /common/schoolList.do` `{ currPage, listCo: '50', enfsSe: 코드, sgnrSe: '', inpSrchwrd: '' }` 를 빈 쪽이 나올 때까지. `region` 은 주소에 `서귀포시` 가 있으면 `'서귀포시'`, 아니면 `'제주시'`.
  - `load(): { fetchedAt: string, schools: Array<…> }` — 사용자 폴더의 `~/.hongbo/schools.json` 이 있으면 그것, 없으면 저장소의 `data/schools.json`.
  - `saveUser(schools): string` — `~/.hongbo/schools.json` 에 저장하고 경로를 돌려준다.
  - `search(q: string, o?: { level?: string, limit?: number }): Array<school>` — 띄어쓰기 무시, 이름에 포함, 기본 50개.
  - `find(sysId): school | null`

- [ ] **Step 1: 실패하는 시험 쓰기**

```js
test('학교 목록 한 쪽 읽기', () => {
  const r = dir.parseDirectory(fx('directory-page.html'));
  assert.equal(r.total, 215); assert.equal(r.items.length, 10);
  assert.deepEqual(r.items[0], { name: '가마초등학교', phone: '064-780-9500', address: r.items[0].address, url: 'https://school.jje.go.kr/gama', sysId: 'gama' });
  assert.ok(r.items[0].address.startsWith('제주특별자치도 서귀포시 표선면'));
});
test('학교급별로 빈 쪽이 나올 때까지 읽는다', async () => {
  // 가짜 사이트: levels ['02'] 만 → POST 2번(1쪽 10건, 2쪽 0건), 모든 항목 level '초등학교', 가마초 region '서귀포시'
});
test('검색과 찾기', () => {
  // HONGBO_HOME 임시 폴더에 saveUser([{name:'한라초등학교',sysId:'halla-e',level:'초등학교',…},{name:'한라중학교',…}])
  // search('한라 초') → 1건, search('한라', { level: '중학교' }) → 1건, find('halla-e').name === '한라초등학교'
});
test('저장소의 data/schools.json: 한라초가 들어 있다', () => {
  // HONGBO_HOME 을 빈 임시 폴더로 → load().schools 에 sysId 'halla-e', name '한라초등학교'. 길이 150 이상.
});
```

- [ ] **Step 2: 실패 확인 → Step 3: `lib/directory.js` 구현**
- [ ] **Step 4: `scripts/build-school-list.js`** — `fetchAll()` 결과를 `data/schools.json`(`{ fetchedAt, schools }`, 들여쓰기 1)에 쓴다. **실제 사이트에 대고 한 번 실행한다**(요청 사이 1.5초, 15회 안팎): `npm run schools`. 끝나면 `node -e` 로 전체 수, 학교급별 수, `halla-e` 가 있는지를 찍어 확인한다. 합계가 215 근처가 아니면 폼 필드 이름(`enfsSe`, `listCo`, `currPage`)을 `directory-page.html` 에서 다시 확인한다.
- [ ] **Step 5: `hongbo schools` 명령 추가, 통과 확인** — `node --test test/directory.test.js` → 4 pass.
- [ ] **Step 6: Commit** — `제주 학교 목록: lib/directory.js, data/schools.json, hongbo schools`

### Task 5: 설정과 보관함

**Files:**
- Modify: `lib/config.js`, `lib/archive.js`, `test/archive.test.js`
- Create: `test/config.test.js`

**Interfaces:**
- Produces (`lib/config.js`): `DEFAULTS` 에서 `schoolSite`, `scan` 을 빼고 다음을 더한다(`board` 는 그대로 둔다).

```js
school: { name: '한라초등학교', short: '한라초', phone: '064-740-9500', principal: '오상남', sysId: 'halla-e' },
boards: {
  news:   { name: '학교소식', mi: '104437', bbsId: '114350', photos: 'attach' },
  notice: { name: '공지사항', mi: '104427', bbsId: '114347', photos: 'body' }
},
follow: [],        // [{ sysId, name, boards: [{ name, mi, bbsId }] }]  — 계속 읽는 다른 학교, 최대 collect.followMax
collect: { everyHours: 6, maxPages: 3, maxBodies: 20, delayMs: 1500, followMaxBodies: 5, followMax: 10 },
login: { method: 'cert', portalId: '', certUser: '', expectName: '', waitMinutes: 5, extend: true, extendMinutes: 10, extendMaxHours: 8, idleMinutes: 10 },
draft: { recentExamples: 12, ownExamples: 8 }
```

  - `load()` 는 예전 설정을 옮긴다: `scan.delayMs` 가 있고 `collect.delayMs` 가 없으면 옮기고, `schoolSite`·`scan` 은 결과에서 뺀다. 배열(`follow`)은 병합하지 않고 통째로 바꾼다(지금 `deepMerge` 가 이미 그렇게 한다).
  - `ownBoard(cfg, key: 'news'|'notice'): { sysId, school, key, name, mi, bbsId }`
- Produces (`lib/archive.js`):
  - 저장 위치: 목록 `archive/school-index.json`, 글 `archive/school/<sysId>/<bbsId>/<YYYY-MM>/<nttSn>.json`.
  - `keyOf(p: { sysId, bbsId, nttSn }): string` — `'halla-e/114347/40782343'`
  - `save(post): record` — `post: { sysId, bbsId, nttSn, school, board, title, date, pinned?, body?, paragraphs?, files?, bodyImages?, url? }`. 목록 항목: `{ key, sysId, bbsId, nttSn, school, board, title, date, pinned, topics, hasBody, file }`. 이미 있는 글은 덧씌우되 `body` 가 있던 것을 없는 것으로 덮지 않는다.
  - `has(key)`, `get(key)`
  - `list(q?: { sysId?, notSysId?, bbsId?, school?, since?, until?, topic?, hasBody?, pinned?, limit? })` — 날짜 내림차순, 같으면 글번호 내림차순, 기본 50.
  - `boardAccess(key2: string): 'ok'|'denied'|undefined`, `setBoardAccess(key2, v)` — `key2` 는 `'halla-e/114350'`. 목록 파일의 `boardAccess` 에 둔다.
  - `schools()`, `stats(q)`, `exportExamples(q)`, `topicsOf`, `TOPICS`, `readIndex`, `writeIndex`, `root` 는 이름을 유지한다(유치원 거르기는 없앤다). `exportExamples` 머리줄은 `─── ${school} · ${date} · 주제 ───`.
  - `writeIndex` 는 임시 파일에 쓰고 이름을 바꾸는 방식으로 쓴다(쓰다 꺼져도 깨지지 않게).

- [ ] **Step 1: 실패하는 시험 쓰기** — `test/config.test.js`:

```js
test('새 기본값', () => { const c = config.load(); assert.equal(c.school.sysId, 'halla-e'); assert.equal(c.boards.notice.bbsId, '114347'); assert.equal(c.boards.news.photos, 'attach'); assert.equal(c.boards.notice.photos, 'body'); assert.equal(c.login.extend, true); assert.deepEqual(c.follow, []); });
test('예전(0.1.0) 설정 파일을 읽어도 된다', () => {
  // config.json 에 { provider:'openai', scan:{ maxPages:6, delayMs:2000 }, schoolSite:{ newsUrl:'x' }, school:{ phone:'064-1' } } 를 직접 써 둔다
  const c = config.load();
  assert.equal(c.provider, 'openai'); assert.equal(c.collect.delayMs, 2000); assert.equal(c.collect.maxPages, 3);
  assert.equal(c.school.phone, '064-1'); assert.equal(c.school.sysId, 'halla-e'); assert.equal(c.scan, undefined); assert.equal(c.schoolSite, undefined);
});
test('깨진 설정 파일이면 기본값으로 뜬다', () => { /* config.json 에 '{' → load() 가 던지지 않고 기본값 */ });
test('ownBoard', () => { assert.deepEqual(config.ownBoard(config.load(), 'news'), { sysId: 'halla-e', school: '한라초등학교', key: 'news', name: '학교소식', mi: '104437', bbsId: '114350' }); });
```

  `test/archive.test.js` 를 새 열쇠로 고쳐 쓴다: 저장·`has`·`get`·`list({ sysId, bbsId, hasBody })`·`notSysId`·본문 있는 글을 본문 없는 글로 덮지 않음·`boardAccess`·`exportExamples` 형식·예전 `archive/index.json` 이 있어도 그대로 남음.
- [ ] **Step 2: 실패 확인 → Step 3: 구현 → Step 4: 통과 확인** — `node --test test/config.test.js test/archive.test.js`
- [ ] **Step 5: Commit** — `설정 새 기본값과 보관함 열쇠 변경(학교ID/게시판ID/글번호)`

### Task 6: 수집 다시 쓰기, 참고 예시, 명령줄

**Files:**
- Rewrite: `lib/scan.js`, `test/scan.test.js`
- Modify: `lib/draft.js`(`recentExamplesBlock`), `test/draft.test.js`, `bin/hongbo.js`(`scan`, `archive`), `test/cli.test.js`
- Delete: `lib/jje.js`, `lib/school.js`, `test/jje.test.js`, `test/fixtures/jje-list.html`, `test/fixtures/jje-view.html`, `test/fixtures/school-list.html`

**Interfaces:**
- Consumes: Task 1~5
- Produces (`lib/scan.js`):
  - `similar(a, b): number` — 지금 것 그대로.
  - `collectBoard(target, o): Promise<{ newPosts: record[], bodies: number, bodyAccess: 'ok'|'denied'|'none', pages: number, error: string|null }>`
    - `target: { sysId, school, name, mi, bbsId, maxPages, maxBodies }` (`maxBodies` 0 이면 본문을 읽지 않고 `bodyAccess: 'none'`).
    - `o: { session, fetchers?: { fetchList, fetchView } }`.
    - 1쪽부터 읽어 보관함에 없는 글을 모으고, 한 쪽에 새 글이 하나도 없으면 멈춘다(고정 글은 "새 글 있음" 판단에서 뺀다). `maxPages` 까지.
    - `archive.boardAccess('sysId/bbsId') === 'denied'` 면 본문을 시도하지 않는다. 본문 요청이 `denied` 로 오면 `setBoardAccess(…, 'denied')` 하고 그 게시판의 남은 본문을 그만둔다. 본문 한 건이 오류면 `error` 에 적고 다음 글로 간다.
    - 목록 구조가 `unknown` 이면 `error: '이 게시판은 읽지 못했습니다'`. 목록 요청이 던지면 `error` 에 그 메시지.
  - `runScan(cfg, o?: { only?: 'own'|'all', maxPages?, fetchBodies?, session?, fetchers? }): Promise<Result>`

```js
Result = {
  scannedAt, lastScanAt,
  own: { school, news: BoardResult, notice: BoardResult,
         missingOnNotice: [{ title, date, nttSn }] },   // 최근 21일 학교소식 글 중 공지사항(보관함 전체)에 similar >= 0.6 인 제목이 없는 것
  follow: [{ sysId, name, boards: [BoardResult & { name }] }],
  archive: { total, schools, from, to },
  activities: [{ name, date, state, photoCount, hasMemo }],
  errors: string[]
}
BoardResult = { newPosts: [{ key, title, date, hasBody }], bodies, bodyAccess, error }
```

    - 우리 학교: `news` 는 `maxBodies: 0`, `notice` 는 `collect.maxBodies`. 다른 학교(`cfg.follow`)는 게시판마다 `maxPages: 1`, `maxBodies: collect.followMaxBodies`.
    - 한 게시판이 실패해도 나머지는 계속한다. 끝나면 목록 파일의 `lastScanAt` 을 쓴다.
  - `readSchoolOnce(cfg, { sysId, name, boards }, o?): Promise<{ sysId, name, boards: […] }>` — [이 학교 글 읽기]. `follow` 에 넣지 않고 한 번 읽는다.
  - `readMore(cfg, key: 'news'|'notice', o?): Promise<BoardResult>` — [과거 글 더 읽기]. 보관함에 있는 가장 오래된 글 다음 쪽부터 3쪽. 쪽 번호는 `ceil(보관한 보통 글 수 / 쪽당 글 수) + 1` 로 어림한다.
  - `formatDigest(r, cfg): string` — 첫 줄 `[학교 홈페이지 수집 · M월 D일(요일)]`, 이어서 우리 학교 새 글 수(게시판별), 공지사항에 없는 학교소식, 고른 학교별 새 글 수, 사진 폴더의 새 활동·초안 있는 활동(지금 문구 유지), 오류.
- Produces (`lib/draft.js`): `recentExamplesBlock(cfg, school)` — 우리 학교 홍보글(공지사항 글 중 본문이 있고, 학교소식 보관분에 `similar >= 0.6` 인 제목이 있는 것) 최신순 `draft.ownExamples` 편 + 다른 학교 본문 있는 글로 `draft.recentExamples` 까지 채움. 우리 것이 모자라면 다른 학교로, 다른 학교가 모자라면 우리 것으로 채운다. `recentExamples` 가 0 이면 빈 문자열. 머리말과 "사실을 옮기지 말 것" 문구는 지금 것을 유지한다.
- Produces (`bin/hongbo.js`): `hongbo scan [--own] [--max-pages N] [--no-bodies] [--json]`, `hongbo archive list [--school 이름] [--board 이름] [--since …] [--limit N]`, `archive show <학교ID/게시판ID/글번호>`, `archive stats`, `archive schools`, `archive export`. 도움말의 교육청 문구를 학교 홈페이지로 바꾼다.

- [ ] **Step 1: 실패하는 시험 쓰기** (`test/scan.test.js`, 가짜 사이트 사용, `delayMs: 0`)

```js
test('처음 수집: 학교소식은 목록만, 공지사항은 본문까지', async () => {
  const r = await scan.runScan(cfg, { only: 'own' });
  assert.equal(r.own.news.newPosts.length, 18);            // 1쪽 9 + 2쪽 9, 3쪽은 빈 쪽
  assert.equal(r.own.news.bodies, 0); assert.equal(r.own.news.bodyAccess, 'none');
  assert.equal(r.own.notice.newPosts.length, 18);          // 고정 8 + 보통 10
  assert.equal(r.own.notice.bodies, 18); assert.equal(r.own.notice.bodyAccess, 'ok');             // 한도 20건 안쪽
  assert.ok(archive.get('halla-e/114347/40782343').body.startsWith('한라초등학교(교장 오상남)는'));
  assert.equal(site.requests.filter(q => q.method === 'POST' && /114350/.test(q.path + q.query)).length, 0);   // 학교소식 본문은 요청조차 안 함
});
test('두 번째 수집: 새 글이 없으면 1쪽만 읽고 끝', async () => { /* requests 증가분: 게시판당 GET 1 */ });
test('대조: 학교소식에만 있는 글', async () => { /* 고정 시각 2026-12-01. missingOnNotice 에 '한라초등학교 축구부, 교육장배 학교스포츠클럽리그 축구대회 우승' 포함 여부는 자료에 따름 — 자료의 두 목록을 비교해 기대 제목 목록을 시험에 적는다. '세계 음악 여행' 글은 들어 있지 않다 */ });
test('본문이 열람권한 없음이면 기억하고 다시 시도하지 않는다', async () => {
  // follow 에 { sysId:'halla-e', name:'x', boards:[{ name:'학교소식', mi:'104437', bbsId:'114350' }] } 를 넣어 본문을 시도하게 함
  // 첫 수집: POST 1번, boardAccess 'denied'. 보관함을 비우지 않고 다시 수집: POST 0번
});
test('한 게시판이 503 이어도 나머지는 수집하고 오류를 적는다', async () => { /* fail: 114350 목록 → own.news.error 있음, own.notice.newPosts.length === 18, r.errors.length === 1 */ });
test('구조를 모르는 게시판', async () => { /* fetchers.fetchList 가 { kind:'unknown', items:[] } → error '이 게시판은 읽지 못했습니다' */ });
test('요약문', () => { /* formatDigest 첫 줄, '학교소식 새 글 18건', '공지사항 새 글 18건' */ });
```

  `test/draft.test.js` 에 더한다: 보관함에 우리 공지사항 글 3편(그중 2편만 학교소식에 같은 제목)과 다른 학교 글 2편을 넣고 `recentExamples: 3, ownExamples: 2` → 블록에 우리 글 2편과 다른 학교 글 1편, 학교소식에 없는 공지(취학 공고)는 들어가지 않음. `recentExamples: 0` → `''`.
- [ ] **Step 2: 실패 확인 → Step 3: 구현** (`lib/jje.js`·`lib/school.js` 삭제 포함. `grep -rn "require('./jje')\|require('./school')\|require('../lib/jje')\|require('../lib/school')" lib bin test` 가 0건이어야 한다.)
- [ ] **Step 4: 전체 시험** — `npm test` → 실패 0.
- [ ] **Step 5: Commit** — `수집을 학교 홈페이지로: lib/scan.js 다시 씀, 교육청 읽기 삭제, 참고 예시 규칙 변경`

### Task 7: `lib/diag.js` — 구조 요약과 진단 보고서

**Files:**
- Create: `lib/diag.js`, `test/diag.test.js`

**Interfaces:**
- Produces:
  - `outlineHtml(html, o?: { maxNodes?: number }): string` — 한 줄에 요소 하나, 깊이만큼 두 칸 들여쓰기. 형식: `tag#id.class1.class2[name=…][type=…]` + 필요하면 ` "글자"`.
    - 남기는 요소: `form, input, select, option, textarea, button, label, a, iframe, table, th, fieldset, legend, ul, li, div, span, p, h1~h4`. `script, style, svg, img` 는 요소 이름만(`img` 는 개수로 합친다).
    - 글자를 붙이는 경우: `label, th, legend, button, option, h1~h4` 는 앞 20자. `input[type=button|submit]` 은 `value` 앞 20자. `a` 와 `span` 은 글자가 `^(글쓰기|쓰기|등록|저장|확인|취소|목록|수정|삭제|로그인|로그아웃|연장|시간연장|파일선택|찾아보기|파일 ?추가|첨부|사진|이미지|삽입)$` 에 맞을 때만.
    - 절대 남기지 않는 것: `value`(위 버튼 외), `placeholder` 외 속성값, `p, td, div, textarea, li` 의 글자, `href` 의 쿼리.
    - `maxNodes`(기본 600)를 넘으면 `… (N개 더)` 한 줄로 끝낸다. 자식이 없는 `div, span, p, li` 는 건너뛴다.
  - `redact(text, secrets: string[]): string` — 빈 문자열이 아닌 `secrets` 를 모두 `[가림]` 으로.
  - `buildReport(data): string` — 사람이 읽는 텍스트. `data`:

```js
{ app: { version }, os: { platform, release }, generatedAt,
  browser: { launched: boolean, channel: string|null, version: string|null, error: string|null },
  collect: { newsList: 'ok'|string, noticeList: 'ok'|string, noticeBody: 'ok'|'denied'|string, newsBody: 'ok'|'denied'|'none' },
  boards: { news: BoardCheck|null, notice: BoardCheck|null },
  errors: string[], secrets: string[] }
BoardCheck = { capturedAt, listUrlPath, loginState: 'in'|'out'|'unknown', nameShown: boolean,
  autoLogout: { timerShown: boolean, extendButton: boolean },
  certDialogSeen: boolean|null,          // 점검 중 화면 안에서 인증서 창을 본 적이 있는지 (모르면 null)
  editor: { kind: string }, writeForm: { found: boolean, titleInput: string|null, fileInputs: number, submitTexts: string[] },
  frames: [{ urlPath: string, outline: string }] }
```

    마지막에 `redact(전체, data.secrets)` 를 한 번 더 건다. 맨 위에 `이 파일에는 암호, 쿠키, 글 내용, 사진, 이름, 아이디가 들어 있지 않습니다.` 한 줄.

- [ ] **Step 1: 실패하는 시험 쓰기**

```js
const FORM = `<div id="wrap"><span class="user">홍길동님</span><a href="/x/logout.do?t=abc">로그아웃</a>
<form id="frm" action="/halla-e/na/ntt/insertNtt.do"><table><tr><th>제목</th><td><input type="text" name="nttSj" value="비밀 제목"></td></tr></table>
<textarea name="nttCn">본문 비밀</textarea><iframe id="ed" src="/editor/x.html?k=1"></iframe>
<label for="f">첨부파일</label><input type="file" name="file_1" id="f"><p>학생 김철수가 참여</p>
<a href="#" class="btn">글쓰기</a><a href="#">홍길동</a><button type="submit">등록</button></form></div>`;
test('구조만 남기고 값·글자·이름은 뺀다', () => {
  const o = diag.outlineHtml(FORM);
  for (const s of ['input[name=nttSj][type=text]', 'textarea[name=nttCn]', 'iframe#ed', 'input#f[name=file_1][type=file]', 'th "제목"', 'label "첨부파일"', 'a.btn "글쓰기"', 'a "로그아웃"', 'button[type=submit] "등록"'])
    assert.ok(o.includes(s), s);
  for (const s of ['비밀 제목', '본문 비밀', '홍길동', '김철수', 't=abc', 'k=1']) assert.ok(!o.includes(s), s);
});
test('너무 크면 자른다', () => { /* li 2000개 → 줄 수 <= 601, 마지막 줄 /개 더\)/ */ });
test('가리기', () => { assert.equal(diag.redact('id=teacher01 이름 홍길동', ['teacher01', '', '홍길동']), 'id=[가림] 이름 [가림]'); });
test('보고서: 첫 줄 안내, 항목들, secrets 가 없다', () => {
  // data.boards.news.frames[0].outline 에 일부러 'teacher01' 을 넣고 secrets:['teacher01'] → 보고서에 없음
  // browser.launched false + error '크롬을 찾지 못했습니다' → 보고서에 그 문구
  // boards.notice null → '공지사항: 점검하지 않음'
});
```

- [ ] **Step 2: 실패 확인 → Step 3: 구현 → Step 4: 통과 확인** — `node --test test/diag.test.js`
- [ ] **Step 5: Commit** — `lib/diag.js: 화면 구조 요약과 진단 보고서(값·이름 제외)`

### Task 8: `lib/browser.js` 와 `lib/check.js` — 크롬 띄우기와 점검

**Files:**
- Create: `lib/browser.js`, `lib/check.js`, `test/check.test.js`
- Modify: `package.json`(dependencies 에 `"playwright-core": "1.63.0"`), `test/fake-site.js`(로그인·글쓰기 화면)

**Interfaces:**
- Consumes: `outlineHtml`, `buildReport` (Task 7), `listUrl` (Task 2), `config.ownBoard` (Task 5)
- Produces (`lib/browser.js`):
  - `profileDir(): string` — `path.join(config.home(), 'browser')`
  - `launch(o?: { executablePath?, channels?: string[], headless?: boolean }): Promise<Session>` — `chromium.launchPersistentContext(profileDir(), …)`. `executablePath`(또는 환경 변수 `HONGBO_BROWSER_PATH`)가 있으면 그것, 없으면 `channels`(기본 `['chrome', 'msedge']`)를 차례로. 모두 실패하면 `Error('크롬을 띄우지 못했습니다: ' + 마지막 오류 메시지 첫 줄)`. `viewport: null`, `ignoreDefaultArgs: ['--enable-automation']`.
  - `Session = { channel: string, version: string, goto(url): Promise<void>, frames(): Promise<Array<{ url: string, html: string }>>, onClose(cb), close(): Promise<void>, closed: boolean }` — `frames()` 는 열려 있는 모든 탭의 모든 프레임의 `content()`. 읽다 실패한 프레임은 건너뛴다. 사용자가 창을 닫으면 `closed = true`.
  - 순수 함수: `loginState(html): 'in'|'out'|'unknown'`(`totalLogin(` 가 든 링크나 글자가 "로그인"인 링크 → `'out'`, 글자가 "로그아웃"인 링크·버튼 → `'in'`, 둘 다 없으면 `'unknown'`, 둘 다 있으면 `'in'`), `nameShown(html): boolean`(로그아웃 링크의 부모 요소 안에 `님` 으로 끝나는 글자가 있는지), `detectAutoLogout(html): { timerShown, extendButton }`(`timerShown`: `\d+\s*분\s*\d*\s*초?` 가 "로그아웃"이나 "남은" 근처 60자 안에. `extendButton`: 글자에 "연장"이 든 `a|button|input`), `detectCertDialog(framesHtml: string[]): boolean`("인증서 암호" 글자가 든 프레임이 있는지), `detectEditor(framesHtml: string[]): { kind: 'namo'|'smarteditor'|'ckeditor'|'textarea'|'unknown' }`(`NamoSE|crosseditor` → namo, `se2_|SmartEditor` → smarteditor, `cke_|ckeditor` → ckeditor, 그 밖에 `textarea` 만 있으면 textarea), `findWriteForm(html): { found, titleInput: string|null, fileInputs: number, submitTexts: string[] }`(`input[type=file]` 이나 `textarea` 를 가진 `form`. `titleInput` 은 `name` 이 `nttSj` 인 것, 없으면 "제목" 라벨·`th` 옆 text 입력란의 `name`).
- Produces (`lib/check.js`):
  - `createCheck(cfg, deps?: { launch }): Check`
  - `Check = { start(boardKey: 'news'|'notice'): Promise<{ ok: true } | { ok: false, error: string }>, poll(): Promise<{ loginState, certDialogSeen }>, capture(boardKey): Promise<BoardCheck>, report(collect?): string, stop(): Promise<void> }`
    - `start` 는 브라우저가 없으면 띄우고 그 게시판 목록 주소로 간다. 띄우기 실패는 던지지 않고 `{ ok: false, error }` 로 돌려주며 `report()` 의 `browser.launched` 가 `false` 가 된다.
    - `poll` 은 화면이 2초마다 부른다. 프레임을 읽어 `detectCertDialog` 가 한 번이라도 참이면 기억한다. **입력값을 읽지 않는다.**
    - `capture` 는 지금 열려 있는 화면들로 `BoardCheck` 를 만든다(`frames[].urlPath` 는 쿼리를 뗀 경로).
    - `report` 는 `buildReport` 에 `secrets: [cfg.login.portalId, cfg.login.certUser, cfg.login.expectName]` 를 넣어 부른다.
    - 점검은 클릭·입력·등록을 하지 않는다(`goto` 와 읽기만).
- Produces (`test/fake-site.js` 추가):
  - 목록: 쿠키 `LOGIN=1` 이 없으면 `<a href="javascript:totalLogin('halla-e','')">로그인</a>`, 있으면 `<span>시험교사님</span><a href="/logout">로그아웃</a><span id="timer">29분 59초</span><a href="#" id="ext">연장</a><a href="/halla-e/na/ntt/write.do?bbsId=…">글쓰기</a>`.
  - `GET /fake-login`: 버튼 `<button id="do-login">` 을 누르면 `LOGIN=1` 쿠키를 심고 목록으로 돌아간다(사용자가 직접 로그인하는 것을 흉내). 화면 안에 `<div id="cert">인증서 암호 <input type="password" id="pw"></div>`.
  - `GET /halla-e/na/ntt/write.do`: `form`(`input[name=nttSj]`, `textarea[name=nttCn]`, `iframe`(src 는 `/fake-editor`, 본문에 `NamoSE`), `input[type=file][name=file_1]`, `<a class="btn">등록</a>`).

- [ ] **Step 1: 실패하는 시험 쓰기** (`test/check.test.js`. 브라우저는 `HONGBO_TEST_BROWSER`(없으면 `/opt/pw-browsers/chromium`)가 있을 때만 돌고 없으면 `test.skip`. `headless: true`.)

```js
test('순수 판별 함수', () => {
  assert.equal(browser.loginState(`<a href="javascript:totalLogin('halla-e','')">로그인</a>`), 'out');
  assert.equal(browser.loginState('<span>가나다님</span><a href="/x">로그아웃</a>'), 'in');
  assert.equal(browser.loginState('<p>x</p>'), 'unknown');
  assert.equal(browser.nameShown('<div><span>가나다님</span><a>로그아웃</a></div>'), true);
  assert.deepEqual(browser.detectAutoLogout('<span>자동 로그아웃까지 남은 시간 29분 59초</span><a>연장</a>'), { timerShown: true, extendButton: true });
  assert.deepEqual(browser.detectAutoLogout('<p>x</p>'), { timerShown: false, extendButton: false });
  assert.equal(browser.detectEditor(['<iframe></iframe>', '<body class="NamoSE_x"></body>']).kind, 'namo');
  assert.deepEqual(browser.findWriteForm('<form><table><tr><th>제목</th><td><input type="text" name="nttSj"></td></tr></table><textarea name="nttCn"></textarea><input type="file" name="f1"><input type="file" name="f2"><a class="btn">등록</a><button>취소</button></form>'),
    { found: true, titleInput: 'nttSj', fileInputs: 2, submitTexts: ['등록', '취소'] });
});
test('점검: 사용자가 로그인하고 글쓰기 화면까지 간 뒤의 구조를 적는다', async () => {
  const check = createCheck(cfg, { launch: o => browser.launch({ ...o, executablePath: TEST_BROWSER, headless: true }) });
  assert.deepEqual(await check.start('notice'), { ok: true });
  assert.equal((await check.poll()).loginState, 'out');
  // 사용자를 흉내: 시험이 Playwright 로 /fake-login 에 가서 #pw 에 'cert-secret-123' 을 입력하고 #do-login 을 누른 뒤 글쓰기 화면으로 간다
  // (이 조작은 시험 코드가 한다. check 객체에는 클릭·입력 함수가 없다는 것도 확인: typeof check.click === 'undefined')
  assert.equal((await check.poll()).certDialogSeen, true);
  const b = await check.capture('notice');
  assert.equal(b.loginState, 'in'); assert.equal(b.nameShown, true);
  assert.deepEqual(b.autoLogout, { timerShown: true, extendButton: true });
  assert.equal(b.editor.kind, 'namo'); assert.equal(b.writeForm.titleInput, 'nttSj'); assert.equal(b.writeForm.fileInputs, 1);
  const text = check.report();
  assert.ok(text.includes('input[name=nttSj]')); assert.ok(!text.includes('cert-secret-123')); assert.ok(!text.includes('시험교사'));
  await check.stop();
});
test('크롬이 없으면 죽지 않고 보고서에 적는다', async () => {
  const check = createCheck(cfg, { launch: async () => { throw new Error('크롬을 띄우지 못했습니다: spawn ENOENT'); } });
  const r = await check.start('news'); assert.equal(r.ok, false); assert.match(r.error, /크롬을 띄우지 못했습니다/);
  assert.match(check.report(), /크롬을 띄우지 못했습니다/);
});
test('실제 launch: 없는 채널만 주면 한국어 오류', async () => { await assert.rejects(browser.launch({ channels: ['no-such-channel'] }), /크롬을 띄우지 못했습니다/); });
```

- [ ] **Step 2: `npm install playwright-core@1.63.0 --save-exact`, 실패 확인**
- [ ] **Step 3: 구현.** "시험교사님"이 보고서에 안 나오는 것은 `outlineHtml` 의 `span` 규칙이 맡는다(가리기에 기대지 않는다).
- [ ] **Step 4: 통과 확인** — `node --test test/check.test.js`
- [ ] **Step 5: Commit** — `점검: 설치된 크롬을 띄워 로그인·글쓰기 화면의 구조만 적기`

### Task 9: 화면이 부르는 일, 키 암호화, 수집 주기

**Files:**
- Create: `app/handlers.js`, `app/keys.js`, `app/scheduler.js`, `test/handlers.test.js`

**Interfaces:**
- Consumes: Task 4, 5, 6, 8
- Produces:
  - `app/keys.js`: `createKeys(safeStorage: { isEncryptionAvailable(): boolean, encryptString(s): Buffer, decryptString(b: Buffer): string }): { save(providerId, key): void, loadIntoEnv(): void, has(providerId): boolean }` — 설정의 `providers.<id>.apiKeyEnc`(base64)에 저장하고 평문 `apiKey` 는 지운다. `loadIntoEnv` 는 풀어서 그 회사의 첫 번째 환경 변수 이름(`providers.get(id).envKeys[0]`)에 넣되, 이미 값이 있으면 건드리지 않는다. 암호화를 쓸 수 없으면 `save` 는 지금처럼 평문으로 저장한다.
  - `app/scheduler.js`: `createScheduler({ everyHours, run, setTimer?, clearTimer? }): { start(): void, stop(): void, runNow(): Promise<any>, running: boolean }` — `start` 는 바로 한 번 돌리고 `everyHours` 마다 돌린다. 도는 중에 `runNow` 가 또 불리면 **새로 돌리지 않고 돌고 있는 것의 Promise 를 돌려준다.** `run` 이 던져도 다음 주기는 돈다.
  - `app/handlers.js`: `createHandlers(deps: { keys, scheduler, emit(event, payload), pickFolder(): Promise<string|null>, saveFile(name, text): Promise<string|null>, appVersion: string, createCheck? }): { [name]: (payload) => Promise<any> }`

| 이름 | payload → 결과 |
|---|---|
| `app:info` | → `{ version, home, hasBrowserProfile }` |
| `config:get` | → `config.summary()` 에 `boards`, `follow`, `collect`, `login`(그대로) 포함 |
| `config:set` | `{ path, value }` → 새 요약. 허용 경로만: `school.*`, `boards.news.*`, `boards.notice.*`, `collect.everyHours`, `login.*`, `photoRoot`, `provider`, `providers.<id>.model`, `draft.recentExamples`, `draft.ownExamples`. 그 밖은 `Error('바꿀 수 없는 설정입니다: ' + path)` |
| `config:setKey` | `{ provider, key }` → `{ ok: true }` (`keys.save` 뒤 `keys.loadIntoEnv`) |
| `config:pickPhotoRoot` | → 고른 폴더를 `photoRoot` 로 저장, 새 요약 |
| `schools:search` | `{ q, level }` → 학교 배열(최대 50) |
| `schools:boards` | `{ sysId }` → `{ boards, suggested }` (`fetchBoards` + `suggestBoards`). 실패하면 `{ boards: [], suggested: [], error }` |
| `school:setOwn` | `{ sysId }` → 학교 목록에서 찾아 `school.name/short/phone/sysId` 를 채우고, 메뉴에서 이름이 정확히 `학교소식`·`공지사항` 인 첫 게시판을 `boards.news/notice` 에 넣는다(`photos` 는 유지). 못 찾은 게시판은 그대로 두고 결과에 `missing: ['news']` 처럼 알린다 |
| `follow:add` | `{ sysId, name, boards }` → `follow` 에 추가(같은 `sysId` 는 바꿈). `collect.followMax` 를 넘으면 `Error('계속 읽는 학교는 10곳까지입니다')` |
| `follow:remove` | `{ sysId }` |
| `school:readOnce` | `{ sysId, name, boards }` → `scan.readSchoolOnce` 결과 |
| `scan:run` | `{}` → `scheduler.runNow()` 결과(`runScan` 결과 + `digest`) |
| `scan:last` | → 마지막 결과 또는 `null` |
| `scan:more` | `{ board }` → `scan.readMore` 결과 |
| `archive:list` | 질의 → 목록 |
| `archive:get` | `{ key }` → 글 |
| `check:start` | `{ board }` → `{ ok } / { ok: false, error }` |
| `check:poll` | → `{ loginState, certDialogSeen }` |
| `check:capture` | `{ board }` → `{ ok: true, loginState, writeFormFound }` (전체 `BoardCheck` 는 화면으로 보내지 않는다) |
| `check:save` | → `saveFile('홍보도우미-진단보고서-YYYYMMDD-HHmm.txt', report)` 가 준 경로 또는 `null` |
| `check:stop` | → `{ ok: true }` |

    수집이 돌 때 `emit('scan:state', { running })`, 끝나면 `emit('scan:done', result)`.

- [ ] **Step 1: 실패하는 시험 쓰기** (`test/handlers.test.js`, 가짜 사이트·임시 홈)

```js
test('키: 암호화해서 저장하고 환경 변수로 싣는다', () => {
  const fake = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from('E:' + s), decryptString: b => b.toString().slice(2) };
  const keys = createKeys(fake); keys.save('anthropic', 'sk-ant-test');
  const raw = JSON.parse(fs.readFileSync(config.file(), 'utf8'));
  assert.equal(raw.providers.anthropic.apiKey, undefined); assert.ok(raw.providers.anthropic.apiKeyEnc);
  delete process.env.ANTHROPIC_API_KEY; keys.loadIntoEnv(); assert.equal(process.env.ANTHROPIC_API_KEY, 'sk-ant-test');
  process.env.ANTHROPIC_API_KEY = 'from-env'; keys.loadIntoEnv(); assert.equal(process.env.ANTHROPIC_API_KEY, 'from-env');
});
test('주기: 겹쳐 돌지 않는다', async () => {
  let runs = 0, release; const s = createScheduler({ everyHours: 6, run: () => { runs++; return new Promise(r => { release = r; }); }, setTimer: () => 1, clearTimer: () => {} });
  const a = s.runNow(), b = s.runNow(); assert.equal(runs, 1); assert.equal(s.running, true);
  release('x'); assert.equal(await a, 'x'); assert.equal(await b, 'x'); assert.equal(s.running, false);
});
test('주기: run 이 던져도 다음 번이 돈다', async () => { /* 첫 run 은 reject → runNow rejects, 두 번째 runNow 는 run 을 다시 부름 */ });
test('설정: 허용한 경로만 바꾼다', async () => {
  await h['config:set']({ path: 'login.portalId', value: 'abc' }); assert.equal(config.load().login.portalId, 'abc');
  await assert.rejects(h['config:set']({ path: 'providers.anthropic.apiKey', value: 'x' }), /바꿀 수 없는 설정/);
  await assert.rejects(h['config:set']({ path: '__proto__.x', value: 1 }), /바꿀 수 없는 설정/);
});
test('우리 학교 설정: 목록에서 이름·전화, 메뉴에서 게시판', async () => { /* saveUser 로 halla-e 를 넣고 school:setOwn → boards.notice.bbsId '114347', missing [] */ });
test('계속 읽는 학교는 10곳까지', async () => { /* follow:add 11번째 → 오류 */ });
test('수집을 연달아 눌러도 한 번만 돈다', async () => { /* scan:run 두 번을 동시에 → 가짜 사이트의 목록 GET 이 한 벌 */ });
test('점검 결과는 화면으로 요약만 간다', async () => { /* createCheck 를 가짜로 주입, check:capture 결과에 frames 가 없다 */ });
test('진단 보고서 저장 이름', async () => { /* saveFile 이 받은 이름이 /^홍보도우미-진단보고서-\d{8}-\d{4}\.txt$/ */ });
```

- [ ] **Step 2: 실패 확인 → Step 3: 구현 → Step 4: 통과 확인** — `node --test test/handlers.test.js`
- [ ] **Step 5: Commit** — `화면이 부르는 일(app/handlers.js), API 키 암호화, 수집 주기`

### Task 10: Electron 창과 화면

**Files:**
- Create: `app/main.js`, `app/preload.js`, `app/ui/index.html`, `app/ui/app.js`, `app/ui/style.css`, `test/ui.test.js`
- Modify: `package.json`(`"main": "app/main.js"`, `"version": "0.2.0"`, devDependencies `electron`, scripts `"start": "electron ."`, `"smoke": "electron . --smoke"`)

**Interfaces:**
- Consumes: `createHandlers`, `createKeys`, `createScheduler` (Task 9)
- Produces:
  - `app/preload.js`: `window.hongbo = { call(name: string, payload?: any): Promise<any>, on(event: string, cb: (payload) => void): void }` — `ipcRenderer.invoke('hongbo:call', name, payload)`, 이벤트 채널 `'hongbo:event'`.
  - `app/main.js`: 한 번에 하나만 실행(`requestSingleInstanceLock`), 창 1100×760, `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`. `ipcMain.handle('hongbo:call', (e, name, payload) => handlers[name] ? handlers[name](payload) : Promise.reject(new Error('모르는 요청: ' + name)))`. 오류는 `{ __error: message }` 로 바꿔 돌려주고 preload 가 다시 던진다. 시작할 때 `keys.loadIntoEnv()`, `scheduler.start()`. 끌 때 `scheduler.stop()`, `check.stop()`. 창 밖 주소로의 이동과 새 창은 막는다(`will-navigate`, `setWindowOpenHandler` → `deny`). `--smoke` 면 창이 뜨고 `app:info` 가 한 번 오간 뒤 표준 출력에 `SMOKE OK` 를 찍고 0 으로 끝낸다(수집 주기는 시작하지 않는다).
  - 화면(`app/ui/`): 왼쪽 메뉴 `오늘 / 활동 / 보관함 / 학교 / 설정`. 각 메뉴 버튼은 `data-view="today|activities|archive|schools|settings"`, 내용 영역은 `section#view-<이름>`.
    - 오늘: 마지막 수집 시각, 게시판별 새 글 수, "공지사항에 없는 학교소식" 목록, 오류, `button#scan-now`("지금 수집", 도는 동안 비활성).
    - 활동: "2단계에서 추가됩니다" 안내만.
    - 보관함: 학교·게시판 고르기(`select#arc-school`, `select#arc-board`), 목록 `table#arc-list`(날짜·게시판·제목·본문 여부), 행을 누르면 `div#arc-post` 에 제목과 문단. `button#arc-more`("과거 글 더 읽기", 우리 학교 게시판을 골랐을 때만).
    - 학교: `input#sch-q`, `select#sch-level`, 결과 `ul#sch-list`. 항목마다 "우리 학교로 설정", "게시판 보기". 게시판 보기는 체크 상자 목록(추천된 것은 미리 체크, 최대 3개)과 "이 학교 글 읽기", "계속 읽기". 계속 읽는 학교 목록과 "그만 읽기".
    - 설정: AI 회사·모델·키(`input#key`, 저장하면 비움. 저장된 키는 `keyHint` 만 보임), 사진 폴더(`button#pick-photo-root`), 우리 학교와 두 게시판(읽기 전용 표시 + 사진 방식 `select`), 로그인(`input#portal-id`, `input#cert-user`, `input#expect-name`, 로그인 연장 체크), 수집 주기, **점검**: 게시판마다 `button.check-start[data-board]` → 안내문("크롬 창에서 평소처럼 로그인하고 [글쓰기]를 눌러 글쓰기 화면까지 가 주세요. 프로그램은 아무것도 입력하거나 등록하지 않습니다.") → `button.check-capture`("여기까지 왔어요") → 결과 한 줄, 그리고 `button#check-save`("진단 보고서 저장").
    - 모든 글자는 `textContent` 로 넣는다(`innerHTML` 에 받은 글자를 넣지 않는다).
    - 색·글꼴은 `lib/review.js` 의 것(`#f4f6f5` 바탕, `#2f7d6f` 강조, 맑은 고딕).

- [ ] **Step 1: 실패하는 시험 쓰기** (`test/ui.test.js`. 테스트 브라우저로 `file://…/app/ui/index.html` 을 열고 `addInitScript` 로 `window.hongbo` 를 가짜로 넣는다. 가짜는 부른 이름·payload 를 `window.__calls` 에 모으고 정해 둔 답을 준다.)

```js
test('메뉴를 누르면 화면이 바뀐다', async () => { /* [data-view=archive] 클릭 → #view-archive 보임, #view-today 숨김 */ });
test('오늘: 수집 결과를 보여 주고 [지금 수집]은 한 번만 부른다', async () => {
  // scan:last 답: own.news.newPosts 2건, notice 3건, missingOnNotice 1건('가 나 다 글')
  // 화면에 '학교소식 2', '공지사항 3', '가 나 다 글'. #scan-now 를 빠르게 두 번 클릭 → __calls 의 scan:run 은 1번
});
test('보관함: 목록과 본문', async () => { /* archive:list 2건 → 표 2행. 첫 행 클릭 → archive:get 이 key 로 불리고 #arc-post 에 문단 */ });
test('받은 글자를 HTML 로 해석하지 않는다', async () => { /* 제목이 '<img src=x onerror=window.__x=1>' 인 글 → window.__x 는 undefined, 글자 그대로 보임 */ });
test('학교: 검색 → 게시판 보기 → 계속 읽기', async () => { /* schools:search('고산'), schools:boards, 추천 2개 체크됨, follow:add payload.boards.length === 2 */ });
test('설정: 키는 저장 뒤 입력란에서 사라진다', async () => { /* #key 에 입력 → config:setKey 호출 → #key.value === '' */ });
test('점검 순서', async () => { /* .check-start[data-board=notice] → check:start, 안내문 보임, .check-capture → check:capture, #check-save → check:save */ });
```

- [ ] **Step 2: `npm install --save-dev electron@45`, 실패 확인**
- [ ] **Step 3: 화면 구현 → Step 4: `node --test test/ui.test.js` 통과**
- [ ] **Step 5: `app/main.js`, `app/preload.js` 구현, 연기 시험** — `xvfb-run -a npx electron . --smoke --no-sandbox` → 출력에 `SMOKE OK`, 종료 코드 0. (Electron 을 내려받지 못하는 환경이면 이 단계를 건너뛰고 Task 11 의 Windows 러너에서 `npm run smoke` 가 대신 확인한다. 건너뛰었으면 그 사실을 커밋 메시지에 적는다.)
- [ ] **Step 6: 화면 캡처로 눈으로 확인** — 테스트 브라우저로 다섯 화면을 `deviceScaleFactor: 1` 로 찍어 본다. 글자가 겹치거나 잘리면 고친다.
- [ ] **Step 7: Commit** — `Electron 창과 화면(오늘·보관함·학교·설정·점검)`

### Task 11: 설치 파일, 안내 문서

**Files:**
- Create: `.github/workflows/build-windows.yml`, `docs/처음_점검.md`
- Modify: `package.json`(`build` 설정, devDependencies `electron-builder`, scripts `"dist:win": "electron-builder --win nsis --x64 --publish never"`), `README.md`, `.gitignore`(`/dist/`)

**Interfaces:**
- Produces:
  - `package.json` 의 `build`: `{ "appId": "kr.hongbo.app", "productName": "홍보 도우미", "files": ["app/**", "lib/**", "data/**", "bin/**", "package.json"], "asarUnpack": ["**/node_modules/sharp/**", "**/node_modules/@img/**"], "win": { "target": "nsis", "artifactName": "hongbo-setup-${version}.exe" }, "nsis": { "oneClick": false, "perMachine": false, "allowToChangeInstallationDirectory": true, "shortcutName": "홍보 도우미" } }`
  - 워크플로: `on: workflow_dispatch`, `push` 의 `tags: ['v*']`, `push` 의 `branches: ['claude/**']` + `paths: ['app/**', 'lib/**', 'package.json', '.github/workflows/build-windows.yml']`. `runs-on: windows-latest`, Node 22, `npm ci`, `npm test`(브라우저가 필요한 시험은 러너의 크롬으로: `HONGBO_TEST_BROWSER` 를 `C:\Program Files\Google\Chrome\Application\chrome.exe` 로), `npm run smoke`, `npm run dist:win`, `actions/upload-artifact`(이름 `hongbo-setup`, `dist/*.exe`). 태그로 돌 때만 `permissions: contents: write` 인 별도 job 이 그 exe 로 Release 를 만든다(태그에 `-` 가 있으면 prerelease).
  - `package-lock.json` 을 `npm install` 로 다시 만들어 `npm ci` 가 되게 한다(지금은 `package.json` 과 어긋나 `npm ci` 가 실패한다).
  - `docs/처음_점검.md`: ① 내려받기(Releases) ② Windows 경고("추가 정보 → 실행") ③ 설치 ④ 설정에서 업무포털 아이디·지정 인증서 글자·이름 적기 ⑤ [점검] 두 게시판 ⑥ [진단 보고서 저장] ⑦ 그 파일을 대화에 올리기. 보고서에 들어가는 것과 들어가지 않는 것. 막혔을 때(설치가 막힘, 크롬이 안 뜸, 인증서 창이 안 뜸) 무엇을 알려 주면 되는지.
  - `README.md`: 첫머리를 프로그램 설명으로 바꾸고, 명령줄·오픈클로 부분은 "4단계에서 새 동작에 맞게 고칩니다. 지금 `hongbo scan` 은 학교 홈페이지를 읽습니다."라고 적는다. 교육청 수집 설명은 뺀다.

- [ ] **Step 1: `npm install --save-dev electron-builder@26`, `package.json`·워크플로·문서 작성**
- [ ] **Step 2: 잠금 파일 확인** — `rm -rf node_modules && npm ci && npm test` → 실패 0.
- [ ] **Step 3: 꾸리기만 여기서 확인** — `npx electron-builder --dir --linux` 가 `dist/linux-unpacked` 를 만들고, 그 안의 `resources/app.asar.unpacked` 에 `sharp` 가 있는지 확인한다(Windows 설치 파일은 여기서 만들 수 없다). 끝나면 `dist/` 를 지운다.
- [ ] **Step 4: Commit, push, 러너 확인** — push 뒤 `gh api repos/{owner}/{repo}/actions/runs?per_page=5` 로 실행이 생겼는지와 결과를 본다. 워크플로 파일 push 가 거부되면 그 파일만 빼고 push 한 뒤, 사용자에게 GitHub 화면에서 추가하는 방법을 알린다(파일 내용 첨부).
- [ ] **Step 5: 러너가 실패하면** 로그의 첫 오류를 읽고 고친다. 시험을 건너뛰게 하거나 끄는 것으로 통과시키지 않는다.

---

## 끝났다고 말하기 전에

- `npm test` 전체 통과(출력 붙임), `grep -rn "jje.go.kr/board\|www.jje.go.kr" lib app bin` 0건.
- 가짜 사이트 요청 기록에 금지 경로 0건.
- 진단 보고서 시험에서 입력한 암호 글자·이름이 보고서에 없음.
- 러너에서 설치 파일이 만들어졌는지(만들어지지 않았으면 그렇게 말한다).
- 실제 한라초 사이트에 대고 `hongbo scan --own --max-pages 1` 을 **한 번** 돌려 목록과 공지사항 본문이 읽히는지 확인(요청 20회 안쪽).

---

## 실행 기록 (2026-12-02)

이 계획을 실행하면서 계획과 다르게 정한 것, 독립 검토에서 고친 것, 남겨 둔 것을 적는다. 실행 중의 작업 기록(ledger)에서 옮겼다.

### 작업별 완료

- Task 1: complete (commits 31a2da9..2dcd016, tests: node --test test/http.test.js → # duration_ms 154.200042)
- Task 2: complete (commits 2dcd016..ca86d02, tests: node --test test/schoolsite.test.js test/http.test.js → # duration_ms 187.137327)
- Task 3: complete (commits ca86d02..4ef6528, tests: node --test test/schoolsite-fetch.test.js test/schoolsite.test.js → # duration_ms 266.781394)
- Task 4: complete (commits 4ef6528..4587e20, tests: node --test test/directory.test.js → # duration_ms 658.345071)
- Task 5: complete (commits 4587e20..16853cd, tests: node --test test/config.test.js test/archive.test.js → # duration_ms 70.658565)
- Task 6: complete (commits 16853cd..70d6ef1, tests: npm test → # duration_ms 3197.714544)
- Task 7: complete (commits 6b0063f..50288ff, tests: node --test test/diag.test.js → # duration_ms 284.342869)
- Task 8: complete (commits 50288ff..e9a204b, tests: npm test → # duration_ms 4369.957785)
- Task 9: complete (commits e9a204b..b90b9e7, tests: node --test test/handlers.test.js → # duration_ms 597.412096)
- Task 10: complete (commits b90b9e7..c1b79a4, tests: npm test → # duration_ms 7880.458928)
- Task 11: complete (commits c1b79a4..f05104a, tests: npm test → # duration_ms 7936.400448)

### 계획과 다르게 정한 것 (각 줄: 무엇을 — 왜 — 틀리면 생기는 일)

- Task 2: parseBoards 는 { name, mi, bbsId, group } 을 돌려준다. 메뉴에 같은 게시판이 "묶음 이름 → 게시판 이름 → …더보기"로 여러 번 나와서, 더보기를 뺀 이름이 둘 이상이면 첫째를 group, 둘째를 name 으로 본다 — 계획의 "첫 번째만" 규칙으로는 한라초 공지사항이 "알림마당"으로 나옴 — 틀리면 게시판이 묶음 이름으로 보임(주소는 맞음)
- Task 2: assertAllowed 가 경로에 FileDown 이 든 주소도 막는다(목록의 작은 사진 주소 nttImgThumbFileDownload.do) — 계획의 금지 목록에 없던 경로 — 틀려도 수집에 영향 없음
- Task 2: 설계 문서 3절의 "고산초에는 공지사항이 없다"를 사실대로 고침(묶음 "교육소식" 아래 "공지사항"이 있음)
- Task 4: fetchAll 은 그 학교급의 "전체 N 건"만큼 읽었으면 빈 쪽을 확인하러 가지 않는다 — 실제 사이트 요청을 학교급마다 1회 줄임 — 틀리면(전체 수가 잘못 표시되면) 목록이 모자람. 스크립트가 100건 미만이면 실패하게 해 둠
- Task 4: normalizeHomepage 추가 — 실제 목록에 호스트 없는 주소(/wollang-kg/main.do)가 4건 있어 학교ID 를 못 뽑았음 — 틀리면 그 학교를 고를 수 없음
- Task 6: 같은 글 판정은 similar >= 0.85 (sameTitle) — 계획의 0.6 으로는 "축구부 교육장배 우승"과 "축구부 전국대회 우승"이 같은 글로 잡힘 — 틀리면 제목을 크게 고쳐 올린 같은 글을 "공지사항에 없음"으로 알림(거짓 경보)
- Task 6: "공지사항에 없는 학교소식"은 공지사항을 읽어 둔 기간(가장 오래된 보통 글 날짜보다 뒤)의 글만 본다 — 처음 수집 때 공지사항 3쪽이 닿지 않는 오래된 학교소식이 모두 "없음"으로 나오는 것을 막음 — 틀리면 경계 날짜의 글 하나를 놓침
- Task 6: 본문 한도는 고정 글보다 보통 글(최근 글)에 먼저 쓴다 — 고정 글 8건이 한도 20건을 먼저 먹지 않게 — 틀려도 고정 글 본문만 늦어짐
- Task 6: readMore 의 시작 쪽 = floor(보관한 보통 글 수 / 쪽당 글 수) + 1, 쪽당 글 수는 1쪽을 읽을 때 목록 파일(perPage)에 적어 둠 — 계획의 ceil+1 은 한 쪽을 건너뜀
- Task 6: 참고 예시 머리말을 "교육청 학교소식" → "학교 홈페이지"로 바꾸고, 우리 글 묶음과 다른 학교 묶음에 각각 머리말을 둠
- Task 6: 끝 점검의 "www.jje.go.kr 0건"에서 lib/config.js 의 board 기본값과 lib/post.js·review.js 는 제외 — Global Constraints 가 3단계까지 그대로 두라고 함
- Task 6: 502/503/504 는 평소의 두 배를 쉬고 한 번만 다시 요청한다 — 실제 사이트가 잠깐 503 을 줌 — 틀려도 요청이 1회 늘 뿐
- Task 6: 본문 한도는 요청 수로 세고, 본문 수(bodies)는 글자가 있는 것만 센다. 첨부만 있는 글도 첨부 이름은 보관 — 실제 고정 공지 8건이 첨부만 있었음
- Task 7: 구조 요약은 정해 둔 요소만이 아니라 모든 요소를 적는다(tr·td 포함) — 표로 짠 글쓰기 폼에서 이름표(th)와 입력란의 짝을 알 수 있게 — 보고서가 길어짐(600줄에서 자름)
- Task 7: 제목 요소(h1~h4)의 글자는 적지 않는다 — 글 보기 화면에서는 h3 가 글 제목이라 "글 내용 없음"에 어긋남 — 게시판 이름을 보고서에서 못 봄(주소 경로로 알 수 있음)
- Task 8: Session 에 context 를 내보인다(시험이 사용자를 흉내 낼 때와 3단계 게시에서 씀). check 객체에는 누르기·입력 함수가 없다는 것을 시험으로 고정
- Task 8: certDialogSeen 은 점검 중 로그아웃 상태를 한 번이라도 봤을 때만 예/아니오, 아니면 null(모름) — 이미 로그인된 채 점검하면 인증서 창을 볼 기회가 없었으므로
- Task 8: writeForm.submitTexts 에 "파일선택" 같은 폼 안의 버튼 글자도 넣는다(등록·취소만이 아니라) — 3단계에서 첨부 버튼을 찾는 데 필요
- Task 9: createHandlers 는 { handlers, scheduler, dispose } 를 돌려준다(계획은 handlers 만) — 수집 주기가 handlers 안의 수집 함수를 돌려야 해서 한곳에서 만듦
- Task 9: 'schools:refresh' 추가(설계 7.5 의 [학교 목록 새로 고침]이 계획 표에 빠져 있었음)
- Task 9: school.sysId 는 config:set 으로 못 바꾸고 school:setOwn 으로만 바꾼다 — 학교ID 와 게시판 번호가 따로 놀지 않게
- Task 9: 사이트에 보내는 일(수집, 한 번 읽기, 게시판 보기, 목록 새로 고침)은 한 줄로 세워 하나씩 — Review Focus 5
- Task 10: API 키 암호화는 safeStorage 의 비동기 함수(isAsyncEncryptionAvailable·encryptStringAsync·decryptStringAsync)를 쓴다 — Electron 45 에서 동기 함수가 "곧 없어짐"으로 표시됨. keys.save/loadIntoEnv 가 Promise 를 돌려줌 — 틀리면 없음(동기 함수로 암호화한 것도 비동기로 풀린다고 문서에 있음)
- Task 10: 보관함 목록은 "날짜 | 제목(+작은 글씨로 학교·게시판·본문 여부)" 두 칸 — 계획의 네 칸은 창 너비에서 글자가 세로로 쪼개짐(캡처로 확인)
- Task 11: 연기 시험이 화면 통로뿐 아니라 학교 목록·sharp·playwright-core 가 꾸러미 안에서 불리는지도 확인 — 설치 파일에서 사진 처리·브라우저 조종이 빠지는 것을 러너에서 잡으려고
- Task 11: playwright-core 도 asar 밖으로 푼다(asarUnpack) — 압축 꾸러미 안에서 외부 브라우저를 띄울 때 생길 문제를 피함 — 설치 크기가 조금 늚
- Task 11: win.executableName 을 hongbo 로(실행 파일 이름에 한글·빈칸을 넣지 않음). 바로가기 이름은 "홍보 도우미"
- 추가: 전체 읽기는 설치 파일·저장소에 글을 미리 넣지 않고 사용자 PC 에서 돈다 — 저장소가 공개이고 공지사항에 합격자 명단 같은 글이 있음 — 처음 한 번 한 시간쯤 기다려야 함
- 추가: 전체 읽기는 우리 학교 두 게시판만(학교소식 제목 → 공지사항 본문), 요청 간격은 평소와 같게, 멈춤·이어 읽기, 도는 동안 수집은 쉼 — 설계의 "과거 글을 한꺼번에 긁지 않는다"를 사용자가 자기 학교에 한해 바꿈
- 추가: "비슷한 글"의 순서 = ① 활동명과 제목이 닮음(similar >= 0.5) ② 주제가 겹침 ③ 최근. 비슷한 글이 자리보다 많으면 그 자리를 모두 채움 — 사용자의 "많이"를 이렇게 풀이 — 틀리면 예시가 한 행사에 치우칠 수 있음(설정 draft.ownExamples 로 조절)
- Final: f066512(전체 읽기·비슷한 글 우선)는 검토 범위 밖이었음 — 검토가 지적한 #2·#8 을 고칠 때 readAll 에도 같이 적용하고, 따로 다시 검토를 맡기지는 않음 — 그 커밋에만 있는 결함은 독립 검토를 거치지 않은 채 남을 수 있음(사용자에게 알림)
- Final: 프로그램과 명령줄 hongbo scan 을 동시에 돌릴 때의 목록 파일 충돌은 지금 고치지 않음 — 혼자 쓰는 프로그램이고 4단계에서 명령줄·프로그램 사이 잠금을 만듦 — 동시에 돌리면 보관함 목록 일부가 빠질 수 있음(글 파일은 남고 다음 수집에서 다시 채워짐)
- Final: similar() 가 한 제목이 다른 제목을 포함하면 1 을 주는 것은 그대로 둠 — 예전부터의 동작이고 같은 글 판정에 유리 — 드물게 "A"와 "A 기념 행사"를 같은 글로 볼 수 있음

### 독립 검토(범위 31a2da9..f05104a)에서 고친 것

- #1 넘기는 응답(redirect)을 확인 없이 따라감 — test '다른 주소로 넘기는 응답(redirect)도 넘어갈 주소를 확인한다' RED→GREEN. 같이: 금지 경로를 모양 바꿔 통과(%75pload, //upload, /Upload), 시험용 주소는 127.0.0.1 만 — '금지 경로는 모양을 바꿔도 막는다', '시험용 주소는 이 컴퓨터 안일 때만' RED→GREEN
- #2 글 하나의 이상한 응답으로 게시판을 영영 "로그인 필요"로 적음 — parseView 가 권한 안내/지워진 글/알 수 없는 화면을 구분, fetchView 가 쿠키를 새로 얻어 한 번 더, 처음 보는 게시판은 두 글 연달아·읽히던 게시판은 세 번 연달아일 때만, 7일 뒤 다시 확인 — scan·schoolsite·archive 시험 9건 RED→GREEN
- #3 못 읽은 본문을 다시 읽지 않음 — '본문을 못 읽은 글은 다음 수집 때 다시 읽는다' RED→GREEN
- #8 목록 파일 저장이 Windows 에서 약함 — 바꿔치기 다시 시도, ENOENT 만 빈 목록, 깨진 목록은 옆에 옮김, 못 읽으면 던짐(덮어쓰지 않음), 묶어서 저장 — archive 시험 5건 RED→GREEN
- #4 진단 보고서에 설계 8.4 의 항목이 빠짐 — 로그인 화면·인증서 창 구조, 로그인 표시 주변 구조, 글쓰기 폼을 맨 앞에 따로, 브라우저마다 실패 이유 — diag·check 시험 RED→GREEN
- #5 보고서 개인정보 구멍 — 학교 홈페이지 화면만 적음, 이름표 자리의 이름·번호·글 제목 거름, 로그인 화면·인증서 창은 정해 둔 낱말만, 계정 경로 가림, 가릴 값은 보고서를 만들 때 읽음, ;jsessionid 뗌 — RED→GREEN
- #6 사이트 확인 창을 Playwright 가 자동으로 닫음 — '사이트가 띄우는 확인 창을 프로그램이 대신 닫지 않는다' RED→GREEN
- #7 연기 시험이 실패해도 종료 코드가 0 — test '부품 하나가 실패하면 실패로 끝난다' RED→GREEN. 러너에서 꾸린 프로그램(dist/win-unpacked)도 --smoke 로 확인, .gitattributes(eol=lf) 추가
- #9 고쳐 저장한 API 키가 다시 켤 때까지 무시됨 — '키를 고쳐 저장하면 다시 켜지 않아도 새 키가 쓰이고…' RED→GREEN
- #10 우리 학교를 바꿀 때 학교ID 와 게시판 번호가 따로 놂 — 두 게시판이 정해졌을 때만 한꺼번에 바꾸고, 이름이 다르면 화면에서 고르게 함. 교장 이름 입력란 추가 — handlers·ui 시험 RED→GREEN

### 남겨 둔 작은 문제

- 표 목록의 날짜를 "등록일" 칸이 아니라 처음 나오는 날짜 모양 칸에서 읽음(제목 앞에 날짜가 든 글에서 틀릴 수 있음)
- 표 목록에 행은 있는데 글 링크를 못 찾으면 오류 없이 0건으로 봄
- 사진 폴더 아래에 읽을 수 없는 폴더가 있으면 수집이 마지막 단계에서 실패
- 인터넷이 끊겼을 때의 오류 문구가 영어("fetch failed"). 수집이 Windows 의 프록시 설정·인증서 저장소를 쓰지 않음(학교망에서 수집이 안 되면 Electron 의 네트워크 기능으로 바꿔야 함)
- 수집 주기를 바꾸면 프로그램을 다시 켜야 적용됨. 켠 직후의 수집 상태가 화면에 늦게 보일 수 있음
- 학교 목록 새로 고침에 최소 건수 확인이 없음. 보관함에 기간으로 거르기가 없음(설계 6절). 종료할 때 시간 제한이 없음. 진단 보고서 파일에 BOM 이 없음(메모장에서 한글이 깨지면 넣어야 함)
- 한라초가 아닌 학교의 0.1.0 설정을 읽으면 학교ID 가 halla-e 로 채워짐

### 확인한 것

- `npm test` 136/136 (리눅스, 브라우저·Electron 시험 포함)
- GitHub Actions Windows 러너 run 46838939050 (c2e7401): npm ci, 시험, 프로그램 점검, 설치 파일, 꾸린 프로그램 점검 모두 성공. 설치 파일 약 135MB
- 실제 한라초 사이트로 수집 1회(공지사항 18건 목록·본문). 학교 목록 215곳 수집
- 확인하지 못한 것: 학교 PC 에서의 설치, 실제 인증서 로그인, 실제 사이트에서의 전체 읽기(2,309건)
