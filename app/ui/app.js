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
    if (view === 'activities') loadActivities();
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

  /* ── 활동: 글 쓰는 화면 ───────────────────────────────── */
  const STATE_TEXT = { new: '새 활동', drafted: '초안 있음', approved: '승인됨', posted: '게시 완료' };
  // saved: 주 프로세스에 마지막으로 보낸 메모·제목·본문 (같은 것을 두 번 보내지 않게). busyName: 초안을 만드는 중인 활동
  const act = { name: null, detail: null, newPhotos: [], busyName: null, saved: { memo: '', title: '', body: '' }, cardsAt: null, sentPicks: null };
  const rtrim = s => String(s || '').replace(/\s+$/, '');
  const isApproved = d => d.state === 'approved' || d.state === 'posted';

  async function loadActivities() {
    const items = await call('activities:list');
    const list = clear($('#act-list'));
    if (!items) list.appendChild(el('li', { class: 'muted', text: '활동 목록을 불러오지 못했습니다.' }));
    if (items && !items.length) list.appendChild(el('li', { class: 'muted', text: '아직 활동이 없습니다. [새 활동]을 눌러 시작하세요.' }));
    for (const a of items || []) {
      const li = el('li', { 'data-name': a.name, class: a.name === act.name ? 'on' : '', on: { click: () => openActivityDetail(a.name) } }, [
        el('span', { class: 'grow' }, [el('span', { text: a.name }), el('span', { class: 'title', text: a.title || '' })]),
        el('span', { class: 'muted count', text: `사진 ${a.photoCount}장` }),
        el('span', { class: 'badge' + (a.state === 'approved' ? ' approved' : ''), text: STATE_TEXT[a.state] || a.state })
      ]);
      list.appendChild(li);
    }
  }
  /** 목록에서 이 활동의 줄만 고친다. 목록을 통째로 다시 그리면 그 순간 누르고 있던 줄이 바뀌어 클릭이 사라진다. */
  function updateListItem(d) {
    const li = $$('#act-list li').find(x => x.dataset.name === d.name);
    if (!li) return;
    $('.title', li).textContent = d.draft ? d.draft.title : '';
    $('.count', li).textContent = `사진 ${d.photoCount}장`;
    const badge = $('.badge', li);
    badge.textContent = STATE_TEXT[d.state] || d.state;
    badge.className = 'badge' + (d.state === 'approved' ? ' approved' : '');
  }
  /** 화면이 묻는 예/아니오 (주 프로세스의 창으로 묻는다) */
  async function ask(message) { return (await call('ui:confirm', { message })) === true; }
  function todayText() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
  function showNewActivity(on) {
    $('#act-new-box').hidden = !on;
    if (!on) return;
    $('#new-date').value = todayText();
    for (const id of ['#new-target', '#new-activity', '#new-detail']) $(id).value = '';
    act.newPhotos = [];
    $('#new-photos').textContent = '사진 없음 (나중에 넣어도 됩니다)';
    $('#new-activity').focus();
  }
  async function pickNewPhotos() {
    const r = await call('activity:pickPhotos');
    if (!r) return;
    act.newPhotos = r.paths || [];
    $('#new-photos').textContent = act.newPhotos.length ? `사진 ${act.newPhotos.length}장 고름` : '사진 없음 (나중에 넣어도 됩니다)';
  }
  async function createActivity() {
    const p = { date: $('#new-date').value, target: $('#new-target').value.trim(), activity: $('#new-activity').value.trim(), detail: $('#new-detail').value.trim(), photos: act.newPhotos };
    if (!p.activity) { toast('활동명을 적어 주세요.', true); return; }
    if (!p.date) { toast('날짜를 골라 주세요.', true); return; }
    $('#new-create').disabled = true;
    const r = await call('activity:create', p);
    $('#new-create').disabled = false;
    if (!r) return;
    const notes = ['활동을 만들었습니다.'];
    if (r.photoRootCreated) notes.push(`사진 폴더를 정하지 않아 "${r.photoRootCreated}" 폴더를 만들어 씁니다.`);
    if (r.skipped && r.skipped.length) notes.push(`쓸 수 없는 파일 ${r.skipped.length}개는 건너뛰었습니다(jpg·png 만 됩니다): ${r.skipped.join(', ')}`);
    toast(notes.join(' '), !!(r.skipped && r.skipped.length));
    showNewActivity(false);
    renderActivity(r.detail, { fresh: true });
    loadActivities();
  }
  async function openActivityDetail(name) {
    // 쓰던 것을 저장하고 넘어간다. 저장이 안 되면 그냥 넘어갈지 묻는다.
    if (!(await flushEdits()) && !(await ask('쓰던 메모나 글을 저장하지 못했습니다. 저장하지 않고 넘어갈까요?'))) return;
    const d = await call('activity:get', { name });
    if (d) { showNewActivity(false); renderActivity(d, { fresh: true }); }
  }
  /** 지금 활동을 다시 읽어 그린다 (쓰던 메모·글은 그대로 둔다). 주 프로세스가 요청을 받지 않았을 때 화면을 실제 상태에 맞춘다. */
  async function refreshActivity(name) {
    const d = await call('activity:get', { name });
    if (d && act.name === name) { renderActivity(d); updateListItem(d); }
    return d;
  }
  /**
   * 활동 하나를 화면에 그린다.
   *   fresh    목록에서 새로 연 것: 입력란을 모두 저장된 값으로 채운다.
   *   newText  초안을 새로 만든 것: 제목·본문을 새 글로 바꾼다.
   * 그 밖에(같은 활동을 다시 그릴 때)는 쓰던 메모·제목·본문을 그대로 둔다. 사진 카드는 늘 저장된 값으로 그린다(체크·설명은 바꾸는 즉시 저장된다).
   */
  function renderActivity(d, opt = {}) {
    const same = act.name === d.name && !opt.fresh;
    const typed = { title: $('#act-title').value, body: $('#act-body').value, memo: $('#act-memo').value };
    const hadDraft = !!(act.detail && act.detail.draft);
    if (!same) { $('#act-rank').checked = false; $('#act-note').value = ''; }
    act.name = d.name;
    $('#act-detail').hidden = false;
    for (const li of $$('#act-list li')) li.classList.toggle('on', li.dataset.name === d.name);
    $('#act-name').textContent = d.name;
    $('#act-memo').value = same ? typed.memo : d.memo.text;
    const keepText = same && !opt.newText && d.draft && hadDraft;
    $('#act-title').value = keepText ? typed.title : (d.draft ? d.draft.title : '');
    $('#act-body').value = keepText ? typed.body : (d.draft ? d.draft.body : '');
    if (!same) act.saved = { memo: d.memo.text, title: d.draft ? d.draft.title.trim() : '', body: d.draft ? d.draft.body.trim() : '' };
    else if (!keepText) { act.saved.title = d.draft ? d.draft.title.trim() : ''; act.saved.body = d.draft ? d.draft.body.trim() : ''; }
    renderCards(d);
    applyStatus(d);
  }
  /** 사진 카드. cardsAt: 지금 화면의 카드가 어느 사진 묶음의 것인지 (체크·승인을 보낼 때 함께 보낸다) */
  function renderCards(d) {
    act.cardsAt = d.photosAt || null;
    act.sentPicks = null;
    const box = clear($('#act-photos'));
    if (!d.photoCount) box.appendChild(el('p', { class: 'muted', text: '사진이 없습니다. [사진 더 넣기]로 넣어 주세요.' }));
    else if (!d.photosPrepared) box.appendChild(el('p', { class: 'muted', text: `사진 ${d.photoCount}장이 있습니다. [사진 준비]를 누르면 게시용 사본을 만들어 여기에 보여 줍니다(초안을 만들 때도 함께 만듭니다).` }));
    for (const p of d.photos) {
      const img = el('img', { alt: '' });
      const card = el('label', { class: 'card', 'data-index': p.index }, [
        el('input', { type: 'checkbox', checked: p.picked }),
        img,
        el('div', { class: 'cap' }, [el('span', { text: `${String(p.index).padStart(2, '0')} ${p.name}` }),
          p.faceCloseup ? el('span', { class: 'warn', text: '얼굴 크게 나옴' }) : null, p.blurry ? el('span', { class: 'warn', text: '흐림' }) : null]),
        el('input', { type: 'text', class: 'desc', value: p.desc, title: '사진 설명', maxlength: '100' })
      ]);
      box.appendChild(card);
      call('activity:thumb', { name: d.name, index: p.index }).then(src => { if (src && act.name === d.name) img.src = src; });
    }
  }
  /** 입력란을 건드리지 않고 상태 표시만 맞춘다 (자동 저장의 답이 왔을 때도 쓴다) */
  function applyStatus(d) {
    act.detail = d;
    if ((d.photosAt || null) !== act.cardsAt) renderCards(d);   // 사진 묶음이 바뀌었으면 카드도 다시 그린다 (낡은 번호로 승인하지 않게)
    $('#act-state').textContent = STATE_TEXT[d.state] || d.state;
    $('#act-state').className = 'badge' + (d.state === 'approved' ? ' approved' : '');
    $('#act-missing').textContent = d.memo.missing.length ? `메모에 ${d.memo.missing.join('·')}을 적어 주세요.` : (d.draft && d.draft.stale ? '메모가 바뀌었습니다. [다시 만들기]를 누르면 바뀐 메모로 글을 새로 만듭니다.' : '');
    $('#act-draft').textContent = d.draft ? '다시 만들기' : '초안 만들기';
    $('#act-usage').textContent = d.draft ? [d.draft.usageText, d.draft.truncated ? '글이 길어 끝이 잘렸을 수 있습니다.' : '', ...(d.draft.warnings || [])].filter(Boolean).join(' · ') : '';
    const pr = d.photoProblems || { unreadable: [], over: 0 };
    $('#act-photo-problems').textContent = [
      pr.unreadable.length ? `읽을 수 없는 사진 ${pr.unreadable.length}장은 뺐습니다: ${pr.unreadable.join(', ')}` : '',
      pr.over ? `사진은 한 활동에 99장까지 씁니다. 나머지 ${pr.over}장은 뺐습니다.` : ''].filter(Boolean).join(' ');
    $('#act-prepare').hidden = !(d.photoCount && !d.photosPrepared);
    const approved = isApproved(d);
    $('#act-approve').hidden = approved || !d.draft;
    $('#act-unapprove').hidden = !approved;
    $('#act-approved').textContent = approved && d.approved ? `승인됨 · 사진 ${d.approved.photos.length}장 (${whenText(d.approved.approvedAt)}). 고치려면 [승인 취소]를 눌러 주세요.` : (d.draft ? '글과 사진을 확인한 뒤 승인해 주세요.' : '');
    applyLocks();
  }
  /** 승인한 뒤와 초안을 만드는 동안에는 글·사진을 잠근다 */
  function applyLocks() {
    const d = act.detail;
    if (!d) return;
    const approved = isApproved(d), busy = act.busyName === d.name, locked = approved || busy;
    $('#act-draft').disabled = !!act.busyName || approved;
    $('#act-memo-save').disabled = busy;
    for (const id of ['#act-title', '#act-body']) { $(id).disabled = !d.draft; $(id).readOnly = locked; }
    $('#act-save').disabled = !d.draft || locked;
    for (const id of ['#act-copy-title', '#act-copy-body']) $(id).disabled = !d.draft;
    for (const i of $$('#act-photos .card input')) i.disabled = locked;
    for (const id of ['#act-add-photos', '#act-prepare']) $(id).disabled = locked || !!act.busyName;   // 다른 활동의 초안을 만드는 중에도 사진 준비는 하나씩
    for (const id of ['#act-approve', '#act-unapprove']) $(id).disabled = busy;
    $('#act-open-upload').disabled = !d.photosPrepared || !d.photos.length;
  }

  /* 자동 저장: 메모·제목·본문은 칸을 벗어날 때, 사진 체크·설명은 바꾸는 즉시 보낸다. 답으로는 입력란을 건드리지 않는다. */
  let memoSaving = Promise.resolve(true), textSaving = Promise.resolve(true), picksSaving = Promise.resolve(true);
  function autosaveMemo() {
    memoSaving = memoSaving.then(async () => {
      const name = act.name, text = rtrim($('#act-memo').value);
      if (!name || !act.detail || text === act.saved.memo) return true;
      act.saved.memo = text;
      const d = await call('activity:saveMemo', { name, text });
      if (act.name !== name) return !!d;
      if (!d) { act.saved.memo = null; return false; }           // 못 보냈으면 다음에 다시 보낸다
      applyStatus(d);
      return true;
    }).catch(() => false);
    return memoSaving;
  }
  function autosaveText() {
    textSaving = textSaving.then(async () => {
      const name = act.name, d0 = act.detail;
      if (!name || !d0 || !d0.draft || isApproved(d0)) return true;
      const title = $('#act-title').value, body = $('#act-body').value;
      if (!title.trim() || !body.trim()) return true;            // 비운 채로는 저장하지 않는다
      if (title.trim() === act.saved.title && body.trim() === act.saved.body) return true;
      act.saved.title = title.trim(); act.saved.body = body.trim();
      const d = await call('activity:saveDraft', { name, title, body });
      if (act.name !== name) return !!d;
      if (!d) { act.saved.title = act.saved.body = null; return false; }
      applyStatus(d); updateListItem(d);
      return true;
    }).catch(() => false);
    return textSaving;
  }
  function cardChoices() {
    const cards = $$('#act-photos .card');
    const descs = {};
    for (const c of cards) descs[c.dataset.index] = $('input.desc', c).value;
    return { photos: cards.filter(c => $('input[type=checkbox]', c).checked).map(c => Number(c.dataset.index)), descs };
  }
  function withCardsAt(p) { if (act.cardsAt) p.photosAt = act.cardsAt; return p; }
  function autosavePicks() {
    const name = act.name;
    if (!name || !act.detail || isApproved(act.detail) || !$$('#act-photos .card').length) return picksSaving;
    const c = cardChoices(), key = JSON.stringify(c);
    if (key === act.sentPicks) return picksSaving;
    act.sentPicks = key;
    picksSaving = picksSaving.then(async () => {
      const d = await call('activity:savePicks', withCardsAt(Object.assign({ name }, c)));
      if (act.name !== name) return !!d;
      if (d) applyStatus(d); else await refreshActivity(name);   // 받지 않았으면(사진이 바뀌었으면) 실제 상태로 다시 그린다
      return !!d;
    }).catch(() => false);
    return picksSaving;
  }
  /** 쓰던 것을 모두 보낸다. 하나라도 저장하지 못했으면 false */
  async function flushEdits() {
    const memo = await autosaveMemo(), text = await autosaveText();
    await picksSaving;
    return memo && text;
  }
  // 칸을 벗어나지 않아도 입력이 멈추면 저장한다 (창을 닫을 때 쓰던 글이 사라지지 않게)
  let typingTimer = null;
  function saveSoon() {
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => { autosaveMemo(); autosaveText(); autosavePicks(); }, 1500);
  }

  async function makeDraft() {
    if (act.busyName || !act.name || !act.detail) return;
    const name = act.name, d0 = act.detail;
    const note = $('#act-note').value.trim();
    const edited = !!d0.draft && (!!d0.draft.editedAt || $('#act-title').value.trim() !== d0.draft.title.trim() || $('#act-body').value.trim() !== d0.draft.body.trim());
    act.busyName = name;                                      // 묻는 동안에도 잠가 둔다 (두 번 눌리지 않게)
    applyLocks();
    let d = null, tried = false;
    try {
      if (edited && !note && !(await ask('지금 글을 지우고 메모로 새로 만듭니다. 직접 고친 내용은 사라집니다. 계속할까요?\n\n(고친 글을 살려서 다듬으려면 [취소]를 누르고, "고칠 점"을 적은 뒤 다시 눌러 주세요.)'))) return;
      $('#act-busy').textContent = '초안을 만드는 중입니다. 20초쯤 걸립니다.';
      // 쓰던 메모를 먼저 저장한다. 고칠 점이 있으면 지금 글(직접 고친 것 포함)을 고치는 것이므로 글도 먼저 저장한다.
      if (await autosaveMemo() && (!note || await autosaveText())) { tried = true; d = await call('activity:draft', { name, note, rank: $('#act-rank').checked }); }
    } finally {
      act.busyName = null;
      $('#act-busy').textContent = '';
      applyLocks();
    }
    if (d) updateListItem(d);
    if (act.name !== name) return;                            // 만드는 사이에 다른 활동을 열었다
    if (d) { $('#act-note').value = ''; renderActivity(d, { newText: true }); }
    else if (tried) await refreshActivity(name);              // 글은 못 만들었어도 사진 준비는 바뀌었을 수 있다
  }
  async function saveMemo() {
    if (await autosaveMemo()) toast('메모를 저장했습니다.');
  }
  async function saveDraft() {
    if (!$('#act-title').value.trim() || !$('#act-body').value.trim()) { toast('제목과 본문을 적어 주세요.', true); return; }
    if (await autosaveText()) toast('글을 저장했습니다.');
  }
  async function approveActivity() {
    const name = act.name, c = cardChoices();
    if (!c.photos.length) { toast('올릴 사진을 한 장 이상 골라 주세요.', true); return; }
    await picksSaving;
    const title = $('#act-title').value, body = $('#act-body').value;
    const d = await call('activity:approve', withCardsAt({ name, title, body, photos: c.photos, descs: c.descs }));
    if (act.name !== name) return;
    if (d) { act.saved.title = title.trim(); act.saved.body = body.trim(); renderActivity(d); updateListItem(d); toast('승인했습니다. 글과 사진을 잠갔습니다.'); }
    else await refreshActivity(name);
  }
  async function unapproveActivity() {
    const name = act.name;
    const d = await call('activity:unapprove', { name });
    if (d && act.name === name) { renderActivity(d); updateListItem(d); }
  }
  async function copyText(text, what) {
    if (await call('clipboard:write', { text })) toast(`${what}을 복사했습니다. 붙여 넣을 곳에서 Ctrl+V 를 누르세요.`);
  }
  async function openPostFolder() {
    const r = await call('activity:openFolder', { name: act.name, upload: true });
    if (!r) return;
    if (r.approvedOnly) toast(`승인한 사진 ${r.count}장만 모은 폴더를 열었습니다.`);
    else toast(`아직 승인 전이라 게시용 사진 ${r.count}장이 모두 든 폴더를 열었습니다(뺀 사진도 들어 있습니다). 승인하면 고른 사진만 모아 드립니다.`, true);
  }
  /** 사진을 넣거나 준비하는 동안 잠근다 */
  async function whileBusy(name, text, fn) {
    if (act.busyName) return null;
    act.busyName = name; $('#act-busy').textContent = text; applyLocks();
    try { return await fn(); }
    finally { act.busyName = null; $('#act-busy').textContent = ''; applyLocks(); }
  }
  async function addPhotos() {
    const name = act.name;
    await flushEdits();
    const r = await whileBusy(name, '사진을 넣는 중입니다…', () => call('activity:addPhotos', { name }));
    if (!r || act.name !== name) return;
    renderActivity(r.detail); updateListItem(r.detail);
    if (r.added || r.skipped.length) toast(`사진 ${r.added}장을 넣었습니다.` + (r.skipped.length ? ` 쓸 수 없는 파일 ${r.skipped.length}개는 건너뛰었습니다(jpg·png 만 됩니다): ${r.skipped.join(', ')}` : '') + (r.added ? ' 승인이 풀렸습니다. 올릴 사진을 다시 확인해 주세요(새로 넣은 사진은 체크해야 올라갑니다).' : ''), !!r.skipped.length);
  }
  async function prepareNow() {
    const name = act.name;
    const d = await whileBusy(name, '사진을 준비하는 중입니다…', () => call('activity:prepare', { name }));
    if (d && act.name === name) renderActivity(d);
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
    $('#act-new').addEventListener('click', () => showNewActivity(true));
    $('#new-cancel').addEventListener('click', () => showNewActivity(false));
    $('#new-pick').addEventListener('click', pickNewPhotos);
    $('#new-create').addEventListener('click', createActivity);
    $('#act-memo-save').addEventListener('click', saveMemo);
    $('#act-draft').addEventListener('click', makeDraft);
    $('#act-save').addEventListener('click', saveDraft);
    $('#act-approve').addEventListener('click', approveActivity);
    $('#act-unapprove').addEventListener('click', unapproveActivity);
    $('#act-copy-title').addEventListener('click', () => copyText($('#act-title').value, '제목'));
    $('#act-copy-body').addEventListener('click', () => copyText($('#act-body').value, '본문'));
    $('#act-open-upload').addEventListener('click', openPostFolder);
    $('#act-add-photos').addEventListener('click', addPhotos);
    $('#act-prepare').addEventListener('click', prepareNow);
    $('#act-open-dir').addEventListener('click', () => call('activity:openFolder', { name: act.name }));
    $('#act-memo').addEventListener('change', () => { autosaveMemo(); });
    $('#act-title').addEventListener('change', () => { autosaveText(); });
    $('#act-body').addEventListener('change', () => { autosaveText(); });
    $('#act-photos').addEventListener('change', e => { if (e.target.closest && e.target.closest('.card')) autosavePicks(); });
    for (const id of ['#act-memo', '#act-title', '#act-body', '#act-photos']) $(id).addEventListener('input', saveSoon);
    window.addEventListener('beforeunload', () => { autosaveMemo(); autosaveText(); autosavePicks(); });   // 창을 닫을 때 쓰던 것을 보낸다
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
