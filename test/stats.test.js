const test = require('node:test');
const assert = require('node:assert/strict');
const GitStats = require('../lib/stats.js');

test('longest streak spans month boundaries', () => {
  const cal = GitStats.computeCalendar([
    { date: '2026-01-30', count: 2 },
    { date: '2026-01-31', count: 1 },
    { date: '2026-02-01', count: 3 },
    { date: '2026-02-02', count: 0 },
    { date: '2026-02-03', count: 5 },
  ]);
  assert.equal(cal.total, 11);
  assert.equal(cal.longestStreak, 3);
  assert.equal(cal.activeDays, 4);
  assert.equal(cal.bestDay.date, '2026-02-03');
  assert.equal(cal.bestMonth.label, 'Feb');
});

test('weekend percent counts Saturday and Sunday only', () => {
  const cal = GitStats.computeCalendar([
    { date: '2026-01-03', count: 10 },
    { date: '2026-01-04', count: 10 },
    { date: '2026-01-05', count: 20 },
  ]);
  assert.equal(cal.weekendPercent, 50);
});

test('hour distribution detects night coding', () => {
  const dates = Array.from({ length: 20 }, (_, i) => `2026-01-01T0${i % 3}:15:00`);
  const dist = GitStats.hourDistribution(dates);
  assert.equal(dist.valid, 20);
  assert.ok(dist.nightPercent >= 30);
});

test('languages aggregate by bytes', () => {
  const langs = GitStats.aggregateLanguages([
    { languages: { JavaScript: 600, Python: 400 } },
    { languages: { JavaScript: 400, Rust: 600 } },
  ]);
  assert.equal(langs[0].name, 'JavaScript');
  assert.equal(langs[0].bytes, 1000);
  assert.equal(Math.round(langs[0].percent), 50);
});

test('persona: night owl wins with late commits', () => {
  const persona = GitStats.classifyPersona({
    commitSampleCount: 40, nightPercent: 60, earlyPercent: 0,
    weekendPercent: 10, longestStreak: 5, languages: [{ name: 'Go', percent: 100 }],
    pullRequestsMerged: 3, pullRequestTitles: [], issuesClosed: 0, totalContributions: 500,
  });
  assert.equal(persona.id, 'night-owl');
});

test('persona: first chapter for a quiet year', () => {
  const persona = GitStats.classifyPersona({
    commitSampleCount: 0, nightPercent: 0, earlyPercent: 0,
    weekendPercent: 0, longestStreak: 2, languages: [], pullRequestsMerged: 0,
    pullRequestTitles: [], issuesClosed: 0, totalContributions: 42,
  });
  assert.equal(persona.id, 'first-chapter');
});

test('calendar computes streak range, quarters, breaks, and power days', () => {
  const cal = GitStats.computeCalendar([
    { date: '2026-01-10', count: 12 },
    { date: '2026-01-11', count: 4 },
    { date: '2026-01-12', count: 0 },
    { date: '2026-01-13', count: 0 },
    { date: '2026-01-14', count: 0 },
    { date: '2026-04-02', count: 20 },
  ]);
  assert.deepEqual(cal.longestStreakRange, { start: '2026-01-10', end: '2026-01-11' });
  assert.equal(cal.longestBreak, 3);
  assert.equal(cal.daysWith10Plus, 2);
  assert.equal(cal.quarters[0].total, 16);
  assert.equal(cal.quarters[1].total, 20);
  assert.equal(cal.bestQuarter.label, 'Q2');
  assert.equal(cal.avgPerActiveDay, 12);
  assert.equal(cal.medianActiveDay, 12);
  assert.equal(cal.activeWeeks, 3);
});

test('hour distribution computes 4 time blocks and work vs after-hours split', () => {
  const dates = [
    '2026-01-01T07:00:00',
    '2026-01-01T10:00:00',
    '2026-01-01T14:00:00',
    '2026-01-01T23:00:00',
  ];
  const dist = GitStats.hourDistribution(dates);
  assert.equal(dist.timeBlocks.length, 4);
  assert.equal(dist.timeBlocks.find((b) => b.id === 'morning').count, 2);
  assert.equal(dist.timeBlocks.find((b) => b.id === 'afternoon').count, 1);
  assert.equal(dist.timeBlocks.find((b) => b.id === 'night').count, 1);
  assert.equal(dist.workHoursPercent, 50);
  assert.equal(dist.afterHoursPercent, 50);
});
