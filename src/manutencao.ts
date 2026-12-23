// "Update skills and rules": brings a team made by an older Configure up to the current templates without running the setup again.
// Uses the saved setup (or rebuilds it from the configuration and the team folder), shows one preview of every file, and on click:
// updates the team folder skills Team Panel wrote (untouched ones only; an edited one gets the new text next to it), installs or
// updates the agents' global skills, and updates each bot's SOUL block (only an intact block, only bots the person ticks).
// Every write is journaled so undo restores the previous files.
import { createHash, randomBytes } from 'node:crypto'
import { lstat, mkdir, readdir, readFile, rename, rmdir, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { botsDoOrca, pastaDosBots, type BotOrca } from './acompanhar'
import { idDoBot, NOME_BOT } from './bots'
import { configAtual, localeAtual, pastaDeConfig } from './config'
import { seguro } from './criar'
import { t, type Locale } from './i18n'
import { blocoSoul, leSelo, MARCA_FIM, textoDaSkill, textosAntigos, VERSAO_MODELOS } from './modelos-setup'
import type { ItemResultado, RegraId, SetupEntrada, SkillId } from './protocol'
import { planoGlobais, regrasAplicaveis, validaEntrada } from './setup'
import { destinosDeSkills, instalarSkillsGlobais } from './skillsglobais'
import { escreverSoul, formaDaSoul, previaSoul, restaurarSoul } from './soulbot'

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
export const ARQUIVO_EQUIPE = 'setup-equipe.json'
export const ARQUIVO_DIARIO = 'manutencao.json'
const LADO = /^[a-z0-9-]{1,40}$/

async function gravaAtomico(alvo: string, texto: string, modo?: number): Promise<void> {
  const tmp = `${alvo}.${randomBytes(12).toString('hex')}.tmp`
  await writeFile(tmp, texto, { flag: 'wx', ...(modo ? { mode: modo } : {}) })
  try { await rename(tmp, alvo) } catch (e) { await unlink(tmp).catch(() => {}); throw e }
}

/** Saves what the person chose in Configure, so later updates use the same choices. */
export async function gravarEntradaSalva(e: SetupEntrada, dir = pastaDeConfig()): Promise<void> {
  await mkdir(dir, { recursive: true })
  await gravaAtomico(join(dir, ARQUIVO_EQUIPE), JSON.stringify({ v: 1, versaoModelos: VERSAO_MODELOS, entrada: e }, null, 2) + '\n', 0o600)
}
async function lerEntradaSalva(dir = pastaDeConfig()): Promise<{ versaoModelos: number; entrada: SetupEntrada } | null> {
  try { const j = JSON.parse(await readFile(join(dir, ARQUIVO_EQUIPE), 'utf8')); return j?.entrada ? { versaoModelos: Number(j.versaoModelos) || 0, entrada: validaEntrada(j.entrada) } : null } catch { return null }
}

/** Rules present in a SOUL block, recognized by their titles (EN or PT-BR). */
export function regrasDoBloco(texto: string): RegraId[] {
  const ini = texto.search(/<!-- team-panel:inicio v\d+ -->/), fim = texto.indexOf(MARCA_FIM)
  if (ini < 0 || fim < ini) return []
  const b = texto.slice(ini, fim), r: RegraId[] = []
  if (/^## (REGRA DE OURO|GOLDEN RULE)/m.test(b)) r.push('memoria-viva')
  if (/^## (Base sempre atualizada|Base always up to date)/m.test(b)) r.push('base-atualizada')
  if (/^## (Equipe|Team)\s*$/m.test(b)) r.push('chamar')
  if (/^## Never \((equipe|team)\)/m.test(b)) r.push('never')
  return r
}

/** The setup to update from: the saved one, or one rebuilt from the configuration and the team folder made by Configure (1.2.0). */
export async function entradaParaAtualizar(dir = pastaDeConfig()): Promise<{ entrada: SetupEntrada; versao: number; reconstruida: boolean } | null> {
  const salva = await lerEntradaSalva(dir)
  const c = configAtual()
  if (!c.baseDir) return null
  if (salva && salva.entrada.base === c.baseDir) return { entrada: { ...salva.entrada, skillsGlobais: salva.entrada.skillsGlobais ?? { instalar: true, modo: 'ponteiro' } }, versao: salva.versaoModelos, reconstruida: false }
  let kit: any
  try { kit = JSON.parse(await readFile(await seguro(c.baseDir, 'kit-instalado.json'), 'utf8')) } catch { return null }
  if (kit?.origem !== 'team-panel') return null
  const loc: Locale = kit.idioma === 'pt-BR' ? 'pt-BR' : 'en'
  const grupos = c.lados.filter((l) => LADO.test(l.id)).map((l) => ({ id: l.id, nome: l.nome, emoji: l.emoji }))
  const especialistas = (await Promise.all(grupos.map(async (g) => (await readdir(await seguro(c.baseDir, g.id, 'personas')).catch(() => [] as string[]))
    .filter((n) => /^[a-z0-9-]{1,40}\.md$/.test(n)).map((n) => ({ id: n.slice(0, -3), nome: n.slice(0, -3), grupo: g.id, funcao: '-', quando: '-', contexto: '-' }))))).flat()
  const skills = (Array.isArray(kit.skills) ? kit.skills : []).filter((s: unknown) => s === 'memoria-viva' || s === 'chamar').map((id: SkillId) => ({ id, modo: 'atalho' as const }))
  const bots = Object.entries(c.bots).filter(([, l]) => grupos.some((g) => g.id === l)).map(([id, l]) => ({ nome: NOME_BOT[id] ?? id, grupo: l, agente: '', faz: '-' }))
  const entrada = validaEntrada({ preset: kit.preset, locale: loc, base: c.baseDir, usuario: c.usuario, grupoPadrao: c.padroes.grupo, grupos, bots, especialistas, skills, regras: [], skillsGlobais: { instalar: true, modo: 'ponteiro' } })
  return { entrada, versao: Number(kit.versaoModelos) || 1, reconstruida: true }
}

export type ItemManutencao = {
  tipo: 'skill' | 'skill-global' | 'soul'; alvo: string; estado: 'novo' | 'atualizar' | 'igual' | 'editada' | 'pular' | 'bloqueado'
  motivo?: string; bot?: string; previa?: string; textoNovo?: string; hash?: string
}

type Interno = ItemManutencao & { escrever?: { caminho: string; texto: string }; botOrca?: BotOrca; bloco?: string }

/** Builds the full preview. Reads only. `lerOrca` lists the bots (`orca bot list --json`). */
export async function planoManutencao(lerOrca: (a: string[]) => Promise<any>, dir = pastaDeConfig(), raiz = pastaDosBots()): Promise<{ entrada: SetupEntrada; itens: Interno[]; hash: string } | null> {
  const ctx = await entradaParaAtualizar(dir)
  if (!ctx) return null
  const e = ctx.entrada, cat = t(e.locale), itens: Interno[] = []
  // 1) Team folder skills.
  for (const s of e.skills) {
    if (s.id === 'chamar' && !e.especialistas.length) continue
    const caminho = await seguro(e.base, 'skills', s.id, 'SKILL.md'), alvo = `skills/${s.id}/SKILL.md`, novo = textoDaSkill(s.id, e)
    const atual = await readFile(caminho, 'utf8').catch(() => null)
    if (atual === null) { itens.push({ tipo: 'skill', alvo, estado: 'novo', escrever: { caminho, texto: novo } }); continue }
    if (atual === novo) { itens.push({ tipo: 'skill', alvo, estado: 'igual' }); continue }
    const selo = leSelo(atual)
    if (selo.intacta || textosAntigos(s.id, e.base).includes(atual.replace(/\r\n/g, '\n'))) { itens.push({ tipo: 'skill', alvo, estado: 'atualizar', escrever: { caminho, texto: novo } }); continue }
    const lado = await seguro(e.base, 'skills', s.id, 'SKILL.team-panel-novo.md')
    itens.push({ tipo: 'skill', alvo, estado: 'editada', motivo: cat.manutSkillEditada(`skills/${s.id}/SKILL.team-panel-novo.md`), escrever: { caminho: lado, texto: novo } })
  }
  // 2) Agents' global skills.
  for (const g of await planoGlobais(e, await destinosDeSkills())) {
    itens.push({ tipo: 'skill-global', alvo: g.alvo, estado: g.estado === 'pular' ? 'pular' : g.estado, ...(g.estado === 'pular' ? { motivo: g.motivo === 'link' ? cat.setupMotivo.link : cat.skillOutraOrigem } : g.estado === 'editada' ? { motivo: cat.skillGlobalEditada } : {}), ...(g.estado === 'editada' || g.estado === 'novo' || g.estado === 'atualizar' ? { escrever: { caminho: g.caminho, texto: g.conteudo } } : {}) })
  }
  // 3) SOUL block of each bot of the team that already has one.
  let orca: BotOrca[] = []
  try { orca = botsDoOrca(await lerOrca(['bot', 'list', '--json'])) } catch { /* no bots listed: nothing to update */ }
  const grupoDe = configAtual().bots
  for (const b of orca) {
    const grupo = e.grupos.find((g) => g.id === grupoDe[idDoBot(b.nome)])
    if (!grupo) continue
    const atualSoul = await readFile(join(raiz, b.nome.toLowerCase(), 'SOUL.md'), 'utf8').catch(() => null)
    if (atualSoul === null || formaDaSoul(atualSoul) !== 'marcado') continue
    const regras = ctx.reconstruida || !e.regras.length ? regrasDoBloco(atualSoul).map((id) => ({ id })) : e.regras
    const { ativas } = regrasAplicaveis({ ...e, regras })
    const bloco = blocoSoul({ ...e, regras: regras.filter((r) => ativas.includes(r.id)) }, grupo)
    if (bloco === null || !bloco) continue
    const p = await previaSoul(b, bloco, raiz, dir)
    const alvo = `${b.nome}: SOUL.md`
    if (p.estado === 'bloqueado') itens.push({ tipo: 'soul', alvo, bot: b.nome, estado: 'bloqueado', motivo: cat.setupMotivo[p.motivo as keyof typeof cat.setupMotivo] ?? p.motivo, textoNovo: bloco })
    else itens.push({ tipo: 'soul', alvo, bot: b.nome, estado: p.estado === 'igual' ? 'igual' : 'atualizar', ...(p.estado === 'novo' ? { previa: p.depois.slice(0, 20000), hash: p.hash } : {}), botOrca: b, bloco })
  }
  const hash = sha(JSON.stringify(itens.map((i) => [i.tipo, i.alvo, i.estado, i.escrever ? sha(i.escrever.texto) : '', i.hash ?? ''])))
  return { entrada: e, itens, hash }
}

export const paraPainel = (itens: Interno[]): ItemManutencao[] => itens.map(({ escrever: _e, botOrca: _b, bloco: _bl, ...x }) => x)

type Diario = { v: 1; itens: { caminho: string; backup: string | null; hashDepois: string; criouPasta: boolean }[]; souls: { uuid: string; nome: string }[] }

/** Applies the reviewed preview. Writes SOULs only for the bots in `souls`. Records every change for undo. */
export async function aplicarManutencao(lerOrca: (a: string[]) => Promise<any>, hashAprovado: unknown, souls: unknown, dir = pastaDeConfig(), raiz = pastaDosBots()): Promise<{ ok: boolean; erro?: string; resultado: ItemResultado[] }> {
  const cat = t(localeAtual())
  const p = await planoManutencao(lerOrca, dir, raiz)
  if (!p) return { ok: false, erro: cat.manutIndisponivel, resultado: [] }
  if (typeof hashAprovado !== 'string' || hashAprovado !== p.hash) return { ok: false, erro: cat.setupHashMudou, resultado: [] }
  const permitidos = new Set(Array.isArray(souls) ? souls.filter((x) => typeof x === 'string').map((x) => x.toLowerCase()) : [])
  const diario: Diario = { v: 1, itens: [], souls: [] }, resultado: ItemResultado[] = []
  const pastaBackup = join(dir, 'backups', 'manutencao', `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomBytes(3).toString('hex')}`)
  // Team folder skills and side files.
  for (const i of p.itens.filter((x) => x.tipo === 'skill' && x.escrever)) {
    const { caminho, texto } = i.escrever!
    const antes = await readFile(caminho).catch(() => null)
    let backup: string | null = null, criouPasta = false
    if (antes) { await mkdir(pastaBackup, { recursive: true }); backup = join(pastaBackup, `${diario.itens.length}.md`); await writeFile(backup, antes, { flag: 'wx', mode: 0o600 }) }
    else { const pasta = join(caminho, '..'); if (!(await lstat(pasta).catch(() => null))) { await mkdir(pasta, { recursive: true }); criouPasta = true } }
    await gravaAtomico(caminho, texto)
    diario.itens.push({ caminho, backup, hashDepois: sha(texto), criouPasta })
    resultado.push({ alvo: i.estado === 'editada' ? i.alvo.replace('SKILL.md', 'SKILL.team-panel-novo.md') : i.alvo, estado: 'criado', ...(i.motivo ? { motivo: i.motivo } : {}) })
  }
  // Global skills: back up the ones we update, then install.
  const globais = await planoGlobais(p.entrada, await destinosDeSkills())
  for (const g of globais.filter((x) => x.estado === 'atualizar' || x.estado === 'novo' || x.estado === 'editada')) {
    const antes = await readFile(g.caminho).catch(() => null)
    let backup: string | null = null
    if (antes) { await mkdir(pastaBackup, { recursive: true }); backup = join(pastaBackup, `${diario.itens.length}.md`); await writeFile(backup, antes, { flag: 'wx', mode: 0o600 }) }
    diario.itens.push({ caminho: g.caminho, backup, hashDepois: sha(g.conteudo), criouPasta: !antes })
  }
  for (const r of await instalarSkillsGlobais(globais, dir)) resultado.push({ alvo: r.alvo, estado: r.estado === 'pular' ? 'mantido' : r.estado === 'igual' ? 'igual' : 'criado', ...(r.estado === 'pular' ? { motivo: r.motivo === 'link' ? cat.setupMotivo.link : cat.skillOutraOrigem } : r.estado === 'editada' ? { motivo: cat.skillGlobalEditada } : {}) })
  // SOUL blocks, only for the bots the person allowed.
  for (const i of p.itens.filter((x) => x.tipo === 'soul')) {
    if (i.estado !== 'atualizar' || !i.botOrca || !i.bloco || !i.hash) { resultado.push({ alvo: i.alvo, estado: i.estado === 'igual' ? 'igual' : 'bloqueado', ...(i.motivo ? { motivo: i.motivo } : {}) }); continue }
    if (!permitidos.has(i.bot!.toLowerCase())) { resultado.push({ alvo: i.alvo, estado: 'mantido', motivo: cat.manutSemPermissao }); continue }
    const r = await escreverSoul(i.botOrca, i.bloco, i.hash, raiz, dir)
    if (r.estado === 'criado') diario.souls.push({ uuid: i.botOrca.uuid, nome: i.botOrca.nome })
    resultado.push({ alvo: i.alvo, estado: r.estado, ...(r.motivo ? { motivo: cat.setupMotivo[r.motivo as keyof typeof cat.setupMotivo] ?? r.motivo } : {}) })
  }
  await mkdir(dir, { recursive: true })
  await gravaAtomico(join(dir, ARQUIVO_DIARIO), JSON.stringify(diario, null, 2) + '\n', 0o600)
  await gravarEntradaSalva(p.entrada, dir)
  return { ok: true, resultado }
}

/** Undoes the last update: restores each file that nobody changed since, and the SOULs from their backups. */
export async function desfazerManutencao(dir = pastaDeConfig(), raiz = pastaDosBots()): Promise<{ ok: boolean; erro?: string; restaurados: number; mantidos: number }> {
  let d: Diario
  try { d = JSON.parse(await readFile(join(dir, ARQUIVO_DIARIO), 'utf8')) } catch { return { ok: false, erro: t(localeAtual()).manutNadaADesfazer, restaurados: 0, mantidos: 0 } }
  let restaurados = 0, mantidos = 0
  for (const it of [...(d.itens ?? [])].reverse()) {
    const atual = await readFile(it.caminho, 'utf8').catch(() => null)
    if (atual === null || sha(atual) !== it.hashDepois) { mantidos++; continue }
    if (it.backup) await gravaAtomico(it.caminho, await readFile(it.backup, 'utf8'))
    else { await unlink(it.caminho); if (it.criouPasta) await rmdir(join(it.caminho, '..')).catch(() => {}) }
    restaurados++
  }
  for (const s of d.souls ?? []) { const r = await restaurarSoul({ uuid: s.uuid, nome: s.nome, agente: '' }, raiz, dir); if (r.estado === 'criado') restaurados++; else mantidos++ }
  await unlink(join(dir, ARQUIVO_DIARIO)).catch(() => {})
  return { ok: true, restaurados, mantidos }
}

/** For the panel notice: is there a team made by Configure, and are its templates older than this version? */
export async function estadoManutencao(dir = pastaDeConfig()): Promise<{ disponivel: boolean; novo: boolean }> {
  const ctx = await entradaParaAtualizar(dir).catch(() => null)
  return ctx ? { disponivel: true, novo: ctx.versao < VERSAO_MODELOS } : { disponivel: false, novo: false }
}
