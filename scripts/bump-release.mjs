import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const nextVer = process.argv[2];
if (!nextVer || !/^\d+\.\d+\.\d+$/.test(nextVer)) {
  console.error('Usage: npm run release <x.y.z>');
  process.exit(1);
}

const root = process.cwd();
const manifestPath = path.join(root, 'manifest.json');
const pkgPath = path.join(root, 'package.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const prevVer = manifest.version;

manifest.version = nextVer;
pkg.version = nextVer;
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');

for (const rel of ['docs/index.html', 'README.md', 'store_assets/STORE_LISTING.md']) {
  const p = path.join(root, rel);
  if (fs.existsSync(p)) {
    const txt = fs.readFileSync(p, 'utf8').replaceAll(prevVer, nextVer);
    fs.writeFileSync(p, txt);
  }
}

execFileSync('npm', ['test'], { cwd: root, stdio: 'inherit' });
execFileSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit' });
console.log(`Release v${nextVer} ready. Next: git add -A && git commit -m "Release v${nextVer}" && git tag v${nextVer} && git push origin main --tags`);
