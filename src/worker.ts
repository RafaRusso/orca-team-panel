// Worker entry point: serves panel requests, watches live agents, and manages status bar & notifications.
// Writes: the create, edit and setup assistant endpoints write to disk (inside the configured folders), and equipe.responder sends one reply with orca agent send,
// only when the panel asks after the person clicks Send (the exact text was shown first).
import type { OrcaWorkerApi } from 'orca/worker'
import { aoVivo, conferente, listaAgentes, orcaEnvia, orcaJson, type Agente } from './agentes'
import { abreChat, abrir } from './abrir'
import { erroDaConfig, estadoGeral, prepararBase, validarPasta } from './assistente'
import { AGENTE_BOT, BOTS, botsForamCarregados, descobreBots, FUNCAO_BOT, NOME_BOT } from './bots'
import { ConfigIlegivel, configAtual, definirConfig, gravarConfig, lerConfigDoDisco, limpaConfig, localeAtual } from './config'
import { traduzErroDeDisco } from './erros'
import { conversa } from './conversa'
import { criar } from './criar'
import { entrada, historico, limpaCache, quadro } from './dados'
import { editar, renomearGrupo } from './editar'
import { definirIdeLocale, normalizaTagLocale, t } from './i18n'
import { fotoInfo, fotoPedaco } from './imagens'
import { lePerguntas, responder } from './perguntas'
import { encolheQuadro } from './limites'
import { mudarLadoDoBot } from './ladobot'
import { criaSetup } from './setup-worker'
import { instalarSkill } from './skill'
import { TEMPOS } from './padroes'
import type { BotInfo, Locale, PerguntaBot, Quadro } from './protocol'
import { T } from './textos'
import { barra, vigia } from './vigia'
import './protocol'

let para = () => {}

export default function activate(orca: OrcaWorkerApi): void { iniciar(orca) }
/** Testable dependency overrides (production uses real Orca CLI commands). */
export type Deps = { orcaJson: typeof orcaJson; listaAgentes: typeof listaAgentes; orcaEnvia: typeof orcaEnvia; quadro: typeof quadro; vigia: boolean; casa: string }

export function iniciar(orca: OrcaWorkerApi, baseFixa?: string, dep: Partial<Deps> = {}): void {
  const lerQuadroBase = dep.quadro ?? quadro, lerOrca = dep.orcaJson ?? orcaJson, lerListaAgentes = dep.listaAgentes ?? listaAgentes, enviaOrca = dep.orcaEnvia ?? orcaEnvia
  const dinamico = baseFixa === undefined
  let base = baseFixa ?? '', configExiste = false, erroConfig = ''

  // Load cached IDE locale from storage (if available) and config from disk before serving requests.
  const pronto: Promise<void> = (async () => {
    try {
      const stored = await orca.host.call('storage.get', { key: 'ideLocale' })
      if (typeof stored?.value === 'string' && normalizaTagLocale(stored.value)) definirIdeLocale(stored.value)
    } catch { /* storage unavailable or unmocked in isolated tests */ }
    if (!dinamico) return
    const r = await lerConfigDoDisco()
    configExiste = r.existe; erroConfig = r.erro ?? r.aviso ?? ''
    if (erroConfig) orca.log(`config: ${erroConfig}`)
    definirConfig(r.config); base = r.config.baseDir
  })()

  const trata = (nome: string, f: (x: any) => unknown) => (orca.panels.handle as any)(nome, async (x: unknown) => { await pronto; return f(x) })

  // Bots are queried from Orca at most every 20 s. In fixed-base unit tests, bots are seeded manually unless dep.orcaJson is supplied.
  let botsAte = 0, botsLendo: Promise<void> | null = null, erroBots = ''
  const bots = async (forcar = false): Promise<void> => {
    if (!dinamico && !dep.orcaJson) return
    if (forcar) { await botsLendo; botsAte = 0 }
    if (Date.now() >= botsAte && !botsLendo) botsLendo = descobreBots(base, () => lerOrca(['bot', 'list', '--json']), dep.casa).then(() => { erroBots = '' }, (e) => {
      const m = e instanceof Error ? e.message : String(e)
      if (m !== erroBots) orca.log(`bots: ${erroBots = m}`)
      else erroBots = m
    }).finally(() => { botsAte = Date.now() + TEMPOS.leituraOrca; botsLendo = null })
    if (forcar || !botsForamCarregados()) await botsLendo
  }

  trata('equipe.criar', async (x) => { await bots(); return criar(base, x) })
  trata('equipe.editar', async (x) => { await bots(); return editar(base, x) })
  trata('equipe.grupo', (x) => renomearGrupo(base, x))
  trata('equipe.historico', async ({ lado, id }) => ({ trabalhos: await historico(lado, id, base) }))
  trata('equipe.entrada', async ({ lado, id, arquivo }) => ({ texto: await entrada(lado, id, arquivo, base) }))
  trata('equipe.abrir', (alvo) => abrir(orca, alvo, base, async () => { await lerAgentes(); return agentes }, (m) => orca.log(m)))

  // Pending bot questions ("Needs you" items) and direct replies. Nothing is read when there are no bots; nothing is sent without a panel request.
  let perguntasAte = 0, perguntasCache: PerguntaBot[] = [], perguntasLendo: Promise<PerguntaBot[]> | null = null, erroPerguntas = ''
  const listaBots = () => Object.keys(BOTS).map((id) => ({ id, nome: NOME_BOT[id] }))
  trata('equipe.perguntas', async (x?: { forcar?: boolean }) => {
    await bots(x?.forcar === true)
    const lista = listaBots()
    if (!lista.length) { perguntasCache = []; perguntasAte = 0; return { ok: true, perguntas: [] } }
    if (x?.forcar === true) { await perguntasLendo; perguntasAte = 0 }
    if (Date.now() >= perguntasAte && !perguntasLendo) {
      perguntasLendo = lePerguntas(lerOrca, lista).then((r) => { erroPerguntas = ''; return perguntasCache = r.itens }).finally(() => { perguntasAte = Date.now() + TEMPOS.leituraOrca; perguntasLendo = null })
      perguntasLendo.catch((e) => {
        const m = e instanceof Error ? e.message : String(e)
        if (m !== erroPerguntas) orca.log('perguntas: ' + (erroPerguntas = m))
        perguntasCache = []
      })
    }
    // A failed read stays visible (no empty list) until a later read succeeds.
    try { const perguntas = await (perguntasLendo ?? perguntasCache); return erroPerguntas ? { ok: false, erro: erroPerguntas, perguntas: [] } : { ok: true, perguntas } } catch { return { ok: false, erro: erroPerguntas || t(localeAtual()).perguntasNaoLi, perguntas: [] } }
  })
  trata('equipe.responder', async (x?: { botId?: unknown; item?: unknown; texto?: unknown }) => {
    await bots()
    const r = await responder(lerOrca, enviaOrca, listaBots(), x ?? {}, (m) => orca.log(m))
    perguntasAte = 0
    return r
  })
  const confere = conferente()
  let agentes: Agente[] | null = null, proxima = 0, lendo: Promise<void> | null = null, erro = ''
  const lerAgentes = async (forcar = false): Promise<void> => {
    if (forcar) { await lendo; proxima = 0 }
    if (Date.now() >= proxima && !lendo) lendo = lerListaAgentes().then((a) => { agentes = a; erro = '' }, (e) => {
      agentes = null
      const m = e instanceof Error ? e.message : String(e)
      if (m !== erro) orca.log(`agentes: ${erro = m}`)
    }).finally(() => { proxima = Date.now() + TEMPOS.leituraOrca; lendo = null })
    if (forcar) await lendo
  }

  const montar = async (): Promise<Quadro> => {
    const q = await lerQuadroBase(base, dep.casa)
    if (q.ok && agentes) {
      const info = new Map<string, { titulo: string; agente: string; sessao: string }>(), vivos = aoVivo(agentes, q, info)
      for (const m of q.membros) {
        const k = `${m.lado}/${m.id}`, v = vivos.get(k)
        if (v) { m.vivo = v; const i = info.get(k); if (i) { m.vivoTitulo = i.titulo; m.vivoAgente = i.agente; m.vivoSessao = i.sessao } }
      }
    }
    const alarme = !!base && configAtual().recursos.diario && configAtual().recursos.alarme
    return { ...q, conferido: (agentes !== null || proxima === 0) && !q.incompleto, semRegistro: alarme && q.ok && !q.incompleto && agentes ? confere(agentes, q) : [] }
  }

  // The team folder can be slow (cloud drives). One read runs at a time; if it takes longer than TEMPOS.quadroPrazo
  // or fails, the panel gets the last good board with a short warning instead of an empty screen.
  let emVoo: Promise<Quadro> | null = null, ultimoBom: Quadro | null = null
  const lerQuadro = (): Promise<Quadro> => emVoo ??= montar().then(encolheQuadro).then((q) => { if (q.ok) ultimoBom = q; return q }).finally(() => { emVoo = null })
  const antigo = (): Quadro => ({ ...ultimoBom!, aviso: t(localeAtual()).quadroAntigo, conferido: false })
  const comPrazo = async (): Promise<Quadro> => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const prazo = new Promise<'prazo'>((ok) => { timer = setTimeout(() => ok('prazo'), TEMPOS.quadroPrazo) })
    const cat = t(localeAtual())
    try {
      const r = await Promise.race([lerQuadro(), prazo])
      if (r === 'prazo') {
        lerQuadro().catch(() => {})
        orca.log('quadro: leitura lenta, usando a ultima')
        return ultimoBom ? antigo() : { ok: false, lendo: true, pc: '', membros: [] }
      }
      if (r.ok || !ultimoBom) return r
      orca.log('quadro: leitura sem sucesso, usando a ultima')
      return antigo()
    } catch (e) {
      orca.log(`quadro: falhou (${String((e as { code?: unknown })?.code ?? 'erro').slice(0, 40)})`)
      return ultimoBom ? antigo() : { ok: false, erro: cat.quadroErro, pc: '', membros: [] }
    } finally { clearTimeout(timer) }
  }
  const completo = async (): Promise<Quadro> => { await pronto; void lerAgentes(); await bots(); return comPrazo() }
  const forcado = async (): Promise<Quadro> => { await pronto; limpaCache(); await Promise.all([bots(true), lerAgentes(true)]); return comPrazo() }
  trata('equipe.quadro', completo)
  trata('equipe.atualizar', forcado)
  trata('equipe.conversa', async (alvo) => { await bots(); return conversa(alvo, await quadro(base, dep.casa)) })
  trata('equipe.abrirAgente', async ({ id }) => {
    const a = agentes?.find((x) => x.id === id)
    const rastro = { passos: [`via=equipe.abrirAgente id=${String(id).slice(0, 8)} lista=${agentes ? agentes.length : 'indisponivel'} achou=${a ? 'sim' : 'nao'}`], log: (m: string) => orca.log(m) }
    if (!a) { try { rastro.log(`clique: ${rastro.passos.join(' ')} ramo=nao-abriu`) } catch { /* log only */ } return { aberto: null, motivo: t(localeAtual()).agenteNaoAtivo } }
    return abreChat(orca, a, rastro)
  })
  const ladoFoto = (l: unknown) => typeof l === 'string' && /^[a-z0-9-]{1,40}$/.test(l) ? l : undefined
  trata('equipe.foto', async ({ id, lado }) => fotoInfo(id, dep.casa, base, undefined, ladoFoto(lado)))
  trata('equipe.foto.parte', async ({ id, i, lado }) => (await fotoPedaco(id, i, dep.casa, base, undefined, ladoFoto(lado))) ?? { b64: '', bytes: 0 })

  // IDE locale synchronization from panel (`window.orca.locale`) -> worker + persistent storage.
  trata('equipe.idioma', async (x?: { locale?: string }): Promise<{ locale: Locale }> => {
    const tag = normalizaTagLocale(x?.locale)
    if (tag) {
      definirIdeLocale(tag)
      await orca.host.call('storage.set', { key: 'ideLocale', value: tag }).catch(() => {})
      // Recompute in-memory defaults (user name, single-side label, default group) on first boot without config on disk.
      if (!configExiste && dinamico) definirConfig({})
    }
    const efetivo = localeAtual()
    if (dinamico) {
      try {
        const b = barra(await montar(), efetivo)
        await orca.host.call('statusBar.update', { id: 'status', ...b })
      } catch { /* statusBar may not be mounted in isolated tests */ }
    }
    return { locale: efetivo }
  })

  // Setup & configuration endpoints.
  trata('equipe.estado', async () => { const e = await estadoGeral(configExiste); return erroConfig && !e.aviso ? { ...e, aviso: erroConfig } : e })
  trata('equipe.config.gravar', async ({ config }) => {
    const err = erroDaConfig(config)
    if (err) return { ok: false, erro: err }
    const c = limpaConfig(config)
    try { await gravarConfig(c) } catch (e) { return { ok: false, erro: e instanceof ConfigIlegivel ? e.message : traduzErroDeDisco(e) ?? T.configNaoGravou } }
    definirConfig(c); configExiste = true; erroConfig = ''
    if (dinamico) base = c.baseDir
    limpaCache(); botsAte = 0
    return { ok: true, estado: await estadoGeral(true) }
  })
  const setup = criaSetup({ lerOrca, atualizaBots: (f) => bots(f), log: (m) => orca.log(m), aoGravar: (b) => { configExiste = true; erroConfig = ''; if (dinamico) base = b; limpaCache(); botsAte = 0 } })
  trata('equipe.setup.preset', (x) => setup.preset(x))
  trata('equipe.setup.plano', (x) => setup.plano(x))
  trata('equipe.setup.aplicar', (x) => setup.aplicar(x))
  trata('equipe.setup.bots', (x) => setup.bots(x))
  trata('equipe.setup.previa', (x) => setup.previa(x))
  trata('equipe.setup.completar', (x) => setup.completar(x))
  trata('equipe.setup.desfazer', (x) => setup.desfazer(x))
  trata('equipe.setup.regras', (x) => setup.regras(x))
  trata('equipe.setup.desfazerSkills', () => setup.desfazerSkills())
  trata('equipe.skills.previaRemover', () => setup.previaRemoverSkills())
  trata('equipe.manutencao.estado', () => setup.manutencaoEstado())
  trata('equipe.manutencao.plano', async () => { const r = await setup.manutencaoPlano(); return r })
  trata('equipe.manutencao.aplicar', async (x) => { const r = await setup.manutencaoAplicar(x); if (r.ok) { limpaCache() } return r })
  trata('equipe.manutencao.desfazer', () => setup.manutencaoDesfazer())
  trata('equipe.bot.lado', async (x?: { id?: unknown; lado?: unknown }) => {
    await bots()
    const r = await mudarLadoDoBot(x ?? {})
    if (r.ok) { configExiste = true; limpaCache(); botsAte = 0 }
    return r
  })
  trata('equipe.skill.instalar', (x?: { caminho?: unknown }) => instalarSkill(x?.caminho, localeAtual()))
  trata('equipe.pasta.validar', ({ caminho }) => validarPasta(caminho))
  trata('equipe.pasta.preparar', async (x?: { caminho?: string; lados?: { id: string; nome: string }[] }) => {
    try {
      if (typeof x?.caminho === 'string') {
        const erroLados = Array.isArray(x.lados) ? erroDaConfig({ lados: x.lados }) : T.ladoNomeVazio
        if (erroLados) return { ok: false, erro: erroLados }
        return { ok: true, criados: await prepararBase({ caminho: x.caminho, lados: x.lados!.map((l) => ({ id: l.id, nome: l.nome.trim() })) }) }
      }
      return { ok: true, criados: await prepararBase() }
    } catch (e) { return { ok: false, erro: e instanceof Error ? e.message : T.configNaoGravou } }
  })
  trata('equipe.bots.listar', async (): Promise<{ ok: boolean; erro?: string; bots: BotInfo[] }> => {
    await bots(true)
    if (erroBots || !botsForamCarregados()) return { ok: false, erro: T.orcaNaoRespondeu, bots: [] }
    const ids = Object.keys(BOTS)
    return { ok: true, bots: ids.map((id) => ({ id, nome: NOME_BOT[id], agente: AGENTE_BOT[id] ?? '', funcao: FUNCAO_BOT[id] ?? '', lado: BOTS[id] })) }
  })
  trata('equipe.agentes.testar', async () => {
    try {
      const a = await lerListaAgentes()
      return { ok: true, total: a.length, trabalhando: a.filter((x) => x.trabalhando).length, esperando: a.filter((x) => x.espera).length }
    } catch { return { ok: false, erro: T.orcaNaoRespondeu, total: 0, trabalhando: 0, esperando: 0 } }
  })

  if (dinamico && dep.vigia !== false) para = vigia(orca, completo, TEMPOS.vigia, () => configAtual().recursos.notificacoes)
}

export function deactivate(): void { para() }
