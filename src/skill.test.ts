import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { mkdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import * as worker from './worker'
import { definirConfig } from './config'
import { interpreta } from './dados'
import { definirIdeLocale } from './i18n'
import { instalarSkill, modeloSkill } from './skill'
import { mkTestDir } from './test-tmp'

definirIdeLocale('en')
definirConfig({ idioma: 'en' })
const existe = (p: string) => stat(p).then(() => true, () => false)
const cabecalho = (md: string) => md.slice(md.indexOf('# '.concat(md.includes('Short request title') ? 'Short' : 'Título curto')), md.indexOf('(o pedido, sem resumir)') >= 0 ? md.indexOf('(o pedido, sem resumir)') : md.indexOf('(the request, unabridged)'))

test('skill: the log header the skill teaches is read by the work log parser, in EN and PT-BR', () => {
  for (const loc of ['en', 'pt-BR'] as const) {
    const md = modeloSkill('/team', loc)
    const exemplo = cabecalho(md)
    const aberto = interpreta('a.md', exemplo.replace(/<[^>]+>/g, 'x').replace('AAAA-MM-DD', '2026-01-15').replace('YYYY-MM-DD', '2026-01-15'))
    assert.equal(aberto.aberto, true, loc); assert.equal(aberto.titulo.length > 0, true)
    const espera = interpreta('b.md', exemplo.replace(/- (Situação|Status): (em andamento|in progress)/, loc === 'en' ? '- Status: waiting\n- Question: ok?' : '- Situação: aguardando\n- Pergunta: ok?'))
    assert.equal(espera.pergunta, 'ok?', loc)
    assert.ok(md.includes('/team/skills/memoria-viva/SKILL.md') && md.startsWith('---\nname: memoria-viva'), 'path of the skill is explained, front matter present')
  }
})

test('skill: text is neutral (no personal names, drives or private projects)', () => {
  for (const loc of ['en', 'pt-BR'] as const) assert.ok(!/G:\/|Drive|rafae|Users[\\/]/i.test(modeloSkill('/team', loc)), loc)
})

test('skill: installs once, shows the path, never overwrites and creates only the skill folder', async () => {
  const raiz = await mkTestDir('equipe-skill-')
  try {
    const base = join(raiz, 'Team')
    await mkdir(base)
    const r = await instalarSkill(base, 'en')
    assert.deepEqual([r.ok, r.jaExistia], [true, false])
    const arq = join(base, 'skills', 'memoria-viva', 'SKILL.md')
    assert.equal(r.caminho, arq.replace(/\\/g, '/'))
    assert.ok((await readFile(arq, 'utf8')).includes('# Work log'))
    await writeFile(arq, 'mine')
    const r2 = await instalarSkill(base, 'pt-BR')
    assert.deepEqual([r2.ok, r2.jaExistia], [true, true]); assert.equal(await readFile(arq, 'utf8'), 'mine')
    const pt = join(raiz, 'Equipe'); await mkdir(pt); await instalarSkill(pt, 'pt-BR')
    assert.ok((await readFile(join(pt, 'skills', 'memoria-viva', 'SKILL.md'), 'utf8')).includes('# Registro de trabalho'))
  } finally { await rm(raiz, { recursive: true, force: true }) }
})

test('skill: refuses missing, relative, system, file and symlinked folders without writing', async () => {
  const raiz = await mkTestDir('equipe-skill-no-')
  try {
    const sistema = process.platform === 'win32' ? 'C:/Windows' : '/etc'
    for (const ruim of [undefined, '', 'relativa/pasta', sistema, join(raiz, 'nao-existe')]) assert.equal((await instalarSkill(ruim, 'en')).ok, false, String(ruim))
    assert.match((await instalarSkill(join(raiz, 'nao-existe'), 'en')).erro!, /does not exist yet/)
    const arquivo = join(raiz, 'arquivo.txt'); await writeFile(arquivo, 'x')
    assert.equal((await instalarSkill(arquivo, 'en')).ok, false)
    const fora = join(raiz, 'fora'), base = join(raiz, 'base'); await mkdir(fora); await mkdir(base)
    const tipo = process.platform === 'win32' ? 'junction' : 'dir'
    try { await symlink(fora, join(base, 'skills'), tipo) } catch { return }
    assert.equal((await instalarSkill(base, 'en')).ok, false, 'a symlinked skills folder is refused')
    assert.equal(await existe(join(fora, 'memoria-viva')), false, 'nothing written outside the team folder')
    const link = join(raiz, 'link'); await symlink(fora, link, tipo)
    assert.equal((await instalarSkill(link, 'en')).ok, false, 'a symlinked team folder is refused')
  } finally { await rm(raiz, { recursive: true, force: true }) }
})

test('skill: the worker request installs and reports in the active language', async () => {
  const raiz = await mkTestDir('equipe-skill-w-')
  process.env.EQUIPE_CONFIG_DIR = join(raiz, 'cfg')
  const w = await mountWorker({ default: (o: Parameters<typeof worker.default>[0]) => worker.iniciar(o, undefined, { orcaJson: async () => ({ result: { bots: [] } }), listaAgentes: async () => [], vigia: false, casa: join(raiz, 'bots') }), deactivate: worker.deactivate }, { host: mockHost({}) })
  try {
    const base = join(raiz, 'Team'); await mkdir(base)
    const r = await w.request('equipe.skill.instalar', { caminho: base })
    assert.deepEqual([r.ok, r.jaExistia], [true, false])
    const falta = await w.request('equipe.skill.instalar', { caminho: join(raiz, 'nada') })
    assert.equal(falta.ok, false); assert.ok(falta.erro)
  } finally { await w.deactivate(); await rm(raiz, { recursive: true, force: true }) }
})