# GitSaga

**Your year in code, told as a story — from your terminal.**

GitSaga is a command-line tool that pulls a GitHub account and generates an interactive, Spotify Wrapped-style HTML report: contributions, commits, dates and streaks, languages, pull requests, coding rhythm, and a developer persona — ending with a privacy-safe share card.

Independent project. Not affiliated with GitHub or Spotify.

GitSaga runs **only as a CLI**. It does not start a web server. Running it generates a self-contained HTML file on your machine and opens it in your browser.

## Quick start

```bash
# Once published on GitHub:
npx -y github:<owner>/GitSaga <github-username>

# From a checkout of this repository:
node bin/gitsaga.js <github-username> --year 2026
```

Examples:

```bash
node bin/gitsaga.js torvalds
node bin/gitsaga.js torvalds --year 2025 --no-open
node bin/gitsaga.js                         # your logged-in `gh` account, if any
node bin/gitsaga.js torvalds --json         # stats as JSON, no page generated
node bin/gitsaga.js --local ~/Projects      # fallback: local git history instead of GitHub
```

Each run prints a terminal summary, writes `gitsaga-<year>.html` and a local JSON file to `./gitsaga-report/`, and opens the HTML report.

## What the report includes

- **Summary** — total commits, lines added/deleted, files touched
- **Time** — estimated focused hours and sessions, derived from gaps between commits
- **Dates** — full-year contribution heatmap, longest streak, best day and best month, first/last activity
- **Rhythm** — commits by weekday and hour of day, night-owl share, weekend share
- **Languages** — top languages for the year
- **How you shipped** — commit mix (features, fixes, refactors, tests, docs), favourite commit words, top files
- **Repositories** — where the work happened (local report only)
- **Public work** — pull requests merged/opened, issues closed, reviews, stars earned
- **Persona** — Night Owl, Weekend Warrior, PR Machine, Polyglot, Marathoner, Bug Slayer, and more
- **Share card** — a downloadable PNG with totals and persona. It hides repository names, file paths, and commit/PR titles.

## Options

| Option | Description |
| --- | --- |
| `<username>` | GitHub account to wrap (positional, or `--user <name>`) |
| `--token <token>` | GitHub token for exact stats (or set `GITHUB_TOKEN`, or use `gh auth login`) |
| `--year <year>` | Year to summarize (default: current year) |
| `--local [path]` | Use local git history instead of the GitHub API |
| `--json` | Print stats as JSON instead of generating a page |
| `--private` | Hide repository names and file paths throughout the report |
| `--out <dir>` | Output directory (default: `./gitsaga-report`) |
| `--no-open` | Do not open the browser automatically |
| `--debug` | Serve a seed-data preview at `http://localhost:6014` for visual debugging (no GitHub calls) |
| `--port <n>` | Debug preview port (default: 6014) |
| `--help` | Show command-line help |

Local mode accepts a single repository or a parent folder, which is scanned three levels deep for `.git` directories. `--author <regex>` and `--all` are available in local mode (see `--help`).

## How data is fetched

- **Exact (with a token):** GitHub GraphQL API — contribution calendar, commit/PR/issue/review totals, repositories contributed to, and sampled line/file statistics. Token sources, in order: `--token`, `GITHUB_TOKEN` / `GH_TOKEN`, or automatically via `gh auth token`. A classic token with no scopes, or a read-only fine-grained token, is sufficient.
- **Estimate (no token):** public GitHub REST/search data. Totals are labelled as estimates in the report; exact hour-of-day patterns require a token.
- **Local mode (`--local`):** reads only local `git log` metadata — dates, subjects, and line counts. No network access.

## Privacy

- Reports are generated locally on your machine. No GitSaga server is involved, and nothing is uploaded.
- Your token is read from the sources above and sent only to `api.github.com`. It is never written to the generated files.
- The generated HTML/JSON files are local-only and, by default, may contain repository names, file paths, and commit subjects. Share the **PNG share card**, not the HTML or JSON file — the card intentionally excludes all of those.
- `--private` anonymizes repository and file names throughout the generated report.

## Project structure

```text
GitSaga/
├── bin/
│   └── gitsaga.js      # CLI entry point: data collection and preview server
├── lib/
│   ├── stats.js        # Shared statistics: calendars, streaks, hours, personas
│   ├── localStats.js   # Local git-log parsing, sessions, and summarization
│   └── report.js       # GitHub Dark Neobrutalist HTML report & share card generator
├── skills/gitsaga/     # Agent skill definition for invoking GitSaga by name
└── test/               # Unit tests (node:test)
```

Typography pairs **Space Grotesk** (bold geometric display headings and hero figures) with **JetBrains Mono** (code, metrics, badges, and GitHub-style labels), loaded from Google Fonts with clean system fallbacks.

## Development

Requirements: Node.js 18 or newer. There are no runtime dependencies.

```bash
npm test                                # run the unit tests
node bin/gitsaga.js --help              # CLI reference
node bin/gitsaga.js torvalds --json     # try the GitHub data path
node bin/gitsaga.js --debug             # seed-data preview at http://localhost:6014 (offline, for visual debugging)
```

## License

MIT — see [LICENSE](LICENSE).
