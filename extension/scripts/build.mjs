import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { zipSync } = require('../../worker/node_modules/fflate');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(EXT_DIR, 'dist');
const DOWNLOADS_DIR = path.resolve(EXT_DIR, '../worker/public/downloads');

fs.mkdirSync(DIST_DIR, { recursive: true });
fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function collectFiles(dir, prefix = '') {
  const out = {};
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) Object.assign(out, collectFiles(full, rel));
    else out[rel] = new Uint8Array(fs.readFileSync(full));
  }
  return out;
}

for (const target of ['chrome', 'firefox']) {
  const outDir = path.join(DIST_DIR, target);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  fs.copyFileSync(path.join(EXT_DIR, `manifest.${target}.json`), path.join(outDir, 'manifest.json'));
  copyDir(path.join(EXT_DIR, 'src'), path.join(outDir, 'src'));
  if (fs.existsSync(path.join(EXT_DIR, 'icons'))) {
    copyDir(path.join(EXT_DIR, 'icons'), path.join(outDir, 'icons'));
  }

  const zipBytes = zipSync(collectFiles(outDir), { level: 6 });
  const zipPath = path.join(DOWNLOADS_DIR, `dualsub-${target}.zip`);
  fs.writeFileSync(zipPath, zipBytes);
  console.log(`Built ${target}: ${outDir} -> ${zipPath} (${zipBytes.length} bytes)`);
}
