// Installs the team skills in the agents' own (global) skill folders, which is where agents actually look for skills:
// ~/.agents/skills always, and ~/.kiro/skills, ~/.claude/skills, ~/.codex/skills when that agent's folder exists.
// Safety: only inside those folders; no `..`, no links on the way; a skill folder of another origin is never touched; ours
// (marked in the frontmatter) is updated; every file we create is recorded so undo removes only those.
import { createHash, randomBytes } from 'node:crypto'
import { lstat, mkdir, readFile, rename, rmdir, unlink, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { pastaDeConfig } from './config'
import type { SetupEntrada, SkillId } from './protocol'
import { corpoDaSkill } from './modelos-setup'

/** Frontmatter line that marks a skill installed by Team Panel. */
export const MARCA_SKILL = 'team-panel-managed: true'
export const ARQUIVO_REGISTRO = 'skills-globais.json'
const AGENTES = [
  { id: 'agents', pai: '.agents', sempre: true },
  { id: 'kiro', pai: '.kiro', sempre: false },
  { id: 'claude', pai: '.claude', sempre: false },
  { id: 'codex', pai: '.codex', sempre: false }
] as const
export type AgenteSkills = (typeof AGENTES)[number]['id']
export type Destino = { agente: AgenteSkills; pasta: string; mostrar: string }
export type ItemSkill = { agente: AgenteSkills; skill: SkillId; alvo: string; estado: 'novo' | 'atualizar' | 'igual' | 'pular'; motivo?: string }

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const barras = (s: string) => s.replace(/\\/g, '/')
/** Home folder; TEAM_PANEL_HOME overrides it. Under the test runner without an override, a throwaway folder: tests never touch the real home. */
export const casaDoUsuario = (env: NodeJS.ProcessEnv = process.env) => env.TEAM_PANEL_HOME || (env.NODE_TEST_CONTEXT ? join(tmpdir(), `team-panel-test-home-${process.pid}`) : homedir())

const ehPastaReal = async (p: string) => { const s = await lstat(p).catch(() => null); return !!s && s.isDirectory() && !s.isSymbolicLink() }
const ehLink = async (p: string) => (await lstat(p).catch(() => null))?.isSymbolicLink() === true

/** Skill folders of the installed agents: ~/.agents/skills always, the others only when ~/.kiro, ~/.claude or ~/.codex exists. */
export async function destinosDeSkills(casa = casaDoUsuario()): Promise<Destino[]> {
  const saida: Destino[] = []
  for (const a of AGENTES) {
    if (!a.sempre && !(await ehPastaReal(join(casa, a.pai)))) continue
    saida.push({ agente: a.id, pasta: join(casa, a.pai, 'skills'), mostrar: `~/${a.pai}/skills` })
  }
  return saida
}

/** Name and description from a skill's frontmatter (single-line values). */
function cabecalho(texto: string): { name: string; description: string } {
  const fm = /^---\n([\s\S]*?)\n---\n/.exec(texto.replace(/\r\n/g, '\n'))?.[1] ?? ''
  const campo = (k: string) => (new RegExp(`^${k}:\\s*(.*)$`, 'm').exec(fm)?.[1] ?? '').trim()
  return { name: campo('name'), description: campo('description') }
}

/** The file installed for an agent. Pointer (default): same name and description, a body that sends to the team folder copy. */
export function textoGlobal(nome: SkillId, completo: string, base: string, modo: 'ponteiro' | 'completa', loc: SetupEntrada['locale']): string {
  const { name, description } = cabecalho(completo)
  if (modo === 'completa') return corpoDaSkill(completo).replace(/^---\n/, `---\n${MARCA_SKILL}\n`)
  const alvo = `${barras(base)}/skills/${nome}/SKILL.md`
  const corpo = loc === 'pt-BR'
    ? `# ${name || nome}\n\nLeia \`${alvo}\` e siga. Esse arquivo, na pasta da equipe, é a versão sempre atualizada desta skill.\n`
    : `# ${name || nome}\n\nRead \`${alvo}\` and follow it. That file, in the team folder, is the always up-to-date version of this skill.\n`
  return `---\nname: ${name || nome}\ndescription: ${description}\n${MARCA_SKILL}\n---\n\n${corpo}`
}

const ehNossa = (texto: string) => (/^---\n([\s\S]*?)\n---\n/.exec(texto.replace(/\r\n/g, '\n'))?.[1] ?? '').split('\n').includes(MARCA_SKILL)

/** What installing would do for each agent and skill. Reads only. */
export async function planoSkillsGlobais(skills: { id: SkillId; texto: string }[], destinos: Destino[]): Promise<(ItemSkill & { conteudo: string; caminho: string })[]> {
  const saida: (ItemSkill & { conteudo: string; caminho: string })[] = []
  for (const d of destinos) for (const s of skills) {
    const pastaSkill = join(d.pasta, s.id), caminho = join(pastaSkill, 'SKILL.md'), alvo = `${d.mostrar}/${s.id}/SKILL.md`
    const base = { agente: d.agente, skill: s.id, alvo, conteudo: s.texto, caminho }
    if (await ehLink(join(d.pasta, '..')) || await ehLink(d.pasta) || await ehLink(pastaSkill) || await ehLink(caminho)) { saida.push({ ...base, estado: 'pular', motivo: 'link' }); continue }
    const st = await lstat(pastaSkill).catch(() => null)
    if (!st) { saida.push({ ...base, estado: 'novo' }); continue }
    if (!st.isDirectory()) { saida.push({ ...base, estado: 'pular', motivo: 'outra-origem' }); continue }
    const atual = await readFile(caminho, 'utf8').catch(() => null)
    if (atual === null || !ehNossa(atual)) { saida.push({ ...base, estado: 'pular', motivo: 'outra-origem' }); continue }
    saida.push({ ...base, estado: atual === s.texto ? 'igual' : 'atualizar' })
  }
  return saida
}

type Registro = { v: 1; itens: { caminho: string; hash: string; criouPasta: boolean }[] }
async function lerRegistro(dir: string): Promise<Registro> {
  try { const j = JSON.parse(await readFile(join(dir, ARQUIVO_REGISTRO), 'utf8')); return Array.isArray(j?.itens) ? j : { v: 1, itens: [] } } catch (e) {
    if ((e as { code?: string }).code === 'ENOENT') return { v: 1, itens: [] }
    throw e
  }
}
async function gravarRegistro(dir: string, r: Registro): Promise<void> {
  await mkdir(dir, { recursive: true })
  const alvo = join(dir, ARQUIVO_REGISTRO), tmp = `${alvo}.${randomBytes(8).toString('hex')}.tmp`
  await writeFile(tmp, JSON.stringify(r, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  try { await rename(tmp, alvo) } catch (e) { await unlink(tmp).catch(() => {}); throw e }
}

/** Installs (or updates our own) skills. Skips anything of another origin or behind a link. Records what it wrote. */
export async function instalarSkillsGlobais(plano: Awaited<ReturnType<typeof planoSkillsGlobais>>, dir = pastaDeConfig()): Promise<ItemSkill[]> {
  const reg = await lerRegistro(dir), saida: ItemSkill[] = []
  for (const p of plano) {
    const { conteudo, caminho, ...item } = p
    if (p.estado === 'pular' || p.estado === 'igual') { saida.push(item); continue }
    // Re-check right before writing: the plan may be old.
    const novo = (await planoSkillsGlobais([{ id: p.skill, texto: conteudo }], [{ agente: p.agente, pasta: join(caminho, '..', '..'), mostrar: '' }]))[0]
    if (novo.estado === 'pular' || novo.estado === 'igual') { saida.push({ ...item, estado: novo.estado, ...(novo.motivo ? { motivo: novo.motivo } : {}) }); continue }
    const pastaSkill = join(caminho, '..')
    let criouPasta = false
    if (novo.estado === 'novo') { await mkdir(join(pastaSkill, '..'), { recursive: true }); await mkdir(pastaSkill); criouPasta = true }
    const tmp = join(pastaSkill, `.SKILL.md.${randomBytes(16).toString('hex')}.tmp`)
    await writeFile(tmp, conteudo, { flag: 'wx' })
    try { await rename(tmp, caminho) } catch (e) { await unlink(tmp).catch(() => {}); throw e }
    const antigo = reg.itens.find((x) => x.caminho === caminho)
    reg.itens = reg.itens.filter((x) => x.caminho !== caminho).concat({ caminho, hash: sha(conteudo), criouPasta: antigo?.criouPasta ?? criouPasta })
    saida.push(item)
  }
  await gravarRegistro(dir, reg)
  return saida
}

/** Removes only the skill files Team Panel created and nobody changed since; leaves everything else. */
export async function desfazerSkillsGlobais(dir = pastaDeConfig()): Promise<{ removidos: number; mantidos: number }> {
  const reg = await lerRegistro(dir)
  let removidos = 0, mantidos = 0
  const resto: Registro['itens'] = []
  for (const it of reg.itens) {
    const texto = await readFile(it.caminho, 'utf8').catch(() => null)
    if (texto === null) continue
    if (await ehLink(it.caminho) || await ehLink(join(it.caminho, '..')) || sha(texto) !== it.hash) { mantidos++; resto.push(it); continue }
    await unlink(it.caminho)
    if (it.criouPasta) await rmdir(join(it.caminho, '..')).catch(() => {})
    removidos++
  }
  await gravarRegistro(dir, { v: 1, itens: resto })
  return { removidos, mantidos }
}
