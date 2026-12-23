import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as worker from './worker'
import { argsEnvio } from './agentes'
import { definirConfig } from './config'
import { definirIdeLocale } from './i18n'
import { encolheQuadro, LIMITE_QUADRO } from './limites'
import { TEMPOS } from './padroes'
import type { Membro, Quadro } from './protocol'

process.env.EQUIPE_CONFIG_DIR = join(tmpdir(), 'equipe-quadro-' + process.pid)
definirIdeLocale('en'); definirConfig({ idioma: 'en' })

const trabalho = (i: number) => ({ arquivo: `2026-01-01-0000${i}-host-a-${i}.md`, titulo: 'Fix the login page #' + i, situacao: 'in progress', aberto: true, parado: false, mexido: i, chamadoPor: 'Ana', pergunta: '', chat: `orca_session_id:00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, pasta: '/work/project', agente: 'Kiro', projeto: 'sample-app', pc: 'HOST', inicio: '2026-01-01 10:00' })
const membro = (n: number, logs: number): Membro => { const t = Array.from({ length: logs }, (_, i) => trabalho(i)); return { id: `bot-${n}`, nome: `Bot ${n}`, lado: 'geral', bot: true, total: logs, ativos: t, fluxo: t, chats: t.map(({ chat, aberto, mexido }) => ({ chat, aberto, mexido })), ultimo: t[0] ?? null } }
const quadroGrande = (membros: number, logs: number): Quadro => ({ ok: true, pc: 'HOST', membros: Array.from({ length: membros }, (_, i) => membro(i, logs)) })
const bytes = (q: unknown) => Buffer.byteLength(JSON.stringify(q))

test('quadro: a huge board is trimmed well under the 60 KB bridge limit, keeping the newest entries', () => {
  const grande = quadroGrande(40, 400)
  assert.ok(bytes(grande) > 60_000 * 10, 'fixture is really large')
  const antes = JSON.stringify(grande)
  const q = encolheQuadro(grande)
  assert.ok(bytes(q) <= LIMITE_QUADRO && bytes(q) < 60_000, `size ${bytes(q)}`)
  assert.equal(JSON.stringify(grande), antes, 'input untouched')
  assert.equal(q.incompleto, true); assert.equal(q.membros.length, 40, 'every member stays')
  assert.ok(q.membros[0].chats.length < 400 && q.membros.every((m) => m.id.startsWith('bot-')))
  const pequeno = quadroGrande(3, 5)
  assert.equal(encolheQuadro(pequeno), pequeno, 'a small board is returned as is')
  const medio = encolheQuadro(quadroGrande(8, 300))
  assert.ok(bytes(medio) <= LIMITE_QUADRO); assert.ok(medio.membros[0].chats.every((c, i) => c.mexido === i), 'kept entries are the first ones, in the original order')
  assert.ok(bytes(encolheQuadro(quadroGrande(150, 50))) < 60_000, 'many members also fit')
})

test('envio: the reply is one --text=<reply> argument, so text starting with -- is not read as an option', () => {
  for (const texto of ['--', '--x', '-', '--json', 'a "b" & $(c)\nline 2', 'plain']) {
    const a = argsEnvio('orca_session_id:abc', texto)
    assert.deepEqual(a, ['agent', 'send', '--id', 'orca_session_id:abc', `--text=${texto}`, '--json'])
    assert.equal(a.length, 6, 'the reply never adds arguments')
  }
})

async function monta(quadros: (() => Promise<Quadro>)[]) {
  const raiz = await mkdtemp(join(tmpdir(), 'equipe-quadro-w-'))
  let n = 0
  const w = await mountWorker({ default: (o: Parameters<typeof worker.default>[0]) => worker.iniciar(o, undefined, { orcaJson: async () => ({ result: { bots: [] } }), listaAgentes: async () => [], quadro: (async () => quadros[Math.min(n++, quadros.length - 1)]()) as any, vigia: false, casa: join(raiz, 'bots') }), deactivate: worker.deactivate }, { host: mockHost({}) })
  return { w, limpa: async () => { await w.deactivate(); await rm(raiz, { recursive: true, force: true }) } }
}
const bom = (nome = 'ok'): Quadro => ({ ok: true, pc: 'HOST', membros: [{ ...membro(1, 1), nome }] })
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms))

test('quadro: a slow first read answers "loading" at the deadline, then delivers the board when it finishes', async () => {
  const antes = TEMPOS.quadroPrazo; TEMPOS.quadroPrazo = 40
  const { w, limpa } = await monta([async () => { await espera(250); return bom('lento') }])
  try {
    const a = await w.request('equipe.quadro')
    assert.deepEqual([a.ok, a.lendo, a.membros.length], [false, true, 0])
    assert.ok(w.logs.some((l: string) => l.includes('leitura lenta')))
    await espera(400)
    const b = await w.request('equipe.quadro')
    assert.deepEqual([b.ok, b.membros[0].nome], [true, 'lento'])
  } finally { TEMPOS.quadroPrazo = antes; await limpa() }
})

test('quadro: after a good read, a slow, failing or not-ok read shows the last board with a short warning', async () => {
  const antes = TEMPOS.quadroPrazo; TEMPOS.quadroPrazo = 40
  const { w, limpa } = await monta([
    async () => bom('primeiro'),
    async () => { throw Object.assign(new Error('EBUSY C:/secret/folder'), { code: 'EBUSY' }) },
    async () => ({ ok: false, erro: 'folder gone C:/secret/folder', pc: 'HOST', membros: [] }),
    async () => { await espera(250); return bom('tarde') }
  ])
  try {
    assert.equal((await w.request('equipe.quadro')).membros[0].nome, 'primeiro')
    const falhou = await w.request('equipe.quadro')
    assert.deepEqual([falhou.ok, falhou.membros[0].nome, falhou.aviso], [true, 'primeiro', 'Team folder slow or unavailable: showing the last reading.'])
    const naoOk = await w.request('equipe.quadro')
    assert.deepEqual([naoOk.ok, naoOk.membros[0].nome, naoOk.aviso?.includes('last reading')], [true, 'primeiro', true])
    const lento = await w.request('equipe.quadro')
    assert.deepEqual([lento.ok, lento.membros[0].nome, lento.aviso?.includes('last reading')], [true, 'primeiro', true])
    assert.ok(w.logs.every((l: string) => !l.includes('secret')), 'logs carry no paths or messages: ' + w.logs.join('|'))
    assert.ok(w.logs.some((l: string) => l.includes('EBUSY')), 'the error code is logged')
  } finally { TEMPOS.quadroPrazo = antes; await limpa() }
})

test('quadro: with no earlier board, a failed read shows a clear localized error (EN and PT-BR), never an empty board', async () => {
  const { w, limpa } = await monta([async () => { throw new Error('boom') }])
  try {
    const en = await w.request('equipe.quadro')
    assert.deepEqual([en.ok, en.erro], [false, 'The panel could not read the team data. Will retry.'])
    definirIdeLocale('pt-BR'); definirConfig({ idioma: 'pt-BR' })
    const pt = await w.request('equipe.quadro')
    assert.equal(pt.erro, 'O painel não conseguiu ler os dados da equipe. Vou tentar de novo.')
  } finally { definirIdeLocale('en'); definirConfig({ idioma: 'en' }); await limpa() }
})

test('quadro: the board that reaches the panel is trimmed even when the read returns thousands of logs', async () => {
  const { w, limpa } = await monta([async () => quadroGrande(30, 500)])
  try {
    const q = await w.request('equipe.quadro')
    assert.equal(q.ok, true); assert.ok(bytes(q) < 60_000, `size ${bytes(q)}`)
  } finally { await limpa() }
})

test('panel: board requests ask for a longer timeout and a failed read keeps the last board on screen', async () => {
  const { readFile } = await import('node:fs/promises')
  const js = await readFile(join(process.cwd(), 'panel', 'equipe.js'), 'utf8'), pad = await readFile(join(process.cwd(), 'panel', 'padroes.js'), 'utf8')
  assert.ok(/quadroTimeoutMs: 120_000/.test(pad))
  assert.ok(js.includes("'equipe.quadro', {}, { timeoutMs: PADROES.quadroTimeoutMs }") && js.includes("'equipe.conversa', de.alvo, { timeoutMs: PADROES.quadroTimeoutMs }"))
  assert.ok(js.includes('T.mostrandoUltima') && js.includes('dados?.lendo'), 'loading and last-board warning are rendered')
})