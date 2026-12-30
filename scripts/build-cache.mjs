import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, mkdirSync, writeFileSync, renameSync } from 'node:fs';

const stamp = '.portable/build-signature';
function files(path) {
  if (!existsSync(path)) return [];
  return readdirSync(path, { withFileTypes: true }).flatMap(entry => {
    const name = path + '/' + entry.name;
    return entry.isDirectory() ? files(name) : [name];
  });
}
function signature() {
  const inputs = ['src','server','shared','public'].flatMap(files);
  inputs.push('index.html','package.json','package-lock.json','vite.config.ts','tsconfig.json','tsconfig.server.json','scripts/build-cache.mjs');
  inputs.push(...readdirSync('.').filter(name => /^\.env(?:$|\.production$|\.local$|\.production\.local$)/.test(name)));
  const outputs = ['dist','dist-server'].flatMap(files);
  if (!outputs.includes('dist/index.html') || !outputs.includes('dist-server/server/index.js')) return null;
  const hash = createHash('sha256').update(process.version);
  for (const name of [...inputs,...outputs].sort()) {
    hash.update(name).update('\0').update(createHash('sha256').update(readFileSync(name)).digest());
  }
  return hash.digest('hex');
}
const current = signature();
if (process.argv[2] === 'record') {
  if (!current) throw new Error('Build output is missing');
  mkdirSync('.portable', { recursive: true });
  const temp = stamp + '.' + randomUUID();
  writeFileSync(temp, current);
  renameSync(temp, stamp);
} else {
  process.exitCode = current && existsSync(stamp) && readFileSync(stamp,'utf8') === current ? 0 : 1;
}
