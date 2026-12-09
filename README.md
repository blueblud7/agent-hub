<img src="assets/icon.png" width="96" alt="">

# Agent Hub

One window for all your coding agents — **Claude Code, Codex, agy (Antigravity), Ollama** — running locally, on SSH servers, or as web sessions (claude.ai, Claude Code cloud, Codex cloud, Gemini).
Instead of hopping between terminals, sessions that need you show up as **cards in an inbox** you can answer in place, and agents can **work together in rooms**.

[한국어](README.ko.md)

![Agent Hub: a roundtable room, a Claude Code permission prompt answered from the inbox, an Ollama session and the usage panel](docs/screenshot.png)

```bash
npm install
npm start
```

**Requirements:** Node 20+, macOS (tested) or Linux, `tmux` on servers you want to reattach to, and whichever agent CLIs you use (`claude`, `codex`, `agy`, `ollama`) on your `PATH`. Remote hosts come from `~/.ssh/config` and use key-based auth.

> Status: **alpha**, built for developers. Agent CLIs change their screens often; see *Development* for how to keep the screen tests up to date.

## Features

**Sessions**
- Terminal tiles for local and SSH agents (xterm.js + node-pty), web tiles for claude.ai and friends
- SSH sessions run inside tmux on the server, so they survive disconnects and reattach on restart (falls back to a plain shell where tmux is missing)
- **Discover servers**: scans every account of a server from `~/.ssh/config` for tmux sessions, running agents and Ollama models. Claude sessions started in some other terminal can't be taken over, but **Resume here** lists that folder's recent conversations (by title) and reopens the one you pick with `claude --resume` inside tmux, optionally stopping the original process first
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
- Stopping a room stops the local process; a headless agent on a remote server may finish its current turn before it notices the dropped connection

## Security
- The hook server listens on `127.0.0.1` only and rejects requests without a per-profile token.
- Each place gets its own token, derived from a per-profile secret: one for this machine and one per ssh host. A token only authenticates hooks for sessions running in that place, so an account on one server can't forge events for sessions elsewhere.
- Tokens live in `~/.agent-hub/hook-<port>` (mode 600) and hooks read them with `curl -H @file`, so they never show up in `ps` for other users on a shared server.
- Every folder, session and host name that ends up in an ssh/tmux command is shell-quoted for each shell it passes through (tested against hostile names in `test/ssh-quoting.test.js`); host names that look like ssh options are refused.
- Rooms: only the builder can write files, only with "Allow edits"; it may run test runners (`pytest`, `npm test`, `go test`, …) but no other shell commands. Everyone else is read-only.
- Agent Hub never answers folder-trust prompts on its own and never touches your agent credentials.

## Development
```bash
npm test        # screen-understanding tests (no Electron needed)
npm run dev     # logs every hook payload to the console
```
Each terminal agent is understood through `lib/screen.js` (pure functions shared by the main process, the renderer and the tests). When a CLI update breaks detection, save the new screen to `test/fixtures/`, add a case to `test/screen.test.js`, and fix `lib/screen.js`.

`AGENT_HUB_USERDATA=/tmp/hub-dev AGENT_HUB_PORT=47799 npx electron . --remote-debugging-port=9333` runs a second, isolated instance that you can drive over CDP.

## Files
| | |
|---|---|
| `main.js` | ptys, SSH, hook server, state tracking, notifications |
| `collab.js` | room engine (adapters + orchestrators) |
| `usage.js` | usage-limit probes |
| `lib/screen.js` | menu / prompt / usage-screen parsing (tested) |
| `renderer.js` / `rooms.js` / `usage-ui.js` | UI |
| `i18n.js` | translations |

## License
MIT
