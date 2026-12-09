---
name: gitsaga
description: Generate a Spotify-Wrapped-style HTML recap (GitSaga) from a GitHub account via the GitHub API — commits, estimated hours, streaks, dates heatmap, languages, commit mix, favourite words, top files, repositories, PRs/issues — ending with a privacy-safe share card that hides repo names, file paths, and commit messages. Use when the user asks for their coding year-in-review, GitWrapped, a GitHub wrapped page, or to run /gitsaga.
---

# GitSaga

Generate a year-in-review HTML page from a GitHub account using the GitHub API.
Exact totals need a token (the user's `--token`, `GITHUB_TOKEN`, or their `gh auth login` session — the CLI picks these up automatically); without one it uses a labelled public estimate. The report itself is generated locally; nothing is uploaded.

## Run it

From a checkout of this repository:

```bash
node bin/gitsaga.js <github-username> --year <year>
```

Or, once published to GitHub/npm:

```bash
npx -y github:<owner>/GitSaga <github-username> --year <year>
```

- With no username, the CLI uses the logged-in `gh` account if available.
- Fallback: `--local [path]` wraps local git history instead of GitHub.
- Useful flags: `--token <token>`, `--private` (hide repo names/file paths in the whole report), `--out <dir>`, `--no-open`, `--json`.

## Report the result

1. Run the command and capture its terminal summary (commits, focused time, streak, top language, persona).
2. Tell the user the generated HTML path and that it has been opened (or the path to open).
3. Mention the privacy boundary: the full HTML/JSON are local-only and may contain repo names, file paths and commit subjects. The **share card at the end is safe to share** — it hides all of those.
4. Never paste the full JSON stats or commit subjects into a shared channel unless the user explicitly asks.
