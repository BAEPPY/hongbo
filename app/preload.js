'use strict';
/**
 * 화면과 주 프로세스 사이의 좁은 통로. 화면은 window.hongbo.call(이름, 값) 과 on(이벤트, 함수) 만 쓸 수 있습니다.
 * 화면 쪽에서는 Node 를 쓸 수 없습니다(contextIsolation, sandbox).
 */
const { contextBridge, ipcRenderer } = require('electron');

const listeners = {};
ipcRenderer.on('hongbo:event', (e, event, payload) => {
  const cb = listeners[event];
  if (cb) cb(payload);
});

contextBridge.exposeInMainWorld('hongbo', {
  call: async (name, payload) => {
    const r = await ipcRenderer.invoke('hongbo:call', String(name), payload);
    if (r && r.__error) throw new Error(r.__error);
    return r ? r.value : null;
  },
  on: (event, cb) => { if (typeof cb === 'function') listeners[String(event)] = cb; }
});
