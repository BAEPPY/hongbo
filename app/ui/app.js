'use strict';
/*
 * 화면. 주 프로세스와는 window.hongbo.call(이름, 값) 하나로만 이야기합니다.
 * 받은 글자는 모두 textContent 로 넣습니다 (HTML 로 해석하지 않음).
 */
(function () {
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const KD = ['일', '월', '화', '수', '목', '금', '토'];

  /** 요소 만들기. 글자는 text 로만 넣는다. */
  function el(tag, props, children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === 'text') node.textContent = v == null ? '' : String(v);
      else if (k === 'class') node.className = v;
      else if (k === 'on') for (const [ev, fn] of Object.entries(v)) node.addEventListener(ev, fn);
      else if (v === true) node.setAttribute(k, '');
      else if (v !== false && v != null) node.setAttribute(k, String(v));
    }
    for (const c of children || []) if (c) node.appendChild(c);
    return node;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); return node; }

  let toastTimer = null;
  function toast(message, isError) {
    const t = $('#toast');
    t.textContent = message;
    t.className = isError ? 'error' : '';
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, isError ? 9000 : 5000);
  }
  /** 주 프로세스 부르기. 실패하면 알리고 null 을 돌려준다(화면이 멈추지 않게). */
  async function call(name, payload) {
    try { return await window.hongbo.call(name, payload); }
    catch (e) { toast((e && e.message) || '요청을 처리하지 못했습니다.', true); return null; }
  }

  const state = { config: null, view: 'today', last: null, scanning: false, picked: null, checkTimer: null };

  /* ── 메뉴 ─────────────────────────────────────────────── */
  function show(view) {
    state.view = view;
    for (const s of $$('main > section')) s.hidden = s.id !== 'view-' + view;
    for (const b of $$('#nav button[data-view]')) { if (b.dataset.view === view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
    if (view === 'archive') loadArchive();
    if (view === 'schools') { searchSchools(); renderFollow(); }
    if (view === 'settings') renderSettings();
  }

  /* ── 오늘 ─────────────────────────────────────────────── */
  function whenText(iso) {
    const d = new Date(iso);
    return `${d.getMonth() + 1}월 ${d.getDate()}일(${KD[d.getDay()]}) ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  function renderToday() {
    const r = state.last;
    $('#scan-now').disabled = state.scanning;
    $('#scan-now').textContent = state.scanning ? '수집 중…' : '지금 수집';
    clear($('#today-missing')); clear($('#today-errors'));
    if (!r) { $('#today-when').textContent = '아직 수집하지 않았습니다.'; $('#today-counts').textContent = ''; return; }
    $('#today-when').textContent = '마지막 수집: ' + whenText(r.scannedAt);
    const cfg = state.config || {};
    const names = { news: (cfg.boards && cfg.boards.news.name) || '학교소식', notice: (cfg.boards && cfg.boards.notice.name) || '공지사항' };
    const parts = [`${names.news} ${r.own.news.newPosts.length}`, `${names.notice} ${r.own.notice.newPosts.length}`];
    for (const s of r.follow || []) parts.push(`${s.name} ${s.boards.reduce((n, b) => n + b.newPosts.length, 0)}`);
    $('#today-counts').textContent = '새 글  ' + parts.join(' · ') + (r.archive ? `   (보관함 ${r.archive.total}건)` : '');
    if (r.own.missingOnNotice && r.own.missingOnNotice.length) {
      const box = el('div', { class: 'info-list' }, [el('p', { text: `${names.notice}에 아직 없는 ${names.news} ${r.own.missingOnNotice.length}건` })]);
      for (const m of r.own.missingOnNotice.slice(0, 8)) box.appendChild(el('p', { text: `· ${m.date}  ${m.title}` }));
      $('#today-missing').appendChild(box);
    }
    if (r.errors && r.errors.length) {
      const box = el('div', { class: 'warn-list' }, [el('p', { text: '확인하지 못한 것' })]);
      for (const e of r.errors) box.appendChild(el('p', { text: '· ' + e }));
      $('#today-errors').appendChild(box);
    }
  }
  async function scanNow() {
    if (state.scanning) return;
    state.scanning = true; renderToday();
    const r = await call('scan:run');
    if (r) state.last = r;
    state.scanning = false; renderToday();
  }

  /* ── 보관함 ───────────────────────────────────────────── */
  function option(value, text) { return el('option', { value, text }); }
  function fillArchiveSelects() {
    const cfg = state.config; if (!cfg) return;
    const school = $('#arc-school'), keep = school.value;
    clear(school).appendChild(option('', '전체'));
    school.appendChild(option(cfg.school.sysId, cfg.school.name));
    for (const f of cfg.follow || []) school.appendChild(option(f.sysId, f.name));
    school.value = Array.from(school.options).some(o => o.value === keep) ? keep : '';
    fillBoardSelect();
  }
  function fillBoardSelect() {
    const cfg = state.config, sysId = $('#arc-school').value, board = $('#arc-board'), keep = board.value;
    clear(board).appendChild(option('', '전체'));
    if (sysId === cfg.school.sysId) for (const k of ['news', 'notice']) board.appendChild(option(cfg.boards[k].bbsId, cfg.boards[k].name));
    else for (const b of ((cfg.follow || []).find(f => f.sysId === sysId) || { boards: [] }).boards) board.appendChild(option(b.bbsId, b.name));
    board.value = Array.from(board.options).some(o => o.value === keep) ? keep : '';
  }
  function ownBoardKey() {
    const cfg = state.config; if (!cfg || $('#arc-school').value !== cfg.school.sysId) return null;
    return ['news', 'notice'].find(k => cfg.boards[k].bbsId === $('#arc-board').value) || null;
  }
  async function loadArchive() {
    const q = { limit: 200 };
    if ($('#arc-school').value) q.sysId = $('#arc-school').value;
    if ($('#arc-board').value) q.bbsId = $('#arc-board').value;
    $('#arc-more').hidden = !ownBoardKey();
    const items = await call('archive:list', q);
    const body = clear($('#arc-list tbody'));
    $('#arc-empty').hidden = !items || items.length > 0;
    $('#arc-count').textContent = items ? `${items.length}건` : '';
    for (const e of items || []) {
      // 좁은 칸에서도 읽히게: 날짜 | 제목 + 작은 글씨로 학교·게시판·본문 여부
      const tr = el('tr', { on: { click: () => openPost(e.key, tr) } }, [
        el('td', { text: e.date || '' }),
        el('td', {}, [
          el('div', { text: (e.pinned ? '[공지] ' : '') + e.title }),
          el('div', { class: 'meta', text: `${e.school} · ${e.board}${e.hasBody ? '' : ' · 제목만'}` })
        ])
      ]);
      body.appendChild(tr);
    }
  }
  async function openPost(key, row) {
    const p = await call('archive:get', { key });
    for (const tr of $$('#arc-list tbody tr')) tr.classList.toggle('on', tr === row);
    const box = clear($('#arc-post'));
    if (!p) { box.appendChild(el('p', { class: 'muted', text: '글을 읽지 못했습니다.' })); return; }
    box.appendChild(el('h3', { text: p.title }));
    box.appendChild(el('div', { class: 'muted', text: `${p.school} · ${p.board} · ${p.date || ''}` }));
    box.appendChild(el('div', { class: 'muted path', text: p.url || '' }));
    box.appendChild(el('hr'));
    const paras = (p.paragraphs && p.paragraphs.length) ? p.paragraphs : (p.body ? String(p.body).split(/\n\s*\n/) : []);
    if (!paras.length) box.appendChild(el('div', { class: 'muted', text: '본문은 보관하지 않았습니다 (제목만).' }));
    for (const t of paras) box.appendChild(el('p', { text: t }));
    if (p.files && p.files.length) box.appendChild(el('div', { class: 'muted', text: '첨부: ' + p.files.map(f => f.name).join(', ') }));
  }
  async function readMore() {
    const key = ownBoardKey(); if (!key) return;
    $('#arc-more').disabled = true;
    const r = await call('scan:more', { board: key });
    $('#arc-more').disabled = false;
    if (r) { toast(r.error ? `읽는 중 문제가 있었습니다: ${r.error}` : `과거 글 ${r.newPosts.length}건을 더 읽었습니다.`, !!r.error); loadArchive(); }
  }

  /* ── 우리 학교 글 전체 읽기 ───────────────────────────── */
  function renderFill(st) {
    if (!st) return;
    state.fill = st;
    const cfg = state.config || {};
    const name = k => (cfg.boards && cfg.boards[k] && cfg.boards[k].name) || (k === 'news' ? '학교소식' : '공지사항');
    const done = !!(st.news && st.news.done && st.notice && st.notice.done);
    const partial = ['news', 'notice'].find(k => st[k] && !st[k].done && st[k].nextPage > 1);
    $('#arc-all').disabled = !!st.running;
    $('#arc-all-stop').hidden = !st.running;
    $('#arc-all').textContent = done ? '처음부터 다시 훑기' : (partial || (st.news && st.news.done)) && !st.running ? '이어서 읽기' : '우리 학교 글 전체 읽기';
    let text = '';
    if (st.running) text = st.board ? `${name(st.board)} ${st.page || 0}/${st.totalPages || '?'}쪽 · ${st.saved || 0}건 읽음` : '시작하는 중…';
    else if (st.error) text = `멈췄습니다: ${st.error} — 다시 누르면 이어서 읽습니다.`;
    else if (done) text = '전체 읽기 끝남' + (st.notice.finishedAt ? ` (${whenText(st.notice.finishedAt)})` : '');
    else if (st.stopped) text = '멈췄습니다. 다시 누르면 이어서 읽습니다.';
    else if (partial) text = `${name(partial)} ${st[partial].nextPage - 1}/${st[partial].totalPages || '?'}쪽까지 읽었습니다. 누르면 이어서 읽습니다.`;
    $('#arc-all-status').textContent = text;
  }
  async function fillStart() {
    const done = state.fill && state.fill.news && state.fill.news.done && state.fill.notice && state.fill.notice.done;
    renderFill(await call('backfill:start', { restart: !!done }));
  }

  /* ── 학교 ─────────────────────────────────────────────── */
  let searchTimer = null;
  async function searchSchools() {
    const items = await call('schools:search', { q: $('#sch-q').value.trim(), level: $('#sch-level').value });
    const list = clear($('#sch-list'));
    if (items && !items.length) list.appendChild(el('li', { class: 'muted', text: '찾는 학교가 없습니다.' }));
    for (const s of items || []) {
      list.appendChild(el('li', {}, [
        el('span', { class: 'grow', text: `${s.name} · ${s.level} · ${s.region}${s.phone ? ' · ' + s.phone : ''}` }),
        s.sysId ? el('button', { type: 'button', class: 'small sch-boards', text: '게시판 보기', on: { click: () => showBoards(s) } }) : el('span', { class: 'muted', text: '누리집 없음' }),
        s.sysId ? el('button', { type: 'button', class: 'small sch-own', text: '우리 학교로 설정', on: { click: () => setOwn(s) } }) : null
      ]));
    }
  }
  async function showBoards(school) {
    const r = await call('schools:boards', { sysId: school.sysId });
    if (!r) return;
    state.picked = { school, boards: r.boards };
    $('#sch-boards-box').hidden = false;
    $('#sch-boards-title').textContent = `${school.name}의 게시판`;
    $('#sch-result').textContent = r.error ? `게시판을 읽지 못했습니다: ${r.error}` : '';
    const box = clear($('#sch-boards'));
    const suggested = new Set((r.suggested || []).map(b => b.bbsId));
    r.boards.forEach((b, i) => {
      box.appendChild(el('label', {}, [
        el('input', { type: 'checkbox', value: String(i), checked: suggested.has(b.bbsId), on: { change: limitChecks } }),
        el('span', { text: ' ' + (b.group ? `${b.group} > ${b.name}` : b.name) })
      ]));
    });
    limitChecks();
  }
  function limitChecks() {
    const boxes = $$('#sch-boards input[type=checkbox]');
    const full = boxes.filter(b => b.checked).length >= 3;
    for (const b of boxes) b.disabled = full && !b.checked;
  }
  function pickedPayload() {
    if (!state.picked) return null;
    const boards = $$('#sch-boards input[type=checkbox]').filter(b => b.checked).map(b => state.picked.boards[Number(b.value)]).map(b => ({ name: b.name, mi: b.mi, bbsId: b.bbsId }));
    if (!boards.length) { toast('읽을 게시판을 하나 이상 골라 주세요.', true); return null; }
    return { sysId: state.picked.school.sysId, name: state.picked.school.name, boards };
  }
  async function readOnce() {
    const p = pickedPayload(); if (!p) return;
    $('#sch-result').textContent = '읽는 중…';
    const r = await call('school:readOnce', p);
    $('#sch-result').textContent = r ? r.boards.map(b => b.error ? `${b.name}: ${b.error}` : `${b.name} ${b.newPosts.length}건`).join(' · ') : '';
  }
  async function follow() {
    const p = pickedPayload(); if (!p) return;
    if (await call('follow:add', p)) { toast(`${p.name}을(를) 계속 읽는 학교에 넣었습니다.`); await loadConfig(); renderFollow(); }
  }
  function renderFollow() {
    const list = clear($('#follow-list'));
    const items = (state.config && state.config.follow) || [];
    if (!items.length) list.appendChild(el('li', { class: 'muted', text: '아직 없습니다. 위에서 학교를 찾아 [게시판 보기] → [계속 읽기]를 누르세요.' }));
    for (const f of items) {
      list.appendChild(el('li', {}, [
        el('span', { class: 'grow', text: `${f.name} · ${f.boards.map(b => b.name).join(', ')}` }),
        el('button', { type: 'button', class: 'small follow-remove', text: '그만 읽기', on: { click: async () => { if (await call('follow:remove', { sysId: f.sysId })) { await loadConfig(); renderFollow(); } } } })
      ]));
    }
  }
  /** 우리 학교 바꾸기. 이름이 맞는 게시판이 없으면 아무것도 바꾸지 않고 두 게시판을 고르게 한다. */
  async function setOwn(school, boards) {
    const r = await call('school:setOwn', boards ? { sysId: school.sysId, boards } : { sysId: school.sysId });
    if (!r) return;
    if (r.changed) {
      state.config = r;
      $('#own-pick-box').hidden = true;
      toast(`${school.name}(으)로 설정했습니다. [설정]에서 교장 이름을 확인해 주세요.`);
      fillArchiveSelects();
      return;
    }
    const names = { news: '학교소식', notice: '공지사항' };
    state.ownPick = { school };
    $('#own-pick-box').hidden = false;
    $('#own-pick-title').textContent = `${school.name}: 글을 올리는 두 게시판을 골라 주세요`;
    $('#own-pick-help').textContent = `이 학교에는 "${(r.needsPick || []).map(k => names[k]).join('", "')}"(이)라는 이름의 게시판이 없습니다. 고르기 전에는 아무것도 바뀌지 않습니다.`;
    for (const key of ['news', 'notice']) {
      const sel = clear($('#own-pick-' + key));
      sel.appendChild(option('', '(고르세요)'));
      for (const b of r.boards || []) sel.appendChild(option(b.bbsId, b.group ? `${b.group} > ${b.name}` : b.name));
      sel.value = (r.found && r.found[key] && r.found[key].bbsId) || '';
    }
  }
  function saveOwnPick() {
    const news = $('#own-pick-news').value, notice = $('#own-pick-notice').value;
    if (!state.ownPick || !news || !notice) { toast('두 게시판을 모두 골라 주세요.', true); return; }
    setOwn(state.ownPick.school, { news: { bbsId: news }, notice: { bbsId: notice } });
  }

  /* ── 설정 ─────────────────────────────────────────────── */
  async function loadConfig() {
    const c = await call('config:get');
    if (c) state.config = c;
    return state.config;
  }
  async function setConfig(path, value) {
    const c = await call('config:set', { path, value });
    if (c) state.config = c;
    return !!c;
  }
  function renderSettings() {
    const c = state.config; if (!c) return;
    $('#provider').value = c.provider;
    const p = c.providers[c.provider] || {};
    $('#model').value = p.model || '';
    $('#key-hint').textContent = p.hasKey ? `저장된 키: ${p.keyHint}${p.fromEnv ? ' (환경 변수)' : ''}` : '아직 키가 없습니다.';
    $('#photo-root').textContent = c.photoRoot || '(고르지 않음)';
    $('#own-school').textContent = `${c.school.name} · ${c.school.phone || ''}`;
    $('#principal').value = c.school.principal || '';
    for (const k of ['news', 'notice']) {
      $(`#own-${k}-name`).textContent = c.boards[k].name;
      $(`#own-${k}-id`).textContent = `게시판 번호 ${c.boards[k].bbsId}`;
      $(`.photos-mode[data-board=${k}]`).value = c.boards[k].photos;
    }
    $('#portal-id').value = c.login.portalId || '';
    $('#cert-user').value = c.login.certUser || '';
    $('#expect-name').value = c.login.expectName || '';
    $('#login-extend').checked = !!c.login.extend;
    $('#every-hours').value = c.collect.everyHours;
  }
  function bindText(sel, path) {
    $(sel).addEventListener('change', async e => { await setConfig(path, e.target.value.trim()); });
  }

  /* ── 점검 ─────────────────────────────────────────────── */
  const status = (board, text) => { $(`.check-status[data-board=${board}]`).textContent = text; };
  async function checkStart(board) {
    status(board, '크롬을 여는 중…');
    const r = await call('check:start', { board });
    if (!r) { status(board, ''); return; }
    if (!r.ok) { status(board, r.error || '크롬을 띄우지 못했습니다.'); return; }
    $(`.check-capture[data-board=${board}]`).hidden = false;
    status(board, '크롬 창에서 로그인하고 [글쓰기]까지 가 주세요.');
    clearInterval(state.checkTimer);
    state.checkTimer = setInterval(async () => {
      let p = null;
      try { p = await window.hongbo.call('check:poll'); } catch (e) { /* 조용히 */ }
      if (p && !$(`.check-capture[data-board=${board}]`).hidden && !/찾았습니다|찾지 못했습니다/.test($(`.check-status[data-board=${board}]`).textContent))
        status(board, p.loginState === 'in' ? '로그인됨. [글쓰기]를 눌러 글쓰기 화면까지 가 주세요.' : '크롬 창에서 로그인하고 [글쓰기]까지 가 주세요.');
    }, 2000);
  }
  async function checkCapture(board) {
    const r = await call('check:capture', { board });
    if (!r) return;
    clearInterval(state.checkTimer);
    status(board, r.writeFormFound ? '글쓰기 화면을 찾았습니다. 적어 두었습니다.' : (r.loginState === 'in' ? '로그인은 됐지만 글쓰기 화면을 찾지 못했습니다. [글쓰기]를 누른 뒤 다시 눌러 주세요.' : '아직 로그인되지 않은 것 같습니다. 로그인한 뒤 다시 눌러 주세요.'));
  }
  async function checkSave() {
    const file = await call('check:save');
    if (file) toast('진단 보고서를 저장했습니다: ' + file);
  }

  /* ── 시작 ─────────────────────────────────────────────── */
  async function init() {
    for (const b of $$('#nav button[data-view]')) b.addEventListener('click', () => show(b.dataset.view));
    $('#scan-now').addEventListener('click', scanNow);
    $('#arc-school').addEventListener('change', () => { fillBoardSelect(); loadArchive(); });
    $('#arc-board').addEventListener('change', loadArchive);
    $('#arc-more').addEventListener('click', readMore);
    $('#arc-all').addEventListener('click', fillStart);
    $('#arc-all-stop').addEventListener('click', async () => { $('#arc-all-stop').disabled = true; await call('backfill:stop'); $('#arc-all-stop').disabled = false; });
    $('#sch-q').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(searchSchools, 200); });
    $('#sch-level').addEventListener('change', searchSchools);
    $('#sch-refresh').addEventListener('click', async e => { e.target.disabled = true; const r = await call('schools:refresh'); e.target.disabled = false; if (r) { toast(`학교 목록을 새로 받았습니다 (${r.count}곳).`); searchSchools(); } });
    $('#sch-read-once').addEventListener('click', readOnce);
    $('#sch-follow').addEventListener('click', follow);
    $('#own-pick-save').addEventListener('click', saveOwnPick);
    $('#provider').addEventListener('change', async e => { if (await setConfig('provider', e.target.value)) renderSettings(); });
    $('#model').addEventListener('change', e => setConfig(`providers.${$('#provider').value}.model`, e.target.value.trim()));
    $('#key-save').addEventListener('click', async () => {
      const key = $('#key').value.trim();
      if (!key) { toast('키를 붙여 넣어 주세요.', true); return; }
      const ok = await call('config:setKey', { provider: $('#provider').value, key });
      $('#key').value = '';                                   // 저장하든 못 하든 입력란에 남기지 않는다
      if (ok) { toast('키를 저장했습니다.'); await loadConfig(); renderSettings(); }
    });
    $('#pick-photo-root').addEventListener('click', async () => { const c = await call('config:pickPhotoRoot'); if (c) { state.config = c; renderSettings(); } });
    for (const s of $$('.photos-mode')) s.addEventListener('change', e => setConfig(`boards.${s.dataset.board}.photos`, e.target.value));
    bindText('#principal', 'school.principal');
    bindText('#portal-id', 'login.portalId'); bindText('#cert-user', 'login.certUser'); bindText('#expect-name', 'login.expectName');
    $('#login-extend').addEventListener('change', e => setConfig('login.extend', e.target.checked));
    $('#every-hours').addEventListener('change', e => setConfig('collect.everyHours', e.target.value));
    for (const b of $$('.check-start')) b.addEventListener('click', () => checkStart(b.dataset.board));
    for (const b of $$('.check-capture')) b.addEventListener('click', () => checkCapture(b.dataset.board));
    $('#check-save').addEventListener('click', checkSave);

    window.hongbo.on('scan:state', s => { state.scanning = !!(s && s.running); renderToday(); });
    window.hongbo.on('scan:done', r => { state.last = r; renderToday(); if (state.view === 'archive') loadArchive(); });
    window.hongbo.on('backfill:progress', st => renderFill(st));
    window.hongbo.on('backfill:done', st => { renderFill(st); if (state.view === 'archive') loadArchive(); });

    const info = await call('app:info');
    $('#app-version').textContent = info ? '판 ' + info.version : '';
    await loadConfig();
    fillArchiveSelects();
    state.last = await call('scan:last');
    renderToday();
    renderFill(await call('backfill:status'));
  }

  init();
})();
