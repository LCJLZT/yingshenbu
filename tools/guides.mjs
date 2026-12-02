/**
 * 抓 BWIKI 条目页里的“打法向”文字，补战册库。
 * 取 特殊机制 / 招式 / 注意事项 / 打法攻略 四类小节，存成 guides.jsonl。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const OUT = path.join(ROOT, 'corpus');
const H = { 'user-agent': 'dsh-research/1.0 (study)' };

async function get(u, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(u, { headers: H }); if (!r.ok) throw new Error(r.status); return await r.text(); }
    catch (e) { last = e; await new Promise(r => setTimeout(r, 500 * (i + 1))); }
  }
  throw last;
}
const strip = h => h.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ')
  .replace(/<[^>]+>/g, '\n').replace(/&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
  .split('\n').map(s => s.trim()).filter(Boolean).join('\n');

const WANT = ['特殊机制', '招式', '注意事项', '打法攻略', '招式拆解'];
const ALL = new Set(['背景', '四灾耐性', '击败奖励', '相关链接', '特殊机制', '招式', '注意事项', '杂谈', '参考',
  '招式拆解', '打法攻略', '目录', '掉落', '属性', '出现位置', '任务', '成就', '画廊', '注释', '台词', '机制', '地图']);

const entries = fs.readFileSync(path.join(OUT, 'entries.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
const targets = entries.filter(e => ['妖王', '头目'].includes(e.category));
console.log('[guides] 目标', targets.length, '条');

const PAGE_OVERRIDE = { 虎先锋父亲: '虎先锋' };
const guides = [];
const fail = [];

for (let i = 0; i < targets.length; i += 4) {
  const batch = targets.slice(i, i + 4);
  const got = await Promise.all(batch.map(async e => {
    const page = PAGE_OVERRIDE[e.title] || e.title;
    const url = 'https://wiki.biligame.com/wukong/' + encodeURIComponent(page);
    try {
      const html = await get(url);
      const body = html.match(/<div[^>]*class="[^"]*mw-parser-output[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<div[^>]*class="[^"]*printfooter/);
      const txt = strip(body ? body[1] : html);
      const L = txt.split('\n');
      const sec = {};
      for (let k = 0; k < L.length; k++) {
        if (!WANT.includes(L[k])) continue;
        const buf = [];
        for (let j = k + 1; j < L.length; j++) {
          if (ALL.has(L[j])) break;
          buf.push(L[j]);
          if (buf.join('').length > 1500) break;
        }
        const t = buf.join(' ').replace(/\s+/g, ' ').trim();
        if (t.length > 20) sec[L[k]] = t.slice(0, 1200);
      }
      if (!Object.keys(sec).length) return null;
      return { title: e.title, category: e.category, chapterNo: e.chapterNo, chapter: e.chapter, sections: sec, url };
    } catch (err) { fail.push(`${e.title}: ${err.message}`); return null; }
  }));
  guides.push(...got.filter(Boolean));
  await new Promise(r => setTimeout(r, 200));
}

fs.writeFileSync(path.join(OUT, 'guides.jsonl'), guides.map(g => JSON.stringify(g)).join('\n') + '\n', 'utf8');
const withSec = {};
for (const g of guides) for (const k of Object.keys(g.sections)) withSec[k] = (withSec[k] || 0) + 1;
console.log(`[guides] 有成段文字的 ${guides.length}/${targets.length}，失败 ${fail.length}`);
if (fail.length) console.log('  失败：', fail.slice(0, 5).join(' | '));
console.log('[guides] 各小节覆盖：', JSON.stringify(withSec));
console.log('[guides] 样例：', JSON.stringify(guides.find(g => g.title === '虎先锋') || guides[0], null, 1).slice(0, 700));
