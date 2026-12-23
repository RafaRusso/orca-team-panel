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
import type { EstadoBotSetup, ItemResultado, PresetId, RegraId, SetupEntrada } from './protocol'
import { aplicarEspecialistas, aplicarPasta, configDoSetup, montaPlano, planoGlobais, regrasAplicaveis, validaEntrada } from './setup'
import { desfazerSkillsGlobais, destinosDeSkills, instalarSkillsGlobais, previaRemoverSkills } from './skillsglobais'
import { aplicarManutencao, desfazerManutencao, estadoManutencao, gravarEntradaSalva, paraPainel, planoManutencao } from './manutencao'
import { blocoSoul, exigeTexto, REGRAS, textoDaSkill, textoPadraoDaRegra } from './modelos-setup'
import { copiarSkill } from './skillbot'
import { desfazerSoul, escreverSoul, previaDesfazer, previaSoul } from './soulbot'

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
    return { ok: true, entrada, catalogo: catalogoEspecialistas(loc), agentes, destinosSkills: (await destinosDeSkills()).map((x) => x.mostrar) }
  }

  async function plano(x?: { entrada?: unknown }) {
    try {
      await d.atualizaBots()
      const e = validaEntrada(x?.entrada)
      const agentes = await agentesInstalados(d.lerOrca)
      return { ok: true, plano: await montaPlano(e, { existe: sondaBase(e.base), existentes: existentes(), agentePadrao: agentes[0] ?? '', destinosSkills: await destinosDeSkills() }) }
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
      const p = await montaPlano(e, { existentes: existentes(), agentePadrao: agentes[0] ?? '', destinosSkills: await destinosDeSkills() })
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
    await gravarEntradaSalva(e).catch(() => d.log('setup: escolhas nao gravadas'))
    for (const id of Object.keys(nova.bots)) if (Object.hasOwn(BOTS, id)) BOTS[id] = nova.bots[id]
    d.aoGravar(nova.baseDir)
    resultado.push(...await aplicarEspecialistas(e).catch((err) => [{ alvo: 'personas', estado: 'erro' as const, motivo: msg(err, cat.setupNaoGravou) }]))
    // Skills for the agents (global folders), after the team folder exists: the pointers send there.
    try {
      const itens = await instalarSkillsGlobais(await planoGlobais(e, await destinosDeSkills()))
      for (const i of itens) resultado.push({ alvo: i.alvo, estado: i.estado === 'pular' ? 'mantido' : i.estado === 'igual' ? 'igual' : 'criado', ...(i.estado === 'pular' ? { motivo: i.motivo === 'link' ? cat.setupMotivo.link : cat.skillOutraOrigem } : i.estado === 'editada' ? { motivo: cat.skillGlobalEditada } : i.estado === 'atualizar' ? { motivo: cat.skillAtualizada } : {}) })
    } catch (err) { d.log('setup: skills globais nao gravadas'); resultado.push({ alvo: 'skills', estado: 'erro', motivo: msg(err, cat.setupNaoGravou) }) }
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

  /** The Orca bot (id, name) of a planned bot, re-read from `orca bot list` (never from the panel). */
  async function botDoOrca(nome: unknown) {
    if (typeof nome !== 'string' || !nome.trim()) return null
    const lista = botsDoOrca(await d.lerOrca(['bot', 'list', '--json']))
    return lista.find((b) => b.nome.toLowerCase() === nome.trim().toLowerCase()) ?? null
  }
  /** SOUL block for a planned bot: the rules that apply (dependencies met) for its group, with skill pointers. */
  function blocoDoBot(e: SetupEntrada, nome: string): string | null {
    const b = e.bots.find((x) => String(x.nome).trim().toLowerCase() === nome.trim().toLowerCase())
    const g = b && e.grupos.find((x) => x.id === b.grupo)
    if (!g) return null
    const { ativas } = regrasAplicaveis(e)
    return blocoSoul({ ...e, regras: e.regras.filter((r) => ativas.includes(r.id)) }, g)
  }
  const motivoTexto = (m?: string) => m ? (t(localeAtual()).setupMotivo[m as keyof ReturnType<typeof t>['setupMotivo']] ?? m) : undefined

  async function previa(x?: { entrada?: unknown; bot?: unknown }) {
    const cat = t(localeAtual())
    try {
      const e = validaEntrada(x?.entrada)
      const bloco = blocoDoBot(e, String(x?.bot ?? ''))
      if (bloco === null) return { ok: false, erro: cat.setupBotForaDoPlano }
      const b = await botDoOrca(x?.bot)
      if (!b) return { ok: false, erro: cat.setupBotAindaNao }
      const p = await previaSoul(b, bloco)
      return { ok: true, estado: p.estado, antes: p.antes.slice(0, 20000), depois: p.depois.slice(0, 20000), hash: p.hash, bloco, ...(p.motivo ? { motivo: motivoTexto(p.motivo) } : {}) }
    } catch (err) { return { ok: false, erro: msg(err, cat.orcaNaoRespondeu) } }
  }

  /** Writes the approved SOUL block (and copies the skills in copy mode). Requires the exact preview hash. */
  async function completar(x?: { entrada?: unknown; bot?: unknown; hashPrevia?: unknown; permitido?: unknown }): Promise<{ ok: boolean; erro?: string; resultado: ItemResultado[] }> {
    const cat = t(localeAtual())
    if (x?.permitido !== true) return { ok: false, erro: cat.setupSemPermissao, resultado: [] }
    try {
      const e = validaEntrada(x?.entrada)
      const bloco = blocoDoBot(e, String(x?.bot ?? ''))
      if (bloco === null) return { ok: false, erro: cat.setupBotForaDoPlano, resultado: [] }
      const b = await botDoOrca(x?.bot)
      if (!b) return { ok: false, erro: cat.setupBotAindaNao, resultado: [] }
      if (typeof x?.hashPrevia !== 'string') return { ok: false, erro: cat.setupHashMudou, resultado: [] }
      const r = await escreverSoul(b, bloco, x.hashPrevia)
      const resultado: ItemResultado[] = [{ ...r, ...(r.motivo ? { motivo: motivoTexto(r.motivo) } : {}) }]
      if (r.estado === 'criado' || r.estado === 'igual') {
        for (const s of e.skills) if (s.modo === 'copia' && (s.id === 'memoria-viva' || e.especialistas.length)) {
          const c = await copiarSkill(b, s.id, textoDaSkill(s.id, e))
          resultado.push({ ...c, ...(c.motivo ? { motivo: motivoTexto(c.motivo) } : {}) })
        }
      }
      d.log(`setup: soul ${r.estado}${r.motivo ? ' ' + r.motivo : ''}`)
      return { ok: r.estado !== 'bloqueado' && r.estado !== 'erro', ...(r.estado === 'bloqueado' ? { erro: motivoTexto(r.motivo) ?? cat.setupNaoGravou } : {}), resultado }
    } catch (err) { d.log('setup: soul nao gravada'); return { ok: false, erro: msg(err, cat.setupNaoGravou), resultado: [] } }
  }

  /** Undo. When the owner changed the SOUL outside our block, the first call returns a preview; the second, with its hash, removes only our block. */
  async function desfazer(x?: { bot?: unknown; hashPrevia?: unknown }) {
    const cat = t(localeAtual())
    try {
      const b = await botDoOrca(x?.bot)
      if (!b) return { ok: false, erro: cat.setupBotAindaNao, restaurado: false }
      const r = await desfazerSoul(b, undefined, undefined, typeof x?.hashPrevia === 'string' ? x.hashPrevia : undefined)
      if (r.estado === 'criado') return { ok: true, restaurado: true }
      if (r.motivo === 'mudou-fora') {
        const p = await previaDesfazer(b)
        if (p.estado === 'novo') return { ok: false, erro: motivoTexto('mudou-fora')!, restaurado: false, previa: { depois: p.depois.slice(0, 20000), hash: p.hash } }
      }
      return { ok: false, erro: motivoTexto(r.motivo) ?? cat.setupNaoGravou, restaurado: false }
    } catch (err) { return { ok: false, erro: msg(err, cat.setupNaoGravou), restaurado: false } }
  }

  /** Default text of every rule, for the rules screen (preview and edit). Pure. */
  function regras(x?: { entrada?: unknown }) {
    try {
      const e = validaEntrada(x?.entrada)
      return { ok: true, regras: (Object.keys(REGRAS) as RegraId[]).map((id) => ({ id, titulo: REGRAS[id].titulo[e.locale], texto: textoPadraoDaRegra(id, e, e.grupos[0]), exige: exigeTexto(id, e.locale) })) }
    } catch (err) { return { ok: false, erro: msg(err, t(localeAtual()).setupNaoGravou), regras: [] } }
  }

  /** Removes only the global skill files Team Panel created and nobody changed since. */
  async function desfazerSkills() {
    try { return { ok: true, ...(await desfazerSkillsGlobais()) } } catch (err) { return { ok: false, erro: msg(err, t(localeAtual()).setupNaoGravou), removidos: 0, mantidos: 0 } }
  }
  /** Preview of "Remove the skills Team Panel installed": what goes and what stays. */
  async function previaRemoverSkills_() {
    try { return { ok: true, ...(await previaRemoverSkills()) } } catch (err) { return { ok: false, erro: msg(err, t(localeAtual()).setupNaoGravou), remover: [], manter: [] } }
  }

  /** "Update skills and rules" (maintenance, outside the assistant). */
  async function manutencaoEstado() { try { return { ok: true, ...(await estadoManutencao()) } } catch { return { ok: true, disponivel: false, novo: false } } }
  async function manutencaoPlano() {
    const cat = t(localeAtual())
    try {
      await d.atualizaBots()
      const p = await planoManutencao(d.lerOrca)
      return p ? { ok: true, hash: p.hash, itens: paraPainel(p.itens) } : { ok: false, erro: cat.manutIndisponivel, hash: '', itens: [] }
    } catch (err) { return { ok: false, erro: msg(err, cat.setupNaoGravou), hash: '', itens: [] } }
  }
  async function manutencaoAplicar(x?: { hash?: unknown; souls?: unknown }) {
    try { await d.atualizaBots(); const r = await aplicarManutencao(d.lerOrca, x?.hash, x?.souls); if (r.ok) d.log('manutencao: aplicada'); return r } catch (err) { d.log('manutencao: falhou'); return { ok: false, erro: msg(err, t(localeAtual()).setupNaoGravou), resultado: [] } }
  }
  async function manutencaoDesfazer() { try { return await desfazerManutencao() } catch (err) { return { ok: false, erro: msg(err, t(localeAtual()).setupNaoGravou), restaurados: 0, mantidos: 0 } } }

  return { preset, plano, aplicar, bots, previa, completar, desfazer, regras, desfazerSkills, previaRemoverSkills: previaRemoverSkills_, manutencaoEstado, manutencaoPlano, manutencaoAplicar, manutencaoDesfazer }
}
