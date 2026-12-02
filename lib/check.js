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

const pathOf = url => { try { return new URL(url).pathname; } catch (e) { return ''; } };

function createCheck(cfg, deps = {}) {
  const launch = deps.launch || browser.launch;
  let session = null;
  const st = { browser: { launched: false, channel: null, version: null, error: null }, boards: { news: null, notice: null }, certSeen: false, sawLoggedOut: false, errors: [] };
  const alive = () => session && !session.closed;

  async function look() {
    const frames = await session.frames();
    const tops = frames.filter(f => f.top);
    const states = tops.map(f => browser.loginState(f.html));
    const loginState = states.includes('in') ? 'in' : states.includes('out') ? 'out' : 'unknown';
    if (loginState === 'out') st.sawLoggedOut = true;
    if (browser.detectCertDialog(frames.map(f => f.html))) st.certSeen = true;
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
      const withForm = tops.map(f => browser.findWriteForm(f.html)).filter(w => w.found);
      const logout = tops.map(f => browser.detectAutoLogout(f.html));
      const check = {
        capturedAt: new Date().toISOString(),
        listUrlPath: pathOf(ss.listUrl(board)),
        loginState,
        nameShown: tops.some(f => browser.nameShown(f.html)),
        autoLogout: { timerShown: logout.some(x => x.timerShown), extendButton: logout.some(x => x.extendButton) },
        certDialogSeen: st.sawLoggedOut ? st.certSeen : (st.certSeen ? true : null),   // 로그인하는 것을 보지 못했으면 모름
        editor: browser.detectEditor(frames.map(f => f.html)),
        writeForm: withForm[withForm.length - 1] || { found: false, titleInput: null, fileInputs: 0, submitTexts: [] },
        frames: frames.filter(f => f.url && !/^about:|^chrome/.test(f.url)).slice(0, 8).map(f => ({ urlPath: pathOf(f.url), outline: diag.outlineHtml(f.html) }))
      };
      st.boards[boardKey] = check;
      return check;
    },

    /** 진단 보고서 글. collect 는 수집 결과 요약({ newsList, noticeList, noticeBody, newsBody }). */
    report(collect) {
      return diag.buildReport({
        app: { version: require('../package.json').version },
        os: { platform: os.platform(), release: os.release() },
        generatedAt: new Date().toISOString(),
        browser: st.browser,
        collect: collect || {},
        boards: st.boards,
        errors: st.errors,
        secrets: [cfg.login && cfg.login.portalId, cfg.login && cfg.login.certUser, cfg.login && cfg.login.expectName]
      });
    },

    async stop() {
      if (session) { await session.close(); session = null; }
    }
  };
}

module.exports = { createCheck };
