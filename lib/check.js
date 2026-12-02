'use strict';
/**
 * 점검: 학교 PC 에서만 알 수 있는 것을 적어 오는 절차.
 *
 *   1. 프로그램이 크롬을 띄워 게시판 목록으로 갑니다.
 *   2. 사용자가 평소처럼 직접 로그인하고 [글쓰기]를 눌러 글쓰기 화면까지 갑니다.
 *   3. 프로그램은 그때 열려 있는 화면의 구조만 적습니다(진단 보고서).
 *
 * 점검은 주소로 가는 것과 읽는 것만 합니다. 누르거나, 입력하거나, 등록하지 않습니다.
 */
const os = require('os');
const config = require('./config');
const browser = require('./browser');
const diag = require('./diag');
const ss = require('./schoolsite');

const { siteBase } = require('./http');

const pathOf = url => { try { return new URL(url).pathname.split(';')[0]; } catch (e) { return ''; } };
const sameSite = url => { try { return new URL(url).origin === new URL(siteBase()).origin; } catch (e) { return false; } };

function createCheck(cfg, deps = {}) {
  const launch = deps.launch || browser.launch;
  let session = null;
  const st = { browser: { launched: false, channel: null, version: null, error: null }, boards: { news: null, notice: null }, login: { page: null, certDialog: null }, certSeen: false, sawLoggedOut: false, errors: [] };
  const alive = () => session && !session.closed;

  /** 열려 있는 화면을 읽는다. 학교 홈페이지의 화면만 본다(사용자가 같은 창에서 다른 사이트를 열어 두었을 수 있다). */
  async function look() {
    const all = await session.frames();
    const frames = all.filter(f => sameSite(f.url));
    const tops = frames.filter(f => f.top);
    const states = tops.map(f => browser.loginState(f.html));
    const loginState = states.includes('in') ? 'in' : states.includes('out') ? 'out' : 'unknown';
    if (loginState === 'out') st.sawLoggedOut = true;
    // 로그인 화면과 인증서 창은 보일 때 구조를 적어 둔다(정해 둔 낱말만 글자로 적는다). 인증서 창은 다른 주소의 프레임일 수도 있다.
    for (const f of tops) if (browser.isLoginPage(f.url, f.html)) st.login.page = { urlPath: pathOf(f.url), outline: diag.outlineHtml(f.html, { strict: true }) };
    for (const f of all) {
      if (!browser.detectCertDialog([f.html])) continue;
      st.certSeen = true;
      st.login.certDialog = { urlPath: sameSite(f.url) ? pathOf(f.url) : '(다른 주소의 프레임)', outline: diag.outlineHtml(f.html, { strict: true }) };
    }
    return { frames, tops, loginState };
  }

  return {
    /** 브라우저가 없으면 띄우고 그 게시판 목록으로 간다. 실패해도 던지지 않는다. */
    async start(boardKey) {
      try {
        const board = config.ownBoard(cfg, boardKey);
        if (!alive()) {
          session = await launch({});
          st.browser = { launched: true, channel: session.channel, version: session.version, error: null };
        }
        await session.goto(ss.listUrl(board));
        return { ok: true };
      } catch (e) {
        if (!alive()) st.browser = { launched: false, channel: null, version: null, error: e.message };
        else st.errors.push('목록으로 가지 못함: ' + e.message);
        return { ok: false, error: e.message };
      }
    },

    /** 화면이 2초마다 부른다. 로그인됐는지, 인증서 창이 화면 안에서 보였는지. */
    async poll() {
      if (!alive()) return { loginState: 'unknown', certDialogSeen: st.certSeen };
      try {
        const { loginState } = await look();
        return { loginState, certDialogSeen: st.certSeen };
      } catch (e) { return { loginState: 'unknown', certDialogSeen: st.certSeen }; }
    },

    /** 지금 열려 있는 화면들의 구조를 적는다. */
    async capture(boardKey) {
      const board = config.ownBoard(cfg, boardKey);
      if (!alive()) throw new Error('크롬 창이 열려 있지 않습니다. [점검 시작]을 다시 눌러 주세요.');
      const { frames, tops, loginState } = await look();
      const formTop = tops.filter(f => browser.findWriteForm(f.html).found).pop();
      const logout = tops.map(f => browser.detectAutoLogout(f.html));
      const area = tops.map(f => browser.loginAreaHtml(f.html)).filter(Boolean).pop();
      const outlines = frames.filter(f => f.url && !/^about:|^chrome/.test(f.url)).slice(0, 8).map(f => ({ urlPath: pathOf(f.url), outline: diag.outlineHtml(f.html) }));
      // 글쓰기 폼은 맨 앞에 따로 적는다(메뉴가 큰 화면에서는 전체 구조가 폼에 닿기 전에 잘린다)
      if (formTop) outlines.unshift({ urlPath: pathOf(formTop.url) + ' (글쓰기 폼)', outline: diag.outlineHtml(browser.writeFormHtml(formTop.html)) });
      const check = {
        capturedAt: new Date().toISOString(),
        listUrlPath: pathOf(ss.listUrl(board)),
        loginState,
        nameShown: tops.some(f => browser.nameShown(f.html)),
        loginArea: area ? diag.outlineHtml(area, { strict: true }) : '',
        autoLogout: { timerShown: logout.some(x => x.timerShown), extendButton: logout.some(x => x.extendButton) },
        certDialogSeen: st.sawLoggedOut ? st.certSeen : (st.certSeen ? true : null),   // 로그인하는 것을 보지 못했으면 모름
        editor: browser.detectEditor(frames.map(f => f.html)),
        writeForm: formTop ? browser.findWriteForm(formTop.html) : { found: false, titleInput: null, fileInputs: 0, submitTexts: [] },
        frames: outlines
      };
      st.boards[boardKey] = check;
      return check;
    },

    /** 진단 보고서 글. collect 는 수집 결과 요약({ newsList, noticeList, noticeBody, newsBody }). */
    report(collect) {
      const login = config.load().login || {};                // 점검을 시작한 뒤에 적은 아이디·이름도 가린다
      return diag.buildReport({
        app: { version: require('../package.json').version },
        os: { platform: os.platform(), release: os.release() },
        generatedAt: new Date().toISOString(),
        browser: st.browser,
        collect: collect || {},
        login: st.login,
        boards: st.boards,
        errors: st.errors,
        secrets: [login.portalId, login.certUser, login.expectName, cfg.login && cfg.login.portalId, cfg.login && cfg.login.certUser, cfg.login && cfg.login.expectName]
      });
    },

    async stop() {
      if (session) { await session.close(); session = null; }
    }
  };
}

module.exports = { createCheck };
