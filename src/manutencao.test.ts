// "Update skills and rules" on a team made by the 1.2.0 Configure: no saved setup, version 1 skills and SOUL blocks.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import * as worker from './worker'
import { BOTS, definirBots, resetarBotsCarregados } from './bots'
import { definirConfig, gravarConfig, limpaConfig } from './config'
import { definirIdeLocale } from './i18n'
import { regrasDoBloco } from './manutencao'
import { skillChamarV1 } from './modelos-setup'
import { modeloSkill } from './skill'
import { escreverSoul, previaSoul } from './soulbot'
import { mkTestDir } from './test-tmp'

definirIdeLocale('en')
const UUID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const existe = (p: string) => stat(p).then(() => true, () => false)
const ORIGINAL = (nome: string) => `# ${nome}\n\nOrchestrates.\n\n## Never\n\n- Change anything until my owner says I can.\n`
// The block 1.2.0 wrote (template version 1): golden rule and Never, no coordinator rule.
const BLOCO_V1 = (base: string) => `<!-- team-panel:inicio v1 -->\n## GOLDEN RULE: living memory\n\n- Before any other action, open your log entry following \`${base}/skills/memoria-viva/SKILL.md\`.\n\n## Team\n\nOn every work request, follow \`${base}/skills/chamar/SKILL.md\`.\n\n## Never (team)\n\n- Never write passwords.\n<!-- team-panel:fim -->\n`

async function equipe120() {
  const raiz = await mkTestDir('equipe-manut-')
  const base = join(raiz, 'Team').replace(/\\/g, '/'), cfg = join(raiz, 'cfg'), bots = join(raiz, 'bots')
  process.env.EQUIPE_CONFIG_DIR = cfg; process.env.TEAM_PANEL_HOME = join(raiz, 'home'); process.env.TEAM_PANEL_BOTS_DIR = bots
  for (const g of ['personal', 'work']) await mkdir(join(base, g, 'personas'), { recursive: true })
  await writeFile(join(base, 'work', 'personas', 'brock.md'), '# Brock\n')
  await mkdir(join(base, 'skills', 'memoria-viva'), { recursive: true }); await mkdir(join(base, 'skills', 'chamar'), { recursive: true })
  await writeFile(join(base, 'skills', 'memoria-viva', 'SKILL.md'), modeloSkill(base, 'en'))
  await writeFile(join(base, 'skills', 'chamar', 'SKILL.md'), skillChamarV1({ locale: 'en' }))
  await writeFile(join(base, 'kit-instalado.json'), JSON.stringify({ origem: 'team-panel', versaoModelos: 1, preset: 'completa', idioma: 'en', grupos: ['personal', 'work'], skills: ['memoria-viva', 'chamar'] }))
  const c = limpaConfig({ idioma: 'en', baseDir: base, lados: [{ id: 'personal', nome: 'Personal', emoji: '', pistas: [] }, { id: 'work', nome: 'Work', emoji: '', pistas: [] }], bots: { rowan: 'work', oak: 'work' }, assistente: { passo: 9, concluido: true } })
  await gravarConfig(c, cfg); definirConfig(c)
  for (const [n, nome] of [[1, 'Rowan'], [2, 'Oak']] as const) {
    const p = join(bots, nome.toLowerCase()); await mkdir(p, { recursive: true })
    await writeFile(join(p, 'bot.json'), JSON.stringify({ id: UUID(n) })); await writeFile(join(p, 'SOUL.md'), ORIGINAL(nome))
  }
  // Rowan: block written by Team Panel 1.2.0 (recorded). Oak: block pasted and edited by hand (no record).
  const rowan = { uuid: UUID(1), nome: 'Rowan', agente: 'kiro' }
  const pv = await previaSoul(rowan, BLOCO_V1(base), bots, cfg); assert.equal((await escreverSoul(rowan, BLOCO_V1(base), pv.hash, bots, cfg)).estado, 'criado')
  await writeFile(join(bots, 'oak', 'SOUL.md'), ORIGINAL('Oak').replace('## Never', BLOCO_V1(base).replace('Never write passwords.', 'Mine.') + '\n## Never'))
  resetarBotsCarregados(); for (const k of Object.keys(BOTS)) delete BOTS[k]
  const lista = { result: { bots: [{ id: UUID(1), name: 'Rowan', agent: 'kiro' }, { id: UUID(2), name: 'Oak', agent: 'kiro' }] } }
  const w = await mountWorker({ default: (o: Parameters<typeof worker.default>[0]) => worker.iniciar(o, undefined, { orcaJson: async (a: string[]) => a[0] === 'agent' ? { result: { agents: [] } } : lista, listaAgentes: async () => [], vigia: false, casa: bots }), deactivate: worker.deactivate }, { host: mockHost({}) })
  return { raiz, base, cfg, bots, w, limpa: async () => { await w.deactivate(); delete process.env.TEAM_PANEL_HOME; delete process.env.TEAM_PANEL_BOTS_DIR; await rm(raiz, { recursive: true, force: true }) } }
}

test('maintenance: rules are recognized from an existing SOUL block (EN and PT-BR titles)', () => {
  assert.deepEqual(regrasDoBloco(BLOCO_V1('/t')), ['memoria-viva', 'chamar', 'never'])
  assert.deepEqual(regrasDoBloco('<!-- team-panel:inicio v1 -->\n## REGRA DE OURO: x\n## Base sempre atualizada\n<!-- team-panel:fim -->'), ['memoria-viva', 'base-atualizada'])
  assert.deepEqual(regrasDoBloco('# nothing'), [])
})

test('maintenance on a 1.2.0 team: one click updates skills, installs the global ones and the SOUL block, without the assistant; undo restores', async () => {
  const x = await equipe120()
  try {
    const { w, base, bots, raiz } = x
    assert.deepEqual(await w.request('equipe.manutencao.estado'), { ok: true, disponivel: true, novo: true }, 'panel notice: newer templates')
    const p = await w.request('equipe.manutencao.plano')
    assert.equal(p.ok, true, p.erro)
    const por = (alvo: string) => p.itens.find((i: any) => i.alvo === alvo)
    assert.equal(por('skills/memoria-viva/SKILL.md').estado, 'atualizar'); assert.equal(por('skills/chamar/SKILL.md').estado, 'atualizar')
    assert.equal(por('~/.agents/skills/chamar/SKILL.md').estado, 'novo')
    assert.equal(por('Rowan: SOUL.md').estado, 'atualizar'); assert.ok(por('Rowan: SOUL.md').previa.includes('I am a coordinator'))
    assert.equal(por('Oak: SOUL.md').estado, 'bloqueado'); assert.ok(por('Oak: SOUL.md').textoNovo.includes('<!-- team-panel:inicio v2 -->'), 'edited block: text to paste')
    assert.ok(Buffer.byteLength(JSON.stringify(p)) < 55_000)
    assert.equal(await readFile(join(base, 'skills', 'chamar', 'SKILL.md'), 'utf8'), skillChamarV1({ locale: 'en' }), 'the preview writes nothing')
    const stale = await w.request('equipe.manutencao.aplicar', { hash: 'old', souls: ['Rowan'] })
    assert.equal(stale.ok, false)
    const r = await w.request('equipe.manutencao.aplicar', { hash: p.hash, souls: ['Rowan'] })
    assert.equal(r.ok, true, r.erro)
    assert.ok((await readFile(join(base, 'skills', 'chamar', 'SKILL.md'), 'utf8')).includes('orca orchestration worker-start'))
    assert.ok(await existe(join(raiz, 'home', '.agents', 'skills', 'chamar', 'SKILL.md')))
    const soul = await readFile(join(bots, 'rowan', 'SOUL.md'), 'utf8')
    assert.ok(soul.includes('<!-- team-panel:inicio v2 -->') && soul.includes('I am a coordinator') && !soul.includes('inicio v1'))
    assert.ok((await readFile(join(bots, 'oak', 'SOUL.md'), 'utf8')).includes('Mine.'), 'edited block untouched')
    assert.deepEqual(await w.request('equipe.manutencao.estado'), { ok: true, disponivel: true, novo: false }, 'notice goes away')
    const de2 = await w.request('equipe.manutencao.plano')
    assert.ok(de2.itens.filter((i: any) => i.tipo !== 'soul' || i.bot === 'Rowan').every((i: any) => i.estado === 'igual'), JSON.stringify(de2.itens.map((i: any) => [i.alvo, i.estado])))
    const u = await w.request('equipe.manutencao.desfazer')
    assert.equal(u.ok, true); assert.ok(u.restaurados >= 4, JSON.stringify(u))
    assert.equal(await readFile(join(base, 'skills', 'chamar', 'SKILL.md'), 'utf8'), skillChamarV1({ locale: 'en' }))
    assert.equal(await existe(join(raiz, 'home', '.agents', 'skills', 'chamar', 'SKILL.md')), false)
    assert.ok((await readFile(join(bots, 'rowan', 'SOUL.md'), 'utf8')).includes('inicio v1'), 'SOUL back to the previous block')
  } finally { await x.limpa() }
})

test('maintenance: a team folder skill edited by the person is kept, and the new text goes next to it', async () => {
  const x = await equipe120()
  try {
    const { w, base } = x
    await writeFile(join(base, 'skills', 'chamar', 'SKILL.md'), '---\nname: chamar\ndescription: mine\n---\nMy own way.\n')
    const p = await w.request('equipe.manutencao.plano')
    const it = p.itens.find((i: any) => i.alvo === 'skills/chamar/SKILL.md')
    assert.equal(it.estado, 'editada'); assert.match(it.motivo, /SKILL\.team-panel-novo\.md/)
    assert.equal((await w.request('equipe.manutencao.aplicar', { hash: p.hash, souls: [] })).ok, true)
    assert.equal(await readFile(join(base, 'skills', 'chamar', 'SKILL.md'), 'utf8'), '---\nname: chamar\ndescription: mine\n---\nMy own way.\n')
    assert.ok((await readFile(join(base, 'skills', 'chamar', 'SKILL.team-panel-novo.md'), 'utf8')).includes('worker-start'))
    assert.ok((await readFile(join(x.bots, 'rowan', 'SOUL.md'), 'utf8')).includes('inicio v1'), 'no tick, no SOUL change')
  } finally { await x.limpa() }
})

test('maintenance screen: one preview, a box per SOUL (unticked), Update and Undo; nothing written before the click', async () => {
  const x = await equipe120()
  const { criaManutencao } = await import('../panel/manutencao.js')
  const { T, setLocale } = await import('../panel/textos.js')
  setLocale('en')
  try {
    const t = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
    let fechou: boolean | null = null
    const api = { plugin: { request: (n: string, a?: unknown) => (x.w as any).request(n, a) } }
    const m = criaManutencao(api, { t, T, aoMudar: () => {}, aoFechar: (v: boolean) => { fechou = v } })
    await m.abre()
    const h = m.html()
    assert.ok(h.includes('Team folder skills') && h.includes('Skills for your agents') && h.includes('Bot SOUL blocks'))
    assert.ok(h.includes('data-mt-soul="Rowan"') && !h.includes('data-mt-soul="Rowan" checked'), 'SOUL box unticked by default')
    assert.ok(h.includes('Text to paste by hand'), 'blocked SOUL offers the text')
    assert.ok((await readFile(join(x.bots, 'rowan', 'SOUL.md'), 'utf8')).includes('inicio v1'))
    m.muda({ dataset: { mtSoul: 'Rowan' }, checked: true })
    await m.clique({ mt: 'aplicar' })
    assert.ok(m.html().includes('Updated.'), m._estado().erro)
    assert.ok((await readFile(join(x.bots, 'rowan', 'SOUL.md'), 'utf8')).includes('inicio v2'))
    await m.clique({ mt: 'desfazer' })
    assert.ok(m.html().includes('Restored'))
    await m.clique({ mt: 'sair' }); assert.equal(fechou, true)
    // Remove the skills Team Panel installed, outside the assistant: preview first, then confirm.
    const r = criaManutencao(api, { t, T, aoMudar: () => {}, aoFechar: () => {} })
    await (x.w as any).request('equipe.manutencao.aplicar', { hash: (await (x.w as any).request('equipe.manutencao.plano')).hash, souls: [] })
    await writeFile(join(x.raiz, 'home', '.agents', 'skills', 'memoria-viva', 'SKILL.md'), 'edited by me')
    await r.abre('remover')
    const hr = r.html()
    assert.ok(hr.includes('Will be removed:') && hr.includes('~/.agents/skills/chamar/SKILL.md') && hr.includes('Will stay') && hr.includes('~/.agents/skills/memoria-viva/SKILL.md'))
    assert.ok(await existe(join(x.raiz, 'home', '.agents', 'skills', 'chamar', 'SKILL.md')), 'preview removes nothing')
    await r.clique({ mt: 'remover' })
    assert.ok(r.html().includes('Removed 1; kept 1.'))
    assert.equal(await existe(join(x.raiz, 'home', '.agents', 'skills', 'chamar', 'SKILL.md')), false)
    assert.equal(await readFile(join(x.raiz, 'home', '.agents', 'skills', 'memoria-viva', 'SKILL.md'), 'utf8'), 'edited by me')
  } finally { setLocale('pt-BR'); await x.limpa() }
})

test('maintenance: without a team made by Configure there is nothing to update', async () => {
  const raiz = await mkTestDir('equipe-manut0-')
  process.env.EQUIPE_CONFIG_DIR = join(raiz, 'cfg'); process.env.TEAM_PANEL_HOME = join(raiz, 'home')
  definirConfig({ idioma: 'en' }); definirBots([])
  const w = await mountWorker({ default: (o: Parameters<typeof worker.default>[0]) => worker.iniciar(o, undefined, { orcaJson: async () => ({ result: { bots: [] } }), listaAgentes: async () => [], vigia: false, casa: join(raiz, 'bots') }), deactivate: worker.deactivate }, { host: mockHost({}) })
  try {
    assert.deepEqual(await w.request('equipe.manutencao.estado'), { ok: true, disponivel: false, novo: false })
    const p = await w.request('equipe.manutencao.plano'); assert.equal(p.ok, false); assert.ok(p.erro)
  } finally { await w.deactivate(); delete process.env.TEAM_PANEL_HOME; await rm(raiz, { recursive: true, force: true }) }
})
