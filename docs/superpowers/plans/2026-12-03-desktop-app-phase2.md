# 홍보 도우미 데스크톱 프로그램 — 2단계 구현 계획 (활동·초안·확인·승인 화면)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 프로그램의 [활동] 화면에서 글을 쓸 수 있게 한다 — 새 활동 만들기(날짜·대상·활동명·내용·사진) → AI 초안 → 제목·본문 고치기 → 사진 고르기·설명 → 승인 → 제목·본문 복사와 게시용 사진 폴더 열기.

**Architecture:** 기존 모듈(`lib/folders.js`, `lib/memo.js`, `lib/photos.js`, `lib/draft.js`, `lib/post.js`)을 그대로 쓰고, 화면이 부를 일을 한데 묶은 `lib/activity.js` 를 새로 만든다. `app/handlers.js` 에 `activity:*` 요청을 더하고, `app/ui` 의 활동 화면을 채운다. 게시 자동화(로그인·두 게시판에 올리기)는 3단계다. 그때까지는 복사해서 붙여 넣는다.

**Tech Stack:** 1단계와 같음 (Node 22, Electron 45, sharp, node:test, 시험용 브라우저).

**Spec:** `docs/superpowers/specs/2026-12-02-desktop-app-design.md` 의 6절(활동 화면), 7.2절(초안), 7.4절 가운데 "사진 설명"과 승인 내용. 8.5절의 "2단계".

## Global Constraints

- 1단계 계획의 Global Constraints 가 그대로 적용된다(한국어 주석·화면, CommonJS, 시험은 실제 사이트·실제 AI 에 접속하지 않음, 받은 글자는 `textContent` 로만, 인증서 암호 코드 없음).
- 사진은 사용자가 "사진 판정"을 켰을 때만 AI 회사로 간다. 기본은 끔. 초안을 만들 때 AI 로 가는 것은 메모의 글자뿐이다.
- 올리는 사진은 `upload/` 의 사본(긴 쪽 1600px, 위치 정보 제거)이다. 원본은 건드리지 않는다.
- 화면에서 온 활동 이름은 사진 폴더 바로 아래의 폴더 이름이어야 한다(경로 조각·`..` 금지).
- 승인 내용 = 제목·본문·고른 사진·사진 설명. 초안을 다시 만들거나 글을 고치면 승인은 풀린다(지금 동작 유지).
- 버전 `0.3.0`.

## Review Focus

1. 사진 폴더를 정하지 않은 채 [새 활동]을 누를 때: 막지 말고 `문서/홍보사진` 을 만들어 쓰고 그 사실을 알려야 한다. → Task 2 시험.
2. 활동명에 폴더 이름으로 못 쓰는 글자(`\ / : * ? " < > |`, 끝의 점·빈칸)가 들었거나 같은 이름의 활동이 이미 있을 때: 글자를 바꿔 만들고, 같은 이름이면 덮어쓰지 않고 알려야 한다. → Task 1 시험.
3. AI 키가 없거나, 인터넷이 막혔거나, AI 가 빈 답을 줄 때: 화면이 멈추지 않고 무엇을 하면 되는지 한국어로 알려야 한다(명령줄 안내 문구가 아니라 [설정]을 가리킴). → Task 1·3 시험.
4. 사진이 없거나, jpg·png·webp 가 아닌 파일(heic 등)을 골랐을 때: 초안은 사진 없이도 만들 수 있어야 하고, 못 쓰는 파일은 건너뛰고 몇 개를 건너뛰었는지 알려야 한다. → Task 1 시험.
5. 초안을 만든 뒤 메모나 사진을 바꿨을 때, 승인한 뒤 글을 고쳤을 때: 화면의 상태 표시가 실제 상태(승인 풀림)와 맞아야 한다. → Task 1·3 시험.

---

### Task 1: `lib/activity.js` 와 승인 내용의 사진 설명

**Files:**
- Create: `lib/activity.js`, `test/activity.test.js`
- Modify: `lib/post.js`(`approve` 가 사진 설명을 받는다), `test/post.test.js`

**Interfaces:**
- Produces (`lib/post.js`): `approve(dir, cfg, sel)` 의 `sel.descs?: { [사진번호]: string }` → `approved.photoDescs: string[]`(고른 사진 순서대로. 비어 있으면 `defaultDesc`). 기존 호출(설명 없이)은 그대로 동작.
- Produces (`lib/activity.js`):
  - `safeFolderName({ date, target, activity }): string` — `"YYYY-MM-DD 대상 활동명"`. 못 쓰는 글자는 빈칸으로, 빈칸은 하나로, 끝의 점·빈칸 제거, 80자까지. 활동명이 비면 `Error('활동명을 적어 주세요.')`. 날짜가 `YYYY-MM-DD` 가 아니면 `Error('날짜를 확인해 주세요.')`.
  - `ensurePhotoRoot(cfg, fallbackDir): { cfg, created: boolean }` — `cfg.photoRoot` 가 비어 있거나 없는 폴더면 `fallbackDir` 를 만들어 설정에 저장.
  - `create(cfg, { date, target, activity, detail, photos?: string[] }): { name, skipped: string[] }` — 폴더와 `메모.txt`(`대상: …`, `내용:` 다음 줄부터 내용)를 만들고 사진을 복사. 같은 이름이 있으면 `Error('같은 이름의 활동이 이미 있습니다: …')`.
  - `addPhotos(cfg, name, paths): { added: number, skipped: string[] }` — jpg·jpeg·png·webp 만. 같은 파일 이름이 있으면 `이름 (2).jpg` 처럼 바꿔 복사. 복사한 뒤 사진 준비 기록(`photos.json`)과 승인을 지운다.
  - `detail(cfg, name): Detail`

```js
Detail = { name, date, target, activity, state: 'new'|'drafted'|'approved'|'posted', photoCount,
  memo: { text: string, missing: string[] },                       // missing: 초안에 꼭 필요한데 빠진 항목(대상·활동명·내용)
  draft: null | { title, body, createdAt, editedAt, usageText, truncated, warnings: string[], stale: boolean },   // stale: 초안을 만든 뒤 메모가 바뀜
  photos: [{ index, name, picked: boolean, desc: string, faceCloseup: boolean, blurry: boolean, caption: string }],
  photosPrepared: boolean,
  approved: null | { approvedAt, photos: number[], photoDescs: string[] } }
```

  - `saveMemo(cfg, name, text): Detail` — `메모.txt` 를 쓴다(다른 이름의 메모 파일이 있으면 그 파일에).
  - `preparePhotos(cfg, name, { rank? }): Promise<Detail>` — `photos.prepare`. 사진이 없으면 던지지 않고 빈 목록.
  - `thumb(cfg, name, index): Promise<string>` — `upload/NN.jpg` 를 긴 쪽 320px JPEG 로 줄인 `data:image/jpeg;base64,…`.
  - `makeDraft(cfg, name, { note?, rank? }): Promise<Detail>` — 사진 준비가 안 됐거나 사진 수가 바뀌었으면 먼저 준비(사진이 없어도 계속), `draft.makeDraft`. 오류 문구를 화면용으로 바꾼다: 키 없음 → `[설정]에서 AI 키를 먼저 넣어 주세요.`, 메모 부족 → `메모에 대상·내용을 적어 주세요.`(빠진 것만), 연결 실패(`fetch failed`, `Connection error`, `ENOTFOUND`, `ECONN…`, `ETIMEDOUT`) → `AI 회사에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요(학교망에서 막혀 있을 수도 있습니다).`
  - `saveDraft(cfg, name, { title, body }): Detail`, `approve(cfg, name, { title, body, photos: number[], descs: object }): Detail`, `unapprove(cfg, name): Detail`
  - `dirOf(cfg, name): string` — 사진 폴더 바로 아래의 그 폴더. 이름에 `/`, `\`, `..` 가 있거나 없는 폴더면 `Error('활동을 찾을 수 없습니다: …')`.
  - `defaultDesc(activity, n): string` — `"감귤 따기 체험 사진 1"`.

- [ ] **Step 1: 실패하는 시험** (`test/activity.test.js`, 가짜 AI 서버 `mockAnthropic`, 임시 홈) — 아래를 각각 시험으로:
  - 폴더 이름: `safeFolderName({ date:'2026-11-28', target:'3학년', activity:'감귤: 따기/체험?. ' })` → `'2026-11-28 3학년 감귤 따기 체험'`; 활동명 빈 값·날짜 틀림 → 오류.
  - 새 활동: 사진 3장(jpg 2, heic 흉내 1) → 폴더·`메모.txt`(`대상: 3학년\n내용:\n감귤을 땄다`) 생성, `skipped` 에 heic 1개, `detail().photoCount === 2`, `state 'new'`, `memo.missing` 빈 배열. 같은 이름으로 다시 → 오류, 폴더 내용 그대로.
  - 사진 폴더 미설정: `ensurePhotoRoot` 가 만들고 저장, `created: true`. 두 번째는 `created: false`.
  - 초안: `makeDraft` → `draft.title` 이 가짜 서버의 제목, `photosPrepared true`, `photos.length 2`, `photos[0].desc === '감귤 따기 체험 사진 1'`, `state 'drafted'`. 가짜 서버가 받은 요청에 사진(base64 image)이 없다. 사진이 없는 활동도 초안이 된다.
  - 오류 문구: 키 없음 / 메모에 내용 없음(`memo.missing` 에 `'내용'`) / 가짜 서버를 닫은 뒤(연결 실패) 각각 위 문구.
  - 메모를 고치면 `draft.stale === true`. 사진을 더 넣으면 승인이 풀리고 `photosPrepared false`.
  - 승인: `approve({ photos:[2], descs:{2:'귤을 따는 모습'} })` → `state 'approved'`, `approved.photos` `[2]`, `approved.photoDescs` `['귤을 따는 모습']`. 설명을 안 주면 기본 설명. 사진 0장 → 오류. `saveDraft` 로 글을 고치면 `state 'drafted'`.
  - `thumb` → `data:image/jpeg;base64,` 로 시작, 디코드한 그림의 긴 쪽 ≤ 320.
  - `dirOf(cfg, '../x')`, `dirOf(cfg, 'a/b')`, 없는 이름 → 오류.
- [ ] **Step 2: 실패 확인 → Step 3: 구현 → Step 4: `node --test test/activity.test.js test/post.test.js` 통과**
- [ ] **Step 5: Commit** — `lib/activity.js: 화면에서 쓰는 활동·초안·승인 묶음, 승인 내용에 사진 설명`

### Task 2: 화면이 부르는 일

**Files:**
- Modify: `app/handlers.js`, `app/main.js`, `test/handlers.test.js`

**Interfaces:**
- Consumes: Task 1
- Produces: `createHandlers` 의 `deps` 에 `pickFiles(): Promise<string[]>`, `openPath(p): Promise<void>`, `copyText(s): void`, `defaultPhotoRoot: string` 을 더한다. 요청:

| 이름 | payload → 결과 |
|---|---|
| `activities:list` | → `[{ name, date, target, activity, state, photoCount, hasMemo, title }]` |
| `activity:pickPhotos` | → `{ paths: string[] }` (대화 상자) |
| `activity:create` | `{ date, target, activity, detail, photos }` → `{ detail: Detail, skipped, photoRootCreated: string|null }` |
| `activity:get` | `{ name }` → `Detail` |
| `activity:saveMemo` | `{ name, text }` → `Detail` |
| `activity:addPhotos` | `{ name }` → 대화 상자 → `{ detail, added, skipped }` |
| `activity:draft` | `{ name, note, rank }` → `Detail` |
| `activity:saveDraft` | `{ name, title, body }` → `Detail` |
| `activity:approve` | `{ name, title, body, photos, descs }` → `Detail` |
| `activity:unapprove` | `{ name }` → `Detail` |
| `activity:thumb` | `{ name, index }` → `string`(data URL) |
| `activity:openFolder` | `{ name, upload }` → `{ ok: true }` |
| `clipboard:write` | `{ text }` → `{ ok: true }` (글자 20만 자까지) |

  글자 값은 길이를 확인한다(제목 200, 본문 2만, 메모 2만, 설명 100, 수정 요청 500). 초안 만들기는 한 번에 하나만(도는 중에 또 부르면 `Error('초안을 만드는 중입니다.')`).

- [ ] **Step 1: 실패하는 시험** — 새 활동(사진 폴더 미설정 → `photoRootCreated`), 목록, 초안(가짜 AI), 승인, 복사(`copyText` 가 받은 글자), 폴더 열기(`openPath` 가 받은 경로가 `…/upload`), 이름에 `..` → 오류, 초안 겹침 → 오류.
- [ ] **Step 2: 실패 확인 → Step 3: 구현(main.js 의 대화 상자·`shell.openPath`·`clipboard.writeText` 포함) → Step 4: `node --test test/handlers.test.js` 통과, `node --test test/smoke.test.js` 통과**
- [ ] **Step 5: Commit** — `화면이 부르는 일: 활동·초안·승인·복사`

### Task 3: 활동 화면

**Files:**
- Modify: `app/ui/index.html`, `app/ui/app.js`, `app/ui/style.css`, `test/ui.test.js`

**Interfaces:**
- Consumes: Task 2 의 요청 이름
- Produces (화면의 id):
  - 목록 `ul#act-list`(항목 `li[data-name]`, 상태 글자 포함), `button#act-new`.
  - 새 활동 `div#act-new-box`: `input#new-date[type=date]`(기본 오늘), `input#new-target`, `input#new-activity`, `textarea#new-detail`, `button#new-pick`, `span#new-photos`, `button#new-create`, `button#new-cancel`.
  - 활동 `div#act-detail`: `h3#act-name`, `span#act-state`, `textarea#act-memo`, `button#act-memo-save`, `p#act-missing`, `button#act-draft`(초안이 있으면 글자 "다시 만들기"), `input#act-note`, `input#act-rank[type=checkbox]`, `p#act-busy`, `input#act-title`, `textarea#act-body`, `p#act-usage`, `button#act-save`, `div#act-photos`(카드 `label.card[data-index]` 안에 `input[type=checkbox]`, `img`, `input.desc`), `button#act-add-photos`, `button#act-approve`, `button#act-unapprove`, `button#act-copy-title`, `button#act-copy-body`, `button#act-open-upload`, `p#act-post-note`("두 게시판에 자동으로 올리기는 다음 판에 들어갑니다. 그때까지는 [제목 복사]·[본문 복사]로 붙여 넣고, 사진은 [게시용 사진 폴더 열기]의 사진을 올려 주세요.").
  - 초안을 만드는 동안 `#act-draft` 비활성, `#act-busy` 에 "초안을 만드는 중입니다. 20초쯤 걸립니다."
  - 사진 판정 체크 옆 글자: "AI 로 얼굴이 크게 나온 사진 표시 (켜면 사진이 AI 회사로 전송됩니다)".

- [ ] **Step 1: 실패하는 시험** (가짜 통로) — 목록 표시·상태, 새 활동(사진 고르기 → 만들기 payload), 활동 열기(메모·초안·사진 카드·작은 사진 `src` 가 data URL), 초안 만들기(비활성 → 결과 반영, 실패 시 알림 뒤 다시 활성), 승인 payload(체크한 사진 번호·설명), 승인 뒤 상태·[승인 취소], 복사 payload, 폴더 열기, 받은 글자를 HTML 로 해석하지 않음, 메모에 빠진 항목 안내.
- [ ] **Step 2: 실패 확인 → Step 3: 구현 → Step 4: `node --test test/ui.test.js` 통과 → Step 5: 화면 캡처로 눈으로 확인**
- [ ] **Step 6: Commit** — `활동 화면: 새 활동, 초안, 고치기, 사진 고르기, 승인, 복사`

### Task 4: 판 올리기, 문서, 설치 파일

**Files:**
- Modify: `package.json`(0.3.0), `package-lock.json`, `README.md`, `docs/처음_점검.md`, `.github/workflows/build-windows.yml`(액션 판 올리기: Node 20 경고)

- [ ] **Step 1:** 버전 0.3.0, README 의 표("사진 폴더로 초안 만들기·확인·승인 → 됨")와 화면 설명, `docs/처음_점검.md` 에 "글 쓰기" 절.
- [ ] **Step 2:** `npm test` 전체 통과, 연기 시험 통과.
- [ ] **Step 3:** Commit, push, Windows 러너 성공 확인.

---

## 실행 기록 (2026-12-03)

Task 1~4 를 이 세션에서 TDD 로 실행했다. 장부: `.superpowers/sdd/2026-12-03-desktop-app-phase2/progress.md`.

### 실행하면서 정한 것
- 사진 설명은 `.hongbo/descs.json`, 고른 사진은 `.hongbo/picks.json` 에 남긴다. 승인이 풀려도 남고, 사진이 바뀌어 번호가 달라지면 지운다.
- 새 활동 때 적은 날짜·대상·활동명은 `.hongbo/activity.json` 에 적는다. 폴더 이름을 다시 풀어 읽으면 "기부 캠페인"이 대상 "기부" + 활동명 "캠페인"이 되기 때문이다. 메모에 적은 대상·활동명이 먼저다.
- [게시용 사진 폴더 열기]는 승인한 사진만 모은 `올릴 사진/` 을 연다(실제 프로그램으로 돌려 보다 발견: 게시용 사본 전체를 열면 뺀 사진을 올릴 수 있다). 이 폴더는 승인할 때 만들고 승인이 풀릴 때 지운다.
- 화면의 메모·제목·본문은 칸을 벗어날 때, 사진 체크·설명은 바꾸는 즉시 저장한다. 자동 저장의 답으로는 입력란을 다시 그리지 않는다.
- 승인한 뒤와 초안을 만드는 동안에는 글·사진을 잠근다(화면과 처리기 양쪽).
- "고칠 점"이 있으면 지금 초안을 함께 보내 그 글을 고치게 한다. 없으면 메모로 새로 쓰고, 직접 고친 글이 있으면 지우기 전에 묻는다.

### 최종 검토(새 검토자)에서 나온 것과 처리
| # | 내용 | 처리 |
|---|---|---|
| 1 (Critical) | 승인이 풀리면 뺀 사진이 다시 체크됨 | picks.json 으로 기억, 바꾸는 즉시 저장 |
| 2 | `올릴 사진/` 이 버튼을 누를 때만 맞춰짐 | 승인·취소·글 저장·사진 변경 때마다 맞춤 |
| 3 | 저장하지 않은 메모가 초안에 안 쓰이고 지워짐 | 자동 저장 + 초안 전에 메모부터 저장 |
| 4 | 깨진 사진 하나가 활동 전체를 막음 | 깨진 사진은 빼고 알림, [사진 준비]·[활동 폴더 열기] 추가 |
| 5 | 승인 뒤에도 글·사진을 고칠 수 있음 | 승인하면 잠금 |
| 6 | 사진을 다시 준비해도 승인이 남아 번호가 다른 사진을 가리킴 | 사진 목록이 달라지면 승인·선택·설명을 지움 |
| 7 | 사진 복사 실패가 새 활동을 반쯤 만든 채 멈춤 | 실패한 파일만 건너뛰고 알림 |
| 8 | 초안을 만드는 동안 승인·사진 넣기가 됨 | 그 활동을 잠금 |
| 9 | 적은 활동명 대신 폴더 이름을 다시 풀어 씀 | activity.json |
| 10 | 80자에서 자른 폴더 이름 끝이 점일 수 있음 | 자른 뒤 다시 다듬음 |
| 11 | CRLF 메모를 그대로 저장하면 "메모가 바뀌었습니다" | 줄 끝을 맞춰 비교 |
| 12 | 사진 폴더가 안 보이면 몰래 다른 폴더로 바꿈 | 바꾸지 않고 알림 |
| 13 | 화면이 보낸 아무 사진 경로나 복사 | [사진 고르기] 창에서 고른 경로만 받음 |
| 14 | 다시 만들기 확인 없음, 고칠 점에 지금 글이 안 감, AI 판정 체크가 활동을 넘어 남음, 사진 100장 이상 | 모두 고침(사진은 99장까지) |

검토자가 확인하지 못한 것: Windows 에서 사진 뷰어가 파일을 잡고 있을 때, 휴대폰(MTP) 경로에서 고른 사진. `sharp.cache({ files: 0 })` 으로 프로그램이 파일을 붙잡지 않게 했다.

### 고친 뒤의 재검토에서 나온 것과 처리
Critical 없음. 14건의 수정은 모두 유지되는 것으로 확인.
| # | 내용 | 처리 |
|---|---|---|
| R1 | 초안을 못 만들면 사진 카드가 낡은 번호로 남아, 그 번호로 승인하면 다른 사진이 승인됨 | 실패하면 활동을 다시 읽어 그림. 화면이 본 사진 묶음의 표(`photosAt`)를 체크·승인에 붙여 보내고 다르면 받지 않음. 답에 실린 표가 화면과 다르면 카드를 다시 그림 |
| R2 | 글을 고친 뒤 다른 활동을 누르면 첫 클릭이 사라짐(자동 저장의 답이 목록을 다시 그려서) | 목록은 그 줄만 그 자리에서 고침 |
| R3 | 명령줄·확인 창에서 한 승인은 풀리면 추천 사진으로 돌아감 | `post.approve` 가 고른 사진·설명을 남김 |
| R4 | 저장에 실패해도 다른 활동으로 넘어가 쓰던 글이 사라짐 | 넘어가기 전에 물음 |
| R5 | 사진을 넣는(준비하는) 중에 초안 만들기가 시작될 수 있음 | 활동마다 사진 준비는 하나씩, 그동안 초안 만들기는 받지 않음. 화면에도 진행 표시 |
| R6 | 사진을 준비하는 사이에 저장된 메모와 대상·활동명이 어긋남 | 준비 뒤에 다시 읽음 |
| R7 | 탐색기에서 폴더 이름을 바꿔도 예전 활동명을 씀 | 적어 둔 이름은 폴더 이름과 맞을 때만 씀 |
| R8 | 사진 준비가 낡았는데도 체크·승인을 받음 | 화면과 같은 기준으로 확인 |
| R9 | 자동 저장 사슬·잠금에 예외 처리가 없음 | catch, try/finally |
| - | 화면의 `confirm()` 은 Windows 의 Electron 에서 입력란이 먹통이 되는 일이 있음(미확인) | 주 프로세스의 창(`ui:confirm`)으로 물음 |
| - | 칸을 벗어나지 않고 창을 닫으면 쓰던 글이 사라짐 | 입력이 1.5초 멈추면 저장, 창을 닫을 때도 보냄 |

실제 프로그램으로 돌려 보다가 하나 더: 사진을 더 넣으면 체크가 추천으로 돌아가 뺀 사진이 다시 체크됐다. 고른 사진과 설명을 번호가 아니라 **파일 이름**으로 적도록 바꿨다(`picks.json` 의 `names`, 이름별 `descs.json`). 사진이 늘거나 줄면 승인만 풀리고, 뺀 사진은 빠진 채로, 새 사진은 체크하지 않은 채로 온다.

아직 확인하지 못한 것(학교 PC 에서만 알 수 있음): 사진 뷰어가 파일을 잡고 있을 때 "올릴 사진" 폴더 정리, 휴대폰을 USB 로 연결한 경로에서 사진 고르기.

