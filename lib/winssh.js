// Windows servers (OpenSSH for Windows).
//
// Windows has no sh/tmux/proc, and the server's default ssh shell may be cmd.exe or PowerShell.
// Everything we run there is a PowerShell script passed as `powershell -EncodedCommand <base64>`:
// base64 has no characters either shell treats specially, so no quoting is involved.
// Scripts stay compatible with Windows PowerShell 5.1 (the built-in one).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WinSsh = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const isWindowsBanner = line => /OpenSSH_for_Windows|Windows/i.test(String(line || ''));

  // -EncodedCommand takes base64 of UTF-16LE
  const encode = script => (typeof Buffer !== 'undefined' ? Buffer.from(script, 'utf16le').toString('base64') : null);
  const ps = script => `powershell -NoLogo -NoProfile -NonInteractive -EncodedCommand ${encode(script)}`;
  const psInteractive = script => `powershell -NoLogo -NoExit -EncodedCommand ${encode(script)}`;
  // For non-interactive scripts: a tiny loader on the command line, the script itself on stdin.
  // Keeps long scripts under cmd.exe's 8191-character limit and secrets out of the process list.
  const stdinLoader = () => ps('$s = [Console]::In.ReadToEnd(); & ([ScriptBlock]::Create($s))');
  // single-quoted PowerShell string ('' escapes ')
  const q = s => `'${String(s).replace(/'/g, "''")}'`;
  const pathExpr = p => /^~([\\/]|$)/.test(p) ? `(Join-Path $HOME ${q(p.slice(2) || '.')})` : q(p);

  // Interactive session: env for hooks, PATH, folder, then the agent; -NoExit leaves a shell afterwards.
  function sessionScript({ id, port, cwd, agent, model, command, resume, run }) {
    const lines = [
      `$env:AGENT_HUB_SESSION = ${q(id)}; $env:AGENT_HUB_PORT = ${q(port)}`,
      `$env:Path = "$HOME\\.local\\bin;$env:Path"`,
    ];
    if (cwd) lines.push(`if (-not (Test-Path -LiteralPath ${pathExpr(cwd)})) { New-Item -ItemType Directory -Force -Path ${pathExpr(cwd)} | Out-Null }`, `Set-Location -LiteralPath ${pathExpr(cwd)} -ErrorAction SilentlyContinue`);
    const hooks = `(Join-Path $HOME '.agent-hub\\claude-hooks.json')`;
    if (agent === 'claude') {
      const r = /^[0-9a-f-]{36}$/i.test(resume || '') ? ` --resume ${resume}` : '';
      lines.push(`if (Test-Path ${hooks}) { claude${r} --settings ${hooks} } else { claude${r} }`);
    } else if (agent === 'codex') lines.push('codex');
    else if (agent === 'agy') lines.push('agy');
    else if (agent === 'ollama') lines.push(`ollama run ${q(String(model || 'llama3.2').replace(/[^\w.:\/-]/g, ''))}`);
    else if (agent === 'custom' && command) lines.push(command);   // the user's own command, as typed
    else if (run && /^[\w.-]+( [\w.-]+)*$/.test(run)) lines.push(run);   // other known agents (gemini, opencode, …)
    return lines.join('\n');
  }

  // Token header + Claude hook settings into ~\.agent-hub, readable by the user only.
  function setupScript({ port, header, hooksJson }) {
    return [
      `$d = Join-Path $HOME '.agent-hub'; New-Item -ItemType Directory -Force $d | Out-Null`,
      `$h = Join-Path $d ${q('hook-' + port)}`,
      `[IO.File]::WriteAllText($h, ${q(header)})`,
      `[IO.File]::WriteAllText((Join-Path $d 'claude-hooks.json'), ${q(hooksJson)})`,
      `icacls $d /inheritance:r /grant:r "$($env:USERNAME):(OI)(CI)F" /grant:r 'SYSTEM:(OI)(CI)F' | Out-Null`,
      `'ok'`,
    ].join('\n');
  }

  // Discovery: the same @INFO/@P/@OL lines as the Unix probe.
  function probeScript() {
    return String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$env:Path = "$HOME\.local\bin;$env:Path"
function W($n) { $c = Get-Command $n -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1; if ($c) { $c.Source } else { '' } }
"@INFO|$env:USERNAME|$env:COMPUTERNAME||$(W claude)|$(W codex)|$(W agy)|$(W curl)|$(W ollama)"
"@OS|windows"
$me = "$env:USERDOMAIN\$env:USERNAME"
Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match '(^|[\\/"\s])(claude|codex|agy)(\.exe|\.cmd|\.ps1)?("|\s|$)' -and $_.CommandLine -notmatch 'app-server|EncodedCommand' } | ForEach-Object {
  $o = Invoke-CimMethod -InputObject $_ -MethodName GetOwner
  if ("$($o.Domain)\$($o.User)" -eq $me) {
    $age = (New-TimeSpan -Start $_.CreationDate -End (Get-Date)).ToString('d\-hh\:mm\:ss')
    "@P|$($_.ProcessId)|win|$age|0||$($_.CommandLine -replace '\|','/')"
  }
}
if (W ollama) { $m = (ollama list 2>$null | Select-Object -Skip 1 | ForEach-Object { ($_ -split '\s+')[0] } | Where-Object { $_ -and $_ -notmatch 'embed|bge-|minilm' }) -join ','; "@OL|$m" }
`;
  }

  // Key login: append the public key where Windows OpenSSH reads it. Administrators use
  // C:\ProgramData\ssh\administrators_authorized_keys (and need its ACL fixed); others ~\.ssh\authorized_keys.
  function keyInstallScript(pubkey) {
    return [
      `$k = ${q(String(pubkey).trim())}`,
      `$admin = (New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)`,
      `if (-not $admin) { $admin = [bool](net localgroup administrators 2>$null | Where-Object { $_.Trim() -eq $env:USERNAME }) }`,
      `if ($admin) { $f = Join-Path $env:ProgramData 'ssh\\administrators_authorized_keys' } else { $s = Join-Path $HOME '.ssh'; New-Item -ItemType Directory -Force $s | Out-Null; $f = Join-Path $s 'authorized_keys' }`,
      `try {`,
      `  if (-not ((Get-Content $f -ErrorAction SilentlyContinue) -contains $k)) { Add-Content -Path $f -Value $k -Encoding ascii -ErrorAction Stop }`,
      `  if ($admin) { icacls $f /inheritance:r /grant '*S-1-5-32-544:F' /grant 'SYSTEM:F' | Out-Null }`,
      `  Write-Host "Key installed in $f"`,
      `} catch { Write-Host "Could not write $f : $($_.Exception.Message)"; if ($admin) { Write-Host 'Administrator accounts need an elevated session to write there.' } }`,
    ].join('\n');
  }

  return { isWindowsBanner, encode, ps, psInteractive, stdinLoader, q, sessionScript, setupScript, probeScript, keyInstallScript };
});
