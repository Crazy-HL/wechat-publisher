# WeChat Publisher Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a locally runnable, password-protected WeChat Publisher shell with SQLite persistence, encrypted secrets, AI provider settings, brand settings, and a verified development/test toolchain.

**Architecture:** Use one Next.js App Router application for UI and local HTTP APIs, plus shared TypeScript modules under `src/modules`. SQLite is accessed through Drizzle and all repositories accept an explicit database handle for testability. Sensitive settings are encrypted before persistence; the administrator password is never stored reversibly.

**Tech Stack:** Node.js 24, npm 11, Next.js 16.2.10, React 19.2.7, TypeScript 5.9.3, Tailwind CSS 4.3.2, Drizzle ORM 0.45.2, drizzle-kit 0.31.10, better-sqlite3 12.11.1, Zod 4.4.3, Argon2 0.44.0, jose 6.2.3, Vitest 4.1.10, Testing Library 16.3.2, Playwright 1.61.1.

## Global Constraints

- Run only on the local machine and bind the application to `127.0.0.1` by default.
- Support exactly one administrator and one active brand profile in the MVP UI.
- Store AI keys and future WeChat secrets only as encrypted values; never write plaintext secrets to logs, snapshots, or database columns.
- Use the warm editorial visual direction: paper background, orange-red accent, dark-brown text, restrained shadows, and rounded cards.
- Keep repositories, services, route handlers, and UI components in separate focused files.
- Use TDD for every domain behavior and create a commit after each task.
- Do not add workflow scheduling, article generation, or WeChat publishing in this phase.

---

## Planned File Map

```text
package.json                         scripts, pinned dependencies
next.config.ts                      local-only Next configuration
src/app/layout.tsx                  root document
src/app/globals.css                 editorial design tokens
src/app/page.tsx                    authenticated dashboard empty state
src/app/login/page.tsx              administrator login/bootstrap page
src/app/settings/page.tsx           settings workspace
src/app/api/auth/*                  bootstrap/login/logout routes
src/app/api/settings/*              settings routes and provider tests
src/components/app-shell.tsx        persistent product navigation
src/components/ui/*                 focused shared controls
src/modules/db/client.ts            SQLite and Drizzle factory
src/modules/db/schema.ts            phase-one tables
src/modules/db/migrate.ts           migration entry point
src/modules/auth/*                  password, session, guards, repository
src/modules/security/crypto.ts      envelope encryption helpers
src/modules/security/machine-key.ts local 0600 worker-key protection
src/modules/settings/*              encrypted setting and brand services
src/lib/env.ts                      validated environment
src/proxy.ts                        route protection
scripts/dev.mjs                     start local Next process
scripts/migrate.ts                  apply local migrations
tests/unit/*                        domain tests
tests/integration/*                 SQLite and route integration tests
tests/e2e/*                         browser tests
```

### Task 1: Scaffold the local application and test harness

**Files:**
- Modify: `.gitignore`
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `next.config.ts`
- Create: `postcss.config.mjs`
- Create: `eslint.config.mjs`
- Create: `vitest.config.ts`
- Create: `playwright.config.ts`
- Create: `src/app/layout.tsx`
- Create: `src/app/globals.css`
- Create: `src/app/page.tsx`
- Create: `src/components/app-shell.tsx`
- Create: `scripts/dev.mjs`
- Create: `tests/setup.ts`
- Test: `tests/unit/app-shell.test.tsx`

**Interfaces:**
- Produces: `AppShell({ children, activePath }: AppShellProps): JSX.Element`
- Produces: npm scripts `dev`, `build`, `lint`, `typecheck`, `test`, `test:watch`, `test:e2e`

- [ ] **Step 1: Write the failing shell test**

```tsx
// tests/unit/app-shell.test.tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppShell } from "@/components/app-shell";

describe("AppShell", () => {
  it("renders the approved primary navigation", () => {
    render(<AppShell activePath="/">content</AppShell>);
    for (const label of ["今日工作台", "内容日历", "AI 创作", "选题库", "文章库", "工作流", "审核队列", "发布记录", "设置"]) {
      expect(screen.getByRole("link", { name: label })).toBeInTheDocument();
    }
    expect(screen.getByText("content")).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Create the pinned package and test configuration, then verify the test fails**

```json
// package.json
{
  "name": "wechat-publisher",
  "private": true,
  "scripts": {
    "dev": "node scripts/dev.mjs",
    "build": "next build",
    "start": "next start -H 127.0.0.1",
    "lint": "eslint .",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "test:watch": "vitest",
    "test:e2e": "playwright test"
  },
  "dependencies": {
    "@hookform/resolvers": "5.4.0",
    "@tailwindcss/postcss": "4.3.2",
    "argon2": "0.44.0",
    "better-sqlite3": "12.11.1",
    "date-fns": "4.4.0",
    "drizzle-orm": "0.45.2",
    "jose": "6.2.3",
    "lucide-react": "1.24.0",
    "next": "16.2.10",
    "postcss": "8.5.19",
    "react": "19.2.7",
    "react-dom": "19.2.7",
    "react-hook-form": "7.81.0",
    "zod": "4.4.3"
  },
  "devDependencies": {
    "@playwright/test": "1.61.1",
    "@testing-library/jest-dom": "6.9.1",
    "@testing-library/react": "16.3.2",
    "@types/better-sqlite3": "7.6.13",
    "@types/node": "24.13.3",
    "@types/react": "19.2.17",
    "@types/react-dom": "19.2.3",
    "drizzle-kit": "0.31.10",
    "eslint": "10.7.0",
    "eslint-config-next": "16.2.10",
    "happy-dom": "20.10.6",
    "tailwindcss": "4.3.2",
    "tsx": "4.23.1",
    "typescript": "5.9.3",
    "vitest": "4.1.10"
  }
}
```

```json
// tsconfig.json
{
  "compilerOptions": { "target": "ES2022", "lib": ["dom", "dom.iterable", "es2022"], "allowJs": false, "skipLibCheck": true, "strict": true, "noEmit": true, "esModuleInterop": true, "module": "esnext", "moduleResolution": "bundler", "resolveJsonModule": true, "isolatedModules": true, "jsx": "react-jsx", "incremental": true, "plugins": [{ "name": "next" }], "paths": { "@/*": ["./src/*"] } },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules"]
}
```

```ts
// next.config.ts
import type { NextConfig } from "next";
const nextConfig: NextConfig = { reactStrictMode: true, serverExternalPackages: ["better-sqlite3", "argon2"] };
export default nextConfig;
```

```js
// postcss.config.mjs
export default { plugins: { "@tailwindcss/postcss": {} } };
```

```js
// eslint.config.mjs
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
export default defineConfig([...nextVitals, ...nextTs, globalIgnores([".next/**", "coverage/**", "data/**"])]);
```

```ts
// vitest.config.ts
import path from "node:path";
import { defineConfig } from "vitest/config";
export default defineConfig({ test: { environment: "happy-dom", setupFiles: ["./tests/setup.ts"] }, resolve: { alias: { "@": path.resolve(__dirname, "src") } } });
```

```ts
// tests/setup.ts
import "@testing-library/jest-dom/vitest";
```

```ts
// playwright.config.ts
import { defineConfig } from "@playwright/test";
export default defineConfig({ testDir: "./tests/e2e", use: { baseURL: "http://127.0.0.1:3000", trace: "retain-on-failure" }, webServer: { command: "npm run dev", url: "http://127.0.0.1:3000", reuseExistingServer: !process.env.CI } });
```

```js
// scripts/dev.mjs
import { spawn } from "node:child_process";
const child = spawn("npm", ["exec", "next", "dev", "-H", "127.0.0.1"], { stdio: "inherit", shell: false });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("exit", (code) => process.exit(code ?? 1));
```

Run: `npm install && npm test -- tests/unit/app-shell.test.tsx`

Expected: FAIL because `@/components/app-shell` does not exist.

Append these runtime-only paths to `.gitignore` in the same step so the SQLite database, machine key, uploads, and browser session can never be committed:

```gitignore
# Local WeChat Publisher runtime state
data/
playwright-profile/
```

- [ ] **Step 3: Implement the app shell and approved design tokens**

```tsx
// src/components/app-shell.tsx
import Link from "next/link";
import type { ReactNode } from "react";

const groups = [
  { label: "今日", items: [["今日工作台", "/"], ["内容日历", "/calendar"]] },
  { label: "创作", items: [["AI 创作", "/create"], ["选题库", "/topics"], ["文章库", "/articles"]] },
  { label: "自动化", items: [["工作流", "/workflows"], ["审核队列", "/reviews"], ["发布记录", "/publishing"]] },
  { label: "系统", items: [["设置", "/settings"]] }
] as const;

export type AppShellProps = { children: ReactNode; activePath: string };

export function AppShell({ children, activePath }: AppShellProps) {
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link className="brand" href="/"><span className="brand-mark">文</span><span>文流</span></Link>
        {groups.map((group) => <nav key={group.label} aria-label={group.label}>
          <p className="nav-label">{group.label}</p>
          {group.items.map(([label, href]) => <Link key={href} className={activePath === href ? "nav-link active" : "nav-link"} href={href}>{label}</Link>)}
        </nav>)}
      </aside>
      <main className="workspace">{children}</main>
    </div>
  );
}
```

```css
/* src/app/globals.css */
@import "tailwindcss";
:root { --paper:#fff9f1; --surface:#fffdf9; --sidebar:#f0dfc7; --accent:#ee7246; --ink:#4b3526; --muted:#876b57; --line:#eadac7; }
* { box-sizing:border-box; }
body { margin:0; background:var(--paper); color:var(--ink); font-family:ui-sans-serif,system-ui,sans-serif; }
a { color:inherit; text-decoration:none; }
.app-shell { min-height:100vh; display:grid; grid-template-columns:220px 1fr; }
.sidebar { background:var(--sidebar); padding:24px 16px; }
.brand { display:flex; align-items:center; gap:10px; font-weight:800; margin-bottom:24px; }
.brand-mark { width:32px; height:32px; border-radius:10px; display:grid; place-items:center; background:var(--accent); color:white; }
.nav-label { margin:18px 10px 6px; color:var(--muted); font-size:11px; text-transform:uppercase; letter-spacing:.12em; }
.nav-link { display:block; padding:9px 10px; border-radius:9px; font-size:14px; }
.nav-link.active { background:var(--paper); color:#b64a29; font-weight:700; }
.workspace { padding:28px; }
```

- [ ] **Step 4: Run the unit, type, and production-build checks**

Run: `npm test -- tests/unit/app-shell.test.tsx && npm run typecheck && npm run build`

Expected: all commands exit 0; the shell test reports 1 passing test.

- [ ] **Step 5: Commit**

```bash
git add .gitignore package.json package-lock.json tsconfig.json next.config.ts postcss.config.mjs eslint.config.mjs vitest.config.ts playwright.config.ts scripts/dev.mjs src/app src/components tests/setup.ts tests/unit/app-shell.test.tsx
git commit -m "chore: scaffold local publisher app"
```

### Task 2: Add SQLite schema, migrations, and repository test helpers

**Files:**
- Create: `drizzle.config.ts`
- Create: `src/modules/db/schema.ts`
- Create: `src/modules/db/client.ts`
- Create: `src/modules/db/migrate.ts`
- Create: `scripts/migrate.ts`
- Create: `tests/helpers/database.ts`
- Test: `tests/integration/database.test.ts`

**Interfaces:**
- Produces: `createDatabase(filename: string): AppDatabase`
- Produces: `migrateDatabase(db: AppDatabase): void`
- Produces: phase-one tables `admins`, `encryptedSettings`, `brandProfiles`

- [ ] **Step 1: Write the failing migration test**

```ts
// tests/integration/database.test.ts
import { afterEach, describe, expect, it } from "vitest";
import { createTestDatabase } from "../helpers/database";

describe("database migrations", () => {
  const cleanups: Array<() => void> = [];
  afterEach(() => cleanups.splice(0).forEach((fn) => fn()));

  it("creates the administrator, setting, and brand tables", () => {
    const { sqlite, cleanup } = createTestDatabase();
    cleanups.push(cleanup);
    const names = sqlite.prepare("select name from sqlite_master where type='table'").all().map((row: any) => row.name);
    expect(names).toEqual(expect.arrayContaining(["admins", "encrypted_settings", "brand_profiles"]));
  });
});
```

- [ ] **Step 2: Run the migration test to verify it fails**

Run: `npm test -- tests/integration/database.test.ts`

Expected: FAIL because `tests/helpers/database.ts` does not exist.

- [ ] **Step 3: Implement the schema and database factory**

```ts
// src/modules/db/schema.ts
import { integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const admins = sqliteTable("admins", {
  id: text("id").primaryKey(),
  passwordHash: text("password_hash").notNull(),
  keySalt: text("key_salt").notNull(),
  wrappedDataKey: text("wrapped_data_key").notNull(),
  machineWrappedDataKey: text("machine_wrapped_data_key").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull()
});

export const encryptedSettings = sqliteTable("encrypted_settings", {
  id: text("id").primaryKey(),
  namespace: text("namespace").notNull(),
  key: text("key").notNull(),
  encryptedValue: text("encrypted_value").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull()
}, (table) => [uniqueIndex("setting_namespace_key").on(table.namespace, table.key)]);

export const brandProfiles = sqliteTable("brand_profiles", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  audience: text("audience").notNull(),
  positioning: text("positioning").notNull(),
  tone: text("tone").notNull(),
  columnsJson: text("columns_json").notNull(),
  keywordsJson: text("keywords_json").notNull(),
  forbiddenPhrasesJson: text("forbidden_phrases_json").notNull(),
  defaultAuthor: text("default_author").notNull(),
  defaultTheme: text("default_theme").notNull(),
  defaultColor: text("default_color").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull()
});
```

```ts
// src/modules/db/client.ts
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema";

export function createDatabase(filename: string) {
  const sqlite = new Database(filename);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  return { sqlite, db: drizzle(sqlite, { schema }) };
}
export type AppDatabase = ReturnType<typeof createDatabase>;
```

```ts
// src/modules/db/migrate.ts
import type { AppDatabase } from "./client";
export function migrateDatabase({ sqlite }: AppDatabase) {
  sqlite.exec(`
    create table if not exists admins (id text primary key, password_hash text not null, key_salt text not null, wrapped_data_key text not null, machine_wrapped_data_key text not null, created_at integer not null, updated_at integer not null);
    create table if not exists encrypted_settings (id text primary key, namespace text not null, key text not null, encrypted_value text not null, updated_at integer not null);
    create unique index if not exists setting_namespace_key on encrypted_settings(namespace, key);
    create table if not exists brand_profiles (id text primary key, name text not null, audience text not null, positioning text not null, tone text not null, columns_json text not null, keywords_json text not null, forbidden_phrases_json text not null, default_author text not null, default_theme text not null, default_color text not null, created_at integer not null, updated_at integer not null);
  `);
}
```

```ts
// tests/helpers/database.ts
import { createDatabase } from "@/modules/db/client";
import { migrateDatabase } from "@/modules/db/migrate";
export function createTestDatabase() {
  const database = createDatabase(":memory:");
  migrateDatabase(database);
  return { database, sqlite: database.sqlite, cleanup: () => database.sqlite.close() };
}
```

`scripts/migrate.ts` must create `data/`, open `data/wechat-publisher.db`, call `migrateDatabase`, and close the SQLite handle in a `finally` block.

- [ ] **Step 4: Run integration tests**

Run: `npm test -- tests/integration/database.test.ts`

Expected: PASS with the three required tables present.

- [ ] **Step 5: Commit**

```bash
git add drizzle.config.ts src/modules/db scripts/migrate.ts tests/helpers/database.ts tests/integration/database.test.ts
git commit -m "feat: add sqlite persistence foundation"
```

### Task 3: Implement password hashing, sessions, and envelope encryption

**Files:**
- Create: `src/modules/auth/password.ts`
- Create: `src/modules/auth/session.ts`
- Create: `src/modules/security/crypto.ts`
- Create: `src/modules/security/machine-key.ts`
- Test: `tests/unit/security.test.ts`

**Interfaces:**
- Produces: `hashPassword(password: string): Promise<string>`
- Produces: `verifyPassword(hash: string, password: string): Promise<boolean>`
- Produces: `createSessionToken(adminId: string, secret: Uint8Array): Promise<string>`
- Produces: `verifySessionToken(token: string, secret: Uint8Array): Promise<{ adminId: string }>`
- Produces: `encryptSecret(plaintext: string, key: Uint8Array): Promise<string>`
- Produces: `decryptSecret(envelope: string, key: Uint8Array): Promise<string>`
- Produces: `deriveEncryptionKey(password: string, salt: Uint8Array): Promise<Uint8Array>`
- Produces: `loadOrCreateMachineKey(path: string): Promise<Uint8Array>` creating a 32-byte file with mode `0600`
- Produces: `wrapDataKey(dataKey, wrappingKey)` and `unwrapDataKey(envelope, wrappingKey)`

- [ ] **Step 1: Write failing round-trip and rejection tests**

```ts
// tests/unit/security.test.ts
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "@/modules/auth/password";
import { decryptSecret, deriveEncryptionKey, encryptSecret } from "@/modules/security/crypto";
import { loadOrCreateMachineKey } from "@/modules/security/machine-key";

describe("local security", () => {
  it("verifies only the correct administrator password", async () => {
    const hash = await hashPassword("correct horse battery staple");
    expect(await verifyPassword(hash, "correct horse battery staple")).toBe(true);
    expect(await verifyPassword(hash, "wrong")).toBe(false);
  });

  it("encrypts secrets and rejects a different password-derived key", async () => {
    const salt = new Uint8Array(16).fill(7);
    const key = await deriveEncryptionKey("admin password", salt);
    const envelope = await encryptSecret("sk-secret", key);
    expect(envelope).not.toContain("sk-secret");
    expect(await decryptSecret(envelope, key)).toBe("sk-secret");
    await expect(decryptSecret(envelope, await deriveEncryptionKey("wrong", salt))).rejects.toThrow();
  });

  it("creates one machine key with owner-only permissions", async () => {
    const directory = await mkdtemp(join(tmpdir(), "wechat-publisher-security-"));
    const path = join(directory, "machine.key");
    const first = await loadOrCreateMachineKey(path);
    const second = await loadOrCreateMachineKey(path);
    expect(second).toEqual(first);
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    await rm(directory, { recursive: true, force: true });
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- tests/unit/security.test.ts`

Expected: FAIL because the security modules do not exist.

- [ ] **Step 3: Implement hashing, AES-GCM envelopes, and signed sessions**

```ts
// src/modules/auth/password.ts
import argon2 from "argon2";
export const hashPassword = (password: string) => argon2.hash(password, { type: argon2.argon2id });
export const verifyPassword = (hash: string, password: string) => argon2.verify(hash, password);
```

```ts
// src/modules/security/crypto.ts
import { promisify } from "node:util";
import { randomBytes, scrypt as scryptCallback, webcrypto } from "node:crypto";
const scrypt = promisify(scryptCallback);
const subtle = webcrypto.subtle;

export async function deriveEncryptionKey(password: string, salt: Uint8Array) {
  return new Uint8Array(await scrypt(password, salt, 32) as Buffer);
}
async function encryptBytes(plaintext: Uint8Array, keyBytes: Uint8Array) {
  const iv = randomBytes(12);
  const key = await subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt"]);
  const ciphertext = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext));
  return `v1.${Buffer.from(iv).toString("base64url")}.${Buffer.from(ciphertext).toString("base64url")}`;
}
async function decryptBytes(envelope: string, keyBytes: Uint8Array) {
  const [version, ivValue, ciphertextValue] = envelope.split(".");
  if (version !== "v1" || !ivValue || !ciphertextValue) throw new Error("Invalid encrypted value");
  const key = await subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]);
  return new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: Buffer.from(ivValue, "base64url") }, key, Buffer.from(ciphertextValue, "base64url")));
}
export const encryptSecret = (plaintext: string, keyBytes: Uint8Array) => encryptBytes(new TextEncoder().encode(plaintext), keyBytes);
export const decryptSecret = async (envelope: string, keyBytes: Uint8Array) => new TextDecoder().decode(await decryptBytes(envelope, keyBytes));
export const wrapDataKey = (dataKey: Uint8Array, wrappingKey: Uint8Array) => encryptBytes(dataKey, wrappingKey);
export const unwrapDataKey = (envelope: string, wrappingKey: Uint8Array) => decryptBytes(envelope, wrappingKey);
```

```ts
// src/modules/security/machine-key.ts
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { randomBytes } from "node:crypto";
export async function loadOrCreateMachineKey(path: string) {
  try { return new Uint8Array(await readFile(path)); }
  catch (error: any) { if (error.code !== "ENOENT") throw error; await mkdir(dirname(path), { recursive: true }); const key = randomBytes(32); await writeFile(path, key, { mode: 0o600, flag: "wx" }); await chmod(path, 0o600); return new Uint8Array(key); }
}
```

```ts
// src/modules/auth/session.ts
import { jwtVerify, SignJWT } from "jose";
export async function createSessionToken(adminId: string, secret: Uint8Array) {
  return new SignJWT({ adminId }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("12h").sign(secret);
}
export async function verifySessionToken(token: string, secret: Uint8Array) {
  const { payload } = await jwtVerify(token, secret);
  if (typeof payload.adminId !== "string") throw new Error("Invalid session");
  return { adminId: payload.adminId };
}
```

- [ ] **Step 4: Run focused and full unit tests**

Run: `npm test -- tests/unit/security.test.ts && npm test`

Expected: all tests pass; encrypted envelope contains no plaintext secret.

- [ ] **Step 5: Commit**

```bash
git add src/modules/auth src/modules/security tests/unit/security.test.ts
git commit -m "feat: secure local credentials and sessions"
```

### Task 4: Add administrator bootstrap, login, password reset, logout, and verified route protection

**Files:**
- Create: `src/modules/auth/repository.ts`
- Create: `src/modules/auth/service.ts`
- Create: `src/modules/auth/cookies.ts`
- Create: `src/modules/auth/server-context.ts`
- Create: `src/modules/auth/reset.ts`
- Create: `src/modules/security/data-key.ts`
- Create: `src/app/api/auth/status/route.ts`
- Create: `src/app/api/auth/bootstrap/route.ts`
- Create: `src/app/api/auth/login/route.ts`
- Create: `src/app/api/auth/logout/route.ts`
- Create: `src/app/api/auth/change-password/route.ts`
- Create: `src/app/login/page.tsx`
- Create: `src/proxy.ts`
- Create: `scripts/reset-admin.ts`
- Modify: `package.json`
- Test: `tests/integration/auth-service.test.ts`
- Test: `tests/integration/auth-reset.test.ts`
- Test: `tests/unit/auth-reset-cli.test.ts`
- Create: `tests/e2e/helpers/auth.ts`
- Test: `tests/e2e/auth.spec.ts`

**Interfaces:**
- Consumes: `AppDatabase`, password and session helpers from Tasks 2–3
- Produces: `createAuthService(database: AppDatabase, options: { sessionSecret: Uint8Array; machineKeyPath: string }): AuthService`
- Produces: `AuthService.bootstrap(password)`, `login(password)`, `changePassword(current, next)`, `hasAdmin()`
- Produces: `resetAdministratorPassword(database, { machineKeyPath, sessionKeyPath, nextPassword })` for local CLI use only
- Produces: dual-wrapped random data key: password-wrapped for password changes and machine-wrapped for the Background Worker
- Produces: `loadApplicationDataKey(database, machineKeyPath): Promise<Uint8Array>` for web and Worker settings bootstrap
- Produces: `createServerAuthContext()` loading the database, machine key, and owner-only session signing key
- Produces: `loginAsAdmin(page, password?)` shared by later authenticated browser tests

- [ ] **Step 1: Write the failing single-admin service test**

```ts
// tests/integration/auth-service.test.ts
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createTestDatabase } from "../helpers/database";
import { createAuthService } from "@/modules/auth/service";
import { loadApplicationDataKey } from "@/modules/security/data-key";

describe("AuthService", () => {
  it("bootstraps one administrator and rewraps the same data key on password change", async () => {
    const { database, cleanup } = createTestDatabase();
    const directory = await mkdtemp(join(tmpdir(), "wechat-publisher-auth-"));
    const machineKeyPath = join(directory, "machine.key");
    const service = createAuthService(database, { sessionSecret: new Uint8Array(32).fill(4), machineKeyPath });
    await service.bootstrap("a secure local password");
    const originalDataKey = await loadApplicationDataKey(database, machineKeyPath);
    expect(await service.login("a secure local password")).toMatchObject({ adminId: expect.any(String), token: expect.any(String) });
    await service.changePassword("a secure local password", "a newer secure password");
    await expect(service.login("a secure local password")).rejects.toThrow("Invalid password");
    await expect(service.login("a newer secure password")).resolves.toMatchObject({ adminId: expect.any(String) });
    expect(await loadApplicationDataKey(database, machineKeyPath)).toEqual(originalDataKey);
    await expect(service.bootstrap("another password")).rejects.toThrow("Administrator already exists");
    cleanup();
    await rm(directory, { recursive: true, force: true });
  });
});
```

```ts
// tests/integration/auth-reset.test.ts
it("resets the password from the local machine key without changing the settings data key", async () => {
  const fixture = await createBootstrappedAuthFixture();
  const before = await loadApplicationDataKey(fixture.database, fixture.machineKeyPath);
  const sessionKeyBefore = await fixture.readSessionKey();
  await resetAdministratorPassword(fixture.database, { machineKeyPath: fixture.machineKeyPath, sessionKeyPath: fixture.sessionKeyPath, nextPassword: "new local password" });
  expect(await loadApplicationDataKey(fixture.database, fixture.machineKeyPath)).toEqual(before);
  const authAfterReset = await fixture.reopenAuth();
  await expect(authAfterReset.login("new local password")).resolves.toMatchObject({ adminId: expect.any(String) });
  expect(await fixture.readSessionKey()).not.toEqual(sessionKeyBefore);
});
```

The reset test file defines `createBootstrappedAuthFixture`, including temporary database, machine-key and session-key paths, `readSessionKey`, `reopenAuth`, and cleanup. `tests/unit/auth-reset-cli.test.ts` injects a fake prompt adapter into `runResetAdminCli`, verifies that an incorrect confirmation phrase causes no write, and that matching password entries call the reset service exactly once; it never spawns a real terminal.

- [ ] **Step 2: Run the service and reset tests to verify they fail**

Run: `npm test -- tests/integration/auth-service.test.ts tests/integration/auth-reset.test.ts tests/unit/auth-reset-cli.test.ts`

Expected: FAIL because authentication and local reset services do not exist.

- [ ] **Step 3: Implement repository, service, route handlers, login form, and proxy guard**

```ts
// src/modules/auth/service.ts
import { randomBytes, randomUUID } from "node:crypto";
import { createSessionToken } from "./session";
import { hashPassword, verifyPassword } from "./password";
import { createAdminRepository } from "./repository";
import { deriveEncryptionKey, unwrapDataKey, wrapDataKey } from "../security/crypto";
import { loadOrCreateMachineKey } from "../security/machine-key";
import type { AppDatabase } from "../db/client";

type AuthOptions = { sessionSecret: Uint8Array; machineKeyPath: string };
export function createAuthService(database: AppDatabase, options: AuthOptions) {
  const repository = createAdminRepository(database);
  return {
    hasAdmin: () => repository.count().then((count) => count === 1),
    async bootstrap(password: string) {
      if (await repository.count()) throw new Error("Administrator already exists");
      const adminId = randomUUID();
      const dataKey = randomBytes(32);
      const keySalt = randomBytes(16);
      const passwordKey = await deriveEncryptionKey(password, keySalt);
      const machineKey = await loadOrCreateMachineKey(options.machineKeyPath);
      await repository.insert({ id: adminId, passwordHash: await hashPassword(password), keySalt: Buffer.from(keySalt).toString("base64url"), wrappedDataKey: await wrapDataKey(dataKey, passwordKey), machineWrappedDataKey: await wrapDataKey(dataKey, machineKey) });
      return { adminId, token: await createSessionToken(adminId, options.sessionSecret) };
    },
    async login(password: string) {
      const admin = await repository.getOnly();
      if (!admin || !await verifyPassword(admin.passwordHash, password)) throw new Error("Invalid password");
      await unwrapDataKey(admin.wrappedDataKey, await deriveEncryptionKey(password, Buffer.from(admin.keySalt, "base64url")));
      return { adminId: admin.id, token: await createSessionToken(admin.id, options.sessionSecret) };
    },
    async changePassword(current: string, next: string) {
      const admin = await repository.getOnly();
      if (!admin || !await verifyPassword(admin.passwordHash, current)) throw new Error("Invalid password");
      const dataKey = await unwrapDataKey(admin.wrappedDataKey, await deriveEncryptionKey(current, Buffer.from(admin.keySalt, "base64url")));
      const nextSalt = randomBytes(16);
      await repository.updatePassword(admin.id, { passwordHash: await hashPassword(next), keySalt: Buffer.from(nextSalt).toString("base64url"), wrappedDataKey: await wrapDataKey(dataKey, await deriveEncryptionKey(next, nextSalt)) });
    }
  };
}
```

```ts
// src/modules/security/data-key.ts
import type { AppDatabase } from "../db/client";
import { createAdminRepository } from "../auth/repository";
import { unwrapDataKey } from "./crypto";
import { loadOrCreateMachineKey } from "./machine-key";
export async function loadApplicationDataKey(database: AppDatabase, machineKeyPath: string) {
  const admin = await createAdminRepository(database).getOnly();
  if (!admin) throw new Error("Administrator is not configured");
  const machineKey = await loadOrCreateMachineKey(machineKeyPath);
  return unwrapDataKey(admin.machineWrappedDataKey, machineKey);
}
```

`createAdminRepository` must map all five credential fields exactly: `passwordHash`, `keySalt`, `wrappedDataKey`, `machineWrappedDataKey`, and timestamps. `updatePassword` updates only `passwordHash`, `keySalt`, `wrappedDataKey`, and `updatedAt`; it must preserve `machineWrappedDataKey` so Worker restart decryption remains valid.

```ts
// src/proxy.ts
import { NextRequest, NextResponse } from "next/server";
import { createServerAuthContext } from "@/modules/auth/server-context";
const publicPaths = ["/login", "/api/auth/status", "/api/auth/bootstrap", "/api/auth/login"];
export async function proxy(request: NextRequest) {
  if (publicPaths.some((path) => request.nextUrl.pathname.startsWith(path))) return NextResponse.next();
  const token = request.cookies.get("wp_session")?.value;
  try {
    if (!token) throw new Error("Missing session");
    await (await createServerAuthContext()).verifySession(token);
    return NextResponse.next();
  } catch {
    const response = NextResponse.redirect(new URL("/login", request.url));
    response.cookies.delete("wp_session");
    return response;
  }
}
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
```

`createServerAuthContext` must use the configured `data/app.db`, `data/machine.key`, and separate `data/session.key`; both key files are owner-only. It verifies the JWT signature and that the token administrator still exists. Presence of a cookie alone never grants access. Route handlers must validate JSON with Zod, set an `httpOnly`, `sameSite=strict`, `secure`-when-production cookie, and return generic authentication errors without logging passwords. `tests/e2e/helpers/auth.ts` exports `loginAsAdmin(page, password = process.env.E2E_ADMIN_PASSWORD ?? "test administrator password")`; it detects the bootstrap form on a clean database, otherwise uses the login form, and waits for the dashboard URL.

`npm run admin:reset` runs `tsx scripts/reset-admin.ts`. The command refuses to run while the app lock is active, displays the database path and irreversible local-access warning, requires the exact second-confirmation phrase `RESET LOCAL ADMIN`, reads the new password twice without echo, then calls `resetAdministratorPassword`. The reset service unwraps the existing DEK through `machineWrappedDataKey`, creates a new password hash/salt/password wrap, preserves `machineWrappedDataKey`, and atomically rotates only `data/session.key` so existing browser sessions become invalid. It never accepts the new password as a command-line flag or environment variable.

- [ ] **Step 4: Run service, reset, and browser authentication tests**

Run: `npm test -- tests/integration/auth-service.test.ts tests/integration/auth-reset.test.ts tests/unit/auth-reset-cli.test.ts && npm run test:e2e -- tests/e2e/auth.spec.ts`

Expected: bootstrap redirects to `/`, logout returns to `/login`, a second bootstrap is rejected, a forged cookie is redirected, and local reset preserves encrypted settings while the old password/session stop working.

- [ ] **Step 5: Commit**

```bash
git add package.json scripts/reset-admin.ts src/modules/auth src/modules/security/data-key.ts src/app/api/auth src/app/login src/proxy.ts tests/integration/auth-service.test.ts tests/integration/auth-reset.test.ts tests/unit/auth-reset-cli.test.ts tests/e2e/helpers/auth.ts tests/e2e/auth.spec.ts
git commit -m "feat: add single administrator authentication"
```

### Task 5: Add encrypted settings and AI provider connection tests

**Files:**
- Create: `src/modules/settings/schemas.ts`
- Create: `src/modules/settings/repository.ts`
- Create: `src/modules/settings/service.ts`
- Create: `src/modules/settings/provider-test.ts`
- Create: `src/modules/settings/bootstrap.ts`
- Create: `src/app/api/settings/providers/route.ts`
- Create: `src/app/api/settings/providers/test/route.ts`
- Create: `src/app/settings/provider-settings-form.tsx`
- Test: `tests/integration/settings-service.test.ts`
- Test: `tests/unit/provider-test.test.ts`

**Interfaces:**
- Produces: `TextProviderSettings` and `ImageProviderSettings` Zod schemas
- Produces: `createSettingsService(database, dataKey)` with `setSecret`, `getSecret`, `setJson`, `getJson`
- Produces: `createMachineSettingsService(database, machineKeyPath)` that unwraps the DEK before constructing the service
- Produces: `testTextProvider(settings, fetchImpl): Promise<ProviderTestResult>`
- Produces: `testImageProvider(settings, fetchImpl): Promise<ProviderTestResult>`

- [ ] **Step 1: Write failing encrypted persistence and provider tests**

```ts
// tests/integration/settings-service.test.ts
it("stores provider keys encrypted and returns decrypted values", async () => {
  const { database, sqlite, cleanup } = createTestDatabase();
  const service = createSettingsService(database, new Uint8Array(32).fill(9));
  await service.setSecret("ai.text", "apiKey", "sk-local-secret");
  const row = sqlite.prepare("select encrypted_value from encrypted_settings where namespace=? and key=?").get("ai.text", "apiKey") as any;
  expect(row.encrypted_value).not.toContain("sk-local-secret");
  expect(await service.getSecret("ai.text", "apiKey")).toBe("sk-local-secret");
  cleanup();
});
```

```ts
// tests/unit/provider-test.test.ts
it("tests a text provider with a minimal structured-output request", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }), { status: 200 }));
  await expect(testTextProvider({ baseUrl: "https://example.test/v1", apiKey: "key", model: "model", timeoutMs: 5000 }, fetchImpl)).resolves.toEqual({ ok: true, model: "model" });
  expect(fetchImpl).toHaveBeenCalledWith(expect.stringContaining("/chat/completions"), expect.objectContaining({ method: "POST" }));
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- tests/integration/settings-service.test.ts tests/unit/provider-test.test.ts`

Expected: FAIL because settings modules do not exist.

- [ ] **Step 3: Implement schemas, encrypted repository service, and real connection probes**

```ts
// src/modules/settings/schemas.ts
import { z } from "zod";
export const textProviderSettingsSchema = z.object({ baseUrl: z.url(), apiKey: z.string().min(1), model: z.string().min(1), temperature: z.number().min(0).max(2).default(0.7), maxOutputTokens: z.number().int().positive().default(8000), timeoutMs: z.number().int().min(1000).max(120000).default(30000) });
export const imageProviderSettingsSchema = z.object({ baseUrl: z.url(), apiKey: z.string().min(1), model: z.string().min(1), size: z.string().default("1536x1024"), quality: z.string().default("high"), timeoutMs: z.number().int().min(1000).max(180000).default(90000) });
export type TextProviderSettings = z.infer<typeof textProviderSettingsSchema>;
export type ImageProviderSettings = z.infer<typeof imageProviderSettingsSchema>;
```

```ts
// src/modules/settings/service.ts
import type { AppDatabase } from "../db/client";
import { decryptSecret, encryptSecret } from "../security/crypto";
import { createSettingsRepository } from "./repository";
export function createSettingsService(database: AppDatabase, dataKey: Uint8Array) {
  const repository = createSettingsRepository(database);
  return {
    async setSecret(namespace: string, key: string, value: string) { await repository.upsert(namespace, key, await encryptSecret(value, dataKey)); },
    async getSecret(namespace: string, key: string) { const value = await repository.get(namespace, key); return value ? decryptSecret(value, dataKey) : null; },
    async setJson(namespace: string, key: string, value: unknown) { await repository.upsert(namespace, key, await encryptSecret(JSON.stringify(value), dataKey)); },
    async getJson<T>(namespace: string, key: string) { const value = await repository.get(namespace, key); return value ? JSON.parse(await decryptSecret(value, dataKey)) as T : null; }
  };
}
```

`createSettingsRepository.upsert(namespace, key, encryptedValue)` writes only the encrypted envelope to `encrypted_settings`; repository return types must never expose a field named `apiKey` or any decrypted value.

```ts
// src/modules/settings/provider-test.ts
export async function testTextProvider(settings: TextProviderSettings, fetchImpl = fetch): Promise<ProviderTestResult> {
  const response = await fetchImpl(`${settings.baseUrl.replace(/\/$/, "")}/chat/completions`, { method: "POST", headers: { authorization: `Bearer ${settings.apiKey}`, "content-type": "application/json" }, body: JSON.stringify({ model: settings.model, messages: [{ role: "user", content: "Return JSON: {\"ok\":true}" }], temperature: 0, max_tokens: 20 }), signal: AbortSignal.timeout(settings.timeoutMs) });
  if (!response.ok) return { ok: false, code: `HTTP_${response.status}`, message: "Text provider connection failed" };
  return { ok: true, model: settings.model };
}
```

```ts
// src/modules/settings/bootstrap.ts
import type { AppDatabase } from "../db/client";
import { loadApplicationDataKey } from "../security/data-key";
import { createSettingsService } from "./service";
export async function createMachineSettingsService(database: AppDatabase, machineKeyPath: string) {
  const dataKey = await loadApplicationDataKey(database, machineKeyPath);
  return createSettingsService(database, dataKey);
}
```

All provider route handlers must call `createMachineSettingsService(database, config.machineKeyPath)`; only the unwrapped DEK is passed to `createSettingsService`, and it remains process-memory-only.

The image probe must issue the smallest supported generation request, validate that the response contains either `data[0].url` or `data[0].b64_json`, and never persist the test image.

- [ ] **Step 4: Run settings tests and manually inspect database secrecy**

Run: `npm test -- tests/integration/settings-service.test.ts tests/unit/provider-test.test.ts && npm run typecheck`

Expected: tests and typecheck pass; the integration assertion confirms database values use an encrypted envelope and contain no API key.

- [ ] **Step 5: Commit**

```bash
git add src/modules/settings src/app/api/settings src/app/settings/provider-settings-form.tsx tests/integration/settings-service.test.ts tests/unit/provider-test.test.ts
git commit -m "feat: configure encrypted ai providers"
```

### Task 6: Add brand profile settings and finish the authenticated shell

**Files:**
- Create: `src/modules/brand/schema.ts`
- Create: `src/modules/brand/repository.ts`
- Create: `src/modules/brand/service.ts`
- Create: `src/app/api/settings/brand/route.ts`
- Create: `src/app/settings/brand-profile-form.tsx`
- Create: `src/app/settings/security-settings-form.tsx`
- Modify: `src/app/settings/page.tsx`
- Modify: `src/app/page.tsx`
- Modify: `src/components/app-shell.tsx`
- Test: `tests/integration/brand-service.test.ts`
- Test: `tests/e2e/settings.spec.ts`

**Interfaces:**
- Produces: `BrandProfileInput` schema
- Produces: `createBrandService(database)` with `getActive()` and `save(input)`
- Produces: persisted single active brand profile used by Phase 2 AI prompts

- [ ] **Step 1: Write the failing single-profile test**

```ts
// tests/integration/brand-service.test.ts
it("upserts the single active brand profile", async () => {
  const { database, cleanup } = createTestDatabase();
  const service = createBrandService(database);
  await service.save({ name: "产品手记", audience: "独立开发者", positioning: "可实践的 AI 产品方法", tone: "温暖、具体、克制", columns: ["产品观察"], keywords: ["AI 产品"], forbiddenPhrases: ["震惊"], defaultAuthor: "HL", defaultTheme: "default", defaultColor: "#ee7246" });
  await service.save({ name: "产品手记", audience: "产品经理", positioning: "可实践的 AI 产品方法", tone: "温暖、具体、克制", columns: ["产品观察"], keywords: ["AI 产品"], forbiddenPhrases: ["震惊"], defaultAuthor: "HL", defaultTheme: "default", defaultColor: "#ee7246" });
  expect(await service.getActive()).toMatchObject({ audience: "产品经理" });
  cleanup();
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- tests/integration/brand-service.test.ts`

Expected: FAIL because `createBrandService` does not exist.

- [ ] **Step 3: Implement validation, upsert service, settings page, and dashboard empty state**

```ts
// src/modules/brand/schema.ts
import { z } from "zod";
export const brandProfileInputSchema = z.object({
  name: z.string().min(1).max(80), audience: z.string().min(1).max(500), positioning: z.string().min(1).max(1000), tone: z.string().min(1).max(500),
  columns: z.array(z.string().min(1).max(50)).min(1).max(20), keywords: z.array(z.string().min(1).max(50)).max(50), forbiddenPhrases: z.array(z.string().min(1).max(50)).max(100),
  defaultAuthor: z.string().max(64), defaultTheme: z.string().min(1), defaultColor: z.string().regex(/^#[0-9a-fA-F]{6}$/)
});
export type BrandProfileInput = z.infer<typeof brandProfileInputSchema>;
```

The security section must submit current/new passwords to `/api/auth/change-password`, clear the existing session after success, and require login with the new password. The worker-facing settings bootstrap must call `loadApplicationDataKey`, unwrap `machineWrappedDataKey`, and pass the resulting data key only in process memory to `createSettingsService`. The dashboard empty state must show three setup checks—brand, text provider, image provider—and link each missing item to `/settings`. Do not show fake metrics before article and workflow phases exist.

- [ ] **Step 4: Run integration, e2e, type, and build checks**

Run: `npm test && npm run test:e2e -- tests/e2e/settings.spec.ts && npm run typecheck && npm run build`

Expected: all commands pass; browser test logs in, saves a brand profile, changes the administrator password, logs in again with the new password, reloads, and observes persisted brand/provider values.

- [ ] **Step 5: Commit**

```bash
git add src/modules/brand src/app/api/settings/brand src/app/settings src/app/page.tsx src/components/app-shell.tsx tests/integration/brand-service.test.ts tests/e2e/settings.spec.ts
git commit -m "feat: add brand profile and settings workspace"
```

## Phase 1 Completion Check

Run:

```bash
npm test
npm run typecheck
npm run build
npm run test:e2e
```

Expected:

- all tests pass;
- first-run bootstrap and subsequent login work;
- the app binds to localhost;
- provider secrets are encrypted in SQLite;
- brand settings survive restart;
- the authenticated editorial shell renders all approved navigation entries.
