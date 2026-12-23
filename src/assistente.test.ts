// Tests for zero-state UI, opt-in configuration assistant, Orca-only mode, and EN/PT-BR i18n.
// Everything runs in temporary directories with mocked Orca CLI deps; nothing touches user config or folders.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as worker from './worker'
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { BOTS, resetarBotsCarregados } from './bots'
import { definirConfig, lerConfigDoDisco } from './config'
import { definirIdeLocale } from './i18n'
import { mkTestDir } from './test-tmp'
import { visiveis, slugDoLado } from '../panel/assistente.js'
import { DIC, getLocale, resolveLocale, setLocale } from '../panel/textos.js'

const LISTA = { result: { bots: [
  { name: 'Ana Bot', agent: 'kiro', specialty: 'Orquestrador do PESSOAL: cuida das coisas de casa' },
  { name: 'Beto Bot', agent: 'claude', specialty: 'Revisor do TRABALHO da equipe' },
  { name: 'Cris Bot', agent: 'kiro', specialty: 'Faz de tudo um pouco' }] } }
const LISTA_VAZIA = { result: { bots: [] } }
const LADOS = [{ id: 'pessoal', nome: 'Pessoal', emoji: '🏠' }, { id: 'trabalho', nome: 'Trabalho', emoji: '💼' }]
const existe = (p: string) => stat(p).then(() => true, () => false)

async function ambiente(deps: Partial<worker.Deps> = {}, ideLocale = 'pt-BR') {
  const raiz = await mkTestDir('equipe-as-')
  delete process.env.TEAM_PANEL_CONFIG_DIR
  process.env.EQUIPE_CONFIG_DIR = join(raiz, 'cfg')
  definirIdeLocale(ideLocale)
  definirConfig({})
  resetarBotsCarregados()
  for (const k of Object.keys(BOTS)) delete BOTS[k]
  const sobe = () => mountWorker({
    default: (orca: Parameters<typeof worker.default>[0]) => worker.iniciar(orca, undefined, {
      orcaJson: async () => LISTA, listaAgentes: async () => [], vigia: false, casa: join(raiz, 'bots'), ...deps
    }),
    deactivate: worker.deactivate
  }, { host: mockHost({}) })
  return { raiz, cfg: join(raiz, 'cfg'), base: join(raiz, 'equipe nova'), w: await sobe(), sobe }
}
const config = (extra: Record<string, unknown> = {}) => ({
  idioma: 'pt-BR', usuario: 'Ana', baseDir: '',
  lados: LADOS.map((l) => ({ ...l, pistas: [l.id.toUpperCase()] })),
  bots: {}, recursos: { diario: true, alarme: true, notificacoes: true },
  assistente: { passo: 0, concluido: false }, ...extra
})

test('primeiro uso: estado, validação da pasta e gravação da configuração fora da pasta do plugin', async () => {
  const { raiz, cfg, base, w } = await ambiente()
  try {
    const e0 = await w.request('equipe.estado')
    assert.deepEqual([e0.configurado, e0.soOrca, e0.config.lados.map((l: { id: string }) => l.id)], [false, true, ['geral']], 'sem configuração: só Orca e um lado só')
    const arquivo = join(raiz, 'arquivo.txt'); await writeFile(arquivo, 'x')
    await mkdir(join(raiz, 'ja', 'pessoal'), { recursive: true }); await writeFile(join(raiz, 'ja', 'pessoal', 'equipe.md'), '# Equipe')
    const v = async (caminho: string) => (await w.request('equipe.pasta.validar', { caminho }))
    for (const ruim of ['', 'pasta/relativa', 'C:/', 'C:/Windows/Equipe', arquivo, join(raiz, 'a\u0001b')]) assert.equal((await v(ruim)).ok, false, JSON.stringify(ruim))
    assert.match((await v(arquivo)).motivo, /não é uma pasta/)
    assert.deepEqual([(await v(base)).estado, (await v(join(raiz, 'ja'))).estado], ['nova', 'existente'])
    assert.deepEqual((await v(join(raiz, 'ja'))).ladosEncontrados, ['pessoal'], 'reconhece uma equipe já montada')
    const recusas = [{ lados: [{ id: 'Sem Lado', nome: 'x' }] }, { lados: [{ id: 'sem', nome: 'x' }] }, { lados: [{ id: 'a', nome: 'x' }, { id: 'a', nome: 'y' }] }, { lados: [{ id: 'a', nome: '' }] }, { lados: [] }, { baseDir: 'relativa/pasta' }, { lados: Array.from({ length: 9 }, (_, i) => ({ id: 'l' + i, nome: 'L' + i })) }]
    for (const r of recusas) { const x = await w.request('equipe.config.gravar', { config: config(r) }); assert.equal(x.ok, false, JSON.stringify(r).slice(0, 50)); assert.ok(x.erro, 'diz o motivo') }
    assert.equal(await existe(cfg), false, 'recusado não grava nada')
    const g = await w.request('equipe.config.gravar', { config: config({ baseDir: base, bots: { 'ana-bot': 'pessoal' }, assistente: { passo: 2, concluido: false } }) })
    assert.equal(g.ok, true); assert.deepEqual([g.estado.configurado, g.estado.passo, g.estado.soOrca], [false, 2, false])
    const disco = await lerConfigDoDisco(cfg)
    assert.deepEqual([disco.existe, disco.config.baseDir, disco.config.lados.map((l) => l.id), { ...disco.config.bots }], [true, base, ['pessoal', 'trabalho'], { 'ana-bot': 'pessoal' }])
    assert.ok(!(await readdir(cfg)).some((n) => n.endsWith('.tmp')), 'sem sobras')
    const p1 = await w.request('equipe.pasta.preparar'); assert.equal(p1.ok, true)
    for (const l of ['pessoal', 'trabalho']) for (const f of ['equipe.md', 'personas', 'memoria', 'diario']) assert.ok(await existe(join(base, l, f)), l + '/' + f)
    assert.ok((await readFile(join(base, 'trabalho', 'equipe.md'), 'utf8')).includes('| Quem | Chame quando |'))
    await writeFile(join(base, 'pessoal', 'equipe.md'), '# meu texto\n')
    const p2 = await w.request('equipe.pasta.preparar'); assert.deepEqual([p2.ok, p2.criados], [true, []])
    assert.equal(await readFile(join(base, 'pessoal', 'equipe.md'), 'utf8'), '# meu texto\n', 'o que já existia fica como está')
    const fim = await w.request('equipe.config.gravar', { config: config({ baseDir: base, assistente: { passo: 7, concluido: true } }) })
    assert.equal(fim.estado.configurado, true)
  } finally { await w.deactivate(); await rm(raiz, { recursive: true, force: true }) }
})

test('configuração sobrevive: um worker novo lê o arquivo; pasta que sumiu avisa e o painel segue só com o Orca', async () => {
  const { raiz, base, w, sobe } = await ambiente()
  try {
    await w.request('equipe.config.gravar', { config: config({ baseDir: base, assistente: { passo: 7, concluido: true } }) })
    await w.request('equipe.pasta.preparar')
    await w.deactivate()
    const w2 = await sobe()
    const e = await w2.request('equipe.estado')
    assert.deepEqual([e.configurado, e.config.baseDir, e.config.usuario], [true, base, 'Ana'])
    assert.equal((await w2.request('equipe.quadro')).ok, true)
    await rm(base, { recursive: true })
    const sumiu = await w2.request('equipe.estado')
    assert.equal(sumiu.configurado, false); assert.ok(sumiu.aviso?.includes('não responde'), sumiu.aviso)
    const q = await w2.request('equipe.quadro')
    assert.deepEqual([q.ok, q.aviso?.includes('última leitura')], [true, true], 'pasta configurada que sumiu depois de uma leitura boa: mostra a última leitura com aviso'); assert.ok(!(await existe(base)), 'nada é criado no lugar')
    await w2.deactivate()
  } finally { await rm(raiz, { recursive: true, force: true }) }
})

test('modo só Orca: sem pasta base mostra os bots, edita bot, não cria especialista e não escreve fora da pasta de configuração', async () => {
  const agentes = [{ id: 'x1', titulo: 'Ana Bot', agente: 'kiro', espaco: '', trabalhando: true }]
  const { raiz, cfg, w } = await ambiente({ listaAgentes: async () => agentes })
  const antes = (await readdir(process.cwd())).sort()
  try {
    assert.equal((await w.request('equipe.config.gravar', { config: config({ assistente: { passo: 7, concluido: true } }) })).ok, true)
    const q = await w.request('equipe.quadro')
    assert.equal(q.ok, true); assert.equal(q.soOrca, true)
    const porId = Object.fromEntries(q.membros.map((m: { id: string; lado: string; bot: boolean }) => [m.id, [m.lado, m.bot]]))
    assert.deepEqual(porId, { 'ana-bot': ['pessoal', true], 'beto-bot': ['trabalho', true], 'cris-bot': ['sem', true] }, 'lado pela pista do Orca; sem pista: sem lado')
    assert.deepEqual(q.grupos, { pessoal: [], trabalho: [] }); assert.deepEqual(q.lados.map((l: { id: string }) => l.id), ['pessoal', 'trabalho'])
    assert.deepEqual(q.semRegistro, [], 'sem diário não há alarme de "sem registro"')
    assert.equal(q.membros.find((m: { id: string }) => m.id === 'ana-bot').vivo, 'trabalhando', 'status ao vivo funciona sem pasta')
    assert.equal(q.membros.find((m: { id: string }) => m.id === 'ana-bot').funcao, 'Orquestrador')
    assert.deepEqual(await w.request('equipe.editar', { lado: 'pessoal', id: 'ana-bot', nome: 'Ana 2', emoji: '🌳' }), { ok: true })
    assert.equal((await w.request('equipe.quadro')).membros.find((m: { id: string }) => m.id === 'ana-bot').nome, 'Ana 2')
    assert.ok(await existe(join(cfg, 'painel.json')))
    const c = await w.request('equipe.criar', { lado: 'pessoal', nome: 'Dani', funcao: 'x', contexto: 'y' })
    assert.equal(c.ok, false); assert.match(c.erro, /pasta de equipe/)
    const e = await w.request('equipe.editar', { lado: 'pessoal', id: 'dani', funcao: 'x' }); assert.equal(e.ok, false)
    assert.deepEqual((await readdir(process.cwd())).sort(), antes, 'nada foi criado na pasta de trabalho')
    const l = await w.request('equipe.bots.listar')
    assert.deepEqual(l.bots.map((b: { id: string; lado: string }) => [b.id, b.lado]), [['ana-bot', 'pessoal'], ['beto-bot', 'trabalho'], ['cris-bot', 'sem']])
    const t = await w.request('equipe.agentes.testar'); assert.deepEqual([t.ok, t.total, t.trabalhando], [true, 1, 1])
  } finally { await w.deactivate(); await rm(raiz, { recursive: true, force: true }) }
})

test('Orca não responde: o assistente diz o que fazer e o painel não quebra', async () => {
  const { raiz, w } = await ambiente({ orcaJson: async () => { throw new Error('orca fora do ar') }, listaAgentes: async () => { throw new Error('orca fora do ar') } })
  try {
    const l = await w.request('equipe.bots.listar'); assert.equal(l.ok, false); assert.match(l.erro, /orca bot list/)
    const t = await w.request('equipe.agentes.testar'); assert.equal(t.ok, false); assert.match(t.erro, /Orca/)
    const q = await w.request('equipe.quadro'); assert.equal(q.ok, true); assert.deepEqual(q.membros, [])
  } finally { await w.deactivate(); await rm(raiz, { recursive: true, force: true }) }
})

test('modos misturados: especialista criado pelo assistente aparece no lado escolhido', async () => {
  const { raiz, base, w } = await ambiente()
  try {
    await w.request('equipe.config.gravar', { config: config({ baseDir: base }) })
    await w.request('equipe.pasta.preparar')
    const r = await w.request('equipe.criar', { lado: 'trabalho', nome: 'Dani Revisora', funcao: 'Revisar código', contexto: 'Leia o diff com calma.' })
    assert.deepEqual([r.ok, r.id], [true, 'dani-revisora'], r.erro)
    assert.ok(await existe(join(base, 'trabalho', 'personas', 'dani-revisora.md')))
    const persona = await readFile(join(base, 'trabalho', 'personas', 'dani-revisora.md'), 'utf8')
    assert.ok(persona.includes('Lado: Trabalho') && !/[A-Za-z]:[\\/]/.test(persona), 'persona neutra')
    const q = await w.request('equipe.quadro')
    const m = q.membros.find((x: { id: string }) => x.id === 'dani-revisora')
    assert.deepEqual([m.lado, m.grupo, m.funcao, m.semLinha], ['trabalho', 'Geral', 'Revisar código', undefined])
    assert.deepEqual(q.grupos.trabalho, ['Geral'])
    assert.ok((await readFile(join(base, 'trabalho', 'equipe.md'), 'utf8')).includes('**Emojis dos títulos:** 👤 Dani Revisora.'), 'lista de emojis nasce sem " · " solto')
    const WEBP = 'data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v02aAA='
    assert.equal((await w.request('equipe.editar', { lado: 'trabalho', id: 'dani-revisora', imagem: WEBP })).ok, true)
    assert.ok((await w.request('equipe.foto', { id: 'dani-revisora' })).dados.startsWith('data:image/webp;base64,'))
    assert.equal((await w.request('equipe.editar', { lado: 'trabalho', id: 'dani-revisora', imagem: 'data:image/png;base64,PHN2Zz4=' })).ok, false, 'imagem falsa recusada')
  } finally { await w.deactivate(); await rm(raiz, { recursive: true, force: true }) }
})

// ---- Helpers for simulated DOM tests against the real worker ----
function elemento(): any {
  const e: any = { dataset: {}, hidden: false, disabled: false, textContent: '', innerHTML: '', value: '', placeholder: '', title: '', attrs: {}, filhos: {}, handlers: {}, open: false, style: {} }
  e.addEventListener = (t: string, f: unknown) => { (e.handlers[t] ??= []).push(f) }
  e.querySelector = (sel: string) => (e.filhos[sel] ??= elemento())
  e.showModal = () => { e.open = true }; e.close = () => { e.open = false }
  e.setAttribute = (k: string, v: string) => { e.attrs[k] = v }
  Object.assign(e, { contains: () => false, querySelectorAll: () => [], insertAdjacentHTML: () => {}, focus: () => {}, hasAttribute: () => false, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) })
  return e
}
const botao = (dataset: Record<string, string>) => ({ closest: (s: string) => s === 'button' ? { dataset } : null, dataset })

let panelRun = 0
async function montaPainel(w: any, ideLocale: string, overrides?: Record<string, (a?: unknown) => unknown>) {
  const guardado: Record<string, unknown> = {}, nomes = ['document', 'window', 'localStorage', 'ResizeObserver', 'CSS', 'Element', 'addEventListener', 'setInterval', 'scrollTo', 'innerHeight', 'innerWidth', 'scrollY']
  for (const n of nomes) guardado[n] = (globalThis as any)[n]
  const vista = elemento(), filtro = elemento(), janelaAs = elemento(), resumo = elemento(), recado = elemento(), menu = elemento()
  menu.hidden = true; menu.offsetWidth = 180; menu.offsetHeight = 100
  const outros: Record<string, any> = { vista, 'filtro-lados': filtro, assistente: janelaAs, resumo, recado, menu }
  const docEl = { lang: 'en' }
  const docHandlers: Record<string, ((e: any) => unknown)[]> = {}
  const estaticos = {
    t: [{ dataset: { t: 'fluxo' }, textContent: '' }, { dataset: { t: 'retratos' }, textContent: '' }, { dataset: { t: 'atualizar' }, textContent: '' }, { dataset: { t: 'configurar' }, textContent: '' }],
    title: [{ dataset: { tTitle: 'dicaAtualizar' }, title: '' }, { dataset: { tTitle: 'dicaConfigurar' }, title: '' }],
    aria: [{ dataset: { tAria: 'visao' }, attrs: {} as Record<string, string>, setAttribute(k: string, v: string) { this.attrs[k] = v } }],
    placeholder: [{ dataset: { tPlaceholder: 'cadContextoPh' }, placeholder: '' }]
  }
  const g = globalThis as any
  g.document = {
    documentElement: docEl,
    title: '',
    getElementById: (id: string) => outros[id] ??= elemento(),
    addEventListener: (ev: string, fn: (e: any) => unknown) => { (docHandlers[ev] ??= []).push(fn) },
    querySelectorAll: (sel: string) => sel === '[data-t]' ? estaticos.t : sel === '[data-t-title]' ? estaticos.title : sel === '[data-t-aria]' ? estaticos.aria : sel === '[data-t-placeholder]' ? estaticos.placeholder : [],
    querySelector: () => elemento(),
    createElement: () => elemento(),
    body: { scrollHeight: 1000 },
    hidden: false
  }
  g.window = { orca: { locale: ideLocale, plugin: { request: (n: string, a?: unknown) => overrides && Object.hasOwn(overrides, n) ? overrides[n](a) : w.request(n, a) } } }
  g.localStorage = { getItem: () => null, setItem: () => {} }
  g.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} }
  g.CSS = { escape: (s: string) => s }; g.Element = class {}; g.addEventListener = () => {}; g.setInterval = () => 0; g.scrollTo = () => {}; g.innerHeight = 800; g.innerWidth = 1024; g.scrollY = 0
  await import(`../panel/equipe.js?run=${++panelRun}`)
  return {
    vista, filtro, janelaAs, resumo, recado, menu, docEl, estaticos, docHandlers,
    desmonta: () => { for (const n of nomes) g[n] = guardado[n] }
  }
}

test('opt-in Configure: defaults to Orca-only + Single preset, advancing never prepares folder, cancel writes nothing', async () => {
  const { raiz, cfg, base, w } = await ambiente({}, 'pt-BR')
  const janela = elemento(), antigo = (globalThis as any).document
  ;(globalThis as any).document = { getElementById: (id: string) => id === 'assistente' ? janela : null }
  setLocale('pt-BR')
  try {
    const { assistente } = await import('../panel/assistente.js')
    const api = { plugin: { request: (n: string, a?: unknown) => (w as any).request(n, a) } }
    let fechou = 0, mudouIdioma: string[] = []
    const as = assistente(api, async () => { fechou++ }, (loc: string) => { mudouIdioma.push(loc) })
    const corpo = janela.querySelector('#as-corpo'), continuar = janela.querySelector('#as-continuar')
    const cancelar = janela.querySelector('#as-cancelar'), voltar = janela.querySelector('#as-voltar')
    const passo = () => janela.querySelector('#as-passo').textContent
    const digita = (d: Record<string, string>, value: string) => corpo.handlers.input[0]({ target: { dataset: d, value, closest: () => ({ dataset: { i: d.i ?? '0' }, querySelector: () => ({ value: '' }) }) } })
    const muda = (target: any) => corpo.handlers.change[0]({ target })

    as.abre(await w.request('equipe.estado'))
    assert.equal(janela.open, true)
    assert.equal(passo(), 'Passo 1 de 6', 'modo padrão sem config prévia é só Orca (6 passos)')
    assert.equal(voltar.hidden, true)
    assert.ok(corpo.innerHTML.includes('value="orca" checked'), 'radio padrão é orca')

    // Preview language switch to English then switch mode to pasta and walk all the way to especialista
    muda({ dataset: { campo: 'idioma' }, value: 'en' })
    assert.equal(getLocale(), 'en')
    assert.equal(passo(), 'Step 1 of 6')
    assert.deepEqual(mudouIdioma, ['en'])

    muda({ name: 'modo', dataset: {}, value: 'pasta' })
    assert.equal(passo(), 'Step 1 of 8')
    await continuar.onclick()
    assert.equal(passo(), 'Step 2 of 8')
    digita({ campo: 'baseDir' }, base)
    await continuar.onclick()
    assert.equal(passo(), 'Step 3 of 8')
    assert.ok(corpo.innerHTML.includes('data-preset="unico" aria-pressed="true"'), 'default sides preset is Single (General)')
    await continuar.onclick()
    assert.equal(passo(), 'Step 4 of 8')
    await continuar.onclick()
    assert.equal(passo(), 'Step 5 of 8', 'reached specialist step')

    // Critical opt-in guarantee: advancing to specialist step MUST NOT prepare folder or write config!
    assert.equal(await existe(base), false, 'advancing to specialist step never creates team folder')
    assert.equal(await existe(cfg), false, 'advancing steps never writes config before explicit action')

    // Cancel closes dialog without writing anything AND reverts previewed language!
    cancelar.onclick()
    assert.equal(janela.open, false)
    assert.equal(fechou, 0)
    assert.equal(getLocale(), 'pt-BR', 'canceling reverts unsaved language preview')
    assert.equal(await existe(base), false, 'cancel leaves team folder untouched')
    assert.equal(await existe(cfg), false, 'cancel leaves config folder untouched')
  } finally {
    (globalThis as any).document = antigo
    setLocale('pt-BR')
    await w.deactivate(); await rm(raiz, { recursive: true, force: true })
  }
})

test('opt-in Configure: full flow with team folder, Personal & Work preset, explicit Create specialist, and Finish', async () => {
  const { raiz, base, w } = await ambiente({}, 'pt-BR')
  const janela = elemento(), antigo = (globalThis as any).document
  ;(globalThis as any).document = { getElementById: (id: string) => id === 'assistente' ? janela : null }
  setLocale('pt-BR')
  try {
    const { assistente } = await import('../panel/assistente.js')
    const api = { plugin: { request: (n: string, a?: unknown) => (w as any).request(n, a) } }
    let fechou = 0
    const as = assistente(api, async () => { fechou++ })
    const corpo = janela.querySelector('#as-corpo'), continuar = janela.querySelector('#as-continuar'), voltar = janela.querySelector('#as-voltar')
    const passo = () => janela.querySelector('#as-passo').textContent, erro = () => janela.querySelector('#as-erro').textContent
    const clica = (d: Record<string, string>) => corpo.handlers.click[0]({ target: botao(d) })
    const digita = (d: Record<string, string>, value: string) => corpo.handlers.input[0]({ target: { dataset: d, value, closest: () => ({ dataset: { i: d.i ?? '0' }, querySelector: () => ({ value: '' }) }) } })
    const muda = (target: any) => corpo.handlers.change[0]({ target })
    const anda = async () => { await continuar.onclick() }

    as.abre(await w.request('equipe.estado'))
    assert.equal(passo(), 'Passo 1 de 6')
    digita({ campo: 'usuario' }, 'Ana')
    muda({ name: 'modo', dataset: {}, value: 'pasta' })
    assert.equal(passo(), 'Passo 1 de 8')
    await anda()
    assert.equal(passo(), 'Passo 2 de 8'); assert.ok(corpo.innerHTML.includes('Onde guardar a equipe?'), erro())
    digita({ campo: 'baseDir' }, 'pasta/relativa'); await anda()
    assert.equal(passo(), 'Passo 2 de 8'); assert.ok(erro().includes('caminho completo'), erro())
    digita({ campo: 'baseDir' }, base); await anda()
    assert.equal(passo(), 'Passo 3 de 8')
    // Default is Single (Geral); user explicitly clicks Personal & Work preset
    assert.ok(corpo.innerHTML.includes('data-preset="unico" aria-pressed="true"'))
    await clica({ preset: 'exemplo' })
    assert.ok(corpo.innerHTML.includes('Pessoal') && corpo.innerHTML.includes('Trabalho'))
    digita({ ladoCampo: 'nome', i: '1' }, 'Clientes')
    await anda()
    assert.equal(passo(), 'Passo 4 de 8'); assert.ok(corpo.innerHTML.includes('Ana Bot') && corpo.innerHTML.includes('Cris Bot'))
    muda({ dataset: { bot: 'cris-bot' }, value: 'trabalho' })
    await anda()
    assert.equal(passo(), 'Passo 5 de 8')
    assert.equal(await existe(join(base, 'pessoal', 'equipe.md')), false, 'pasta só é preparada no clique explícito em Criar especialista ou Concluir')
    // Explicit Create specialist prepares folder and creates persona
    corpo.filhos['[data-esp=nome]'] = { value: 'Dani Revisora' }
    corpo.filhos['[data-esp=funcao]'] = { value: 'Revisar código' }
    corpo.filhos['[data-esp=contexto]'] = { value: 'Leia com calma.' }
    corpo.filhos['[data-esp=lado]'] = { value: 'pessoal' }
    await clica({ acao: 'criarEsp' })
    assert.ok(await existe(join(base, 'pessoal', 'equipe.md')) && await existe(join(base, 'trabalho', 'equipe.md')), 'pasta preparada ao criar especialista')
    assert.ok(await existe(join(base, 'pessoal', 'personas', 'dani-revisora.md')), erro())
    await anda(); assert.equal(passo(), 'Passo 6 de 8')
    await anda(); assert.equal(passo(), 'Passo 7 de 8')
    await clica({ acao: 'testar' }); assert.ok(corpo.innerHTML.includes('Encontrei 0 agentes'))
    muda({ dataset: { recurso: 'notificacoes' }, checked: false })
    await anda(); assert.equal(passo(), 'Passo 8 de 8'); assert.equal(continuar.textContent, 'Salvar e abrir o painel')
    voltar.onclick(); assert.equal(passo(), 'Passo 7 de 8'); await anda()
    await anda()
    assert.deepEqual([janela.open, fechou], [false, 1])
    const e = await w.request('equipe.estado')
    assert.deepEqual(
      [e.configurado, e.config.baseDir, e.config.usuario, e.config.lados.map((l: { id: string; nome: string }) => `${l.id}:${l.nome}`), e.config.recursos.notificacoes, e.config.bots['cris-bot']],
      [true, base, 'Ana', ['pessoal:Pessoal', 'trabalho:Clientes'], false, 'trabalho']
    )
    as.abre(e); assert.equal(passo(), 'Passo 1 de 8'); assert.equal(voltar.hidden, true)
  } finally {
    (globalThis as any).document = antigo
    await w.deactivate(); await rm(raiz, { recursive: true, force: true })
  }
})

test('assistente: telas do modo só Orca e identificador de lado a partir do nome', () => {
  assert.deepEqual(visiveis('orca'), ['boasVindas', 'lados', 'bots', 'retratos', 'status', 'fim'])
  assert.equal(visiveis('pasta').length, 8)
  assert.deepEqual(['Clientes & Cia', 'Ação Rápida', '  Trabalho  ', ''].map(slugDoLado), ['clientes-cia', 'acao-rapida', 'trabalho', ''])
})

test('zero-state UI (1 lado padrão + bots): não abre assistente, oculta filtro e título redundante, nada gravado', async () => {
  const { raiz, cfg, w } = await ambiente({}, 'en-US')
  const dom = await montaPainel(w, 'en-US')
  try {
    assert.equal(dom.janelaAs.open, false, 'assistente NÃO abre sozinho no primeiro uso')
    assert.equal(await existe(cfg), false, 'zero-state não grava configuração')
    assert.equal(dom.docEl.lang, 'en')
    assert.equal(dom.filtro.hidden, true, 'com 1 lado padrão, filtro de lados fica oculto')
    assert.equal(dom.filtro.innerHTML, '')
    const html: string = dom.vista.innerHTML
    assert.ok(!html.includes('com-titulo') && !html.includes('grupo-titulo'), 'sem caixa/título de grupo redundante com 1 lado padrão')
    assert.ok(html.includes('Ana Bot') && html.includes('Beto Bot') && html.includes('Cris Bot'), 'mostra os bots reais imediatamente')
    assert.ok(html.includes('<b>You</b>'), 'nó do usuário localizado em EN')
  } finally {
    dom.desmonta(); setLocale('pt-BR')
    await w.deactivate(); await rm(raiz, { recursive: true, force: true })
  }
})

test('zero-state UI (0 bots): exibe estado vazio amigável em EN e PT-BR com Atualizar e Configurar, sem abrir assistente', async () => {
  // EN
  {
    const { raiz, cfg, w } = await ambiente({ orcaJson: async () => LISTA_VAZIA }, 'en-US')
    const dom = await montaPainel(w, 'en-US')
    try {
      assert.equal(dom.janelaAs.open, false)
      assert.equal(await existe(cfg), false)
      assert.equal(dom.docEl.lang, 'en')
      const html: string = dom.vista.innerHTML
      assert.ok(html.includes('class="vazio"'), 'estado vazio visível com 0 bots')
      assert.ok(html.includes('No Orca bots found yet') && html.includes('data-atualizar') && html.includes('data-configurar'))
      assert.ok(html.includes('>Refresh<') && html.includes('>Configure<'))
    } finally {
      dom.desmonta(); await w.deactivate(); await rm(raiz, { recursive: true, force: true })
    }
  }
  // PT-BR
  {
    const { raiz, cfg, w } = await ambiente({ orcaJson: async () => LISTA_VAZIA }, 'pt-BR')
    const dom = await montaPainel(w, 'pt-BR')
    try {
      assert.equal(dom.janelaAs.open, false)
      assert.equal(await existe(cfg), false)
      assert.equal(dom.docEl.lang, 'pt-BR')
      const html: string = dom.vista.innerHTML
      assert.ok(html.includes('class="vazio"'))
      assert.ok(html.includes('Nenhum bot encontrado no Orca') && html.includes('>Atualizar<') && html.includes('>Configurar<'))
    } finally {
      dom.desmonta(); setLocale('pt-BR'); await w.deactivate(); await rm(raiz, { recursive: true, force: true })
    }
  }
})

test('painel com múltiplos lados em PT-BR: filtros por lado, grupos com caixa e sem abertura automática do assistente', async () => {
  const { raiz, w } = await ambiente({}, 'pt-BR')
  await w.request('equipe.config.gravar', { config: config({ assistente: { passo: 0, concluido: false } }) })
  const dom = await montaPainel(w, 'pt-BR')
  try {
    const html: string = dom.vista.innerHTML
    assert.equal(dom.janelaAs.open, false, 'assistente não abre sozinho nem com config incompleta')
    assert.equal(dom.filtro.hidden, false)
    assert.ok(dom.filtro.innerHTML.includes('data-lado="trabalho"') && dom.filtro.innerHTML.includes('data-lado="tudo"') && dom.filtro.innerHTML.includes('>Pessoal<'))
    assert.ok(html.includes('class="grupo-fluxo com-titulo"') && html.includes('>Pessoal</h3>') && html.includes('>Trabalho</h3>') && html.includes('>Sem lado</h3>'))
    assert.ok(html.includes('Ana Bot') && html.includes('Beto Bot') && html.includes('Cris Bot') && html.includes('>BOT</i>'))
    assert.ok(html.includes('<b>Ana</b>'))
    assert.ok(!/img\/|\.png|\.webp/.test(html.replace(/data:image[^"]+/g, '')))
  } finally {
    dom.desmonta(); setLocale('pt-BR')
    await w.deactivate(); await rm(raiz, { recursive: true, force: true })
  }
})

test('i18n EN complete DOM sweep & dictionary parity: zero residual PT-BR strings in EN mode and clean panel markup', async () => {
  // 1. Dictionary key parity between en and pt-BR
  assert.deepEqual(Object.keys(DIC.en).sort(), Object.keys(DIC['pt-BR']).sort(), 'top-level i18n keys match')
  assert.deepEqual(Object.keys(DIC.en.as).sort(), Object.keys(DIC['pt-BR'].as).sort(), 'assistant i18n keys match')
  assert.deepEqual([resolveLocale('en-US'), resolveLocale('de-DE'), resolveLocale('pt-BR'), resolveLocale('pt_PT')], ['en', 'en', 'pt-BR', 'pt-BR'])

  // 2. Neutral panel markup & no Windows-only shortcut or inline HTML event handlers
  for (const f of ['index.html', 'textos.js', 'equipe.js', 'assistente.js', 'cadastro.js', 'editar.js', 'grupos.js', 'fluxo.js']) {
    const src = await readFile(join(process.cwd(), 'panel', f), 'utf8')
    assert.ok(!/'Use Ctrl\+C'/.test(src), `${f} must not hardcode Windows-only Ctrl+C`)
  }
  assert.ok(!/cloud|sync/i.test(DIC.en.edAvisoBot) && !/nuvem/i.test(DIC['pt-BR'].edAvisoBot), 'bot edit notice stays local-neutral')

  // 3. Static index.html visible text + title/placeholder/aria-label attributes have zero PT-BR strings in EN
  const indexHtml = await readFile(join(process.cwd(), 'panel', 'index.html'), 'utf8')
  assert.ok(!/<[^>]*\bon[a-z]+\s*=/i.test(indexHtml), 'index.html must not use inline HTML event handlers')
  const extrairVisivel = (html: string) => {
    const attrs = [...html.matchAll(/\b(?:title|placeholder|aria-label)="([^"]*)"/g)].map((m) => m[1])
    const texto = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ')
    return [texto, ...attrs].join('\n')
  }
  const PT_RESIDUAL = /\b(Fluxo|Retratos|Atualizar|Configurar|Passo \d|Voltar|Continuar|Salvar|Cancelar|Criar|Especialista|Fun[çc][ãa]o|Sem lado|Ningu[ée]m|Trabalhando|Esperando|ativado por|Registro|Ir para o chat|Voc[êe]|Pessoal|Trabalho|Chame quando|Pr[ée]via|A[çc][õo]es)\b/i
  const visivelIndex = extrairVisivel(indexHtml)
  assert.equal(PT_RESIDUAL.exec(visivelIndex), null, `index.html visible EN text has PT-BR: ${PT_RESIDUAL.exec(visivelIndex)?.[0]}`)

  // 4. Full EN runtime DOM sweep: panel (Flow + Portraits) and all 8 assistant steps via the real Configure button
  const { raiz, base, w } = await ambiente({}, 'en-US')
  const dom = await montaPainel(w, 'en-US')
  try {
    const amostras: string[] = [
      dom.vista.innerHTML,
      dom.resumo.textContent,
      dom.filtro.innerHTML,
      ...dom.estaticos.t.map((e: any) => e.textContent),
      ...dom.estaticos.title.map((e: any) => e.title),
      ...dom.estaticos.aria.map((e: any) => e.attrs['aria-label']),
      ...dom.estaticos.placeholder.map((e: any) => e.placeholder)
    ]
    // Switch to Portraits view via real click handler and capture EN DOM
    const clicaDoc = async (dataset: Record<string, string>) => {
      for (const fn of dom.docHandlers.click ?? []) await fn({ target: { closest: (s: string) => s === 'button' ? { dataset, closest: () => null } : null } })
    }
    await clicaDoc({ modo: 'retratos' })
    amostras.push(dom.vista.innerHTML)
    // Open the real assistant via Configure button and walk all 8 steps in EN
    await clicaDoc({ configurar: '' })
    assert.equal(dom.janelaAs.open, true, 'Configure button opens assistant')
    const corpo = dom.janelaAs.querySelector('#as-corpo')
    const continuar = dom.janelaAs.querySelector('#as-continuar')
    const voltar = dom.janelaAs.querySelector('#as-voltar')
    const pular = dom.janelaAs.querySelector('#as-pular')
    const cancelar = dom.janelaAs.querySelector('#as-cancelar')
    const passo = dom.janelaAs.querySelector('#as-passo')
    const titulo = dom.janelaAs.querySelector('#as-titulo')
    const captura = () => {
      amostras.push(titulo.textContent, passo.textContent, corpo.innerHTML, continuar.textContent, voltar.textContent, pular.textContent, cancelar.textContent)
    }
    captura()
    corpo.handlers.change[0]({ target: { name: 'modo', dataset: {}, value: 'pasta' } })
    captura()
    await continuar.onclick(); captura() // pasta
    corpo.handlers.input[0]({ target: { dataset: { campo: 'baseDir' }, value: base } })
    await continuar.onclick(); captura() // lados
    await continuar.onclick(); captura() // bots
    await continuar.onclick(); captura() // especialista
    await continuar.onclick(); captura() // retratos
    await continuar.onclick(); captura() // status
    await continuar.onclick(); captura() // fim
    cancelar.onclick()

    // Check every captured EN UI fragment's visible text (excluding mock bot specialty strings from LISTA)
    for (const s of amostras) {
      const limpo = extrairVisivel(String(s ?? '')).replace(/Orquestrador do PESSOAL[^\n]*|Revisor do TRABALHO[^\n]*|Faz de tudo um pouco|Orquestrador|Revisor/g, '')
      const m = PT_RESIDUAL.exec(limpo)
      assert.equal(m, null, `Residual PT-BR string "${m?.[0]}" found in EN UI fragment: ${limpo.slice(0, 200)}`)
    }
  } finally {
    dom.desmonta(); setLocale('pt-BR')
    await w.deactivate(); await rm(raiz, { recursive: true, force: true })
  }
})

test('regression S1: language switch updates default padroes.grupo and sugestao (preserving custom), and conversation localizes default user name in EN', async () => {
  // Part A: Assistant switches padroes.grupo (Geral <-> General) & sugestao (Equipe <-> Team) while preserving custom padroes.grupo
  const { raiz, base, w } = await ambiente({}, 'pt-BR')
  const janela = elemento(), antigo = (globalThis as any).document
  ;(globalThis as any).document = { getElementById: (id: string) => id === 'assistente' ? janela : null }
  setLocale('pt-BR')
  try {
    const { assistente } = await import('../panel/assistente.js')
    const api = { plugin: { request: (n: string, a?: unknown) => (w as any).request(n, a) } }
    const as = assistente(api, async () => {})
    const corpo = janela.querySelector('#as-corpo'), continuar = janela.querySelector('#as-continuar')
    const digita = (d: Record<string, string>, value: string) => corpo.handlers.input[0]({ target: { dataset: d, value, closest: () => ({ dataset: { i: d.i ?? '0' }, querySelector: () => ({ value: '' }) }) } })
    const muda = (target: any) => corpo.handlers.change[0]({ target })

    as.abre(await w.request('equipe.estado'))
    muda({ name: 'modo', dataset: {}, value: 'pasta' })
    // Switch language PT-BR -> EN while baseDir still equals the default PT-BR suggestion (.../Equipe)
    muda({ dataset: { campo: 'idioma' }, value: 'en' })
    await continuar.onclick() // Step 2 (pasta)
    assert.match(corpo.innerHTML, /placeholder="[^"]*\/Team"/, 'sugestao updates to /Team in EN')
    assert.match(corpo.innerHTML, /value="[^"]*\/Team"/, 'unchanged baseDir follows updated /Team suggestion')
    // Switch back EN -> PT-BR and again to EN
    janela.querySelector('#as-voltar').onclick()
    muda({ dataset: { campo: 'idioma' }, value: 'pt-BR' })
    await continuar.onclick()
    assert.match(corpo.innerHTML, /placeholder="[^"]*\/Equipe"/, 'sugestao switches back to /Equipe in PT-BR')
    janela.querySelector('#as-voltar').onclick()
    muda({ dataset: { campo: 'idioma' }, value: 'en' })
    await continuar.onclick()
    digita({ campo: 'baseDir' }, base)
    for (let i = 0; i < 7; i++) await continuar.onclick() // finish in EN
    const salvo = await w.request('equipe.estado')
    assert.equal(salvo.config.padroes.grupo, 'General', 'default padroes.grupo saved as General in EN')
    assert.ok((await readFile(join(base, 'geral', 'equipe.md'), 'utf8')).includes('## General'), 'equipe.md created with ## General heading')

    // Custom padroes.grupo is preserved when switching languages
    await w.request('equipe.config.gravar', { config: { ...salvo.config, padroes: { ...salvo.config.padroes, grupo: 'Engineering' } } })
    as.abre(await w.request('equipe.estado'))
    muda({ dataset: { campo: 'idioma' }, value: 'pt-BR' })
    for (let i = 0; i < 8; i++) await continuar.onclick()
    assert.equal((await w.request('equipe.estado')).config.padroes.grupo, 'Engineering', 'custom padroes.grupo preserved across language change')
  } finally {
    (globalThis as any).document = antigo
    setLocale('pt-BR')
    await w.deactivate(); await rm(raiz, { recursive: true, force: true })
  }

  // Part B: Conversation view in EN localizes default author "Você" -> "You"
  const { raiz: raiz2, w: w2 } = await ambiente({}, 'en-US')
  const dom = await montaPainel(w2, 'en-US', {
    'equipe.conversa': async () => ({ falas: [{ tipo: 'pedido', de: 'Você', texto: 'Please check status' }, { tipo: 'agente', texto: 'All green' }], trabalhando: false })
  })
  try {
    for (const fn of dom.docHandlers.click ?? []) {
      await fn({ target: { closest: (s: string) => s === 'button' ? { dataset: { conversa: '', id: 'ana-bot', ladoDe: 'geral' }, closest: () => null } : null } })
    }
    assert.ok(dom.vista.innerHTML.includes('<b class="autor">You</b>'), 'conversation author localized to You in EN: ' + dom.vista.innerHTML)
    assert.ok(!dom.vista.innerHTML.includes('Você'), 'no PT-BR Você leaks in EN conversation')
  } finally {
    dom.desmonta(); setLocale('pt-BR')
    await w2.deactivate(); await rm(raiz2, { recursive: true, force: true })
  }
})

test('regression S2: criaEsp() error keeps error message visible and preserves user-typed form fields', async () => {
  const { raiz, base, w } = await ambiente({}, 'en-US')
  const janela = elemento(), antigo = (globalThis as any).document
  ;(globalThis as any).document = { getElementById: (id: string) => id === 'assistente' ? janela : null }
  setLocale('en')
  try {
    const { assistente } = await import('../panel/assistente.js')
    const api = { plugin: { request: (n: string, a?: unknown) => (w as any).request(n, a) } }
    const as = assistente(api, async () => {})
    const corpo = janela.querySelector('#as-corpo'), continuar = janela.querySelector('#as-continuar'), erroEl = janela.querySelector('#as-erro')
    const clica = (d: Record<string, string>) => corpo.handlers.click[0]({ target: botao(d) })
    const digita = (d: Record<string, string>, value: string) => corpo.handlers.input[0]({ target: { dataset: d, value, closest: () => ({ dataset: { i: d.i ?? '0' }, querySelector: () => ({ value: '' }) }) } })
    const muda = (target: any) => corpo.handlers.change[0]({ target })

    as.abre(await w.request('equipe.estado'))
    muda({ name: 'modo', dataset: {}, value: 'pasta' })
    await continuar.onclick() // pasta
    digita({ campo: 'baseDir' }, base)
    await continuar.onclick() // lados
    await continuar.onclick() // bots
    await continuar.onclick() // especialista
    const htmlAntes = corpo.innerHTML
    const inpNome = { value: 'CON' }, inpFuncao = { value: 'Reviewer' }, inpCtx = { value: 'Check code carefully.' }
    corpo.filhos['[data-esp=nome]'] = inpNome
    corpo.filhos['[data-esp=funcao]'] = inpFuncao
    corpo.filhos['[data-esp=contexto]'] = inpCtx
    await clica({ acao: 'criarEsp' })
    assert.ok(erroEl.textContent.length > 0 && /reserved/i.test(erroEl.textContent), 'error stays visible: ' + erroEl.textContent)
    assert.equal(corpo.innerHTML, htmlAntes, 'form DOM was not wiped/re-rendered on error')
    assert.deepEqual([inpNome.value, inpFuncao.value, inpCtx.value], ['CON', 'Reviewer', 'Check code carefully.'], 'typed form values preserved')
  } finally {
    (globalThis as any).document = antigo
    setLocale('pt-BR')
    await w.deactivate(); await rm(raiz, { recursive: true, force: true })
  }
})

test('regression S3 & #resumo: context menu omits novo-grupo for bots in soOrca or sem side, and #resumo aligns with situacao()', async () => {
  // Case A: soOrca = true (zero-state) -> bot menu must NOT show novo-grupo
  const { raiz, w } = await ambiente({}, 'en-US')
  const dom = await montaPainel(w, 'en-US')
  try {
    dom.vista.contains = () => true
    const mkTarget = (id: string, ladoDe: string) => {
      const el = new (globalThis as any).Element()
      el.dataset = { id, ladoDe }
      el.closest = () => el
      el.getBoundingClientRect = () => ({ left: 10, bottom: 20 })
      return el
    }
    for (const fn of dom.docHandlers.contextmenu ?? []) fn({ target: mkTarget('ana-bot', 'geral'), clientX: 20, clientY: 30, preventDefault: () => {} })
    assert.equal(dom.menu.hidden, false)
    assert.ok(dom.menu.innerHTML.includes('data-acao="editar"'), 'Edit action shown for bot in soOrca')
    assert.ok(!dom.menu.innerHTML.includes('data-acao="novo-grupo"') && !dom.menu.innerHTML.includes('<hr>'), 'New group omitted in soOrca mode')
  } finally {
    dom.desmonta(); setLocale('pt-BR')
    await w.deactivate(); await rm(raiz, { recursive: true, force: true })
  }

  // Case B: !soOrca with multi-side -> bot in 'sem' omits novo-grupo, bot in real side includes it; #resumo matches situacao()
  const { raiz: raiz2, base: base2, w: w2 } = await ambiente({}, 'en-US')
  await w2.request('equipe.config.gravar', { config: config({ idioma: 'en', baseDir: base2, assistente: { passo: 7, concluido: true } }) })
  await w2.request('equipe.pasta.preparar')
  const quadroBase = await w2.request('equipe.quadro')
  const aberto = { arquivo: 'a.md', titulo: 't', situacao: 'in progress', aberto: true, parado: false, mexido: Date.now(), chamadoPor: 'Ana', pergunta: '', chat: '', pasta: '', agente: 'kiro', projeto: 'p', pc: quadroBase.pc, inicio: '2026-12-22 10:00' }
  const quadroCustom = {
    ...quadroBase,
    membros: quadroBase.membros.map((m: any) => m.id === 'ana-bot' ? { ...m, vivo: 'esperando', ativos: [aberto], fluxo: [aberto] } : m)
  }
  const dom2 = await montaPainel(w2, 'en-US', { 'equipe.quadro': async () => quadroCustom })
  try {
    // #resumo aligns with situacao(): live 'esperando' prevails over open non-stalled log entry
    assert.equal(dom2.resumo.textContent, '1 waiting for reply', '#resumo must count live waiting as waiting, not working')
    dom2.vista.contains = () => true
    const mkTarget = (id: string, ladoDe: string) => {
      const el = new (globalThis as any).Element()
      el.dataset = { id, ladoDe }
      el.closest = () => el
      el.getBoundingClientRect = () => ({ left: 10, bottom: 20 })
      return el
    }
    // Bot in 'sem' side: no novo-grupo
    for (const fn of dom2.docHandlers.contextmenu ?? []) fn({ target: mkTarget('cris-bot', 'sem'), clientX: 20, clientY: 30, preventDefault: () => {} })
    assert.ok(dom2.menu.innerHTML.includes('data-acao="editar"') && !dom2.menu.innerHTML.includes('data-acao="novo-grupo"'), 'sem-side bot omits novo-grupo')
    // Bot in real side with team folder: includes novo-grupo
    for (const fn of dom2.docHandlers.contextmenu ?? []) fn({ target: mkTarget('ana-bot', 'pessoal'), clientX: 20, clientY: 30, preventDefault: () => {} })
    assert.ok(dom2.menu.innerHTML.includes('data-acao="editar"') && dom2.menu.innerHTML.includes('data-acao="novo-grupo"'), 'real-side bot with team folder includes novo-grupo')
  } finally {
    dom2.desmonta(); setLocale('pt-BR')
    await w2.deactivate(); await rm(raiz2, { recursive: true, force: true })
  }
})

test('Retratos: sem pasta de equipe os botões Novo especialista/Novo grupo aparecem desativados, com dica e atalho para Configurar; com pasta ficam ativos', async () => {
  const { raiz, w } = await ambiente({}, 'en-US')
  const dom = await montaPainel(w, 'en-US')
  try {
    const clica = async (dataset: Record<string, string>) => { for (const fn of dom.docHandlers.click ?? []) await fn({ target: { closest: (s: string) => s === 'button' ? { dataset, closest: () => null } : null } }) }
    await clica({ modo: 'retratos' })
    const html: string = dom.vista.innerHTML
    assert.ok(html.includes('class="novos-sem-pasta"'), 'bloco de botões desativados presente')
    assert.equal((html.match(/class="cartao novo" disabled aria-disabled="true"/g) ?? []).length, 2, 'os dois botões existem, desativados')
    assert.ok(html.includes(DIC.en.novoEspecialista) && html.includes(DIC.en.novoGrupo))
    assert.ok(html.includes(DIC.en.novoSemPasta) && html.includes('data-configurar'), 'dica curta e atalho para Configurar')
    assert.ok(!html.includes('data-novo=') && !html.includes('data-novo-grupo='), 'nenhuma ação de criar fica ativa')
    await clica({ configurar: '' })
    assert.equal(dom.janelaAs.open, true, 'o atalho abre o Configurar')
  } finally {
    dom.desmonta(); setLocale('pt-BR')
    await w.deactivate(); await rm(raiz, { recursive: true, force: true })
  }
  const { raiz: raiz2, base, w: w2 } = await ambiente({}, 'en-US')
  await w2.request('equipe.config.gravar', { config: config({ idioma: 'en', baseDir: base, assistente: { passo: 7, concluido: true } }) })
  await w2.request('equipe.pasta.preparar')
  const dom2 = await montaPainel(w2, 'en-US')
  try {
    for (const fn of dom2.docHandlers.click ?? []) await fn({ target: { closest: (s: string) => s === 'button' ? { dataset: { modo: 'retratos' }, closest: () => null } : null } })
    const html: string = dom2.vista.innerHTML
    assert.ok(html.includes('data-novo="pessoal"') && html.includes('data-novo-grupo="trabalho"'), 'com pasta, botões ativos por lado')
    assert.ok(!html.includes('novos-sem-pasta'))
  } finally {
    dom2.desmonta(); setLocale('pt-BR')
    await w2.deactivate(); await rm(raiz2, { recursive: true, force: true })
  }
})

test('Configurar: marcar o aviso de trabalho sem registro pede confirmação, cria só dentro da pasta, e a skill é opcional e nunca sobrescreve', async () => {
  const { raiz, w } = await ambiente({}, 'en-US')
  const pasta = join(raiz, 'Team nova')
  const janela = elemento(), antigo = (globalThis as any).document
  ;(globalThis as any).document = { getElementById: (id: string) => id === 'assistente' ? janela : null }
  setLocale('en')
  try {
    const { assistente } = await import('../panel/assistente.js')
    const api = { plugin: { request: async (n: string, a?: unknown) => { const r = await (w as any).request(n, a); return n === 'equipe.estado' ? { ...r, sugestao: pasta } : r } } }
    const as = assistente(api, async () => {})
    const corpo = janela.querySelector('#as-corpo'), continuar = janela.querySelector('#as-continuar')
    const passo = () => janela.querySelector('#as-passo').textContent
    const clica = (d: Record<string, string>) => corpo.handlers.click[0]({ target: botao(d) })
    const marca = (checked: boolean) => corpo.handlers.change[0]({ target: { dataset: { recurso: 'alarme' }, checked } })

    as.abre(await api.plugin.request('equipe.estado'))
    for (let i = 0; i < 10 && !corpo.innerHTML.includes('data-recurso="alarme"'); i++) await continuar.onclick()
    assert.ok(corpo.innerHTML.includes('data-recurso="alarme"') && !/data-recurso="alarme"[^>]*disabled/.test(corpo.innerHTML), 'a opção existe e está ativa mesmo sem pasta')
    const passoAntes = passo()

    await marca(true)
    assert.ok(corpo.innerHTML.includes(DIC.en.as.alarmeCria(pasta, false)) || corpo.innerHTML.includes(`I will create this folder: ${pasta}`), corpo.innerHTML.slice(-600))
    assert.equal(await existe(pasta), false, 'só perguntou: nada criado antes do clique')
    assert.equal(passo(), passoAntes)

    await clica({ acao: 'alarmeCancelar' })
    assert.equal(await existe(pasta), false, 'cancelar não cria nada')
    assert.ok(!corpo.innerHTML.includes('data-alarme='), 'bloco some ao cancelar')

    await marca(true); await clica({ acao: 'alarmeCriar' })
    for (const f of ['equipe.md', 'personas', 'memoria', 'diario']) assert.ok(await existe(join(pasta, 'geral', f)), 'geral/' + f)
    assert.ok(corpo.innerHTML.includes('data-alarme="skill"') && corpo.innerHTML.includes(`${pasta.replace(/\\/g, '/')}/skills/memoria-viva/SKILL.md`), 'oferece a skill mostrando o caminho')
    assert.equal(await existe(join(pasta, 'skills')), false, 'a skill ainda não foi gravada')
    assert.ok(passo().startsWith('Step') && corpo.innerHTML.includes('data-recurso="alarme"'), 'continua na tela de status')

    await clica({ acao: 'skillNao' })
    assert.equal(await existe(join(pasta, 'skills')), false, 'sem skill: nada gravado')
    assert.ok(corpo.innerHTML.includes(DIC.en.as.skillSem))
    assert.ok((await w.request('equipe.estado')).config.baseDir, 'configuração guardou a pasta')

    // Segunda vez: instala a skill; terceira: não sobrescreve.
    await marca(false); await marca(true)
    assert.ok(corpo.innerHTML.includes('data-alarme="skill"'), 'pasta já existente com equipe: vai direto à pergunta da skill')
    await clica({ acao: 'skillInstalar' })
    const arq = join(pasta, 'skills', 'memoria-viva', 'SKILL.md')
    assert.ok((await readFile(arq, 'utf8')).includes('# Work log'), 'skill gravada em EN')
    assert.ok(corpo.innerHTML.includes('Skill saved at:'))
    await writeFile(arq, 'minha versão')
    await marca(false); await marca(true); await clica({ acao: 'skillInstalar' })
    assert.equal(await readFile(arq, 'utf8'), 'minha versão', 'nunca sobrescreve')
    assert.ok(corpo.innerHTML.includes('already exists'))
  } finally {
    ;(globalThis as any).document = antigo
    setLocale('pt-BR')
    await w.deactivate(); await rm(raiz, { recursive: true, force: true })
  }
})

test('Configurar: pasta inválida ou de sistema ao marcar o aviso mostra o motivo e não cria nada', async () => {
  const { raiz, w } = await ambiente({}, 'pt-BR')
  const janela = elemento(), antigo = (globalThis as any).document
  ;(globalThis as any).document = { getElementById: (id: string) => id === 'assistente' ? janela : null }
  setLocale('pt-BR')
  try {
    const { assistente } = await import('../panel/assistente.js')
    const sistema = process.platform === 'win32' ? 'C:/Windows/Equipe' : '/etc/equipe'
    const api = { plugin: { request: async (n: string, a?: unknown) => { const r = await (w as any).request(n, a); return n === 'equipe.estado' ? { ...r, sugestao: sistema } : r } } }
    const as = assistente(api, async () => {})
    const corpo = janela.querySelector('#as-corpo'), continuar = janela.querySelector('#as-continuar')
    as.abre(await api.plugin.request('equipe.estado'))
    for (let i = 0; i < 10 && !corpo.innerHTML.includes('data-recurso="alarme"'); i++) await continuar.onclick()
    await corpo.handlers.change[0]({ target: { dataset: { recurso: 'alarme' }, checked: true } })
    assert.ok(corpo.innerHTML.includes('role="alert"') && !corpo.innerHTML.includes('data-acao="alarmeCriar"'), 'erro claro, sem botão de criar')
    assert.equal(await existe(sistema), false)
  } finally {
    ;(globalThis as any).document = antigo
    await w.deactivate(); await rm(raiz, { recursive: true, force: true })
  }
})

test('Configurar: se a pasta não puder ser criada, a configuração em disco não muda (atômico) e o erro fica visível', async () => {
  const { raiz, cfg, w } = await ambiente({}, 'en-US')
  const pasta = join(raiz, 'Team ruim')
  await mkdir(pasta, { recursive: true }); await writeFile(join(pasta, 'geral'), 'sou um arquivo no lugar da pasta do lado')
  const janela = elemento(), antigo = (globalThis as any).document
  ;(globalThis as any).document = { getElementById: (id: string) => id === 'assistente' ? janela : null }
  setLocale('en')
  try {
    const { assistente } = await import('../panel/assistente.js')
    const api = { plugin: { request: async (n: string, a?: unknown) => { const r = await (w as any).request(n, a); return n === 'equipe.estado' ? { ...r, sugestao: pasta } : r } } }
    const as = assistente(api, async () => {})
    const corpo = janela.querySelector('#as-corpo'), continuar = janela.querySelector('#as-continuar')
    as.abre(await api.plugin.request('equipe.estado'))
    for (let i = 0; i < 10 && !corpo.innerHTML.includes('data-recurso="alarme"'); i++) await continuar.onclick()
    await corpo.handlers.change[0]({ target: { dataset: { recurso: 'alarme' }, checked: true } })
    assert.ok(corpo.innerHTML.includes('data-acao="alarmeCriar"'))
    await corpo.handlers.click[0]({ target: botao({ acao: 'alarmeCriar' }) })
    assert.equal(await existe(cfg), false, 'a configuração nunca foi gravada')
    assert.equal((await w.request('equipe.estado')).config.baseDir, '', 'em memória também não mudou')
    assert.ok(corpo.innerHTML.includes('role="alert"') && corpo.innerHTML.includes('data-acao="alarmeCriar"') && !corpo.innerHTML.includes('data-alarme="skill"'), 'erro visível e nenhuma oferta de skill')
    assert.equal(await readFile(join(pasta, 'geral'), 'utf8'), 'sou um arquivo no lugar da pasta do lado', 'nada sobrescrito')
    assert.equal(await existe(join(pasta, 'skills')), false)
  } finally {
    ;(globalThis as any).document = antigo
    setLocale('pt-BR')
    await w.deactivate(); await rm(raiz, { recursive: true, force: true })
  }
})

test('Configurar: em pasta de equipe já existente a configuração é gravada antes de oferecer a skill', async () => {
  const { raiz, cfg, w } = await ambiente({}, 'en-US')
  const pasta = join(raiz, 'Team pronta')
  await mkdir(join(pasta, 'geral'), { recursive: true }); await writeFile(join(pasta, 'geral', 'equipe.md'), '# Team\n')
  const janela = elemento(), antigo = (globalThis as any).document
  ;(globalThis as any).document = { getElementById: (id: string) => id === 'assistente' ? janela : null }
  setLocale('en')
  try {
    const { assistente } = await import('../panel/assistente.js')
    const api = { plugin: { request: async (n: string, a?: unknown) => { const r = await (w as any).request(n, a); return n === 'equipe.estado' ? { ...r, sugestao: pasta } : r } } }
    const as = assistente(api, async () => {})
    const corpo = janela.querySelector('#as-corpo'), continuar = janela.querySelector('#as-continuar')
    as.abre(await api.plugin.request('equipe.estado'))
    for (let i = 0; i < 10 && !corpo.innerHTML.includes('data-recurso="alarme"'); i++) await continuar.onclick()
    await corpo.handlers.change[0]({ target: { dataset: { recurso: 'alarme' }, checked: true } })
    assert.ok(corpo.innerHTML.includes('data-alarme="skill"'))
    assert.equal((await lerConfigDoDisco(cfg)).config.baseDir, pasta, 'configuração já está no disco')
    assert.equal(await existe(join(pasta, 'skills')), false, 'e a skill ainda não foi gravada')
  } finally {
    ;(globalThis as any).document = antigo
    setLocale('pt-BR')
    await w.deactivate(); await rm(raiz, { recursive: true, force: true })
  }
})

test('bots em lados: o seletor existe com um lado só, inclui "Sem lado", salva em config.bots e vale na hora (Fluxo e Retratos)', async () => {
  const { raiz, cfg, w } = await ambiente({}, 'en-US')
  const janela = elemento(), antigo = (globalThis as any).document
  ;(globalThis as any).document = { getElementById: (id: string) => id === 'assistente' ? janela : null }
  setLocale('en')
  try {
    const { assistente } = await import('../panel/assistente.js')
    const api = { plugin: { request: (n: string, a?: unknown) => (w as any).request(n, a) } }
    const as = assistente(api, async () => {})
    const corpo = janela.querySelector('#as-corpo'), continuar = janela.querySelector('#as-continuar')
    as.abre(await w.request('equipe.estado'))
    for (let i = 0; i < 10 && !corpo.innerHTML.includes('data-bot="ana-bot"'); i++) await continuar.onclick()
    const html: string = corpo.innerHTML
    for (const id of ['ana-bot', 'beto-bot', 'cris-bot']) assert.ok(html.includes(`data-bot="${id}"`), 'seletor para ' + id + ' mesmo com um lado só (modo só-Orca)')
    assert.ok(html.includes('<option value="sem"') && html.includes('>No side</option>') && html.includes('<option value="geral"'), 'opções: Sem lado e o lado')
    const muda = (id: string, value: string) => corpo.handlers.change[0]({ target: { dataset: { bot: id }, value } })
    await muda('beto-bot', 'sem')
    for (let i = 0; i < 10 && !janela.querySelector('#as-continuar').textContent.startsWith('Finish'); i++) await continuar.onclick()
    await continuar.onclick()
    assert.deepEqual({ ...(await lerConfigDoDisco(cfg)).config.bots }, { 'ana-bot': 'geral', 'cris-bot': 'geral', 'beto-bot': 'sem' }, 'Sem lado fica salvo de forma explícita')
    const q = await w.request('equipe.atualizar')
    assert.deepEqual(q.membros.filter((m: any) => m.bot).map((m: any) => [m.id, m.lado]).sort(), [['ana-bot', 'geral'], ['beto-bot', 'sem'], ['cris-bot', 'geral']])
  } finally {
    ;(globalThis as any).document = antigo
    setLocale('pt-BR')
    await w.deactivate(); await rm(raiz, { recursive: true, force: true })
  }
})

test('bots em lados: lados recém-criados aparecem no seletor e o bot muda de lado no painel', async () => {
  const { raiz, cfg, w } = await ambiente({}, 'en-US')
  const janela = elemento(), antigo = (globalThis as any).document
  ;(globalThis as any).document = { getElementById: (id: string) => id === 'assistente' ? janela : null }
  setLocale('en')
  try {
    const { assistente } = await import('../panel/assistente.js')
    const api = { plugin: { request: (n: string, a?: unknown) => (w as any).request(n, a) } }
    const as = assistente(api, async () => {})
    const corpo = janela.querySelector('#as-corpo'), continuar = janela.querySelector('#as-continuar')
    as.abre(await w.request('equipe.estado'))
    await continuar.onclick() // → sides step
    await corpo.handlers.click[0]({ target: botao({ preset: 'exemplo' }) })
    await continuar.onclick() // → bots step (lados ainda não gravados)
    assert.ok(corpo.innerHTML.includes('data-bot="ana-bot"'))
    const lados = [...corpo.innerHTML.matchAll(/<option value="([a-z0-9-]+)"/g)].map((m) => m[1])
    assert.ok(lados.includes('sem') && lados.filter((x) => x !== 'sem').length >= 2, 'os lados novos aparecem: ' + lados.join(','))
    const novo = lados.find((x) => x !== 'sem')!
    await corpo.handlers.change[0]({ target: { dataset: { bot: 'cris-bot' }, value: novo } })
    for (let i = 0; i < 10 && !janela.querySelector('#as-continuar').textContent.startsWith('Finish'); i++) await continuar.onclick()
    await continuar.onclick()
    assert.equal((await lerConfigDoDisco(cfg)).config.bots['cris-bot'], novo)
    const q = await w.request('equipe.atualizar')
    assert.equal(q.membros.find((m: any) => m.id === 'cris-bot').lado, novo)
  } finally {
    ;(globalThis as any).document = antigo
    setLocale('pt-BR')
    await w.deactivate(); await rm(raiz, { recursive: true, force: true })
  }
})

test('bots em lados: equipe.bot.lado muda o lado na hora, leva os ajustes do cartão, aceita "sem", recusa o inválido e não toca no bot do Orca', async () => {
  const { raiz, cfg, w } = await ambiente({}, 'pt-BR')
  try {
    await w.request('equipe.config.gravar', { config: config({ assistente: { passo: 7, concluido: true } }) })
    await w.request('equipe.quadro')
    const lado = async (id: string) => (await w.request('equipe.atualizar')).membros.find((m: any) => m.id === id)
    assert.equal((await lado('ana-bot')).lado, 'pessoal', 'inferido pela especialidade')
    assert.equal((await w.request('equipe.editar', { lado: 'pessoal', id: 'ana-bot', nome: 'Aninha' })).ok, true)
    assert.deepEqual(await w.request('equipe.bot.lado', { id: 'ana-bot', lado: 'trabalho' }), { ok: true })
    const m = await lado('ana-bot')
    assert.deepEqual([m.lado, m.nome], ['trabalho', 'Aninha'], 'mudou na hora e manteve o nome de exibição')
    assert.equal((await lerConfigDoDisco(cfg)).config.bots['ana-bot'], 'trabalho')
    assert.equal((await lado('ana-bot')).lado, 'trabalho', 'a releitura dos bots respeita a escolha')
    assert.deepEqual(await w.request('equipe.bot.lado', { id: 'ana-bot', lado: 'sem' }), { ok: true })
    assert.equal((await lado('ana-bot')).lado, 'sem', '"Sem lado" explícito vale mesmo com lados configurados')
    for (const ruim of [{ id: 'ninguem', lado: 'trabalho' }, { id: 'ana-bot', lado: 'nao-existe' }, { id: 'constructor', lado: 'sem' }, { id: 'ana-bot' }, {}]) {
      const r = await w.request('equipe.bot.lado', ruim as any); assert.equal(r.ok, false, JSON.stringify(ruim)); assert.ok(r.erro)
    }
    assert.equal((await lerConfigDoDisco(cfg)).config.bots['ana-bot'], 'sem', 'recusas não mexem na configuração')
    assert.equal(await existe(join(raiz, 'bots', 'ana-bot')), false, 'nada é escrito nos arquivos do bot no Orca')
  } finally { await w.deactivate(); await rm(raiz, { recursive: true, force: true }) }
})

test('Editar do bot: o seletor de lado só aparece para bot, lista os lados e "Sem lado", e salva só config.bots', async () => {
  const { raiz, w } = await ambiente({}, 'en-US')
  const janela = elemento(), antigo = (globalThis as any).document
  const campos: Record<string, any> = Object.fromEntries(['nome', 'emoji', 'funcao', 'quando', 'grupo', 'lado'].map((n) => [n, { value: '', placeholder: '', innerHTML: '', focus() {} }]))
  const form = janela.querySelector('form'); form.elements = campos; form.reset = () => {}
  janela.querySelector('fieldset').disabled = false; janela.querySelector('img').removeAttribute = () => {}
  ;(globalThis as any).document = { getElementById: (id: string) => id === 'edicao' ? janela : null, querySelector: () => null }
  setLocale('en')
  try {
    const { edicao } = await import('../panel/editar.js')
    const pedidos: [string, any][] = []
    const api = { plugin: { request: async (n: string, a: any) => { pedidos.push([n, a]); return { ok: true } } } }
    const atualizados: unknown[][] = []
    const ed = edicao(api, (l: string) => l, async (...a: unknown[]) => { atualizados.push(a) }, () => [{ id: 'pessoal', nome: 'Personal' }, { id: 'trabalho', nome: 'Work <b>' }, { id: 'sem', nome: 'No side' }])
    const salvar = janela.querySelector('#ed-salvar'), rotulo = janela.querySelector('#ed-l-lado')
    const bot = { id: 'ana-bot', nome: 'Ana Bot', lado: 'pessoal', bot: true }
    ed.abreMembro(bot, [])
    assert.equal(rotulo.hidden, false, 'bot: o seletor aparece')
    assert.ok(campos.lado.innerHTML.includes('value="trabalho"') && campos.lado.innerHTML.includes('value="sem"') && campos.lado.innerHTML.includes('Work &#60;b&#62;'), campos.lado.innerHTML)
    assert.equal(campos.lado.value, 'pessoal', 'começa no lado atual')
    await salvar.onclick()
    assert.deepEqual(pedidos, [], 'sem mudanças: nada é enviado')
    ed.abreMembro(bot, []); campos.lado.value = 'trabalho'
    await salvar.onclick()
    assert.deepEqual(pedidos, [['equipe.bot.lado', { id: 'ana-bot', lado: 'trabalho' }]], 'só muda o lado, sem equipe.editar')
    assert.deepEqual(atualizados.at(-1), ['ana-bot', 'trabalho'], 'o painel relê o quadro no lado novo')
    pedidos.length = 0
    ed.abreMembro(bot, []); campos.nome.value = 'Aninha'; campos.lado.value = 'sem'
    await salvar.onclick()
    assert.deepEqual(pedidos.map(([n]) => n), ['equipe.editar', 'equipe.bot.lado'], 'ajustes primeiro (lado atual), depois a mudança de lado')
    assert.deepEqual(pedidos[1][1], { id: 'ana-bot', lado: 'sem' })
    ed.abreMembro({ id: 'dani', nome: 'Dani', lado: 'pessoal', bot: false }, [])
    assert.equal(rotulo.hidden, true, 'especialista: sem seletor de lado')
    ed.abreGrupo('pessoal')
    assert.equal(rotulo.hidden, true, 'grupo: sem seletor de lado')
  } finally {
    ;(globalThis as any).document = antigo
    setLocale('pt-BR')
    await w.deactivate(); await rm(raiz, { recursive: true, force: true })
  }
})

test('Retratos: o mesmo especialista em dois grupos mostra a foto de cada grupo (chave de foto por grupo/id)', async () => {
  const { raiz, base, w } = await ambiente({}, 'en-US')
  const png = (cor: number) => { const b = Buffer.alloc(300 + cor); Buffer.from('UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v02aAA=', 'base64').copy(b); return 'data:image/webp;base64,' + b.toString('base64') }
  await w.request('equipe.config.gravar', { config: config({ idioma: 'en', baseDir: base, assistente: { passo: 7, concluido: true } }) })
  await w.request('equipe.pasta.preparar')
  for (const [l, n] of [['pessoal', 1], ['trabalho', 2]] as const) assert.equal((await w.request('equipe.criar', { lado: l, nome: 'Dani', funcao: 'Docs', contexto: 'x', imagem: png(n) })).ok, true)
  const pedidos: unknown[] = []
  const dom = await montaPainel(w, 'en-US', { 'equipe.foto': (a?: unknown) => { pedidos.push(a); return (w as any).request('equipe.foto', a) } })
  try {
    for (const fn of dom.docHandlers.click ?? []) await fn({ target: { closest: (s: string) => s === 'button' ? { dataset: { modo: 'retratos' }, closest: () => null } : null } })
    const html: string = dom.vista.innerHTML
    const src = (l: string) => new RegExp(`data-id="dani" data-lado-de="${l}"><img class="retrato foto" src="([^"]+)"`).exec(html)?.[1]
    const a = src('pessoal'), b = src('trabalho')
    assert.ok(a && b, 'both cards have a photo')
    assert.notEqual(a, b, 'each group shows its own photo')
    assert.ok(pedidos.some((p: any) => p.id === 'dani' && p.lado === 'pessoal') && pedidos.some((p: any) => p.id === 'dani' && p.lado === 'trabalho'), JSON.stringify(pedidos))
    assert.ok(!pedidos.some((p: any) => !p.id), 'no photo request without id')
  } finally {
    dom.desmonta(); setLocale('pt-BR')
    await w.deactivate(); await rm(raiz, { recursive: true, force: true })
  }
})