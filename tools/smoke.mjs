import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', 'corpus');
const load = f => fs.readFileSync(`${ROOT}/${f}`, 'utf8').trim().split('\n').map(JSON.parse);
const entries = load('entries.jsonl');
const cards = load('cards.jsonl');
const canon = load('canon.jsonl');
const links = load('links.jsonl');

const grams = s => { const t = s.replace(/[\s，。？、！：；「」（）]/g, ''); const g = []; for (let i = 0; i < t.length - 1; i++) g.push(t.slice(i, i + 2)); return g; };
function score(q, doc) { const qg = new Set(grams(q)); const dg = grams(doc); let s = 0; for (const g of dg) if (qg.has(g)) s++; return s; }

const queries = ['虎先锋二阶段怎么打', '黄眉和弥勒什么关系', '马天霸这个人物是谁'];
for (const q of queries) {
  console.log(`\n问：${q}`);
  const ranked = entries.map(e => ({ e, s: score(q, e.title + e.title + e.poem + e.bio) }))
    .sort((a, b) => b.s - a.s).slice(0, 3);
  for (const { e, s } of ranked) {
    const l = links.find(x => x.title === e.title);
    console.log(`   案卷 ${String(s).padStart(3)} 分　${e.category}·第${e.chapterNo}回·${e.title}　原著回目：${l.canonChapters.join('、') || '无'}`);
  }
  const card = cards.map(c => ({ c, s: score(q, c.title) })).sort((a, b) => b.s - a.s)[0];
  if (card && card.s > 0) console.log(`   数值卡　　　 ${card.c.title}　生命 ${card.c.hp}　耐性 ${JSON.stringify(card.c.resist)}`);
}

// 原著检索
const q2 = '黄眉';
const ch = canon.map(c => ({ c, s: score(q2, c.text) })).sort((a, b) => b.s - a.s).slice(0, 2);
console.log(`\n原著里「${q2}」集中在：`);
for (const { c, s } of ch) console.log(`   第${c.no}回 ${c.title}（${s} 处命中）`);
