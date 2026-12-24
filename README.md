<img src="assets/icon.png" width="96" alt="">

# Agent Hub

One window for all your coding agents — **Claude Code, Codex, agy (Antigravity), Ollama** — running locally, on SSH servers, or as web sessions (claude.ai, Claude Code cloud, Codex cloud, Gemini).
Instead of hopping between terminals, sessions that need you show up as **cards in an inbox** you can answer in place, and agents can **work together in rooms**.

[한국어](README.ko.md) · **[Tutorial (한국어)](docs/TUTORIAL.ko.md)**

![Agent Hub: a Claude Code session, a roundtable room between agy and Codex, inbox cards for both, and the usage rings](docs/screenshot.png)

## Install

**Download (macOS).** Get `Agent-Hub-<version>-mac-arm64.zip` (Apple Silicon) or `-mac-x64.zip` (Intel) from the [latest release](https://github.com/blueblud7/agent-hub/releases/latest), unzip, and move **Agent Hub** to Applications.

The download is not notarized by Apple yet, so macOS blocks the first launch. Open it once, then go to **System Settings → Privacy & Security** and choose **Open Anyway**. Or clear the download flag yourself:

```bash
xattr -dr com.apple.quarantine "/Applications/Agent Hub.app"
```

The first time the app reaches a server on your network, macOS asks for **Local Network** access; allow it, or LAN hosts fail with "No route to host". The app tells you when a newer release is out.

**From source (macOS, Linux untested).** Updates itself from git.

```bash
git clone https://github.com/blueblud7/agent-hub && cd agent-hub
npm install
npm start
```

**Requirements:** the agent CLIs you use (`claude`, `codex`, `agy`, `cursor-agent`, `ollama`, …) on your `PATH`, and `tmux` wherever sessions should outlive the app (this Mac and your servers). Servers come from `~/.ssh/config` and use key-based login. Running from source needs Node 20+.

> Status: **beta**, built for developers. See the [changelog](CHANGELOG.md). Agent CLIs change their screens often; see *Development* for how to keep the screen tests up to date.

## Features

**Sessions**
- Terminal tiles for local and SSH agents (xterm.js + node-pty), web tiles for claude.ai and friends
- SSH sessions run inside tmux on the server, so they survive disconnects and reattach on restart (falls back to a plain shell where tmux is missing)
- **Discover servers**: scans every account of a server from `~/.ssh/config` for tmux sessions, running agents and Ollama models. Claude sessions started in some other terminal can't be taken over, but **Resume here** lists that folder's recent conversations (by title) and reopens the one you pick with `claude --resume` inside tmux, optionally stopping the original process first
- Per-session themes (Claude, Codex, Antigravity, Ollama, Ocean, Dracula, Solarized, Forest, Rose, Paper, Mono)
- English by default, Korean included (EN / 한국어 toggle)

**Agents & accounts**
- Knows Claude Code, Codex, Antigravity (agy), Gemini CLI, OpenCode, Cursor Agent, Muse Code and Ollama: which are installed, and whether each CLI says it is signed in.
- **Log in** opens a terminal that runs that CLI's own login (`claude auth login`, `codex login`, `agy login`, `opencode auth login`, `cursor-agent login`, …) on this machine or on a server. Agent Hub never handles the credentials.
- Rooms cover Claude Code, Codex, agy, Cursor and Ollama; the usage panel covers Claude Code, Codex and agy. The other agents run as sessions.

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

**Git workflow** (local sessions and build-loop rooms)
- Start a task in its own **worktree** (`hub/<name>` branch in `<repo>.worktrees/`), so several agents can work on one repository at once.
- **Changes** (⎇ on the tile, or "Review changes" on a finished card): files with +/- counts, a coloured diff of everything the task changed against its base branch, then **Commit**, **Push** and **Create pull request** (`gh pr create --fill`).

**Phone inbox**
- Off by default. Turn it on under *Phone inbox* and scan the QR code: your phone's browser shows the same cards and can pick an option, press Enter/Esc, or type a reply.
- Reachable on the same Wi-Fi or over Tailscale. Access needs the pairing link (a random 128-bit token); "Make a new link" revokes the old one. Plain HTTP, so use a network you trust or the Tailscale link.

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

## Server discovery

**Where the list comes from.** Servers are read from `~/.ssh/config` (`Host`, `HostName`, `User`, `Port`). Aliases that point at the same `HostName` are grouped, so one button scans every account you have on that machine. **＋ Add server** writes a new `Host` block for you (with a live preview and a `config.agenthub-bak` backup), tests key login, and if the key isn't installed yet opens a terminal running `ssh-copy-id` where you type the password once.

**What a scan does.** For each account it runs one read-only `ssh -o BatchMode=yes <alias> sh -s` with a small script on stdin that reports: installed tools (`claude`, `codex`, `agy`, `ollama`, `tmux`), your tmux sessions, your running agents with their folder and whether they're inside tmux, Ollama models, and the titles of recent Claude conversations in those folders (for **Resume here**). Nothing is installed or changed by a scan.

**Who can see what.** Exactly what you could see by typing `ssh` yourself:
- only servers and accounts you can already log in to **with a key** — password-only accounts are skipped;
- only **your account's** processes, tmux sessions and conversations — other users on the same server are invisible;
- someone else running Agent Hub sees their own `~/.ssh/config` and keys, nothing of yours. The app has no server list or account of its own.

The only file Agent Hub leaves on a server is the hook token (`~/.agent-hub/hook-<port>`, mode 600), written when you open a session there.

**tmux in one picture.** The agent runs inside tmux *on the server*; Agent Hub only attaches a view over ssh. Closing the app or losing Wi-Fi detaches the view, the agent keeps running, and ▶ Start reattaches later.

```
[server]  tmux ── claude (keeps running)
            ▲ attach / detach
[your Mac] Agent Hub ──ssh──┘
```

## Windows servers
Agent Hub recognizes OpenSSH for Windows from its SSH banner (no login needed) and switches to PowerShell: sessions, server discovery, hook setup and "Resume here"-style process stop all work, but Windows has no tmux, so a Windows session ends when Agent Hub closes. **Set up key login** puts your key where Windows expects it (`C:\ProgramData\ssh\administrators_authorized_keys` for administrators, `~\.ssh\authorized_keys` otherwise). Server-side usage and room participants other than Ollama are Unix-only for now. *Tested against the command generation and a real Windows banner; not yet run end-to-end on a Windows server — reports welcome.*

Password-only accounts: **Log in with password** opens a terminal for a one-time `ssh` login and keeps that connection for 4 hours, so scans and usage can reuse it. Agent Hub never sees or stores the password.

## Security
- The hook server listens on `127.0.0.1` only and rejects requests without a per-profile token.
- Each place gets its own token, derived from a per-profile secret: one for this machine and one per ssh host. A token only authenticates hooks for sessions running in that place, so an account on one server can't forge events for sessions elsewhere.
- Tokens live in `~/.agent-hub/hook-<port>` (mode 600) and hooks read them with `curl -H @file`, so they never show up in `ps` for other users on a shared server.
- Every folder, session and host name that ends up in an ssh/tmux command is shell-quoted for each shell it passes through (tested against hostile names in `test/ssh-quoting.test.js`); host names that look like ssh options are refused.
- Rooms: only the builder can write files, only with "Allow edits"; it may run test runners (`pytest`, `npm test`, `go test`, …) but no other shell commands. Everyone else is read-only.
- Agent Hub never answers folder-trust prompts on its own and never touches your agent credentials.

## Build an app
```bash
npm run build      # for this Mac → dist/Agent Hub-darwin-arm64/Agent Hub.app (drag it to Applications)
npm run dist       # for other people → dist/Agent-Hub-<version>-mac-{arm64,x64}.zip with checksums
```
The built app and `npm start` share sessions and settings. `npm run build` signs with a certificate from your keychain when one exists, so the Local Network permission survives rebuilds. `npm run dist` signs ad-hoc so nothing personal ends up in the download; set `AGENT_HUB_SIGN` to a "Developer ID Application" identity and `AGENT_HUB_NOTARY_PROFILE` to a `notarytool` keychain profile to sign and notarize instead (that path is untested). Pushing a tag `vX.Y.Z` makes GitHub Actions build the zips and attach them to a draft release.

## Free talk rooms

Besides Roundtable, Build loop and Group chat, a room can run as **Free talk**: the agents carry the conversation themselves. Each one adds a piece and ends with who goes next; it stops when two speakers in a row propose to end, or at the turn limit (2–40, default 12). Give each participant a one-line character if you like, and write a message at any time to steer it. With **interjections** on (the default), the others listen to every turn and may cut in right away to correct a mistake or ask for a change; whoever they address answers before the talk moves on. Listeners with nothing to say stay silent, but each turn then costs one call per participant. When the room has a workspace folder, the conversation is saved there as Markdown. Running the room again continues where it stopped.

## Files

The 🗂 button on a session opens its working folder: browse folders and preview text files, images (PNG, JPEG, GIF, WebP, SVG), Markdown (rendered, with a Source toggle), HTML pages (rendered in an isolated web view that cannot reach the app) and PDFs without leaving the app. Markdown is sanitized before it is shown: scripts never run, remote images are not fetched, relative images and links resolve inside the folder, and web links open in your browser. It works for sessions on this Mac and on Linux servers (read over SSH), and is read-only. **Send path to session** types the file's path into that session's prompt so you can ask the agent about it. Text previews stop at 400 KB, images at 6 MB and PDFs at 25 MB.

Links in a terminal are clickable. A click shows a small menu: open in your browser (where you are already signed in), open as a web tile beside your sessions, or copy the link, complete even when the terminal wrapped it. ⌘-click opens the browser straight away.

## Adding your own agent

Any CLI agent can be added without changing the code. Put one JSON file per agent in the `agents` folder of the data directory (**Agents & accounts → Open agents folder**) and reopen Agent Hub:

```json
{ "id": "my-agent", "label": "My Agent", "run": "my-agent",
  "login": "my-agent login", "status": "my-agent whoami", "okPattern": "logged in",
  "mark": "MA", "color": "#8b5cf6" }
```

Only `id`, `label` and `run` are required. The agent then appears in New session, in Agents & accounts (with Log in and, when `status` and `okPattern` are given, its sign-in state) and in Discover servers when its program is installed there. Plug-in agents run as sessions; rooms and usage stay limited to the built-in agents. MCP servers and plugins are not managed here: each CLI keeps using its own configuration.

## Reopening and working away from your network

- When the app opens it starts your sessions again (Settings → When the app opens). Server sessions reattach to their tmux session; a local Claude Code session continues its most recent conversation in that folder.
- Servers reached by a LAN address stop responding once you leave that network. If a server runs Tailscale, Discover servers shows **Use Tailscale address**: it rewrites `HostName` for that server's entries in `~/.ssh/config` (backup first) and adds `HostKeyAlias` so the host key you already trust keeps being used.
- Local sessions can run in tmux too (the default when tmux is installed): they keep running when you close Agent Hub and reattach when it opens. **This Mac** in Discover servers lists local tmux sessions and running agents.
- Each account in Discover servers has ✎ (edit) and 🗑 (remove from `~/.ssh/config`).

## Updating
Agent Hub checks GitHub on start and every 6 hours. When there are new commits, a banner at the top of the sidebar lists them. **Install update** fast-forwards the install (`git pull --ff-only`) and runs `npm install` only if dependencies changed, while the app keeps running; the new version applies the next time you open Agent Hub, or right away with **Restart now**. Server sessions keep running in tmux across restarts. If you edited files in the install folder, the update waits until you commit or stash them. The ⟳ button in the sidebar footer checks right away.

Manual update: `git pull && npm install`.

The downloaded app cannot update itself: it checks GitHub for a newer release, shows a banner, and **Download** opens the release page. Replace the app in Applications; sessions and settings stay. Report security issues as described in [SECURITY.md](SECURITY.md).

## Development
```bash
npm test        # screen-understanding tests (no Electron needed)
npm run dev     # logs every hook payload to the console
```
Each terminal agent is understood through `lib/screen.js` (pure functions shared by the main process, the renderer and the tests). When a CLI update breaks detection, save the new screen to `test/fixtures/`, add a case to `test/screen.test.js`, and fix `lib/screen.js`.

`AGENT_HUB_USERDATA=/tmp/hub-dev AGENT_HUB_PORT=47799 npx electron . --remote-debugging-port=9333` runs a second, isolated instance that you can drive over CDP.

## Project layout
| | |
|---|---|
| `main.js` | ptys, SSH, hook server, state tracking, notifications |
| `collab.js` | room engine (adapters + orchestrators) |
| `usage.js` | usage-limit probes |
| `lib/gitflow.js` | worktrees, diff, commit, push, PR |
| `mobile.js` | phone inbox server |
| `lib/screen.js` | menu / prompt / usage-screen parsing (tested) |
| `renderer.js` / `rooms.js` / `usage-ui.js` | UI |
| `i18n.js` | translations |

## License
MIT
