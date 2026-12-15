import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const manifestPath = path.join(root, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const version = manifest.version;

// Validate store manifest constraints
if (manifest.name.length > 45) {
  throw new Error(`manifest.name exceeds 45 chars (${manifest.name.length}): ${manifest.name}`);
}
if (manifest.description.length > 132) {
  throw new Error(`manifest.description exceeds 132 chars (${manifest.description.length})`);
}

const distDir = path.join(root, 'dist');
fs.mkdirSync(distDir, { recursive: true });

const filesToPack = [
  'manifest.json',
  'background.js',
  'popup.html',
  'popup.js',
  'offscreen.html',
  'offscreen.js',
  'index.html',
  'pages',
  'icons',
  'content',
  'src'
];

const defaultZip = path.join(distDir, `ig-insights-v${version}.zip`);
const chromiumZip = path.join(distDir, `ig-insights-v${version}-chromium.zip`);
const firefoxZip = path.join(distDir, `ig-insights-v${version}-firefox.zip`);

for (const entry of fs.readdirSync(distDir)) {
  if (/^ig-insights-v.*\.zip$/i.test(entry)) {
    fs.unlinkSync(path.join(distDir, entry));
  }
}

// 1. Build Chromium (Chrome Web Store / Edge / Opera / Brave)
execFileSync('zip', ['-rq', defaultZip, ...filesToPack], { cwd: root, stdio: 'inherit' });
fs.copyFileSync(defaultZip, chromiumZip);
console.log(`Built Chromium MV3: ${path.relative(root, defaultZip)} & ${path.relative(root, chromiumZip)}`);

// 2. Build Firefox AMO MV3 (with browser_specific_settings.gecko & background.scripts)
const tmpFirefoxDir = path.join(distDir, '.tmp-firefox');
fs.rmSync(tmpFirefoxDir, { recursive: true, force: true });
fs.mkdirSync(tmpFirefoxDir, { recursive: true });

for (const item of filesToPack) {
  const src = path.join(root, item);
  const dst = path.join(tmpFirefoxDir, item);
  fs.cpSync(src, dst, { recursive: true });
}

const ffManifest = structuredClone(manifest);
ffManifest.permissions = (ffManifest.permissions || []).filter((p) => p !== 'offscreen');
ffManifest.background = {
  scripts: [manifest.background.service_worker],
  type: manifest.background.type || 'module'
};
ffManifest.browser_specific_settings = {
  gecko: {
    id: 'ig-insights@archiboltmusk.github.io',
    strict_min_version: '140.0',
    data_collection_permissions: {
      required: ['none']
    }
  },
  gecko_android: {
    strict_min_version: '142.0'
  }
};
fs.writeFileSync(path.join(tmpFirefoxDir, 'manifest.json'), JSON.stringify(ffManifest, null, 2) + '\n');

execFileSync('zip', ['-rq', firefoxZip, ...filesToPack], { cwd: tmpFirefoxDir, stdio: 'inherit' });
fs.rmSync(tmpFirefoxDir, { recursive: true, force: true });
console.log(`Built Firefox AMO MV3: ${path.relative(root, firefoxZip)}`);

// Verify both deliverables, not just the source tree used to create them.
for (const [archive, expectedName] of [[chromiumZip, manifest.name], [firefoxZip, manifest.name]]) {
  execFileSync('unzip', ['-tq', archive], { stdio: 'inherit' });
  const packedManifest = JSON.parse(execFileSync('unzip', ['-p', archive, 'manifest.json'], { encoding: 'utf8' }));
  if (packedManifest.name !== expectedName || packedManifest.version !== version) {
    throw new Error(`Packaged manifest mismatch in ${path.basename(archive)}`);
  }
  for (const entry of ['background.js', 'popup.html', 'src/storage.js']) {
    execFileSync('unzip', ['-p', archive, entry], { stdio: 'ignore' });
  }
}
console.log('Verified Chromium and Firefox archives, manifests, versions, and core files.');
