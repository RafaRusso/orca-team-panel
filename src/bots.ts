// Orca bots on this machine, discovered dynamically via `orca bot list --json`.
import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { configAtual } from './config'
import { localeEfetivo, t } from './i18n'
import { SEM_LADO } from './padroes'

/** Configured side id, or `sem` (SEM_LADO) when no side could be matched. */
export type Lado = string
export type Bot = { id: string; nome: string; agente: string; lado: Lado; funcao?: string }

/** bot id -> side. Null-prototype so `constructor` is never treated as a bot. */
export const BOTS: Record<string, Lado> = Object.create(null)
/** bot id -> agent runtime reported by Orca (kiro, claude, codex, ...). */
export const AGENTE_BOT: Record<string, string> = Object.create(null)
/** bot id -> display name from Orca. */
export const NOME_BOT: Record<string, string> = Object.create(null)
/** bot id -> short role derived from Orca specialty; panel overrides take precedence. */
export const FUNCAO_BOT: Record<string, string> = Object.create(null)

/** Tracks whether bots were successfully loaded at least once (distinguishes 0 bots from CLI failure). */
let botsCarregados = false
export const botsForamCarregados = (): boolean => botsCarregados
export function resetarBotsCarregados(): void { botsCarregados = false }

export const idDoBot = (nome: string) => nome.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)

/** Replaces the full bot map. Passing `[]` clears all bots and marks the list as loaded (valid zero-state). */
export function definirBots(lista: Bot[]): void {
  for (const k of Object.keys(BOTS)) { delete BOTS[k]; delete AGENTE_BOT[k]; delete NOME_BOT[k]; delete FUNCAO_BOT[k] }
  for (const b of lista) { BOTS[b.id] = b.lado; AGENTE_BOT[b.id] = b.agente; NOME_BOT[b.id] = b.nome; if (b.funcao) FUNCAO_BOT[b.id] = b.funcao }
  botsCarregados = true
}

/** Parses `orca bot list --json` output. Throws on unexpected schema. */
export function interpretaBots(json: unknown): { id: string; nome: string; agente: string; descricao?: string }[] {
  const lista = (json as { result?: { bots?: unknown } })?.result?.bots
  if (!Array.isArray(lista)) throw new Error(t(localeEfetivo()).botsFormatoDesconhecido)
  const vistos = new Set<string>()
  return lista.flatMap((b) => {
    const nome = typeof b?.name === 'string' ? b.name.trim().slice(0, 40) : '', id = idDoBot(nome)
    if (!id || vistos.has(id)) return []
    vistos.add(id)
    return [{ id, nome, agente: typeof b.agent === 'string' ? b.agent.slice(0, 40) : '', ...(typeof b.specialty === 'string' ? { descricao: b.specialty.slice(0, 400) } : {}) }]
  })
}

/**
 * Extracts a concise bot role from Orca's specialty text (EN and PT-BR).
 * Strips trailing "no Orca" / "in Orca" / "for Orca" and Portuguese side/owner suffixes without truncating English sentences.
 */
export function resumoDoPapel(texto = ''): string {
  const frase = texto.split(/:| \(|\. |…|\?$/)[0] ?? ''
  return frase
    .replace(/\s+d[oae]s?\s+[\p{Lu}]{3,}\b.*$/u, '')
    .replace(/\s+d[oa]\s+\p{Lu}\p{L}*(?:\s+no Orca)?$/u, '')
    .replace(/\s+no Orca$/i, '')
    .replace(/\s+(?:for|in)\s+Orca$/i, '')
    .trim()
    .slice(0, 60)
}

const escapa = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** Matches side hints (`pistas`) as whole words. Returns a side only when exactly one side matches. */
export function ladoPorPistas(texto: string): string | null {
  const achados = configAtual().lados.filter((l) => l.pistas.some((p) => new RegExp('(?<![\\p{L}\\d])' + escapa(p) + '(?![\\p{L}\\d])', 'u').test(texto)))
  return achados.length === 1 ? achados[0].id : null
}

/**
 * Determines a bot's side in order: manual config override -> `<base>/<side>/diario/<id>` ->
 * Orca specialty hints -> `~/.orca/bots/<id>/{SOUL,AGENTS}.md` hints -> single configured side -> `sem`.
 */
export async function ladoDoBot(base: string, id: string, descricao = '', casa = join(homedir(), '.orca', 'bots')): Promise<Lado> {
  const { lados, bots } = configAtual()
  if (bots[id] === SEM_LADO) return SEM_LADO // the person explicitly chose "No side"
  if (bots[id] && lados.some((l) => l.id === bots[id])) return bots[id]
  if (base) for (const l of lados) {
    try { if ((await stat(join(base, l.id, 'diario', id))).isDirectory()) return l.id } catch { /* try next side */ }
  }
  const daDescricao = ladoPorPistas(descricao)
  if (daDescricao) return daDescricao
  for (const arq of ['SOUL.md', 'AGENTS.md']) {
    try { const l = ladoPorPistas((await readFile(join(casa, id, arq), 'utf8')).slice(0, 4000)); if (l) return l } catch { /* next file */ }
  }
  return lados.length === 1 ? lados[0].id : SEM_LADO
}

export async function descobreBots(base: string, lista: () => Promise<unknown>, casa = join(homedir(), '.orca', 'bots')): Promise<void> {
  const achados = interpretaBots(await lista())
  definirBots(await Promise.all(achados.map(async (b): Promise<Bot> => ({ ...b, funcao: resumoDoPapel(b.descricao), lado: await ladoDoBot(base, b.id, b.descricao, casa) }))))
}
