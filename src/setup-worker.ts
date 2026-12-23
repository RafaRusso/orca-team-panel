// Worker request handlers for the team setup in Configure (1.2.0). Kept apart from worker.ts so the setup flow can be tested on its own.
import { lstat } from 'node:fs/promises'
import { estadoDosBots, botsDoOrca, gravarSetupBots, pastaDosBots } from './acompanhar'
import { BOTS, NOME_BOT } from './bots'
import { catalogoEspecialistas, entradaDoPreset } from './catalogo'
import { ConfigIlegivel, configAtual, definirConfig, gravarConfig, limpaConfig, localeAtual } from './config'
import { seguro } from './criar'
import { traduzErroDeDisco } from './erros'
import { normalizaTagLocale, resolveLocale, t } from './i18n'
import { mudarLadoDoBot } from './ladobot'
import type { EstadoBotSetup, ItemResultado, PresetId, SetupEntrada } from './protocol'
import { aplicarEspecialistas, aplicarPasta, configDoSetup, montaPlano, validaEntrada } from './setup'

export type DepsSetup = {
  lerOrca: (args: string[]) => Promise<any>
  /** Refreshes the bot map (`orca bot list`); `forcar` skips the cache. */
  atualizaBots: (forcar?: boolean) => Promise<void>
  /** Called after the configuration changed on disk (new folder, groups). */
  aoGravar: (baseDir: string) => void
  log: (m: string) => void
}

const msg = (e: unknown, padrao: string) => e instanceof Error && e.message ? e.message.slice(0, 300) : padrao

/** Installed agent ids from `orca agent installed --json`, the default one first. Empty when Orca does not answer. */
export async function agentesInstalados(lerOrca: DepsSetup['lerOrca']): Promise<string[]> {
  try {
    const lista = (await lerOrca(['agent', 'installed', '--json']))?.result?.agents
    if (!Array.isArray(lista)) return []
    const ids = lista.filter((a) => typeof a?.id === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(a.id))
    return [...ids.filter((a) => a.default === true), ...ids.filter((a) => a.default !== true)].map((a) => a.id)
  } catch { return [] }
}

export function criaSetup(d: DepsSetup) {
  const existentes = () => Object.values(NOME_BOT)
  const sondaBase = (base: string) => async (alvo: string) => {
    if (!base) return false
    try { return await lstat(await seguro(base, ...(alvo ? alvo.split('/') : []))).then(() => true, () => false) } catch { return false }
  }

  async function preset(x?: { preset?: unknown; locale?: unknown }) {
    const loc = resolveLocale('auto', normalizaTagLocale(x?.locale) || localeAtual())
    const p: PresetId = x?.preset === 'completa' || x?.preset === 'minima' ? x.preset : 'personalizada'
    const agentes = await agentesInstalados(d.lerOrca)
    const c = configAtual()
    const entrada: SetupEntrada = { ...entradaDoPreset(p, loc), base: c.baseDir, usuario: c.usuario, grupoPadrao: c.padroes.grupo }
    return { ok: true, entrada, catalogo: catalogoEspecialistas(loc), agentes }
  }

  async function plano(x?: { entrada?: unknown }) {
    try {
      await d.atualizaBots()
      const e = validaEntrada(x?.entrada)
      const agentes = await agentesInstalados(d.lerOrca)
      return { ok: true, plano: await montaPlano(e, { existe: sondaBase(e.base), existentes: existentes(), agentePadrao: agentes[0] ?? '' }) }
    } catch (e) { return { ok: false, erro: msg(e, t(localeAtual()).setupNaoGravou) } }
  }

  /** Re-checks the reviewed plan, prepares the team folder first and saves the configuration only if that worked. */
  async function aplicar(x?: { entrada?: unknown; hashPlano?: unknown }): Promise<{ ok: boolean; erro?: string; resultado: ItemResultado[] }> {
    const cat = t(localeAtual())
    let e: SetupEntrada
    try {
      await d.atualizaBots()
      e = validaEntrada(x?.entrada)
      const agentes = await agentesInstalados(d.lerOrca)
      const p = await montaPlano(e, { existentes: existentes(), agentePadrao: agentes[0] ?? '' })
      if (typeof x?.hashPlano !== 'string' || p.hash !== x.hashPlano) return { ok: false, erro: cat.setupHashMudou, resultado: [] }
    } catch (err) { return { ok: false, erro: msg(err, cat.setupNaoGravou), resultado: [] } }
    let resultado: ItemResultado[]
    try { resultado = await aplicarPasta(e) } catch (err) { d.log('setup: pasta nao preparada'); return { ok: false, erro: `${cat.setupNaoGravou} ${msg(err, '')}`.trim(), resultado: [] } }
    if (resultado.some((r) => r.estado === 'bloqueado')) return { ok: false, erro: cat.setupNaoGravou, resultado }
    const nova = limpaConfig(configDoSetup(e))
    // Bots that already exist in Orca and are part of the plan go to their group right away.
    for (const b of e.bots) { const id = Object.keys(NOME_BOT).find((k) => NOME_BOT[k].toLowerCase() === String(b.nome).trim().toLowerCase()); if (id) nova.bots[id] = b.grupo }
    try { await gravarConfig(nova) } catch (err) { return { ok: false, erro: err instanceof ConfigIlegivel ? err.message : traduzErroDeDisco(err) ?? cat.configNaoGravou, resultado } }
    definirConfig(nova)
    for (const id of Object.keys(nova.bots)) if (Object.hasOwn(BOTS, id)) BOTS[id] = nova.bots[id]
    d.aoGravar(nova.baseDir)
    resultado.push(...await aplicarEspecialistas(e).catch((err) => [{ alvo: 'personas', estado: 'erro' as const, motivo: msg(err, cat.setupNaoGravou) }]))
    return { ok: true, resultado }
  }

  let ultimaLeitura = 0
  /** Polls `orca bot list` (at most every 2 s) and records each accepted bot in its group. */
  async function bots(x?: { bots?: unknown; forcar?: unknown }): Promise<{ ok: boolean; erro?: string; bots: EstadoBotSetup[] }> {
    const cat = t(localeAtual())
    const plano = (Array.isArray(x?.bots) ? x.bots : []).filter((b) => typeof b?.nome === 'string' && typeof b?.grupo === 'string').slice(0, 40).map((b) => ({ nome: String(b.nome).slice(0, 40), grupo: String(b.grupo).slice(0, 40) }))
    if (!plano.length) return { ok: true, bots: [] }
    if (x?.forcar !== true && Date.now() - ultimaLeitura < 2000) await new Promise((r) => setTimeout(r, 2000 - (Date.now() - ultimaLeitura)))
    ultimaLeitura = Date.now()
    let orca
    try { orca = botsDoOrca(await d.lerOrca(['bot', 'list', '--json'])) } catch { return { ok: false, erro: cat.orcaNaoRespondeu, bots: [] } }
    let estado = await estadoDosBots(plano, orca, configAtual().bots, pastaDosBots())
    if (estado.some((b) => b.etapa === 'aceito' && b.lado === 'pendente')) {
      await d.atualizaBots(true)
      for (const b of estado) if (b.etapa === 'aceito' && b.lado === 'pendente' && configAtual().lados.some((l) => l.id === b.grupo)) await mudarLadoDoBot({ id: b.id, lado: b.grupo })
      estado = await estadoDosBots(plano, orca, configAtual().bots, pastaDosBots())
    }
    await gravarSetupBots(estado).catch(() => d.log('setup: progresso nao gravado'))
    return { ok: true, bots: estado }
  }

  return { preset, plano, aplicar, bots }
}
