// Team setup screens (panel/setup.js) driven against the real worker: navigation writes nothing, Apply writes the folder and the
// config, bots are offered by a copied prompt and detected by polling, and a SOUL is written only with its box and preview.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import * as worker from './worker'
import { BOTS, resetarBotsCarregados } from './bots'
import { definirConfig, lerConfigDoDisco } from './config'
import { definirIdeLocale } from './i18n'
import { mkTestDir } from './test-tmp'
import { consentimentos, criaSetup, passosVisiveis } from '../panel/setup.js'
import { DIC, setLocale, T } from '../panel/textos.js'

const UUID = '11111111-2222-4333-8444-555555555555'
const ORIGINAL = '# Rowan\n\nOrchestrates.\n\n## Never\n\n- Change anything until my owner says I can.\n'
const existe = (p: string) => stat(p).then(() => true, () => false)
const t = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const alvo = (dataset: Record<string, string>, extra: Record<string, unknown> = {}) => ({ dataset, closest: () => null, ...extra })

async function monta(raiz: string, lista: () => unknown) {
  process.env.EQUIPE_CONFIG_DIR = join(raiz, 'cfg'); process.env.TEAM_PANEL_BOTS_DIR = join(raiz, 'bots'); process.env.TEAM_PANEL_HOME = join(raiz, 'home')
  definirIdeLocale('en'); definirConfig({}); resetarBotsCarregados(); for (const k of Object.keys(BOTS)) delete BOTS[k]
  const w = await mountWorker({ default: (o: Parameters<typeof worker.default>[0]) => worker.iniciar(o, undefined, { orcaJson: async (a: string[]) => a[0] === 'agent' ? { result: { agents: [{ id: 'claude', default: true }] } } : lista(), listaAgentes: async () => [], vigia: false, casa: join(raiz, 'bots') }), deactivate: worker.deactivate }, { host: mockHost({}) })
  return { w, limpa: async () => { await w.deactivate(); delete process.env.TEAM_PANEL_BOTS_DIR; delete process.env.TEAM_PANEL_HOME } }
}

test('setup screens: consent boxes are cleared when the plan changes', () => {
  assert.deepEqual(consentimentos({ Oak: true }, 'h1', 'h1'), { Oak: true })
  assert.deepEqual(consentimentos({ Oak: true }, 'h1', 'h2'), {})
  assert.ok(!passosVisiveis({ entrada: { base: '' } }).includes('especialistas'))
  assert.ok(passosVisiveis({ entrada: { base: '/x' } }).includes('especialistas'))
  assert.deepEqual(Object.keys(DIC.en.su).sort(), Object.keys(DIC['pt-BR'].su).sort(), 'EN and PT-BR keys match')
})

test('setup screens end to end: minimal preset, nothing written until Apply, prompt to copy, accept detected, SOUL only with box and preview', async () => {
  const raiz = await mkTestDir('equipe-su-')
  let lista: any = { result: { bots: [] } }
  const { w, limpa } = await monta(raiz, () => lista)
  setLocale('en')
  const guardado = (globalThis as any).navigator
  let copiado = ''
  Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async (s: string) => { copiado = s } } }, configurable: true })
  try {
    let fechou: boolean | null = null, desenhos = 0
    const api = { plugin: { request: (n: string, a?: unknown) => (w as any).request(n, a) } }
    const su = criaSetup(api, { t, T, dados: () => ({ membros: [] }), aoMudar: () => { desenhos++ }, aoFechar: (m: boolean) => { fechou = m } })
    const base = join(raiz, 'Team')
    su.abre({ sugestao: base })
    const st = () => su._estado()
    assert.ok(su.html().includes('data-su-preset="minima"'))
    await su.clique({ su: 'avancar' })
    assert.ok(su.html().includes('Choose how to start.'), 'must choose a preset')
    await su.clique({ suPreset: 'minima' })
    assert.equal(st().entrada.preset, 'minima')
    await su.clique({ su: 'avancar' }); assert.equal(st().passo, 'pasta')
    await su.clique({ su: 'sugestao' }); assert.equal(st().entrada.base, base)
    await su.clique({ su: 'avancar' }); assert.equal(st().passo, 'grupos')
    su.muda(alvo({ suGrupo: 'nome' }, { value: 'Home (Co)', closest: () => ({ dataset: { suI: '0' }, querySelector: () => null }) }))
    assert.ok(su.html().includes('Home (Co)'))
    await su.clique({ su: 'avancar' }); assert.equal(st().passo, 'bots')
    su.muda(alvo({ suBot: 'nome' }, { value: 'Rowan', closest: () => ({ dataset: { suI: '0' } }) }))
    for (const p of ['especialistas', 'skills', 'regras']) { await su.clique({ su: 'avancar' }); assert.equal(st().passo, p) }
    assert.ok(st().regrasTexto.length === 5 && su.html().includes('data-su-regra="memoria-viva" checked'))
    await su.clique({ su: 'avancar' }); assert.equal(st().passo, 'revisao')
    assert.equal(await existe(base), false, 'nothing written while navigating')
    const html = su.html()
    assert.ok(html.includes('Skills for your agents (global folders)') && html.includes('~/.agents/skills/memoria-viva/SKILL.md'), 'review lists the global skill files')
    st().passo = 'skills'
    assert.ok(su.html().includes('data-su-globais checked') && su.html().includes('~/.agents/skills/&lt;skill&gt;/SKILL.md') && su.html().includes('they apply to every chat of that agent'))
    st().passo = 'revisao'
    // The global install is its own choice in the review: turning it off re-plans without global files.
    const espera = async () => { for (let i = 0; i < 50 && st().ocupado; i++) await new Promise((r) => setTimeout(r, 20)) }
    su.muda({ dataset: { suGlobais: '' }, checked: false, closest: () => null }); await new Promise((r) => setTimeout(r, 10)); await espera()
    assert.ok(su.html().includes('Not installing skills for the agents.') && su.html().includes('~/.agents/skills') && st().plano.skillsGlobais.length === 0)
    su.muda({ dataset: { suGlobais: '' }, checked: true, closest: () => null }); await new Promise((r) => setTimeout(r, 10)); await espera()
    assert.ok(st().plano.skillsGlobais.length > 0)
    assert.ok(html.includes('data-su-consent="Rowan"') && !html.includes('data-su-consent="Rowan" checked'), 'consent box unticked by default')
    assert.ok(html.includes('kit-instalado.json') && html.includes('will be offered as a card'))
    await su.clique({ su: 'aplicar' })
    assert.equal(st().passo, 'aplicado', st().erro)
    assert.ok(await existe(join(base, 'geral', 'equipe.md')) && await existe(join(base, 'skills', 'memoria-viva', 'SKILL.md')))
    assert.equal((await lerConfigDoDisco(join(raiz, 'cfg'))).config.baseDir, base)
    await su.clique({ su: 'avancar' }); assert.equal(st().passo, 'criarBots')
    await new Promise((r) => setTimeout(r, 50))
    assert.ok(su.html().includes('orca bot create --offer --name &#39;Rowan&#39; --agent claude'))
    await su.clique({ su: 'copiar' }); assert.ok(copiado.startsWith('Run each command below') && copiado.includes("--name 'Rowan'"))
    assert.ok(st().bots.every((b: any) => b.etapa === 'pendente'))
    // The person accepts the card in Orca.
    await mkdir(join(raiz, 'bots', 'rowan'), { recursive: true }); await writeFile(join(raiz, 'bots', 'rowan', 'bot.json'), JSON.stringify({ id: UUID })); await writeFile(join(raiz, 'bots', 'rowan', 'SOUL.md'), ORIGINAL)
    lista = { result: { bots: [{ id: UUID, name: 'Rowan', agent: 'claude' }] } }
    await su.clique({ su: 'verificar' })
    assert.equal(st().bots[0].etapa, 'aceito')
    assert.equal((await lerConfigDoDisco(join(raiz, 'cfg'))).config.bots.rowan, 'geral')
    await su.clique({ su: 'avancar' }); assert.equal(st().passo, 'completarBots')
    assert.ok(su.html().includes('You did not allow Team Panel to write this SOUL.') && !su.html().includes('data-su-previa'), 'no box, no write: only text to paste')
    st().consent.Rowan = true
    await su.clique({ suPrevia: 'Rowan' })
    assert.ok(su.html().includes('data-su-gravar="Rowan"') && su.html().includes('GOLDEN RULE'))
    assert.equal(await readFile(join(raiz, 'bots', 'rowan', 'SOUL.md'), 'utf8'), ORIGINAL, 'preview writes nothing')
    await su.clique({ suGravar: 'Rowan' })
    assert.ok((await readFile(join(raiz, 'bots', 'rowan', 'SOUL.md'), 'utf8')).includes('<!-- team-panel:inicio v2 -->'))
    await su.clique({ suDesfazer: 'Rowan' })
    assert.equal(await readFile(join(raiz, 'bots', 'rowan', 'SOUL.md'), 'utf8'), ORIGINAL)
    // Again, then the owner edits outside the block: undo shows a preview and removes only our block on confirm.
    st().feitos = {}; await su.clique({ suPrevia: 'Rowan' }); await su.clique({ suGravar: 'Rowan' })
    const gravada = await readFile(join(raiz, 'bots', 'rowan', 'SOUL.md'), 'utf8')
    await writeFile(join(raiz, 'bots', 'rowan', 'SOUL.md'), gravada + '\n- mine\n')
    await su.clique({ suDesfazer: 'Rowan' })
    assert.ok(su.html().includes('changed outside the block') && su.html().includes('data-su-desfazer-ok="Rowan"'))
    assert.equal(await readFile(join(raiz, 'bots', 'rowan', 'SOUL.md'), 'utf8'), gravada + '\n- mine\n', 'nothing changed before confirming')
    await su.clique({ suDesfazerOk: 'Rowan' })
    assert.equal(await readFile(join(raiz, 'bots', 'rowan', 'SOUL.md'), 'utf8'), ORIGINAL + '\n- mine\n')
    await su.clique({ su: 'avancar' }); assert.equal(st().passo, 'organizar')
    assert.ok(su.html().includes('create a folder named &#34;Home (Co)&#34;. Drag Rowan into it.'))
    await su.clique({ su: 'avancar' }); assert.equal(st().passo, 'fim')
    await su.clique({ su: 'fechar' }); assert.equal(fechou, true)
    assert.ok(desenhos > 10)
  } finally {
    Object.defineProperty(globalThis, 'navigator', { value: guardado, configurable: true })
    setLocale('pt-BR'); await limpa(); await rm(raiz, { recursive: true, force: true })
  }
})

test('setup screens: apply without a team folder says only the configuration was saved', async () => {
  const raiz = await mkTestDir('equipe-su3-')
  const { w, limpa } = await monta(raiz, () => ({ result: { bots: [] } }))
  setLocale('en')
  try {
    const api = { plugin: { request: (n: string, a?: unknown) => (w as any).request(n, a) } }
    const su = criaSetup(api, { t, T, dados: () => ({ membros: [] }), aoMudar: () => {}, aoFechar: () => {} })
    su.abre({ sugestao: '' }); const st = () => su._estado()
    await su.clique({ suPreset: 'minima' })
    st().passo = 'bots'; st().entrada.bots[0].grupo = 'gone'
    await su.clique({ su: 'avancar' })
    assert.match(st().erro, /"Birch" is in a group that no longer exists/)
    st().entrada.bots[0].grupo = 'geral'; st().passo = 'preset'; st().erro = ''
    await su.clique({ su: 'avancar' }); await su.clique({ su: 'semPasta' })
    for (let i = 0; i < 8 && st().passo !== 'revisao'; i++) await su.clique({ su: 'avancar' })
    assert.ok(su.html().includes('Nothing to write in a folder (no team folder): only the panel configuration.'))
    await su.clique({ su: 'aplicar' })
    assert.equal(st().passo, 'aplicado', st().erro)
    const html = su.html()
    assert.ok(html.includes('only the panel configuration was saved') && !html.includes('<ul class="su-lista"></ul>'), 'no empty list')
  } finally { setLocale('pt-BR'); await limpa(); await rm(raiz, { recursive: true, force: true }) }
})

test('setup screens: changing the plan after review clears the consent; a refused apply keeps the person on the review', async () => {
  const raiz = await mkTestDir('equipe-su2-')
  const { w, limpa } = await monta(raiz, () => ({ result: { bots: [] } }))
  setLocale('en')
  try {
    const api = { plugin: { request: (n: string, a?: unknown) => (w as any).request(n, a) } }
    const su = criaSetup(api, { t, T, dados: () => ({ membros: [] }), aoMudar: () => {}, aoFechar: () => {} })
    const base = join(raiz, 'Team'); await mkdir(base); await writeFile(join(base, 'geral'), 'file in the way')
    su.abre({ sugestao: base }); const st = () => su._estado()
    await su.clique({ suPreset: 'minima' })
    st().entrada.base = base
    st().passo = 'regras'; await su.clique({ su: 'avancar' })
    assert.equal(st().passo, 'revisao')
    st().consent.Birch = true
    const h1 = st().plano.hash
    su.muda(alvo({ suRegra: 'never' }, { checked: true }))
    st().passo = 'regras'; await su.clique({ su: 'avancar' })
    assert.notEqual(st().plano.hash, h1); assert.deepEqual(st().consent, {}, 'plan changed: consent cleared')
    await su.clique({ su: 'aplicar' })
    assert.equal(st().passo, 'revisao'); assert.ok(st().erro && st().resultado.some((r: any) => r.estado === 'bloqueado'))
    assert.equal(await existe(join(raiz, 'cfg', 'equipe.config.json')), false)
  } finally { setLocale('pt-BR'); await limpa(); await rm(raiz, { recursive: true, force: true }) }
})