import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { expect, root, tmpBase, pathToFileUrl } from './harness.mjs';
import { documentText } from '../lib/doc-text.mjs';

// A real code block from https://antigravity.google/docs/cli/plugins, copied
// on 2026-09-07. Shiki highlights per token, so the documented command is
// split across three elements and occurs nowhere in the bytes. The drift job
// substring-matched those bytes and reported for two weeks that Antigravity
// had dropped a command it still documents.
const SHIKI_CODE_BLOCK = '<code><span class="line">'
  + '<span style="color:#6F42C1;--shiki-dark:#B392F0">agy</span>'
  + '<span style="color:#032F62;--shiki-dark:#9ECBFF"> plugin</span>'
  + '<span style="color:#032F62;--shiki-dark:#9ECBFF"> install</span>'
  + '<span style="color:#032F62;--shiki-dark:#9ECBFF"> /path/to/local/plugin</span>'
  + '</span></code>';

expect('the specimen is why the raw-bytes check failed: the command is not in the markup',
  !SHIKI_CODE_BLOCK.includes('agy plugin install'));
expect('documentText reads a command split across highlight spans',
  documentText(SHIKI_CODE_BLOCK).includes('agy plugin install'),
  documentText(SHIKI_CODE_BLOCK));
// Tags become a space, never nothing: two words either side of markup must
// not be joined into a third word that appears on no page.
expect('documentText does not invent words by deleting the markup between them',
  !documentText('<td>agy</td><td>plugin</td>').includes('agyplugin'));
expect('documentText still reports text that is genuinely absent',
  !documentText(SHIKI_CODE_BLOCK).includes('agy plugin publish'));
// An audit found this one: a naive <[^>]*> ends the tag at the `>` inside the
// attribute and leaves `b">` in the text. Inventing text is the dangerous
// direction here — it can only make a required phrase look present.
expect('documentText does not leave attribute fragments behind as text',
  documentText('<a title="a > b">documentation</a>') === 'documentation',
  documentText('<a title="a > b">documentation</a>'));

// The stub antigravity.google served at /docs/cli/plugins, copied verbatim on
// 2026-10-03. It answers HTTP 200 and redirects with an HTML meta-refresh, so
// `redirect: follow` has nothing to follow: the drift job read 98 characters of
// readable text and was red for five days reporting a client-rendered page,
// while the one actionable fact — the new URL — sat in the markup it had.
const META_REFRESH_STUB = '<!doctype html><title>Redirecting to: /docs/plugins?tab=cli</title>'
  + '<meta http-equiv="refresh" content="0;url=/docs/plugins?tab=cli">'
  + '<meta name="robots" content="noindex">'
  + '<link rel="canonical" href="https://antigravity.google/docs/plugins?tab=cli">'
  + '<body><a href="/docs/plugins?tab=cli">Redirecting from <code>/docs/cli/plugins/</code>'
  + ' to <code>/docs/plugins?tab=cli</code></a></body>';
{
  const { metaRefreshTarget } = await import(
    pathToFileUrl(path.join(root, 'scripts', 'check-marketplace-standards.mjs')));
  expect('the specimen is why the length check fired: it carries almost no readable text',
    documentText(META_REFRESH_STUB).length < 2000,
    String(documentText(META_REFRESH_STUB).length));
  expect('a meta-refresh stub reports where the page moved to',
    metaRefreshTarget(META_REFRESH_STUB, 'https://antigravity.google/docs/cli/plugins')
      === 'https://antigravity.google/docs/plugins?tab=cli',
    metaRefreshTarget(META_REFRESH_STUB, 'https://antigravity.google/docs/cli/plugins'));
  // A page allowed to refresh to itself would otherwise be a permanent
  // failure nobody could clear by editing the manifest.
  expect('a page refreshing to itself is not a move',
    metaRefreshTarget('<meta http-equiv="refresh" content="30;url=/docs/x">',
      'https://example.test/docs/x') === '');
  expect('an ordinary documentation page is not a move',
    metaRefreshTarget(SHIKI_CODE_BLOCK, 'https://example.test/docs/x') === '');
}

const result = spawnSync(process.execPath, [
  path.join(root, 'scripts', 'check-marketplace-standards.mjs'),
  '--offline',
], { cwd: root, encoding: 'utf8' });

expect('generated marketplace packages share the release version and canonical roots',
  result.status === 0,
  `${result.stdout}${result.stderr}`.trim());

// The root .claude-plugin/plugin.json is hand-maintained — gen-plugin-bundles
// writes the copy under plugins/ and never this one — so it went stale through
// the 1.0.0-alpha.22 -> 0.3.0 renumbering while a full regeneration reported
// success and this very checker passed.
//
// Asserted against the checker's SOURCE rather than by breaking the file and
// watching it fail, which would be the stronger test. The checker resolves its
// own repository root and takes no --root, so a behavioural test would have to
// mutate a committed file, and this harness's rule is that committed files are
// copied before a checker runs, never edited in place. Parameterising the
// checker is the change that would buy the stronger test.
{
  const checkerSource = fs.readFileSync(
    path.join(root, 'scripts', 'check-marketplace-standards.mjs'), 'utf8');
  expect('the standards checker validates the hand-maintained root manifest',
    /\['[^']*',\s*'\.claude-plugin\/plugin\.json'\]/.test(checkerSource),
    'check-marketplace-standards.mjs no longer lists .claude-plugin/plugin.json, '
    + 'so the one manifest nothing generates is unchecked again');

  const rootManifest = JSON.parse(
    fs.readFileSync(path.join(root, '.claude-plugin', 'plugin.json'), 'utf8'));
  const version = fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim();
  expect('the root manifest carries the current VERSION',
    rootManifest.version === version, `${rootManifest.version} != ${version}`);
}

const release = fs.readFileSync(path.join(root, '.github', 'workflows', 'release.yml'), 'utf8').replace(/\r\n/g, '\n');
const runtime = fs.readFileSync(path.join(root, '.github', 'workflows', 'runtime-smoke.yml'), 'utf8');
const drift = fs.readFileSync(path.join(root, '.github', 'workflows', 'standards-drift.yml'), 'utf8');

expect('release: tag must match VERSION',
  release.includes('test "$GITHUB_REF_NAME" = "v${VERSION_VALUE}"'));
expect('release: full tests, runtime installs and provenance gate the one build',
  /build-once:\s+needs: \[tests, runtime-smoke, provenance\]/m.test(release));
expect('release: archive is built exactly once',
  (release.match(/git archive/g) || []).length === 1);
const publish = release.match(/^  publish:\n([^]*?)(?=^  verify-published:\n)/m)?.[1] ?? '';
const readback = release.match(/^  verify-published:\n([^]*)/m)?.[1] ?? '';
const digestCheck = 'printf \'%s  %s\\n\' "$RECEIPT_PACKAGE_SHA256" "$RECEIPT_PACKAGE_NAME" | sha256sum --check --strict -';
const attemptCheck = 'test "$RECEIPT_PACKAGE_STAMP" = "$GITHUB_SHA:$GITHUB_RUN_ID:$GITHUB_RUN_ATTEMPT"';
function precedes(block, first, second) {
  const start = block.indexOf(first);
  const end = block.indexOf(second);
  return start >= 0 && end >= 0 && start < end;
}
expect('release: publish consumes the exact current-attempt build artifact',
  /\bneeds: build-once\b/.test(publish) &&
    /artifact-ids: \$\{\{ needs\.build-once\.outputs\.artifact_id \}\}/.test(publish) &&
    precedes(publish, attemptCheck, 'actions/download-artifact@'));
expect('release: independently supplied checksum is verified before publication',
  /RECEIPT_PACKAGE_SHA256: \$\{\{ needs\.build-once\.outputs\.package_sha256 \}\}/.test(publish) &&
    precedes(publish, digestCheck, 'gh release create'));
expect('release: draft bytes are downloaded and verified against the same independent checksum',
  /needs: \[build-once, publish\]/.test(readback) &&
    /RECEIPT_PACKAGE_SHA256: \$\{\{ needs\.build-once\.outputs\.package_sha256 \}\}/.test(readback) &&
    precedes(readback, attemptCheck, 'gh release download "$GITHUB_REF_NAME"') &&
    precedes(readback, 'gh release download "$GITHUB_REF_NAME"', digestCheck) &&
    precedes(readback, digestCheck, 'tar -xzf "$RECEIPT_PACKAGE_NAME"'));

expect('release: third-party artifact actions are immutable-SHA pinned',
  /actions\/upload-artifact@[0-9a-f]{40}/.test(release) &&
    /actions\/download-artifact@[0-9a-f]{40}/.test(release));

for (const command of [
  'claude plugin install',
  'codex plugin add',
  'gemini extensions install',
  'agy plugin install',
  'verify-installed-package.mjs',
]) {
  expect(`runtime smoke exercises ${command}`, runtime.includes(command));
}
expect('runtime smoke labels Cursor as layout-only',
  runtime.includes('Cursor exposes no documented headless plugin loader'));
expect('canonical standard drift runs on a schedule',
  /schedule:\s+[^]*check-marketplace-standards\.mjs/m.test(drift));

const poisonedInstall = path.join(tmpBase, 'poisoned-installed-package');
fs.cpSync(path.join(root, 'plugins', 'agent-skills'), poisonedInstall, { recursive: true });
const poisonedChecker = path.join(poisonedInstall, 'skills', 'release-engineering', 'scripts', 'check-smoke.js');
fs.writeFileSync(poisonedChecker,
  'console.log(JSON.stringify({skill:"release-engineering",verdict:"BLOCK"})); process.exit(1);\n');
const poisonedResult = spawnSync(process.execPath, [
  path.join(root, 'scripts', 'verify-installed-package.mjs'),
  '--search-root', poisonedInstall,
], { cwd: root, encoding: 'utf8' });
expect('installed-package verification rejects a BLOCKing checker runtime',
  poisonedResult.status !== 0,
  `${poisonedResult.stdout}${poisonedResult.stderr}`.trim());
