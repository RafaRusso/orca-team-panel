// Optional "work log" skill: a plain Markdown file the person can point their bots at. Written only on request,
// inside the team folder, never over an existing file. Nothing here is specific to any person or project.
import { lstat, mkdir, writeFile } from 'node:fs/promises'
import { caminhoBaseValido, normalizaBase } from './config'
import { seguro } from './criar'
import { traduzErroDeDisco } from './erros'
import { localeEfetivo, t, type Locale } from './i18n'

/** Folder (inside the team folder) and file name of the skill. */
export const SKILL_PASTA = ['skills', 'memoria-viva'] as const
export const SKILL_ARQUIVO = 'SKILL.md'

/** Skill text for a team folder, in the given language. The folder path is the person's own and is written only to their disk. */
export function modeloSkill(base: string, locale: Locale): string {
  const pasta = base.replace(/\\/g, '/')
  if (locale === 'pt-BR') return `---
name: memoria-viva
description: Registra no diário da equipe cada pedido que o bot recebe, para o painel Team Panel mostrar quem trabalha, quem espera por você e o histórico.
---

# Registro de trabalho (memória viva)

Pasta da equipe: \`${pasta}\`

## O que faz

Para cada pedido, o bot escreve um arquivo Markdown de registro no diário da equipe. O Team Panel lê esses arquivos para mostrar o histórico, as perguntas que esperam por você e o aviso de "trabalhando sem registro".

## Onde grava

\`${pasta}/<lado>/diario/<id-do-bot>/<data-hora>-<computador>-<assunto>.md\`

- \`<lado>\`: a pasta do lado em que o bot está (a mesma de \`equipe.md\`).
- \`<id-do-bot>\`: o nome do bot em minúsculas, sem acentos nem espaços (use hífen).
- O nome do arquivo usa só letras minúsculas, números e hífen, e termina em \`.md\` (exemplo: \`2026-01-15-093000-meu-pc-corrigir-login.md\`).

## Como o bot usa (em todo pedido)

1. **Antes de começar**, crie o arquivo com este cabeçalho:

\`\`\`
# Título curto do pedido

- Situação: em andamento
- Quem: <seu nome> · <seu agente>
- Chamado por: <quem pediu>
- Projeto: <projeto>
- PC: <nome do computador>
- Início: AAAA-MM-DD HH:MM
- Chat: orca_session_id:<id do seu chat>

## Pedido

(o pedido, sem resumir)
\`\`\`

2. **Durante o trabalho**, acrescente notas curtas ao fim do arquivo: o que decidiu, o que descobriu, o próximo passo.
3. **Se precisar de uma resposta da pessoa**, troque a situação por \`aguardando\` e acrescente a linha \`- Pergunta: <a pergunta>\`. Escreva a mesma pergunta no chat.
4. **No fim**, troque a situação por \`concluído (AAAA-MM-DD HH:MM)\` e escreva o resultado.

## Regras

- Um arquivo por pedido, escrito só por quem recebeu o pedido.
- Nunca grave senhas, chaves ou dados pessoais de terceiros no registro.
- Não apague nem sobrescreva registros de outros bots.

## Como ativar no seu bot

Este arquivo é só texto. Para o bot usá-lo, peça nas instruções dele (por exemplo, na descrição ou nas regras do bot no Orca): "Siga \`${pasta}/skills/memoria-viva/SKILL.md\` em todo pedido." O Team Panel não altera as instruções dos seus bots.
`
  return `---
name: memoria-viva
description: Writes each request a bot receives to the team work log, so Team Panel can show who is working, who is waiting for you, and the history.
---

# Work log (living memory)

Team folder: \`${pasta}\`

## What it does

For every request, the bot writes a Markdown log file in the team's work log folder. Team Panel reads these files to show history, the questions waiting for you, and the "working without a log" alert.

## Where it writes

\`${pasta}/<side>/diario/<bot-id>/<date-time>-<computer>-<subject>.md\`

- \`<side>\`: the side folder the bot belongs to (the one with \`equipe.md\`).
- \`<bot-id>\`: the bot name in lowercase, without accents or spaces (use hyphens).
- The file name uses only lowercase letters, digits, and hyphens, and ends in \`.md\` (example: \`2026-01-15-093000-my-pc-fix-login.md\`).

## How the bot uses it (on every request)

1. **Before starting**, create the file with this header:

\`\`\`
# Short request title

- Status: in progress
- Who: <your name> · <your agent>
- Called by: <who asked>
- Project: <project>
- Host: <computer name>
- Started: YYYY-MM-DD HH:MM
- Chat: orca_session_id:<your chat id>

## Request

(the request, unabridged)
\`\`\`

2. **While working**, append short notes to the end of the file: what you decided, what you found, the next step.
3. **If you need an answer from the person**, change the status to \`waiting\` and add the line \`- Question: <the question>\`. Write the same question in the chat.
4. **At the end**, change the status to \`done (YYYY-MM-DD HH:MM)\` and write the result.

## Rules

- One file per request, written only by the bot that received it.
- Never write passwords, keys, or other people's personal data in the log.
- Do not delete or overwrite other bots' logs.

## How to turn it on for your bot

This file is plain text. For your bot to use it, add to its instructions (for example, the bot's description or rules in Orca): "Follow \`${pasta}/skills/memoria-viva/SKILL.md\` on every request." Team Panel does not change your bots' instructions.
`
}

/**
 * Writes the skill into `<base>/skills/memoria-viva/SKILL.md`. The folder must already exist, be a valid team folder
 * (no traversal, system folder or symlink) and the file is never overwritten. `jaExistia` is true when the file was already there.
 */
export async function instalarSkill(caminho: unknown, locale: Locale = localeEfetivo()): Promise<{ ok: boolean; erro?: string; caminho?: string; jaExistia?: boolean }> {
  const cat = t(locale)
  if (typeof caminho !== 'string' || !caminho.trim()) return { ok: false, erro: cat.semBase }
  const invalido = caminhoBaseValido(caminho)
  if (invalido) return { ok: false, erro: invalido }
  const base = normalizaBase(caminho)
  try {
    const st = await lstat(base).catch(() => null)
    if (!st || st.isSymbolicLink() || !st.isDirectory()) return { ok: false, erro: cat.skillSemPasta }
    const pasta = await seguro(base, ...SKILL_PASTA)
    await mkdir(pasta, { recursive: true })
    const arquivo = await seguro(base, ...SKILL_PASTA, SKILL_ARQUIVO)
    const mostrado = [base, ...SKILL_PASTA, SKILL_ARQUIVO].join('/').replace(/\\/g, '/')
    try { await writeFile(arquivo, modeloSkill(base, locale), { flag: 'wx' }) } catch (e) {
      if ((e as { code?: string }).code === 'EEXIST') return { ok: true, caminho: mostrado, jaExistia: true }
      throw e
    }
    return { ok: true, caminho: mostrado, jaExistia: false }
  } catch (e) {
    return { ok: false, erro: traduzErroDeDisco(e) ?? (e instanceof Error ? e.message : cat.configNaoGravou) }
  }
}
