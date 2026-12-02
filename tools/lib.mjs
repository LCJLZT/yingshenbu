/**
 * 影神簿 · 共用检索层
 * ask.mjs 和 chat.mjs 都用这里的加载与打分，避免两套逻辑各说各话。
 */
import fs from 'node:fs';
import path from 'node:path';

export function readCorpus(dir) {
  const load = f => fs.readFileSync(path.join(dir, f), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
  const aliasRaw = JSON.parse(fs.readFileSync(path.join(dir, 'aliases.seed.json'), 'utf8'));
  const entries = load('entries.jsonl');
  const cards = load('cards.jsonl');
  const canon = load('canon.jsonl');
  const links = load('links.jsonl');
  const extras = load('extras.jsonl');
  const guidePath = path.join(dir, 'guides.jsonl');
  const guides = fs.existsSync(guidePath) ? normalizeGuides(load('guides.jsonl')) : [];
  return { entries, cards, canon, links, extras, aliasRaw, guides };
}

const STOP = /[的了是在和与也就都而及其这那哪个什么怎么如何吗呢吧啊\s\p{P}]/gu;
const clean = s => s.replace(STOP, '');

export function grams(s) {
  const t = clean(s);
  const g = [];
  if (!t) return g;
  if (t.length === 1) g.push(t);
  for (let i = 0; i < t.length - 1; i++) g.push(t.slice(i, i + 2));
  return g;
}

export function buildIndex({ entries, cards, canon, links, aliasRaw, guides = [] }) {
  const aliasToTitle = new Map();
  for (const [title, v] of Object.entries(aliasRaw)) {
    if (title.startsWith('_')) continue;
    for (const a of (v.aliases || [])) if (!aliasToTitle.has(a)) aliasToTitle.set(a, title);
  }

  const guideOf = new Map(guides.map(g => [g.title, g]));

  const docs = entries.map(e => {
    const tf = new Map();
    const push = (text, w) => { for (const g of grams(text)) tf.set(g, (tf.get(g) || 0) + w); };
    push(e.title, 3);
    push(e.poem, 1.2);
    push(e.bio, 1);
    const g = guideOf.get(e.title);
    if (g && Object.keys(g.body || {}).length) push(Object.values(g.body).join(' '), 1.6);
    return { e, tf, len: [...tf.values()].reduce((a, b) => a + b, 0) };
  });
  const df = new Map();
  for (const d of docs) for (const g of d.tf.keys()) df.set(g, (df.get(g) || 0) + 1);
  const N = docs.length;
  const avgLen = docs.reduce((a, d) => a + d.len, 0) / N || 1;
  const K1 = 1.2, B = 0.75;

  function search(query, k = 3) {
    const qg = [...new Set(grams(query))];
    const out = [];
    for (const d of docs) {
      let s = 0;
      for (const g of qg) {
        const f = d.tf.get(g);
        if (!f) continue;
        const idf = Math.log(1 + (N - (df.get(g) || 0) + 0.5) / ((df.get(g) || 0) + 0.5));
        s += idf * (f * (K1 + 1)) / (f + K1 * (1 - B + B * d.len / avgLen));
      }
      if (query.includes(d.e.title)) s += 12;
      for (const [a, t] of aliasToTitle) {
        if (t === d.e.title && query.includes(a)) { s += 8; break; }
      }
      if (s > 0) out.push({ e: d.e, s });
    }
    return out.sort((a, b) => b.s - a.s).slice(0, k);
  }

  function canonSearch(query, k = 2) {
    const qg = [...new Set(grams(query))];
    return canon.map(c => {
      let n = 0;
      for (const g of qg) {
        let p = 0;
        while ((p = c.text.indexOf(g, p)) !== -1) { n++; p += g.length; }
      }
      return { c, n };
    }).filter(x => x.n > 0).sort((a, b) => b.n - a.n).slice(0, k);
  }

  return {
    search, canonSearch, aliasToTitle, guideOf,
    cardOf: new Map(cards.map(c => [c.title, c])),
    linkOf: new Map(links.map(l => [l.title, l])),
    entries, cards, canon, links, guides
  };
}

export const fmtTrunc = (s, n) => (s.length > n ? s.slice(0, n) + '…' : s);

/* ---------- 战册规范化 ---------- */
const ENT = s => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

const TEXT_KEYS = ['特殊机制', '招式', '注意事项'];
// 这些小节里常只有 B 站链接，不算打法正文
const isLinkish = t => /^(B站|视频链接)/.test(t) || /^\S+\s*-\s*.+，\s*\d{4}-\d{2}/.test(t) || !/[\u4e00-\u9fa5]{8,}/.test(t);

// 页面借用：这些条目在 BWIKI 没有独立词条，抓的是别人的页
export const PAGE_ALIAS = { 虎先锋父亲: '虎先锋' };

function normalizeGuide(g) {
  const alias = PAGE_ALIAS[g.title] || null;
  const body = {}, refs = {};
  for (const [k, raw] of Object.entries(g.sections || {})) {
    const t = ENT(raw).replace(/\s+/g, ' ').trim();
    if (isLinkish(t) && !TEXT_KEYS.includes(k)) refs[k] = t;
    else if (isLinkish(t)) refs[k] = t;
    else body[k] = t;
  }
  // 借用页的数据归原主，别挂到它头上
  return { ...g, body: alias ? {} : body, refs: alias ? {} : refs, aliasedPage: alias };
}

export function normalizeGuides(guides) {
  return guides.map(normalizeGuide);
}

