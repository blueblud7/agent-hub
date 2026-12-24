# Security

Agent Hub starts agent CLIs, opens SSH connections and can run commands on your servers, so reports are taken seriously.

**Reporting.** Please use GitHub's private reporting: the **Security** tab of this repository → **Report a vulnerability**. Do not open a public issue for something exploitable.

**In scope:** anything that lets a web page, a file shown in the Files panel, a server you connect to, or another user on a shared server run commands as you, read your sessions, or answer prompts on your behalf.

**Good to know**
- The hook server and the phone inbox are the only listeners. The hook server binds to `127.0.0.1`; the phone inbox is off until you turn it on and is protected by a random link token, without TLS on a LAN.
- The downloads are not notarized by Apple yet. Verify the `.sha256` file next to each zip.
- Supported version: the latest release.
