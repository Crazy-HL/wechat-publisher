# WeChat Publisher Implementation Roadmap

The confirmed product spec is split into four implementation plans. Execute them in order because each phase exposes typed interfaces consumed by the next phase.

1. [`2026-07-15-wechat-publisher-foundation.md`](./2026-07-15-wechat-publisher-foundation.md) — runnable local app, database, authentication, encrypted settings, brand profile, app shell.
2. [`2026-07-15-wechat-publisher-content-studio.md`](./2026-07-15-wechat-publisher-content-studio.md) — AI topic/article/image generation, article versions, editor, WeChat HTML rendering and preview.
3. [`2026-07-15-wechat-publisher-automation.md`](./2026-07-15-wechat-publisher-automation.md) — workflow definitions, durable worker, scheduling, review queue, calendar, notifications and recovery.
4. [`2026-07-15-wechat-publisher-publishing.md`](./2026-07-15-wechat-publisher-publishing.md) — WeChat API and Playwright adapters, draft/publish/mass-send orchestration, safety gates and audit records.

## Confirmed Spec Coverage

Source: [`../specs/2026-07-15-wechat-publisher-design.md`](../specs/2026-07-15-wechat-publisher-design.md)

| Design spec section | Implementation phase and tasks |
| --- | --- |
| §1–4 Product scope, goals, success criteria, non-goals | All phase `Goal`, `Architecture`, `Global Constraints`, and completion checks |
| §5 Users, local deployment, single-admin login and password change | Foundation Tasks 1, 3, 4, 6 |
| §6 Visual and interaction direction | Foundation Tasks 1 and 6; Content Studio Tasks 3, 6, 7; Automation Tasks 5–7 |
| §7 Information architecture and page responsibilities | Foundation Task 1 shell; Content Studio Tasks 3, 4, 6, 7; Automation Tasks 5–7; Publishing Task 7 |
| §8 First setup, manual creation, recurring workflow journeys | Foundation Tasks 4–6; Content Studio Tasks 3–7; Automation Tasks 3–7; Publishing Tasks 2–8 |
| §9 Fixed-stage workflow configuration, review and unattended modes | Automation Tasks 1, 3–6; Publishing Tasks 3, 6, 7 |
| §10 Article editor, local regeneration, replacement and version strategy | Content Studio Tasks 1, 4–7 |
| §11 Article, workflow-run and stage state models | Content Studio Task 1; Automation Tasks 1, 2, 4, 6; Publishing Tasks 1 and 6 |
| §12 Official API, Playwright channel and publishing safety | Publishing Tasks 1–8 |
| §13 Independent text/image providers, structured output and prompt hierarchy | Foundation Task 5; Content Studio Tasks 2–5 |
| §14 Technical architecture, Web/Worker boundaries and data models | Foundation Tasks 1–6; Content Studio Task 1; Automation Tasks 1–4; Publishing Task 1 |
| §15 Credential and local security | Foundation Tasks 1, 3–5; Automation Task 2; Publishing Tasks 2, 4, 7, 8 |
| §16 Recovery and retry | Automation Tasks 2–4; Publishing Tasks 3, 6, 8 |
| §17 In-site and browser notifications | Automation Task 7; Publishing Tasks 6–8 |
| §18 Model/image/account/login/duplicate/restart exceptions | Content Studio Tasks 2, 4, 5; Automation Tasks 3, 4, 7; Publishing Tasks 2–8 |
| §19 Acceptance criteria | Every phase completion check; Publishing Task 8 final safety suite |
| §20 Unit, integration and end-to-end strategy | Every task follows failing test → minimal implementation → verification; all phase completion checks run the full suite |
| §21 Implementation order constraints | This roadmap and the phase prerequisite constraints in all four plans |

## Execution Rule

Each phase must end with a working, testable application and a clean Git commit history. Do not begin automatic mass sending before Phase 4 safety, authorization, capability, ambiguity, and idempotency tasks pass.
