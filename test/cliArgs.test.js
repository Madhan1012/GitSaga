const test = require('node:test');
const assert = require('node:assert/strict');
const { parseArgs } = require('../bin/gitsaga.js');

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

test('unknown flags and bad years are rejected', () => {
  assert.throws(() => parseArgs(['--nope']), /Unknown option/);
  assert.throws(() => parseArgs(['torvalds', '--year', '1999']), /Invalid --year/);
});
