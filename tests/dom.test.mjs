import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import '../content/selectors.js';

const selectors = globalThis.__igInsightsSelectors;

test('manifest.json matches package.json version, store limits, and all referenced files exist', () => {
  const root = process.cwd();
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

  assert.equal(manifest.version, pkg.version);
  assert.ok(manifest.name.length <= 45, `manifest.name too long: ${manifest.name.length}`);
  assert.ok(manifest.description.length <= 132, `manifest.description too long: ${manifest.description.length}`);

  for (const cs of manifest.content_scripts || []) {
    for (const f of [...(cs.js || []), ...(cs.css || [])]) {
      assert.ok(fs.existsSync(path.join(root, f)), `Missing content_script file: ${f}`);
    }
  }
  for (const iconPath of Object.values(manifest.icons || {})) {
    assert.ok(fs.existsSync(path.join(root, iconPath)), `Missing icon file: ${iconPath}`);
  }
  const docsHtml = fs.readFileSync(path.join(root, 'docs/index.html'), 'utf8');
  const readmeMd = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  assert.ok(docsHtml.includes(`ig-insights-v${manifest.version}-chromium.zip`), 'docs/index.html download link out of sync with manifest.version');
  assert.ok(readmeMd.includes(`ig-insights-v${manifest.version}-chromium.zip`), 'README.md download link out of sync with manifest.version');
});

test('Zen Mode CSS in content/ig_enhance.css never blurs Story Highlights or liker avatars', () => {
  const css = fs.readFileSync(path.join(process.cwd(), 'content/ig_enhance.css'), 'utf8');
  assert.ok(!/html\.ig-insights-zen-mode\s+main\s+header\s+ul\s+li:nth-child/.test(css));
  assert.ok(!/html\.ig-insights-zen-mode\s+a\[href\*="\/liked_by\/"\](?!:not)/.test(css));
  assert.match(css, /\[data-ig-zen-count="1"\]/);
});

test('content/selectors.js distinguishes Story Highlights from Stats lists and Mutual links', () => {
  const highlightUl = {
    closest: () => null,
    querySelector: (sel) => (sel.includes('img') ? { tagName: 'IMG' } : null),
  };
  const statsUl = {
    closest: () => null,
    querySelector: () => null,
  };
  assert.equal(selectors.isHighlightList(highlightUl), true);
  assert.equal(selectors.isHighlightList(statsUl), false);

  assert.equal(
    selectors.isMutualFollowersElement({
      getAttribute: () => '/user/mutual_followers/',
      innerText: 'Followed by alice',
    }),
    true
  );
  assert.equal(
    selectors.isMutualFollowersElement({
      getAttribute: () => '/user/followers/',
      innerText: 'Followed by alice and 2 others',
    }),
    true
  );
  assert.equal(
    selectors.isMutualFollowersElement({
      getAttribute: () => '/user/followers/',
      innerText: '1,871 followers',
    }),
    false
  );

  const health = selectors.checkIgSelectorHealth({
    querySelector: () => ({}),
  });
  assert.equal(health.ok, true);
  assert.equal(health.healthy, health.total);
});
