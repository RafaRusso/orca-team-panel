// Skills installed in the agents' global folders, in a temporary HOME: targets, pointer and full copy, never touching skills of
// another origin, updating our own, refusing links, and undo removing only what Team Panel created.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { mkdir, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import * as worker from './worker'
import { BOTS, resetarBotsCarregados } from './bots'
import { entradaDoPreset } from './catalogo'
import { definirConfig } from './config'
import { definirIdeLocale } from './i18n'
import { textoDaSkill } from './modelos-setup'
import type { SetupEntrada } from './protocol'
import { planoGlobais } from './setup'
import { caminhoPermitido, casaDoUsuario, desfazerSkillsGlobais, destinosDeSkills, instalarSkillsGlobais, MARCA_SKILL, planoSkillsGlobais, previaRemoverSkills, textoGlobal } from './skillsglobais'
import { mkTestDir } from './test-tmp'

definirIdeLocale('en'); definirConfig({ idioma: 'en' })
const existe = (p: string) => stat(p).then(() => true, () => false)
const ABS = process.platform === 'win32' ? 'C:/team' : '/team'
const entrada = (loc: 'en' | 'pt-BR' = 'en', base = ABS): SetupEntrada => ({ ...entradaDoPreset('completa', loc), base, usuario: 'Ana', grupoPadrao: 'Software' })

test('global skills: targets are ~/.agents/skills always and each agent folder only when it exists', async () => {
  const casa = await mkTestDir('equipe-home-')
  try {
    assert.deepEqual((await destinosDeSkills(casa)).map((d) => d.mostrar), ['~/.agents/skills'])
    await mkdir(join(casa, '.kiro')); await mkdir(join(casa, '.codex'))
    assert.deepEqual((await destinosDeSkills(casa)).map((d) => [d.agente, d.mostrar]), [['agents', '~/.agents/skills'], ['kiro', '~/.kiro/skills'], ['codex', '~/.codex/skills']])
    await writeFile(join(casa, '.claude'), 'a file, not a folder')
    assert.ok(!(await destinosDeSkills(casa)).some((d) => d.agente === 'claude'))
    assert.equal(casaDoUsuario({ TEAM_PANEL_HOME: casa }), casa)
    assert.ok(casaDoUsuario({ NODE_TEST_CONTEXT: 'child' }).includes('team-panel-test-home'), 'tests never fall back to the real home')
  } finally { await rm(casa, { recursive: true, force: true }) }
})

test('global skills: pointer keeps name and description, carries the marker and sends to the team folder; full copy is the whole skill', () => {
  for (const loc of ['en', 'pt-BR'] as const) {
    const e = entrada(loc), completo = textoDaSkill('memoria-viva', e)
    const p = textoGlobal('memoria-viva', completo, e.base, 'ponteiro', loc)
    assert.ok(p.startsWith('---\nname: memoria-viva\ndescription: ') && p.includes(MARCA_SKILL) && p.includes(`${ABS}/skills/memoria-viva/SKILL.md`))
    assert.equal(/description: (.*)/.exec(p)![1], /description: (.*)/.exec(completo)![1], 'identical description')
    assert.ok(p.length < 600, 'short pointer')
    const c = textoGlobal('chamar', textoDaSkill('chamar', e), e.base, 'completa', loc)
    assert.ok(c.includes(MARCA_SKILL) && c.length > p.length && c.includes('equipe.md'))
  }
})

test('global skills: install, update our own, skip other origin and links, and undo removes only what we created', async () => {
  const casa = await mkTestDir('equipe-home2-'), cfg = join(casa, 'cfg')
  try {
    await mkdir(join(casa, '.claude'))
    // A skill of another origin with the same name is left alone.
    await mkdir(join(casa, '.claude', 'skills', 'chamar'), { recursive: true }); await writeFile(join(casa, '.claude', 'skills', 'chamar', 'SKILL.md'), '---\nname: chamar\ndescription: mine\n---\nMine.\n')
    const destinos = await destinosDeSkills(casa)
    const e = entrada()
    const skills = (['memoria-viva', 'chamar'] as const).map((id) => ({ id, texto: textoGlobal(id, textoDaSkill(id, e), e.base, 'ponteiro', 'en') }))
    const plano = await planoSkillsGlobais(skills, destinos, cfg)
    assert.deepEqual(plano.map((p) => [p.alvo, p.estado]), [['~/.agents/skills/memoria-viva/SKILL.md', 'novo'], ['~/.agents/skills/chamar/SKILL.md', 'novo'], ['~/.claude/skills/memoria-viva/SKILL.md', 'novo'], ['~/.claude/skills/chamar/SKILL.md', 'pular']])
    const r1 = await instalarSkillsGlobais(plano, cfg, destinos)
    assert.deepEqual(r1.map((x) => x.estado), ['novo', 'novo', 'novo', 'pular'])
    assert.equal(await readFile(join(casa, '.claude', 'skills', 'chamar', 'SKILL.md'), 'utf8'), '---\nname: chamar\ndescription: mine\n---\nMine.\n', 'other origin untouched')
    assert.ok((await readFile(join(casa, '.agents', 'skills', 'memoria-viva', 'SKILL.md'), 'utf8')).includes(MARCA_SKILL))
    // Second run: ours is equal; a changed text updates ours only.
    assert.deepEqual((await planoSkillsGlobais(skills, destinos, cfg)).map((p) => p.estado), ['igual', 'igual', 'igual', 'pular'])
    const novo = skills.map((s) => ({ ...s, texto: s.texto.replace('Read', 'Please read') }))
    const p2 = await planoSkillsGlobais(novo, destinos, cfg)
    assert.deepEqual(p2.map((p) => p.estado), ['atualizar', 'atualizar', 'atualizar', 'pular'])
    await instalarSkillsGlobais(p2, cfg, destinos)
    assert.ok((await readFile(join(casa, '.agents', 'skills', 'chamar', 'SKILL.md'), 'utf8')).includes('Please read'))
    // The owner changes one of ours: undo keeps it; the others are removed (folders we created too).
    await writeFile(join(casa, '.claude', 'skills', 'memoria-viva', 'SKILL.md'), '---\nname: memoria-viva\nteam-panel-managed: true\n---\nedited by me\n')
    const d = await desfazerSkillsGlobais(cfg, destinos)
    assert.deepEqual(d, { removidos: 2, mantidos: 1 })
    assert.equal(await existe(join(casa, '.agents', 'skills', 'memoria-viva')), false)
    assert.ok(await existe(join(casa, '.claude', 'skills', 'memoria-viva', 'SKILL.md')))
    assert.ok(await existe(join(casa, '.claude', 'skills', 'chamar', 'SKILL.md')), 'other origin still there')
    assert.ok(await existe(join(casa, '.agents', 'skills')), 'the agents skills folder itself is never removed')
    // Links on the way are refused.
    const fora = join(casa, 'fora'); await mkdir(fora)
    const tipo = process.platform === 'win32' ? 'junction' : 'dir'
    await rm(join(casa, '.agents', 'skills'), { recursive: true, force: true })
    try { await symlink(fora, join(casa, '.agents', 'skills'), tipo) } catch { return }
    const p3 = await planoSkillsGlobais(skills, await destinosDeSkills(casa), cfg)
    assert.ok(p3.filter((p) => p.agente === 'agents').every((p) => p.estado === 'pular' && p.motivo === 'link'))
    await instalarSkillsGlobais(p3, cfg, await destinosDeSkills(casa))
    assert.deepEqual(await readdir(fora), [], 'nothing written through a link')
  } finally { await rm(casa, { recursive: true, force: true }) }
})

test('global skills in the plan: only with a team folder and the choice; pointer by default; the hash follows the choice', async () => {
  const casa = await mkTestDir('equipe-home3-')
  try {
    const destinos = await destinosDeSkills(casa)
    assert.equal((await planoGlobais(entrada(), destinos)).length, 2, 'both skills, default on')
    assert.equal((await planoGlobais({ ...entrada(), skillsGlobais: { instalar: false, modo: 'ponteiro' } }, destinos)).length, 0)
    assert.equal((await planoGlobais({ ...entrada(), base: '' }, destinos)).length, 0)
    assert.equal((await planoGlobais({ ...entrada(), especialistas: [] }, destinos)).map((x) => x.skill).join(), 'memoria-viva', 'call needs a specialist')
  } finally { await rm(casa, { recursive: true, force: true }) }
})

test('worker: preset shows the targets, review lists the files, Apply installs them after the folder, undo removes them', async () => {
  const raiz = await mkTestDir('equipe-home-w-')
  process.env.EQUIPE_CONFIG_DIR = join(raiz, 'cfg'); process.env.TEAM_PANEL_HOME = join(raiz, 'home'); process.env.TEAM_PANEL_BOTS_DIR = join(raiz, 'bots')
  await mkdir(join(raiz, 'home', '.kiro'), { recursive: true })
  definirConfig({}); resetarBotsCarregados(); for (const k of Object.keys(BOTS)) delete BOTS[k]
  const w = await mountWorker({ default: (o: Parameters<typeof worker.default>[0]) => worker.iniciar(o, undefined, { orcaJson: async (a: string[]) => a[0] === 'agent' ? { result: { agents: [] } } : { result: { bots: [] } }, listaAgentes: async () => [], vigia: false, casa: join(raiz, 'bots') }), deactivate: worker.deactivate }, { host: mockHost({}) })
  try {
    const p = await w.request('equipe.setup.preset', { preset: 'minima', locale: 'en' })
    assert.deepEqual(p.destinosSkills, ['~/.agents/skills', '~/.kiro/skills'])
    assert.deepEqual(p.entrada.skillsGlobais, { instalar: true, modo: 'ponteiro' })
    const e = { ...p.entrada, base: join(raiz, 'Team') }
    const pl = await w.request('equipe.setup.plano', { entrada: e })
    assert.deepEqual(pl.plano.skillsGlobais.map((x: any) => [x.alvo, x.estado]), [['~/.agents/skills/memoria-viva/SKILL.md', 'novo'], ['~/.kiro/skills/memoria-viva/SKILL.md', 'novo']])
    assert.equal(await existe(join(raiz, 'home', '.agents')), false, 'review writes nothing')
    const completa = await w.request('equipe.setup.plano', { entrada: { ...e, skillsGlobais: { instalar: true, modo: 'completa' } } })
    assert.notEqual(completa.plano.hash, pl.plano.hash, 'mode is part of the reviewed plan')
    const r = await w.request('equipe.setup.aplicar', { entrada: e, hashPlano: pl.plano.hash })
    assert.equal(r.ok, true, r.erro)
    assert.ok(r.resultado.some((x: any) => x.alvo === '~/.kiro/skills/memoria-viva/SKILL.md' && x.estado === 'criado'))
    const instalada = await readFile(join(raiz, 'home', '.kiro', 'skills', 'memoria-viva', 'SKILL.md'), 'utf8')
    assert.ok(instalada.includes(join(raiz, 'Team').replace(/\\/g, '/') + '/skills/memoria-viva/SKILL.md'), 'points to the team folder copy')
    assert.ok(await existe(join(raiz, 'Team', 'skills', 'memoria-viva', 'SKILL.md')), 'and that copy exists')
    assert.ok(!JSON.stringify(r.resultado).includes(join(raiz, 'home')), 'paths shown with ~, not the full home')
    assert.deepEqual(await w.request('equipe.setup.desfazerSkills'), { ok: true, removidos: 2, mantidos: 0 })
    assert.equal(await existe(join(raiz, 'home', '.kiro', 'skills', 'memoria-viva')), false)
  } finally { await w.deactivate(); delete process.env.TEAM_PANEL_HOME; delete process.env.TEAM_PANEL_BOTS_DIR; await rm(raiz, { recursive: true, force: true }) }
})

test('hardening: interrupted install is undone; edited own skill kept with the new text beside; forged marker and links refused', async () => {
  const casa = await mkTestDir('equipe-home4-'), cfg = join(casa, 'cfg')
  try {
    const e = entrada()
    const skills = (['memoria-viva', 'chamar'] as const).map((id) => ({ id, texto: textoGlobal(id, textoDaSkill(id, e), e.base, 'ponteiro', 'en') }))
    // Interrupted: ~/.kiro/skills turns into a file between plan and install.
    await mkdir(join(casa, '.kiro'))
    const destinos = await destinosDeSkills(casa)
    const plano = await planoSkillsGlobais(skills, destinos, cfg)
    await writeFile(join(casa, '.kiro', 'skills'), 'not a folder')
    await assert.rejects(() => instalarSkillsGlobais(plano, cfg, destinos))
    const reg = JSON.parse(await readFile(join(cfg, 'skills-globais.json'), 'utf8'))
    assert.ok(reg.itens.some((x: any) => x.estado === 'pendente'), 'the interrupted write is in the record')
    assert.ok(await existe(join(casa, '.agents', 'skills', 'memoria-viva', 'SKILL.md')))
    const pv = await previaRemoverSkills(cfg, destinos)
    assert.ok(pv.remover.includes('~/.agents/skills/memoria-viva/SKILL.md'), JSON.stringify(pv))
    const d = await desfazerSkillsGlobais(cfg, destinos); assert.equal(d.removidos, 2); assert.equal(await existe(join(casa, '.agents', 'skills', 'memoria-viva')), false, 'undo also cleans an interrupted install')
    await rm(join(casa, '.kiro', 'skills'))
    // Our own skill edited by the owner: never overwritten; the new text goes next to it.
    const d2 = await destinosDeSkills(casa)
    await instalarSkillsGlobais(await planoSkillsGlobais(skills, d2, cfg), cfg, d2)
    const meu = join(casa, '.agents', 'skills', 'chamar', 'SKILL.md')
    await writeFile(meu, (await readFile(meu, 'utf8')) + '\nMy note.\n')
    const novos = skills.map((s) => ({ ...s, texto: s.texto + '\nv2\n' }))
    const p = await planoSkillsGlobais(novos, d2, cfg)
    const it = p.find((x) => x.agente === 'agents' && x.skill === 'chamar')!
    assert.deepEqual([it.estado, it.alvo], ['editada', '~/.agents/skills/chamar/SKILL.team-panel-novo.md'])
    await instalarSkillsGlobais(p, cfg, d2)
    assert.ok((await readFile(meu, 'utf8')).includes('My note.'), 'edited file kept')
    assert.ok((await readFile(join(casa, '.agents', 'skills', 'chamar', 'SKILL.team-panel-novo.md'), 'utf8')).includes('v2'))
    // A forged marker in a skill Team Panel did not install is not ours.
    await mkdir(join(casa, '.agents', 'skills2'), { recursive: true })
    const forjada = join(casa, '.codex', 'skills', 'memoria-viva'); await mkdir(forjada, { recursive: true }); await writeFile(join(forjada, 'SKILL.md'), `---\nname: x\n${MARCA_SKILL}\n---\nforged\n`)
    const p3 = await planoSkillsGlobais(skills, await destinosDeSkills(casa), cfg)
    assert.equal(p3.find((x) => x.agente === 'codex' && x.skill === 'memoria-viva')!.estado, 'pular')
    // An agent folder that is a link is listed and refused.
    const fora = join(casa, 'fora'); await mkdir(fora)
    try { await symlink(fora, join(casa, '.claude'), process.platform === 'win32' ? 'junction' : 'dir') } catch { return }
    const d4 = await destinosDeSkills(casa)
    assert.ok(d4.find((x) => x.agente === 'claude')?.link, 'link detected')
    const p4 = await planoSkillsGlobais(skills, d4, cfg)
    assert.ok(p4.filter((x) => x.agente === 'claude').every((x) => x.estado === 'pular' && x.motivo === 'link'))
    await instalarSkillsGlobais(p4, cfg, d4)
    assert.deepEqual(await readdir(fora), [], 'nothing written through the link')
  } finally { await rm(casa, { recursive: true, force: true }) }
})

test('hardening: undo never trusts the record for paths, a corrupt record gives a clear message, a full copy always has the marker', async () => {
  const casa = await mkTestDir('equipe-home5-'), cfg = join(casa, 'cfg')
  try {
    const destinos = await destinosDeSkills(casa)
    const vitima = join(casa, 'important.txt'); await writeFile(vitima, 'keep me')
    const { createHash } = await import('node:crypto')
    await mkdir(cfg, { recursive: true })
    await writeFile(join(cfg, 'skills-globais.json'), JSON.stringify({ v: 1, itens: [{ caminho: vitima, hash: createHash('sha256').update('keep me').digest('hex'), criouPasta: false, estado: 'feito' }] }))
    const pv = await previaRemoverSkills(cfg, destinos)
    assert.deepEqual([pv.remover.length, pv.manter.length], [0, 1]); assert.ok(pv.manter[0].endsWith('important.txt'))
    await desfazerSkillsGlobais(cfg, destinos)
    assert.equal(await readFile(vitima, 'utf8'), 'keep me', 'a path outside the skill folders is never removed')
    assert.ok(!caminhoPermitido(join(casa, '.agents', 'skills', 'memoria-viva', '..', '..', 'x', 'SKILL.md'), destinos))
    assert.ok(caminhoPermitido(join(casa, '.agents', 'skills', 'chamar', 'SKILL.md'), destinos))
    await writeFile(join(cfg, 'skills-globais.json'), '{ not json')
    await assert.rejects(() => planoSkillsGlobais([{ id: 'chamar', texto: 'x' }], destinos, cfg), /cannot be read/)
    await assert.rejects(() => desfazerSkillsGlobais(cfg, destinos), /cannot be read/)
    const semFm = textoGlobal('chamar', 'Just a body without frontmatter.\n', '/t', 'completa', 'en')
    assert.ok(semFm.startsWith('---\nname: chamar\n') && semFm.includes(MARCA_SKILL))
  } finally { await rm(casa, { recursive: true, force: true }) }
})