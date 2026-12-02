#!/usr/bin/env node
/**
 * 影神簿 · 检索层命令行
 *
 *   node tools/ask.mjs                   交互模式
 *   node tools/ask.mjs "虎先锋怎么打"      单次提问
 *   node tools/ask.mjs "黄眉" -k 5        看前 5 条
 *
 * 只做检索，不生成回答。要生成用 chat.mjs。
 */
import path from 'node:path';
import readline from 'node:readline';
import { readCorpus, buildIndex, fmtTrunc } from './lib.mjs';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const CORPUS = path.resolve(HERE, '..', 'corpus');
const corpus = readCorpus(CORPUS);
const { entries, canon, cards } = corpus;
const idx = buildIndex(corpus);
const line = (s = '') => process.stdout.write(s + '\n');

function ask(query, k) {
  line('');
  line(`问：${query}`);
  const ranked = idx.search(query, k).filter(x => x.s > 0.9);
  if (!ranked.length) {
    line('  案卷里没有对得上的条目。可能是名字记岔了，或者游戏里本来就没这东西。');
    return;
  }
  for (const [n, { e, s }] of ranked.entries()) {
    const l = idx.linkOf.get(e.title) || {};
    const card = idx.cardOf.get(e.title);
    const g = idx.guideOf.get(e.title);
    line('');
    line(`  ── ${e.category} · 第 ${e.chapterNo} 回 ${e.chapter} · ${e.title}　[${s.toFixed(1)}]`);
    line(`  ${fmtTrunc(e.poem.replace(/\n/g, ' / '), 60)}`);
    line(`  ${fmtTrunc(e.bio.replace(/\n/g, ''), 110)}`);

    // 战册：问“怎么打”时这才是答案，别只给来历
    if (g) {
      const keys = Object.keys(g.body || {});
      const refs = Object.keys(g.refs || {});
      if (g.aliasedPage) {
        line(`  打法：BWIKI 没有独立词条，这页借的是「${g.aliasedPage}」，打法看那一条`);
      } else if (keys.length) {
        if (n === 0) {
          line('  打法：');
          for (const k of keys) line(`    ${k}｜${fmtTrunc(g.body[k], 230)}`);
        } else {
          line(`  打法：有（${keys.join('、')}），想看就把「${e.title}」单独问一遍`);
        }
      }
      if (refs.length && n === 0) line(`  视频：${refs.join('、')}（条目页里有链接）`);
    }

    const chs = (l.canonChapters || []).filter(n2 => (l.canonHits?.[n2] || 0) >= 2);
    line(`  原著：${chs.length ? chs.map(n2 => `第 ${n2} 回`).join('、') : '无对应（游戏原创或称呼不同）'}`);
    if (l.note) line(`  注意：${l.note}`);
    if (card) {
      const r = card.resist ? `　雷${card.resist.雷} 冰${card.resist.冰} 毒${card.resist.毒} 火${card.resist.火}` : '';
      line(`  数值：生命 ${card.hp ?? '—'}${r}　道行 ${card.reward?.道行 ?? '—'}　灵蕴 ${card.reward?.灵蕴 ?? '—'}${card.ambiguous ? '　（页面归属存疑，未采信）' : ''}`);
    }
  }
  const cs = idx.canonSearch(query);
  if (cs.length) {
    line('');
    line('  《西游记》原文里：');
    for (const { c, n } of cs) line(`    第 ${c.no} 回 ${c.title}（${n} 处）`);
  }
}

const argv = process.argv.slice(2);
const qi = argv.indexOf('-k');
const k = qi >= 0 ? Math.max(1, parseInt(argv[qi + 1], 10) || 3) : 3;
const query = argv.filter((a, i) => a !== '-k' && !(qi >= 0 && i === qi + 1)).join(' ').trim();

line(`影神簿检索层　案卷 ${entries.length} 条 / 原著 ${canon.length} 回 / 数值卡 ${cards.length} 张　（无大模型，只做检索）`);

if (query) {
  ask(query, k);
  line('');
} else {
  line('直接输入问题，回车提问；空行或 Ctrl+C 退出。');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: '> ' });
  rl.prompt();
  rl.on('line', t => {
    const q = t.trim();
    if (!q) return rl.close();
    ask(q, k);
    line('');
    rl.prompt();
  });
  rl.on('close', () => { line(''); process.exit(0); });
}
