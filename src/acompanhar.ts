// Watches `orca bot list` for the offered bots to be accepted, and records them in the panel configuration as soon as they appear.
// Reads Orca only; writes `config.bots` and `~/.orca-team-panel/setup-bots.json` (atomic). A failed read is reported, never shown as
// "no bots". The bot folder is checked by its `bot.json` id, never by name alone.
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { idDoBot } from './bots'
import { pastaDeConfig } from './config'
import { localeEfetivo, t } from './i18n'
import type { EstadoBotSetup } from './protocol'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
export const ARQUIVO_SETUP_BOTS = 'setup-bots.json'
/** Polling stops after this long without the screen asking again (ms). */
export const ACOMPANHAR_MAX_MS = 15 * 60_000

export type BotOrca = { uuid: string; nome: string; agente: string }

/** Parses `orca bot list --json` keeping the Orca id, name and agent. Throws on an unknown shape. */
export function botsDoOrca(json: unknown): BotOrca[] {
  const lista = (json as { result?: { bots?: unknown } })?.result?.bots
  if (!Array.isArray(lista)) throw new Error(t(localeEfetivo()).botsFormatoDesconhecido)
  return lista.flatMap((b) => typeof b?.name === 'string' && b.name.trim() ? [{ uuid: typeof b.id === 'string' && UUID.test(b.id) ? b.id.toLowerCase() : '', nome: b.name.trim().slice(0, 40), agente: typeof b.agent === 'string' ? b.agent.slice(0, 40) : '' }] : [])
}

/** Folder Orca uses for a bot (`~/.orca/bots/<name in lowercase>`). Overridable in tests with TEAM_PANEL_BOTS_DIR. */
export const pastaDosBots = (env: NodeJS.ProcessEnv = process.env) => env.TEAM_PANEL_BOTS_DIR || join(homedir(), '.orca', 'bots')

/** Confirms that `<bots>/<name lowercase>/bot.json` has the same id as `orca bot list`. */
export async function conferePasta(b: BotOrca, raiz = pastaDosBots()): Promise<EstadoBotSetup['pasta']> {
  const nome = b.nome.toLowerCase()
  if (!b.uuid || /[\\/]|^\.\.?$/.test(nome)) return 'desconhecida'
  try {
    const j = JSON.parse(await readFile(join(raiz, nome, 'bot.json'), 'utf8'))
    return typeof j?.id === 'string' && j.id.toLowerCase() === b.uuid ? 'ok' : 'id-diferente'
  } catch { return 'ausente' }
}

/** State of each planned bot against the current Orca list. Matching is by name, case-insensitive. */
export async function estadoDosBots(plano: { nome: string; grupo: string }[], orca: BotOrca[], mapa: Record<string, string>, raiz = pastaDosBots()): Promise<EstadoBotSetup[]> {
  return Promise.all(plano.map(async (p): Promise<EstadoBotSetup> => {
    const achado = orca.find((b) => b.nome.toLowerCase() === p.nome.trim().toLowerCase())
    if (!achado) return { nome: p.nome, grupo: p.grupo, etapa: 'pendente', id: '', agente: '', lado: 'pendente', pasta: 'desconhecida' }
    const id = idDoBot(achado.nome)
    return { nome: achado.nome, grupo: p.grupo, etapa: 'aceito', id, agente: achado.agente, lado: mapa[id] === p.grupo ? 'ok' : 'pendente', pasta: await conferePasta(achado, raiz) }
  }))
}

/** Saves the setup progress atomically next to the configuration. */
export async function gravarSetupBots(estado: EstadoBotSetup[], dir = pastaDeConfig()): Promise<void> {
  await mkdir(dir, { recursive: true })
  const alvo = join(dir, ARQUIVO_SETUP_BOTS), tmp = `${alvo}.${randomUUID()}.tmp`
  await writeFile(tmp, JSON.stringify({ v: 1, bots: estado.map(({ nome, grupo, etapa, id, agente }) => ({ nome, grupo, etapa, id, agente })) }, null, 2) + '\n', { flag: 'wx' })
  try { await rename(tmp, alvo) } catch (e) { await unlink(tmp).catch(() => {}); throw e }
}

/** Reads the saved progress. Missing file = empty; unreadable file = error (never silently empty). */
export async function lerSetupBots(dir = pastaDeConfig()): Promise<{ bots: { nome: string; grupo: string; etapa: string; id: string; agente: string }[] }> {
  let texto: string
  try { texto = await readFile(join(dir, ARQUIVO_SETUP_BOTS), 'utf8') } catch (e) { if ((e as { code?: string }).code === 'ENOENT') return { bots: [] }; throw e }
  const j = JSON.parse(texto)
  if (!Array.isArray(j?.bots)) throw new Error(t(localeEfetivo()).botsFormatoDesconhecido)
  return { bots: j.bots }
}
