// Migration from an existing team folder: legacy layout, fallback roles, local fallback images, pixel art, and chunked avatars.
// All tests run in temporary directories without modifying any user config.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as worker from './worker'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { mkTestDir } from './test-tmp'
import { BOTS, resetarBotsCarregados } from './bots'
import { definirConfig, limpaConfig } from './config'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
const WEBP = 'data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v02aAA='
const EQUIPE = '# Equipe · A\n\n**Emojis dos títulos:** 🌸 Ana · 🧭 Luis.\n\n## Geral\n\n| Quem | Chame quando |\n|---|---|\n| **ana** · escritora | texto |\n| **luis** | revisão |\n'
const LADOS = [{ id: 'pessoal', nome: 'Pessoal', emoji: '🏠', pistas: ['PESSOAL'] }, { id: 'trabalho', nome: 'Trabalho', emoji: '💼', pistas: ['TRABALHO'] }]
const arvore = async (d: string) => (await readdir(d, { recursive: true })).map((n) => String(n).replace(/\\/g, '/')).sort()

async function baseAntiga() {
  const raiz = await mkTestDir('equipe-mig-'), base = join(raiz, 'base antiga'), imagens = join(raiz, 'minhas imagens')
  for (const l of ['pessoal', 'trabalho']) { await mkdir(join(base, l, 'personas'), { recursive: true }); await mkdir(join(base, l, 'diario'), { recursive: true }); await writeFile(join(base, l, 'equipe.md'), EQUIPE) }
  for (const id of ['ana', 'luis']) await writeFile(join(base, 'pessoal', 'personas', id + '.md'), '# ' + id)
  await mkdir(join(base, 'ferramentas', 'retratos'), { recursive: true })
  await writeFile(join(base, 'ferramentas', 'equipe-painel.json'), JSON.stringify({ v: 1, membros: { 'pessoal/ana': { nome: 'Aninha', emoji: '🌸' } } }))
  await writeFile(join(base, 'ferramentas', 'retratos', 'ana.png'), PNG)
  await mkdir(join(imagens, 'mascote'), { recursive: true })
  await writeFile(join(imagens, 'luis.png'), PNG); await writeFile(join(imagens, 'voce.png'), PNG); await writeFile(join(imagens, 'mascote', 'G1.webp'), Buffer.from(WEBP.split(',')[1], 'base64'))
  delete process.env.TEAM_PANEL_CONFIG_DIR
  process.env.EQUIPE_CONFIG_DIR = join(raiz, 'cfg'); definirConfig({}); for (const k of Object.keys(BOTS)) delete BOTS[k]; resetarBotsCarregados()
  const w = await mountWorker({ default: (orca: Parameters<typeof worker.default>[0]) => worker.iniciar(orca, undefined, { orcaJson: async () => ({ result: { bots: [{ name: 'Bia', agent: 'kiro', specialty: 'Orquestrador do PESSOAL' }] } }), listaAgentes: async () => [], vigia: false, casa: join(raiz, 'bots') }), deactivate: worker.deactivate }, { host: mockHost({}) })
  return { raiz, base, imagens, w }
}
const cfg = (base: string, extra: Record<string, unknown> = {}) => ({ usuario: 'Ana', baseDir: base, lados: LADOS, assistente: { passo: 7, concluido: true }, ...extra })

test('legacy layout folder: assistant detects sides and storage layout without modifying files', async () => {
  const { raiz, base, w } = await baseAntiga()
  const antes = await arvore(base)
  try {
    const v = await w.request('equipe.pasta.validar', { caminho: base })
    assert.deepEqual([v.ok, v.estado, v.ladosEncontrados], [true, 'existente', ['pessoal', 'trabalho']])
    assert.deepEqual(v.layout, { dados: 'ferramentas', painel: 'equipe-painel.json', retratos: 'retratos', extensao: '.png' })
    assert.deepEqual(await arvore(base), antes)
    const nova = join(raiz, 'nova'); await mkdir(join(nova, 'pessoal'), { recursive: true }); await writeFile(join(nova, 'pessoal', 'equipe.md'), EQUIPE)
    assert.equal((await w.request('equipe.pasta.validar', { caminho: nova })).layout.dados, '.equipe')
  } finally { await w.deactivate(); await rm(raiz, { recursive: true, force: true }) }
})

test('legacy layout config: overrides, .png portraits, fallback roles, local fallback images, and pixel art without moving files', async () => {
  const { raiz, base, imagens, w } = await baseAntiga()
  try {
    const layout = { dados: 'ferramentas', painel: 'equipe-painel.json', retratos: 'retratos', extensao: '.png', imagens }
    const g = await w.request('equipe.config.gravar', { config: cfg(base, { pastas: layout, funcoes: { luis: 'Revisor', ana: 'Overridden by equipe.md' }, imagens: { pixelAte: 128 } }) })
    assert.equal(g.ok, true, g.erro)
    assert.deepEqual(g.estado.config.pastas, layout); assert.deepEqual({ ...g.estado.config.funcoes }, { luis: 'Revisor', ana: 'Overridden by equipe.md' })
    const antes = await arvore(base)
    const q = await w.request('equipe.quadro')
    const m = (id: string) => q.membros.find((x: { id: string; lado: string }) => x.id === id && x.lado === 'pessoal')
    assert.deepEqual([m('ana').nome, m('ana').emoji, m('ana').funcao], ['Aninha', '🌸', 'escritora'])
    assert.equal(m('luis').funcao, 'Revisor')
    assert.equal(q.imagemPixelAte, 128)
    assert.ok((await w.request('equipe.foto', { id: 'ana' })).dados.startsWith('data:image/png;base64,'))
    assert.ok((await w.request('equipe.foto', { id: 'luis' })).dados.startsWith('data:image/png;base64,'))
    assert.ok((await w.request('equipe.foto', { id: 'voce' })).dados.startsWith('data:image/png;base64,'))
    assert.equal((await w.request('equipe.foto', { id: 'ninguem' })).dados, null)
    assert.notEqual(m('ana').avatarChave, m('luis').avatarChave)
    assert.deepEqual(await arvore(base), antes)
    assert.deepEqual(await w.request('equipe.editar', { lado: 'pessoal', id: 'ana', nome: 'Aninha 2', imagem: WEBP }), { ok: true })
    const depois = await arvore(base)
    assert.ok(depois.includes('ferramentas/equipe-painel.json') && depois.includes('ferramentas/retratos/pessoal/ana.png') && depois.includes('ferramentas/retratos/ana.png') && !depois.some((n) => n.startsWith('.equipe')), depois.join(','))
    assert.ok((await readFile(join(base, 'ferramentas', 'equipe-painel.json'), 'utf8')).includes('Aninha 2'))
    assert.ok((await w.request('equipe.foto', { id: 'ana' })).dados.startsWith('data:image/webp;base64,'))
    const estado = await w.request('equipe.estado')
    const de_novo = await w.request('equipe.config.gravar', { config: { ...estado.config, assistente: { passo: 7, concluido: true } } })
    assert.deepEqual([de_novo.estado.config.pastas, { ...de_novo.estado.config.funcoes }, de_novo.estado.config.imagens], [layout, { luis: 'Revisor', ana: 'Overridden by equipe.md' }, { pixelAte: 128 }])
    const c = await w.request('equipe.criar', { lado: 'pessoal', nome: 'Caio', funcao: 'x', contexto: 'y', imagem: WEBP })
    assert.equal(c.ok, true, c.erro); assert.ok((await arvore(base)).includes('ferramentas/retratos/pessoal/caio.png'))
  } finally { await w.deactivate(); await rm(raiz, { recursive: true, force: true }) }
})

test('config storage paths: relative segments and valid extensions only; cross-platform imagens path', () => {
  const p = (pastas: unknown, platform: NodeJS.Platform = 'win32') => limpaConfig({ pastas }, platform).pastas
  assert.deepEqual(p({}), { dados: '.equipe', painel: 'painel.json', retratos: 'retratos', extensao: '.img', imagens: '' })
  assert.equal(p({ dados: '../fora' }).dados, '.equipe'); assert.equal(p({ dados: 'a/../b' }).dados, '.equipe'); assert.equal(p({ dados: 'C:/x' }).dados, '.equipe')
  assert.equal(p({ dados: '\\\\servidor\\x' }).dados, '.equipe'); assert.equal(p({ dados: '/etc' }).dados, '.equipe'); assert.equal(p({ dados: 'ferramentas/painel' }).dados, 'ferramentas/painel')
  assert.equal(p({ painel: 'a/b.json' }).painel, 'a-b.json'); assert.equal(p({ extensao: 'png' }).extensao, '.img'); assert.equal(p({ extensao: '.png' }).extensao, '.png')
  assert.equal(p({ imagens: 'relativa' }).imagens, ''); assert.equal(p({ imagens: 'C:/minhas/imagens' }, 'win32').imagens, 'C:\\minhas\\imagens')
  assert.equal(p({ imagens: '/Users/alice/images' }, 'darwin').imagens, '/Users/alice/images')
  assert.equal(p({ imagens: '/home/alice/images' }, 'linux').imagens, '/home/alice/images')
  const c = limpaConfig({ funcoes: { 'ok-id': 'Role', 'Bad Id': 'x', vazio: '  ', longo: 'x'.repeat(101) }, imagens: { pixelAte: 9999 } })
  assert.deepEqual({ ...c.funcoes }, { 'ok-id': 'Role' }); assert.equal(c.imagens.pixelAte, 0)
})

test('large avatar (200 KB): transferred in chunks and reassembled cleanly', async () => {
  const { raiz, base, w } = await baseAntiga()
  try {
    const { randomBytes } = await import('node:crypto')
    const { juntaPedacos } = await import('../panel/fotos.js')
    const grande = Buffer.concat([PNG, randomBytes(200_000)])
    await mkdir(join(raiz, 'bots', 'bia'), { recursive: true }); await writeFile(join(raiz, 'bots', 'bia', 'avatar.png'), grande)
    await w.request('equipe.config.gravar', { config: cfg(base) })
    await w.request('equipe.bots.listar')
    const info = await w.request('equipe.foto', { id: 'bia' })
    assert.equal(info.dados, null); assert.deepEqual([info.grande.tipo, info.grande.bytes], ['png', grande.length])
    assert.equal(info.grande.pedacos, Math.ceil(grande.length / 30_000))
    const partes: string[] = []
    for (let i = 0; i < info.grande.pedacos; i++) { const r = await w.request('equipe.foto.parte', { id: 'bia', i }); assert.ok(r.b64.length < 45_000); assert.equal(r.bytes, grande.length); partes.push(r.b64) }
    assert.deepEqual(Buffer.from(juntaPedacos(partes, grande.length)), grande)
    assert.throws(() => juntaPedacos(partes.slice(1), grande.length), /incompleta/)
    assert.deepEqual(await w.request('equipe.foto.parte', { id: 'bia', i: 999 }), { b64: '', bytes: 0 })
    assert.deepEqual(await w.request('equipe.foto.parte', { id: '../x', i: 0 }), { b64: '', bytes: 0 })
    await writeFile(join(raiz, 'bots', 'bia', 'avatar.png'), PNG)
    assert.ok((await w.request('equipe.foto', { id: 'bia' })).dados.startsWith('data:image/png;base64,'))
  } finally { await w.deactivate(); await rm(raiz, { recursive: true, force: true }) }
})
