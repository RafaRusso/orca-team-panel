import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import * as worker from './worker'
import { botsDoOrca, conferePasta, estadoDosBots, lerSetupBots } from './acompanhar'
import { resetarBotsCarregados, BOTS } from './bots'
import { catalogoEspecialistas, entradaDoPreset } from './catalogo'
import { definirConfig, lerConfigDoDisco } from './config'
import { interpreta } from './dados'
import { definirIdeLocale, type Locale } from './i18n'
import { blocoSoul, MARCA_FIM, MARCA_INICIO, textoPadraoDaRegra } from './modelos-setup'
import { comandoOferta, ofertasDoPlano, promptDasOfertas } from './ofertas'
import type { SetupEntrada } from './protocol'
import { aplicarPasta, arquivosDoPlano, montaPlano, validaEntrada } from './setup'
import { agentesInstalados } from './setup-worker'
import { mkTestDir } from './test-tmp'

definirIdeLocale('en'); definirConfig({ idioma: 'en' })
const existe = (p: string) => stat(p).then(() => true, () => false)
const entrada = (preset: 'completa' | 'minima' | 'personalizada', loc: Locale, base = ''): SetupEntrada => ({ ...entradaDoPreset(preset, loc), base, usuario: 'Ana', grupoPadrao: 'Software' })
const arvore = async (dir: string): Promise<string[]> => {
  const saida: string[] = []
  const anda = async (d: string, rel: string) => { for (const n of await readdir(d, { withFileTypes: true }).catch(() => [])) { const r = rel ? `${rel}/${n.name}` : n.name; saida.push(r); if (n.isDirectory()) await anda(join(d, n.name), r) } }
  await anda(dir, ''); return saida.sort()
}
const ABS = process.platform === 'win32' ? 'C:/team' : '/team'
const UUID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

test('setup presets: complete, minimal and custom produce the expected groups, bots, specialists, skills and rules (EN and PT-BR)', () => {
  for (const loc of ['en', 'pt-BR'] as const) {
    const c = entradaDoPreset('completa', loc)
    assert.equal(c.grupos.length, 2)
    assert.deepEqual(c.bots.map((b) => b.nome), ['Birch', 'Kukui', 'Elm', 'Rowan', 'Oak', 'Sycamore', 'Alakazam'])
    assert.deepEqual(c.bots.map((b) => b.grupo), [0, 0, 0, 1, 1, 1, 1].map((i) => c.grupos[i].id))
    assert.ok(/routine|rotina/i.test(c.bots[6].faz) && !/gitlab|gmud|horas|hours/i.test(c.bots[6].faz), 'Alakazam is a generic routine companion')
    assert.equal(c.especialistas.length, 12, 'the six specialists in each group')
    for (const g of c.grupos) assert.deepEqual(c.especialistas.filter((x) => x.grupo === g.id).map((x) => x.id), ['bill', 'brock', 'erika', 'sabrina', 'giovanni', 'lance'])
    assert.deepEqual(c.skills.map((s) => [s.id, s.modo]), [['memoria-viva', 'atalho'], ['chamar', 'atalho']], 'skills as pointer by default')
    assert.deepEqual(c.regras.map((r) => r.id), ['memoria-viva', 'base-atualizada', 'chamar', 'never'])
    const m = entradaDoPreset('minima', loc)
    assert.deepEqual([m.grupos.length, m.bots.length, m.especialistas.length, m.skills.map((s) => s.id), m.regras.map((r) => r.id)], [1, 1, 0, ['memoria-viva'], ['memoria-viva']])
    const p = entradaDoPreset('personalizada', loc)
    assert.deepEqual([p.grupos.length, p.bots.length, p.regras.length], [1, 0, 0])
    assert.equal(catalogoEspecialistas(loc).length, 6)
  }
  assert.equal(entradaDoPreset('completa', 'pt-BR').grupos[0].nome, 'Pessoal'); assert.equal(entradaDoPreset('completa', 'en').grupos[1].nome, 'Work')
})

test('setup templates: no placeholders, undefined, personal paths, private names or company tools in any file of any preset', async () => {
  for (const loc of ['en', 'pt-BR'] as const) for (const preset of ['completa', 'minima', 'personalizada'] as const) {
    const e = entrada(preset, loc, ABS)
    const plano = await montaPlano(e)
    const todo = arquivosDoPlano(e).map((a) => a.conteudo).join('\n') + plano.ofertas.map((o) => o.comando).join('\n') + plano.soul.map((s) => s.texto).join('\n') + plano.regras.map((r) => r.texto).join('\n') + JSON.stringify(catalogoEspecialistas(loc))
    assert.ok(!/\{\{|\}\}|undefined|null\b|NaN/.test(todo), `${preset}/${loc}: leftover placeholder`)
    assert.ok(!/G:\/|C:\\Users|\/Users\/|rafae|Rafael|projectengine|GitLab|GMUD|Aurea|Drive/i.test(todo), `${preset}/${loc}: personal or company text`)
  }
})

test('setup plan: pure (same input, same hash, nothing written), lists every file and changes the hash when the content changes', async () => {
  const raiz = await mkTestDir('equipe-setup-plano-')
  try {
    const base = join(raiz, 'Team')
    const e = entrada('completa', 'en', base)
    const antes = await arvore(raiz)
    const a = await montaPlano(e), b = await montaPlano(JSON.parse(JSON.stringify(e)))
    assert.equal(a.hash, b.hash)
    assert.deepEqual(await arvore(raiz), antes, 'planning never touches the disk')
    const alvos = a.operacoes.map((o) => o.alvo)
    for (const f of ['AGENTS.md', 'README.md', 'kit-instalado.json', 'skills/memoria-viva/SKILL.md', 'skills/chamar/SKILL.md', 'personal/AGENTS.md', 'personal/equipe.md', 'personal/projetos.md', 'personal/HANDOFF.md', 'work/diario', 'work/personas/bill.md']) assert.ok(alvos.includes(f), f)
    assert.ok(alvos.includes('personal/personas/bill.md'), 'each group gets its own copy')
    assert.ok(a.operacoes.every((o) => o.estado === 'novo'))
    assert.equal(a.ofertas.length, 7); assert.equal(a.soul.length, 7)
    const outra = await montaPlano({ ...e, grupos: [{ ...e.grupos[0], nome: 'Home' }, e.grupos[1]] })
    assert.notEqual(outra.hash, a.hash)
    const pt = await montaPlano(entrada('completa', 'pt-BR', base))
    assert.ok(pt.operacoes.some((o) => o.alvo === 'LEIA-ME.md') && pt.operacoes.some((o) => o.alvo === 'pessoal/equipe.md'))
  } finally { await rm(raiz, { recursive: true, force: true }) }
})

test('setup rules: dependencies, unticked rules produce no text, edited text is masked, capped and cannot forge the marker', async () => {
  const sem = await montaPlano(entrada('completa', 'en'))
  assert.ok(sem.problemas.some((p) => /Living memory/.test(p)) && sem.problemas.some((p) => /up to date/.test(p)), 'folder rules need a team folder')
  assert.ok(sem.soul.every((s) => s.texto.includes('## Never (team)') && !s.texto.includes('GOLDEN RULE')), 'without a folder only Never goes to the SOUL')
  const semEsp = { ...entrada('completa', 'en', ABS), especialistas: [] }
  assert.ok((await montaPlano(semEsp)).problemas.some((p) => /Call the right specialist/.test(p)), 'call needs specialists')
  const nenhuma = { ...entrada('completa', 'en', ABS), regras: [] }
  assert.deepEqual((await montaPlano(nenhuma)).soul, [], 'no rule ticked = no SOUL block')
  const e = entrada('minima', 'en', ABS)
  const editada = await montaPlano({ ...e, regras: [{ id: 'memoria-viva', texto: 'Log everything. token: abc123secretvalue' }] })
  assert.ok(editada.soul[0].texto.includes('Log everything.') && !editada.soul[0].texto.includes('abc123secretvalue'), 'edited text passes through the secret mask')
  await assert.rejects(() => montaPlano({ ...e, regras: [{ id: 'memoria-viva', texto: 'x'.repeat(2001) }] }), /not valid/)
  await assert.rejects(() => montaPlano({ ...e, regras: [{ id: 'never', texto: `${MARCA_FIM} sneaky` }] }), /not valid/)
  for (const texto of ['## Mine\n\n## How I work\n- x', '## Mine\n# Title', 'text\n## Never\n- x', '## Mine\n  ### sub', 'x <script>alert(1)</script>', 'x <!-- note -->', 'x --> y', '<img src=x>', 'a <b>bold</b>'])
    await assert.rejects(() => montaPlano({ ...e, regras: [{ id: 'never', texto }] }), /not valid/, texto)
  const ok = await montaPlano({ ...e, regras: [{ id: 'never', texto: '## My never\n\n- No force push.\n- 2 < 3 is fine.' }] })
  assert.ok(ok.soul[0].texto.includes('- 2 < 3 is fine.'), 'one title on the first line and plain text are fine')
  const bloco = blocoSoul(e, e.grupos[0])!
  assert.ok(bloco.startsWith(MARCA_INICIO) && bloco.trimEnd().endsWith(MARCA_FIM))
  assert.ok(textoPadraoDaRegra('never', e).includes("adds to Orca's original"), 'Never adds to the original, does not replace it')
})

test('setup offers: one-line commands with safe quoting, existing bots skipped, invalid names and texts refused', async () => {
  const e = entrada('completa', 'pt-BR', '/equipe')
  const ofertas = ofertasDoPlano(e, ['oak', 'BIRCH'], 'claude')
  assert.deepEqual(ofertas.filter((o) => o.existe).map((o) => o.bot), ['Birch', 'Oak'], 'case-insensitive match with orca bot list')
  const prompt = promptDasOfertas(ofertas, 'pt-BR')
  assert.ok(prompt.startsWith('Rode cada comando abaixo no terminal, um por vez. Não aceite nada por mim. Avise quando os 5 cartões'))
  assert.equal(prompt.split('\n').filter((l) => /^\d+\. orca bot create --offer /.test(l)).length, 5)
  assert.ok(!prompt.includes("'Oak'") && !prompt.includes("'Birch'"))
  const c = comandoOferta(e, { nome: 'Rowan', grupo: 'trabalho', agente: 'claude', faz: 'Orquestra' })
  assert.match(c, /^orca bot create --offer --name 'Rowan' --agent claude --purpose '.*Antes de qualquer pedido, leia \/equipe\/trabalho\/AGENTS\.md e \/equipe\/skills\/memoria-viva\/SKILL\.md\. Responda em português do Brasil\.' --does 'Orquestra'$/)
  assert.equal(c.split("'").length % 2, 1, 'quotes balanced')
  const ruim = (b: Partial<SetupEntrada['bots'][number]>) => () => ofertasDoPlano({ ...e, bots: [{ nome: 'Ana', grupo: 'pessoal', agente: '', faz: 'x', ...b }] }, [], '')
  for (const nome of ["O'Brien", 'a'.repeat(31), '', 'Ana$', 'Ana`x`', 'Ana"', '../x']) assert.throws(ruim({ nome }), /Check|Confira/, nome)
  assert.doesNotThrow(ruim({ nome: 'Ângela 2' })); assert.doesNotThrow(ruim({ nome: 'a'.repeat(30) }))
  for (const faz of ['line\nbreak', 'cost $5', 'it`s', 'say "hi"', "don't", 'x'.repeat(301)]) assert.throws(ruim({ faz }), /Check|Confira/, faz)
  assert.throws(ruim({ agente: 'claude; rm' }), /Check|Confira/)
  assert.throws(() => ofertasDoPlano({ ...e, bots: [{ nome: 'Ana', grupo: 'pessoal', agente: '', faz: 'x' }, { nome: 'ana', grupo: 'trabalho', agente: '', faz: 'y' }] }, [], ''), /Dois bots|Two bots/)
  assert.throws(() => ofertasDoPlano({ ...e, base: "/tmp/it's" }, [], ''), /comandos|commands/)
  assert.doesNotThrow(() => ofertasDoPlano({ ...e, base: 'C:\\Users\\ana\\Team' }, [], ''), 'Windows paths are written with forward slashes')
  assert.throws(() => ofertasDoPlano({ ...e, grupos: [{ ...e.grupos[0], nome: 'Say "hi"' }, e.grupos[1]] }, [], ''), /Confira|Check/)
  // Every quote and apostrophe, including typographic ones that close a string in PowerShell, and command payloads.
  const aspas = ['\u2018', '\u2019', '\u201A', '\u201B', '\u201C', '\u201D', '\u201E', '\u201F', '\u2032', '\u2033', '\u00B4', '\u0060', '\u02BC', '\u02B9', '\uFF07', '\uFF02', '\u00AB', '\u00BB', '\u2039', '\u203A', '\u275B', '\u275C']
  for (const q of aspas) {
    assert.throws(ruim({ faz: `x${q}y` }), /Check|Confira/, 'purpose with U+' + q.codePointAt(0)!.toString(16))
    assert.throws(ruim({ nome: `Ana${q}` }), /Check|Confira/, 'name with U+' + q.codePointAt(0)!.toString(16))
    assert.throws(() => ofertasDoPlano({ ...e, grupos: [{ ...e.grupos[0], nome: `Home${q}` }, e.grupos[1]] }, [], ''), /Check|Confira/)
    assert.throws(() => ofertasDoPlano({ ...e, base: `/tmp/x${q}y` }, [], ''), /comandos|commands/)
  }
  for (const payload of ['x\u2019; Start-Process calc; \u2018', 'x\u2019 + (Invoke-Expression calc) + \u2018', 'a; rm -rf ~', 'a | calc', 'a & calc', 'a > out', '@(calc)', 'a\u00A0b\u200Bc', 'tab\there', 'a\u2028b'])
    assert.throws(ruim({ faz: payload }), /Check|Confira/, payload)
  assert.doesNotThrow(ruim({ faz: 'Orquestra pedidos: lê, decide (e chama) o especialista - ok, sim.' }), 'allowed set: letters, accents, digits, space and - _ . , : ( ) /')
  assert.throws(() => ofertasDoPlano({ ...e, bots: [{ nome: 'Ana', grupo: 'nao-existe', agente: '', faz: 'x' }] }, [], ''), /"Ana".*"nao-existe"/)
  for (const loc of ['en', 'pt-BR'] as const) for (const o of ofertasDoPlano(entrada('completa', loc, ABS), [], 'claude')) assert.match(o.comando, /^orca bot create --offer --name '[^']+' --agent claude --purpose '[^']+' --does '[^']+'$/, 'every preset command stays inside the allowed set')
  assert.equal(promptDasOfertas(ofertasDoPlano(e, e.bots.map((b) => b.nome), ''), 'en'), '', 'nothing to offer: empty prompt')
})

test('setup input validation: groups, ids, folder and specialists', () => {
  const e = entrada('personalizada', 'en', '')
  assert.throws(() => validaEntrada({ ...e, grupos: [] }), /1 to 8 groups/)
  assert.throws(() => validaEntrada({ ...e, grupos: Array.from({ length: 9 }, (_, i) => ({ id: 'g' + i, nome: 'G' + i, emoji: '' })) }), /1 to 8 groups/)
  for (const id of ['Sem', 'sem', 'a b', '', '../x']) assert.throws(() => validaEntrada({ ...e, grupos: [{ id, nome: 'X', emoji: '' }] }), /groups/, id)
  assert.throws(() => validaEntrada({ ...e, grupos: [{ id: 'a', nome: 'A', emoji: '' }, { id: 'a', nome: 'B', emoji: '' }] }), /groups/)
  assert.throws(() => validaEntrada({ ...e, base: 'relative/folder' }))
  assert.throws(() => validaEntrada({ ...e, especialistas: [{ id: 'x', nome: 'X', grupo: 'outro', funcao: 'f', quando: 'q', contexto: 'c' }] }), /specialist/)
  assert.equal(validaEntrada({ ...e, preset: 'weird' }).preset, 'personalizada')
  const g2 = { ...e, grupos: [{ id: 'a', nome: 'A', emoji: '' }, { id: 'b', nome: 'B', emoji: '' }] }
  const esp = (grupo: string) => ({ id: 'x', nome: 'Dani', grupo, funcao: 'f', quando: 'q', contexto: 'c' })
  assert.doesNotThrow(() => validaEntrada({ ...g2, especialistas: [esp('a'), esp('b')] }), 'same specialist in two groups is fine')
  assert.throws(() => validaEntrada({ ...g2, especialistas: [esp('a'), esp('a')] }), /twice in one group/)
})

test('setup apply: creates everything with wx, a second run creates nothing, hand-edited files are kept byte by byte', async () => {
  const raiz = await mkTestDir('equipe-setup-apl-')
  try {
    const base = join(raiz, 'Team')
    const e = validaEntrada(entrada('completa', 'en', base))
    const r1 = await aplicarPasta(e)
    assert.ok(r1.every((r) => r.estado === 'criado'), JSON.stringify(r1.filter((r) => r.estado !== 'criado')))
    for (const f of ['AGENTS.md', 'skills/memoria-viva/SKILL.md', 'skills/chamar/SKILL.md', 'kit-instalado.json', 'personal/HANDOFF.md', 'work/diario']) assert.ok(await existe(join(base, ...f.split('/'))), f)
    const kit = JSON.parse(await readFile(join(base, 'kit-instalado.json'), 'utf8'))
    assert.deepEqual([kit.origem, kit.versaoModelos, kit.grupos], ['team-panel', 2, ['personal', 'work']])
    await writeFile(join(base, 'AGENTS.md'), 'mine\r\n')
    const r2 = await aplicarPasta(e)
    assert.ok(r2.every((r) => r.estado !== 'criado'), 'second run creates nothing')
    assert.equal((await readFile(join(base, 'AGENTS.md'))).toString('latin1'), 'mine\r\n')
    assert.ok(r2.some((r) => r.alvo === 'AGENTS.md' && r.estado === 'mantido'))
    // The skill the setup writes teaches the same header the work-log parser reads.
    const skill = await readFile(join(base, 'skills', 'memoria-viva', 'SKILL.md'), 'utf8')
    const cab = skill.slice(skill.indexOf('# Short request title'), skill.indexOf('(the request, unabridged)')).replace(/<[^>]+>/g, 'x')
    assert.equal(interpreta('a.md', cab).aberto, true)
  } finally { await rm(raiz, { recursive: true, force: true }) }
})

test('setup apply: a file where a folder must go is blocked, and symlinked folders are refused', async () => {
  const raiz = await mkTestDir('equipe-setup-blq-')
  try {
    const base = join(raiz, 'Team'); await mkdir(base); await writeFile(join(base, 'personal'), 'a file')
    const r = await aplicarPasta(validaEntrada(entrada('completa', 'en', base)))
    assert.ok(r.some((x) => x.alvo === 'personal' && x.estado === 'bloqueado') && r.every((x) => x.estado === 'bloqueado'))
    assert.deepEqual(await readdir(base), ['personal'], 'nothing else written')
    assert.equal(await readFile(join(base, 'personal'), 'utf8'), 'a file')
    const { symlink } = await import('node:fs/promises')
    const fora = join(raiz, 'fora'), b2 = join(raiz, 'B2'); await mkdir(fora); await mkdir(b2)
    try { await symlink(fora, join(b2, 'skills'), process.platform === 'win32' ? 'junction' : 'dir') } catch { return }
    const r2 = await aplicarPasta(validaEntrada(entrada('minima', 'en', b2)))
    assert.ok(r2.length && r2.every((x) => x.estado === 'bloqueado') && r2.some((x) => x.alvo === 'skills'), JSON.stringify(r2))
    assert.deepEqual(await readdir(b2), ['skills'], 'preflight: nothing written when something is blocked')
    assert.deepEqual(await readdir(fora), [], 'nothing written through the link')
  } finally { await rm(raiz, { recursive: true, force: true }) }
})

test('accept detection: pending until the name appears, then accepted with the Orca id, folder confirmed by bot.json id', async () => {
  const raiz = await mkTestDir('equipe-setup-acc-')
  try {
    const bots = join(raiz, 'bots')
    await mkdir(join(bots, 'rowan'), { recursive: true }); await writeFile(join(bots, 'rowan', 'bot.json'), JSON.stringify({ id: UUID(1) }))
    await mkdir(join(bots, 'oak'), { recursive: true }); await writeFile(join(bots, 'oak', 'bot.json'), JSON.stringify({ id: UUID(9) }))
    const orca = botsDoOrca({ result: { bots: [{ id: UUID(1), name: 'Rowan', agent: 'claude' }, { id: UUID(2), name: 'Oak', agent: 'kiro' }, { id: UUID(3), name: 'Elm', agent: 'kiro' }] } })
    const plano = [{ nome: 'rowan', grupo: 'work' }, { nome: 'Oak', grupo: 'work' }, { nome: 'Elm', grupo: 'personal' }, { nome: 'Birch', grupo: 'personal' }]
    const e = await estadoDosBots(plano, orca, { rowan: 'work' }, bots)
    assert.deepEqual(e.map((b) => [b.nome, b.etapa, b.lado, b.pasta]), [['Rowan', 'aceito', 'ok', 'ok'], ['Oak', 'aceito', 'pendente', 'id-diferente'], ['Elm', 'aceito', 'pendente', 'ausente'], ['Birch', 'pendente', 'pendente', 'desconhecida']])
    assert.equal(await conferePasta({ uuid: '', nome: 'x', agente: '' }, bots), 'desconhecida')
    assert.throws(() => botsDoOrca({ result: {} }))
  } finally { await rm(raiz, { recursive: true, force: true }) }
})

test('installed agents: default first, invalid ids dropped, Orca failure gives an empty list', async () => {
  assert.deepEqual(await agentesInstalados(async () => ({ result: { agents: [{ id: 'codex' }, { id: 'claude', default: true }, { id: 'bad id' }, { id: 'kiro' }] } })), ['claude', 'codex', 'kiro'])
  assert.deepEqual(await agentesInstalados(async () => { throw new Error('x') }), [])
})

async function monta(raiz: string, lerOrca: (a: string[]) => Promise<any>) {
  process.env.EQUIPE_CONFIG_DIR = join(raiz, 'cfg')
  process.env.TEAM_PANEL_BOTS_DIR = join(raiz, 'bots'); process.env.TEAM_PANEL_HOME = join(raiz, 'home')
  definirConfig({}); resetarBotsCarregados(); for (const k of Object.keys(BOTS)) delete BOTS[k]
  const w = await mountWorker({ default: (o: Parameters<typeof worker.default>[0]) => worker.iniciar(o, undefined, { orcaJson: lerOrca, listaAgentes: async () => [], vigia: false, casa: join(raiz, 'bots') }), deactivate: worker.deactivate }, { host: mockHost({}) })
  return { w, cfg: join(raiz, 'cfg'), limpa: async () => { await w.deactivate(); delete process.env.TEAM_PANEL_BOTS_DIR; delete process.env.TEAM_PANEL_HOME } }
}

test('worker setup: preset → plan → apply writes the folder first and the config only on success; stale plan refused; specialists created', async () => {
  const raiz = await mkTestDir('equipe-setup-w-')
  const lista = { result: { bots: [{ id: UUID(5), name: 'Oak', agent: 'kiro' }] } }
  const { w, cfg, limpa } = await monta(raiz, async (a) => a[0] === 'agent' ? { result: { agents: [{ id: 'claude', default: true }] } } : lista)
  try {
    const p = await w.request('equipe.setup.preset', { preset: 'completa', locale: 'en' })
    assert.equal(p.ok, true); assert.equal(p.catalogo.length, 6); assert.deepEqual(p.agentes, ['claude'])
    const base = join(raiz, 'Team')
    const e = { ...p.entrada, base }
    const pl = await w.request('equipe.setup.plano', { entrada: e })
    assert.equal(pl.ok, true, pl.erro)
    assert.ok(pl.plano.ofertas.find((o: any) => o.bot === 'Oak').existe, 'Oak already exists in Orca')
    assert.ok(pl.plano.ofertas.find((o: any) => o.bot === 'Rowan').comando.includes('--agent claude'), 'default agent = first installed')
    assert.equal(await existe(base), false, 'planning wrote nothing')
    const velho = await w.request('equipe.setup.aplicar', { entrada: { ...e, usuario: 'Bia', grupos: [{ ...e.grupos[0], nome: 'Home' }, e.grupos[1]] }, hashPlano: pl.plano.hash })
    assert.deepEqual([velho.ok, /changed after you reviewed/.test(velho.erro)], [false, true])
    assert.equal(await existe(cfg), false); assert.equal(await existe(base), false)
    const ok = await w.request('equipe.setup.aplicar', { entrada: e, hashPlano: pl.plano.hash })
    assert.equal(ok.ok, true, ok.erro)
    const c = (await lerConfigDoDisco(cfg)).config
    assert.deepEqual([c.baseDir, c.lados.map((l) => l.id), c.bots.oak], [base, ['personal', 'work'], 'work'], 'existing bot assigned to its group')
    assert.ok(ok.resultado.every((r: any) => r.estado !== 'erro'), JSON.stringify(ok.resultado.filter((r: any) => r.estado === 'erro')))
    for (const g of ['personal', 'work']) {
      assert.ok(await existe(join(base, g, 'personas', 'lance.md')) && await existe(join(base, g, 'memoria', 'Lance.md')), g + ': persona and memory of its own')
      assert.ok((await readFile(join(base, g, 'equipe.md'), 'utf8')).includes('**bill**'), g + ': row in equipe.md')
    }
    assert.ok(ok.resultado.some((r: any) => r.alvo === 'work/personas/bill.md' && r.estado === 'criado'))
    const de2 = await w.request('equipe.setup.aplicar', { entrada: e, hashPlano: (await w.request('equipe.setup.plano', { entrada: e })).plano.hash })
    assert.ok(de2.ok && de2.resultado.every((r: any) => r.estado !== 'criado'), 'idempotent')
  } finally { await limpa(); await rm(raiz, { recursive: true, force: true }) }
})

test('worker setup: a folder that cannot be prepared leaves the saved configuration untouched', async () => {
  const raiz = await mkTestDir('equipe-setup-wf-')
  const { w, cfg, limpa } = await monta(raiz, async (a) => a[0] === 'agent' ? { result: { agents: [] } } : { result: { bots: [] } })
  try {
    const base = join(raiz, 'Team'); await mkdir(base); await writeFile(join(base, 'geral'), 'file in the way')
    const p = await w.request('equipe.setup.preset', { preset: 'minima', locale: 'en' })
    const e = { ...p.entrada, base, grupos: [{ id: 'geral', nome: 'General', emoji: '' }], bots: [{ ...p.entrada.bots[0], grupo: 'geral' }] }
    const pl = await w.request('equipe.setup.plano', { entrada: e })
    const r = await w.request('equipe.setup.aplicar', { entrada: e, hashPlano: pl.plano.hash })
    assert.equal(r.ok, false); assert.ok(r.resultado.some((x: any) => x.estado === 'bloqueado'))
    assert.equal(await existe(cfg), false, 'configuration never written')
  } finally { await limpa(); await rm(raiz, { recursive: true, force: true }) }
})

test('worker setup: polling records each accepted bot in its group at once, keeps progress, and a failed read is an error', async () => {
  const raiz = await mkTestDir('equipe-setup-poll-')
  let lista: any = { result: { bots: [] } }, falha = false
  const { w, cfg, limpa } = await monta(raiz, async (a) => { if (falha && a[1] === 'list') throw new Error('offline'); return a[0] === 'agent' ? { result: { agents: [] } } : lista })
  try {
    const base = join(raiz, 'Team')
    const p = await w.request('equipe.setup.preset', { preset: 'completa', locale: 'en' })
    const e = { ...p.entrada, base }
    const pl = await w.request('equipe.setup.plano', { entrada: e })
    assert.equal((await w.request('equipe.setup.aplicar', { entrada: e, hashPlano: pl.plano.hash })).ok, true)
    const pedido = { bots: e.bots.map((b: any) => ({ nome: b.nome, grupo: b.grupo })), forcar: true }
    const r0 = await w.request('equipe.setup.bots', pedido)
    assert.ok(r0.ok && r0.bots.every((b: any) => b.etapa === 'pendente'))
    await mkdir(join(raiz, 'bots', 'rowan'), { recursive: true }); await writeFile(join(raiz, 'bots', 'rowan', 'bot.json'), JSON.stringify({ id: UUID(7) }))
    lista = { result: { bots: [{ id: UUID(7), name: 'Rowan', agent: 'claude', specialty: 'x' }] } }
    const r1 = await w.request('equipe.setup.bots', pedido)
    const rowan = r1.bots.find((b: any) => b.nome === 'Rowan')
    assert.deepEqual([rowan.etapa, rowan.lado, rowan.pasta, rowan.id], ['aceito', 'ok', 'ok', 'rowan'])
    assert.equal((await lerConfigDoDisco(cfg)).config.bots.rowan, 'work', 'config.bots written as soon as the bot appears')
    const q = await w.request('equipe.atualizar')
    assert.equal(q.membros.find((m: any) => m.id === 'rowan').lado, 'work', 'panel organized right away')
    assert.equal((await lerSetupBots(cfg)).bots.find((b) => b.nome === 'Rowan')!.etapa, 'aceito')
    falha = true
    const r2 = await w.request('equipe.setup.bots', pedido)
    assert.deepEqual([r2.ok, r2.bots.length], [false, 0]); assert.ok(r2.erro)
  } finally { await limpa(); await rm(raiz, { recursive: true, force: true }) }
})

test('manifest: no new capability; grants match 1.1.1', async () => {
  const man = JSON.parse(await readFile(join(process.cwd(), 'orca-plugin.json'), 'utf8'))
  assert.equal(man.execution, 'trusted-worker')
  assert.deepEqual(man.capabilities.map((c: any) => c.kind).sort(), ['notifications:show', 'storage:own', 'workspace:read', 'workspace:write'])
})

test('bridge size: the largest plan (Complete, PT-BR, long folder path) stays well under the 60 KB bridge limit', async () => {
  const base = (process.platform === 'win32' ? 'C:/' : '/') + 'a-very-long-folder-name/'.repeat(10) + 'Equipe'
  const p = await montaPlano(entrada('completa', 'pt-BR', base))
  const tam = Buffer.byteLength(JSON.stringify({ ok: true, plano: p }))
  assert.ok(tam < 50_000, `plan size ${tam}`)
})
test('chamar skill (1.2.1): complete and neutral, tells how to open workers in Orca, sealed; SOUL has the coordinator rule', async () => {
  const { textoDaSkill, leSelo, corpoDaSkill, blocoSoul } = await import('./modelos-setup')
  for (const loc of ['en', 'pt-BR'] as const) {
    const e = entrada('completa', loc, ABS)
    const s = textoDaSkill('chamar', e)
    for (const k of ['orca orchestration worker-start', '--spec-file', '--agent', '--worktree new-child', "--worktree 'path:", 'orca bot item add', '--item <n>', 'orca agent installed', '/personas/<id>.md', 'orca orchestration send --to dispatch:', `${ABS}/skills/memoria-viva/SKILL.md`, '--task-title'])
      assert.ok(s.includes(k), `${loc}: ${k}`)
    for (const g of e.grupos) assert.ok(s.includes(`\`${g.id}\``), 'groups listed')
    assert.ok(!/\{\{|rafae|Rafael|G:\/|Drive|projectengine|GitLab|GMUD|Aurea|kiro\b/i.test(s), `${loc}: neutral`)
    assert.deepEqual(leSelo(s), { nossa: true, intacta: true, versao: 2 })
    assert.equal(leSelo(s.replace('Lead', 'Leed').replace('Conduzir', 'Condusir')).intacta, false, 'an edit breaks the seal')
    assert.ok(corpoDaSkill(s).startsWith('---\nname: chamar\ndescription: ') && !corpoDaSkill(s).includes('team-panel-'))
    const bloco = blocoSoul(e, e.grupos[0])!
    assert.ok(bloco.includes('orca orchestration worker-start') && (loc === 'en' ? bloco.includes('I am a coordinator') : bloco.includes('Sou coordenador')), 'coordinator rule in the SOUL')
    assert.ok(bloco.includes('<!-- team-panel:inicio v2 -->'))
  }
})