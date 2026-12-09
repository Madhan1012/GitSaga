const test = require('node:test');
const assert = require('node:assert/strict');
const Local = require('../lib/localStats.js');

test('parses git log format with unit separators and numstat', () => {
  const text =
    '\x1eabc123\x1f2026-03-02T23:14:00+01:00\x1fAda\x1fada@example.com\x1ffeat: add login\x1f\n' +
    '12\t3\tsrc/login.js\n5\t0\tREADME.md\n' +
    '\x1edef456\x1f2026-03-03T09:00:00+01:00\x1fAda\x1fada@example.com\x1ffix: crash on save\x1f\n' +
    '2\t9\tsrc/login.js\n';
  const commits = Local.parseGitLog(text);
  assert.equal(commits.length, 2);
  assert.equal(commits[0].files.length, 2);
  assert.equal(commits[0].files[0].additions, 12);
  assert.equal(commits[1].subject, 'fix: crash on save');
});

test('summarize dedupes by hash, aggregates languages and types', () => {
  const commits = [
    { hash: 'a', date: '2026-01-01T10:00:00', subject: 'feat: add parser', repoId: 'r1', files: [{ path: 'src/a.js', additions: 30, deletions: 5 }] },
    { hash: 'a', date: '2026-01-01T10:00:00', subject: 'feat: add parser', repoId: 'r2', files: [{ path: 'src/a.js', additions: 30, deletions: 5 }] },
    { hash: 'b', date: '2026-01-02T23:30:00', subject: 'fix: parser bug', repoId: 'r1', files: [{ path: 'src/a.js', additions: 2, deletions: 1 }, { path: 'package-lock.json', additions: 900, deletions: 0 }] },
  ];
  const summary = Local.summarizeCommits(commits, { r1: { name: 'one' }, r2: { name: 'two' } });
  assert.equal(summary.totalCommits, 2);
  assert.equal(summary.additions, 932);
  assert.equal(summary.languages[0].name, 'JavaScript');
  assert.equal(summary.languages[0].bytes, 38); // lockfile excluded
  assert.deepEqual(summary.commitTypes.map((t) => t.name), ['Feature', 'Fix']);
  assert.equal(summary.topFiles[0].path, 'src/a.js');
  assert.equal(summary.topFiles[0].touches, 2);
});

test('classifies conventional and free-form subjects', () => {
  assert.equal(Local.classifyCommit('feat(api): new endpoint'), 'Feature');
  assert.equal(Local.classifyCommit('hotfix: prod crash'), 'Fix');
  assert.equal(Local.classifyCommit('Refactor the parser'), 'Refactor');
  assert.equal(Local.classifyCommit('random stuff'), 'Other');
});

test('favorite words skip stopwords', () => {
  const words = Local.favoriteWords(['add parser for config', 'config parser fix', 'the parser and the config']);
  assert.deepEqual(words.slice(0, 2).map((w) => w.word), ['config', 'parser']);
});

test('time estimate groups nearby commits into sessions', () => {
  const commits = [
    { date: '2026-01-01T10:00:00' },
    { date: '2026-01-01T10:20:00' },
    { date: '2026-01-01T18:00:00' },
  ];
  const est = Local.estimateTime(commits);
  assert.equal(est.sessions, 2);
  assert.ok(est.minutes >= 70);
  assert.equal(est.longestSessionMinutes, 45);
  assert.equal(est.longestSessionCommits, 2);
  assert.equal(est.avgCommitsPerSession, 1.5);
});

test('subjectStats computes conventional commit percentage and average length', () => {
  const s = Local.subjectStats(['feat(ui): add brutal cards', 'fix: crash on empty', 'random wip commit', 'docs: update readme']);
  assert.equal(s.conventionalPercent, 75);
  assert.ok(s.avgSubjectLength > 15);
});

test('anonymized repos never leak real names', () => {
  const anon = Local.anonymizedRepos(
    [{ name: 'secret-project', commits: 10, additions: 900, deletions: 100 }],
    2000,
  );
  assert.equal(anon[0].label, 'Project A');
  assert.equal(anon[0].sharePercent, 50);
  assert.ok(!JSON.stringify(anon).includes('secret-project'));
});
