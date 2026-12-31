# Changelog

## Unreleased

- Fixed: every terminal the app started left two file handles open (a node-pty 1.1.0 bug), including the background usage checks. After about 500 starts macOS could not open new terminals in any app until Agent Hub quit.
- Fixed: closing a room while it was running left its agents working in the background.
- Closed sessions and rooms are now fully dropped from memory, and preview copies of server files are removed as the next one opens.

## 0.2.0

First version with a download. Everything since the 0.1.0 alpha:

**Install and update**
- macOS downloads for Apple Silicon and Intel (zip). The built app tells you when a newer release is out.
- Git installs update in the background and apply on the next launch; nothing restarts on its own.
- Settings (⌘,): language, appearance (system / light / dark), font size, notifications, what reopens on launch.

**Sessions**
- Sessions on this Mac can run in tmux too, so they survive closing the app. Reopening the app reattaches everything, and local Claude Code sessions continue their last conversation.
- Edit a session after creating it, including its kind (local / SSH / web). Missing working folders are created; a folder picker browses the server and makes new folders.
- Plain-text questions from an agent become inbox cards, not just menus. Card previews can be selected and copied.
- Terminal links open a small menu: browser, tile, or copy.

**Servers**
- Add, edit and delete servers from Discover; set up key login or log in with a password from there.
- "This Mac" in Discover. One-click switch of a server to its Tailscale address.
- Resume marks conversations that are open elsewhere as "In use" and never stops a Claude desktop app session.
- Windows servers (OpenSSH + PowerShell). Not yet run end-to-end on a real Windows host.

**Agents and rooms**
- Agent registry with sign-in status and one-click login: Claude Code, Codex, Antigravity, Gemini CLI, OpenCode, Cursor, Muse, Ollama. Add your own with a JSON file.
- Cursor can join rooms. New Free talk mode: agents pass the turn themselves, interject to request fixes, and save the result as Markdown.
- Usage shows one ring per account; hover for details. Places that share an account are grouped.

**Files and Git**
- Files panel: browse a session's folder (local or server) and preview text, images, Markdown, PDF and HTML.
- Per-session git worktrees, a Changes view with diff, commit, push and pull request.
- Phone inbox: answer cards from a phone on your network or over Tailscale (off by default).

**Under the hood**
- Electron 45 (was 33, which no longer gets security fixes).
- 97 tests.

## 0.1.0

First alpha: local, SSH and web sessions on one screen, inbox cards, collaboration rooms, usage limits.
