# Team Panel (`team-panel`)

> **[Leia em Português (Brasil)](README.pt-BR.md)**

A local-only Orca plugin that gives you a live view of your Orca bots and optional specialists: who is working right now, who is waiting for your input, each member's work history, and the delegation flow grouped by side (such as Personal and Work).

- **Zero-state out of the box:** opens immediately with the bots you already have in Orca (including 0 bots, with a clean empty state). Nothing is written to disk and no specialists are created until you choose to configure a team folder.
- **Cross-platform:** works on **Windows**, **macOS**, and **Linux** using pure Node.js (no PowerShell, no Python, no external runtime dependencies).
- **Bilingual (EN + PT-BR):** automatically follows Orca's IDE language (`window.orca.locale`) with a manual override in **Configure**.
- **Local-only & privacy-first:** no network capability, no telemetry, no bundled third-party assets.

## Requirements

- **Orca 1.4.259 or newer** with the Orca CLI available (`orca.exe` on Windows, `orca` on macOS, `orca-ide` on Linux, or `ORCA_CLI_COMMAND`).
- Windows, macOS, or Linux. No extra runtimes or accounts required.

## Install

Install from the GitHub repository URL or a local clone:

```text
orca plugin inspect https://github.com/RafaRusso/orca-team-panel
orca plugin install https://github.com/RafaRusso/orca-team-panel
```

Because this plugin runs a `trusted-worker` process on your machine, Orca shows the requested permissions and prints an `--approve <code>` confirmation command.

Open the **Team** panel in the Orca sidebar.

- **Update:** `orca plugin update <plugin-key>` (your configuration lives outside the plugin folder and is preserved).
- **Uninstall:** `orca plugin uninstall <plugin-key>` (never deletes your team folder).

## Two modes

### 1. Orca bots only (default)
No setup required. Team Panel reads your bots (`orca bot list`) and live agent activity (`orca agent list`) and shows the live flow, portraits, and status bar summary immediately. You can still customize card display names, emojis, roles, and avatars locally via right-click → **Edit** without modifying Orca's `bot.json`.

### 2. Optional team folder (specialists & work logs)
Click **Configure** and choose **With a team folder** if you want to:
- organize bots and specialists into custom sides (up to 8);
- create and edit specialist personas (`<side>/equipe.md`, `personas/`, `memoria/`);
- view Markdown work logs (`diario/`), open questions waiting on you, and "working without a log" alerts.

Specialists are 100% opt-in and are only created when you explicitly create one.

## Where data is stored

| Data | Location |
|---|---|
| Plugin configuration | `~/.orca-team-panel/equipe.config.json` (automatically falls back to reading `~/.orca-equipe-painel/equipe.config.json` if present) |
| Team folder (optional) | Any local folder you choose: one subfolder per side with `equipe.md`, `personas/`, `memoria/`, `diario/` |
| Panel display overrides & avatars | `<team-folder>/.equipe/` (or inside `~/.orca-team-panel/` in Orca-only mode) |

## What the plugin accesses

- **Orca CLI (read-only):** `bot list --json`, `agent list --json`, and `agent read` (for viewing conversations inside the panel).
- **Orca bot metadata (read-only):** `~/.orca/bots/<bot>` (`bot.json`, `avatar.png`/`.jpg`, `SOUL.md`, `AGENTS.md`) and Orca's own installed mascot assets when present.
- **Configuration folder & chosen team folder:** the only places where the plugin writes. Refuses symlinks, path traversal (`..`), system folders, and your bare home directory.
- **Desktop notifications:** optional (toggle in **Configure**).
- **Network:** none (no network capability requested).

## Troubleshooting

- **"Could not reach Orca":** make sure Orca is open and its CLI (`orca` / `orca-ide` or `ORCA_CLI_COMMAND`) is accessible, then click **Refresh**.
- **Bot shown under "No side":** open **Configure → Bots** and assign its side manually.
- **"Team folder does not respond":** the configured folder was moved or its disk/sync drive is unavailable. The panel continues showing your Orca bots until it returns.
- **Large bot avatar takes a moment to appear:** the Orca bridge caps single messages around 60 KB, so larger avatars are transferred in chunks and resized in the panel.

## Development

See [AGENTS.md](AGENTS.md) for the code map, bilingual work-log format, configuration schema, and conventions.

```text
orca plugin types .
orca plugin validate . --json
orca plugin test .
orca plugin check .
orca plugin inspect . --json
```

## License

MIT — see [LICENSE](LICENSE).
