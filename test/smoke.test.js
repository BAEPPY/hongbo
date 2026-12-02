'use strict';
/**
 * 연기 시험: 프로그램(Electron)을 실제로 띄워 화면·통로·부품이 통하는지 보고, 실패하면 실패로 끝나는지 확인한다.
 * Electron 이 없거나(내려받지 못한 환경) 화면이 없는 리눅스에서는 건너뛴다.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

let electron = null;
try { electron = require('electron'); } catch (e) { /* 없음 */ }
const xvfb = process.platform === 'linux' && !process.env.DISPLAY ? ['/usr/bin/xvfb-run', '-a'] : [];
const usable = typeof electron === 'string' && fs.existsSync(electron) && (xvfb.length === 0 || fs.existsSync(xvfb[0]));
const skip = !usable && 'Electron 을 띄울 수 없는 환경';

function smoke(env) {
  const home = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hongbo-smoke-')), 'home');
  const cmd = xvfb.length ? xvfb[0] : electron;
  const args = [...xvfb.slice(1), ...(xvfb.length ? [electron] : []), path.join(__dirname, '..'), '--smoke', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])];
  return spawnSync(cmd, args, { env: Object.assign({}, process.env, { HONGBO_HOME: home }, env || {}), encoding: 'utf8', timeout: 90000 });
}

test('프로그램이 뜨고, 화면·학교 목록·사진 처리·브라우저 조종 부품이 불린다', { skip }, () => {
  const r = smoke();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  if (process.platform !== 'win32') assert.match(r.stdout, /SMOKE OK ui=\d+\.\d+\.\d+ schools=\d+ sharp=ok browser=ok/);   // Windows 의 창 프로그램은 표준 출력이 없을 수 있어 종료 코드로만 본다
});

test('부품 하나가 실패하면 실패로 끝난다 (설치 파일 점검이 거짓으로 통과하지 않게)', { skip }, () => {
  const r = smoke({ HONGBO_SMOKE_FAIL: '1' });
  assert.equal(r.status, 1, r.stdout + r.stderr);
});
