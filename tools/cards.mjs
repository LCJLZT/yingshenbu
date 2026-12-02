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

const entries = fs.readFileSync(path.join(OUT, 'entries.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
const CATS = process.argv.slice(2).length ? process.argv.slice(2) : ['妖王'];
const bosses = entries.filter(e => CATS.includes(e.category));
console.log('[cards] 目标分类=', CATS.join('+'), ' 条目=', bosses.length);

const clean = s => s.replace(/\[\d+\]/g, '').trim();
// 影神图正文标题与 BWIKI 页面名不一致的，在这里指定
const PAGE_OVERRIDE = { 虎先锋父亲: '虎先锋' };
// BWIKI 无独立页面、抓到的页面信息栏属于别的条目 —— 不抓，标存疑，避免串数据
const AMBIGUOUS = {
  虎先锋父亲: 'BWIKI 没有「虎先锋父亲」独立页面；同名页面「虎先锋」的信息栏属妖王条目，若照抓会把妖王数值安到头目身上，故留空。'
};
const cards = [];
const fail = [];

for (let i = 0; i < bosses.length; i += 4) {
  const batch = bosses.slice(i, i + 4);
  const got = await Promise.all(batch.map(async e => {
    if (AMBIGUOUS[e.title]) {
      return {
        title: e.title, pageName: e.title, category: e.category,
        chapterNo: e.chapterNo, chapter: e.chapter, location: null, hp: null,
        resist: null, reward: {}, ambiguous: true, note: AMBIGUOUS[e.title],
        url: 'https://wiki.biligame.com/wukong/' + encodeURIComponent(e.title),
        fetchedAt: new Date().toISOString().slice(0, 10)
      };
    }
    const pageNameForUrl = PAGE_OVERRIDE[e.title] || e.title;
    const url = 'https://wiki.biligame.com/wukong/' + encodeURIComponent(pageNameForUrl);
    try {
      const html = await get(url);
      const body = html.match(/<div[^>]*class="[^"]*mw-parser-output[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<div[^>]*class="[^"]*printfooter/);
      const txt = strip(body ? body[1] : html);
      const L = txt.split('\n');
      const after = key => { const k = L.findIndex(x => x === key); return k >= 0 ? L.slice(k + 1) : []; };

      const name = after('名称')[0] || e.title;
      const cat = after('分类')[0] || '';
      const locLines = [];
      for (const s of after('地点')) { if (/生命|四灾耐性|编辑信息栏|目录/.test(s)) break; locLines.push(s); }
      const hp = (after('生命')[0] || '').match(/\d+/)?.[0] || null;

      let elem = null;
      const idx = L.indexOf('初始值');
      if (idx > 0) {
        const nums = L.slice(idx + 1, idx + 5).map(s => s.match(/^-?\d+(\.\d+)?%?$/)?.[0]).filter(Boolean);
        if (nums.length === 4) elem = { 雷: nums[0], 冰: nums[1], 毒: nums[2], 火: nums[3] };
      }
      const t = txt.replace(/\n/g, '');
      const daoxing = t.match(/道行[：:]\s*(\d+)/)?.[1] || null;
      const lingyun = t.match(/灵蕴[：:]\s*([\d\-–~]+)/)?.[1] || null;
      const zhenwan = t.match(/珍玩[：:]\s*([^\n；;。]{1,12})/)?.[1]?.trim() || null;

      return {
        title: e.title, pageName: clean(name), category: e.category, chapterNo: e.chapterNo, chapter: e.chapter,
        location: locLines.join('/') || null, hp: hp ? +hp : null,
        resist: elem, reward: { 道行: daoxing ? +daoxing : null, 灵蕴: lingyun, 珍玩: zhenwan },
        url, fetchedAt: new Date().toISOString().slice(0, 10)
      };
    } catch (err) { fail.push(`${e.title}: ${err.message}`); return null; }
  }));
  cards.push(...got.filter(Boolean));
  await new Promise(r => setTimeout(r, 250));
}

// 地点 → 回目 交叉校验
const loc2ch = { 黑风山: 1, 黄风岭: 2, 小西天: 3, 盘丝岭: 4, 火焰山: 5, 花果山: 6 };
let agree = 0, disagree = [];
for (const c of cards) {
  const m = Object.keys(loc2ch).find(k => (c.location || '').includes(k));
  c.locationChapter = m ? loc2ch[m] : null;
  if (c.locationChapter && c.locationChapter === c.chapterNo) agree++;
  else if (c.locationChapter && c.locationChapter !== c.chapterNo) disagree.push(`${c.title}: 地点${c.location}→第${c.locationChapter}回 vs 目录第${c.chapterNo}回`);
}
console.log(`[cards] 抓到 ${cards.length} 张，失败 ${fail.length}`);
if (fail.length) console.log('  失败：', fail.join(' | '));
console.log(`[cards] 地点与目录一致 ${agree}/${cards.filter(c => c.locationChapter).length}；不一致：`);
for (const d of disagree) console.log('   ', d);
const noHp = cards.filter(c => !c.hp).map(c => c.title);
console.log('[cards] 缺生命值：', noHp.length ? noHp.join(', ') : '无');

const target = path.join(OUT, 'cards.jsonl');
const prev = fs.existsSync(target) ? fs.readFileSync(target, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
const merged = new Map(prev.map(c => [c.title, c]));
for (const c of cards) merged.set(c.title, c);
const all = [...merged.values()].sort((a, b) => (a.category + a.title).localeCompare(b.category + b.title));
fs.writeFileSync(target, all.map(c => JSON.stringify(c)).join('\n') + '\n', 'utf8');
console.log(`[cards] 本次 ${cards.length} 张，累计 ${all.length} 张（${[...new Set(all.map(c => c.category))].join('/')}）`);

/* ---- 数值卡报告 ---- */
const REP = path.join(ROOT, 'reports');
fs.mkdirSync(REP, { recursive: true });
const lines = ['# 数值卡抓取报告', '', `生成时间：${new Date().toISOString()}`, ''];
for (const cat of [...new Set(all.map(c => c.category))]) {
  const total = entries.filter(e => e.category === cat).length;
  const got = all.filter(c => c.category === cat);
  const noHp = got.filter(c => !c.hp).map(c => c.title);
  const noRes = got.filter(c => !c.resist).map(c => c.title);
  lines.push(`## ${cat}`);
  lines.push('');
  lines.push(`抓取 ${got.length}/${total} 张。`);
  lines.push('');
  lines.push(`- 缺生命值：${noHp.length ? noHp.join('、') : '无'}`);
  lines.push(`- 缺四灾耐性：${noRes.length ? noRes.join('、') : '无'}`);
  lines.push(`- 地点与影神图回目一致：${got.filter(c => c.locationChapter && c.locationChapter === c.chapterNo).length}/${got.filter(c => c.locationChapter).length}`);
  lines.push('');
  lines.push('| 名称 | 回目 | 地点 | 生命 | 雷/冰/毒/火 抗 | 道行 | 灵蕴 |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- |');
  for (const c of got.slice(0, 30)) {
    const r = c.resist ? `${c.resist.雷}/${c.resist.冰}/${c.resist.毒}/${c.resist.火}` : '—';
    lines.push(`| ${c.title} | ${c.chapterNo} | ${c.location || '—'} | ${c.hp ?? '—'} | ${r} | ${c.reward.道行 ?? '—'} | ${c.reward.灵蕴 ?? '—'} |`);
  }
  lines.push('');
}
lines.push('说明：生命、道行、灵蕴均按「一番轮回」计，随轮回与难度变化；抓取日期见各卡 `fetchedAt` 字段。');
lines.push('');
fs.writeFileSync(path.join(REP, 'cards.md'), lines.join('\n'), 'utf8');
console.log('[cards] reports/cards.md 已生成');
console.log('[cards] 样例：', JSON.stringify(cards[0], null, 1));
