// Installs the team skills in the agents' own (global) skill folders, which is where agents actually look for skills:
// ~/.agents/skills always, and ~/.kiro/skills, ~/.claude/skills, ~/.codex/skills when that agent's folder exists.
// Safety:
// - writes only `<agent skills>/<memoria-viva|chamar>/SKILL.md` (and, when ours was edited, `SKILL.team-panel-novo.md` next to it);
// - no `..`, no links anywhere on the way (an agent folder that is a link is reported and skipped);
// - a skill is ours only when it carries the marker AND is in the record with the same hash; anything else is never overwritten;
// - the record is updated around every single write, so undo also cleans an interrupted install;
// - undo only touches paths inside the allowed folders, whatever the record says.
import { createHash, randomBytes } from 'node:crypto'
import { lstat, mkdir, readdir, readFile, rename, rmdir, unlink, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { localeAtual, pastaDeConfig } from './config'
import { t } from './i18n'
import type { SetupEntrada, SkillId } from './protocol'
import { corpoDaSkill } from './modelos-setup'

/** Frontmatter line that marks a skill installed by Team Panel. */
export const MARCA_SKILL = 'team-panel-managed: true'
export const ARQUIVO_REGISTRO = 'skills-globais.json'
export const ARQUIVO_NOVO = 'SKILL.team-panel-novo.md'
const SKILLS: SkillId[] = ['memoria-viva', 'chamar']
const AGENTES = [
  { id: 'agents', pai: '.agents', sempre: true },
  { id: 'kiro', pai: '.kiro', sempre: false },
  { id: 'claude', pai: '.claude', sempre: false },
  { id: 'codex', pai: '.codex', sempre: false }
] as const
export type AgenteSkills = (typeof AGENTES)[number]['id']
export type Destino = { agente: AgenteSkills; pasta: string; mostrar: string; link?: boolean }
export type ItemSkill = { agente: AgenteSkills; skill: SkillId; alvo: string; estado: 'novo' | 'atualizar' | 'igual' | 'editada' | 'pular'; motivo?: string }
export type ItemPlano = ItemSkill & { conteudo: string; caminho: string }

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const barras = (s: string) => s.replace(/\\/g, '/')
/** Home folder; TEAM_PANEL_HOME overrides it. Under the test runner without an override, a throwaway folder: tests never touch the real home. */
export const casaDoUsuario = (env: NodeJS.ProcessEnv = process.env) => env.TEAM_PANEL_HOME || (env.NODE_TEST_CONTEXT ? join(tmpdir(), `team-panel-test-home-${process.pid}`) : homedir())

const ehLink = async (p: string) => (await lstat(p).catch(() => null))?.isSymbolicLink() === true

/**
 * Skill folders of the installed agents: ~/.agents/skills always, the others only when ~/.kiro, ~/.claude or ~/.codex exists.
 * An agent folder (or its skills folder) that is a link is listed with `link: true`; nothing is written there.
 */
export async function destinosDeSkills(casa = casaDoUsuario()): Promise<Destino[]> {
  const saida: Destino[] = []
  for (const a of AGENTES) {
    const pai = join(casa, a.pai), st = await lstat(pai).catch(() => null)
    if (!a.sempre && !st) continue
    if (!a.sempre && !st!.isSymbolicLink() && !st!.isDirectory()) continue
    const pasta = join(pai, 'skills')
    saida.push({ agente: a.id, pasta, mostrar: `~/${a.pai}/skills`, ...(st?.isSymbolicLink() || await ehLink(pasta) ? { link: true } : {}) })
  }
  return saida
}

/** Name and description from a skill's frontmatter (single-line values). */
function cabecalho(texto: string): { name: string; description: string } {
  const fm = /^---\n([\s\S]*?)\n---\n/.exec(texto.replace(/\r\n/g, '\n'))?.[1] ?? ''
  const campo = (k: string) => (new RegExp(`^${k}:\\s*(.*)$`, 'm').exec(fm)?.[1] ?? '').trim()
  return { name: campo('name'), description: campo('description') }
}

/** The file installed for an agent. Pointer (default): same name and description, a body that sends to the team folder copy. Always carries the marker. */
export function textoGlobal(nome: SkillId, completo: string, base: string, modo: 'ponteiro' | 'completa', loc: SetupEntrada['locale']): string {
  const { name, description } = cabecalho(completo)
  if (modo === 'completa') {
    const corpo = corpoDaSkill(completo)
    return /^---\n[\s\S]*?\n---\n/.test(corpo) ? corpo.replace(/^---\n/, `---\n${MARCA_SKILL}\n`) : `---\nname: ${nome}\ndescription: ${nome}\n${MARCA_SKILL}\n---\n\n${corpo}`
  }
  const alvo = `${barras(base)}/skills/${nome}/SKILL.md`
  const corpo = loc === 'pt-BR'
    ? `# ${name || nome}\n\nLeia \`${alvo}\` e siga. Esse arquivo, na pasta da equipe, é a versão sempre atualizada desta skill.\n`
    : `# ${name || nome}\n\nRead \`${alvo}\` and follow it. That file, in the team folder, is the always up-to-date version of this skill.\n`
  return `---\nname: ${name || nome}\ndescription: ${description || nome}\n${MARCA_SKILL}\n---\n\n${corpo}`
}

const temMarca = (texto: string) => (/^---\n([\s\S]*?)\n---\n/.exec(texto.replace(/\r\n/g, '\n'))?.[1] ?? '').split('\n').includes(MARCA_SKILL)

// ---- record ----
type Entrada = { caminho: string; hash: string; criouPasta: boolean; estado: 'pendente' | 'feito' }
type Registro = { v: 1; itens: Entrada[] }
export class RegistroIlegivel extends Error {}
async function lerRegistro(dir: string): Promise<Registro> {
  let texto: string
  try { texto = await readFile(join(dir, ARQUIVO_REGISTRO), 'utf8') } catch (e) {
    if ((e as { code?: string }).code === 'ENOENT') return { v: 1, itens: [] }
    throw new RegistroIlegivel(t(localeAtual()).skillsRegistroIlegivel)
  }
  try {
    const j = JSON.parse(texto)
    if (!Array.isArray(j?.itens) || j.itens.some((x: any) => typeof x?.caminho !== 'string' || typeof x?.hash !== 'string')) throw new Error('shape')
    return { v: 1, itens: j.itens.map((x: any) => ({ caminho: x.caminho, hash: x.hash, criouPasta: x.criouPasta === true, estado: x.estado === 'pendente' ? 'pendente' : 'feito' })) }
  } catch { throw new RegistroIlegivel(t(localeAtual()).skillsRegistroIlegivel) }
}
async function gravarRegistro(dir: string, r: Registro): Promise<void> {
  await mkdir(dir, { recursive: true })
  const alvo = join(dir, ARQUIVO_REGISTRO), tmp = `${alvo}.${randomBytes(8).toString('hex')}.tmp`
  await writeFile(tmp, JSON.stringify(r, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  try { await rename(tmp, alvo) } catch (e) { await unlink(tmp).catch(() => {}); throw e }
}

/** True when `caminho` is one of the files this module may write: `<allowed skills folder>/<skill>/(SKILL.md|SKILL.team-panel-novo.md)`. */
export function caminhoPermitido(caminho: string, destinos: Destino[]): boolean {
  if (!isAbsolute(caminho)) return false
  return destinos.some((d) => {
    const rel = relative(resolve(d.pasta), resolve(caminho)).split(/[\\/]/)
    return rel.length === 2 && SKILLS.includes(rel[0] as SkillId) && (rel[1] === 'SKILL.md' || rel[1] === ARQUIVO_NOVO)
  })
}

/** What installing would do for each agent and skill. Reads only. Throws RegistroIlegivel when the record cannot be read. */
export async function planoSkillsGlobais(skills: { id: SkillId; texto: string }[], destinos: Destino[], dir = pastaDeConfig()): Promise<ItemPlano[]> {
  const reg = await lerRegistro(dir), saida: ItemPlano[] = []
  for (const d of destinos) for (const s of skills) {
    const pastaSkill = join(d.pasta, s.id), caminho = join(pastaSkill, 'SKILL.md'), alvo = `${d.mostrar}/${s.id}/SKILL.md`
    const base = { agente: d.agente, skill: s.id, alvo, conteudo: s.texto, caminho }
    if (d.link || await ehLink(join(d.pasta, '..')) || await ehLink(d.pasta) || await ehLink(pastaSkill) || await ehLink(caminho)) { saida.push({ ...base, estado: 'pular', motivo: 'link' }); continue }
    const st = await lstat(pastaSkill).catch(() => null)
    if (!st) { saida.push({ ...base, estado: 'novo' }); continue }
    if (!st.isDirectory()) { saida.push({ ...base, estado: 'pular', motivo: 'outra-origem' }); continue }
    const atual = await readFile(caminho, 'utf8').catch(() => null)
    const registrada = reg.itens.find((x) => resolve(x.caminho) === resolve(caminho))
    if (atual === null) { saida.push({ ...base, estado: registrada ? 'novo' : 'pular', ...(registrada ? {} : { motivo: 'outra-origem' }) }); continue }
    // Ours only with the marker and the same hash as recorded; a forged marker or an edited file is not ours to overwrite.
    if (!temMarca(atual) || !registrada) { saida.push({ ...base, estado: 'pular', motivo: 'outra-origem' }); continue }
    if (registrada.hash !== sha(atual)) { saida.push({ ...base, estado: 'editada', motivo: 'editada', caminho: join(pastaSkill, ARQUIVO_NOVO), alvo: `${d.mostrar}/${s.id}/${ARQUIVO_NOVO}` }); continue }
    saida.push({ ...base, estado: atual === s.texto ? 'igual' : 'atualizar' })
  }
  return saida
}

/** Installs, updates our own untouched files, or writes the new text next to our edited ones. The record is saved around every write. */
export async function instalarSkillsGlobais(plano: ItemPlano[], dir = pastaDeConfig(), destinos?: Destino[]): Promise<ItemSkill[]> {
  const permitidos = destinos ?? await destinosDeSkills()
  const reg = await lerRegistro(dir), saida: ItemSkill[] = []
  for (const p of plano) {
    const { conteudo, caminho, ...item } = p
    if (p.estado === 'pular' || p.estado === 'igual') { saida.push(item); continue }
    if (!caminhoPermitido(caminho, permitidos)) { saida.push({ ...item, estado: 'pular', motivo: 'link' }); continue }
    // Re-check right before writing: the plan may be old.
    const agora = (await planoSkillsGlobais([{ id: p.skill, texto: conteudo }], permitidos.filter((d) => d.agente === p.agente), dir))[0]
    if (!agora || agora.estado === 'pular' || agora.estado === 'igual' || agora.caminho !== caminho) { saida.push({ ...item, estado: agora?.estado === 'igual' ? 'igual' : 'pular', ...(agora?.motivo ? { motivo: agora.motivo } : {}) }); continue }
    const pastaSkill = join(caminho, '..')
    const criouPasta = !(await lstat(pastaSkill).catch(() => null))
    // Record the intent first: an interrupted install can still be undone.
    const antiga = reg.itens.find((x) => resolve(x.caminho) === resolve(caminho))
    reg.itens = reg.itens.filter((x) => resolve(x.caminho) !== resolve(caminho)).concat({ caminho, hash: sha(conteudo), criouPasta: antiga?.criouPasta ?? criouPasta, estado: 'pendente' })
    await gravarRegistro(dir, reg)
    if (criouPasta) { await mkdir(join(pastaSkill, '..'), { recursive: true }); await mkdir(pastaSkill) }
    const tmp = join(pastaSkill, `.SKILL.md.${randomBytes(16).toString('hex')}.tmp`)
    await writeFile(tmp, conteudo, { flag: 'wx' })
    try { await rename(tmp, caminho) } catch (e) { await unlink(tmp).catch(() => {}); throw e }
    reg.itens = reg.itens.map((x) => resolve(x.caminho) === resolve(caminho) ? { ...x, estado: 'feito' } : x)
    await gravarRegistro(dir, reg)
    saida.push(item)
  }
  return saida
}

/** What undo would do: files to remove (created by Team Panel, unchanged) and files kept (changed since, or outside the allowed folders). */
export async function previaRemoverSkills(dir = pastaDeConfig(), destinos?: Destino[]): Promise<{ remover: string[]; manter: string[] }> {
  const permitidos = destinos ?? await destinosDeSkills(), reg = await lerRegistro(dir), casa = casaDoUsuario()
  const mostra = (c: string) => { const d = permitidos.find((x) => !relative(resolve(x.pasta), resolve(c)).startsWith('..')); return d ? `${d.mostrar}/${barras(relative(resolve(d.pasta), resolve(c)))}` : barras(c).replace(barras(casa), '~') }
  const remover: string[] = [], manter: string[] = []
  for (const it of reg.itens) {
    if (!caminhoPermitido(it.caminho, permitidos)) { manter.push(mostra(it.caminho)); continue }
    const texto = await readFile(it.caminho, 'utf8').catch(() => null)
    if (texto === null) continue
    if (await ehLink(it.caminho) || await ehLink(join(it.caminho, '..')) || sha(texto) !== it.hash) manter.push(mostra(it.caminho)); else remover.push(mostra(it.caminho))
  }
  return { remover, manter }
}

/** Removes only the skill files Team Panel created and nobody changed since, inside the allowed folders; also cleans an interrupted install. */
export async function desfazerSkillsGlobais(dir = pastaDeConfig(), destinos?: Destino[]): Promise<{ removidos: number; mantidos: number }> {
  const permitidos = destinos ?? await destinosDeSkills()
  const reg = await lerRegistro(dir)
  let removidos = 0, mantidos = 0
  const resto: Entrada[] = []
  for (const it of reg.itens) {
    if (!caminhoPermitido(it.caminho, permitidos)) { mantidos++; continue }
    const pasta = join(it.caminho, '..')
    if (await ehLink(pasta) || await ehLink(it.caminho)) { mantidos++; resto.push(it); continue }
    // Leftover temporary files of an interrupted write.
    for (const n of await readdir(pasta).catch(() => [] as string[])) if (/^\.SKILL\.md\.[0-9a-f]{32}\.tmp$/.test(n)) await unlink(join(pasta, n)).catch(() => {})
    const texto = await readFile(it.caminho, 'utf8').catch(() => null)
    if (texto === null) { if (it.criouPasta) await rmdir(pasta).catch(() => {}); continue }
    if (sha(texto) !== it.hash) { mantidos++; resto.push(it); continue }
    await unlink(it.caminho)
    if (it.criouPasta) await rmdir(pasta).catch(() => {})
    removidos++
  }
  await gravarRegistro(dir, { v: 1, itens: resto })
  return { removidos, mantidos }
}
