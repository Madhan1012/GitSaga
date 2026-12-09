(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GitLocalStats = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const EXT_LANG = {
    '.js': 'JavaScript', '.mjs': 'JavaScript', '.cjs': 'JavaScript', '.jsx': 'JavaScript',
    '.ts': 'TypeScript', '.tsx': 'TypeScript', '.mts': 'TypeScript', '.cts': 'TypeScript',
    '.py': 'Python', '.go': 'Go', '.rs': 'Rust', '.java': 'Java', '.kt': 'Kotlin', '.kts': 'Kotlin',
    '.c': 'C', '.h': 'C', '.cpp': 'C++', '.cc': 'C++', '.cxx': 'C++', '.hpp': 'C++', '.hh': 'C++',
    '.cs': 'C#', '.rb': 'Ruby', '.php': 'PHP', '.swift': 'Swift', '.dart': 'Dart', '.lua': 'Lua',
    '.html': 'HTML', '.htm': 'HTML', '.css': 'CSS', '.scss': 'CSS', '.less': 'CSS',
    '.md': 'Markdown', '.markdown': 'Markdown', '.json': 'JSON', '.sh': 'Shell', '.bash': 'Shell',
    '.sql': 'SQL', '.vue': 'Vue', '.svelte': 'Svelte', '.scala': 'Scala', '.pl': 'Perl', '.r': 'R',
  };

  const EXCLUDED_DIRS = ['node_modules/', 'dist/', 'build/', 'target/', 'vendor/', '.git/', 'generated/', '__generated__/'];
  const EXCLUDED_FILES = new Set([
    'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'cargo.lock', 'go.sum',
    'poetry.lock', 'composer.lock', 'gemfile.lock', 'bun.lockb',
  ]);

  function isExcludedPath(filePath) {
    const p = filePath.replace(/\\/g, '/');
    const base = p.split('/').pop().toLowerCase();
    if (EXCLUDED_FILES.has(base)) return true;
    if (base.endsWith('.min.js') || base.endsWith('.min.css') || base.endsWith('.map')) return true;
    return EXCLUDED_DIRS.some((dir) => p.includes(dir) || p.startsWith(dir));
  }

  function languageForPath(filePath) {
    const match = /\.([a-z0-9]+)$/i.exec(filePath);
    if (!match) return null;
    return EXT_LANG[`.${match[1].toLowerCase()}`] || null;
  }

  function classifyCommit(subject) {
    const s = String(subject || '').trim();
    const conventional = /^(\w+)(\([^)]*\))?!?:/i.exec(s);
    if (conventional) {
      const type = conventional[1].toLowerCase();
      const map = {
        feat: 'Feature', feature: 'Feature', fix: 'Fix', bugfix: 'Fix', hotfix: 'Fix',
        refactor: 'Refactor', docs: 'Docs', documentation: 'Docs', test: 'Tests',
        chore: 'Chore', build: 'Chore', ci: 'Chore', style: 'Style', perf: 'Feature',
        revert: 'Fix', other: 'Other',
      };
      return map[type] || 'Other';
    }
    const lower = s.toLowerCase();
    if (/\b(fix|bug|hotfix|patch|resolve|broken|crash)\b/.test(lower)) return 'Fix';
    if (/\b(refactor|cleanup|clean up|simplify|rename|tidy)\b/.test(lower)) return 'Refactor';
    if (/\b(test|spec)\b/.test(lower)) return 'Tests';
    if (/\b(readme|docs?|documentation)\b/.test(lower)) return 'Docs';
    if (/\b(add|implement|introduce|feature|create|new)\b/.test(lower)) return 'Feature';
    return 'Other';
  }

  const STOPWORDS = new Set([
    'the', 'and', 'for', 'with', 'from', 'this', 'that', 'into', 'your', 'you', 'are', 'was',
    'were', 'been', 'have', 'has', 'had', 'will', 'can', 'all', 'any', 'not', 'but', 'change',
    'changed', 'changes', 'update', 'updated', 'updates', 'add', 'added', 'adding', 'fix',
    'fixed', 'fixes', 'make', 'made', 'use', 'used', 'using', 'new', 'first', 'initial',
  ]);

  function favoriteWords(subjects) {
    const counts = new Map();
    for (const subject of subjects || []) {
      const words = String(subject).toLowerCase().match(/[a-z][a-z'-]{2,}/g) || [];
      for (const word of words) {
        if (STOPWORDS.has(word)) continue;
        counts.set(word, (counts.get(word) || 0) + 1);
      }
    }
    return [...counts.entries()]
      .map(([word, count]) => ({ word, count }))
      .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word))
      .slice(0, 8);
  }

  function parseGitLog(text) {
    const commits = [];
    for (const record of String(text || '').split('\x1e')) {
      const trimmed = record.replace(/^\n+/, '');
      if (!trimmed.trim()) continue;
      const lines = trimmed.split('\n');
      const fields = lines[0].split('\x1f');
      if (fields.length < 5) continue;
      const [hash, date, authorName, authorEmail, subject] = fields;
      const files = [];
      for (const line of lines.slice(1)) {
        const m = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(line.trim());
        if (!m) continue;
        files.push({
          path: m[3],
          additions: m[1] === '-' ? 0 : Number(m[1]),
          deletions: m[2] === '-' ? 0 : Number(m[2]),
        });
      }
      commits.push({ hash, date, authorName, authorEmail, subject: subject || '', files });
    }
    return commits;
  }

  function estimateTime(commits) {
    const times = commits
      .map((c) => new Date(c.date).getTime())
      .filter((t) => !Number.isNaN(t))
      .sort((a, b) => a - b);
    let minutes = 0;
    let sessions = 0;
    let curSessionMin = 0;
    let curSessionCommits = 0;
    let curSessionStart = null;
    let longestSessionMinutes = 0;
    let longestSessionCommits = 0;
    let longestSessionDate = null;

    const finalize = () => {
      if (curSessionMin > longestSessionMinutes) {
        longestSessionMinutes = Math.round(curSessionMin);
        longestSessionCommits = curSessionCommits;
        longestSessionDate = curSessionStart ? new Date(curSessionStart).toISOString().slice(0, 10) : null;
      }
    };

    for (let i = 0; i < times.length; i += 1) {
      if (i === 0) {
        sessions = 1;
        minutes = 25;
        curSessionMin = 25;
        curSessionCommits = 1;
        curSessionStart = times[i];
        continue;
      }
      const gapMin = (times[i] - times[i - 1]) / 60000;
      if (gapMin > 45) {
        finalize();
        sessions += 1;
        minutes += 25;
        curSessionMin = 25;
        curSessionCommits = 1;
        curSessionStart = times[i];
      } else if (gapMin >= 0) {
        minutes += gapMin;
        curSessionMin += gapMin;
        curSessionCommits += 1;
      }
    }
    if (sessions > 0) finalize();

    const roundedMinutes = Math.round(minutes);
    return {
      minutes: roundedMinutes,
      hours: Math.round((minutes / 60) * 10) / 10,
      sessions,
      avgSessionMinutes: sessions ? Math.round(roundedMinutes / sessions) : 0,
      longestSessionMinutes,
      longestSessionCommits,
      longestSessionDate,
      avgCommitsPerSession: sessions ? Math.round((times.length / sessions) * 10) / 10 : 0,
    };
  }

  function subjectStats(subjects) {
    const list = (subjects || []).map((s) => String(s || '').trim()).filter(Boolean);
    if (!list.length) return { avgSubjectLength: 0, conventionalPercent: 0 };
    let totalLen = 0;
    let conventional = 0;
    for (const s of list) {
      totalLen += s.length;
      if (/^(feat|feature|fix|bugfix|hotfix|refactor|docs|documentation|test|chore|build|ci|style|perf|revert)(\([^)]*\))?!?:/i.test(s)) {
        conventional += 1;
      }
    }
    return {
      avgSubjectLength: Math.round(totalLen / list.length),
      conventionalPercent: Math.round((conventional / list.length) * 100),
    };
  }

  function summarizeCommits(allCommits, reposById) {
    const byHash = new Map();
    for (const commit of allCommits || []) {
      if (!byHash.has(commit.hash)) byHash.set(commit.hash, commit);
    }
    const commits = [...byHash.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)));

    let additions = 0;
    let deletions = 0;
    const touchedFiles = new Set();
    const fileStats = new Map();
    const langBytes = new Map();
    const typeCounts = new Map();
    const repoStats = new Map();
    const authorCounts = new Map();

    const ensureRepo = (id) => {
      if (!repoStats.has(id)) {
        repoStats.set(id, { id, name: reposById?.[id]?.name || id, commits: 0, additions: 0, deletions: 0 });
      }
      return repoStats.get(id);
    };

    for (const commit of commits) {
      const repo = ensureRepo(commit.repoId || 'unknown');
      repo.commits += 1;
      authorCounts.set(commit.authorEmail || commit.authorName, (authorCounts.get(commit.authorEmail || commit.authorName) || 0) + 1);
      typeCounts.set(classifyCommit(commit.subject), (typeCounts.get(classifyCommit(commit.subject)) || 0) + 1);

      for (const file of commit.files || []) {
        touchedFiles.add(file.path);
        additions += file.additions;
        deletions += file.deletions;
        repo.additions += file.additions;
        repo.deletions += file.deletions;
        const existing = fileStats.get(file.path) || { path: file.path, touches: 0, lines: 0 };
        existing.touches += 1;
        existing.lines += file.additions + file.deletions;
        fileStats.set(file.path, existing);
        if (!isExcludedPath(file.path)) {
          const lang = languageForPath(file.path);
          if (lang) langBytes.set(lang, (langBytes.get(lang) || 0) + file.additions + file.deletions);
        }
      }
    }

    const langTotal = [...langBytes.values()].reduce((a, b) => a + b, 0);
    const languages = [...langBytes.entries()]
      .map(([name, bytes]) => ({ name, bytes, percent: langTotal ? (bytes / langTotal) * 100 : 0 }))
      .sort((a, b) => b.bytes - a.bytes);

    const types = [...typeCounts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);

    const time = estimateTime(commits);
    const subjects = commits.map((c) => c.subject);
    const msgStats = subjectStats(subjects);
    const totalFileTouches = commits.reduce((sum, c) => sum + (c.files ? c.files.length : 0), 0);
    const nightCommits = commits.filter((c) => {
      const h = new Date(c.date).getHours();
      return h >= 22 || h < 5;
    });

    return {
      commits,
      totalCommits: commits.length,
      additions,
      deletions,
      netLines: additions - deletions,
      avgLinesPerCommit: commits.length ? Math.round((additions + deletions) / commits.length) : 0,
      avgFilesPerCommit: commits.length ? Math.round((totalFileTouches / commits.length) * 10) / 10 : 0,
      uniqueFiles: touchedFiles.size,
      topFiles: [...fileStats.values()].sort((a, b) => b.touches - a.touches || b.lines - a.lines).slice(0, 8),
      languages,
      commitTypes: types,
      repoStats: [...repoStats.values()].sort((a, b) => (b.additions + b.deletions) - (a.additions + a.deletions)),
      authorCounts: [...authorCounts.entries()].map(([author, count]) => ({ author, count })).sort((a, b) => b.count - a.count),
      favoriteWords: favoriteWords(subjects),
      subjects,
      avgSubjectLength: msgStats.avgSubjectLength,
      conventionalPercent: msgStats.conventionalPercent,
      firstCommitDate: commits[0]?.date || null,
      lastCommitDate: commits[commits.length - 1]?.date || null,
      latestNightCommit: nightCommits.length ? nightCommits[nightCommits.length - 1].date : null,
      ...time,
    };
  }

  function anonymizedRepos(repoStats, totalLines) {
    const labels = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const list = (repoStats || []).slice(0, 5);
    const totalCommits = (repoStats || []).reduce((s, r) => s + (r.commits || 0), 0);
    return list.map((repo, i) => ({
      label: `Project ${labels[i] || i + 1}`,
      commits: repo.commits,
      sharePercent: totalLines
        ? Math.round(((repo.additions + repo.deletions) / totalLines) * 100)
        : (totalCommits ? Math.round((repo.commits / totalCommits) * 100) : 0),
    }));
  }

  return {
    EXT_LANG, isExcludedPath, languageForPath, classifyCommit,
    favoriteWords, subjectStats, parseGitLog, estimateTime, summarizeCommits, anonymizedRepos,
  };
});
