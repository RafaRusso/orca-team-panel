import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { mkdir, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import * as worker from './worker'
import type { BotOrca } from './acompanhar'
import { BOTS, resetarBotsCarregados } from './bots'
import { entradaDoPreset } from './catalogo'
import { definirConfig } from './config'
import { definirIdeLocale } from './i18n'
import { blocoSoul, MARCA_FIM, MARCA_INICIO } from './modelos-setup'
import type { SetupEntrada } from './protocol'
import { copiarSkill } from './skillbot'
import { desfazerSoul, escreverSoul, formaDaSoul, MAX_BACKUPS, novaSoul, previaDesfazer, previaSoul, seguroBot } from './soulbot'
import { mkTestDir } from './test-tmp'

definirIdeLocale('en'); definirConfig({ idioma: 'en' })
const UUID = '11111111-2222-4333-8444-555555555555'
// Exact SOUL Orca writes for a bot offered with --purpose and no --does/--reports (from a real bot, neutral text).
const ORIGINAL = '# Spike\n\nTest bot for the Team Panel setup. Answer in English.\n\n## Never\n\n- Change anything (comments, labels, pull requests, posts anywhere but here) until my owner says I can. I start by reading and reporting only.\n'
const COM_HOW = '# Helper\n\nHelps.\n\n## How I work\n\n- I read first.\n\n## Never\n\n- Change anything until my owner says I can.\n'
const ABS = process.platform === 'win32' ? 'C:/team' : '/team'
const BLOCO = `${MARCA_INICIO}\n## Rule\n\n- Say BANANA.\n${MARCA_FIM}\n`
const BOT: BotOrca = { uuid: UUID, nome: 'Spike', agente: 'kiro' }
const existe = (p: string) => stat(p).then(() => true, () => false)

async function cenario(soul = ORIGINAL) {
  const raiz = await mkTestDir('equipe-soul-')
  const bots = join(raiz, 'bots'), cfg = join(raiz, 'cfg'), pasta = join(bots, 'spike')
  await mkdir(join(pasta, 'skills'), { recursive: true })
  await writeFile(join(pasta, 'bot.json'), JSON.stringify({ id: UUID, members: [] }))
  await writeFile(join(pasta, 'SOUL.md'), soul)
  for (const f of ['AGENTS.md', 'CLAUDE.md', 'MEMORY.md']) await writeFile(join(pasta, f), f)
  return { raiz, bots, cfg, pasta, limpa: () => rm(raiz, { recursive: true, force: true }) }
}
const arvore = async (dir: string): Promise<Record<string, string>> => {
  const out: Record<string, string> = {}
  const anda = async (d: string, rel: string) => { for (const n of await readdir(d, { withFileTypes: true })) { const r = rel ? `${rel}/${n.name}` : n.name; if (n.isDirectory()) await anda(join(d, n.name), r); else out[r] = (await readFile(join(d, n.name))).toString('base64') } }
  await anda(dir, ''); return out
}

test('soul: shape detection (original with or without How I work, marked, edited by the owner)', () => {
  assert.equal(formaDaSoul(ORIGINAL), 'original'); assert.equal(formaDaSoul(COM_HOW), 'original')
  assert.equal(formaDaSoul(ORIGINAL.replace(/\n/g, '\r\n')), 'original')
  assert.equal(formaDaSoul(ORIGINAL.replace('## Never', '## GOLDEN RULE: living memory\n\n- x\n\n## Never')), 'alterado')
  assert.equal(formaDaSoul(ORIGINAL.replace('# Spike', 'Intro\n# Spike')), 'alterado')
  assert.equal(formaDaSoul(ORIGINAL.replace('## Never', BLOCO + '\n## Never')), 'marcado')
})

test('soul: block goes right before the first of "How I work" / "Never"; the rest is identical byte by byte; LF and CRLF kept', () => {
  const r = novaSoul(ORIGINAL, BLOCO, null)
  assert.equal(r.estado, 'novo')
  const t = (r as { texto: string }).texto
  assert.equal(t, ORIGINAL.replace('## Never', `${BLOCO}\n## Never`))
  assert.ok(t.startsWith('# Spike\n\nTest bot for the Team Panel setup. Answer in English.\n\n' + MARCA_INICIO))
  const how = novaSoul(COM_HOW, BLOCO, null) as { texto: string }
  assert.ok(how.texto.indexOf(MARCA_INICIO) < how.texto.indexOf('## How I work'))
  const crlf = ORIGINAL.replace(/\n/g, '\r\n'), rc = novaSoul(crlf, BLOCO, null) as { texto: string }
  assert.ok(!/[^\r]\n/.test(rc.texto), 'all line endings stay CRLF')
  assert.equal(rc.texto.replace(BLOCO.replace(/\n/g, '\r\n') + '\r\n', ''), crlf)
})

test('soul: idempotent; our untouched block is replaced; an edited block or an owner SOUL is blocked; outside text never changes', () => {
  const uma = (novaSoul(ORIGINAL, BLOCO, null) as { texto: string }).texto
  assert.deepEqual(novaSoul(uma, BLOCO, null), { estado: 'igual', texto: uma }, 'same block twice = no change')
  const hash = createHash('sha256').update(BLOCO).digest('hex')
  const outro = BLOCO.replace('BANANA', 'ZEBRA')
  const trocado = novaSoul(uma, outro, hash) as { texto: string }
  assert.equal(trocado.texto, uma.replace('BANANA', 'ZEBRA'), 'only the inside of the markers changes')
  assert.deepEqual(novaSoul(uma, outro, null), { estado: 'bloqueado', motivo: 'bloco-alterado' }, 'no record of our last write = blocked')
  const mexido = uma.replace('Say BANANA.', 'Say APPLE.')
  assert.deepEqual(novaSoul(mexido, outro, hash), { estado: 'bloqueado', motivo: 'bloco-alterado' }, 'block edited by the owner = blocked')
  assert.deepEqual(novaSoul(ORIGINAL.replace('## Never', '## Mine\n\n- x\n\n## Never'), BLOCO, null), { estado: 'bloqueado', motivo: 'alterada' })
  assert.deepEqual(novaSoul(uma + MARCA_FIM, BLOCO, hash).estado, 'bloqueado', 'two end markers = blocked')
})

test('soul write: needs the exact preview hash, backs up outside the bot folder, touches only SOUL.md, and undo restores the original', async () => {
  const c = await cenario()
  try {
    const antes = await arvore(c.pasta)
    const p = await previaSoul(BOT, BLOCO, c.bots, c.cfg)
    assert.equal(p.estado, 'novo'); assert.equal(p.antes, ORIGINAL); assert.ok(p.depois.includes('BANANA'))
    assert.deepEqual(await escreverSoul(BOT, BLOCO, 'wrong-hash', c.bots, c.cfg), { alvo: 'SOUL.md', estado: 'bloqueado', motivo: 'previa-mudou' })
    assert.equal(await readFile(join(c.pasta, 'SOUL.md'), 'utf8'), ORIGINAL)
    assert.deepEqual(await escreverSoul(BOT, BLOCO, p.hash, c.bots, c.cfg), { alvo: 'SOUL.md', estado: 'criado' })
    const depois = await arvore(c.pasta)
    assert.deepEqual(Object.keys(depois).sort(), Object.keys(antes).sort(), 'no new file in the bot folder (no .bak, no tmp)')
    for (const k of Object.keys(antes)) if (k !== 'SOUL.md') assert.equal(depois[k], antes[k], k + ' untouched')
    assert.equal(await readFile(join(c.pasta, 'SOUL.md'), 'utf8'), p.depois)
    const backups = (await readdir(join(c.cfg, 'backups', 'bots', UUID))).filter((n) => n.startsWith('SOUL-'))
    assert.equal(backups.length, 1); assert.equal(await readFile(join(c.cfg, 'backups', 'bots', UUID, backups[0]), 'utf8'), ORIGINAL)
    const de2 = await previaSoul(BOT, BLOCO, c.bots, c.cfg)
    assert.equal(de2.estado, 'igual')
    assert.deepEqual(await escreverSoul(BOT, BLOCO, de2.hash, c.bots, c.cfg), { alvo: 'SOUL.md', estado: 'igual' })
    const novo = BLOCO.replace('BANANA', 'ZEBRA'), p3 = await previaSoul(BOT, novo, c.bots, c.cfg)
    assert.equal(p3.estado, 'novo', 'our own untouched block can be updated')
    assert.equal((await escreverSoul(BOT, novo, p3.hash, c.bots, c.cfg)).estado, 'criado')
    assert.deepEqual(await desfazerSoul(BOT, c.bots, c.cfg), { alvo: 'SOUL.md', estado: 'criado' })
    assert.equal(await readFile(join(c.pasta, 'SOUL.md'), 'utf8'), ORIGINAL, 'undo gives back the original byte by byte')
    assert.equal((await desfazerSoul(BOT, c.bots, c.cfg)).estado, 'bloqueado', 'nothing left to undo')
  } finally { await c.limpa() }
})

test('soul write: the bot editing its SOUL during the write wins (nothing replaced, tmp removed); undo refuses after an edit', async () => {
  const c = await cenario()
  try {
    const p = await previaSoul(BOT, BLOCO, c.bots, c.cfg)
    const r = await escreverSoul(BOT, BLOCO, p.hash, c.bots, c.cfg, { antesDeTrocar: async (soul) => { await writeFile(soul, ORIGINAL + '\n- edited by the bot\n') } })
    assert.deepEqual(r, { alvo: 'SOUL.md', estado: 'bloqueado', motivo: 'mudou-durante' })
    assert.equal(await readFile(join(c.pasta, 'SOUL.md'), 'utf8'), ORIGINAL + '\n- edited by the bot\n')
    assert.ok(!(await readdir(c.pasta)).some((n) => n.endsWith('.tmp')))
    await writeFile(join(c.pasta, 'SOUL.md'), ORIGINAL)
    const p2 = await previaSoul(BOT, BLOCO, c.bots, c.cfg)
    await escreverSoul(BOT, BLOCO, p2.hash, c.bots, c.cfg)
    await writeFile(join(c.pasta, 'SOUL.md'), p2.depois + '\nmore by the owner\n')
    assert.deepEqual(await desfazerSoul(BOT, c.bots, c.cfg), { alvo: 'SOUL.md', estado: 'bloqueado', motivo: 'mudou-fora' }, 'owner changed outside the block: needs the preview')
    const pd = await previaDesfazer(BOT, c.bots, c.cfg)
    assert.deepEqual([pd.estado, pd.mudouFora], ['novo', true])
    assert.equal(pd.depois, ORIGINAL + '\nmore by the owner\n', 'only our block goes; the owner text stays')
    assert.deepEqual(await desfazerSoul(BOT, c.bots, c.cfg, 'wrong'), { alvo: 'SOUL.md', estado: 'bloqueado', motivo: 'mudou-fora' })
    assert.deepEqual(await desfazerSoul(BOT, c.bots, c.cfg, pd.hash), { alvo: 'SOUL.md', estado: 'criado' })
    assert.equal(await readFile(join(c.pasta, 'SOUL.md'), 'utf8'), ORIGINAL + '\nmore by the owner\n')
    // Block edited by the owner: undo says so and changes nothing.
    const p3 = await previaSoul(BOT, BLOCO, c.bots, c.cfg); await escreverSoul(BOT, BLOCO, p3.hash, c.bots, c.cfg)
    const editado = (await readFile(join(c.pasta, 'SOUL.md'), 'utf8')).replace('Say BANANA.', 'Say APPLE.')
    await writeFile(join(c.pasta, 'SOUL.md'), editado)
    assert.deepEqual(await desfazerSoul(BOT, c.bots, c.cfg), { alvo: 'SOUL.md', estado: 'bloqueado', motivo: 'bloco-alterado' })
    assert.equal((await previaDesfazer(BOT, c.bots, c.cfg)).motivo, 'bloco-alterado')
    assert.equal(await readFile(join(c.pasta, 'SOUL.md'), 'utf8'), editado)
  } finally { await c.limpa() }
})

test('soul safety: wrong bot.json id, missing folder, links, non-UTF-8 and owner SOULs are refused without writing', async () => {
  const c = await cenario()
  try {
    assert.deepEqual(await seguroBot({ ...BOT, uuid: '99999999-2222-4333-8444-555555555555' }, c.bots), { ok: false, motivo: 'id-diferente' })
    assert.deepEqual(await seguroBot({ ...BOT, nome: 'Nobody' }, c.bots), { ok: false, motivo: 'sem-pasta' })
    assert.deepEqual(await seguroBot({ ...BOT, nome: '..' }, c.bots), { ok: false, motivo: 'sem-pasta' })
    assert.deepEqual(await seguroBot({ ...BOT, uuid: 'not-a-uuid' }, c.bots), { ok: false, motivo: 'sem-pasta' })
    await writeFile(join(c.pasta, 'SOUL.md'), Buffer.from([0x23, 0x20, 0xff, 0xfe, 0x0a]))
    assert.equal((await previaSoul(BOT, BLOCO, c.bots, c.cfg)).motivo, 'nao-utf8')
    const dono = ORIGINAL.replace('## Never', '## GOLDEN RULE: living memory\n\n- mine\n\n## Never')
    await writeFile(join(c.pasta, 'SOUL.md'), dono)
    const p = await previaSoul(BOT, BLOCO, c.bots, c.cfg)
    assert.deepEqual([p.estado, p.motivo], ['bloqueado', 'alterada'])
    assert.equal(await readFile(join(c.pasta, 'SOUL.md'), 'utf8'), dono)
    const tipo = process.platform === 'win32' ? 'junction' : 'dir'
    const fora = join(c.raiz, 'fora'); await mkdir(fora); await writeFile(join(fora, 'bot.json'), JSON.stringify({ id: UUID })); await writeFile(join(fora, 'SOUL.md'), ORIGINAL)
    try { await symlink(fora, join(c.bots, 'linked'), tipo) } catch { return }
    assert.deepEqual(await seguroBot({ ...BOT, nome: 'Linked' }, c.bots), { ok: false, motivo: 'link' })
    assert.equal((await copiarSkill({ ...BOT, nome: 'Linked' }, 'memoria-viva', 'x', c.bots)).estado, 'bloqueado')
  } finally { await c.limpa() }
})

test('soul backups: at most MAX_BACKUPS per bot (oldest go first), private mode; the tmp name is random and keeps the SOUL permissions', async () => {
  const c = await cenario()
  try {
    if (process.platform !== 'win32') { const { chmod } = await import('node:fs/promises'); await chmod(join(c.pasta, 'SOUL.md'), 0o640) }
    const vistos: string[] = []
    for (let i = 0; i < MAX_BACKUPS + 3; i++) {
      const bloco = BLOCO.replace('BANANA', 'B' + i), p = await previaSoul(BOT, bloco, c.bots, c.cfg)
      const r = await escreverSoul(BOT, bloco, p.hash, c.bots, c.cfg, { antesDeTrocar: async () => { vistos.push(...(await readdir(c.pasta)).filter((n) => n.endsWith('.tmp'))) } })
      assert.equal(r.estado, 'criado', JSON.stringify(r))
    }
    const backups = (await readdir(join(c.cfg, 'backups', 'bots', UUID))).filter((n) => n.startsWith('SOUL-')).sort()
    assert.equal(backups.length, MAX_BACKUPS)
    assert.ok((await readFile(join(c.cfg, 'backups', 'bots', UUID, backups.at(-1)!), 'utf8')).includes('B' + (MAX_BACKUPS + 1)), 'the newest are kept')
    assert.equal(await readFile(join(c.cfg, 'backups', 'bots', UUID, backups[0]), 'utf8'), ORIGINAL, 'the SOUL before the first write is always kept')
    assert.equal(new Set(vistos).size, vistos.length, 'tmp names never repeat')
    for (const n of vistos) assert.match(n, /^\.SOUL\.md\.[0-9a-f]{32}\.tmp$/)
    if (process.platform !== 'win32') {
      assert.equal((await stat(join(c.pasta, 'SOUL.md'))).mode & 0o777, 0o640, 'SOUL keeps its permissions')
      assert.equal((await stat(join(c.cfg, 'backups', 'bots', UUID, backups[0]))).mode & 0o777, 0o600, 'backups are private')
    }
  } finally { await c.limpa() }
})

test('skills copy (optional extra): wx, an existing file is kept, a linked skills folder is refused, nothing else is written', async () => {
  const c = await cenario()
  try {
    assert.equal((await copiarSkill(BOT, 'memoria-viva', 'v1', c.bots)).estado, 'criado')
    assert.equal(await readFile(join(c.pasta, 'skills', 'memoria-viva', 'SKILL.md'), 'utf8'), 'v1')
    assert.deepEqual(await copiarSkill(BOT, 'memoria-viva', 'v2', c.bots), { alvo: 'skills/memoria-viva/SKILL.md', estado: 'mantido', motivo: 'existe' })
    assert.equal(await readFile(join(c.pasta, 'skills', 'memoria-viva', 'SKILL.md'), 'utf8'), 'v1')
    assert.equal((await copiarSkill(BOT, 'outra' as never, 'x', c.bots)).estado, 'bloqueado')
    await mkdir(join(c.pasta, 'skills', 'minha')); await writeFile(join(c.pasta, 'skills', 'minha', 'SKILL.md'), 'mine')
    await copiarSkill(BOT, 'chamar', 'c', c.bots)
    assert.equal(await readFile(join(c.pasta, 'skills', 'minha', 'SKILL.md'), 'utf8'), 'mine', 'owner skills untouched')
  } finally { await c.limpa() }
})

test('soul block from the plan: rules plus skill pointers to the team folder (the bot reads the SOUL, not always skills/)', () => {
  const e: SetupEntrada = { ...entradaDoPreset('completa', 'en'), base: ABS, usuario: 'Ana', grupoPadrao: 'Software' }
  const b = blocoSoul(e, e.grupos[1])!
  assert.ok(b.includes('## Skills (team)') && b.includes(`${ABS}/skills/memoria-viva/SKILL.md`) && b.includes(`${ABS}/skills/chamar/SKILL.md`))
  assert.ok(b.startsWith(MARCA_INICIO) && b.endsWith(MARCA_FIM + '\n'))
  assert.equal(novaSoul(ORIGINAL, b, null).estado, 'novo')
})

async function monta(raiz: string, lerOrca: (a: string[]) => Promise<any>) {
  process.env.EQUIPE_CONFIG_DIR = join(raiz, 'cfg'); process.env.TEAM_PANEL_BOTS_DIR = join(raiz, 'bots'); process.env.TEAM_PANEL_HOME = join(raiz, 'home')
  definirConfig({}); resetarBotsCarregados(); for (const k of Object.keys(BOTS)) delete BOTS[k]
  const w = await mountWorker({ default: (o: Parameters<typeof worker.default>[0]) => worker.iniciar(o, undefined, { orcaJson: lerOrca, listaAgentes: async () => [], vigia: false, casa: join(raiz, 'bots') }), deactivate: worker.deactivate }, { host: mockHost({}) })
  return { w, limpa: async () => { await w.deactivate(); delete process.env.TEAM_PANEL_BOTS_DIR; delete process.env.TEAM_PANEL_HOME } }
}

test('worker: preview → complete needs the permission and the hash; copy mode adds the skill; undo; nothing logged from the SOUL', async () => {
  const c = await cenario()
  const lista = { result: { bots: [{ id: UUID, name: 'Spike', agent: 'kiro' }] } }
  const { w, limpa } = await monta(c.raiz, async (a) => a[0] === 'agent' ? { result: { agents: [] } } : lista)
  try {
    const p = await w.request('equipe.setup.preset', { preset: 'minima', locale: 'en' })
    const e = { ...p.entrada, base: join(c.raiz, 'Team'), bots: [{ nome: 'Spike', grupo: 'geral', agente: '', faz: 'Test bot' }], skills: [{ id: 'memoria-viva', modo: 'copia' }] }
    const pv = await w.request('equipe.setup.previa', { entrada: e, bot: 'Spike' })
    assert.equal(pv.ok, true, pv.erro); assert.equal(pv.estado, 'novo'); assert.ok(pv.depois.includes('GOLDEN RULE'))
    const semOk = await w.request('equipe.setup.completar', { entrada: e, bot: 'Spike', hashPrevia: pv.hash, permitido: false })
    assert.deepEqual([semOk.ok, /permission box/.test(semOk.erro)], [false, true])
    assert.equal(await readFile(join(c.pasta, 'SOUL.md'), 'utf8'), ORIGINAL)
    const r = await w.request('equipe.setup.completar', { entrada: e, bot: 'Spike', hashPrevia: pv.hash, permitido: true })
    assert.equal(r.ok, true, r.erro)
    assert.deepEqual(r.resultado.map((x: any) => [x.alvo, x.estado]), [['SOUL.md', 'criado'], ['skills/memoria-viva/SKILL.md', 'criado']])
    assert.ok((await readFile(join(c.pasta, 'SOUL.md'), 'utf8')).includes('GOLDEN RULE'))
    const outro = await w.request('equipe.setup.completar', { entrada: { ...e, regras: [{ id: 'never' }] }, bot: 'Spike', hashPrevia: pv.hash, permitido: true })
    assert.equal(outro.ok, false, 'a different plan with the old hash is refused')
    assert.ok(w.logs.every((l: string) => !l.includes('GOLDEN') && !l.includes('Test bot')))
    assert.deepEqual(await w.request('equipe.setup.desfazer', { bot: 'Spike' }), { ok: true, restaurado: true })
    assert.equal(await readFile(join(c.pasta, 'SOUL.md'), 'utf8'), ORIGINAL)
    const fora = await w.request('equipe.setup.previa', { entrada: e, bot: 'Ghost' })
    assert.equal(fora.ok, false)
    assert.equal(await existe(join(c.pasta, 'SOUL.md.bak')), false)
  } finally { await limpa(); await c.limpa() }
})
