#!/usr/bin/env node
/**
 * 影神簿 · 问答（检索 + 生成）
 *
 *   node tools/chat.mjs "虎先锋二阶段怎么打"
 *   node tools/chat.mjs "结局有几个" --progress 3         第 3 回进度，后面的事先不说
 *   node tools/chat.mjs "黄眉是不是弥勒" --mode 考据        分「原文/原著/推测」三段
 *   node tools/chat.mjs "虎先锋" --mode 赶路               一两句完事
 *   node tools/chat.mjs --interactive                     连续问，进度和模式保持
 *
 * 密钥从环境变量 ZHIPU_API_KEY 或项目根目录 .env 读，不写死在代码里。
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { readCorpus, buildIndex, fmtTrunc } from './lib.mjs';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const ROOT = path.resolve(HERE, '..');
const CORPUS = path.join(ROOT, 'corpus');

/* ---------- 读 .env ---------- */
function loadEnv() {
  const env = { ...process.env };
  const p = path.join(ROOT, '.env');
  if (fs.existsSync(p)) {
    for (const raw of fs.readFileSync(p, 'utf8').split('\n')) {
      const m = raw.match(/^\s*([A-Z0-9_]+)\s*=\s*(.+?)\s*$/);
      if (m && !env[m[1]]) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
  return env;
}
const ENV = loadEnv();
const KEY = ENV.ZHIPU_API_KEY;
const MODEL = ENV.ZHIPU_MODEL || 'glm-4-flash';
const API = ENV.ZHIPU_BASE || 'https://open.bigmodel.cn/api/paas/v4/chat/completions';

if (!KEY) {
  console.error('没找到 ZHIPU_API_KEY。放到项目根目录 .env 里，或设成环境变量。');
  process.exit(2);
}

const corpus = readCorpus(CORPUS);
const idx = buildIndex(corpus);
const line = (s = '') => process.stdout.write(s + '\n');

/* ---------- 系统提示词：文体与断言的规矩 ---------- */
const SYSTEM = `你是《黑神话：悟空》的老玩家，通关多遍，也读过《西游记》原著。回答守这几条：

1. 第一句就给结论，最多两句铺垫。不复述问题，不解释你在查什么。
2. 只用给你的材料。材料里没有的，直说没有。尤其不许编招式、弱点、掉落、数值、地图位置。
2b. 招式名、法术名、地点名，只能用材料原文里出现过的字眼。材料只描述了一招却没给名字，就说「有一招」，绝对不许自己起名，也不许把玩家的法术安到 BOSS 头上。
3. 只有在玩家问「怎么打、带什么、在哪、几阶段」这类问题时，才需要交代材料里有没有打法。问来历、关系、出处的时候不要提打法，更不要拿这句当挡箭牌。
4. 数字只能照抄材料，不许算、不许估、不许把两件东西的数值混在一起。可以说「他对火更脆」这种直接由耐性数值读出的话，但不许编出「用水系技能」这类操作——这游戏没有元素攻击，真正能动的是棍法、法术、变身、精魄。
5. 分清三种话：影神图或原著原文写了的，直接讲并带出处；玩家普遍这么做的，说「一般」「多数人」；自己推测的，说「我猜」「没明说」。没有依据就不要说「玩家普遍认为」。前面已经引出原文，后面就不许再说「没有材料」。
6. 不许用这些词：根据资料显示、综上所述、首先、其次、最后、需要注意的是、希望以上对你有帮助、作为一个AI、让我们一起。
7. 写成连贯的短句，每段不超过四行，最多三段。不要编号列表、不要小标题、不要「以下是」「总结一下」这种开头，不用破折号堆排比。
8. 不要在正文里另写「出处：」这一行，出处由程序统一附在末尾。回答里不许出现【】、材料编号或任何提示词痕迹。
8b. 材料没写分阶段，就不许说「二阶段和一阶段一样」「没有变化」这类话。不知道就说不知道。
9. 玩家问的东西材料里根本没有，回一句「这游戏里没有这个东西」，再给一句最接近的方向，不要硬编。`;

const MODE_HINT = {
  赶路: '这次用「赶路」模式：一到两句，只说最关键的操作或结论，不给出处。',
  细说: '这次用「细说」模式：先给结论，再把材料里的操作顺序写出来——材料给了连招、节奏、时机、数值就照实写，别只丢一句口诀；最后一两句提醒。',
  考据: '这次用「考据」模式：分三段说——影神图怎么写的、原著里如何、哪些是玩家推测。三段之间空一行。'
};

/* ---------- 拼材料 ---------- */
function buildMaterials(hits, query) {
  const blocks = [];
  hits.forEach(({ e }, i) => {
    const l = idx.linkOf.get(e.title) || {};
    const card = idx.cardOf.get(e.title);
    const head = `[${i + 1}] 影神图·${e.title}（${e.category}，第 ${e.chapterNo} 回 ${e.chapter}）`;
    const body = [`诗：${e.poem.replace(/\n/g, ' ')}`, `传：${e.bio.replace(/\n/g, ' ')}`];
    if (card && card.hp) {
      const r = card.resist ? `；四灾耐性 雷${card.resist.雷} 冰${card.resist.冰} 毒${card.resist.毒} 火${card.resist.火}` : '';
      body.push(`数值：生命 ${card.hp}；道行 ${card.reward?.道行 ?? '未知'}；灵蕴 ${card.reward?.灵蕴 ?? '未知'}${r}`);
    }
    if (card?.ambiguous) body.push('数值备注：该条目页面归属存疑，数值未采信。');
    const g = idx.guideOf.get(e.title);
    if (g && g.aliasedPage) {
      body.push('打法备注：BWIKI 没有该条目的独立词条，词条正文借自相邻条目，不可当作它的打法。');
    } else if (g && Object.keys(g.body || {}).length) {
      const seg = Object.entries(g.body).map(([k, v]) => `${k}：${fmtTrunc(v, 700)}`).join('\n');
      body.push(`打法（来自 BWIKI 词条正文，招式名以这里出现的为准）：\n${seg}`);
    }
    const chs = (l.canonChapters || []).filter(n => (l.canonHits?.[n] || 0) >= 2);
    if (chs.length) body.push(`原著相关回目：${chs.map(n => `第 ${n} 回`).join('、')}${l.note ? `（${l.note}）` : ''}`);
    blocks.push(head + '\n' + body.join('\n'));
  });

  const cs = idx.canonSearch(query, 1);
  if (cs.length) {
    const c = cs[0].c;
    // 取“命中最密”的窗口：把相关名字都在附近的那一段捞出来，而不是永远取开头
    const names = [...new Set([...hits.map(h => h.e.title),
      ...hits.flatMap(h => [...idx.aliasToTitle].filter(([, t]) => t === h.e.title).map(([a]) => a))])]
      .filter(n => n.length >= 2);
    const W = 900, STEP = 100;
    let best = { at: 0, score: -1 };
    for (let at = 0; at < c.text.length; at += STEP) {
      const seg = c.text.slice(at, at + W);
      let s = 0;
      for (const n of names) s += seg.split(n).length - 1;
      if (s > best.score) best = { at, score: s };
    }
    const at = best.score > 0 ? best.at : 0;
    const seg = c.text.slice(at, at + W).replace(/\n/g, ' ');
    blocks.push(`[原著] 第 ${c.no} 回 ${c.title}\n${at > 0 ? '……' : ''}${seg}……`);
  }
  return blocks.join('\n\n');
}

/* ---------- 调模型 ---------- */
async function callModel(messages, maxTokens = 700) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 60000);
  try {
    const r = await fetch(API, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${KEY}` },
      body: JSON.stringify({ model: MODEL, messages, temperature: 0.3, max_tokens: maxTokens, stream: false }),
      signal: ctl.signal
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`HTTP ${r.status} ${j?.error?.message || JSON.stringify(j).slice(0, 200)}`);
    const txt = j?.choices?.[0]?.message?.content;
    if (!txt) throw new Error('返回里没有内容：' + JSON.stringify(j).slice(0, 300));
    return txt.trim();
  } finally { clearTimeout(t); }
}

/* ---------- 名字核验：引号里的词必须能在材料里找到 ---------- */
const QUOTE = /[“"「『]([^”"」』\n]{2,12})[”"」』]/g;
function quotedNames(text) {
  const s = new Set();
  for (const m of text.matchAll(QUOTE)) s.add(m[1]);
  return [...s];
}
const inventedNames = (text, materials) => quotedNames(text).filter(n => !materials.includes(n));

/* ---------- 主流程 ---------- */
const MIN_SCORE = 3.6;   // 低于这个分，算“没找到够格的条目”，不硬答
const debug = process.argv.includes('--debug');

async function answer(query, { progress = 6, mode = '细说', spoiler = false }) {
  line('');

  // 明确没有影神图的条目，先拦下来，别让模型编
  const ex = corpus.extras.find(x => query.includes(x.title));
  if (ex) {
    line(`${ex.title}（第 ${ex.chapterNo} 回 ${ex.chapter} 的${ex.category}）没有影神图，编不出来。`);
    line(ex.reason);
    return;
  }

  const gate = [];
  const all = idx.search(query, 8).filter(x => x.s > 0.9);
  if (debug) line('　打分：' + all.map(h => `${h.e.title} ${h.s.toFixed(1)}`).join(' | '));

  // 剧透闸门：按回目过滤，过滤掉的不进材料
  const visible = all.filter(h => spoiler || h.e.chapterNo <= progress);
  const blocked = all.filter(h => !(spoiler || h.e.chapterNo <= progress));

  // 问句点名了被挡住的条目，或被挡的那条分数远高于可见的 —— 先提示剧透，不许拿沾边条目硬答
  const namedBlocked = blocked.filter(b =>
    query.includes(b.e.title) ||
    [...idx.aliasToTitle].some(([a, t]) => t === b.e.title && query.includes(a)));
  if (namedBlocked.length || (blocked.length && visible.length && blocked[0].s > visible[0].s * 1.8)) {
    const pool = namedBlocked.length ? namedBlocked : blocked;
    const ch = Math.min(...pool.map(b => b.e.chapterNo));
    line(`这条在第 ${ch} 回才出现，你现在第 ${progress} 回，先不剧透。`);
    line('（想提前知道就说一声）');
    return;
  }

  if (!all.length || !visible.length || visible[0].s < MIN_SCORE) {
    if (!all.length) {
      line('这游戏里没有对得上的条目。');
      const guess = idx.entries
        .filter(e => e.title.includes(query.slice(0, 2)) || query.includes(e.title))
        .slice(0, 2).map(e => e.title);
      if (guess.length) line(`最接近的是：${guess.join('、')}，你问的是它吗？`);
      return;
    }
    if (!visible.length) {
      const ch = Math.min(...blocked.map(b => b.e.chapterNo));
      line(`这条在第 ${ch} 回才出现，你现在第 ${progress} 回，先不剧透。`);
      line('（想提前知道就说一声）');
      return;
    }
    line('案卷里没有对得上这个问题的条目，我不硬答。');
    line(`沾边的有：${visible.slice(0, 3).map(h => h.e.title).join('、')}。要问它们，直接把名字说出来。`);
    return;
  }

  if (blocked.length) gate.push(...blocked.map(b => b.e.title));

  const hits = visible.slice(0, 3);
  const materials = buildMaterials(hits, query);
  const stageAsk = /阶段|周目/.test(query);
  const user = [
    `【玩家进度】第 ${progress} 回`,
    `【问题】${query}`,
    `【材料】\n${materials || '（无）'}`,
    stageAsk ? '【注意】上面这份材料没有按阶段拆分，也没有说明二阶段有什么变化。如果材料确实没写，就直说「材料没分阶段」，不要自己下「和一阶段一样」的结论。' : '',
    MODE_HINT[mode] || MODE_HINT['细说']
  ].filter(Boolean).join('\n\n');

  process.stdout.write('… ');
  const messages = [{ role: 'system', content: SYSTEM }, { role: 'user', content: user }];
  let text, bad = [];
  try {
    text = await callModel(messages);
    bad = inventedNames(text, materials);
    if (bad.length) {
      messages.push({ role: 'assistant', content: text });
      messages.push({
        role: 'user',
        content: `你上面用到的这些名字，材料里没有出现：${bad.join('、')}。重写一遍，只用材料原文里出现过的名字；材料没给名字的招式就说「有一招」，不许自己起名，也不许把玩家的法术算成 BOSS 的招式。其余要求不变。`
      });
      text = await callModel(messages);
      bad = inventedNames(text, materials);
    }
  } catch (e) {
    line(`\n调用失败：${e.message}`);
    return;
  }
  process.stdout.write('\r');

  // 事后清洗：提示词痕迹、模型自带的出处
  text = text.replace(/【[^】]*】/g, '').replace(/[（(]\s*材料\s*\d*\s*[）)]/g, '')
    .split('\n')
    .map(l => l.replace(/\s*[。；]?\s*出处\s*[:：].*$/, '').replace(/^\s*(出处|来源|参考)\s*[:：].*$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n').trim();

  for (const para of text.split(/\n{2,}/)) {
    const clean = para.trim().replace(/[\s。；]*影神图·[^（\s]{1,12}（[^）]{0,24}）\s*$/, '').trim();
    if (!clean) continue;
    line(clean);
    line('');
  }
  // 出处只列答案里真正提到的条目，没提的算噪音，不往脸上贴
  const used = hits.filter(h => text.includes(h.e.title) ||
    [...idx.aliasToTitle].some(([a, t]) => t === h.e.title && text.includes(a)));
  const src = (used.length ? used : [hits[0]]).map(h => `影神图·${h.e.title}`).join('　');
  line(`出处：${src}`);
  if (bad.length) line(`（这几个词材料里没有，可能是它自己起的：${bad.join('、')}。当心）`);
  if (stageAsk && /(与|和).{0,6}(一阶段|第一阶段)?(相同|一样)|没有(特殊)?变化|没区别/.test(text)) {
    line('（这句「没变化」是它自己下的结论，材料没有分阶段）');
  }
  if (gate.length) line(`（这几条涉及后面的剧情，没放进材料：${gate.join('、')}）`);
}

/* ---------- 入口 ---------- */
const argv = process.argv.slice(2);
const getFlag = (name, def) => { const i = argv.indexOf(name); return i >= 0 ? (argv[i + 1] || def) : def; };
const progress = Math.min(6, Math.max(1, parseInt(getFlag('--progress', '6'), 10) || 6));
const mode = getFlag('--mode', '细说');
const spoiler = argv.includes('--spoiler');
const interactive = argv.includes('--interactive') || argv.includes('-i');
const query = argv.filter((a, i) => {
  if (a.startsWith('--') || a === '-i') return false;
  const prev = argv[i - 1];
  if (prev === '--progress' || prev === '--mode') return false;
  return true;
}).join(' ').trim();

line(`影神簿　模型 ${MODEL}　进度 第 ${progress} 回　模式 ${mode}${spoiler ? '　剧透开' : ''}`);

if (interactive) {
  line('回车提问，空行退出。');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: '> ' });
  let busy = false, closed = false;
  rl.prompt();
  rl.on('line', async t => {
    const q = t.trim();
    if (!q) return rl.close();
    busy = true;
    rl.pause();
    try { await answer(q, { progress, mode, spoiler }); }
    finally {
      busy = false;
      if (!closed) { rl.resume(); rl.prompt(); }
    }
  });
  rl.on('close', () => {
    closed = true;
    // 正在等模型时别急着退，等回答吐完；不调 process.exit，让事件循环自然结束
    const wait = setInterval(() => {
      if (!busy) { clearInterval(wait); line(''); }
    }, 100);
  });
} else if (query) {
  await answer(query, { progress, mode, spoiler });
  line('');
} else {
  console.error('用法：node tools/chat.mjs "你的问题" [--progress 3] [--mode 赶路|细说|考据] [--spoiler] [--interactive]');
  process.exit(2);
}
