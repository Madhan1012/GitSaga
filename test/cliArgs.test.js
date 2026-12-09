const test = require('node:test');
const assert = require('node:assert/strict');
const { parseArgs, buildSeedStats, buildHtml } = require('../bin/gitsaga.js');

test('bare positional is a GitHub username by default', () => {
  const opts = parseArgs(['torvalds', '--year', '2025']);
  assert.equal(opts.mode, 'github');
  assert.equal(opts.username, 'torvalds');
  assert.equal(opts.year, 2025);
});

test('@ prefix is stripped from usernames', () => {
  assert.equal(parseArgs(['@gaearon']).username, 'gaearon');
});

test('--user and --token flags work', () => {
  const opts = parseArgs(['--user', 'sindresorhus', '--token', 'ghp_x']);
  assert.equal(opts.mode, 'github');
  assert.equal(opts.username, 'sindresorhus');
  assert.equal(opts.token, 'ghp_x');
});

test('--local switches to local git mode', () => {
  const opts = parseArgs(['--local', '/tmp/opencode/gitsaga-fixture']);
  assert.equal(opts.mode, 'local');
  assert.equal(opts.localPath, '/tmp/opencode/gitsaga-fixture');
});

test('a directory positional stays in local mode for back-compat', () => {
  const opts = parseArgs(['/tmp/opencode/gitsaga-fixture']);
  assert.equal(opts.mode, 'local');
});

test('dot positional stays in local mode', () => {
  assert.equal(parseArgs(['.']).mode, 'local');
});

test('--debug defaults to port 6014 and --port overrides it', () => {
  assert.equal(parseArgs(['--debug']).debug, true);
  assert.equal(parseArgs(['--debug']).port, 6014);
  assert.equal(parseArgs(['--debug', '--port', '7000']).port, 7000);
  assert.throws(() => parseArgs(['--debug', '--port', '0']), /Invalid --port/);
});

test('seed stats are deterministic and network-free in shape', () => {
  const a = buildSeedStats(parseArgs(['--debug', '--year', '2026']));
  const b = buildSeedStats(parseArgs(['--debug', '--year', '2026']));
  assert.equal(a.source, 'seed');
  assert.equal(a.user.login, 'saga-seed');
  assert.equal(a.user.avatar, '');
  assert.equal(a.daily.length, 365);
  assert.deepEqual(a.daily, b.daily);
  assert.equal(a.shareProjects[0].label, 'Project A');
  assert.ok(!JSON.stringify(a.shareProjects).includes('gitsaga'));
  assert.ok(a.persona.title.length > 0);
  assert.ok(a.longestStreak >= 32);
});

test('unknown flags and bad years are rejected', () => {
  assert.throws(() => parseArgs(['--nope']), /Unknown option/);
  assert.throws(() => parseArgs(['torvalds', '--year', '1999']), /Invalid --year/);
});

test('buildHtml renders all 14 slides in GitHub Neobrutalist Bento Wrapped theme without NaN', () => {
  const stats = buildSeedStats(parseArgs(['--debug', '--year', '2026']));
  const html = buildHtml(stats);
  const slideCount = (html.match(/<section class="slide"/g) || []).length;
  assert.equal(slideCount, 14);
  assert.ok(html.includes('Space+Grotesk'));
  assert.ok(html.includes('JetBrains+Mono'));
  assert.ok(html.includes('#0d1117'));
  assert.ok(html.includes('#39d353'));
  assert.ok(html.includes('phone-frame'));
  assert.ok(html.includes('class="bento"'));
  assert.ok(html.includes('heat-months'));
  assert.ok(html.includes('renderShareCanvas'));
  assert.ok(html.includes('document.fonts.ready'));
  assert.ok(html.includes('copySummary'));
  assert.ok(!html.includes('>NaN<'));
  assert.ok(!html.includes('>undefined<'));
});
