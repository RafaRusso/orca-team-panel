// Panel-only card display overrides (display name, emoji, role, group) stored in <dados>/painel.json.
// Never mutates member ids, bot.json, or Orca configuration.
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { Aviso, seguro } from './criar'
import { arquivoDoPainel, partesDados } from './config'
import { mascararCaminhos, traduzErroDeDisco } from './erros'
import { localeEfetivo, t } from './i18n'

/** emoji '' explicitly hides the emoji; undefined inherits from equipe.md. */
export type Ajuste = { nome?: string; emoji?: string; funcao?: string; grupo?: string }
export type Painel = Record<string, Ajuste>

const CHAVE = /^[a-z0-9-]{1,40}\/[a-z0-9-]{1,40}$/
const LIMITE = 200_000
let cache: { caminho: string; marca: string; valor: Painel } | null = null

function limpa(bruto: unknown): Painel {
  const saida: Painel = Object.create(null)
  const m = (bruto as { membros?: unknown })?.membros
  if (!m || typeof m !== 'object') return saida
  for (const [k, v] of Object.entries(m as Record<string, unknown>)) {
    if (!CHAVE.test(k) || !v || typeof v !== 'object') continue
    const { nome, emoji, funcao, grupo } = v as Record<string, unknown>
    const a: Ajuste = {}
    if (typeof nome === 'string' && nome.trim() && nome.length <= 40) a.nome = nome.trim()
    if (typeof emoji === 'string' && emoji.length <= 32) a.emoji = emoji.trim()
    if (typeof funcao === 'string' && funcao.trim() && funcao.length <= 100) a.funcao = funcao.trim()
    if (typeof grupo === 'string' && grupo.trim() && grupo.length <= 60) a.grupo = grupo.trim()
    if (a.nome || a.emoji !== undefined || a.funcao || a.grupo) saida[k] = a
  }
  return saida
}

export type Leitura = { valor: Painel; erro?: string }
let bom: { caminho: string; valor: Painel } | null = null
const vazio = (): Painel => Object.create(null)

/**
 * Safely reads panel overrides. Missing file = empty overrides.
 * Existing unreadable file (partial sync write, oversized, invalid JSON, permission error)
 * keeps the last known good state and returns `erro` so writes refuse to clobber it.
 */
export async function lerPainelSeguro(base: string): Promise<Leitura> {
  let caminho = ''
  const cat = t(localeEfetivo())
  const falha = (e: unknown): Leitura => {
    const motivo = traduzErroDeDisco(e) ?? mascararCaminhos(e instanceof Error ? e.message : String(e))
    return { valor: bom && bom.caminho === caminho ? bom.valor : vazio(), erro: cat.painelErroLeitura(motivo.slice(0, 120)) }
  }
  try {
    caminho = await seguro(...partesDados(base), arquivoDoPainel())
    let s
    try { s = await stat(caminho) } catch (e) {
      if ((e as { code?: string }).code !== 'ENOENT') return falha(e)
      cache = null; bom = { caminho, valor: vazio() }
      return { valor: bom.valor }
    }
    const marca = `${s.mtimeMs}:${s.size}`
    if (cache?.caminho === caminho && cache.marca === marca) return { valor: cache.valor }
    if (s.size > LIMITE) throw new Error(cat.painelGrandeDemais)
    const bruto = JSON.parse(await readFile(caminho, 'utf8'))
    const m = (bruto as { membros?: unknown } | null)?.membros
    if (!m || typeof m !== 'object' || Array.isArray(m)) throw new Error(cat.painelFormatoDesconhecido)
    const valor = limpa(bruto)
    cache = { caminho, marca, valor }; bom = { caminho, valor }
    return { valor }
  } catch (e) { return falha(e) }
}
export async function lerPainel(base: string): Promise<Painel> { return (await lerPainelSeguro(base)).valor }

async function escreve(base: string, atual: Painel): Promise<void> {
  const pasta = await seguro(...partesDados(base))
  await mkdir(pasta, { recursive: true })
  const alvo = join(pasta, arquivoDoPainel()), tmp = alvo + '.' + randomUUID() + '.tmp'
  await writeFile(tmp, JSON.stringify({ v: 1, membros: atual }, null, 2) + '\n', { flag: 'wx' })
  try { await rename(tmp, alvo) } catch (e) { await unlink(tmp).catch(() => {}); throw e }
  cache = null
}

async function leParaGravar(base: string): Promise<Painel> {
  const lido = await lerPainelSeguro(base)
  if (lido.erro) throw new Aviso(lido.erro)
  return { ...lido.valor }
}
const vazio_ = (a: Ajuste) => !(a.nome || a.emoji !== undefined || a.funcao || a.grupo)

/** Updates overrides for one card. Empty string clears name/role/group; emoji '' hides emoji; emoji null inherits from equipe.md. */
export async function gravarAjuste(base: string, chave: string, mudanca: { nome?: string; emoji?: string | null; funcao?: string; grupo?: string }): Promise<void> {
  const atual = await leParaGravar(base)
  const a: Ajuste = { ...atual[chave] }
  for (const campo of ['nome', 'emoji', 'funcao', 'grupo'] as const) {
    const v = mudanca[campo]
    if (v === undefined) continue
    if (v === null || (v === '' && campo !== 'emoji')) delete a[campo]; else a[campo] = v
  }
  if (vazio_(a)) delete atual[chave]; else atual[chave] = a
  await escreve(base, atual)
}

/** Moves a card's overrides (name, emoji, role, group) to another key, e.g. when a bot changes side. Does nothing without overrides. */
export async function moverAjuste(base: string, de: string, para: string): Promise<boolean> {
  if (de === para) return false
  const atual = await leParaGravar(base)
  if (!atual[de]) return false
  atual[para] = { ...atual[de], ...atual[para] }; delete atual[de]
  await escreve(base, atual)
  return true
}

/** Updates panel-only group assignments when a group is renamed in equipe.md. */
export async function renomearGrupoNosAjustes(base: string, lado: string, de: string, para: string): Promise<number> {
  const atual = await leParaGravar(base)
  let n = 0
  for (const [k, a] of Object.entries(atual)) if (k.startsWith(lado + '/') && a.grupo?.trim().toLowerCase() === de.trim().toLowerCase()) { atual[k] = { ...a, grupo: para }; n++ }
  if (n) await escreve(base, atual)
  return n
}
