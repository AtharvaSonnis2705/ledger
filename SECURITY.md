# Security

## What's protected

| Threat | Protection |
|---|---|
| Someone copies the database file | SQLCipher (AES-256). The key is derived from the passphrase with scrypt (N=2^17, r=8, p=1) and is never written to disk. |
| Someone uses an unlocked computer | Locks after 10 idle minutes. Locking closes the database and drops the key. |
| Guessing the passphrase in the app | A growing lockout starts at the fifth wrong attempt. Attempts are counted before the check runs, so parallel guesses don't get around it. |
| A malicious website reaching the local app | Host allowlist (DNS rebinding) and an Origin check on every write. |
| Injected scripts | A strict Content-Security-Policy with a new nonce per request, and no third-party code. |
| Stolen session cookies | HttpOnly, SameSite=Strict, 256-bit random tokens. The server keeps only their hashes. Over HTTPS the cookies are also Secure with the `__Host-` prefix. |
| One demo visitor reading another's data | Separate folder, database, salt and key for each visitor. Database access throws unless it runs inside a verified session. |
| Demo abuse | Limits on ledgers per address, total ledgers, database size and upload size. Restoring backups and outside requests are off. |

## What isn't protected

- **While a ledger is unlocked, its key is in the server's memory.** On your own computer, that means malware running as you could read it. In the public demo, it means whoever runs the server could. Don't put real financial data in the demo.
- **A lost passphrase can't be recovered.**
- **`outbound.log` isn't encrypted** in the version you run yourself. It lists the ticker symbols you've looked up, but no quantities or amounts. Full-disk encryption covers it.
- **A weak passphrase is still weak.** scrypt slows guessing against a stolen file; it doesn't prevent it.
- **There has been no independent security audit.**

## Reporting a problem

Please open a private report from the repository's **Security** tab instead of a public issue.
