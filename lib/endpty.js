// End a terminal for sure. kill() only sends SIGHUP, which a shell can ignore or miss while it is
// starting; closing our side of the terminal then gives it end-of-input, so nothing is left behind.
module.exports = function endPty(p, wait = 1500) {
  let exited = false;
  p.onExit(() => { exited = true; });
  try { p.kill(); } catch {}
  setTimeout(() => { if (!exited) try { p.destroy(); } catch {} }, wait).unref?.();
};
