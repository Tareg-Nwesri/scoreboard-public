// Fails if a key exists in one language file and not the other (LLD: RTL and languages).
import fs from 'node:fs';
const ar = JSON.parse(fs.readFileSync(new URL('../src/locales/ar.json', import.meta.url)));
const en = JSON.parse(fs.readFileSync(new URL('../src/locales/en.json', import.meta.url)));
const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v, `${p}${k}.`) : [`${p}${k}`]));
const a = new Set(keys(ar));
const e = new Set(keys(en));
const missing = [...[...a].filter((k) => !e.has(k)).map((k) => `en missing ${k}`), ...[...e].filter((k) => !a.has(k)).map((k) => `ar missing ${k}`)];
if (missing.length) {
  console.error(missing.join('\n'));
  process.exit(1);
}
console.log(`locales ok: ${a.size} keys`);
