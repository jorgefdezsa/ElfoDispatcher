# Security policy

## Reporting a vulnerability

Please do not open a public issue. Report it privately through
[GitHub private vulnerability reporting](https://github.com/jorgefdezsa/ElfoDispatcher/security/advisories/new).

Include steps to reproduce and the affected version or commit. You can expect
a first answer within a few days.

## Notes for deployers

- `SANTA_API_KEY` is mandatory in production: the server refuses to start without it.
- Set `TRUST_PROXY` when running behind a proxy so rate limits use the real client IP.
- Never commit `.env` files; only `.env.example` is tracked.
