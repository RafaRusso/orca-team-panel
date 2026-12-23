// Specialists are identified by (group, id): the same specialist may exist in several groups, each with its own persona, memory,
// work log, portrait and panel overrides. Portraits saved before 1.2.0 (shared, by id) keep working as a fallback.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { hostname } from 'node:os'
import { join } from 'node:path'
import * as worker from './worker'
import { aoVivo } from './agentes'
import { definirBots } from './bots'
import { definirConfig, partesRetrato } from './config'
import { quadro } from './dados'
import { definirIdeLocale } from './i18n'
import { mkTestDir } from './test-tmp'

definirIdeLocale('en')
const LADOS = [{ id: 'pessoal', nome: 'Personal', emoji: '', pistas: ['PESSOAL'] }, { id: 'empresa', nome: 'Work', emoji: '', pistas: ['EMPRESA'] }]
const WEBP = (n: number) => { const b = Buffer.alloc(200 + n); Buffer.from('UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v02aAA=', 'base64').copy(b); return 'data:image/webp;base64,' + b.toString('base64') }
const existe = (p: string) => stat(p).then(() => true, () => false)
const guia = (lado: string) => `# Team · ${lado}\n\n**Title emojis:**\n\n## Software\n\n| Who | Call when |\n|---|---|\n`
const novo = (lado: string, extra: Record<string, unknown> = {}) => ({ lado, nome: 'Brock', funcao: 'Backend', contexto: 'Builds the server side.', ...extra })

async function ambiente() {
  const raiz = await mkTestDir('equipe-esp-')
  const base = join(raiz, 'Team')
  for (const l of ['pessoal', 'empresa']) { await mkdir(join(base, l, 'personas'), { recursive: true }); await writeFile(join(base, l, 'equipe.md'), guia(l)) }
  process.env.EQUIPE_CONFIG_DIR = join(raiz, 'cfg')
  definirConfig({ idioma: 'en', baseDir: base, lados: LADOS, assistente: { passo: 7, concluido: true } })
  definirBots([{ id: 'oak', nome: 'Oak', agente: 'kiro', lado: 'empresa' }])
  const w = await mountWorker({ default: (o: Parameters<typeof worker.default>[0]) => worker.iniciar(o, base), deactivate: worker.deactivate }, { host: mockHost({}) })
  return { raiz, base, w, limpa: async () => { await w.deactivate(); await rm(raiz, { recursive: true, force: true }) } }
}

test('same specialist in two groups: each has its own persona, memory and equipe.md row; twice in one group or with a bot id is refused', async () => {
  const { base, w, limpa } = await ambiente()
  try {
    assert.deepEqual(await w.request('equipe.criar', novo('pessoal')), { ok: true, id: 'brock' })
    assert.deepEqual(await w.request('equipe.criar', novo('empresa', { funcao: 'Backend at work' })), { ok: true, id: 'brock' })
    for (const l of ['pessoal', 'empresa']) {
      assert.ok(await existe(join(base, l, 'personas', 'brock.md')) && await existe(join(base, l, 'memoria', 'Brock.md')), l)
      assert.ok((await readFile(join(base, l, 'equipe.md'), 'utf8')).includes('**brock**'), l)
    }
    assert.ok((await readFile(join(base, 'empresa', 'equipe.md'), 'utf8')).includes('Backend at work'))
    assert.ok(!(await readFile(join(base, 'pessoal', 'equipe.md'), 'utf8')).includes('Backend at work'), 'each group keeps its own text')
    const de2 = await w.request('equipe.criar', novo('pessoal'))
    assert.equal(de2.ok, false, 'same id twice in one group is refused'); assert.ok(de2.erro)
    const bot = await w.request('equipe.criar', novo('pessoal', { nome: 'Oak' }))
    assert.equal(bot.ok, false, 'an id that is a bot stays a bot, in any group')
    const q = await w.request('equipe.quadro')
    assert.deepEqual(q.membros.filter((m: any) => m.id === 'brock').map((m: any) => m.lado).sort(), ['empresa', 'pessoal'])
  } finally { await limpa() }
})

test('portraits and overrides per group, with the pre-1.2.0 shared portrait as a compatible fallback', async () => {
  const { base, w, limpa } = await ambiente()
  try {
    await w.request('equipe.criar', novo('pessoal')); await w.request('equipe.criar', novo('empresa'))
    // Portrait saved by an older version (shared, by id only): both groups still show it.
    const antigo = join(...partesRetrato(base, 'brock'))
    await mkdir(join(antigo, '..'), { recursive: true }); await writeFile(antigo, Buffer.from(WEBP(1).split(',')[1], 'base64'))
    const foto = async (lado?: string) => (await w.request('equipe.foto', { id: 'brock', ...(lado ? { lado } : {}) })).dados as string | null
    const velha = await foto('pessoal')
    assert.ok(velha && velha === await foto('empresa'), 'old shared portrait still valid in both groups')
    // A new photo for one group only changes that group.
    assert.deepEqual(await w.request('equipe.editar', { lado: 'empresa', id: 'brock', imagem: WEBP(50), nome: 'Brock (work)' }), { ok: true })
    assert.notEqual(await foto('empresa'), velha); assert.equal(await foto('pessoal'), velha)
    const q = await w.request('equipe.quadro')
    const m = (l: string) => q.membros.find((x: any) => x.id === 'brock' && x.lado === l)
    assert.deepEqual([m('empresa').nome, m('pessoal').nome], ['Brock (work)', 'Brock'], 'display overrides by group/id')
    assert.notEqual(m('empresa').avatarChave, m('pessoal').avatarChave)
    // Removing the shared old photo from one group would take it from the other: refused with a clear message.
    const tira = await w.request('equipe.editar', { lado: 'pessoal', id: 'brock', removerImagem: true })
    assert.equal(tira.ok, false); assert.match(tira.erro, /shared with the same specialist in another group/)
    assert.ok(await existe(antigo))
    // Removing the group's own photo is fine and falls back to the old shared one.
    assert.deepEqual(await w.request('equipe.editar', { lado: 'empresa', id: 'brock', removerImagem: true }), { ok: true })
    assert.equal(await foto('empresa'), velha)
    // Specialist only in one group: removing deletes the old shared photo too.
    await w.request('equipe.criar', novo('pessoal', { nome: 'Lance' }))
    const antigoLance = join(...partesRetrato(base, 'lance')); await writeFile(antigoLance, Buffer.from(WEBP(2).split(',')[1], 'base64'))
    assert.deepEqual(await w.request('equipe.editar', { lado: 'pessoal', id: 'lance', removerImagem: true }), { ok: true })
    assert.equal(await existe(antigoLance), false)
    assert.ok((await foto()) !== undefined, 'request without the group still answers (older panels)')
  } finally { await limpa() }
})

test('live status: a worker is matched to the specialist of the group of its log entry', async () => {
  const { base, w, limpa } = await ambiente()
  try {
    await w.request('equipe.criar', novo('pessoal')); await w.request('equipe.criar', novo('empresa'))
    const chat = '11111111-2222-4333-8444-555555555555'
    await mkdir(join(base, 'empresa', 'diario', 'brock'), { recursive: true })
    await writeFile(join(base, 'empresa', 'diario', 'brock', '2026-01-01-100000-host-tarefa.md'), `# Task\n\n- Status: in progress\n- Who: Brock · Kiro\n- Called by: Oak\n- Project: app\n- Host: ${hostname()}\n- Started: 2026-01-01 10:00\n- Chat: orca_session_id:${chat}\n\n## Request\n`)
    const q = await quadro(base)
    const vivo = aoVivo([{ id: chat, titulo: 'Brock · Kiro', agente: 'kiro', espaco: '', trabalhando: true }], q)
    assert.deepEqual([...vivo.keys()], ['empresa/brock'], 'the work group, not the personal one')
  } finally { await limpa() }
})
