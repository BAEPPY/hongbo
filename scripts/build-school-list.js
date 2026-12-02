'use strict';
/**
 * 제주 학교 목록(data/schools.json)을 만든다: npm run schools
 * 학교 홈페이지 사이트의 "제주학교찾기"를 학교급별로 50건씩 읽습니다(요청 15회 안팎, 사이 1.5초).
 */
const fs = require('fs');
const path = require('path');
const dir = require('../lib/directory');

(async () => {
  const schools = await dir.fetchAll();
  if (schools.length < 100) throw new Error('학교 목록이 너무 적습니다(' + schools.length + '건). 사이트 구조가 바뀌었는지 확인하세요.');
  const file = dir.bundledFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ fetchedAt: new Date().toISOString(), schools }, null, 1) + '\n', 'utf8');
  const by = {};
  for (const s of schools) by[s.level] = (by[s.level] || 0) + 1;
  console.log(`학교 ${schools.length}곳 → ${path.relative(process.cwd(), file)}`);
  console.log(Object.entries(by).map(([k, v]) => `${k} ${v}`).join(' · '));
})().catch(e => { console.error(e.message); process.exit(1); });
