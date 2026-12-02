'use strict';
/**
 * 수집 주기: 프로그램을 켤 때 한 번, 켜 둔 동안 everyHours 시간마다.
 * 도는 중에 또 부르면 새로 돌리지 않고 돌고 있는 것을 돌려줍니다(겹쳐 돌지 않음).
 */
function createScheduler({ everyHours, run, setTimer = setInterval, clearTimer = clearInterval }) {
  let timer = null;
  let current = null;
  const api = {
    running: false,
    runNow() {
      if (current) return current;
      api.running = true;
      current = (async () => run())().finally(() => { current = null; api.running = false; });
      return current;
    },
    start() {
      if (timer != null) return;
      api.runNow().catch(() => {});
      timer = setTimer(() => { api.runNow().catch(() => {}); }, Math.max(1, Number(everyHours) || 6) * 3600000);
      if (timer && typeof timer.unref === 'function') timer.unref();
    },
    stop() {
      if (timer != null) clearTimer(timer);
      timer = null;
    }
  };
  return api;
}

module.exports = { createScheduler };
