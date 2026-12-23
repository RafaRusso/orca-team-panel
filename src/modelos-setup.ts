// Versioned, neutral text templates for the team setup (EN and PT-BR). Pure functions: no disk, no clock, no environment.
// Anything that comes from the person passes through `ocultar` (secrets) before it is written.
import { ocultar } from './criar'
import type { Locale } from './i18n'
import type { BotSetup, GrupoSetup, RegraId, SetupEntrada, SkillId } from './protocol'
import { modeloSkill } from './skill'
import { skillChamarCompleta } from './skill-chamar'
import { createHash } from 'node:crypto'

/** Version of these templates; written to `kit-instalado.json` and to the SOUL block marker. */
export const VERSAO_MODELOS = 2
export const MARCA_INICIO = `<!-- team-panel:inicio v${VERSAO_MODELOS} -->`
export const MARCA_FIM = '<!-- team-panel:fim -->'
export const MAX_TEXTO_REGRA = 2000

const pt = (loc: Locale) => loc === 'pt-BR'
const barras = (s: string) => s.replace(/\\/g, '/')

export const REGRAS: Record<RegraId, { titulo: Record<Locale, string>; exige: 'base' | 'especialista' | 'nada'; destino: 'soul' | 'grupo' }> = {
  'memoria-viva': { titulo: { en: 'Living memory (work log)', 'pt-BR': 'Memória viva (registro de trabalho)' }, exige: 'base', destino: 'soul' },
  'base-atualizada': { titulo: { en: 'Always keep the base up to date', 'pt-BR': 'Base sempre atualizada' }, exige: 'base', destino: 'soul' },
  chamar: { titulo: { en: 'Call the right specialist', 'pt-BR': 'Chamar o especialista certo' }, exige: 'especialista', destino: 'soul' },
  never: { titulo: { en: 'Never (team)', 'pt-BR': 'Never (equipe)' }, exige: 'nada', destino: 'soul' },
  'limites-grupo': { titulo: { en: 'Group limits', 'pt-BR': 'Limites do grupo' }, exige: 'base', destino: 'grupo' }
}
export const exigeTexto = (id: RegraId, loc: Locale): string => {
  const e = REGRAS[id].exige
  return e === 'base' ? (pt(loc) ? 'pasta da equipe' : 'team folder') : e === 'especialista' ? (pt(loc) ? 'um ou mais especialistas e a skill chamar' : 'one or more specialists and the call skill') : ''
}

/** Default text of a rule for a group. */
export function textoPadraoDaRegra(id: RegraId, e: Pick<SetupEntrada, 'base' | 'locale'>, grupo?: GrupoSetup): string {
  const loc = e.locale, b = barras(e.base)
  switch (id) {
    case 'memoria-viva': return pt(loc) ? `## REGRA DE OURO: memória viva

- **Antes de qualquer outra ação**, abra a sua entrada de registro seguindo \`${b}/skills/memoria-viva/SKILL.md\`. Sem entrada aberta, não comece.
- **Durante**, anote cada etapa, decisão ou descoberta.
- **Quando delegar a um worker**, passe esta regra a ele: o worker também registra.
- **No fim**, feche a entrada com o resultado e as lições. Trabalho sem entrada fechada não está entregue.
- **Esqueceu?** Abra agora, registre o que já fez e avise quem chamou.
- **Se a pasta da equipe não abrir**, avise a pessoa e guarde o texto para registrar depois. Não finja que salvou.
- Gravar na pasta da equipe (\`${b}\`) é sempre autorizado para esta regra.` : `## GOLDEN RULE: living memory

- **Before any other action**, open your log entry following \`${b}/skills/memoria-viva/SKILL.md\`. With no open entry, do not start.
- **While working**, note each step, decision or discovery.
- **When you delegate to a worker**, pass this rule on: the worker logs too.
- **At the end**, close the entry with the result and the lessons. Work without a closed entry is not delivered.
- **Forgot?** Open it now, log what you already did and tell whoever called you.
- **If the team folder does not open**, tell the person and keep the text to log later. Do not pretend it was saved.
- Writing to the team folder (\`${b}\`) is always allowed for this rule.`
    case 'base-atualizada': return pt(loc) ? `## Base sempre atualizada

Antes da resposta final de um turno que mudou algo (regra, skill, bot, decisão ou estado de um trabalho), pergunte: **o que mudou hoje que outro computador ou outra sessão não sabe?** Se mudou, grave no mesmo turno, sem esperar pedido:

- a lição durável em \`${b}/<grupo>/memoria/<Seu nome>.md\`;
- o estado e as pendências em \`${b}/<grupo>/HANDOFF.md\`;
- a skill ou o \`AGENTS.md\` afetados.

Itens, bots e automações do Orca são locais a cada computador: cite no HANDOFF onde ficam e como recriar.` : `## Base always up to date

Before the final answer of a turn that changed something (a rule, a skill, a bot, a decision or the state of a job), ask: **what changed today that another computer or another session does not know?** If something did, write it in the same turn, without waiting to be asked:

- the lasting lesson in \`${b}/<group>/memoria/<Your name>.md\`;
- the state and open items in \`${b}/<group>/HANDOFF.md\`;
- the affected skill or \`AGENTS.md\`.

Orca items, bots and automations are local to each computer: say in the HANDOFF where they live and how to recreate them.`
    case 'chamar': return pt(loc) ? `## Equipe

Sou coordenador: trabalho de código, investigação, teste ou revisão vai para um worker, aberto com \`orca orchestration worker-start\` seguindo \`${b}/skills/chamar/SKILL.md\`. Faço sozinho só perguntas, consultas rápidas e notas.

Em todo pedido de trabalho, escolho o especialista por \`${b}/<grupo>/equipe.md\`. A pessoa não precisa dizer quem chamar.` : `## Team

I am a coordinator: code, investigation, test or review work goes to a worker, opened with \`orca orchestration worker-start\` following \`${b}/skills/chamar/SKILL.md\`. I do alone only questions, quick lookups and notes.

On every work request, I choose the specialist from \`${b}/<group>/equipe.md\`. The person does not have to say who to call.`
    case 'never': return pt(loc) ? `## Never (equipe)

Soma-se ao "Never" original do Orca; não o substitui.

- Nunca grave senhas, chaves nem valores de arquivos \`.env\`.
- Nunca use \`git push --force\`, \`git reset --hard\`, \`git clean -f\` nem \`rm -rf\`.
- Commit, push, pull request e deploy só com pedido da pessoa.
- Não leia nem altere as pastas de outros grupos.` : `## Never (team)

This adds to Orca's original "Never"; it does not replace it.

- Never write passwords, keys or values from \`.env\` files.
- Never use \`git push --force\`, \`git reset --hard\`, \`git clean -f\` or \`rm -rf\`.
- Commit, push, pull request and deploy only when the person asks.
- Do not read or change the folders of other groups.`
    case 'limites-grupo': return pt(loc) ? `## Limites do grupo${grupo ? ` ${grupo.nome}` : ''}

- Trabalhe só nas pastas de projeto listadas em \`projetos.md\` deste grupo.
- Não leia nem altere os arquivos de outros grupos.
- Use só as ferramentas que a pessoa liberou. Em dúvida, pergunte.` : `## Limits of the group${grupo ? ` ${grupo.nome}` : ''}

- Work only in the project folders listed in this group's \`projetos.md\`.
- Do not read or change other groups' files.
- Use only the tools the person allowed. When unsure, ask.`
  }
}

/** Rule text to use: the person's edited text (secrets masked, size capped) or the default. Returns null when the edit is not acceptable. */
export function textoDaRegra(id: RegraId, e: SetupEntrada, grupo?: GrupoSetup): string | null {
  const editado = e.regras.find((r) => r.id === id)?.texto
  if (editado === undefined || editado === '') return textoPadraoDaRegra(id, e, grupo)
  if (typeof editado !== 'string' || editado.length > MAX_TEXTO_REGRA || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(editado) || editado.includes('<!-- team-panel')) return null
  const linhas = editado.replace(/\r\n?/g, '\n').trim().split('\n')
  // Structure stays ours: one "## " title at most, on the first line; no other heading, no HTML or comment markers.
  if (linhas.some((l, i) => /^\s{0,3}#/.test(l) && !(i === 0 && /^## \S/.test(l)))) return null
  if (/<\s*[a-zA-Z/!?]|-->|<!--/.test(editado)) return null
  return ocultar(editado.replace(/\r\n?/g, '\n').trim())
}

/** Skills section of the SOUL block: since a bot does not always see skills in its own folder, the SOUL points to the shared files. */
export function secaoSkills(e: SetupEntrada): string {
  if (!e.base) return ''
  const b = barras(e.base), linhas: string[] = []
  for (const s of e.skills) {
    if (s.id === 'chamar' && !e.especialistas.length) continue
    linhas.push(s.id === 'memoria-viva'
      ? (pt(e.locale) ? `- Em todo pedido, antes de agir, leia e siga \`${b}/skills/memoria-viva/SKILL.md\`.` : `- On every request, before acting, read and follow \`${b}/skills/memoria-viva/SKILL.md\`.`)
      : (pt(e.locale) ? `- Em todo pedido de trabalho, antes de escolher quem faz, leia e siga \`${b}/skills/chamar/SKILL.md\`.` : `- On every work request, before choosing who does it, read and follow \`${b}/skills/chamar/SKILL.md\`.`))
  }
  return linhas.length ? `${pt(e.locale) ? '## Skills (equipe)' : '## Skills (team)'}\n\n${linhas.join('\n')}` : ''
}

/** SOUL block for one group: the selected SOUL rules and the skill pointers between the markers. Null when a rule text is not acceptable. */
export function blocoSoul(e: SetupEntrada, grupo: GrupoSetup): string | null {
  const partes: string[] = []
  for (const id of ['memoria-viva', 'base-atualizada', 'chamar', 'never'] as RegraId[]) {
    if (!e.regras.some((r) => r.id === id)) continue
    const texto = textoDaRegra(id, e, grupo)
    if (texto === null) return null
    partes.push(texto)
  }
  if (partes.length) { const s = secaoSkills(e); if (s) partes.push(s) }
  return partes.length ? `${MARCA_INICIO}\n${partes.join('\n\n')}\n${MARCA_FIM}\n` : ''
}

export const leiameRaiz = (loc: Locale): string => pt(loc)
  ? `# Pasta da equipe

Criada pelo Team Panel. Cada grupo tem a sua pasta (\`<grupo>/\`) com \`AGENTS.md\`, \`equipe.md\`, \`projetos.md\`, \`personas/\`, \`memoria/\`, \`diario/\` e \`HANDOFF.md\`.

- \`AGENTS.md\`: o mapa e as regras gerais para os bots.
- \`skills/\`: as skills compartilhadas (um \`SKILL.md\` por pasta).
- \`kit-instalado.json\`: o que o Team Panel criou e a versão dos modelos.

Nada aqui é sobrescrito pelo Team Panel: o que você editar fica como está.
`
  : `# Team folder

Created by Team Panel. Each group has its own folder (\`<group>/\`) with \`AGENTS.md\`, \`equipe.md\`, \`projetos.md\`, \`personas/\`, \`memoria/\`, \`diario/\` and \`HANDOFF.md\`.

- \`AGENTS.md\`: the map and the general rules for the bots.
- \`skills/\`: the shared skills (one \`SKILL.md\` per folder).
- \`kit-instalado.json\`: what Team Panel created and the template version.

Team Panel never overwrites anything here: whatever you edit stays as it is.
`

export function agentsRaiz(e: SetupEntrada): string {
  const lista = e.grupos.map((g) => `- ${g.emoji ? g.emoji + ' ' : ''}**${g.nome}** (\`${g.id}/\`)`).join('\n')
  return pt(e.locale) ? `# AGENTS.md: pasta da equipe

Regras para os bots e especialistas desta equipe. Fale em português do Brasil.

## Grupos

${lista}

## Regras gerais

- Trabalhe só nas pastas do seu grupo (veja \`<grupo>/AGENTS.md\` e \`<grupo>/projetos.md\`).
- Registre cada trabalho seguindo \`skills/memoria-viva/SKILL.md\`.
- Escolha especialistas por \`<grupo>/equipe.md\`.
- Nunca grave senhas, chaves nem valores de \`.env\`.
- Commit, push, pull request e deploy só com pedido da pessoa.
` : `# AGENTS.md: team folder

Rules for this team's bots and specialists. Speak English.

## Groups

${lista}

## General rules

- Work only in your group's folders (see \`<group>/AGENTS.md\` and \`<group>/projetos.md\`).
- Log every job following \`skills/memoria-viva/SKILL.md\`.
- Choose specialists from \`<group>/equipe.md\`.
- Never write passwords, keys or values from \`.env\`.
- Commit, push, pull request and deploy only when the person asks.
`
}

export function agentsGrupo(e: SetupEntrada, g: GrupoSetup): string {
  const orquestradores = e.bots.filter((b) => b.grupo === g.id).map((b) => b.nome)
  const lim = e.regras.some((r) => r.id === 'limites-grupo') ? `\n${textoDaRegra('limites-grupo', e, g) ?? ''}\n` : ''
  const lista = orquestradores.length ? orquestradores.map((n) => `- ${n}`).join('\n') : (pt(e.locale) ? '- (nenhum ainda)' : '- (none yet)')
  return pt(e.locale) ? `# AGENTS.md: grupo ${g.nome}

Regras do grupo ${g.nome}. Fale em português do Brasil.

## Bots do grupo

${lista}

## Quem faz o quê

| Etapa | Quem |
|---|---|
| Pedido novo | o bot do grupo escolhe o especialista por \`equipe.md\` |
| Registro | todos, por \`../skills/memoria-viva/SKILL.md\` |
${lim}` : `# AGENTS.md: group ${g.nome}

Rules for the ${g.nome} group. Speak English.

## Bots in the group

${lista}

## Who does what

| Step | Who |
|---|---|
| New request | the group's bot picks the specialist from \`equipe.md\` |
| Logging | everyone, via \`../skills/memoria-viva/SKILL.md\` |
${lim}`
}

export const projetosMd = (g: GrupoSetup, loc: Locale): string => pt(loc)
  ? `# Projetos do grupo ${g.nome}

Liste aqui as pastas de projeto em que os bots deste grupo podem trabalhar (uma por linha).

- (nenhuma ainda)
`
  : `# Projects of the ${g.nome} group

List here the project folders this group's bots may work in (one per line).

- (none yet)
`

export const handoffMd = (g: GrupoSetup, loc: Locale): string => pt(loc)
  ? `# HANDOFF: ${g.nome}

Estado e pendências do grupo para outro computador ou outra sessão continuar. Atualize quando algo mudar.

## Estado

(vazio)

## Pendências

(vazio)
`
  : `# HANDOFF: ${g.nome}

State and open items of the group so another computer or session can continue. Update it when something changes.

## State

(empty)

## Open items

(empty)
`

/** The short "chamar" skill written by 1.2.0 (template version 1). Kept only to recognize an untouched old file when updating. */
export function skillChamarV1(e: Pick<SetupEntrada, 'locale'>): string {
  return pt(e.locale) ? `---
name: chamar
description: Escolhe o especialista certo para cada pedido de trabalho, pela tabela equipe.md do grupo.
---

# Chamar o especialista certo

1. Entenda o pedido e descubra o projeto (veja \`<grupo>/projetos.md\`).
2. Abra \`<grupo>/equipe.md\` e escolha pelas colunas **Quem** e **Chame quando**.
3. Chame um especialista por vez, com o pedido completo e o contexto necessário.
4. Quando um especialista terminar, chame o próximo que se aplica (por exemplo: desenho, implementação, teste, revisão) e avise a pessoa.
5. Quem trabalha como worker registra o seu trabalho (\`skills/memoria-viva/SKILL.md\`).
` : `---
name: chamar
description: Picks the right specialist for each work request, from the group's equipe.md table.
---

# Call the right specialist

1. Understand the request and find the project (see \`<group>/projetos.md\`).
2. Open \`<group>/equipe.md\` and choose from the **Who** and **Call when** columns.
3. Call one specialist at a time, with the full request and the context needed.
4. When a specialist finishes, call the next one that applies (for example: design, implementation, test, review) and tell the person.
5. Whoever works as a worker logs its work (\`skills/memoria-viva/SKILL.md\`).
`
}

/** Frontmatter lines that seal a skill Team Panel wrote: marker, template version and a hash of the rest of the file. */
const SELO = /^team-panel-(?:managed|version|hash):.*\n/gm
const semSelo = (texto: string) => texto.replace(/\r\n/g, '\n').replace(/^---\n([\s\S]*?)\n---\n/, (_m, fm: string) => `---\n${(fm + '\n').replace(SELO, '').replace(/\n$/, '')}\n---\n`)
const shaTexto = (s: string) => createHash('sha256').update(s).digest('hex')
export function selar(texto: string): string {
  const limpo = semSelo(texto)
  return limpo.replace(/^---\n/, `---\nteam-panel-managed: true\nteam-panel-version: ${VERSAO_MODELOS}\nteam-panel-hash: ${shaTexto(limpo)}\n`)
}
/** `intacta` when the file still carries our seal and nobody changed it; the version it was written with. */
export function leSelo(texto: string): { nossa: boolean; intacta: boolean; versao: number } {
  const t = texto.replace(/\r\n/g, '\n'), fm = /^---\n([\s\S]*?)\n---\n/.exec(t)?.[1] ?? ''
  const nossa = fm.split('\n').includes('team-panel-managed: true')
  const hash = /^team-panel-hash: ([0-9a-f]{64})$/m.exec(fm)?.[1], versao = Number(/^team-panel-version: (\d+)$/m.exec(fm)?.[1] ?? 0)
  return { nossa, intacta: nossa && !!hash && hash === shaTexto(semSelo(t)), versao }
}
/** Body of a skill without our seal (what the person sees and what the global copies are made from). */
export const corpoDaSkill = semSelo

/** Text of a shared skill (written to `<team folder>/skills/<id>/SKILL.md`), sealed so later updates can tell it was not edited. */
export const textoDaSkill = (id: SkillId, e: Pick<SetupEntrada, 'base' | 'locale' | 'grupos'>): string =>
  selar(id === 'memoria-viva' ? modeloSkill(e.base, e.locale) : skillChamarCompleta(e.base, e.grupos, e.locale))

/** Texts Team Panel wrote before the seal existed (1.2.0), to recognize an untouched old file. */
export const textosAntigos = (id: SkillId, base: string): string[] => (['en', 'pt-BR'] as const).map((loc) => id === 'memoria-viva' ? modeloSkill(base, loc) : skillChamarV1({ locale: loc }))

/** `BOT-SETUP.md` of a group: the SOUL block and the skills, to paste by hand (used when the person does not allow Team Panel to write to a bot). */
export function botSetupMd(e: SetupEntrada, g: GrupoSetup): string {
  const bloco = blocoSoul(e, g) ?? ''
  return pt(e.locale) ? `# BOT-SETUP: ${g.nome}

Texto pronto para você colar na \`SOUL.md\` de cada bot do grupo (antes de \`## How I work\`), caso prefira fazer à mão.

${bloco ? '```text\n' + bloco + '```\n' : '(nenhuma regra marcada)\n'}
Skills: peça ao bot para seguir \`${barras(e.base)}/skills/memoria-viva/SKILL.md\`${e.skills.some((s) => s.id === 'chamar') ? ` e \`${barras(e.base)}/skills/chamar/SKILL.md\`` : ''}.
` : `# BOT-SETUP: ${g.nome}

Text ready to paste into each group bot's \`SOUL.md\` (before \`## How I work\`), if you prefer to do it by hand.

${bloco ? '```text\n' + bloco + '```\n' : '(no rule ticked)\n'}
Skills: ask the bot to follow \`${barras(e.base)}/skills/memoria-viva/SKILL.md\`${e.skills.some((s) => s.id === 'chamar') ? ` and \`${barras(e.base)}/skills/chamar/SKILL.md\`` : ''}.
`
}

/** The `--purpose` of an offered bot: what it is for plus the instruction to read the team base first. */
export function propositoDoBot(e: SetupEntrada, b: BotSetup): string {
  const g = e.grupos.find((x) => x.id === b.grupo)
  const ler = e.base ? (pt(e.locale)
    ? ` Antes de qualquer pedido, leia ${barras(e.base)}/${b.grupo}/AGENTS.md e ${barras(e.base)}/skills/memoria-viva/SKILL.md. Responda em português do Brasil.`
    : ` Before any request, read ${barras(e.base)}/${b.grupo}/AGENTS.md and ${barras(e.base)}/skills/memoria-viva/SKILL.md. Answer in English.`) : (pt(e.locale) ? ' Responda em português do Brasil.' : ' Answer in English.')
  return `${b.faz.trim()}${g ? (pt(e.locale) ? ` Grupo: ${g.nome}.` : ` Group: ${g.nome}.`) : ''}${ler}`
}
