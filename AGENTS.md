# AGENTS.md · Team Panel (`team-panel`)

Guide for contributors and AI agents working on this Orca plugin. Read before editing.

## Overview

`team-panel` is a local-only Orca plugin (`trusted-worker`):
- **Worker (`src/`):** TypeScript running in Node.js that reads Orca CLI state and optional local team folders. It is not read-only: after the person clicks **Send reply** (with the exact text shown first) it sends that one message to the bot's chat with `orca agent send`; nothing else is sent.
- **Panel (`panel/`):** Vanilla HTML/JS/CSS rendering the live delegation flow, portraits, conversation viewer, and setup dialog.
- **Zero external dependencies:** only Orca's built-in `orca/worker`, `orca/frame`, and `orca/testing` APIs. No network capability, no PowerShell, no Python.

## Code map

| Area | File |
|---|---|
| Worker defaults (limits, intervals, config folder) | `src/padroes.ts` |
| Worker i18n catalog (EN + PT-BR) & locale resolution | `src/i18n.ts`, `src/textos.ts` |
| OS-aware filesystem error messages | `src/erros.ts` |
| Configuration loading, validation & atomic saves | `src/config.ts` |
| Setup assistant logic (validate/prepare folder, state) | `src/assistente.ts` |
| Board assembly & bilingual work-log parser | `src/dados.ts` |
| Bot discovery (`orca bot list --json`) & side matching | `src/bots.ts` |
| Live agent polling (`orca agent list --json`) & CLI resolution | `src/agentes.ts` |
| Status bar & desktop notifications | `src/vigia.ts` |
| Avatar & Orca mascot loading (chunked bridge transfer) | `src/imagens.ts` |
| Create specialist (persona, memory, atomic `equipe.md`) | `src/criar.ts` |
| Edit card, move group, rename/create group | `src/editar.ts` |
| Pure Markdown parser/editor for `equipe.md` | `src/equipemd.ts` |
| Panel display overrides (`painel.json`) | `src/painel.ts` |
| Conversation reader (`orca agent read`) & workspace focus | `src/conversa.ts`, `src/abrir.ts` |
| Board size cap and last-good-board fallback | `src/limites.ts` (`encolheQuadro`), `comPrazo` in `src/worker.ts`, `TEMPOS.quadroPrazo` |
| Assign a bot to a side (`config.bots`, `sem` = No side) | `src/ladobot.ts` (`mudarLadoDoBot`), `equipe.bot.lado`, `ladoDoBot` in `src/bots.ts` |
| Team setup: catalog and presets | `src/catalogo.ts` |
| Team setup: versioned EN/PT templates (AGENTS, skills, rules, SOUL block, bot purpose) | `src/modelos-setup.ts` |
| Team setup: input validation, pure plan with hash, apply to the team folder (preflight, `wx`) | `src/setup.ts` |
| Team setup: one prompt with every `orca bot create --offer` | `src/ofertas.ts` |
| Team setup: accept detection by polling `orca bot list`, `setup-bots.json` | `src/acompanhar.ts` |
| Team setup: SOUL block write, backup and undo; optional skill copy into the bot | `src/soulbot.ts`, `src/skillbot.ts` |
| Team setup: worker requests (`equipe.setup.*`) | `src/setup-worker.ts` |
| Team setup: screens and texts | `panel/setup.js`, `panel/textos-setup.js` |
| Complete neutral `chamar` skill (how a bot opens workers) | `src/skill-chamar.ts` |
| Update skills and rules (maintenance: saved setup, one preview, journaled undo) | `src/manutencao.ts`, `panel/manutencao.js`, `equipe.manutencao.*` |
| Skills for the agents' global folders (`~/.agents/skills`, `~/.kiro|.claude|.codex/skills`), record and undo | `src/skillsglobais.ts` |
| Optional work log skill (`<team folder>/skills/memoria-viva/SKILL.md`) | `src/skill.ts` (`instalarSkill`, `modeloSkill`), `equipe.skill.instalar` |
| Pending bot questions (`orca bot item list`) & direct reply (`orca agent send`) | `src/perguntas.ts`, `orcaEnvia` in `src/agentes.ts`, `panel/resposta.js` |
| Worker ↔ Panel protocol types | `src/protocol.ts` |
| Worker request handlers & lifecycle | `src/worker.ts` |
| Panel UI, flow, groups, dialogs & styles | `panel/*` |
| Tests | `src/*.test.ts` |

## Commands

Run from the repository root:

```text
orca plugin types .          # generate .orca/types (gitignored)
orca plugin validate . --json
orca plugin test .
orca plugin check .
orca plugin inspect . --json
```

Tests run in temporary directories using `TEAM_PANEL_CONFIG_DIR` / `EQUIPE_CONFIG_DIR` and never touch the user's real configuration or team folders.

## Conventions

- Small, single-responsibility modules; keep pure text transformations separate from filesystem I/O (`equipemd.ts`).
- Escape every string from files or user input via `t()` in the panel before inserting into HTML.
- Keep all worker strings in `src/i18n.ts` (EN and PT-BR) and panel strings in `panel/textos.js`.
- Never return `undefined` fields in worker responses (the Orca bridge rejects the response).
- Respect the ~60 KB Orca bridge message limit (`LIMITE_PONTE` in `src/imagens.ts`; larger images transfer via `equipe.foto.parte`).
- Keep line endings LF (`.gitattributes` enforces `* text=auto eol=lf`).
- Never store personal paths, usernames, private project names, or secrets in code or tests.

## Critical safety invariants (do not change without tests)

- `seguro()` in `src/criar.ts`: rejects symlinks and keeps every write inside the chosen folder.
- `publicar()`, `alterarEquipe()`, and `moverLivre()` in `src/criar.ts`: atomic swap of `equipe.md` with backup and pure-Node non-overwriting rollback (`link` + `unlink`, fallback `copyFile(COPYFILE_EXCL)` + `unlink`).
- `limpaConfig()` and `caminhoBaseValido()` in `src/config.ts`: cross-platform (`win32`, `darwin`, `linux`) validation blocking traversal (`..`), UNC/device prefixes, root directories, OS system folders, and the bare home directory.
- `.equipe-criar.lock` (`comTrava` in `src/editar.ts`, `criar` in `src/criar.ts`): prevents concurrent mutations.
- `lerPainelSeguro()` in `src/painel.ts`: failed reads never silently become empty state.
- `capabilities` in `orca-plugin.json`: keep minimal, never add network access.
- Board to the panel (`montar` in `src/worker.ts`): always passes through `encolheQuadro` (under ~45 KB; the bridge limit is ~60 KB). Never let a list grow with the number of logs without a cap.
- Specialist identity is (group, id): `criar` refuses a repeated id only in the same group; a specialist portrait is `<retratos>/<group>/<id>` with the pre-1.2.0 `<retratos>/<id>` as a fallback; bots keep one shared portrait.
- `aplicarPasta()` in `src/setup.ts`: preflight first (nothing written if any target is blocked), then only `wx` writes through `seguro()`. `equipe.setup.aplicar` rebuilds the plan, requires the reviewed hash, and saves the configuration only after the folder is ready.
- `escreverSoul()` in `src/soulbot.ts`: bot folder from `orca bot list` confirmed by `bot.json` id, no links; writes only Orca's original SOUL or one whose marked block is untouched since our last write; preview hash over current bytes and new text; tmp + re-read + rename; backup outside the bot folder; nothing of the SOUL is logged.
- `src/ofertas.ts`: offer commands use an allowlist (letters except modifier letters, marks, digits, space and `- _ . , : ( ) /`) for names, purposes, group names and the folder path; every quote, apostrophe (typographic included), backtick, dollar sign, backslash, line break and control character is refused.
- `desfazerSoul()`: removes only our block when it is intact; if the owner changed text outside it, only with the hash of the undo preview; backups at most 10 per bot, the first one always kept.
- `instalarSkill()` in `src/skill.ts`: validates the folder with `caminhoBaseValido`, requires it to exist and not be a symlink, writes through `seguro()` with `wx` (never overwrites). The Configure flow creates the team folder only after the person clicks Create folder.
- `responder()` in `src/perguntas.ts`: re-reads the item from Orca and takes the chat id from there (never from the panel), requires status `needs-you`, validates the text, passes it as one `--text` argument without a shell, and never logs it. The panel shows the exact text before sending and sends only on click.

## What the plugin executes and reads

- **Orca CLI (read):** `bot list --json`, `bot item list --bot <name> --status needs-you --json`, `agent list --json`, `agent read`.
- **Orca CLI (write, one command):** `agent send --id orca_session_id:<chat> --text=<reply> --json` (`orcaEnvia` in `src/agentes.ts`), only on the panel's explicit `equipe.responder` request after the person clicks Send.
- **Binary resolution** for both, in order (`src/agentes.ts`): `ORCA_CLI_COMMAND` env var, then OS-specific paths (`orca.exe` on Windows, `Orca.app/.../orca` on macOS, `orca-ide` on Linux — never falling back to bare `orca` on Linux to avoid GNOME Orca screen reader).
- **Orca bot directory (`~/.orca/bots/<bot>`):** read (`bot.json`, `avatar.png`/`.jpg`, `SOUL.md`, `AGENTS.md`). The only write is `SOUL.md` (marked block) and, in copy mode, `skills/<skill>/SKILL.md`, both only from the team setup after the person's per-bot permission and the exact preview (`src/soulbot.ts`, `src/skillbot.ts`). Never `AGENTS.md`, `CLAUDE.md`, `bot.json`, `MEMORY.md`, `memory/`. Tests use `TEAM_PANEL_BOTS_DIR`.
- **Orca mascot assets:** read-only from the local Orca installation when present; falls back silently to emoji/initial if absent.
- **Agents' global skill folders:** only `<folder>/memoria-viva/SKILL.md` and `<folder>/chamar/SKILL.md` in `~/.agents/skills` and, when the agent folder exists, `~/.kiro/skills`, `~/.claude/skills`, `~/.codex/skills`; only on Apply when the person kept the option; skill folders of another origin are skipped, links refused, every file recorded in `skills-globais.json` for undo. Tests set `TEAM_PANEL_HOME` (and never fall back to the real home under the test runner).
- **Writable locations:** `~/.orca-team-panel` (or `TEAM_PANEL_CONFIG_DIR` / `EQUIPE_CONFIG_DIR`: config, `setup-bots.json`, `backups/bots/<id>/`), the optional user-selected team folder, and a bot's `SOUL.md` as above.

## Work log format (optional)

History, pending questions, and "working without a log" alerts read Markdown files under `<team-folder>/<side>/diario/<id>/<file>.md` (filename matching `^[a-z0-9-]{1,160}\.md$`, sorted newest-first by name). Both **English** and **Portuguese (Brazil)** headers are supported:

```text
# Task title

- Status: in progress
- Who: Ana · Kiro
- Called by: Bia
- Project: my-project
- Host: WORKSTATION
- Started: 2026-12-22 10:26
- Folder: /path/to/workspace
- Chat: orca_session_id:00000000-0000-4000-8000-000000000002
- Question: text of the question (only when waiting)

## Request

(free-form body)
```

Portuguese equivalents (`Situação`, `em andamento`, `aguardando`, `Quem`, `Chamado por`, `Projeto`, `PC`, `Início`, `Pasta`, `Pergunta`) are accepted interchangeably.

## `equipe.config.json` schema

Stored in `~/.orca-team-panel/equipe.config.json` (reads `~/.orca-equipe-painel/equipe.config.json` as a fallback when the new file does not exist). Override directory with `TEAM_PANEL_CONFIG_DIR` or `EQUIPE_CONFIG_DIR`.

| Field | Description | Default |
|---|---|---|
| `v` | Schema version | `1` |
| `idioma` | Language mode: `'auto' \| 'en' \| 'pt-BR'` | `'auto'` |
| `usuario` | Display name for the user in the flow | `'You'` / `'Você'` |
| `baseDir` | Optional absolute path to the team folder (empty = Orca-only mode) | `''` |
| `lados[]` | Up to 8 sides `{ id, nome, emoji, pistas[] }` (`id` matches `^[a-z0-9-]{1,40}$`, never `sem`) | single `geral` side |
| `bots` | `{ botId: sideId \| "sem" }` manual side assignment (`sem` = No side) | `{}` |
| `padroes` | `{ grupo, emoji }` default group and emoji | `'General'`/`'Geral'`, `'👤'` |
| `recursos` | `{ diario, alarme, notificacoes }` feature toggles | all `true` |
| `pastas` | `{ dados, painel, retratos, extensao, imagens }` storage layout & optional local fallback images folder | `.equipe`, `painel.json`, `retratos`, `.img`, `''` |
| `funcoes` | `{ id: role }` fallback roles when omitted in `equipe.md` | `{}` |
| `imagens.pixelAte` | Width threshold (px) for crisp pixel-art rendering (`0` disables) | `0` |
| `assistente` | `{ passo, concluido }` setup state | `0`, `false` |
