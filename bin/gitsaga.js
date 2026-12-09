#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { execFile, execFileSync } = require('node:child_process');
const GitStats = require('../lib/stats.js');
const Local = require('../lib/localStats.js');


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
    additions: summary.additions,
    deletions: summary.deletions,
    netLines: summary.netLines,
    uniqueFiles: summary.uniqueFiles,
    estimatedHours: summary.hours,
    estimatedMinutes: summary.minutes,
    sessions: summary.sessions,
    activeDays: cal.activeDays,
    longestStreak: cal.longestStreak,
    bestDay: cal.bestDay,
    bestMonth: cal.bestMonth,
    months: cal.months,
    weekdays: cal.weekdays,
    bestWeekday: cal.bestWeekday,
    weekendPercent: cal.weekendPercent,
    daily: cal.daily,
    languages: summary.languages,
    commitTypes: summary.commitTypes,
    favoriteWords: summary.favoriteWords,
    topFiles: displayFiles,
    repoStats: displayRepos,
    firstCommitDate: summary.firstCommitDate,
    lastCommitDate: summary.lastCommitDate,
    latestNightCommit: summary.latestNightCommit,
    peakHour: hours.peakHour,
    nightPercent: hours.nightPercent,
    earlyPercent: hours.earlyPercent,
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
    linesSampled: details ? details.sampled : 0,
    uniqueFiles: details ? details.uniqueFiles : null,
    estimatedHours: timeEst.hours,
    estimatedMinutes: timeEst.minutes,
    sessions: timeEst.sessions,
    activeDays: cal.activeDays,
    longestStreak: cal.longestStreak,
    bestDay: cal.bestDay,
    bestMonth: cal.bestMonth,
    months: cal.months,
    weekdays: cal.weekdays,
    bestWeekday: cal.bestWeekday,
    weekendPercent: cal.weekendPercent,
    daily: cal.daily,
    languages,
    languagesBasis: token ? 'weighted by contributions to each repo\'s primary language' : 'across your top repositories',
    commitTypes: classifyCounts(allTexts),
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
    nightPercent: hours.nightPercent,
    earlyPercent: hours.earlyPercent,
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


const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => (Number(n) || 0).toLocaleString('en-US');
const fmtCompact = (n) => {
  const num = Number(n) || 0;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 10_000) return `${(num / 1000).toFixed(1)}k`;
  return fmt(num);
};
const fmtDate = (iso) => {
  if (!iso) return '—';
  const d = GitStats.parseDate(iso);
  return d ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—';
};
const fmtHour = (h) => {
  if (h === null || h === undefined) return '—';
  const suffix = h >= 12 ? 'PM' : 'AM';
  return `${h % 12 === 0 ? 12 : h % 12} ${suffix}`;
};
const MONTH_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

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
    { name: 'gitsaga', commits: 512, additions: 28410, deletions: 11240 },
    { name: 'seed-api', commits: 231, additions: 12180, deletions: 4860 },
    { name: 'dotfiles', commits: 118, additions: 4020, deletions: 2210 },
    { name: 'weekend-game', commits: 33, additions: 3600, deletions: 1030 },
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
    linesSampled: 0,
    uniqueFiles: 312,
    estimatedHours: timeEst.hours,
    estimatedMinutes: timeEst.minutes,
    sessions: timeEst.sessions,
    activeDays: cal.activeDays,
    longestStreak: cal.longestStreak,
    bestDay: cal.bestDay,
    bestMonth: cal.bestMonth,
    months: cal.months,
    weekdays: cal.weekdays,
    bestWeekday: cal.bestWeekday,
    weekendPercent: cal.weekendPercent,
    daily: cal.daily,
    languages,
    languagesBasis: 'seed data',
    commitTypes: [
      { name: 'Feature', count: 412 }, { name: 'Fix', count: 238 },
      { name: 'Refactor', count: 96 }, { name: 'Tests', count: 74 },
      { name: 'Docs', count: 41 }, { name: 'Chore', count: 33 },
    ],
    favoriteWords: [
      { word: 'parser', count: 88 }, { word: 'story', count: 71 },
      { word: 'cache', count: 54 }, { word: 'theme', count: 37 },
    ],
    topFiles: [
      { path: 'src/story/player.ts', touches: 64, lines: 5120 },
      { path: 'src/data/github.ts', touches: 51, lines: 4330 },
      { path: 'src/cards/share-card.ts', touches: 38, lines: 2960 },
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
    nightPercent: hours.nightPercent,
    earlyPercent: hours.earlyPercent,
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

const CSS = `
:root{--ink:#060d10;--green:#7cffb2;--gold:#e8b64c;--parch:#f4ead8;--muted:#9db8ab;--line:rgba(124,255,178,.18);--font:'Google Sans Mono Rounded','Google Sans Code',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
*{box-sizing:border-box}html{scroll-snap-type:y mandatory;scroll-behavior:smooth}
body{margin:0;background:radial-gradient(1000px 600px at 85% -10%,rgba(124,255,178,.14),transparent 60%),linear-gradient(180deg,#07130f,#04080a);color:var(--parch);font-family:var(--font);overflow-x:hidden}
.progress{position:fixed;top:0;left:0;right:0;z-index:50;display:flex;gap:6px;padding:12px 16px 4px}
.seg{flex:1;height:4px;border-radius:99px;background:rgba(244,234,216,.18);overflow:hidden}.seg i{display:block;height:100%;width:0;background:var(--green);transition:width .4s}
.slide{min-height:100svh;scroll-snap-align:start;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:64px 22px 90px;position:relative}
.slide>*{max-width:820px;width:100%}
.reveal{opacity:0;transform:translateY(26px);transition:opacity .7s ease,transform .7s cubic-bezier(.22,1,.36,1)}
.slide.active .reveal{opacity:1;transform:none}
.d1{transition-delay:.08s}.d2{transition-delay:.16s}.d3{transition-delay:.24s}
.kicker{text-transform:uppercase;letter-spacing:.3em;color:var(--gold);font-weight:800;font-size:.75rem;margin:0 0 14px}
h1,h2{font-family:var(--font);font-weight:800;line-height:1.12;margin:0 0 14px}
h1{font-size:clamp(2.6rem,8vw,4.6rem)}h2{font-size:clamp(1.9rem,5.5vw,3.1rem)}
.sub{color:var(--muted);font-size:clamp(1rem,2.4vw,1.2rem);line-height:1.65;margin:0 auto}
.big{font-size:clamp(4.2rem,15vw,8.5rem);font-weight:900;line-height:1;color:var(--green);text-shadow:0 0 46px rgba(124,255,178,.35);font-variant-numeric:tabular-nums;margin:6px 0}
.big.gold{color:var(--gold);text-shadow:0 0 46px rgba(232,182,76,.35)}
.chips{display:flex;gap:10px;flex-wrap:wrap;justify-content:center;margin-top:26px}
.chip{border:1px solid var(--line);background:rgba(124,255,178,.06);border-radius:999px;padding:9px 17px;font-weight:800}
.chip b{color:var(--green)}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:24px auto 0;text-align:left}
.cell{background:rgba(16,42,33,.85);border:1px solid var(--line);border-radius:14px;padding:16px}
.cell .v{font-size:1.65rem;font-weight:900;color:var(--green)}
.cell .l{color:var(--muted);font-size:.85rem;margin-top:3px;line-height:1.45}
.bar-row{display:grid;grid-template-columns:120px 1fr 54px;gap:12px;align-items:center;margin:11px auto;max-width:600px;text-align:left;width:100%}
.bar-name{font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bar-track{height:12px;border-radius:99px;background:rgba(244,234,216,.12);overflow:hidden;display:block}
.bar-fill{display:block;height:100%;width:0;border-radius:inherit;background:var(--c,var(--green));transition:width 1.1s cubic-bezier(.22,1,.36,1) .2s}
.slide.active .bar-fill{width:var(--w)}
.bar-val{color:var(--muted);font-weight:700;text-align:right}
.month-chart{display:flex;gap:clamp(4px,1.5vw,10px);align-items:flex-end;height:190px;max-width:660px;margin:24px auto 6px;width:100%}
.month-col{flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;height:100%;gap:7px}
.month-wrap{flex:1;width:100%;display:flex;align-items:flex-end}
.month-bar{width:100%;min-height:3px;height:2%;border-radius:8px 8px 3px 3px;background:linear-gradient(180deg,var(--green),#0e9e57);transition:height 1.1s cubic-bezier(.22,1,.36,1) .2s}
.month-col.best .month-bar{background:linear-gradient(180deg,var(--gold),#c98f2b)}
.slide.active .month-bar{height:var(--h)}
.month-lbl{font-size:.68rem;color:var(--muted);font-weight:700}.month-val{font-size:.72rem;font-weight:800}
.heat-wrap{overflow-x:auto;max-width:100%;padding-bottom:6px}
.heat-map{display:grid;grid-auto-flow:column;grid-template-rows:repeat(7,11px);gap:3px;width:max-content;margin:0 auto}
.heat-cell{width:11px;height:11px;border-radius:3px;background:rgba(244,234,216,.08)}
.heat-cell.l1{background:#14532d}.heat-cell.l2{background:#15803d}.heat-cell.l3{background:#22c55e}.heat-cell.l4{background:#7cffb2}
.heat-cell.best{outline:2px solid var(--gold);outline-offset:1px}
.heat-legend{display:flex;gap:6px;align-items:center;justify-content:center;color:var(--muted);font-size:.78rem;margin-top:12px}
.heat-legend i{width:11px;height:11px;border-radius:3px;display:inline-block}
.clock{display:flex;gap:3px;align-items:flex-end;height:150px;max-width:720px;margin:22px auto 0}
.clock-col{flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;height:100%;gap:6px}
.clock-bar{width:100%;min-height:3px;height:2%;border-radius:4px 4px 2px 2px;background:#1d5c3d;transition:height 1s ease .15s}
.slide.active .clock-bar{height:var(--h)}
.clock-col.night .clock-bar{background:linear-gradient(180deg,#8b7cf6,#5b4bc4)}
.clock-col.peak .clock-bar{background:linear-gradient(180deg,var(--gold),#c98f2b)}
.clock-lbl{font-size:.6rem;color:var(--muted)}
.legend{display:flex;gap:16px;justify-content:center;color:var(--muted);font-size:.82rem;margin-top:12px;flex-wrap:wrap}
.words{display:flex;gap:9px;flex-wrap:wrap;justify-content:center;margin-top:18px}
.word{border:1px solid var(--line);border-radius:999px;padding:8px 15px;font-weight:800;background:rgba(232,182,76,.07)}
.word span{color:var(--gold)}
.list{max-width:620px;margin:20px auto 0;text-align:left;display:flex;flex-direction:column;gap:9px;width:100%}
.list-row{display:flex;justify-content:space-between;gap:16px;background:rgba(16,42,33,.85);border:1px solid var(--line);border-radius:12px;padding:13px 17px}
.list-row .meta{color:var(--muted);font-size:.85rem}
.list-row .num{font-weight:900;color:var(--green);white-space:nowrap}
.seal{width:clamp(120px,24vw,180px);height:clamp(120px,24vw,180px);margin:4px auto 22px;border-radius:50%;border:3px solid var(--pc,var(--gold));display:flex;align-items:center;justify-content:center;font-family:var(--font);font-weight:800;font-size:clamp(2.6rem,8vw,4rem);color:var(--pc,var(--gold));background:radial-gradient(circle at 35% 30%,rgba(255,255,255,.1),transparent 60%),rgba(16,42,33,.9);box-shadow:0 0 54px rgba(232,182,76,.22)}
.share-card{max-width:460px;margin:0 auto;border:2px solid rgba(232,182,76,.6);border-radius:26px;padding:34px 30px;background:linear-gradient(180deg,#0d241b,#060d10);text-align:center}
.share-card h3{font-family:var(--font);font-weight:800;font-size:1.7rem;margin:4px 0 4px}
.share-card .handle{color:var(--muted);font-weight:700}
.share-card .persona{font-family:var(--font);font-size:1.9rem;font-weight:800;margin:16px 0 2px}
.share-stats{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:20px 0;text-align:left}
.ss{background:rgba(124,255,178,.06);border:1px solid var(--line);border-radius:12px;padding:12px 14px}
.ss .v{font-size:1.3rem;font-weight:900;color:var(--green)}.ss .l{font-size:.75rem;color:var(--muted);font-weight:700;text-transform:uppercase;letter-spacing:.06em}
.share-proj{text-align:left;margin-top:6px}
.share-proj .bar-row{grid-template-columns:96px 1fr 46px}
.btn{display:inline-block;margin-top:20px;background:linear-gradient(135deg,#1ed677,#0e9e57);color:#04150c;border:0;border-radius:12px;padding:13px 24px;font:inherit;font-weight:900;cursor:pointer;text-decoration:none}
.btn:hover{filter:brightness(1.08)}
.privacy-note{color:#6d8577;font-size:.86rem;max-width:560px;margin:16px auto 0;line-height:1.55}
.nav-hint{position:fixed;bottom:14px;left:0;right:0;text-align:center;color:#5f7768;font-size:.8rem;z-index:50;pointer-events:none}
.nav-btns{position:fixed;bottom:12px;right:14px;z-index:51;display:flex;gap:8px}
.nav-btns button{width:40px;height:40px;border-radius:50%;border:1px solid var(--line);background:rgba(13,34,27,.9);color:var(--parch);font-size:1.1rem;cursor:pointer}
@media(max-width:640px){.bar-row{grid-template-columns:92px 1fr 48px}.nav-hint{display:none}}
`;

const CLIENT_JS = `
(function(){
  var slides=[].slice.call(document.querySelectorAll('.slide'));
  var bar=document.getElementById('progress');
  slides.forEach(function(){var s=document.createElement('span');s.className='seg';s.innerHTML='<i></i>';bar.appendChild(s);});
  var segs=[].slice.call(bar.children);
  var counted={};
  function countUp(el){
    var target=Number(el.getAttribute('data-count'))||0;
    if(counted[el.getAttribute('data-count')+':'+target+':'+el.className])return;
    var start=performance.now();
    function tick(now){
      var p=Math.min(1,(now-start)/1100);
      var eased=1-Math.pow(1-p,3);
      el.textContent=Math.round(target*eased).toLocaleString('en-US');
      if(p<1)requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }
  var current=0;
  var io=new IntersectionObserver(function(entries){
    entries.forEach(function(en){
      if(en.isIntersecting){
        var idx=slides.indexOf(en.target);
        current=idx;
        en.target.classList.add('active');
        segs.forEach(function(seg,i){
          seg.children[0].style.width=(i<idx?'100%':(i===idx?'100%':'0%'));
          seg.style.opacity=i>idx?'0.55':'1';
        });
        en.target.querySelectorAll('[data-count]').forEach(countUp);
      }
    });
  },{threshold:0.45});
  slides.forEach(function(s){io.observe(s);});
  function go(delta){
    var next=Math.max(0,Math.min(slides.length-1,current+delta));
    slides[next].scrollIntoView({behavior:'smooth'});
  }
  document.getElementById('nextBtn').addEventListener('click',function(){go(1);});
  document.getElementById('prevBtn').addEventListener('click',function(){go(-1);});
  document.addEventListener('keydown',function(e){
    if(e.key==='ArrowRight'||e.key===' '||e.key==='PageDown'){e.preventDefault();go(1);}
    if(e.key==='ArrowLeft'||e.key==='PageUp'){e.preventDefault();go(-1);}
  });
  document.addEventListener('click',function(e){
    if(e.target.closest('button')||e.target.closest('a'))return;
    var x=e.clientX/window.innerWidth;
    if(x>0.72)go(1); else if(x<0.28)go(-1);
  });
  var dl=document.getElementById('dlCard');
  if(dl){
    dl.addEventListener('click',function(){
      var D=JSON.parse(document.getElementById('shareData').textContent);
      var W=1080,H=1350,c=document.createElement('canvas');c.width=W;c.height=H;
      var x=c.getContext('2d');
      var g=x.createLinearGradient(0,0,0,H);g.addColorStop(0,'#0a2018');g.addColorStop(1,'#04080a');
      x.fillStyle=g;x.fillRect(0,0,W,H);
      x.strokeStyle='rgba(232,182,76,.6)';x.lineWidth=3;x.strokeRect(38,38,W-76,H-76);
      x.textAlign='center';
      x.fillStyle='#e8b64c';x.font='800 46px "Google Sans Code", monospace';x.fillText('G I T S A G A',W/2,130);
      x.fillStyle='#9db8ab';x.font='600 32px "Google Sans Code", monospace';x.fillText(D.year+' · Your year in code',W/2,182);
      if(D.login){x.fillStyle='#7cffb2';x.font='700 30px "Google Sans Code", monospace';x.fillText('@'+D.login,W/2,222);}
      x.fillStyle='#f4ead8';x.font='900 150px "Google Sans Code", monospace';x.fillText(D.commits.toLocaleString('en-US'),W/2,360);
      x.font='700 34px "Google Sans Code", monospace';x.fillStyle='#9db8ab';x.fillText('commits',W/2,412);
      x.fillStyle=D.personaColor;x.font='900 62px "Google Sans Code", monospace';x.fillText(D.persona,W/2,520);
      x.fillStyle='#c9d8cf';x.font='400 31px "Google Sans Code", monospace';
      var words=(D.personaTagline||'').split(' '),line='',yy=576;
      words.forEach(function(w){var t=line?line+' '+w:w;if(x.measureText(t).width>820&&line){x.fillText(line,W/2,yy);yy+=42;line=w;}else line=t;});
      if(line)x.fillText(line,W/2,yy);
      var cells=[[D.streak+' days','Longest streak'],[D.activeDays,'Active days'],[D.topLanguage||'-','Top language'],['~'+D.hours+'h','Focused time*'],[D.peakhour,'Peak hour'],[D.nightPercent+'%','Night commits']];
      cells.forEach(function(cell,i){
        var col=i%2,row=Math.floor(i/2),bx=110+col*440,by=700+row*145;
        x.fillStyle='rgba(16,42,33,.92)';x.fillRect(bx,by,400,118);
        x.strokeStyle='rgba(124,255,178,.3)';x.lineWidth=2;x.strokeRect(bx,by,400,118);
        x.fillStyle='#7cffb2';x.font='900 44px "Google Sans Code", monospace';x.fillText(cell[0],bx+200,by+58);
        x.fillStyle='#9db8ab';x.font='600 25px "Google Sans Code", monospace';x.fillText(cell[1],bx+200,by+96);
      });
      x.fillStyle='#e8b64c';x.font='800 30px "Google Sans Code", monospace';
      x.fillText(D.projects.map(function(p){return p.label+' '+p.sharePercent+'%'}).join('   ·   '),W/2,1160);
      x.fillStyle='#6d8577';x.font='600 26px "Google Sans Code", monospace';
      x.fillText('gitsaga · '+D.year,W/2,H-82);
      x.fillText('*estimated from commit gaps',W/2,H-48);
      c.toBlob(function(b){
        var a=document.createElement('a');a.href=URL.createObjectURL(b);
        a.download='gitsaga-'+D.year+'-share-card.png';a.click();
        setTimeout(function(){URL.revokeObjectURL(a.href);},4000);
      },'image/png');
    });
  }
})();
`;

function heatmapHtml(s) {
  const counts = new Map(s.daily.map((d) => [d.date, d.count]));
  const max = Math.max(4, ...s.daily.map((d) => d.count));
  const start = Date.UTC(s.year, 0, 1);
  const days = Math.round((Date.UTC(s.year, 11, 31) - start) / 86400000) + 1;
  let cells = '';
  const offset = new Date(start).getUTCDay();
  for (let i = 0; i < offset; i += 1) cells += '<i class="heat-cell" style="visibility:hidden"></i>';
  for (let i = 0; i < days; i += 1) {
    const date = new Date(start + i * 86400000).toISOString().slice(0, 10);
    const count = counts.get(date) || 0;
    const level = count === 0 ? 0 : Math.min(4, Math.ceil((count / max) * 4));
    const best = s.bestDay && date === s.bestDay.date ? ' best' : '';
    cells += `<i class="heat-cell${level ? ` l${level}` : ''}${best}" title="${esc(fmtDate(date))} · ${count}"></i>`;
  }
  return `<div class="heat-wrap"><div class="heat-map">${cells}</div></div>
    <div class="heat-legend">Less <i style="background:rgba(244,234,216,.08)"></i><i style="background:#14532d"></i><i style="background:#15803d"></i><i style="background:#22c55e"></i><i style="background:#7cffb2"></i> More</div>`;
}

function barRows(items, render) {
  return items.map(render).join('');
}

function buildHtml(s) {
  const p = s.persona;
  const maxMonth = Math.max(...s.months.map((m) => m.total), 1);
  const maxHour = Math.max(...s.hourCounts.map((h) => h.count), 1);
  const maxType = Math.max(...s.commitTypes.map((t) => t.count), 1);
  const topTypes = s.commitTypes.slice(0, 6);
  const weekdayOrder = [1, 2, 3, 4, 5, 6, 0].map((d) => s.weekdays[d]);
  const maxWeekday = Math.max(...weekdayOrder.map((w) => w.total), 1);
  const shareData = {
    year: s.year,
    commits: s.totalCommits,
    persona: p.title,
    personaColor: p.color,
    personaTagline: p.tagline,
    streak: s.longestStreak,
    activeDays: s.activeDays,
    topLanguage: s.languages[0]?.name || '',
    hours: s.estimatedHours,
    peakhour: fmtHour(s.peakHour),
    nightPercent: s.nightPercent,
    projects: s.shareProjects,
    login: s.user?.login || '',
  };

  const slides = [
    `<section class="slide">
      <p class="kicker reveal">GitSaga · ${s.year}</p>
      ${s.user?.avatar ? `<img class="reveal d1" src="${esc(s.user.avatar)}" alt="${esc(s.user.name || s.user.login)}" style="width:118px;height:118px;border-radius:50%;border:3px solid var(--gold);object-fit:cover;margin:0 auto 18px;background:#123"/>` : ''}
      <h1 class="reveal d1">Your year<br/>in code</h1>
      ${s.user ? `<p class="sub reveal d2" style="font-weight:800;color:var(--parch)">${esc(s.user.name || s.user.login)} <span style="color:var(--muted);font-weight:600">@${esc(s.user.login)}</span></p>` : ''}
      <p class="sub reveal d2">${fmt(s.totalCommits)} commits across ${s.reposScanned} ${s.reposScanned === 1 ? 'repository' : 'repositories'}${s.source === 'github' ? ' on GitHub' : s.source === 'seed' ? ' (seed preview)' : ' on this machine'} — replayed as a story.</p>
      <div class="chips reveal d3">
        <span class="chip"><b>${fmt(s.totalCommits)}</b> commits</span>
        <span class="chip"><b>${fmt(s.activeDays)}</b> active days</span>
        <span class="chip"><b>${fmtHour(s.peakHour)}</b> peak hour</span>
      </div>
    </section>`,

    `<section class="slide">
      <p class="kicker reveal">The work</p>
      <div class="big reveal d1" data-count="${s.totalCommits}">0</div>
      <h2 class="reveal d2">commits shipped</h2>
      <div class="grid reveal d3">
        <div class="cell"><div class="v" data-count="${s.additions || 0}">${s.additions === null ? '—' : '0'}</div><div class="l">Lines added${s.linesSampled ? ` (sampled ${s.linesSampled})` : ''}</div></div>
        <div class="cell"><div class="v" data-count="${s.deletions || 0}">${s.deletions === null ? '—' : '0'}</div><div class="l">Lines deleted</div></div>
        <div class="cell"><div class="v">${s.netLines === null ? '—' : `${s.netLines >= 0 ? '+' : ''}${fmt(s.netLines)}`}</div><div class="l">Net lines</div></div>
        <div class="cell"><div class="v" data-count="${s.uniqueFiles || 0}">${s.uniqueFiles === null ? '—' : '0'}</div><div class="l">Files touched${s.linesSampled ? ` (sampled ${s.linesSampled})` : ''}</div></div>
      </div>
    </section>`,

    `<section class="slide">
      <p class="kicker reveal">The hours</p>
      <div class="big gold reveal d1">~${s.estimatedHours}<span style="font-size:.45em">h</span></div>
      <h2 class="reveal d2">of focused coding time</h2>
      <p class="sub reveal d3">Estimated from gaps between commits across ${fmt(s.sessions)} sessions in ${s.year}.<br/>${fmt(s.activeDays)} active days · longest streak <strong style="color:var(--parch)">${fmt(s.longestStreak)} days</strong>${s.bestDay ? `<br/>Busiest day: ${esc(fmtDate(s.bestDay.date))} (${fmt(s.bestDay.count)} commits)` : ''}</p>
    </section>`,

    `<section class="slide">
      <p class="kicker reveal">Every day, mapped</p>
      <h2 class="reveal d1">Your ${s.year} heatmap</h2>
      <div class="reveal d2">${heatmapHtml(s)}</div>
      <p class="sub reveal d3" style="margin-top:14px">First commit ${esc(fmtDate(s.firstCommitDate))} · last ${esc(fmtDate(s.lastCommitDate))}</p>
    </section>`,

    `<section class="slide">
      <p class="kicker reveal">Best season</p>
      <h2 class="reveal d1">${s.bestMonth ? MONTH_FULL[s.bestMonth.month - 1] : '—'} was your month</h2>
      <div class="month-chart reveal d2">
        ${s.months.map((m) => `<div class="month-col ${s.bestMonth && m.month === s.bestMonth.month ? 'best' : ''}"><span class="month-val">${m.total ? fmtCompact(m.total) : ''}</span><div class="month-wrap"><div class="month-bar" style="--h:${Math.max(2, Math.round((m.total / maxMonth) * 100))}%"></div></div><span class="month-lbl">${m.label}</span></div>`).join('')}
      </div>
      <p class="sub reveal d3">Commits by month.</p>
    </section>`,

    `<section class="slide">
      <p class="kicker reveal">When you code</p>
      <h2 class="reveal d1">Peak hour: ${fmtHour(s.peakHour)}</h2>
      <div class="clock reveal d2">
        ${s.hourCounts.map((h) => `<div class="clock-col ${h.hour >= 22 || h.hour < 5 ? 'night' : ''} ${h.hour === s.peakHour ? 'peak' : ''}"><div class="clock-bar" style="--h:${Math.max(2, Math.round((h.count / maxHour) * 100))}%"></div><span class="clock-lbl">${h.hour % 6 === 0 ? fmtHour(h.hour).replace(' ', '') : ''}</span></div>`).join('')}
      </div>
      <div class="legend reveal d3"><span>Purple = night (10 PM–5 AM)</span><span>Gold = peak hour</span><span>${s.nightPercent}% night commits</span></div>
      ${s.latestNightCommit ? `<p class="sub reveal d3" style="margin-top:14px">Latest night commit: ${esc(fmtDate(s.latestNightCommit))} at ${fmtHour(new Date(s.latestNightCommit).getHours())}</p>` : ''}
    </section>`,

    `<section class="slide">
      <p class="kicker reveal">Your toolkit</p>
      <h2 class="reveal d1">${s.languages[0] ? `${esc(s.languages[0].name)} led the way` : 'No language data'}</h2>
      <div class="reveal d2">
        ${barRows(s.languages.slice(0, 6), (l, i) => `<div class="bar-row"><span class="bar-name">${esc(l.name)}</span><span class="bar-track"><span class="bar-fill" style="--w:${l.percent.toFixed(1)}%;--c:${['#7cffb2', '#5cc8ff', '#e8b64c', '#ff8a5c', '#8b7cf6', '#ff6b9d'][i % 6]}"></span></span><span class="bar-val">${l.percent.toFixed(0)}%</span></div>`)}
      </div>
      <p class="sub reveal d3">${esc(s.languagesBasis ? `Languages ${s.languagesBasis}.` : 'By lines changed, lockfiles and generated output excluded.')}</p>
    </section>`,

    `<section class="slide">
      <p class="kicker reveal">How you shipped</p>
      <h2 class="reveal d1">Commit mix</h2>
      <div class="reveal d2">
        ${barRows(topTypes, (t) => `<div class="bar-row"><span class="bar-name">${esc(t.name)}</span><span class="bar-track"><span class="bar-fill" style="--w:${((t.count / maxType) * 100).toFixed(1)}%"></span></span><span class="bar-val">${fmtCompact(t.count)}</span></div>`)}
      </div>
      <p class="sub reveal d3">Classified from your commit subjects — features, fixes, refactors, tests, docs and chores.</p>
    </section>`,

    ...(s.source === 'github' || s.source === 'seed' ? [`<section class="slide">
      <p class="kicker reveal">Work other people felt</p>
      <h2 class="reveal d1">Shipping, in public</h2>
      <div class="grid reveal d2">
        <div class="cell"><div class="v" data-count="${s.pullRequestsMerged}">0</div><div class="l">Pull requests merged</div></div>
        <div class="cell"><div class="v" data-count="${s.pullRequestsCreated}">0</div><div class="l">Pull requests opened</div></div>
        <div class="cell"><div class="v" data-count="${s.issuesClosed}">0</div><div class="l">Issues closed</div></div>
        <div class="cell"><div class="v" data-count="${s.reviews}">0</div><div class="l">PR reviews${s.reviews ? '' : ' (token = exact)'}</div></div>
      </div>
      <p class="sub reveal d3" style="margin-top:16px">★ ${fmt(s.totalStars)} earned across your repositories.</p>
    </section>`] : []),

    `<section class="slide">
      <p class="kicker reveal">Your rhythm</p>
      <h2 class="reveal d1">${s.bestWeekday ? `${esc(s.bestWeekday.label)}s were yours` : 'A mysterious rhythm'}</h2>
      <div class="reveal d2">
        ${barRows(weekdayOrder, (w) => `<div class="bar-row"><span class="bar-name">${esc(w.label.slice(0, 3))}</span><span class="bar-track"><span class="bar-fill" style="--w:${((w.total / maxWeekday) * 100).toFixed(1)}%"></span></span><span class="bar-val">${fmtCompact(w.total)}</span></div>`)}
      </div>
      <p class="sub reveal d3">${s.weekendPercent}% of your commits landed on weekends.</p>
    </section>`,

    `<section class="slide">
      <p class="kicker reveal">The details (private page)</p>
      <h2 class="reveal d1">Files &amp; favourite words</h2>
      <div class="list reveal d2">
        ${s.topFiles.slice(0, 5).map((f) => `<div class="list-row"><span>${esc(f.path)}<div class="meta">${fmt(f.touches)} touches</div></span><span class="num">${fmtCompact(f.lines)} lines</span></div>`).join('') || '<p class="sub">No file data.</p>'}
      </div>
      ${s.favoriteWords.length ? `<div class="words reveal d3">${s.favoriteWords.slice(0, 6).map((w) => `<span class="word">${esc(w.word)} <span>×${fmt(w.count)}</span></span>`).join('')}</div>` : ''}
      <p class="privacy-note reveal d3">This section stays on your machine. The share card below never includes file paths, repo names or commit messages.</p>
    </section>`,

    `<section class="slide">
      <p class="kicker reveal">The places (private page)</p>
      <h2 class="reveal d1">${fmt(s.repoStats.length)} repositories</h2>
      <div class="list reveal d2">
        ${s.repoStats.slice(0, 6).map((r) => `<div class="list-row"><span>${esc(r.name)}<div class="meta">${fmt(r.commits)} commits</div></span><span class="num">${fmtCompact(r.additions + r.deletions)} lines</span></div>`).join('') || '<p class="sub">No repositories found.</p>'}
      </div>
    </section>`,

    `<section class="slide">
      <p class="kicker reveal">And so the saga names you</p>
      <div class="seal reveal d1" style="--pc:${esc(p.color)}">${esc(p.title.replace(/^The\s+/i, '').charAt(0) || 'S')}</div>
      <h2 class="reveal d2" style="color:${esc(p.color)}">${esc(p.title)}</h2>
      <p class="sub reveal d3">${esc(p.tagline)}</p>
    </section>`,

    `<section class="slide">
      <p class="kicker reveal">Share card · privacy-safe</p>
      <div class="share-card reveal d1">
        <div style="letter-spacing:.3em;color:var(--gold);font-weight:800;font-size:.75rem">GIT SAGA · ${s.year}</div>
        <h3>${fmt(s.totalCommits)} commits</h3>
        <div class="persona" style="color:${esc(p.color)}">${esc(p.title)}</div>
        <p class="sub" style="font-size:.95rem">${esc(p.tagline)}</p>
        <div class="share-stats">
          <div class="ss"><div class="v">${fmt(s.longestStreak)} days</div><div class="l">Longest streak</div></div>
          <div class="ss"><div class="v">${fmt(s.activeDays)}</div><div class="l">Active days</div></div>
          <div class="ss"><div class="v">${esc(s.languages[0]?.name || '—')}</div><div class="l">Top language</div></div>
          <div class="ss"><div class="v">~${s.estimatedHours}h</div><div class="l">Focused time*</div></div>
          <div class="ss"><div class="v">${esc(fmtHour(s.peakHour))}</div><div class="l">Peak hour</div></div>
          <div class="ss"><div class="v">${s.nightPercent}%</div><div class="l">Night commits</div></div>
        </div>
        <div class="share-proj">
          ${s.shareProjects.map((pr) => `<div class="bar-row"><span class="bar-name">${esc(pr.label)}</span><span class="bar-track"><span class="bar-fill" style="--w:${pr.sharePercent}%"></span></span><span class="bar-val">${pr.sharePercent}%</span></div>`).join('')}
        </div>
        <div class="handle" style="margin-top:14px">${esc(s.shareBasis || 'by lines changed')} · repo names hidden${s.user?.login ? ` · @${esc(s.user.login)}` : ''}</div>
      </div>
      <button class="btn reveal d2" id="dlCard" type="button">Download share card (PNG)</button>
      <p class="privacy-note reveal d3">*Estimated from gaps between commits. This card hides repository names, file paths and commit messages — share the PNG, not this HTML file.</p>
    </section>`,
  ];

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>GitSaga ${s.year} — Your Year in Code</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Google+Sans+Code:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<style>${CSS}</style>
</head>
<body>
<div class="progress" id="progress"></div>
${slides.join('\n')}
<div class="nav-hint">Scroll, tap the edges, or use arrow keys</div>
<div class="nav-btns"><button id="prevBtn" aria-label="Previous">‹</button><button id="nextBtn" aria-label="Next">›</button></div>
<script type="application/json" id="shareData">${JSON.stringify(shareData).replace(/</g, '\\u003c')}</script>
<script>${CLIENT_JS}</script>
</body>
</html>`;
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
