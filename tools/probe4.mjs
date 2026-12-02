import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '..', 'corpus', 'raw');
fs.mkdirSync(OUT, { recursive: true });
const H = { 'user-agent': 'dsh-research/1.0 (study)' };
async function get(url, asJson = false) {
  const r = await fetch(url, { headers: H, redirect: 'follow' });
  if (!r.ok) throw new Error(url + ' -> ' + r.status);
  return asJson ? r.json() : r.text();
}

// 1) BWIKI 全部页面标题
const titles = [];
let cont = '';
for (let i = 0; i < 6; i++) {
  const u = 'https://wiki.biligame.com/wukong/api.php?action=query&list=allpages&aplimit=500&format=json' + (cont ? '&apcontinue=' + encodeURIComponent(cont) : '');
  const j = await get(u, true);
  for (const p of j.query?.allpages || []) titles.push(p.title);
  if (!j.continue) break;
  cont = j.continue.apcontinue;
}
console.log('[bwiki] pages total=', titles.length);
const hit = kw => titles.filter(t => t.includes(kw));
for (const kw of ['回', '影神图', 'Boss', 'BOSS', '头目', '妖王', '小妖', '人物', '更新公告', '攻略']) {
  console.log(`  ${kw}: ${hit(kw).length}  ${hit(kw).slice(0, 6).join(' / ')}`);
}
fs.writeFileSync(path.join(OUT, 'bwiki_titles.json'), JSON.stringify(titles, null, 0), 'utf8');

// 2) 影神图页面 HTML 里有没有章节信息
const html = await get('https://wiki.biligame.com/wukong/' + encodeURIComponent('影神图'));
const txt = html.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
console.log('\n[影神图 page] textlen=', txt.length);
for (const m of ['第一回', '火照黑云', '章节', '获得方式', '解锁']) {
  console.log(`  contains "${m}": ${txt.includes(m)}`);
}
fs.writeFileSync(path.join(OUT, 'bwiki_yingshentu.txt'), txt, 'utf8');
console.log('  sample:', txt.slice(2000, 2600));

// 3) 找四大名著原文仓库
for (const q of ['四大名著', 'xiyouji', 'journey to the west chinese']) {
  try {
    const j = await get('https://api.github.com/search/repositories?q=' + encodeURIComponent(q) + '&sort=stars&per_page=5', true);
    console.log('\n[gh] ' + q);
    for (const r of j.items || []) console.log(`  ${r.stargazers_count}\t${r.full_name}\t${r.size}KB`);
  } catch (e) { console.log('[gh] ERR ' + q + ' ' + e.message); }
}
