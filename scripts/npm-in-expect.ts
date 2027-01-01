/** Runs npm in `expect`, for a caller without a TTY. */

/** Seconds from npm's address until the script opens the approval page itself */
const DIRECT_PAGE_AFTER = 45

/**
 * Tcl program that drives an interactive npm command on our behalf:
 *  - spawns the command with a PTY (so npm thinks it's interactive)
 *  - sends Enter when npm prompts "Press ENTER to open in the browser…"
 *  - waits up to 10 minutes for the user to authorize in the browser
 *  - inherits stdout so all npm output streams through
 *
 * `npm login` opens `https://www.npmjs.com/login?next=/login/cli/<id>`. After the sign-in there, the
 * approval page sometimes fails to load, and npm waits on. So if the login is not done after
 * `directPageAfter` seconds, this opens the approval page once. Not earlier, because a browser that
 * is not signed in needs the first address. `npm publish` opens its own page, `/auth/cli/<id>`.
 */
export function expectScript(args: string[], directPageAfter = DIRECT_PAGE_AFTER): string {
  const open = process.platform === 'darwin' ? 'open' : 'xdg-open'
  const loginAddress =
    '  -re {[\\r\\n]https://www\\.npmjs\\.com/login\\?next=/login/cli/([A-Za-z0-9-]+)[\\r\\n]} ' +
    `{ if {!$opened} { set id $expect_out(1,string); set timeout ${directPageAfter} }; exp_continue }`
  return [
    'set timeout 600',
    'set id ""',
    'set opened 0',
    'log_user 1',
    ['spawn', 'npm', ...args].map(quoteForTcl).join(' '),
    'expect {',
    ...(args[0] === 'login' ? [loginAddress] : []),
    '  -re {Press \\[Enter\\] to open in the browser} { send "\\r"; exp_continue }',
    '  -re {Press ENTER to open}                      { send "\\r"; exp_continue }',
    '  -re {to open in the browser}                   { send "\\r"; exp_continue }',
    '  timeout {',
    '    if {$id eq "" || $opened} { puts stderr "*** timeout ***"; exit 2 }',
    '    set opened 1',
    '    set timeout 600',
    '    set page "https://www.npmjs.com/login/cli/$id"',
    `    if {[catch {exec ${open} $page >& /dev/null &}]} {`,
    '      puts "\\nThe login is not done yet, and no browser could be opened. Open $page and approve the login there."',
    '    } else {',
    '      puts "\\nThe login is not done yet, so the script opened $page in your browser. Approve the login there."',
    '    }',
    '    exp_continue',
    '  }',
    '  eof',
    '}',
    'catch wait result',
    'exit [lindex $result 3]',
  ].join('\n')
}

/** Minimal Tcl quoting: leave alphanum/safe punctuation alone, brace-wrap the rest. */
function quoteForTcl(s: string): string {
  if (/^[A-Za-z0-9._/@:=-]+$/.test(s)) return s
  if (!/[{}\\]/.test(s)) return `{${s}}`
  return `"${s.replace(/[\\$[\]"]/g, (c) => `\\${c}`)}"`
}
