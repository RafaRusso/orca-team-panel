# Changelog

## 1.1.0

Answer a bot's pending question straight from the panel.

- **Pending question indicator:** a bot with an open **Needs you** item shows a **?** badge on its card, and a **Bot questions** section lists every pending question at the top of the panel (Flow and Portraits views).
- **Reply screen:** clicking the bot (or its entry) shows the question, the bot's options as buttons (single or multiple choice, with the recommended one marked), a free-text box, and the exact text that will be sent. Nothing is sent until you click **Send reply**; the chat tab does not need to be open.
- **How the reply travels:** `orca agent send --id orca_session_id:<bot chat> --text <reply> --json` runs with separate arguments (no shell). The target chat is read again from `orca bot item list` at send time, never taken from the panel, and the item must still be **Needs you**. The reply arrives as a message from you; Orca keeps the item under **Needs you** until the bot updates it, and the card shows *Replied, waiting for the bot*.
- **Clear failures:** no bots or no pending questions leaves the panel unchanged; a bot without a chat on this machine, a question that is no longer pending, a refused send, and a timeout (reply may or may not have arrived) each show their own message and send nothing twice. Read failures are shown after a manual refresh.
- **Privacy:** reply text is never logged; logs only record the bot id prefix, the length, and the error code.
- **Permissions on update:** the manifest capabilities are unchanged (`notifications:show`, `storage:own`, `workspace:read`, `workspace:write`) and there is still no network capability. The plugin code changes, so its content hash changes and Orca asks for a new `--approve` when you update. New Orca CLI calls: `bot item list --bot <name> --status needs-you --limit 20 --json` (read, once per bot at most every 20 s, only when the panel is open) and `agent send` (write, only after your click).
- **Tests:** new `src/perguntas.test.ts` covers reading items and options, free text, shell-metacharacter replies, failed and uncertain sends, bots without a chat, vanished questions, zero-state, EN/PT-BR messages, and panel escaping.

## 1.0.0

First public release of **Team Panel** (`team-panel`).

- **Zero-state startup:** works out of the box with your existing Orca bots (including 0 bots) without writing anything to disk or creating specialists unless opted in via Settings.
- **Cross-platform support:** Windows, macOS, and Linux in pure Node.js — removed PowerShell dependency (`moverLivre` now uses atomic `link` + `unlink` with `COPYFILE_EXCL` fallback), resolved `orca-ide` on Linux and `ORCA_CLI_COMMAND` override on all platforms, and added OS-aware path validation and mascot discovery.
- **Internationalization (EN + PT-BR):** automatic IDE locale detection (`window.orca.locale` synced to the worker via `equipe.idioma` and cached in `orca.storage`), manual language override (`auto` / `en` / `pt-BR`), centralized worker translations (`src/i18n.ts`), and bilingual Markdown parsers (`equipe.md`, work logs, persona headers).
- **Public packaging:** manifest v2 (`id: "team-panel"`, `name: "Team Panel"`, MIT license, repository metadata), config directory `~/.orca-team-panel` with read fallback from `~/.orca-equipe-painel`.
