#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { execFile, execFileSync } = require('node:child_process');
const GitStats = require('../lib/stats.js');
const Local = require('../lib/localStats.js');
const { fmt, buildHtml } = require('../lib/report.js');


function parseArgs(argv) {
  const opts = {
    mode: 'github', // 'github' (default) | 'local'
    username: null,
    localPath: process.cwd(),
    root: process.cwd(), // legacy alias kept for local mode
    token: null,
    year: new Date().getFullYear(),
    author: null,
    all: false,
    json: false,
    out: null,
    noOpen: false,
    private: false,
    debug: false,
    port: 6014,
    help: false,
  };
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') opts.json = true;
    else if (arg === '--all') opts.all = true;
    else if (arg === '--no-open') opts.noOpen = true;
    else if (arg === '--private') opts.private = true;
    else if (arg === '--debug' || arg === '--seed') opts.debug = true;
    else if (arg === '--port') { opts.port = Number(argv[++i]); }
    else if (arg.startsWith('--port=')) opts.port = Number(arg.split('=')[1]);
    else if (arg === '-h' || arg === '--help') opts.help = true;
    else if (arg === '--local') {
      opts.mode = 'local';
      const next = argv[i + 1];
      if (next && !next.startsWith('-')) { opts.localPath = path.resolve(next); i += 1; }
    } else if (arg.startsWith('--local=')) {
      opts.mode = 'local';
      opts.localPath = path.resolve(arg.split('=').slice(1).join('='));
    } else if (arg === '--user' || arg === '--username') { opts.username = argv[++i].replace(/^@/, ''); }
    else if (arg.startsWith('--user=')) opts.username = arg.split('=').slice(1).join('=').replace(/^@/, '');
    else if (arg.startsWith('--username=')) opts.username = arg.split('=').slice(1).join('=').replace(/^@/, '');
    else if (arg === '--token') { opts.token = argv[++i]; }
    else if (arg.startsWith('--token=')) opts.token = arg.split('=').slice(1).join('=');
    else if (arg === '--year') opts.year = Number(argv[++i]);
    else if (arg.startsWith('--year=')) opts.year = Number(arg.split('=')[1]);
    else if (arg === '--author') opts.author = argv[++i];
    else if (arg.startsWith('--author=')) opts.author = arg.split('=').slice(1).join('=');
    else if (arg === '--out') opts.out = argv[++i];
    else if (arg.startsWith('--out=')) opts.out = arg.split('=')[1];
    else if (arg.startsWith('-')) throw new Error(`Unknown option: ${arg}`);
    else positional.push(arg);
  }
  if (positional.length && opts.mode !== 'local') {
    const candidate = positional[0];
    const resolved = path.resolve(candidate);
    const looksLikePath = candidate === '.' || candidate.includes('/') || candidate.includes('\\') ||
      (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory());
    if (looksLikePath) {
      // Keep '.' and folder paths in local mode for back-compat.
      opts.mode = 'local';
      opts.localPath = resolved;
    } else {
      opts.username = candidate.replace(/^@/, '');
    }
  }
  if (opts.mode === 'local') opts.root = opts.localPath;
  if (!Number.isInteger(opts.year) || opts.year < 2008 || opts.year > 2100) {
    throw new Error(`Invalid --year: ${opts.year}`);
  }
  if (!Number.isInteger(opts.port) || opts.port < 1 || opts.port > 65535) {
    throw new Error(`Invalid --port: ${opts.port}`);
  }
  return opts;
}

const HELP = `GitSaga — your year in code, told as a story

Usage (GitHub account — default):
  gitsaga <github-username> [options]
  npx -y github:<owner>/GitSaga <github-username> [options]
  gitsaga --user <username> [options]
  gitsaga [options]                (uses your logged-in 'gh' account, if any)

Usage (local git — fallback):
  gitsaga --local [path] [options]

Arguments:
  username             GitHub username to wrap. With --local, a repo path
                       or a folder scanned (3 levels) for repos instead.

Options:
  --user <name>        GitHub username (same as the positional argument)
  --token <token>      GitHub token for exact stats (or set GITHUB_TOKEN,
                       or just be logged in with 'gh auth login')
  --local [path]       Use local git history instead of the GitHub API
  --year <y>           Year to wrap (default: current year)
  --author <regex>     Local mode: only commits matching this author
  --all                Local mode: include every author
  --out <dir>          Output folder (default: ./gitsaga-report)
  --json               Print stats as JSON instead of opening the page
  --private            Hide repo names and file paths everywhere in the report
  --no-open            Don't auto-open the browser
  --debug              Serve a seed-data preview on http://localhost:6014
                       for visual debugging (no GitHub calls are made)
  --port <n>           Debug preview port (default: 6014)
  -h, --help           Show this help

GitHub mode reads the public GitHub API (exact contribution calendar with a
token; a labelled public estimate without one). Local mode reads only local
git log metadata. Reports are generated locally; nothing is uploaded.
`;


const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'target', 'vendor', '.git', '__pycache__']);

function findRepos(root) {
  const repos = [];
  const byId = {};
  const add = (dir) => {
    const id = dir;
    const name = path.basename(dir);
    const repo = { id, name, path: dir };
    repos.push(repo);
    byId[id] = repo;
  };
  const isBare = (dir) => fs.existsSync(path.join(dir, 'HEAD')) && fs.existsSync(path.join(dir, 'objects'));
  function scan(dir, depth) {
    if (fs.existsSync(path.join(dir, '.git')) || isBare(dir)) { add(dir); return; }
    if (depth >= 3) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
      scan(path.join(dir, entry.name), depth + 1);
    }
  }
  scan(root, 0);
  return { repos, byId };
}

function gitIdentity(repos) {
  const dirs = repos.length ? [repos[0].path] : [];
  const read = (args) => {
    try { return execFileSync('git', args, { encoding: 'utf8' }).trim(); } catch { return ''; }
  };
  for (const dir of dirs) {
    const email = read(['-C', dir, 'config', 'user.email']);
    const name = read(['-C', dir, 'config', 'user.name']);
    if (email || name) return { email, name };
  }
  return { email: read(['config', '--global', 'user.email']), name: read(['config', '--global', 'user.name']) };
}

function gitLog(repo, year) {
  const args = [
    '-C', repo.path, 'log', '--all',
    `--since=${year}-01-01`, `--until=${year}-12-31 23:59:59`,
    '--numstat', '--format=%x1e%H%x1f%aI%x1f%an%x1f%ae%x1f%s',
  ];
  try {
    const out = execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    return Local.parseGitLog(out).map((c) => ({ ...c, repoId: repo.id }));
  } catch (err) {
    if (err.stdout) return Local.parseGitLog(String(err.stdout)).map((c) => ({ ...c, repoId: repo.id }));
    throw new Error(`git log failed in ${repo.path}: ${err.message.split('\n')[0]}`);
  }
}

function filterAuthors(commits, repos, opts) {
  if (opts.all) return { commits, mode: 'all authors' };
  if (opts.author) {
    const re = new RegExp(opts.author, 'i');
    return { commits: commits.filter((c) => re.test(`${c.authorName} ${c.authorEmail}`)), mode: `author matching /${opts.author}/` };
  }
  const identity = gitIdentity(repos);
  if (identity.email || identity.name) {
    const email = identity.email.toLowerCase();
    const name = identity.name.toLowerCase();
    const filtered = commits.filter((c) =>
      (email && c.authorEmail.toLowerCase() === email) ||
      (name && c.authorName.toLowerCase() === name));
    if (filtered.length) {
      return { commits: filtered, mode: `git identity ${identity.email || identity.name}` };
    }
  }
  return { commits, mode: 'all authors (no matching git identity found — use --author to narrow)' };
}


function buildLocalStats(root, opts) {
  const { repos, byId } = findRepos(root);
  if (!repos.length) {
    throw new Error(`No git repositories found under ${root}. Point GitSaga at a repo or a folder containing repos.`);
  }
  const warnings = [];
  let all = [];
  for (const repo of repos) {
    try { all = all.concat(gitLog(repo, opts.year)); }
    catch (err) { warnings.push(err.message); }
  }
  const { commits, mode } = filterAuthors(all, repos, opts);
  const summary = Local.summarizeCommits(commits, byId);

  const daily = GitStats.normalizeDaily(summary.commits.map((c) => ({ date: String(c.date).slice(0, 10), count: 1 })));
  const cal = GitStats.computeCalendar(daily);
  const hours = GitStats.hourDistribution(summary.commits.map((c) => c.date));

  const personaInput = {
    commitSampleCount: hours.valid,
    nightPercent: hours.nightPercent,
    earlyPercent: hours.earlyPercent,
    weekendPercent: cal.weekendPercent,
    longestStreak: cal.longestStreak,
    languages: summary.languages,
    pullRequestsMerged: 0,
    pullRequestTitles: summary.subjects,
    issuesClosed: 0,
    totalContributions: summary.totalCommits,
  };
  const persona = GitStats.classifyPersona(personaInput);

  const totalLines = summary.additions + summary.deletions;
  const repoLabels = new Map(summary.repoStats.map((r, i) => [r.id, `Project ${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[i] || i + 1}`]));
  const anonRepos = Local.anonymizedRepos(summary.repoStats, totalLines);
  const fileLabels = new Map(summary.topFiles.map((f, i) => [f.path, `File ${i + 1}`]));

  const displayRepos = summary.repoStats.map((r) => ({
    name: opts.private ? repoLabels.get(r.id) : r.name,
    commits: r.commits,
    additions: r.additions,
    deletions: r.deletions,
  }));
  const displayFiles = summary.topFiles.map((f) => ({
    path: opts.private ? fileLabels.get(f.path) : f.path,
    touches: f.touches,
    lines: f.lines,
  }));

  return {
    source: 'local',
    user: null,
    pullRequestsMerged: 0,
    pullRequestsCreated: 0,
    issuesCreated: 0,
    issuesClosed: 0,
    reviews: 0,
    totalStars: 0,
    linesLabel: 'Lines',
    shareBasis: 'by lines changed',
    year: opts.year,
    private: opts.private,
    authorMode: mode,
    reposScanned: repos.length,
    warnings,
    totalCommits: summary.totalCommits,
    totalContributions: summary.totalCommits,
    additions: summary.additions,
    deletions: summary.deletions,
    netLines: summary.netLines,
    avgLinesPerCommit: summary.avgLinesPerCommit,
    avgFilesPerCommit: summary.avgFilesPerCommit,
    uniqueFiles: summary.uniqueFiles,
    estimatedHours: summary.hours,
    estimatedMinutes: summary.minutes,
    sessions: summary.sessions,
    avgSessionMinutes: summary.avgSessionMinutes,
    longestSessionMinutes: summary.longestSessionMinutes,
    longestSessionCommits: summary.longestSessionCommits,
    longestSessionDate: summary.longestSessionDate,
    avgCommitsPerSession: summary.avgCommitsPerSession,
    activeDays: cal.activeDays,
    activeWeeks: cal.activeWeeks,
    consistencyPercent: cal.consistencyPercent,
    avgPerActiveDay: cal.avgPerActiveDay,
    medianActiveDay: cal.medianActiveDay,
    daysWith10Plus: cal.daysWith10Plus,
    longestStreak: cal.longestStreak,
    longestStreakRange: cal.longestStreakRange,
    longestBreak: cal.longestBreak,
    bestDay: cal.bestDay,
    bestMonth: cal.bestMonth,
    quietestMonth: cal.quietestMonth,
    months: cal.months,
    quarters: cal.quarters,
    bestQuarter: cal.bestQuarter,
    weekdays: cal.weekdays,
    bestWeekday: cal.bestWeekday,
    quietestWeekday: cal.quietestWeekday,
    weekendPercent: cal.weekendPercent,
    daily: cal.daily,
    languages: summary.languages,
    commitTypes: summary.commitTypes,
    avgSubjectLength: summary.avgSubjectLength,
    conventionalPercent: summary.conventionalPercent,
    favoriteWords: summary.favoriteWords,
    topFiles: displayFiles,
    repoStats: displayRepos,
    firstCommitDate: summary.firstCommitDate,
    lastCommitDate: summary.lastCommitDate,
    latestNightCommit: summary.latestNightCommit,
    peakHour: hours.peakHour,
    quietestHour: hours.quietestHour,
    nightPercent: hours.nightPercent,
    earlyPercent: hours.earlyPercent,
    workHoursPercent: hours.workHoursPercent,
    afterHoursPercent: hours.afterHoursPercent,
    timeBlocks: hours.timeBlocks,
    hourCounts: hours.hours,
    commitSampleCount: hours.valid,
    topAuthor: summary.authorCounts[0] || null,
    subjects: opts.private ? [] : summary.subjects,
    persona,
    shareProjects: anonRepos,
  };
}


function resolveToken(opts) {
  if (opts.token) return opts.token;
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN;
  try {
    const token = execFileSync('gh', ['auth', 'token'], { encoding: 'utf8' }).trim();
    if (token) return token;
  } catch { }
  return '';
}

async function resolveUsername(opts) {
  if (opts.username) return opts.username;
  if (process.env.GITHUB_USER) return process.env.GITHUB_USER;
  if (process.env.GH_USER) return process.env.GH_USER;
  try {
    const login = execFileSync('gh', ['api', 'user', '--jq', '.login'], { encoding: 'utf8' }).trim();
    if (login) return login;
  } catch { }
  throw new Error('No GitHub username given. Usage: gitsaga <github-username> (or log in with `gh auth login`, or set GITHUB_USER).');
}

function ghHeaders(token) {
  const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'GitSaga/1.0' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function ghFetchJson(url, token) {
  const res = await fetch(url, { headers: ghHeaders(token) });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const hint = res.status === 403 || res.status === 429
      ? 'GitHub rate limit reached — add a token with --token, GITHUB_TOKEN, or `gh auth login`.'
      : '';
    const err = new Error(data?.message || `GitHub request failed (${res.status}). ${hint}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

async function ghSearch(query, token, perPage = 1) {
  return ghFetchJson(`https://api.github.com/search/issues?q=${encodeURIComponent(query)}&per_page=${perPage}`, token);
}

async function githubSearchData(login, year, token) {
  const range = `${year}-01-01..${year}-12-31`;
  const settled = await Promise.allSettled([
    ghSearch(`author:${login} type:pr created:${range}`, token),
    ghSearch(`author:${login} type:pr merged:${range}`, token, 100),
    ghSearch(`author:${login} type:issue created:${range}`, token),
    ghSearch(`author:${login} type:issue closed:${range}`, token),
  ]);
  const val = (i, fallback = 0) => (settled[i].status === 'fulfilled' ? settled[i].value : fallback);
  const merged = val(1, { total_count: 0, items: [] });
  return {
    pullRequestsCreated: val(0, { total_count: 0 }).total_count || 0,
    pullRequestsMerged: merged.total_count || 0,
    pullRequestTitles: (merged.items || []).map((i) => i.title),
    issuesCreated: val(2, { total_count: 0 }).total_count || 0,
    issuesClosed: val(3, { total_count: 0 }).total_count || 0,
  };
}

async function githubCommitSample(login, year, token, pages = 2) {
  const range = `${year}-01-01..${year}-12-31`;
  const items = [];
  let total = 0;
  for (let page = 1; page <= pages; page += 1) {
    try {
      const data = await ghFetchJson(
        `https://api.github.com/search/commits?q=${encodeURIComponent(`author:${login} author-date:${range}`)}&per_page=100&page=${page}&sort=author-date&order=desc`,
        token,
      );
      total = data.total_count || total;
      for (const item of data.items || []) {
        items.push({
          sha: item.sha,
          date: item.commit?.author?.date || null,
          subject: String(item.commit?.message || '').split('\n')[0],
          repo: item.repository?.full_name || '',
        });
      }
      if (!data.items || data.items.length < 100) break;
    } catch { break; }
  }
  return { total, items };
}

async function githubCommitDetails(items, token, limit = 30) {
  if (!token || !items.length) return null;
  const settled = await Promise.allSettled(
    items.slice(0, limit).map((item) =>
      ghFetchJson(`https://api.github.com/repos/${item.repo}/commits/${item.sha}`, token)),
  );
  const fileStats = new Map();
  let additions = 0;
  let deletions = 0;
  let ok = 0;
  for (const result of settled) {
    if (result.status !== 'fulfilled') continue;
    ok += 1;
    additions += result.value.stats?.additions || 0;
    deletions += result.value.stats?.deletions || 0;
    for (const file of result.value.files || []) {
      const existing = fileStats.get(file.filename) || { path: file.filename, touches: 0, lines: 0 };
      existing.touches += 1;
      existing.lines += (file.additions || 0) + (file.deletions || 0);
      fileStats.set(file.filename, existing);
    }
  }
  if (!ok) return null;
  return {
    additions, deletions,
    uniqueFiles: fileStats.size,
    sampled: ok,
    topFiles: [...fileStats.values()].sort((a, b) => b.touches - a.touches || b.lines - a.lines).slice(0, 8),
  };
}

const GITHUB_GRAPHQL = `
  query($login: String!, $from: DateTime!, $to: DateTime!) {
    user(login: $login) {
      name login avatarUrl url bio createdAt
      followers { totalCount }
      following { totalCount }
      contributionsCollection(from: $from, to: $to) {
        totalCommitContributions totalIssueContributions
        totalPullRequestContributions totalPullRequestReviewContributions
        restrictedContributionsCount
        contributionCalendar { totalContributions weeks { contributionDays { date contributionCount } } }
        commitContributionsByRepository(maxRepositories: 100) {
          repository { name nameWithOwner url description stargazerCount forkCount primaryLanguage { name } updatedAt }
          contributions(first: 1) { totalCount }
        }
        repositoryContributionsByRepository(maxRepositories: 100) {
          repository { name nameWithOwner url description stargazerCount forkCount primaryLanguage { name } updatedAt }
          contributions(first: 1) { totalCount }
        }
      }
      repositories(ownerAffiliations: OWNER, first: 100, orderBy: { field: STARGAZERS, direction: DESC }) {
        totalCount
        nodes {
          name nameWithOwner url description stargazerCount forkCount primaryLanguage { name } updatedAt
          languages(first: 10) { edges { size node { name } } }
        }
      }
    }
  }`;

function classifyCounts(texts) {
  const counts = new Map();
  for (const text of texts || []) {
    const type = Local.classifyCommit(text);
    counts.set(type, (counts.get(type) || 0) + 1);
  }
  return [...counts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
}

async function buildGitHubStats(opts) {
  const token = resolveToken(opts);
  const login = await resolveUsername(opts);
  const year = opts.year;
  const warnings = [];

  let user;
  let daily = [];
  let totalContributions = 0;
  let commitsTotal = 0;
  let reviews = 0;
  let languages = [];
  let repoStatsRaw = [];
  let totalStars = 0;
  let publicRepos = 0;

  if (token) {
    const res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: GITHUB_GRAPHQL,
        variables: { login, from: `${year}-01-01T00:00:00Z`, to: `${year}-12-31T23:59:59Z` },
      }),
    });
    const payload = await res.json().catch(() => null);
    if (!res.ok) throw new Error(payload?.message || `GitHub GraphQL failed (${res.status}). Check your token.`);
    const ghUser = payload.data?.user;
    if (!ghUser) throw new Error(`GitHub user “${login}” was not found. Check the spelling.`);
    user = {
      login: ghUser.login, name: ghUser.name || ghUser.login, avatar: ghUser.avatarUrl || '',
      url: ghUser.url, bio: ghUser.bio || '', followers: ghUser.followers?.totalCount || 0,
      following: ghUser.following?.totalCount || 0, publicRepos: ghUser.repositories?.totalCount || 0,
      createdAt: ghUser.createdAt || null, profileUrl: ghUser.url || '',
    };
    publicRepos = user.publicRepos;
    const collection = ghUser.contributionsCollection || {};
    daily = (collection.contributionCalendar?.weeks || []).flatMap((w) => w.contributionDays || [])
      .map((d) => ({ date: d.date, count: d.contributionCount }));
    totalContributions = collection.contributionCalendar?.totalContributions || 0;
    commitsTotal = collection.totalCommitContributions || 0;
    reviews = collection.totalPullRequestReviewContributions || 0;

    const repoMap = new Map();
    const addContributed = (entries) => {
      for (const entry of entries || []) {
        const repo = entry.repository;
        const existing = repoMap.get(repo.nameWithOwner) || { repo, contributions: 0 };
        existing.contributions += entry.contributions?.totalCount || 0;
        repoMap.set(repo.nameWithOwner, existing);
      }
    };
    addContributed(collection.commitContributionsByRepository);
    addContributed(collection.repositoryContributionsByRepository);
    repoStatsRaw = [...repoMap.values()]
      .sort((a, b) => b.contributions - a.contributions)
      .map(({ repo, contributions }) => ({
        id: repo.nameWithOwner, name: repo.name, fullName: repo.nameWithOwner, url: repo.url,
        commits: contributions, additions: 0, deletions: 0,
        stars: repo.stargazerCount || 0, forks: repo.forkCount || 0,
        language: repo.primaryLanguage?.name || '', description: repo.description || '',
        contributions,
      }));

    const langWeights = new Map();
    for (const repo of repoStatsRaw) {
      if (repo.language) langWeights.set(repo.language, (langWeights.get(repo.language) || 0) + repo.contributions);
    }
    if (langWeights.size) {
      const total = [...langWeights.values()].reduce((a, b) => a + b, 0);
      languages = [...langWeights.entries()]
        .map(([name, bytes]) => ({ name, bytes, percent: total ? (bytes / total) * 100 : 0 }))
        .sort((a, b) => b.bytes - a.bytes);
    }
    totalStars = (ghUser.repositories?.nodes || []).reduce((s, r) => s + (r.stargazerCount || 0), 0);
    if (!languages.length) {
      const owned = (ghUser.repositories?.nodes || []).map((repo) => ({
        name: repo.name,
        languages: Object.fromEntries((repo.languages?.edges || []).map((e) => [e.node.name, e.size])),
      }));
      languages = GitStats.aggregateLanguages(owned);
    }
  } else {
    warnings.push('No token found — using a public-data estimate. Add --token, set GITHUB_TOKEN, or run `gh auth login` for exact totals.');
    const raw = await ghFetchJson(`https://api.github.com/users/${encodeURIComponent(login)}`, '').catch((err) => {
      if (err.status === 404) throw new Error(`GitHub user “${login}” was not found. Check the spelling.`);
      throw err;
    });
    user = {
      login: raw.login, name: raw.name || raw.login, avatar: raw.avatar_url || '', url: raw.html_url,
      bio: raw.bio || '', followers: raw.followers || 0, following: raw.following || 0,
      publicRepos: raw.public_repos || 0, createdAt: raw.created_at || null, profileUrl: raw.html_url,
    };
    publicRepos = user.publicRepos;

    try {
      const cal = await fetch(`https://github-contributions-api.joshuakgoldberg.com/api/v1/${encodeURIComponent(login)}?y=${year}`)
        .then((r) => (r.ok ? r.json() : null));
      if (cal) daily = GitStats.normalizeDaily(cal.contributions || cal.data || []);
    } catch { daily = []; }

    const repos = await ghFetchJson(
      `https://api.github.com/users/${encodeURIComponent(login)}/repos?per_page=100&sort=pushed&direction=desc`, '',
    ).catch(() => []);
    const byStars = [...repos].sort((a, b) => (b.stargazers_count || 0) - (a.stargazers_count || 0));
    totalStars = repos.reduce((s, r) => s + (r.stargazers_count || 0), 0);
    const langRepos = await Promise.allSettled(
      byStars.slice(0, 30).map(async (repo) => ({
        name: repo.name,
        languages: await ghFetchJson(repo.languages_url, ''),
      })),
    ).then((r) => r.filter((x) => x.status === 'fulfilled').map((x) => x.value));
    languages = GitStats.aggregateLanguages(langRepos);
    repoStatsRaw = byStars.slice(0, 10).map((repo) => ({
      id: repo.full_name, name: repo.name, fullName: repo.full_name, url: repo.html_url,
      commits: 0, additions: 0, deletions: 0, stars: repo.stargazers_count || 0,
      forks: repo.forks_count || 0, language: repo.language || '', description: repo.description || '',
      contributions: 0,
    }));
  }

  const search = await githubSearchData(login, year, token);
  const sample = await githubCommitSample(login, year, token, 2);
  const sampleByRepo = new Map();
  for (const item of sample.items) {
    if (item.repo) sampleByRepo.set(item.repo, (sampleByRepo.get(item.repo) || 0) + 1);
  }
  for (const repo of repoStatsRaw) {
    if (!repo.commits) repo.commits = sampleByRepo.get(repo.fullName || repo.id) || 0;
  }
  if (!commitsTotal) commitsTotal = sample.total;
  const details = await githubCommitDetails(sample.items, token, 30);

  if (!daily.length && sample.items.length) {
    daily = GitStats.normalizeDaily(sample.items.map((i) => ({ date: String(i.date).slice(0, 10), count: 1 })));
  }
  if (!totalContributions) {
    totalContributions = daily.reduce((s, d) => s + d.count, 0) || (commitsTotal + search.pullRequestsCreated + search.issuesCreated);
  }

  const cal = GitStats.computeCalendar(daily);
  const sampleDates = sample.items.map((i) => i.date).filter(Boolean);
  const hours = GitStats.hourDistribution(sampleDates);
  const timeEst = Local.estimateTime(sample.items.map((i) => ({ date: i.date })));
  const subjects = sample.items.map((i) => i.subject).filter(Boolean);
  const allTexts = [...subjects, ...search.pullRequestTitles];
  const msgStats = Local.subjectStats(allTexts);

  const repoLabels = new Map(repoStatsRaw.map((r, i) => [r.id, `Project ${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[i] || i + 1}`]));
  const displayRepos = repoStatsRaw.map((r) => ({
    name: opts.private ? repoLabels.get(r.id) : (r.fullName || r.name),
    commits: r.commits,
    additions: r.additions || 0,
    deletions: r.deletions || 0,
    stars: r.stars || 0,
    language: r.language || '',
    description: r.description || '',
    url: r.url || '',
  }));
  const displayFiles = details ? details.topFiles.map((f, i) => ({
    path: opts.private ? `File ${i + 1}` : f.path, touches: f.touches, lines: f.lines,
  })) : [];

  const accountAgeYears = user.createdAt
    ? Math.round(Math.max(0, (new Date(year, 11, 31) - new Date(user.createdAt)) / (365.25 * 86400000)) * 10) / 10
    : 0;
  const avgLinesPerCommit = details && details.sampled
    ? Math.round((details.additions + details.deletions) / details.sampled)
    : null;
  const avgFilesPerCommit = details && details.sampled
    ? Math.round((details.uniqueFiles / details.sampled) * 10) / 10
    : null;

  const stats = {
    source: 'github',
    user: { ...user, source: token ? 'GitHub GraphQL' : 'GitHub public estimate' },
    accountAgeYears,
    year,
    private: opts.private,
    authorMode: `GitHub API @${user.login}${token ? ' (exact, with token)' : ' (public estimate — add a token for exact totals)'}`,
    reposScanned: Math.max(1, repoStatsRaw.length),
    warnings,
    totalCommits: commitsTotal,
    totalContributions,
    additions: details ? details.additions : null,
    deletions: details ? details.deletions : null,
    netLines: details ? details.additions - details.deletions : null,
    avgLinesPerCommit,
    avgFilesPerCommit,
    linesSampled: details ? details.sampled : 0,
    uniqueFiles: details ? details.uniqueFiles : null,
    estimatedHours: timeEst.hours,
    estimatedMinutes: timeEst.minutes,
    sessions: timeEst.sessions,
    avgSessionMinutes: timeEst.avgSessionMinutes,
    longestSessionMinutes: timeEst.longestSessionMinutes,
    longestSessionCommits: timeEst.longestSessionCommits,
    longestSessionDate: timeEst.longestSessionDate,
    avgCommitsPerSession: timeEst.avgCommitsPerSession,
    activeDays: cal.activeDays,
    activeWeeks: cal.activeWeeks,
    consistencyPercent: cal.consistencyPercent,
    avgPerActiveDay: cal.avgPerActiveDay,
    medianActiveDay: cal.medianActiveDay,
    daysWith10Plus: cal.daysWith10Plus,
    longestStreak: cal.longestStreak,
    longestStreakRange: cal.longestStreakRange,
    longestBreak: cal.longestBreak,
    bestDay: cal.bestDay,
    bestMonth: cal.bestMonth,
    quietestMonth: cal.quietestMonth,
    months: cal.months,
    quarters: cal.quarters,
    bestQuarter: cal.bestQuarter,
    weekdays: cal.weekdays,
    bestWeekday: cal.bestWeekday,
    quietestWeekday: cal.quietestWeekday,
    weekendPercent: cal.weekendPercent,
    daily: cal.daily,
    languages,
    languagesBasis: token ? 'weighted by contributions to each repo\'s primary language' : 'across your top repositories',
    commitTypes: classifyCounts(allTexts),
    avgSubjectLength: msgStats.avgSubjectLength,
    conventionalPercent: msgStats.conventionalPercent,
    favoriteWords: Local.favoriteWords(allTexts),
    topFiles: displayFiles,
    repoStats: displayRepos,
    pullRequestsMerged: search.pullRequestsMerged,
    pullRequestsCreated: search.pullRequestsCreated,
    issuesCreated: search.issuesCreated,
    issuesClosed: search.issuesClosed,
    reviews,
    totalStars,
    publicRepos,
    firstCommitDate: sampleDates.length ? [...sampleDates].sort()[0] : (cal.daily.find((d) => d.count > 0)?.date || null),
    lastCommitDate: sampleDates.length ? [...sampleDates].sort().pop() : null,
    latestNightCommit: (() => {
      const nights = sample.items.filter((i) => { const h = new Date(i.date).getHours(); return h >= 22 || h < 5; });
      return nights.length ? nights[nights.length - 1].date : null;
    })(),
    peakHour: hours.peakHour,
    quietestHour: hours.quietestHour,
    nightPercent: hours.nightPercent,
    earlyPercent: hours.earlyPercent,
    workHoursPercent: hours.workHoursPercent,
    afterHoursPercent: hours.afterHoursPercent,
    timeBlocks: hours.timeBlocks,
    hourCounts: hours.hours,
    commitSampleCount: hours.valid,
    topAuthor: null,
    subjects: opts.private ? [] : subjects,
    shareBasis: token ? 'by contributions' : 'by sampled commits',
  };
  stats.persona = GitStats.classifyPersona({
    commitSampleCount: hours.valid,
    nightPercent: hours.nightPercent,
    earlyPercent: hours.earlyPercent,
    weekendPercent: cal.weekendPercent,
    longestStreak: cal.longestStreak,
    languages: stats.languages,
    pullRequestsMerged: stats.pullRequestsMerged,
    pullRequestTitles: search.pullRequestTitles,
    issuesClosed: stats.issuesClosed,
    totalContributions: stats.totalContributions,
  });
  const shareInput = token
    ? [...repoStatsRaw].sort((a, b) => b.commits - a.commits).map((r) => ({ ...r, additions: 0, deletions: 0 }))
    : [...sampleByRepo.entries()]
        .map(([name, commits]) => ({ name, commits, additions: 0, deletions: 0 }))
        .sort((a, b) => b.commits - a.commits);
  stats.shareProjects = Local.anonymizedRepos(shareInput, 0);
  return stats;
}

async function buildStats(opts) {
  if (opts.mode === 'local') return buildLocalStats(opts.localPath, opts);
  return buildGitHubStats(opts);
}


function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a += 0x6D2B79F5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildSeedStats(opts) {
  const year = opts.year;
  const rand = mulberry32(20261209 + year);
  const start = Date.UTC(year, 0, 1);
  const daysInYear = Math.round((Date.UTC(year, 11, 31) - start) / 86400000) + 1;

  const daily = [];
  for (let i = 0; i < daysInYear; i += 1) {
    const date = new Date(start + i * 86400000);
    const weekday = date.getUTCDay();
    const weekend = weekday === 0 || weekday === 6;
    let count = Math.round((weekend ? 2 : 5) + Math.sin((i / daysInYear) * Math.PI * 2) * 2 + rand() * 9);
    if (rand() < 0.16) count = 0;
    if (i >= 120 && i <= 151) count = Math.max(count, 3);
    if (i === 210) count = 47;
    daily.push({ date: date.toISOString().slice(0, 10), count: Math.max(0, count) });
  }

  const sampleDates = [];
  for (let i = 0; i < 240; i += 1) {
    const day = Math.floor(rand() * daysInYear);
    const roll = rand();
    const hour = roll < 0.35 ? [22, 23, 0, 1, 2, 3, 4][Math.floor(rand() * 7)]
      : roll < 0.55 ? 5 + Math.floor(rand() * 4)
        : 9 + Math.floor(rand() * 10);
    const minute = Math.floor(rand() * 60);
    const date = new Date(start + day * 86400000).toISOString().slice(0, 10);
    sampleDates.push(`${date}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00`);
  }

  const cal = GitStats.computeCalendar(daily);
  const hours = GitStats.hourDistribution(sampleDates);
  const timeEst = Local.estimateTime(sampleDates.map((date) => ({ date })));
  const repoStats = [
    { name: 'gitsaga', commits: 512, additions: 28410, deletions: 11240, stars: 1640, language: 'TypeScript' },
    { name: 'seed-api', commits: 231, additions: 12180, deletions: 4860, stars: 720, language: 'Go' },
    { name: 'dotfiles', commits: 118, additions: 4020, deletions: 2210, stars: 318, language: 'Shell' },
    { name: 'weekend-game', commits: 33, additions: 3600, deletions: 1030, stars: 163, language: 'Rust' },
  ];
  const totalLines = repoStats.reduce((s, r) => s + r.additions + r.deletions, 0);
  const languages = [
    { name: 'TypeScript', bytes: 42000, percent: 42 },
    { name: 'JavaScript', bytes: 23000, percent: 23 },
    { name: 'Python', bytes: 15000, percent: 15 },
    { name: 'Go', bytes: 12000, percent: 12 },
    { name: 'Rust', bytes: 8000, percent: 8 },
  ];
  const nightSorted = sampleDates.filter((d) => {
    const h = new Date(d).getHours();
    return h >= 22 || h < 5;
  }).sort();

  const stats = {
    source: 'seed',
    user: {
      login: 'saga-seed', name: 'Saga Seed', avatar: '', url: '', profileUrl: '',
      bio: 'Seed data for visual debugging. No network calls are made in debug mode.',
      followers: 1284, following: 96, publicRepos: 42, createdAt: '2019-04-01T00:00:00Z',
      source: 'seed data',
    },
    accountAgeYears: 7,
    year,
    private: opts.private,
    authorMode: 'Seed data (debug preview — no GitHub calls)',
    reposScanned: repoStats.length,
    warnings: [],
    totalCommits: 894,
    totalContributions: cal.total,
    additions: 48210,
    deletions: 19340,
    netLines: 28870,
    avgLinesPerCommit: Math.round((48210 + 19340) / 894),
    avgFilesPerCommit: 2.8,
    linesSampled: 0,
    uniqueFiles: 312,
    estimatedHours: timeEst.hours,
    estimatedMinutes: timeEst.minutes,
    sessions: timeEst.sessions,
    avgSessionMinutes: timeEst.avgSessionMinutes,
    longestSessionMinutes: timeEst.longestSessionMinutes,
    longestSessionCommits: timeEst.longestSessionCommits,
    longestSessionDate: timeEst.longestSessionDate,
    avgCommitsPerSession: timeEst.avgCommitsPerSession,
    activeDays: cal.activeDays,
    activeWeeks: cal.activeWeeks,
    consistencyPercent: cal.consistencyPercent,
    avgPerActiveDay: cal.avgPerActiveDay,
    medianActiveDay: cal.medianActiveDay,
    daysWith10Plus: cal.daysWith10Plus,
    longestStreak: cal.longestStreak,
    longestStreakRange: cal.longestStreakRange,
    longestBreak: cal.longestBreak,
    bestDay: cal.bestDay,
    bestMonth: cal.bestMonth,
    quietestMonth: cal.quietestMonth,
    months: cal.months,
    quarters: cal.quarters,
    bestQuarter: cal.bestQuarter,
    weekdays: cal.weekdays,
    bestWeekday: cal.bestWeekday,
    quietestWeekday: cal.quietestWeekday,
    weekendPercent: cal.weekendPercent,
    daily: cal.daily,
    languages,
    languagesBasis: 'seed data',
    commitTypes: [
      { name: 'Feature', count: 412 }, { name: 'Fix', count: 238 },
      { name: 'Refactor', count: 96 }, { name: 'Tests', count: 74 },
      { name: 'Docs', count: 41 }, { name: 'Chore', count: 33 },
    ],
    avgSubjectLength: 46,
    conventionalPercent: 74,
    favoriteWords: [
      { word: 'parser', count: 88 }, { word: 'story', count: 71 },
      { word: 'cache', count: 54 }, { word: 'theme', count: 37 },
      { word: 'heatmap', count: 29 }, { word: 'canvas', count: 24 },
    ],
    topFiles: [
      { path: 'src/story/player.ts', touches: 64, lines: 5120 },
      { path: 'src/data/github.ts', touches: 51, lines: 4330 },
      { path: 'src/cards/share-card.ts', touches: 38, lines: 2960 },
      { path: 'src/theme/brutal.css', touches: 29, lines: 1840 },
      { path: 'README.md', touches: 22, lines: 1180 },
    ],
    repoStats,
    pullRequestsMerged: 176,
    pullRequestsCreated: 231,
    issuesCreated: 89,
    issuesClosed: 64,
    reviews: 143,
    totalStars: 2841,
    publicRepos: 42,
    firstCommitDate: [...sampleDates].sort()[0] || null,
    lastCommitDate: [...sampleDates].sort().pop() || null,
    latestNightCommit: nightSorted[nightSorted.length - 1] || null,
    peakHour: hours.peakHour,
    quietestHour: hours.quietestHour,
    nightPercent: hours.nightPercent,
    earlyPercent: hours.earlyPercent,
    workHoursPercent: hours.workHoursPercent,
    afterHoursPercent: hours.afterHoursPercent,
    timeBlocks: hours.timeBlocks,
    hourCounts: hours.hours,
    commitSampleCount: hours.valid,
    topAuthor: null,
    subjects: [],
    shareBasis: 'by lines changed',
    shareProjects: Local.anonymizedRepos(repoStats, totalLines),
  };
  stats.persona = GitStats.classifyPersona({
    commitSampleCount: hours.valid,
    nightPercent: hours.nightPercent,
    earlyPercent: hours.earlyPercent,
    weekendPercent: cal.weekendPercent,
    longestStreak: cal.longestStreak,
    languages,
    pullRequestsMerged: stats.pullRequestsMerged,
    pullRequestTitles: [],
    issuesClosed: stats.issuesClosed,
    totalContributions: stats.totalContributions,
  });
  return stats;
}

function serveSeedPreview(opts) {
  const html = buildHtml(buildSeedStats(opts));
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    if (url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, seed: true, port: opts.port, year: opts.year }));
      return;
    }
    if (url.pathname !== '/' && url.pathname !== '/index.html') {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  server.on('error', (err) => {
    console.error(`gitsaga: could not start debug preview on port ${opts.port}: ${err.message}`);
    process.exit(1);
  });
  server.listen(opts.port, '127.0.0.1', () => {
    console.log(`GitSaga debug preview (seed data, no GitHub calls): http://localhost:${opts.port}`);
    console.log('Press Ctrl+C to stop.');
  });
}

function printSummary(s) {
  const tty = process.stdout.isTTY;
  const b = tty ? '\x1b[1m' : '';
  const g = tty ? '\x1b[32m' : '';
  const gold = tty ? '\x1b[33m' : '';
  const dim = tty ? '\x1b[2m' : '';
  const reset = tty ? '\x1b[0m' : '';
  const lines = [
    `${b}GitSaga ${s.year}${reset} ${dim}· ${s.authorMode}${reset}`,
    `  Commits        ${g}${fmt(s.totalCommits)}${reset}  ${s.additions === null ? '(add a token for sampled lines)' : `(${fmt(s.additions)} added / ${fmt(s.deletions)} deleted)`}`,
    `  Focused time   ~${s.estimatedHours}h across ${fmt(s.sessions)} sessions`,
    `  Active days    ${fmt(s.activeDays)}  ·  longest streak ${fmt(s.longestStreak)} days`,
    `  Top language   ${s.languages[0]?.name || '—'}${s.languages[0] ? ` (${s.languages[0].percent.toFixed(0)}%)` : ''}`,
    `  Persona        ${gold}${s.persona.title}${reset} — ${s.persona.tagline}`,
  ];
  for (const w of s.warnings || []) lines.push(`  ${dim}${s.source === 'github' ? 'Note: ' : 'Warning: '}${w}${reset}`);
  console.log(lines.join('\n'));
}


function openBrowser(filePath) {
  const cmd = process.platform === 'darwin' ? 'open'
    : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', filePath] : [filePath];
  try {
    execFile(cmd, args, { detached: true, stdio: 'ignore' }).unref();
  } catch { }
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`gitsaga: ${err.message}\n\n${HELP}`);
    process.exit(2);
  }
  if (opts.help) { console.log(HELP); return; }
  if (opts.debug) { serveSeedPreview(opts); return; }

  let stats;
  try {
    if (opts.mode === 'local') {
      console.error('gitsaga: local mode (--local). For GitHub data, pass a username instead.');
    }
    stats = await buildStats(opts);
  } catch (err) {
    console.error(`gitsaga: ${err.message}`);
    process.exit(1);
  }

  if (opts.json) {
    const { daily, hourCounts, ...rest } = stats;
    console.log(JSON.stringify(rest, null, 2));
    return;
  }

  const outDir = opts.out ? path.resolve(opts.out) : path.join(process.cwd(), 'gitsaga-report');
  fs.mkdirSync(outDir, { recursive: true });
  const htmlPath = path.join(outDir, `gitsaga-${stats.year}.html`);
  const jsonPath = path.join(outDir, `gitsaga-${stats.year}.json`);
  fs.writeFileSync(htmlPath, buildHtml(stats), 'utf8');
  const { daily, hourCounts, ...jsonStats } = stats;
  fs.writeFileSync(jsonPath, `${JSON.stringify(jsonStats, null, 2)}\n`, 'utf8');

  printSummary(stats);
  console.log(`\n  HTML  ${htmlPath}`);
  console.log(`  JSON  ${jsonPath} ${stats.private ? '(private: names hidden)' : '(local only — contains repo names)'}`);
  if (!stats.totalCommits) {
    console.log(`\n  No commits found for ${stats.year} under ${opts.root}. Try --year or --all.`);
  }
  if (!opts.noOpen) openBrowser(htmlPath);
}

if (require.main === module) {
  main().catch((err) => { console.error(`gitsaga: ${err.message}`); process.exit(1); });
}

module.exports = { parseArgs, buildHtml, buildStats, buildSeedStats };
