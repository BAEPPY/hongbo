'use strict';
/**
 * 사진 준비: 원본은 그대로 두고 upload/ 폴더에 게시용 사본을 만듭니다.
 *   - 긴 쪽 1600px 로 줄이고 JPEG 로 저장 (교육청 게시판 원본은 3~6MB 라 그대로 올려도 되지만, 위치 정보를 지우기 위해 다시 저장합니다)
 *   - EXIF(촬영 위치·기기 정보) 제거, 회전 정보는 반영
 *   - API 키가 있으면 사진마다 얼굴 크게 나옴/흐림/활동 드러남을 판정해 점수를 매기고 상위 N장을 추천합니다
 */
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const folders = require('./folders');
const vision = require('./vision');

sharp.cache({ files: 0 });   // 읽은 파일을 붙잡고 있지 않게 (Windows 에서 사진을 지우거나 다시 만들 때 "사용 중" 오류를 피한다)
const MAX_PHOTOS = 99;   // 게시용 사본 이름이 01.jpg ~ 99.jpg

function score(a) {
  if (!a) return 0;
  return (a.showsActivity ? 3 : 0) + (a.blurry ? 0 : 2) + (a.facesCloseup ? 0 : 4) + Math.min(a.people || 0, 10) / 10;
}

/**
 * @param {string} dir 활동 폴더
 * @param {object} cfg 설정
 * @param {{rank?:boolean, max?:number, limit?:number, provider?:string, apiKey?:string, model?:string, baseURL?:string, onProgress?:Function}} opts
 * 읽을 수 없는 사진(깨진 파일)과 한도(99장)를 넘는 사진은 빼고 결과의 skipped 에 적는다. 번호는 쓸 수 있는 사진끼리 01 부터 매긴다.
 */
async function prepare(dir, cfg, opts = {}) {
  const files = folders.listPhotoFiles(dir);
  if (!files.length) throw new Error('사진이 없습니다: ' + dir + ' (jpg·png 파일을 폴더에 넣어 주세요)');
  const outDir = path.join(dir, 'upload');
  fs.mkdirSync(outDir, { recursive: true });
  for (const old of fs.readdirSync(outDir)) if (/^\d{2}\.jpg$/.test(old)) fs.unlinkSync(path.join(outDir, old));

  const maxSide = (cfg.photos && cfg.photos.maxSide) || 1600;
  const max = opts.max || (cfg.photos && cfg.photos.max) || 4;
  const limit = Math.min(opts.limit || MAX_PHOTOS, MAX_PHOTOS);
  const photos = [], skipped = [];
  for (let i = 0; i < files.length; i++) {
    const src = files[i];
    if (photos.length >= limit) { skipped.push({ name: path.basename(src), reason: 'limit' }); continue; }
    const index = photos.length + 1;
    const out = path.join(outDir, String(index).padStart(2, '0') + '.jpg');
    let info;
    try {
      info = await sharp(src).rotate()                                // EXIF 회전 반영
        .resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 85, mozjpeg: true }).toFile(out);            // 메타데이터(위치 정보)는 기본적으로 제거됨
    } catch (e) {                                                     // 깨진 파일, 복사하다 만 파일
      try { fs.unlinkSync(out); } catch (e2) { /* 만들어지지 않았으면 무시 */ }
      skipped.push({ name: path.basename(src), reason: 'unreadable' });
      continue;
    }
    const entry = { index, src, out, width: info.width, height: info.height, bytes: info.size, analysis: null, score: 0 };
    if (opts.rank && opts.apiKey) {
      try {
        const small = await sharp(out).resize({ width: 800, height: 800, fit: 'inside' }).jpeg({ quality: 80 }).toBuffer();
        entry.analysis = await vision.analyzeImage({ provider: opts.provider, apiKey: opts.apiKey, model: opts.model, image: small, baseURL: opts.baseURL });
        entry.score = score(entry.analysis);
      } catch (e) {
        entry.analysisError = e.message;
      }
    }
    photos.push(entry);
    if (opts.onProgress) opts.onProgress(entry, files.length);
  }
  // 추천: 판정이 있으면 점수순(동점이면 원래 순서), 없으면 파일 이름 순서대로 앞에서 N장
  const ranked = photos.slice().sort((a, b) => b.score - a.score || a.index - b.index);
  const picked = (opts.rank && photos.some(p => p.analysis) ? ranked : photos).slice(0, max);
  for (const p of photos) p.recommended = picked.includes(p);
  const result = {
    preparedAt: new Date().toISOString(),
    ranked: !!(opts.rank && photos.some(p => p.analysis)),
    max, maxSide,
    sources: files.map(f => path.basename(f)),                        // 준비할 때 폴더에 있던 사진 전부 (뺀 것 포함)
    skipped,
    photos: photos.map(p => Object.assign({}, p, { out: p.out, srcName: path.basename(p.src) })),
    picked: picked.sort((a, b) => a.index - b.index).map(p => p.out)
  };
  folders.setState(dir, 'photos', result);
  return result;
}

module.exports = { prepare, score, MAX_PHOTOS };
