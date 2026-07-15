# WeChat Publisher

A local-first WeChat publishing workspace. Phase 1 provides the authenticated application shell, encrypted provider settings, brand settings, and the local development/test toolchain.

## Supported local platform

- **Node.js:** Node.js 24.x (`.node-version` pins the validated 24.18.0 toolchain).
- **Package manager:** npm 11.16.0, recorded in `package.json`.
- **Operating systems:** macOS and Linux. The local MVP is intentionally limited to these POSIX platforms.
- **POSIX dependencies:** administrator reset uses an interactive terminal and `stty`; the E2E lifecycle harness also relies on POSIX process and signal behavior. Native Windows is not supported for the Phase 1 local reset/E2E toolchain.

Install with `npm ci`, then use `npm run dev` for the localhost-only development server. Run `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`, and `npm run test:e2e -- --workers=2` for the release-readiness checks.

## Local administrator reset

Run `npm run admin:reset` only from an interactive terminal on supported macOS or Linux hosts. The command refuses unsupported operating systems before opening application data, refuses to run while the application lock is active, prints the database path and irreversible-access warning, and requires the exact phrase `RESET LOCAL ADMIN` before reading the new password without terminal echo.
