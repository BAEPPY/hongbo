'use strict';
/**
 * AI API 키를 Windows 의 보호 저장소(Electron safeStorage)로 암호화해 설정 파일에 둡니다.
 *   providers.<회사>.apiKeyEnc   암호화한 키 (base64). 이 PC 의 이 Windows 계정에서만 풀립니다.
 * 프로그램을 켤 때 풀어서 환경 변수에 실어 두면, 글 엔진은 지금처럼 환경 변수에서 키를 읽습니다.
 * 암호화를 쓸 수 없는 환경에서는 예전처럼 평문(providers.<회사>.apiKey)으로 저장합니다.
 */
const fs = require('fs');
const config = require('../lib/config');
const providers = require('../lib/engine/providers');

function createKeys(safeStorage) {
  const canEncrypt = async () => { try { return !!(safeStorage && await safeStorage.isAsyncEncryptionAvailable()); } catch (e) { return false; } };
  const readRaw = () => { try { const r = JSON.parse(fs.readFileSync(config.file(), 'utf8')); return r && typeof r === 'object' && !Array.isArray(r) ? r : {}; } catch (e) { return {}; } };
  const writeRaw = raw => { fs.mkdirSync(config.home(), { recursive: true }); fs.writeFileSync(config.file(), JSON.stringify(raw, null, 2) + '\n', 'utf8'); };

  const loaded = new Set();                                   // 이 프로그램이 환경 변수에 실어 둔 회사들

  return {
    /** 그 회사의 키가 (사용자의 환경 변수가 아니라) 저장해 둔 것에서 온 것인지 */
    isFromStore(providerId) { return loaded.has(providerId); },
    async save(providerId, key) {
      if (!providers.isKnown(providerId)) throw new Error('모르는 AI 회사입니다: ' + providerId);
      const value = String(key || '').trim();
      if (!value) throw new Error('키가 비어 있습니다.');
      const enc = (await canEncrypt()) ? (await safeStorage.encryptStringAsync(value)).toString('base64') : null;
      const raw = readRaw();
      raw.providers = raw.providers || {};
      const entry = Object.assign({}, raw.providers[providerId]);
      if (enc) { entry.apiKeyEnc = enc; delete entry.apiKey; }
      else { entry.apiKey = value; delete entry.apiKeyEnc; }
      raw.providers[providerId] = entry;
      writeRaw(raw);
      process.env[providers.get(providerId).envKeys[0]] = value;     // 방금 저장한 키를 바로 쓴다(다시 켜지 않아도)
      loaded.add(providerId);
    },
    has(providerId) {
      const e = (readRaw().providers || {})[providerId] || {};
      return !!(e.apiKeyEnc || e.apiKey);
    },
    /** 저장된 키를 풀어 환경 변수에 싣는다. 이미 환경 변수에 값이 있으면 건드리지 않는다. */
    async loadIntoEnv() {
      if (!(await canEncrypt())) return;
      const all = readRaw().providers || {};
      for (const p of providers.PROVIDERS) {
        const enc = all[p.id] && all[p.id].apiKeyEnc;
        if (!enc || (!loaded.has(p.id) && p.envKeys.some(e => !!process.env[e]))) continue;   // 사용자가 직접 준 환경 변수는 건드리지 않는다
        try {
          const r = await safeStorage.decryptStringAsync(Buffer.from(enc, 'base64'));
          process.env[p.envKeys[0]] = r.result;
          loaded.add(p.id);
          if (r.shouldReEncrypt) {                              // 저장소의 열쇠가 바뀌었으면 새 열쇠로 다시 암호화해 둔다
            const raw = readRaw();
            raw.providers[p.id].apiKeyEnc = (await safeStorage.encryptStringAsync(r.result)).toString('base64');
            writeRaw(raw);
          }
        } catch (e) { /* 다른 PC 에서 가져온 설정 등: 풀 수 없으면 키가 없는 것으로 */ }
      }
    }
  };
}

module.exports = { createKeys };
