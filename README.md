# Agent Hub

One window for all your coding agents — **Claude Code, Codex, agy (Antigravity), Ollama** — running locally, on SSH servers, or as web sessions (claude.ai, Claude Code cloud, Codex cloud, Gemini).
Instead of hopping between terminals, sessions that need you show up as **cards in an inbox** you can answer in place, and agents can **work together in rooms**.

[한국어](README.ko.md)

```bash
npm install
npm start
```

## Features

**Sessions**
- Terminal tiles for local and SSH agents (xterm.js + node-pty), web tiles for claude.ai and friends
- SSH sessions run inside tmux on the server, so they survive disconnects and reattach on restart (falls back to a plain shell where tmux is missing)
- **Discover servers**: scans every account of a server from `~/.ssh/config` for tmux sessions, running agents and Ollama models
- Per-session themes (Claude, Codex, Antigravity, Ollama, Ocean, Dracula, Solarized, Forest, Rose, Paper, Mono)
- English by default, Korean included (EN / 한국어 toggle)

**Inbox**
- Claude Code sessions report state through hooks (passed with `--settings`, your `~/.claude/settings.json` is untouched); remote hooks come back over an SSH reverse tunnel
- Other agents are tracked from the screen: running output → working, selection menus / `(y/n)` / login & quota errors → needs input
- Cards show the real on-screen options (`1. Yes / 2. … / 3. No`) as buttons, plus Esc and a free-text reply
- Auto-follow switches to a session that needs input (never while you're typing); broadcast sends one prompt to many sessions

**Rooms (🤝 New room)** — agents collaborating on one transcript, all driven headless

| Agent | How |
|---|---|
| Claude Code | `claude -p --output-format stream-json` (tool use and cost shown live) |
| Codex | `codex exec` |
| agy | `agy -p --output-format json` |
| Ollama | HTTP API (remote servers via an automatic SSH tunnel; local Ollama is started on demand) |

- **Roundtable** — everyone answers, reads the others, critiques and revises for N rounds; the ★ participant writes the final answer
- **Build loop** — planner → builder edits the workspace → reviewers reply `APPROVED` / `CHANGES REQUESTED`, up to N iterations. An optional **verify command** (e.g. `python3 -m pytest -q`) is run by Agent Hub after each build; a failing check is never approved. Changed files are attached for reviewers, so text-only models can review too
- **Group chat** — everyone replies in turn; `@Name` hands the turn to a specific agent
- Only the builder can edit files, and only when "Allow edits" is on (it may also run test runners like `pytest`, `npm test`, `go test`); everyone else is read-only. Stop button, per-message cost, inbox card when done

**Usage left**
- Reads Claude Code `/usage` and Codex `/status` in a hidden terminal and `agy usage` directly — no tokens spent, no credentials touched
- Refreshes every 15 minutes; includes remote accounts used by your sessions and rooms

## Notes & limits
- Agents started in some other terminal outside tmux can't be taken over (their terminal owns them); start them from Agent Hub to be able to reattach anywhere
- Codex / agy / Ollama terminal sessions are tracked heuristically (no hooks)
- Remote Claude usage is read in a folder that account already trusts
- The build-loop builder must be a local Claude Code, Codex or agy (it edits the workspace)
- Ollama on CPU-only servers is slow and loads the machine

## Files
| | |
|---|---|
| `main.js` | ptys, SSH, hook server, state tracking, notifications |
| `collab.js` | room engine (adapters + orchestrators) |
| `usage.js` | usage-limit probes |
| `renderer.js` / `rooms.js` / `usage-ui.js` | UI |
| `i18n.js` | translations |
