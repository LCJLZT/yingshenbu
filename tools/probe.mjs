import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '..', 'corpus', 'raw');
fs.mkdirSync(OUT, { recursive: true });

const H = { 'user-agent': 'dsh-research' };
async function get(url, asJson = false) {
  const r = await fetch(url, { headers: H, redirect: 'follow' });
  if (!r.ok) throw new Error(url + ' -> ' + r.status);
  return asJson ? r.json() : r.text();
}

// 1) 影神图全文（妖怪平生录）
const fname = '黑神话悟空妖怪平生录.md';
const u1 = 'https://raw.githubusercontent.com/meethigher/black-wukong-youji/master/' + encodeURIComponent(fname);
const md = await get(u1);
fs.writeFileSync(path.join(OUT, 'youji.md'), md, 'utf8');
console.log('[youji] bytes=', Buffer.byteLength(md), 'chars=', md.length);
console.log('[youji] headings=', (md.match(/^#{1,6}\s/gm) || []).length);
console.log('[youji] head 1200:\n' + md.slice(0, 1200));

// 2) 仓库结构
const t1 = await get('https://api.github.com/repos/meethigher/black-wukong-youji/git/trees/master?recursive=1', true);
const files = (t1.tree || []).filter(x => x.type === 'blob');
console.log('\n[youji tree] blobs=', files.length);
console.log(files.slice(0, 30).map(x => `${x.path}  ${x.size}`).join('\n'));

// 3) 影神图资源仓库（分类整理）
const t2 = await get('https://api.github.com/repos/opsbear2/black-myth-wukong-portraits/git/trees/master?recursive=1', true);
const f2 = (t2.tree || []).filter(x => x.type === 'blob');
console.log('\n[portraits tree] blobs=', f2.length);
console.log(f2.filter(x => /\.(md|json|txt|csv)$/i.test(x.path)).slice(0, 30).map(x => `${x.path}  ${x.size}`).join('\n'));
