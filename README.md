# Team Panel (`team-panel`)

> **[Leia em Português (Brasil)](README.pt-BR.md)**

A local-only Orca plugin that gives you a live view of your Orca bots and optional specialists: who is working right now, who is waiting for your input, each member's work history, and the delegation flow grouped by side (such as Personal and Work).

Flow shows one active card per live specialist session. When several logs match the same session on this computer, the most recently edited one determines the caller. A session without a matching log appears without a caller. Multiple sessions count as one person.

- **Zero-state out of the box:** opens immediately with the bots you already have in Orca (including 0 bots, with a clean empty state). Nothing is written to disk and no specialists are created until you choose to configure a team folder.
- **Cross-platform:** works on **Windows**, **macOS**, and **Linux** using pure Node.js (no PowerShell, no Python, no external runtime dependencies).
- **Bilingual (EN + PT-BR):** automatically follows Orca's IDE language (`window.orca.locale`) with a manual override in **Configure**.
- **Local-only & privacy-first:** no network capability, no telemetry, no bundled third-party assets. The only thing it ever sends is a reply to a bot's chat (`orca agent send`), and only after you click **Send reply** with the exact text shown first.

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

### Answer a bot's question without opening its chat
When a bot has a **Needs you** item, its card shows a **?** badge and a **Bot questions** section appears at the top. Click the bot (or the entry) to see the question, the bot's options as buttons, and a free-text box. The panel shows the exact text that will be sent. Nothing is sent until you click **Send reply**. The reply reaches the bot's chat as a message from you, like typing in that chat, so the chat tab does not need to be open. Orca keeps the item under **Needs you** until the bot updates it, and the card shows **Replied, waiting for the bot** meanwhile.

If the bot has no chat open on this machine, if the question is no longer pending, or if Orca refuses the message, the panel says so and nothing is sent. With no bots, or no pending questions, the panel looks exactly as before.

### Alert for work without a log, and the optional skill
In **Configure → Status**, tick *Alert when an agent works without an open log*. If no team folder exists yet, the panel first says exactly what it will do ("I will create this folder: …"), and only after you click **Create folder** does it create, for each side, `equipe.md` (a template), `personas/`, `memoria/` and `diario/`. It writes only inside that folder and never overwrites a file.

Then it asks whether to install the **work log skill**: a plain-text file that tells a bot how to write one Markdown log per request in `diario/` (the format this panel reads). It is saved at `<team folder>/skills/memoria-viva/SKILL.md` (the path is shown first; an existing file is never changed). To use it, add one line to your bot's instructions in Orca, "Follow `<that path>` on every request"; Team Panel never edits your bots. Say **Not now** and nothing is written; the alert still works for logs that already exist.

Without a team folder, the **New specialist** and **New group** buttons stay visible but disabled, with a hint and a **Configure** shortcut.

### Update skills and rules (teams set up by an older version)
If you already set up your team with Configure, you never need to run it again to get newer skills and rules: click **Update skills and rules** (in the header, in the notice "There are new skills and rules for your team", or in Configure → Maintenance). You see one preview of every file that changes, tick the bots whose SOUL may be updated, and click **Update**. Skills you edited are kept (the new text goes next to them), edited SOUL blocks are left alone, and **Undo this update** restores the previous files.

### Set up your team in Configure (1.2.0)
Click **Configure → Set up my team (step by step)**, or the same button on the empty panel. Choose **Complete** (two groups, seven bots, six specialists in each group, two skills and the main rules), **Minimal** (one group, one bot) or **Custom**, then adjust the team folder, groups, bots, specialists, skills and rules. Every rule has an editable preview. Nothing is written until the **Review** screen, where you see every folder and file, every bot to be offered and the SOUL block of each bot, and click **Apply**.

- **Apply** writes the team folder (only new files, never over an existing one) and the panel configuration. If any target is blocked (for example a file where a folder must go), nothing is written and the configuration is unchanged.
- **Create the bots:** the panel builds one prompt with an `orca bot create --offer` command per bot. Paste it into the chat of any agent you already use; each command shows a card in that chat and you accept each one there. The panel checks Orca every 3 seconds (up to 15 minutes) and puts each accepted bot in its group right away. Bots that already exist are not offered again.
- **Complete the bots:** for each accepted bot whose permission box you ticked, see the final `SOUL.md` and write it. The block is inserted before `## How I work` or `## Never`, only if the SOUL is still the one Orca created or already has Team Panel's untouched block; a SOUL with your own sections is left alone and you get the text to paste. A backup goes to `~/.orca-team-panel/backups/bots/<id>/` first, and **Undo** restores the SOUL when it has not changed since.
- **Skills: where they live and why.** The source of each skill is `<team folder>/skills/<name>/SKILL.md`. Agents only read skills from their own global folders (a skill in `~/.orca/bots/<bot>/skills` was not seen by a real kiro bot), so by default the setup also installs a short pointer with the same name and description in `~/.agents/skills/<name>/` and, when that agent is installed, in `~/.kiro/skills`, `~/.claude/skills` and `~/.codex/skills`. Those are global: they apply to every chat of that agent, not only to your bots. A full copy is optional. A skill of the same name that Team Panel did not install is never touched, and **Remove the skills Team Panel installed** deletes only Team Panel's files. The SOUL block also points to the team folder, for anyone who prefers not to install globally.
- **Organize the sidebar:** Orca has no way for plugins to create bot folders, so the last step lists, per group, the folder to create in Orca and the bots to drag into it.
- **Specialists in several groups:** the same specialist can exist in each group, with its own persona, memory, work log and portrait.

Verified with a real bot: Orca puts the offer card in the chat that ran the command; a kiro bot follows the marked block in its SOUL; changing the bot's agent with `orca bot set` did not rewrite the SOUL. Not verified: whether restarting Orca keeps the SOUL as written, and whether claude or codex bots read skills copied into the bot folder (a kiro bot did not).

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

- **Orca CLI (read):** `bot list --json`, `bot item list --bot <name> --status needs-you --json` (pending bot questions), `agent list --json`, and `agent read` (for viewing conversations inside the panel).
- **Orca CLI (write, only when you click Send reply, after the exact text is shown):** `agent send --id orca_session_id:<bot chat> --text=<your reply> --json`. This is the only command that changes anything in Orca. The target chat is re-read from Orca at send time, the reply is passed as a single argument (never through a shell), and the reply text is never written to logs.
- **Orca bot metadata (read):** `~/.orca/bots/<bot>` (`bot.json`, `avatar.png`/`.jpg`, `SOUL.md`, `AGENTS.md`) and Orca's own installed mascot assets when present.
- **Agents' skill folders (only in team setup, only if you keep the option):** `memoria-viva` and `chamar` in `~/.agents/skills` and in `~/.kiro/skills`, `~/.claude/skills`, `~/.codex/skills` when those agents are installed. Never over a skill Team Panel did not install.
- **Configuration folder & chosen team folder:** where the plugin writes its own files. Refuses symlinks, path traversal (`..`), system folders, and your bare home directory.
- **A bot's `SOUL.md` (only in team setup, only with your permission):** after you tick *I allow Team Panel to write the SOUL of X* and approve the exact final preview, the plugin adds a marked block (`<!-- team-panel:inicio v1 -->` … `<!-- team-panel:fim -->`) to that bot's `SOUL.md`. It never writes `AGENTS.md`, `CLAUDE.md`, `bot.json`, `MEMORY.md` or `memory/`. Optional copy mode also writes `skills/<skill>/SKILL.md` in the bot folder, never over an existing file.
- **Desktop notifications:** optional (toggle in **Configure**).
- **Network:** none (no network capability requested).

## Updating from 1.0.0 (permissions: no new approval)

Version 1.1.0 adds no manifest capability and still requests no network access: the capabilities stay `notifications:show`, `storage:own`, `workspace:read`, and `workspace:write`. The plugin's code changes, but since the capabilities are the same, Orca keeps your existing approval when you run `orca plugin update <plugin-key>`: there is nothing new to approve. As a `trusted-worker`, the plugin already ran with your user account's access; the new behavior is one extra Orca CLI call, `agent send`, run only after your click.

## Troubleshooting

- **"Could not reach Orca":** make sure Orca is open and its CLI (`orca` / `orca-ide` or `ORCA_CLI_COMMAND`) is accessible, then click **Refresh**.
- **Bot questions do not appear:** they come from items in **Needs you** (`orca bot item list`). Click **Refresh**; if Orca is closed or too old to have `bot item`, the panel shows a note until a later read succeeds.
- **Bot shown under "No side":** open **Configure → Bots** and pick its side (the selector is there for every bot, even with a single side), or right-click the bot → **Edit → Side**. Both only change this panel, never Orca's bot settings.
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
