# Changelog

## 1.0.0

First public release of **Team Panel** (`team-panel`).

- **Zero-state startup:** works out of the box with your existing Orca bots (including 0 bots) without writing anything to disk or creating specialists unless opted in via Settings.
- **Cross-platform support:** Windows, macOS, and Linux in pure Node.js — removed PowerShell dependency (`moverLivre` now uses atomic `link` + `unlink` with `COPYFILE_EXCL` fallback), resolved `orca-ide` on Linux and `ORCA_CLI_COMMAND` override on all platforms, and added OS-aware path validation and mascot discovery.
- **Internationalization (EN + PT-BR):** automatic IDE locale detection (`window.orca.locale` synced to the worker via `equipe.idioma` and cached in `orca.storage`), manual language override (`auto` / `en` / `pt-BR`), centralized worker translations (`src/i18n.ts`), and bilingual Markdown parsers (`equipe.md`, work logs, persona headers).
- **Public packaging:** manifest v2 (`id: "team-panel"`, `name: "Team Panel"`, MIT license, repository metadata), config directory `~/.orca-team-panel` with read fallback from `~/.orca-equipe-painel`.
