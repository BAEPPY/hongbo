'use strict';
/**
 * PC 에 설치된 크롬(없으면 엣지)을 프로그램 전용 프로필로 띄우고, 열려 있는 화면을 읽습니다.
 * 브라우저를 내려받지 않습니다. 평소 쓰는 크롬과 프로필이 달라 즐겨찾기·로그인 정보가 섞이지 않습니다.
 *
 * 이 파일에는 화면의 글자를 "읽는" 함수만 있습니다. 누르거나 입력하는 기능은 게시 단계에서 따로 만듭니다.
 * 어떤 경우에도 인증서 암호 칸의 값을 읽거나 그 칸에 글자를 넣지 않습니다.
 */
const path = require('path');
const cheerio = require('cheerio');
const config = require('./config');

const squash = s => String(s || '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
const BUTTON_WORDS = /^(글쓰기|쓰기|등록|저장|임시저장|확인|취소|목록|수정|삭제|파일선택|찾아보기|파일 ?추가)$/;

function profileDir() { return path.join(config.home(), 'browser'); }

/**
 * 브라우저 띄우기.
 * @param {{executablePath?:string, channels?:string[], headless?:boolean, profileDir?:string}} o
 */
async function launch(o = {}) {
  const { chromium } = require('playwright-core');
  const exe = o.executablePath || process.env.HONGBO_BROWSER_PATH;
  const tries = exe ? [{ executablePath: exe }] : (o.channels || ['chrome', 'msedge']).map(channel => ({ channel }));
  const errors = [];
  for (const t of tries) {
    try {
      const context = await chromium.launchPersistentContext(o.profileDir || profileDir(),
        Object.assign({ headless: !!o.headless, viewport: null, ignoreDefaultArgs: ['--enable-automation'] }, t));
      return await wrap(context, t.channel || 'custom');
    } catch (e) {
      // 시도한 것마다 이유를 남긴다(무엇이 막았는지 알아야 고칠 수 있다). 여러 줄이면 앞의 세 줄만.
      const why = String((e && e.message) || e || '알 수 없는 오류').split('\n').map(x => x.trim()).filter(Boolean).slice(0, 3).join(' / ');
      errors.push(`${t.channel || '지정한 브라우저'}: ${why}`);
    }
  }
  throw new Error('크롬을 띄우지 못했습니다: ' + errors.join(' | '));
}

async function wrap(context, channel) {
  const first = context.pages()[0] || await context.newPage();
  let version = '';
  try { version = ((/(?:Chrome|Edg)\/([\d.]+)/.exec(await first.evaluate(() => navigator.userAgent)) || [])[1]) || ''; } catch (e) { /* 버전을 몰라도 계속 */ }
  // 사이트가 띄우는 확인 창(alert·confirm)은 사용자가 직접 누른다. 듣는 쪽이 없으면 자동으로 "취소"가 눌려 버린다.
  context.on('dialog', () => {});
  const closeHandlers = [];
  const session = {
    channel, version, context, closed: false,
    /** 첫 번째 탭을 그 주소로 보낸다 */
    async goto(url) {
      const page = context.pages()[0] || await context.newPage();
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    },
    /** 열려 있는 모든 탭의 모든 프레임의 HTML. 읽다 실패한 프레임은 건너뛴다. */
    async frames() {
      const out = [];
      for (const page of context.pages()) {
        for (const frame of page.frames()) {
          try { out.push({ url: frame.url(), top: frame.parentFrame() === null, html: await frame.content() }); } catch (e) { /* 이동 중인 프레임 */ }
        }
      }
      return out;
    },
    onClose(cb) { closeHandlers.push(cb); },
    async close() { if (!session.closed) { try { await context.close(); } catch (e) { /* 이미 닫힘 */ } } }
  };
  context.on('close', () => { session.closed = true; for (const cb of closeHandlers) { try { cb(); } catch (e) { /* 무시 */ } } });
  return session;
}

/* ── 화면 판별 (순수 함수) ─────────────────────────────────────────────── */

/** 로그인되어 있는지: 로그아웃 링크·버튼이 있으면 'in', 로그인 링크만 있으면 'out' */
function loginState(html) {
  const $ = cheerio.load(html || '');
  const texts = $('a, button, input[type=button], input[type=submit]').map((i, e) => squash($(e).text() || $(e).attr('value'))).get();
  if (texts.includes('로그아웃')) return 'in';
  if (texts.includes('로그인') || $('a[href*="totalLogin("]').length) return 'out';
  return 'unknown';
}

/** 로그아웃 링크 옆에 "○○님" 같은 글자가 나오는지 (글자 자체는 돌려주지 않는다) */
function nameShown(html) {
  const $ = cheerio.load(html || '');
  let shown = false;
  $('a, button').each((i, e) => {
    if (squash($(e).text()) !== '로그아웃') return;
    if (/[가-힣A-Za-z0-9]{2,}님/.test(squash($(e).parent().text()))) shown = true;    // 요소 사이에 빈칸이 없어도 잡는다
  });
  return shown;
}

/** 자동 로그아웃까지 남은 시간 표시와 [연장] 버튼이 있는지 */
function detectAutoLogout(html) {
  const $ = cheerio.load(html || '');
  $('script, style').remove();
  const text = squash($('body').text());
  const time = '(\\d+\\s*분(\\s*\\d+\\s*초)?|\\d{1,2}:\\d{2})';
  const timerShown = new RegExp(`(로그아웃|남은 ?시간).{0,60}?${time}|${time}.{0,60}?(로그아웃|남은 ?시간)`).test(text);
  const extendButton = $('a, button, input[type=button]').filter((i, e) => /연장/.test(squash($(e).text() || $(e).attr('value')))).length > 0;
  return { timerShown, extendButton };
}

/** 인증서 창이 웹 화면 안의 요소로 보이는지 */
function detectCertDialog(framesHtml) {
  return (framesHtml || []).some(h => /인증서\s*암호/.test(String(h || '').replace(/<script[\s\S]*?<\/script>/gi, '')));
}

/** 본문 편집기 종류 */
function detectEditor(framesHtml) {
  const all = (framesHtml || []).join('\n');
  if (/NamoSE|crosseditor|namo_/i.test(all)) return { kind: 'namo' };
  if (/se2_|SmartEditor|smarteditor/.test(all)) return { kind: 'smarteditor' };
  if (/cke_|ckeditor/i.test(all)) return { kind: 'ckeditor' };
  if (/<textarea/i.test(all)) return { kind: 'textarea' };
  return { kind: 'unknown' };
}

/** 글쓰기 폼 찾기: 파일 입력란이나 textarea 를 가진 form. 값은 읽지 않고 이름만 돌려준다. */
function findWriteForm(html) {
  const $ = cheerio.load(html || '');
  const form = $('form').filter((i, f) => $(f).find('input[type=file], textarea').length > 0).first();
  if (!form.length) return { found: false, titleInput: null, fileInputs: 0, submitTexts: [] };
  let titleInput = form.find('input[name=nttSj]').attr('name') || null;
  if (!titleInput) {
    form.find('th, label').each((i, e) => {
      if (titleInput || squash($(e).text()) !== '제목') return;
      const forId = $(e).attr('for') || $(e).find('label').attr('for');
      const byFor = forId ? form.find('[id="' + forId.replace(/"/g, '') + '"]').attr('name') : null;
      titleInput = byFor || $(e).closest('tr').find('input[type=text], input:not([type])').first().attr('name') || null;
    });
  }
  const submitTexts = [];
  form.find('a, button, input[type=button], input[type=submit]').each((i, e) => {
    const t = squash($(e).text() || $(e).attr('value'));
    if (BUTTON_WORDS.test(t) && !submitTexts.includes(t)) submitTexts.push(t);
  });
  return { found: true, titleInput, fileInputs: form.find('input[type=file]').length, submitTexts };
}

/** 글쓰기 폼만 떼어 낸 HTML (없으면 '') */
function writeFormHtml(html) {
  const $ = cheerio.load(html || '');
  const form = $('form').filter((i, f) => $(f).find('input[type=file], textarea').length > 0).first();
  return form.length ? $.html(form) : '';
}

/** 로그아웃 링크를 감싼 요소의 HTML (로그인한 사람 이름이 어디에 나오는지 구조를 보려고. 없으면 '') */
function loginAreaHtml(html) {
  const $ = cheerio.load(html || '');
  const link = $('a, button').filter((i, e) => squash($(e).text()) === '로그아웃').first();
  if (!link.length) return '';
  const parent = link.parent();
  return parent.length && parent.get(0).tagName.toLowerCase() !== 'body' ? $.html(parent) : $.html(link);
}

/** 로그인 화면인지 */
function isLoginPage(url, html) {
  let p = '';
  try { p = new URL(url).pathname; } catch (e) { /* 주소가 이상하면 내용으로만 */ }
  return /\/lo\/|login/i.test(p) || /type=["']?password|인증서\s*로그인/i.test(String(html || '').replace(/<script[\s\S]*?<\/script>/gi, ''));
}

module.exports = { profileDir, launch, loginState, nameShown, detectAutoLogout, detectCertDialog, detectEditor, findWriteForm, writeFormHtml, loginAreaHtml, isLoginPage };
