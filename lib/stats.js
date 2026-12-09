(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GitStats = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  function parseDate(value) {
    if (!value) return null;
    const day = String(value).slice(0, 10);
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
    if (!match) {
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? null : date;
    }
    return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  }

  function dayDiff(a, b) {
    return Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / 86400000);
  }

  function normalizeDaily(input) {
    const byDate = new Map();
    for (const item of input || []) {
      const date = typeof item === 'string' ? item : item.date;
      const count = Number(typeof item === 'string' ? 1 : (item.count ?? item.contributionCount ?? 0)) || 0;
      if (!parseDate(date)) continue;
      const key = String(date).slice(0, 10);
      byDate.set(key, (byDate.get(key) || 0) + count);
    }
    return [...byDate.entries()]
      .map(([date, count]) => ({ date, count }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  function computeCalendar(input) {
    const daily = normalizeDaily(input);
    const total = daily.reduce((sum, d) => sum + d.count, 0);
    const activeDays = daily.filter((d) => d.count > 0).length;

    let longestStreak = 0;
    let longestStreakRange = null;
    let currentRun = 0;
    let runStart = null;
    let previous = null;
    let longestBreak = 0;
    let currentBreak = 0;
    let prevDay = null;
    for (const day of daily) {
      if (day.count <= 0) {
        currentRun = 0;
        runStart = null;
        previous = null;
        currentBreak = prevDay && dayDiff(prevDay, day.date) === 1 ? currentBreak + 1 : 1;
        longestBreak = Math.max(longestBreak, currentBreak);
        prevDay = day.date;
        continue;
      }
      currentBreak = 0;
      prevDay = day.date;
      if (previous && dayDiff(previous, day.date) === 1) {
        currentRun += 1;
      } else {
        currentRun = 1;
        runStart = day.date;
      }
      if (currentRun > longestStreak) {
        longestStreak = currentRun;
        longestStreakRange = { start: runStart, end: day.date };
      }
      previous = day.date;
    }

    const bestDay = daily.reduce((best, d) => (d.count > (best?.count || 0) ? d : best), null);
    const months = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, label: MONTHS[i], total: 0, activeDays: 0 }));
    const weekdays = Array.from({ length: 7 }, (_, i) => ({ day: i, label: WEEKDAYS[i], total: 0, activeDays: 0 }));
    const quarters = Array.from({ length: 4 }, (_, i) => ({ quarter: i + 1, label: `Q${i + 1}`, total: 0, activeDays: 0, percent: 0 }));
    const activeWeekKeys = new Set();
    const activeCounts = [];
    let daysWith10Plus = 0;

    for (const day of daily) {
      const date = parseDate(day.date);
      const monthIdx = date.getUTCMonth();
      const month = months[monthIdx];
      month.total += day.count;
      if (day.count > 0) month.activeDays += 1;
      const quarter = quarters[Math.floor(monthIdx / 3)];
      quarter.total += day.count;
      if (day.count > 0) quarter.activeDays += 1;
      const weekday = weekdays[date.getUTCDay()];
      weekday.total += day.count;
      if (day.count > 0) {
        weekday.activeDays += 1;
        activeCounts.push(day.count);
        if (day.count >= 10) daysWith10Plus += 1;
        const yearStart = Date.UTC(date.getUTCFullYear(), 0, 1);
        const dayOfYear = Math.floor((date.getTime() - yearStart) / 86400000);
        const weekNum = Math.floor((dayOfYear + new Date(yearStart).getUTCDay()) / 7);
        activeWeekKeys.add(`${date.getUTCFullYear()}-W${weekNum}`);
      }
    }

    for (const q of quarters) {
      q.percent = total ? Math.round((q.total / total) * 100) : 0;
    }
    activeCounts.sort((a, b) => a - b);
    const medianActiveDay = activeCounts.length
      ? (activeCounts.length % 2 === 1
        ? activeCounts[Math.floor(activeCounts.length / 2)]
        : Math.round(((activeCounts[activeCounts.length / 2 - 1] + activeCounts[activeCounts.length / 2]) / 2) * 10) / 10)
      : 0;
    const avgPerActiveDay = activeDays ? Math.round((total / activeDays) * 10) / 10 : 0;
    const consistencyPercent = daily.length ? Math.round((activeDays / daily.length) * 100) : 0;

    const bestMonth = months.reduce((best, m) => (m.total > (best?.total || 0) ? m : best), null);
    const nonZeroMonths = months.filter((m) => m.total > 0);
    const quietestMonth = (nonZeroMonths.length ? nonZeroMonths : months)
      .reduce((min, m) => (min === null || m.total < min.total ? m : min), null);
    const bestQuarter = quarters.reduce((best, q) => (q.total > (best?.total || 0) ? q : best), null);
    const bestWeekday = weekdays.reduce((best, w) => (w.total > (best?.total || 0) ? w : best), null);
    const quietestWeekday = weekdays.reduce((min, w) => (min === null || w.total < min.total ? w : min), null);
    const weekendTotal = weekdays[0].total + weekdays[6].total;

    return {
      daily, total, activeDays, longestStreak, longestStreakRange, longestBreak,
      bestDay, months, bestMonth, quietestMonth, quarters, bestQuarter,
      weekdays, bestWeekday, quietestWeekday,
      activeWeeks: activeWeekKeys.size,
      avgPerActiveDay,
      medianActiveDay,
      daysWith10Plus,
      consistencyPercent,
      weekendPercent: total ? Math.round((weekendTotal / total) * 100) : 0,
    };
  }

  function hourDistribution(isoDates) {
    const hours = Array.from({ length: 24 }, (_, i) => ({ hour: i, count: 0 }));
    let valid = 0;
    for (const value of isoDates || []) {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) continue;
      hours[date.getHours()].count += 1;
      valid += 1;
    }
    const night = hours.reduce((s, h) => s + ((h.hour >= 22 || h.hour < 5) ? h.count : 0), 0);
    const early = hours.reduce((s, h) => s + ((h.hour >= 5 && h.hour < 9) ? h.count : 0), 0);
    const morning = hours.reduce((s, h) => s + ((h.hour >= 5 && h.hour < 12) ? h.count : 0), 0);
    const afternoon = hours.reduce((s, h) => s + ((h.hour >= 12 && h.hour < 18) ? h.count : 0), 0);
    const evening = hours.reduce((s, h) => s + ((h.hour >= 18 && h.hour < 22) ? h.count : 0), 0);
    const workHours = hours.reduce((s, h) => s + ((h.hour >= 9 && h.hour < 18) ? h.count : 0), 0);
    const peak = hours.reduce((best, h) => (h.count > (best?.count || 0) ? h : best), null);
    const quietest = valid ? hours.reduce((min, h) => (min === null || h.count < min.count ? h : min), null) : null;
    const pct = (n) => (valid ? Math.round((n / valid) * 100) : 0);
    const workHoursPercent = pct(workHours);
    return {
      hours, valid,
      nightPercent: pct(night),
      earlyPercent: pct(early),
      workHoursPercent,
      afterHoursPercent: valid ? 100 - workHoursPercent : 0,
      peakHour: peak && peak.count ? peak.hour : null,
      quietestHour: quietest ? quietest.hour : null,
      timeBlocks: [
        { id: 'morning', label: 'Morning', range: '5 AM–11 AM', count: morning, percent: pct(morning) },
        { id: 'afternoon', label: 'Afternoon', range: '12 PM–5 PM', count: afternoon, percent: pct(afternoon) },
        { id: 'evening', label: 'Evening', range: '6 PM–9 PM', count: evening, percent: pct(evening) },
        { id: 'night', label: 'Late Night', range: '10 PM–4 AM', count: night, percent: pct(night) },
      ],
    };
  }

  function aggregateLanguages(repos) {
    const map = new Map();
    for (const repo of repos || []) {
      let entries = [];
      if (Array.isArray(repo.languages)) {
        entries = repo.languages.map((l) => [l.name, l.bytes || 0]);
      } else if (repo.languages && typeof repo.languages === 'object') {
        entries = Object.entries(repo.languages);
      } else if (repo.languages && Array.isArray(repo.languages.edges)) {
        entries = repo.languages.edges.map((e) => [e.node.name, e.size]);
      }
      for (const [name, bytes] of entries) {
        map.set(name, (map.get(name) || 0) + (Number(bytes) || 0));
      }
    }
    const total = [...map.values()].reduce((a, b) => a + b, 0);
    return [...map.entries()]
      .map(([name, bytes]) => ({ name, bytes, percent: total ? (bytes / total) * 100 : 0 }))
      .sort((a, b) => b.bytes - a.bytes);
  }

  function classifyPersona(stats) {
    const candidates = [];
    const add = (score, persona) => { if (score > 0) candidates.push({ score, persona }); };

    if (stats.commitSampleCount >= 20 && stats.nightPercent >= 30)
      add(stats.nightPercent, { id: 'night-owl', title: 'The Night Owl', tagline: 'The bugs never stood a chance after midnight.', color: '#8b7cf6' });
    if (stats.commitSampleCount >= 20 && stats.earlyPercent >= 25)
      add(stats.earlyPercent + 5, { id: 'early-bird', title: 'The Early Bird', tagline: 'Ships before the rest of the world wakes up.', color: '#f2c14e' });
    if (stats.weekendPercent >= 35)
      add(stats.weekendPercent, { id: 'weekend-warrior', title: 'The Weekend Warrior', tagline: 'Weekends are just weekdays with better coffee.', color: '#ff8a5c' });
    if (stats.longestStreak >= 60)
      add(40 + stats.longestStreak / 10, { id: 'marathoner', title: 'The Marathoner', tagline: 'One day at a time, all year long.', color: '#5cc8ff' });
    const namedLanguages = (stats.languages || []).filter((l) => l.percent >= 5).length;
    if (namedLanguages >= 4)
      add(45, { id: 'polyglot', title: 'The Polyglot', tagline: 'Fluent in more languages than most humans.', color: '#6ee7a0' });
    if (stats.pullRequestsMerged >= 75)
      add(55, { id: 'pr-machine', title: 'The PR Machine', tagline: 'Reviewers know you by first name.', color: '#ff6b9d' });

    const titles = (stats.pullRequestTitles || []).join(' ').toLowerCase();
    const bugWords = (titles.match(/\bfix\b|\bbug\b|hotfix|repair|patch\b/g) || []).length;
    if (stats.pullRequestTitles?.length >= 10 && bugWords / stats.pullRequestTitles.length >= 0.25)
      add(50, { id: 'bug-slayer', title: 'The Bug Slayer', tagline: 'Every red build fears your arrival.', color: '#ffb454' });
    if (stats.issuesClosed >= 50)
      add(48, { id: 'closer', title: 'The Issue Closer', tagline: 'Open issues go to your profile to retire.', color: '#7ee0d2' });

    candidates.sort((a, b) => b.score - a.score);
    if (candidates.length) return candidates[0].persona;
    if (stats.totalContributions >= 1000)
      return { id: 'rising-author', title: 'The Rising Saga Author', tagline: 'A long epic is clearly in progress.', color: '#9be15d' };
    if (stats.totalContributions > 0)
      return { id: 'first-chapter', title: 'The First Chapter', tagline: 'Every epic saga starts with a single commit.', color: '#9be15d' };
    return { id: 'blank-page', title: 'The Blank Page', tagline: 'Your saga is waiting for its first line.', color: '#9be15d' };
  }

  return { MONTHS, WEEKDAYS, parseDate, normalizeDaily, computeCalendar, hourDistribution, aggregateLanguages, classifyPersona };
});
