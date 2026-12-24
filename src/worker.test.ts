import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as worker from './worker'
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import { homedir, hostname, tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { randomBytes } from 'node:crypto'
import { entrada, historico, interpreta, quadro } from './dados'
import { foto, pastasDoOrca, tipoImagem } from './imagens'
import { BOTS, botsForamCarregados, definirBots, idDoBot, interpretaBots, ladoDoBot, resetarBotsCarregados, AGENTE_BOT } from './bots'
import { barra, ciclo, esperas } from './vigia'
import { situacao } from '../panel/fluxo.js'
import { abrir } from './abrir'
import { conversa, interpretaConversa } from './conversa'
import { aoVivo, comando, conferente, interpretaAgentes, TOLERANCIA_MS } from './agentes'

// Configuração dos testes: dois lados de exemplo e uma pasta de configuração temporária (nunca a do usuário).
import { definirConfig } from './config'
import { definirIdeLocale, resolveLocale } from './i18n'
delete process.env.TEAM_PANEL_CONFIG_DIR
process.env.EQUIPE_CONFIG_DIR = join(tmpdir(), 'equipe-cfg-teste-' + process.pid)
definirIdeLocale('pt-BR')
const LADOS_TESTE = [{ id: 'pessoal', nome: 'Pessoal', emoji: '🏠', pistas: ['PESSOAL'] }, { id: 'empresa', nome: 'Empresa', emoji: '💼', pistas: ['EMPRESA'] }]
definirConfig({ idioma: 'pt-BR', usuario: 'Ana', lados: LADOS_TESTE, padroes: { grupo: 'Software', emoji: '👤' } })
// Nos testes a lista de bots é posta à mão; só o painel de verdade pergunta ao Orca.
definirBots([{ id: 'bia', nome: 'Bia', agente: 'kiro', lado: 'pessoal' }, { id: 'kai', nome: 'Kai', agente: 'antigravity', lado: 'pessoal' }, { id: 'eli', nome: 'Eli', agente: 'codex', lado: 'pessoal' }, { id: 'ora', nome: 'Ora', agente: 'kiro', lado: 'empresa' }])

const E = (s: string, t = 'Corrigir login') => `# ${t}\n\n- Situação: ${s}\n- Quem: Beto · Claude\n- Projeto: sample-app\n- PC: WORKSTATION\n- Início: 2026-12-22 00:10\n\n## Pedido\n\n- Situação: em andamento\n`

async function base(): Promise<string> {
  const b = await mkdtemp(join(tmpdir(), 'equipe-'))
  for (const l of ['pessoal', 'empresa']) { await mkdir(join(b, l, 'personas'), { recursive: true }); await writeFile(join(b, l, 'personas', 'beto.md'), 'x') }
  await mkdir(join(b, 'pessoal', 'diario', 'beto'), { recursive: true })
  return b
}

test('lê o cabeçalho e ignora o corpo', () => {
  const t = interpreta('a.md', E('concluído (2026-12-22 00:20)'))
  assert.equal(t.aberto, false); assert.equal(t.agente, 'Claude'); assert.equal(t.projeto, 'sample-app'); assert.equal(t.titulo, 'Corrigir login')
})

test('separa os lados, acha o ativo e marca o esquecido', async () => {
  const b = await base()
  const d = join(b, 'pessoal', 'diario', 'beto')
  await writeFile(join(d, '2026-12-22-001000-host-a-0001.md'), E('em andamento'))
  await writeFile(join(d, '2026-12-22-002000-host-b-0002.md'), E('em andamento', 'Novo'))
  await writeFile(join(d, '2026-12-21-000000-host-c-0003.md'), E('concluído'))
  await writeFile(join(d, 'desktop.ini'), 'lixo')
  const velho = new Date(Date.now() - 5 * 3600_000); await utimes(join(d, '2026-12-22-001000-host-a-0001.md'), velho, velho)
  const q = await quadro(b)
  const p = q.membros.find((m) => m.id === 'beto' && m.lado === 'pessoal')!
  assert.equal(p.total, 3); assert.deepEqual(p.ativos.map((t) => [t.titulo, t.parado]), [['Novo', false], ['Corrigir login', true]])
  assert.deepEqual(p.fluxo.map((t) => t.titulo), ['Novo', 'Corrigir login'], 'quem terminou sai do fluxo')
  assert.equal(q.membros.find((m) => m.id === 'beto' && m.lado === 'empresa')!.total, 0)
  assert.equal(q.membros.filter((m) => m.bot).length, 4)
  assert.equal((await historico('pessoal', 'beto', b)).length, 3)
  await rm(b, { recursive: true })
})

test('recusa caminho fora do diário', async () => {
  for (const [l, i, a] of [['pessoal', '..', 'a.md'], ['..', 'beto', 'a.md'], ['pessoal', 'beto', '../../AGENTS.md'], ['pessoal', 'beto', 'a.txt']]) {
    let recusou = false
    try { await entrada(l, i, a, 'X:/') } catch (e) { recusou = /pedido inválido/i.test((e as Error).message) }
    assert.equal(recusou, true)
  }
  assert.equal(await foto('../bia', undefined, 'X:/'), null); assert.equal(await foto('constructor', undefined, 'X:/'), null)
})

test('avisa quando a pasta da equipe não abre', async () => {
  const q = await quadro(join(tmpdir(), 'nao-existe-equipe')); assert.equal(q.ok, false)
})

test('guarda quem ativou e só lê a pergunta de quem está aguardando', () => {
  const c = (s: string) => `# T\n\n- Situação: ${s}\n- Pergunta: Pode?\n- Quem: Beto · Kiro\n- Chamado por: Ora\n\n## Pedido\n`
  assert.equal(interpreta('a.md', c('aguardando (x)')).chamadoPor, 'Ora'); assert.equal(interpreta('a.md', c('aguardando (x)')).pergunta, 'Pode?')
  assert.equal(interpreta('a.md', c('em andamento')).pergunta, '')
})

test('avisa uma vez por pergunta, e de novo só se perguntarem outra vez', async () => {
  const b = await base()
  const f = join(b, 'pessoal', 'diario', 'beto', '2026-12-22-001000-host-a-0001.md')
  const poe = (h: string) => writeFile(f, E(`aguardando (${h})\n- Pergunta: Pode?`))
  const avisos: string[] = [], barras: string[] = []
  let guardado: unknown = null
  const orca = { log() {}, host: { call: async (m: string, p: any) => {
    if (m === 'storage.get') return { value: guardado }
    if (m === 'storage.set') guardado = p.value
    if (m === 'notifications.show') { avisos.push(p.title); return { delivered: true } }
    if (m === 'statusBar.update') barras.push(p.text)
    return {}
  } } } as never
  await poe('10:00')
  let a = await ciclo(orca, await quadro(b), '')
  a = await ciclo(orca, await quadro(b), a); await ciclo(orca, await quadro(b), '')
  assert.deepEqual(avisos, ['Beto espera você'])
  await poe('11:00:0'); await ciclo(orca, await quadro(b), a)
  assert.equal(avisos.length, 2); assert.deepEqual(barras, ['Equipe: 1 espera você', 'Equipe: 1 espera você'])
  await rm(b, { recursive: true })
})

test('abre o chat; se fechou, a pasta; e não tenta o que é de outro PC', async () => {
  const b = await base()
  const d = join(b, 'pessoal', 'diario', 'beto'), a = '2026-12-22-001000-host-a-0001.md'
  let chat = 'term_abc'
  const poe = (pc: string) => writeFile(join(d, a), `# T\n\n- Situação: em andamento\n- Quem: Beto · Claude\n- PC: ${pc}\n- Pasta: C:/Projects/demo/api/src\n- Chat: ${chat}\n\n## Pedido\n`)
  let vivo = true; const chamadas: string[] = []
  const orca = { host: { call: async (m: string, p: any) => {
    chamadas.push(`${m} ${p?.terminalId ?? p?.workspaceId ?? ''}`.trim())
    if (m === 'terminal.focus') { if (!vivo) throw new Error('fechado'); return { focused: true } }
    if (m === 'workspace.list') return { workspaces: [{ id: 'x', name: 'proj', path: 'C:\\Projects\\demo', hostId: null }, { id: 'y', name: 'api', path: 'C:\\Projects\\demo\\api', hostId: 'local' }, { id: 'z', name: 'fora', path: 'C:\\Projects\\demo\\api\\src', hostId: 'ssh:q' }] }
    return { opened: true }
  } } } as never
  const alvo = { lado: 'pessoal', id: 'beto', arquivo: a }
  await poe(hostname()); assert.deepEqual(await abrir(orca, alvo, b), { aberto: 'chat' })
  assert.deepEqual(chamadas, ['terminal.focus term_abc'])
  chamadas.length = 0; chat = 'orca_session_id:abc'; await poe(hostname()); assert.equal((await abrir(orca, alvo, b)).aberto, 'pasta'); assert.deepEqual(chamadas, ['workspace.list', 'workspace.open y'])
  chat = 'term_abc'; await poe(hostname())
  vivo = false; assert.equal((await abrir(orca, alvo, b)).aberto, 'pasta'); assert.equal(chamadas.at(-1), 'workspace.open y')
  chamadas.length = 0; await poe('OUTRO'); assert.equal((await abrir(orca, alvo, b)).aberto, null); assert.equal(chamadas.length, 0)
  await rm(b, { recursive: true })
})

test('o manifesto pede tudo que o worker usa', async () => {
  const raiz = await base()
  const w = await mountWorker({default: (orca: Parameters<typeof worker.default>[0]) => worker.iniciar(orca,raiz),deactivate:worker.deactivate}, { host: mockHost({ results: { 'terminal.focus': { focused: false }, 'workspace.list': { workspaces: [{ id: 'y', kind: 'folder', name: 'bia', path: join(homedir(), '.orca', 'bots', 'bia'), branch: null, hostId: null }], truncated: false }, 'workspace.open': { opened: true }, 'notifications.show': { delivered: true }, 'statusBar.update': { ok: true } } }) })
  try {
    await w.request('equipe.abrir', { lado: 'pessoal', id: 'bia' })
  assert.deepEqual(w.host.refusals, []); assert.equal(w.host.callsOf('workspace.open').length, 1)
  } finally { await w.deactivate(); await rm(raiz,{recursive:true}) }
})

test('aviso recusado é tentado de novo, sem insistir a cada ciclo', async () => {
  const b = await base()
  await writeFile(join(b, 'pessoal', 'diario', 'beto', '2026-12-22-001000-host-a-0001.md'), E('aguardando (10:00)\n- Pergunta: Pode?'))
  let aceita = false, n = 0, guardado: unknown = null
  const orca = { log() {}, host: { call: async (m: string, p: any) => {
    if (m === 'statusBar.update') throw new Error('barra fora')
    if (m === 'storage.get') return { value: guardado }
    if (m === 'storage.set') guardado = p.value
    if (m === 'notifications.show') { n++; if (!aceita) throw new Error('fora'); return { delivered: true } }
    return {}
  } } } as never
  const r = { ate: 0, dita: false }, q = await quadro(b)
  await ciclo(orca, q, '', r, 1000); await ciclo(orca, q, '', r, 2000); assert.equal(n, 1)
  aceita = true; await ciclo(orca, q, '', r, 62_000); await ciclo(orca, q, '', r, 130_000); assert.equal(n, 2)
  await rm(b, { recursive: true })
})

test('trabalho aberto não some atrás de 40 mais novos', async () => {
  const b = await base(), d = join(b, 'pessoal', 'diario', 'beto')
  await writeFile(join(d, '2026-12-01-000000-host-a-0001.md'), E('em andamento', 'Antigo'))
  for (let i = 10; i < 60; i++) await writeFile(join(d, `2026-12-20-0000${i}-host-b-0002.md`), E('concluído'))
  for (let v = 0; v < 2; v++) assert.deepEqual((await quadro(b)).membros.find((m) => m.id === 'beto')!.ativos.map((t) => t.titulo), ['Antigo'])
  await rm(b, { recursive: true })
})

test('a linha só sai de quem ativou', async () => {
  const { liga, origem } = await import('../panel/fluxo.js' as string)
  const x = (chamadoPor: string) => ({ chamadoPor, aberto: true, parado: false, pergunta: '' })
  const m = (id: string, lado: string, bot: boolean, fluxo: unknown[]) => ({ id, lado, bot, fluxo })
  const todos = [m('bia', 'pessoal', true, [x('Ana'), x('Kai')]), m('kai', 'pessoal', true, []), m('ora', 'empresa', true, [x('Bia')]), m('edna', 'pessoal', false, [x('Kai')]), m('sonia', 'pessoal', false, [x('Beto')])]
  const t = liga(todos, 'tudo', undefined, 'Ana'), pais = Object.fromEntries(t.ramos.map((r: any) => [r.m.id, r.pais]))
  assert.deepEqual(pais, { bia: ['voce', 'kai'], kai: ['voce'], ora: ['bia'] })
  assert.deepEqual(t.ramos[1].filhos.map((f: any) => f.m.id), ['edna']); assert.deepEqual(t.soltos.map((f: any) => f.m.id), ['sonia'])
  const dois = liga([m('bia', 'pessoal', true, []), m('kai', 'pessoal', true, [{ ...x('Bia'), pergunta: 'Pode?' }, x('Ana')])], 'tudo', undefined, 'Ana').ramos[1]
  assert.deepEqual(dois.estados, { bia: 'espera', voce: 'vivo' })
  assert.deepEqual(liga(todos, 'empresa').ramos[0].pais, []); assert.equal(origem('Beto'), null); assert.equal(origem(''), null)
})

test('imagem do bot: avatar.png > mascote do Orca > nada (o painel usa a cópia do plugin)', async () => {
  const b = await mkdtemp(join(tmpdir(), 'equipe-')), casa = join(b, 'bots'), orca = join(b, 'orca-assets')
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5])
  const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([4, 0, 0, 0]), Buffer.from('WEBP'), Buffer.from('xxxx')])
  await mkdir(orca, { recursive: true })
  await writeFile(join(orca, 'G1-R27icc6I.webp'), webp); await writeFile(join(orca, 'G1-rim-Diu4AKao.webp'), Buffer.from('RIFF....WEBPrim')); await writeFile(join(orca, 'G1-cut-AAAAAAAA.webp'), Buffer.from('RIFF....WEBPcut'))
  for (const [id, avatar] of [['bia', 'mascot:G1'], ['eli', 'mascot:Z9'], ['ora', 'mascot:G1']]) { await mkdir(join(casa, id), { recursive: true }); await writeFile(join(casa, id, 'bot.json'), JSON.stringify({ id, avatar })) }
  const mascote = await foto('bia', casa, b, [join(b, 'nao-existe'), orca])
  assert.ok(mascote?.startsWith('data:image/webp;base64,'), 'mascote vem do webp sem -rim nem -cut')
  assert.equal(Buffer.from(mascote!.split(',')[1], 'base64').toString('latin1').slice(8, 12), 'WEBP')
  assert.equal(await foto('eli', casa, b, [orca]), null, 'mascote que o Orca não tem: sem imagem, o painel usa a cópia')
  await writeFile(join(casa, 'ora', 'avatar.png'), png)
  assert.ok((await foto('ora', casa, b, [orca]))?.startsWith('data:image/png;base64,'), 'foto própria vale mais que o mascote')
  await writeFile(join(casa, 'ora', 'avatar.png'), Buffer.from('texto, não é imagem'))
  assert.ok((await foto('ora', casa, b, [orca]))?.startsWith('data:image/webp'), 'avatar.png que não é imagem é ignorado')
  await writeFile(join(casa, 'ora', 'avatar.png'), Buffer.concat([png, Buffer.alloc(2_000_001)]))
  assert.ok((await foto('ora', casa, b, [orca]))?.startsWith('data:image/webp'), 'acima de 2 MB é ignorado')
  assert.equal(await foto('bia', join(b, 'sem-bots'), b, []), null)
  assert.equal(tipoImagem(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), 'jpeg'); assert.equal(tipoImagem(Buffer.from('GIF89a......')), null)
  assert.ok(pastasDoOrca('C:/Orca/Orca.exe', 'C:/Users/x', 'C:/Users/x/AppData/Local').some((p) => p.replace(/\\/g, '/').endsWith('Programs/orca/resources/app.asar.unpacked/out/renderer/assets')))
  await rm(b, { recursive: true })
})

test('o quadro avisa a imagem do bot e o agente que ele roda; a chave muda quando a imagem muda', async () => {
  const b = await base(), casa = join(b, 'bots')
  await mkdir(join(casa, 'bia'), { recursive: true }); await writeFile(join(casa, 'bia', 'bot.json'), JSON.stringify({ avatar: 'mascot:G1' }))
  const q1 = await quadro(b, casa), m1 = q1.membros.find((m) => m.id === 'bia')!
  assert.deepEqual([m1.bot, m1.mascote, m1.agenteBot, m1.nome], [true, 'G1', 'kiro', 'Bia'])
  await writeFile(join(casa, 'bia', 'avatar.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 0]))
  assert.notEqual((await quadro(b, casa)).membros.find((m) => m.id === 'bia')!.avatarChave, m1.avatarChave)
  assert.equal(q1.membros.find((m) => m.id === 'beto' && m.lado === 'pessoal')!.mascote, undefined)
  await rm(b, { recursive: true })
})

test('bots vêm do Orca: sem lista fixa, lado pela pasta do diário e nome reservado dos bots reais', async () => {
  assert.deepEqual(interpretaBots({ result: { bots: [{ name: 'Bia', agent: 'kiro' }, { name: 'Árvore Nova', agent: 'codex' }, { name: 'Bia' }, {}] } }), [{ id: 'bia', nome: 'Bia', agente: 'kiro' }, { id: 'arvore-nova', nome: 'Árvore Nova', agente: 'codex' }])
  assert.throws(() => interpretaBots({ result: {} }))
  assert.equal(idDoBot('  Çelã! '), 'cela')
  const b = await base(); await mkdir(join(b, 'empresa', 'diario', 'ora'), { recursive: true })
  assert.equal(await ladoDoBot(b, 'ora'), 'empresa'); assert.equal(await ladoDoBot(b, 'desconhecido'), 'sem'); assert.equal(await ladoDoBot(b, 'beto'), 'pessoal')
  const antes = { ...BOTS }, agentes = { ...AGENTE_BOT }
  definirBots([]); assert.deepEqual({ ...BOTS }, {}, 'lista vazia limpa os bots e marca zero-state carregado')
  assert.equal(botsForamCarregados(), true)
  definirBots([{ id: 'novo', nome: 'Novo', agente: 'claude', lado: 'empresa' }])
  assert.deepEqual({ ...BOTS }, { novo: 'empresa' })
  const { criar } = await import('./criar')
  assert.equal((await criar(b, { lado: 'pessoal', nome: 'Novo', funcao: 'x', contexto: 'y' })).ok, false, 'nome de bot real é reservado')
  assert.notEqual((await criar(b, { lado: 'pessoal', nome: 'Bia', funcao: 'x', contexto: 'y' })).erro, 'Nome reservado a um bot.', 'Bia deixou de ser fixo')
  definirBots(Object.entries(antes).map(([id, lado]) => ({ id, lado, nome: id[0].toUpperCase() + id.slice(1), agente: agentes[id] })))
  await rm(b, { recursive: true })
})

test('o agente do bot vem do Orca ao vivo: Eli troca de codex para claude e o painel acompanha', async () => {
  const { agenteDe } = await import('../panel/fluxo.js' as string)
  const b = await base(), casa = join(b, 'bots'), antes = Object.keys(BOTS).map((id) => ({ id, lado: BOTS[id], nome: id[0].toUpperCase() + id.slice(1), agente: AGENTE_BOT[id] }))
  const lista = (agenteEli: string) => interpretaBots({ result: { bots: [{ name: 'Bia', agent: 'kiro' }, { name: 'Eli', agent: agenteEli }] } })
  const aplica = async (agenteEli: string) => definirBots(await Promise.all(lista(agenteEli).map(async (x) => ({ ...x, lado: await ladoDoBot(b, x.id) }))))
  // O diário do Eli ainda diz "codex": a entrada foi escrita quando ele rodava codex.
  await mkdir(join(b, 'pessoal', 'diario', 'eli'), { recursive: true })
  await writeFile(join(b, 'pessoal', 'diario', 'eli', '2026-12-22-001000-host-a-0001.md'), E('em andamento').replace('Beto · Claude', 'Eli · codex'))
  await aplica('codex')
  let eli = (await quadro(b, casa)).membros.find((m) => m.id === 'eli')!
  assert.equal(eli.agenteBot, 'codex'); assert.equal(agenteDe(eli, eli.ativos[0]), 'codex')
  await aplica('claude')
  eli = (await quadro(b, casa)).membros.find((m) => m.id === 'eli')!
  assert.equal(eli.agenteBot, 'claude', 'o quadro seguinte já traz o agente novo')
  assert.equal(eli.ativos[0].agente, 'codex', 'a entrada antiga continua dizendo codex')
  assert.equal(agenteDe(eli, eli.ativos[0]), 'claude', 'o painel mostra o do Orca, não o da entrada')
  assert.equal(agenteDe({ bot: false, id: 'beto' }, { agente: 'Kiro' }), 'Kiro', 'worker: vale o da entrada')
  assert.equal(agenteDe({ bot: true }, { agente: 'Kiro' }), 'Kiro', 'sem informação do Orca, cai na entrada')
  const { readFile: ler } = await import('node:fs/promises')
  assert.ok(!/BOTS\s*=/.test(await ler(join(process.cwd(), 'panel', 'equipe.js'), 'utf8')), 'sem mapa fixo de bots no painel')
  definirBots(antes)
  await rm(b, { recursive: true })
})

// ===== Fase 2: editar pelo menu =====
const GUIA = '# Equipe · PESSOAL\n\n**Emojis dos títulos:** 🪨 Beto · 💻 Bruno.\n\n## Software\n\n| Quem | Chame quando | Não chame quando |\n|---|---|---|\n| **bruno** · arquiteto | muda contrato | padrão existe |\n| **beto** · backend | regra de negócio | só visual |\n\n## Docs\n\n| Quem | Chame quando |\n|---|---|\n| **ugo** · editais | novo edital |\n\nTexto solto depois.\n'
const WEBP = 'data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v02aAA='

test('equipe.md: troca função, quando e grupo sem mexer no id nem nas outras linhas', async () => {
  const { editaMembro, renomeiaGrupo } = await import('./equipemd')
  const a = editaMembro(GUIA, 'beto', { funcao: 'servidor', quando: 'API nova' })
  assert.ok(a.includes('| **beto** · servidor | API nova | só visual |') && a.includes('| **bruno** · arquiteto | muda contrato | padrão existe |'))
  const b = editaMembro(GUIA, 'beto', { grupo: 'Docs' })
  assert.ok(b.includes('| **ugo** · editais | novo edital |\n| **beto** · backend | regra de negócio | só visual |\n'), 'vai para o fim da tabela do grupo, sem perder a coluna Não chame quando')
  assert.ok(!b.split('## Docs')[0].includes('**beto**'))
  const c = editaMembro(GUIA, 'bruno', { grupo: 'Arte & Som' })
  assert.ok(c.includes('## Arte & Som\n\n| Quem | Chame quando | Não chame quando |\n|---|---|---|\n| **bruno** · arquiteto | muda contrato | padrão existe |'), 'grupo novo nasce com tabela (colunas da origem)'); assert.ok(c.includes('Texto solto depois.'))
  assert.equal(editaMembro(GUIA, 'beto', { grupo: 'software' }), GUIA, 'mesmo grupo, só caixa diferente: nada muda')
  const crlf = editaMembro(GUIA.replace(/\n/g, '\r\n'), 'beto', { grupo: 'Docs' })
  assert.ok(!/(^|[^\r])\n/.test(crlf), 'mantém CRLF')
  assert.throws(() => editaMembro(GUIA, 'ninguem', { funcao: 'x' }), /não está no equipe\.md/)
  const r = renomeiaGrupo(GUIA, 'docs', 'Provas')
  assert.ok(r.includes('## Provas\n') && !r.includes('## Docs') && r.includes('**ugo**'))
  assert.throws(() => renomeiaGrupo(GUIA, 'Docs', 'Software'), /Já existe/); assert.throws(() => renomeiaGrupo(GUIA, 'Nada', 'X'), /não encontrado/)
})

test('editar especialista: nome, emoji, função, grupo e foto; o id, a persona e o diário ficam', async () => {
  const { editar } = await import('./editar')
  const b = await base(), d = join(b, 'pessoal', 'diario', 'beto'), persona = join(b, 'pessoal', 'personas', 'beto.md')
  await writeFile(join(b, 'pessoal', 'equipe.md'), GUIA); await writeFile(join(d, '2026-12-22-001000-host-a-0001.md'), E('em andamento'))
  const { readFile: ler, readdir: lista } = await import('node:fs/promises')
  const r = await editar(b, { lado: 'pessoal', id: 'beto', nome: 'Pedra Forte', emoji: '🪨', funcao: 'servidor', quando: 'API nova', grupo: 'Docs', imagem: WEBP })
  assert.deepEqual(r, { ok: true })
  const m = (await quadro(b)).membros.find((v) => v.id === 'beto' && v.lado === 'pessoal')!
  assert.deepEqual([m.id, m.nome, m.emoji, m.funcao, m.quando, m.grupo, m.total, m.ativos.length], ['beto', 'Pedra Forte', '🪨', 'servidor', 'API nova', 'Docs', 1, 1])
  assert.equal(await ler(persona, 'utf8'), 'x', 'persona intacta'); assert.equal((await lista(d)).length, 1, 'diário intacto')
  assert.ok((await foto('beto', undefined, b))?.startsWith('data:image/webp;base64,'))
  assert.ok((await ler(join(b, '.equipe', 'painel.json'), 'utf8')).includes('Pedra Forte'))
  assert.deepEqual((await lista(b, { recursive: true })).filter((n) => /\.(tmp|bak)$|lock/.test(n)), [], 'sem sobras nem trava')
  assert.deepEqual(await editar(b, { lado: 'pessoal', id: 'beto', nome: '', removerImagem: true }), { ok: true })
  const m2 = (await quadro(b)).membros.find((v) => v.id === 'beto' && v.lado === 'pessoal')!
  assert.deepEqual([m2.nome, m2.avatarChave], ['Beto', 'sem'], 'nome volta ao padrão e a foto some')
  assert.equal(await foto('beto', undefined, b), null)
  await rm(b, { recursive: true })
})

test('editar recusa pedido ruim e não grava nada', async () => {
  const { editar } = await import('./editar')
  const b = await base(); await writeFile(join(b, 'pessoal', 'equipe.md'), GUIA)
  const { readdir: lista } = await import('node:fs/promises')
  const ruim: Record<string, unknown>[] = [{ id: '../x' }, { id: 'ninguem' }, { lado: '../' }, { nome: '<b>x</b>' }, { nome: 'a'.repeat(41) }, { emoji: 'abc' }, { grupo: '<x>' }, { grupo: '' }, { funcao: '' }, { quando: 'a|b' }, { imagem: 'data:image/png;base64,PHN2Zz4=' }, { imagem: WEBP, removerImagem: true }, { id: 'ora', funcao: 'x' }]
  for (const p of ruim) assert.equal((await editar(b, { lado: 'pessoal', id: 'beto', ...p } as never)).ok, false, JSON.stringify(p).slice(0, 40))
  assert.equal((await editar(b, { lado: 'pessoal', id: 'bruno', funcao: 'x' })).ok, false, 'bruno não tem persona neste teste')
  assert.deepEqual((await lista(b, { recursive: true })).filter((n) => /painel|retratos|\.tmp|lock/.test(n)), [])
  await rm(b, { recursive: true })
})

test('editar bot: apelido, emoji e foto são do painel; bot.json e o nome no Orca não mudam', async () => {
  const { editar } = await import('./editar')
  const { readFile: ler } = await import('node:fs/promises')
  const b = await base(), casa = join(b, 'bots'); await mkdir(join(casa, 'bia'), { recursive: true })
  const json = JSON.stringify({ id: 'x', name: 'Bia', avatar: 'mascot:G1' }); await writeFile(join(casa, 'bia', 'bot.json'), json)
  assert.equal((await editar(b, { lado: 'pessoal', id: 'bia', grupo: 'X' })).ok, false, 'grupo não vale para bot')
  assert.equal((await editar(b, { lado: 'empresa', id: 'bia', nome: 'X' })).ok, false, 'lado errado')
  assert.deepEqual(await editar(b, { lado: 'pessoal', id: 'bia', nome: 'Chefe', emoji: '🌳', imagem: WEBP }), { ok: true })
  const m = (await quadro(b, casa)).membros.find((v) => v.id === 'bia')!
  assert.deepEqual([m.id, m.nome, m.emoji, m.bot, m.mascote], ['bia', 'Chefe', '🌳', true, 'G1'])
  assert.ok(m.avatarChave!.startsWith('painel:'), 'foto do painel vale mais que o mascote')
  assert.ok((await foto('bia', casa, b, []))?.startsWith('data:image/webp'))
  assert.equal(await ler(join(casa, 'bia', 'bot.json'), 'utf8'), json, 'bot.json intacto')
  await editar(b, { lado: 'pessoal', id: 'bia', removerImagem: true })
  assert.ok(!(await quadro(b, casa)).membros.find((v) => v.id === 'bia')!.avatarChave!.startsWith('painel:'), 'sem foto do painel, volta ao Orca')
  await rm(b, { recursive: true })
})

test('renomear grupo pelo menu: os especialistas vão junto e os ids ficam', async () => {
  const { renomearGrupo } = await import('./editar')
  const b = await base(); await writeFile(join(b, 'pessoal', 'equipe.md'), GUIA)
  assert.deepEqual(await renomearGrupo(b, { lado: 'pessoal', de: 'Software', para: 'Código' }), { ok: true })
  const m = (await quadro(b)).membros.find((v) => v.id === 'beto' && v.lado === 'pessoal')!
  assert.deepEqual([m.id, m.grupo], ['beto', 'Código'])
  assert.equal((await renomearGrupo(b, { lado: 'pessoal', de: 'Código', para: 'Docs' })).ok, false, 'não junta dois grupos')
  assert.equal((await renomearGrupo(b, { lado: 'pessoal', de: 'Código', para: '<x>' })).ok, false)
  await rm(b, { recursive: true })
})

test('criar grupo vazio: aparece em quadro.grupos e recebe especialista depois', async () => {
  const { renomearGrupo, editar } = await import('./editar')
  const { listaGrupos, criaGrupo } = await import('./equipemd')
  assert.deepEqual(listaGrupos(GUIA), ['Software', 'Docs'], 'só títulos com tabela são grupos')
  assert.ok(criaGrupo(GUIA.replace(/\n/g, '\r\n'), 'Arte').endsWith('## Arte\r\n\r\n| Quem | Chame quando |\r\n|---|---|\r\n'))
  assert.throws(() => criaGrupo(GUIA, 'docs'), /Já existe/)
  const b = await base(); await writeFile(join(b, 'pessoal', 'equipe.md'), GUIA)
  assert.deepEqual(await renomearGrupo(b, { lado: 'pessoal', para: 'Arte' }), { ok: true })
  assert.deepEqual((await quadro(b)).grupos, { pessoal: ['Software', 'Docs', 'Arte'], empresa: [] })
  assert.equal((await renomearGrupo(b, { lado: 'pessoal', para: 'Arte' })).ok, false, 'não cria duas vezes')
  assert.deepEqual(await editar(b, { lado: 'pessoal', id: 'beto', grupo: 'Arte' }), { ok: true })
  assert.equal((await quadro(b)).membros.find((m) => m.id === 'beto' && m.lado === 'pessoal')!.grupo, 'Arte')
  await rm(b, { recursive: true })
})

test('bots novos e troca de agente aparecem sem código: Rui e Sol na empresa, Eli vira claude', async () => {
  const { descobreBots } = await import('./bots')
  const b = await base(), antes = Object.keys(BOTS).map((id) => ({ id, lado: BOTS[id], nome: id[0].toUpperCase() + id.slice(1), agente: AGENTE_BOT[id] }))
  for (const [l, id] of [['pessoal', 'bia'], ['pessoal', 'eli'], ['empresa', 'rui'], ['empresa', 'sol']]) await mkdir(join(b, l, 'diario', id), { recursive: true })
  const lista = { result: { bots: [{ name: 'Bia', agent: 'kiro' }, { name: 'Eli', agent: 'claude' }, { name: 'Rui', agent: 'kiro' }, { name: 'Sol', agent: 'kiro' }] } }
  await descobreBots(b, async () => lista)
  assert.deepEqual({ ...BOTS }, { bia: 'pessoal', eli: 'pessoal', rui: 'empresa', sol: 'empresa' })
  const q = await quadro(b), bots = q.membros.filter((m) => m.bot).map((m) => [m.id, m.lado, m.agenteBot, m.nome])
  assert.deepEqual(bots, [['bia', 'pessoal', 'kiro', 'Bia'], ['eli', 'pessoal', 'claude', 'Eli'], ['rui', 'empresa', 'kiro', 'Rui'], ['sol', 'empresa', 'kiro', 'Sol']])
  assert.equal(q.membros.some((m) => m.id === 'kai' || m.id === 'ora'), false, 'bot que não está no Orca não aparece')
  const { criar } = await import('./criar')
  assert.equal((await criar(b, { lado: 'empresa', nome: 'Rui', funcao: 'x', contexto: 'y' })).ok, false, 'nome de bot novo também é reservado')
  definirBots(antes); await rm(b, { recursive: true })
})

test('Atualizar: relê os diários na hora, sem esperar o minuto de cache', async () => {
  const { limpaCache } = await import('./dados')
  const b = await base(), d = join(b, 'pessoal', 'diario', 'beto')
  for (let i = 0; i < 45; i++) await writeFile(join(d, `2026-12-01-0000${String(i).padStart(2, '0')}-host-x-${String(i).padStart(4, '0')}.md`), E('concluído'))
  const velho = join(d, '2026-12-01-000000-host-x-0000.md'), ativos = async () => (await quadro(b)).membros.find((m) => m.id === 'beto' && m.lado === 'pessoal')!.ativos.length
  assert.equal(await ativos(), 0); await ativos()
  await writeFile(velho, E('em andamento'))
  assert.equal(await ativos(), 0, 'entrada antiga e fechada só é conferida de novo depois de um minuto')
  limpaCache()
  assert.equal(await ativos(), 1, 'depois do Atualizar a mudança aparece')
  await rm(b, { recursive: true })
})

test('o worker atende equipe.atualizar com o quadro novo', async () => {
  const raiz = await base()
  const w = await mountWorker({ default: (orca: Parameters<typeof worker.default>[0]) => worker.iniciar(orca, raiz), deactivate: worker.deactivate }, { host: mockHost({ results: {} }) })
  try {
    const q = await w.request('equipe.atualizar')
    assert.equal(q.ok, true); assert.ok(q.membros.some((m) => m.id === 'beto'))
    assert.ok(Array.isArray(q.grupos?.pessoal))
  } finally { await w.deactivate(); await rm(raiz, { recursive: true }) }
})
test('o worker atende equipe.editar e equipe.grupo', async () => {
  const raiz = await base(); await writeFile(join(raiz, 'pessoal', 'equipe.md'), GUIA)
  const w = await mountWorker({ default: (orca: Parameters<typeof worker.default>[0]) => worker.iniciar(orca, raiz), deactivate: worker.deactivate }, { host: mockHost({ results: {} }) })
  try {
    assert.deepEqual(await w.request('equipe.editar', { lado: 'pessoal', id: 'beto', funcao: 'servidor' }), { ok: true })
    assert.deepEqual(await w.request('equipe.grupo', { lado: 'pessoal', de: 'Docs', para: 'Provas' }), { ok: true })
    assert.equal((await w.request('equipe.editar', { lado: 'pessoal', id: 'beto', nome: '<x>' })).ok, false)
  } finally { await w.deactivate(); await rm(raiz, { recursive: true }) }
})

test('status ao vivo: trabalhando e esperando contam mesmo sem entrada em andamento', async () => {
  const b = await base(), d = join(b, 'pessoal', 'diario', 'bia')
  await mkdir(d, { recursive: true })
  await writeFile(join(d, '2026-12-22-001000-host-a-0001.md'), `# T\n\n- Situação: aguardando (x)\n- Pergunta: Pode?\n- Quem: Bia · Kiro\n- Chat: orca_session_id:aa\n`)
  const lista = (a: string, b2: string, c: string) => interpretaAgentes(JSON.stringify({ result: { agents: [
    { orcaSessionId: 'aa', title: 'Bia', agent: 'kiro', state: a, hostId: 'local' },
    { orcaSessionId: 'bb', title: '🪨 Beto · Kiro · x', agent: 'kiro', state: b2, hostId: 'local' },
    { orcaSessionId: 'cc', title: 'minha conversa', agent: 'kiro', state: c, hostId: 'local' }] } }))
  assert.equal(lista('permission', 'waiting', 'blocked').every((a) => a.espera === true && a.trabalhando === false), true)
  const q = await quadro(b), vivos = aoVivo(lista('done', 'working', 'working'), q)
  assert.deepEqual([...vivos], [['pessoal/beto', 'trabalhando']], 'conversa avulsa não é da equipe; Bia parado com pergunta não é "trabalhando"')
  const com = { ...q, membros: q.membros.map((m) => ({ ...m, vivo: vivos.get(`${m.lado}/${m.id}`) })) }
  assert.equal(barra(com).text, 'Equipe: 1 espera você'); assert.ok(barra(com).tooltip.endsWith('1 trabalhando · 1 esperando resposta'), barra(com).tooltip)
  const so = aoVivo(lista('working', 'done', 'done'), q)
  assert.deepEqual([...so], [['pessoal/bia', 'trabalhando']], 'trabalhando vale mesmo com uma pergunta em aberto')
  const esp = aoVivo(lista('done', 'blocked', 'done'), q)
  assert.deepEqual([...esp], [['pessoal/beto', 'esperando']])
  const nada = { ...q, membros: q.membros.map((m) => ({ ...m, ativos: [], fluxo: [], vivo: undefined })) }
  assert.equal(barra(nada).text, 'Equipe'); assert.equal(barra(nada).tooltip, 'Ninguém trabalhando agora')
  await rm(b, { recursive: true })
})
test('alarme: só para quem trabalha sem entrada aberta, depois da tolerância', async () => {
  const b = await base(), d = join(b, 'pessoal', 'diario', 'beto'), f = join(d, '2026-12-22-001000-host-a-0001.md')
  const poe = (s: string) => writeFile(f, `# T\n\n- Situação: ${s}\n- Quem: Beto · Codex\n- Chat: orca_session_id:aa\n`)
  const lista = (state: string) => interpretaAgentes(JSON.stringify({ result: { agents: [
    { orcaSessionId: 'AA', title: '🪨 Beto · Codex · demo', agent: 'codex', state, worktreeId: 'w1', hostId: 'local' },
    { orcaSessionId: 'bb', title: 'minha conversa', agent: 'claude', state, worktreeId: 'w2', hostId: 'local' },
    { orcaSessionId: 'cc', title: 'Ora', agent: 'kiro', state, hostId: 'ssh:x' }] } }))
  const c = conferente(), t0 = Date.now(), T = TOLERANCIA_MS + 5000
  await poe('em andamento')
  assert.deepEqual(c(lista('working'), await quadro(b), t0), [])
  assert.deepEqual(c(lista('working'), await quadro(b), t0 + T).map((s) => [s.nome, s.persona]), [['minha conversa', null]])
  await poe('concluído')
  assert.equal(c(lista('working'), await quadro(b), Date.now() + 1000).filter((s) => s.persona).length, 0, 'acabou de fechar')
  const q = await quadro(b), faltas = c(lista('working'), q, Date.now() + T)
  assert.deepEqual(faltas.map((s) => s.nome), ['Beto', 'minha conversa'])
  assert.deepEqual(esperas({ ...q, semRegistro: faltas }).map((e) => e.titulo), ['Beto está sem registro'])
  assert.equal(barra({ ...q, semRegistro: faltas }).text, 'Equipe: 1 sem registro')
  assert.deepEqual(c(lista('done'), q, Date.now() + 2 * T), []); assert.deepEqual(c(lista('working'), q, Date.now() + 2 * T), [], 'turno novo ganha a tolerância')
  await rm(b, { recursive: true })
})

test('comando do Orca: resolve caminho por SO (win32/darwin/linux) e ORCA_CLI_COMMAND', () => {
  assert.equal(comando('win32', 'C:\\x\\Orca.exe', () => true, { ORCA_CLI_COMMAND: '/custom/orca' }), '/custom/orca')
  assert.ok(comando('win32', 'C:\\x\\Orca.exe', () => true, {}).endsWith(join('resources', 'bin', 'orca.exe')))
  assert.equal(comando('win32', 'C:\\x\\Orca.exe', () => false, {}), 'orca.exe')
  assert.equal(comando('linux', '/usr/bin/orca-app', () => false, {}), 'orca-ide')
  assert.equal(comando('darwin', '/Applications/Orca.app/Contents/MacOS/Orca', () => false, {}), 'orca')
})

test('conversa: separa quem falou, junta ações e tira a moldura do correio', () => {
  const m = (role: string, text: string) => ({ kind: 'message', role, text }), a = { kind: 'tool', name: 'x' }
  const r = interpretaConversa({ state: 'working', entries: [
    m('user', 'You are working inside Orca, a multi-agent IDE.\n=== TASK ===\nVocê é Beto'), a, a, m('assistant', 'NO_REPLY'),
    m('user', '──── From: ORCA_SESSION_ID:AA (orca_session_id:aa) (question) ────\nSubject: Teste\nCorpo do pedido\n[Payload: {"x":1}]\n[Reply: y]\n'),
    m('user', 'oi'), m('assistant', 'pronto'), m('system', 'segredo')] }, (id) => id === 'aa' ? 'Bia' : null, 'Eli')
  assert.equal(r.trabalhando, true)
  assert.deepEqual(r.falas, [{ tipo: 'pedido', de: 'Eli', texto: 'Você é Beto' }, { tipo: 'acoes', n: 2 }, { tipo: 'pedido', de: 'Bia', texto: '**Teste**\n\nCorpo do pedido' }, { tipo: 'pedido', de: 'Ana', texto: 'oi' }, { tipo: 'agente', texto: 'pronto' }])
})

test('conversa: só lê chat válido e deste PC', async () => {
  const b = await base(), arquivo = '2026-12-22-001000-host-a-0001.md', q = await quadro(b), chat = '00000000-0000-4000-8000-000000000001', lidos: string[] = []
  const poe = (pc: string, c: string) => writeFile(join(b, 'pessoal', 'diario', 'beto', arquivo), `# T\n\n- Situação: concluído\n- PC: ${pc}\n- Chat: ${c}\n`)
  const le = async (c: string) => { lidos.push(c); return { result: { entries: [] } } }, alvo = { lado: 'pessoal', id: 'beto', arquivo }
  await poe(hostname(), `orca_session_id:${chat}`); assert.equal((await conversa(alvo, q, b, le)).motivo, undefined)
  await poe('OUTRO', `orca_session_id:${chat}`); assert.ok((await conversa(alvo, q, b, le)).motivo?.includes('OUTRO'))
  await poe(hostname(), 'orca_session_id:x --help'); assert.ok((await conversa(alvo, q, b, le)).motivo)
  assert.ok((await conversa({ agente: '--help' }, q, b, le)).motivo); assert.deepEqual(lidos, [chat])
  assert.ok((await conversa({ agente: chat }, q, b, async () => { throw new Error('fora') })).motivo)
  await rm(b, { recursive: true })
})

import { criar } from './criar'
import { readFile } from 'node:fs/promises'

const novo = {lado:'empresa' as const,nome:'Lírio Azul',funcao:'Arte',contexto:'token=exemplo <b>',emoji:'🌷'}
const guia = '**Emojis dos títulos:** 🪨 Beto.\r\n\n## Software\r\n\r\n| Quem | Quando |\n|---|---|\n| **beto** | api |\n\nFim'
test('cria, lê catálogo e PNG de WebP e recusa repetido',async()=>{
  const b = await base(), e = join(b,'empresa','equipe.md')
  try {
    await writeFile(e,guia)
    const r = await criar(b,{...novo,imagem:'data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v02aAA='})
    assert.deepEqual(r,{ok:true,id:'lirio-azul'})
    const m = (await quadro(b)).membros.find(v=>v.id===r.id)!
    assert.deepEqual([m.nome,m.funcao,m.grupo,m.emoji],['Lírio Azul','Arte','Software','🌷'])
    assert.ok((await foto(m.id,b,b))?.startsWith('data:image/webp;base64,'))
    assert.ok((await readFile(join(b,'empresa','personas','lirio-azul.md'),'utf8')).includes('[OCULTADO] &lt;b&gt;'))
    assert.equal((await readFile(e,'utf8')).replace(' · 🌷 Lírio Azul','').replace('| **lirio-azul** · Arte | Arte |\r\n',''),guia)
    assert.equal((await criar(b,novo)).ok,false)
  } finally { await rm(b,{recursive:true}) }
})
test('validação recusa nomes, campos e imagens inválidos',async()=>{
  const b = await base()
  try {
    await writeFile(join(b,'empresa','equipe.md'),guia)
    for (const v of [{nome:'Ora'},{nome:'CON'},{id:'../a'},{lado:'../' as any},{grupo:'<b>'},{funcao:'a|b'},{quando:'a\nb'},{contexto:''},{imagem:'data:image/png;base64,PHN2Zz4='}])
      assert.equal((await criar(b,{...novo,...v})).ok,false)
  } finally { await rm(b,{recursive:true}) }
})
test('mudança concorrente preservada e arquivos próprios desfeitos',async()=>{
  const b = await base(), e = join(b,'pessoal','equipe.md')
  try {
    await writeFile(e,guia)
    const x = {...novo,lado:'pessoal' as const,grupo:'Processo'}
    const r = await criar(b,x,()=>writeFile(e,guia+'!'))
    assert.ok(r.erro?.includes('desfeitas'))
    assert.equal(await readFile(e,'utf8'),guia+'!')
    assert.ok((await criar(b,x)).ok)
    assert.ok((await readFile(e,'utf8')).includes('## Processo'))
  } finally { await rm(b,{recursive:true}) }
})

test('alarme: falha de leitura não acusa ninguém, e título não prova quem é', async () => {
  const b = await base(), d = join(b, 'pessoal', 'diario', 'bia'), f = join(d, '2026-12-22-001000-host-a-0001.md')
  await mkdir(d, { recursive: true }); await writeFile(f, '# T\n\n- Situação: em andamento\n- Chat: orca_session_id:aa\n')
  assert.equal((await quadro(b)).incompleto, false)
  await writeFile(f, ''); const meio = await quadro(b)
  assert.deepEqual([meio.incompleto, meio.membros.find((m) => m.id === 'bia')!.ativos.length], [false, 1], 'vale a leitura anterior')
  await writeFile(join(d, '2026-12-22-002000-host-b-0002.md'), ''); assert.equal((await quadro(b)).incompleto, true)
  const c = conferente(), a = [{ id: 'bb', titulo: 'Bia', agente: 'claude', espaco: 'w', trabalhando: true }]
  c(a, meio, 0); const [s] = c(a, meio, 1e6)
  assert.deepEqual([s.nome, s.persona, s.bot, s.avisa], ['Agente na casa do Bia', null, false, true])
  await rm(b, { recursive: true })
})

test('falta de registro avisa no máximo uma vez por hora', async () => {
  let guardado: unknown = null, n = 0
  const orca = { log() {}, host: { call: async (m: string, p: any) => { if (m === 'storage.get') return { value: guardado }; if (m === 'storage.set') guardado = p.value; if (m === 'notifications.show') { n++; return { delivered: true } } return {} } } } as never
  const q = { ok: true, pc: 'x', membros: [], semRegistro: [{ id: 'aa', nome: 'Beto', persona: 'beto', bot: false, avisa: true, agente: '', titulo: 't', espaco: '', desde: 0 }] }
  const t0 = Date.parse('2026-12-22T10:59:30Z'), r = () => ({ ate: 0, dita: false })
  await ciclo(orca, q, '', r(), t0); await ciclo(orca, q, '', r(), t0 + 35_000); assert.equal(n, 1)
  await ciclo(orca, q, '', r(), t0 + 3_600_001); assert.equal(n, 2)
})

test('entrada esquecida aberta não silencia o alarme', () => {
  const q = (mexido: number) => ({ ok: true, pc: 'x', membros: [{ id: 'bia', nome: 'Bia', chats: [{ chat: 'orca_session_id:aa', aberto: true, mexido }] }] }) as never
  const a = [{ id: 'aa', titulo: 'Bia', agente: 'claude', espaco: 'w', trabalhando: true }], t = 1e9
  const novo = conferente(); novo(a, q(t), t); assert.equal(novo(a, q(t), t + 100_000).length, 0)
  const velho = conferente(); velho(a, q(t - 9e6), t); assert.equal(velho(a, q(t - 9e6), t + 100_000).length, 1)
})

test('conversa: tarefa de worker e aviso do Orca nunca aparecem como Ana', () => {
  const m = (text: string) => ({ kind: 'message', role: 'user', text })
  const r = { entries: [m('You are working inside Orca\n=== TASK ===\nfaz'), m('Orca: you were just created. Start your first-run setup.'), m('oi')] }
  assert.deepEqual(interpretaConversa(r, () => null, 'Ana').falas.map((f: any) => f.de), ['Quem ativou', 'Orca', 'Ana'])
})

import { readdir } from 'node:fs/promises'
test('marcador exato, formatos de grupo e credenciais no contexto',async()=>{
  const b = await base(), e = join(b,'empresa','equipe.md')
  try {
    const nota = 'Veja Emojis dos títulos no começo.'
    await writeFile(e,[nota,'**Emojis dos títulos:** 🪨 Beto.','## Software',
      '| Quem | Chame quando | Não chame quando |','|---|---|---|','| **beto** · backend | API | tela |',
      '','## Docs','| Quem | Chame quando |','|---|---|','| **ugo** | edital |',
      '','## Localization','','Confira a plataforma:','','| Quem | Plataforma |','|---|---|','| **rita** | NDS |'].join('\n'))
    for (const [grupo,nome] of [['Software','Sol'],['Docs','Lua'],['Localization','Mar'],['Processo','Ar']]) {
      const contexto = '{"password":"valorTeste com espaços","token":"valorTeste","api_key":"valorTeste"}\nAuthorization: Bearer valorTeste'
      assert.ok((await criar(b,{...novo,nome,grupo,contexto})).ok)
      const m = (await quadro(b)).membros.find(x=>x.nome===nome)!
      assert.deepEqual([m.emoji,m.grupo,m.funcao],['🌷',grupo,'Arte'])
      assert.equal((await readFile(join(b,'empresa','personas',m.id+'.md'),'utf8')).includes('valorTeste'),false)
    }
    const guiaFinal = await readFile(e,'utf8')
    assert.equal(guiaFinal.split('\n')[0],nota)
    assert.ok(guiaFinal.includes('| **sol** · Arte | Arte | — |'))
  } finally { await rm(b,{recursive:true}) }
})

test('publicação nunca substitui equipe alterada durante a troca',async()=>{
  const b = await base(), dir = join(b,'empresa'), e = join(dir,'equipe.md')
  try {
    await writeFile(e,guia)
    const r = await criar(b,novo,undefined,{aposReserva:()=>writeFile(e,'outra edição')})
    assert.equal(r.ok,false)
    assert.equal(await readFile(e,'utf8'),'outra edição', 'a edição de outra pessoa fica como está')
    assert.ok(r.erro?.includes('Equipe mudou'), r.erro)
    assert.ok(r.erro?.includes('Gravações desfeitas'))
    assert.deepEqual((await readdir(dir)).filter(n=>/\.(bak|tmp)$/.test(n)),[], 'cópia de reserva nossa e intacta não sobra')
    assert.deepEqual(await readdir(join(dir,'personas')),['beto.md'])
  } finally { await rm(b,{recursive:true}) }
})

test('rollback de escrita parcial preserva alterações de terceiros',async()=>{
  for (const externo of [false,true]) {
    const b = await base(), dir = join(b,'empresa','personas')
    try {
      await writeFile(join(b,'empresa','equipe.md'),guia)
      const r = await criar(b,{...novo,contexto:'a'.repeat(40000)},undefined,{aposEscrita:async p=>{
        if (externo) await writeFile(p,'edição externa')
        throw new Error('falha simulada')
      }})
      assert.equal(r.ok,false)
      if (externo) assert.equal(await readFile(join(dir,'lirio-azul.md'),'utf8'),'edição externa')
      else assert.deepEqual(await readdir(dir),['beto.md'])
    } finally { await rm(b,{recursive:true}) }
  }
})

test('worker montado cria e devolve a foto',async()=>{
  const b = await base()
  const w = await mountWorker({default:(orca:Parameters<typeof worker.default>[0])=>worker.iniciar(orca,b),deactivate:worker.deactivate},{host:mockHost({})})
  try {
    await writeFile(join(b,'empresa','equipe.md'),guia)
    const bytes = Buffer.alloc(20000)
    Buffer.from('UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v02aAA=','base64').copy(bytes)
    const r = await w.request('equipe.criar',{...novo,imagem:'data:image/webp;base64,'+bytes.toString('base64')})
    assert.equal(r.ok,true)
    const f = await w.request('equipe.foto',{id:'lirio-azul'})
    assert.ok(f.dados?.startsWith('data:image/webp;base64,'))
  } finally { await w.deactivate(); await rm(b,{recursive:true}) }
})

test('reserva editada durante a troca: equipe.md continua o original e a reserva alterada é preservada',async()=>{
  const b = await base(), dir = join(b,'empresa'), e = join(dir,'equipe.md')
  try {
    await writeFile(e,guia)
    let bakNome = ''
    const r = await criar(b,novo,undefined,{aposReserva:async()=>{
      bakNome = (await readdir(dir)).find(n=>n.endsWith('.bak'))!
      await writeFile(join(dir,bakNome),'versão externa')
    }})
    assert.equal(r.ok,false)
    assert.equal(await readFile(e,'utf8'),guia, 'equipe.md nunca foi trocado nem apagado')
    assert.equal(await readFile(join(dir,bakNome),'utf8'),'versão externa', 'a reserva alterada fica para conferência')
    assert.ok(r.erro?.includes(bakNome))
    assert.ok((await criar(b,novo)).ok)
  } finally { await rm(b,{recursive:true}) }
})

test('equipe.md existe durante a publicação e criar/editar funcionam sem ferramentas externas',async()=>{
  const b = await base(), dir = join(b,'empresa'), e = join(dir,'equipe.md')
  const raiz = process.env.SystemRoot
  try {
    const bytes = Buffer.from('\uFEFF'+guia+'\r\n')
    await writeFile(e,bytes)
    process.env.SystemRoot = join(b,'windows-inexistente')
    let vistos = 0
    const r = await criar(b,novo,undefined,{aposReserva:async()=>{ assert.deepEqual(await readFile(e),bytes); vistos++ }})
    assert.deepEqual([r.ok,vistos],[true,1], r.erro)
    assert.ok((await readFile(e,'utf8')).includes('lirio-azul'))
    assert.deepEqual((await readdir(dir)).filter(n=>/\.(bak|tmp)$/.test(n)),[])
    const { renomearGrupo } = await import('./editar')
    assert.deepEqual(await renomearGrupo(b,{lado:'empresa',de:'Software',para:'Código'}),{ok:true})
    assert.ok((await readFile(e,'utf8')).includes('## Código'))
  } finally {
    if (raiz === undefined) delete process.env.SystemRoot
    else process.env.SystemRoot = raiz
    await rm(b,{recursive:true})
  }
})
test('quadro não leva undefined: a ponte do Orca recusaria a resposta inteira', async () => {
  const b = await base()
  await writeFile(join(b, 'pessoal', 'equipe.md'), '**Emojis dos títulos:** 📚 Beto.\n\n## Docs\n\n| Quem | Chame quando |\n|---|---|\n| **beto** | edital |\n')
  const q = await quadro(b); assert.equal(q.membros.find((m) => m.id === 'beto')!.grupo, 'Docs')
  assert.deepStrictEqual(q, JSON.parse(JSON.stringify(q)))
  await rm(b, { recursive: true })
})


// ===== Correções da revisão (Luis) e do teste (Sonia) =====
const PESSOAL = '# Equipe · PESSOAL\n\n**Emojis dos títulos:** 💻 Bruno · 🪨 Beto · 📚 Ugo · 🎮 Paulo.\n\n## Software\n\n| Quem | Chame quando | Não chame quando |\n|---|---|---|\n| **bruno** · arquiteto | muda contrato | padrão existe |\n| **beto** · backend | regra de negócio | só visual |\n\n### Roteiros\n\n| Pedido | Sequência |\n|---|---|\n| Ajuste pequeno | beto → luis |\n\n## Docs\n\n| Quem | Chame quando |\n|---|---|\n| **ugo** | edital |\n\n## Localization\n\nDescubra a plataforma primeiro:\n\n| Quem | Plataforma |\n|---|---|\n| **paulo** | GBA |\n\n- Tradução: mara.\n'
const EMPRESA = '# Equipe · EMPRESA\n\n**Emojis dos títulos:** 🥄 Zeca · 🪨 Beto.\n\n| Quem | Chame quando | Não chame quando |\n|---|---|---|\n| **zeca** · demanda e horas | link de demanda | dúvida de código |\n| **beto** · backend | NestJS | só visual |\n\nBruno trabalha em só leitura.\n\n## Fronteiras que confundem\n\n- **Dado errado:** beto.\n\n## Roteiros\n\n| Pedido | Sequência |\n|---|---|\n| Ajuste pequeno | beto → luis |\n'
const persona = async (b: string, lado: string, id: string, extra = '') => { await mkdir(join(b, lado, 'personas'), { recursive: true }); await writeFile(join(b, lado, 'personas', id + '.md'), `# ${id}\n\n- Lado: ${lado.toUpperCase()}\n${extra}`) }

test('ALTA 1: mover especialista de grupo preserva todas as colunas da linha', async () => {
  const { editaMembro } = await import('./equipemd')
  const paraDocs = editaMembro(GUIA, 'beto', { grupo: 'Docs' })
  assert.ok(paraDocs.includes('| **beto** · backend | regra de negócio | só visual |'), 'grupo de 2 colunas não corta "Não chame quando"')
  const paraSoftware = editaMembro(GUIA, 'ugo', { grupo: 'Software' })
  assert.ok(paraSoftware.includes('| **ugo** · editais | novo edital | — |'), 'grupo de 3 colunas completa com —')
  const novoGrupo = editaMembro(GUIA, 'beto', { grupo: 'Arte' })
  assert.ok(novoGrupo.includes('## Arte\n\n| Quem | Chame quando | Não chame quando |\n|---|---|---|\n| **beto** · backend | regra de negócio | só visual |\n'), 'grupo novo nasce com as colunas da origem')
  const emp = editaMembro(EMPRESA, 'beto', { grupo: 'Plataforma' })
  assert.ok(emp.includes('| **beto** · backend | NestJS | só visual |') && !emp.split('## Plataforma')[0].includes('**beto**'))
  const duas = editaMembro(editaMembro(GUIA, 'beto', { grupo: 'Docs' }), 'beto', { grupo: 'Software' })
  assert.ok(duas.includes('| **beto** · backend | regra de negócio | só visual |'), 'ida e volta mantém a linha inteira')
})

test('ALTA 2: só tabelas de especialistas são grupos; Software da empresa vem do arquivo; renomear não muda a ordem', async () => {
  const { listaGrupos, renomeiaGrupo, editaMembro, criaGrupo } = await import('./equipemd')
  assert.deepEqual(listaGrupos(PESSOAL), ['Software', 'Docs', 'Localization'], 'Localization (texto antes da tabela) entra; Roteiros não')
  assert.deepEqual(listaGrupos(EMPRESA), ['Software'], 'tabela principal sem ## é o grupo Software; Roteiros e Fronteiras não')
  assert.throws(() => renomeiaGrupo(EMPRESA, 'Roteiros', 'X'), /não encontrado/)
  assert.throws(() => editaMembro(EMPRESA, 'beto', { grupo: 'Roteiros' }), /não é um grupo/)
  assert.throws(() => criaGrupo(EMPRESA, 'Roteiros'), /Já existe/)
  assert.deepEqual(listaGrupos(renomeiaGrupo(PESSOAL, 'Docs', 'Provas')), ['Software', 'Provas', 'Localization'], 'renomear mantém a posição')
  assert.deepEqual(listaGrupos(renomeiaGrupo(PESSOAL, 'Software', 'Código')), ['Código', 'Docs', 'Localization'])
  const r = renomeiaGrupo(PESSOAL, 'localization', 'ROMs')
  assert.ok(r.includes('## ROMs\n') && r.includes('| **paulo** | GBA |'))
  const e = renomeiaGrupo(EMPRESA, 'Software', 'Código')
  assert.ok(e.includes('## Código\n\n| Quem | Chame quando | Não chame quando |') && e.indexOf('## Código') < e.indexOf('**zeca**'), 'a tabela sem título ganha um')
  assert.deepEqual(listaGrupos(e), ['Código'])
  const movido = editaMembro(EMPRESA, 'beto', { grupo: 'Software' })
  assert.equal(movido, EMPRESA, 'mesmo grupo (Software implícito): nada muda')
  assert.ok(editaMembro(PESSOAL, 'paulo', { grupo: 'Docs' }).includes('| **paulo** | GBA | — |') === false, 'linha de 2 colunas segue com 2')
  // no quadro: grupo de cada membro, ordem do arquivo e lista de grupos, sem listas fixas no painel
  const b = await base()
  await writeFile(join(b, 'pessoal', 'equipe.md'), PESSOAL); await writeFile(join(b, 'empresa', 'equipe.md'), EMPRESA)
  await persona(b, 'pessoal', 'bruno'); await persona(b, 'pessoal', 'ugo'); await persona(b, 'pessoal', 'paulo'); await persona(b, 'empresa', 'zeca')
  const q = await quadro(b)
  assert.deepEqual(q.grupos, { pessoal: ['Software', 'Docs', 'Localization'], empresa: ['Software'] })
  const g = (l: string) => q.membros.filter((m) => !m.bot && m.lado === l).map((m) => `${m.id}:${m.grupo}`)
  assert.deepEqual(g('pessoal'), ['bruno:Software', 'beto:Software', 'ugo:Docs', 'paulo:Localization'], 'ordem do equipe.md')
  assert.deepEqual(g('empresa'), ['zeca:Software', 'beto:Software'])
  const { agrupa } = await import('../panel/grupos.js')
  const tela = agrupa(q.membros.filter((m) => m.lado === 'pessoal'), q.grupos!.pessoal).map((x: { nome: string; ms: unknown[] }) => `${x.nome}:${x.ms.length}`)
  assert.deepEqual(tela, ['Bots:3', 'Software:2', 'Docs:1', 'Localization:1'])
  const { renomearGrupo } = await import('./editar')
  await renomearGrupo(b, { lado: 'pessoal', de: 'Docs', para: 'Provas' })
  const q2 = await quadro(b)
  assert.deepEqual(q2.grupos!.pessoal, ['Software', 'Provas', 'Localization'])
  assert.deepEqual(agrupa(q2.membros.filter((m) => m.lado === 'pessoal'), q2.grupos!.pessoal).map((x: { nome: string }) => x.nome), ['Bots', 'Software', 'Provas', 'Localization'])
  const html = await (await import('node:fs/promises')).readFile(join(process.cwd(), 'panel', 'index.html'), 'utf8')
  assert.ok(!/<option>(Software|Docs|Localization|Processo)/.test(html), 'sem datalist fixo de grupos')
  const js = await (await import('node:fs/promises')).readFile(join(process.cwd(), 'panel', 'equipe.js'), 'utf8')
  assert.ok(!/const (GRUPOS|SOFT)\b/.test(js), 'sem listas fixas de grupo nem de ordem no painel')
  await rm(b, { recursive: true })
})

test('ALTA 3: esperando ao vivo prevalece sobre trabalhando, mesmo com entrada aberta; cartão, barra e fluxo concordam', async () => {
  const { esperando, trabalhando, barra } = await import('./vigia')
  const { situacao, estadoDe } = await import('../panel/fluxo.js')
  const tr = (o: object) => ({ arquivo: 'a.md', titulo: 't', situacao: 'em andamento', aberto: true, parado: false, mexido: 0, chamadoPor: 'Ana', pergunta: '', chat: '', pasta: '', agente: 'Kiro', projeto: 'p', pc: 'x', inicio: '2026-12-22 00:10', ...o })
  const m = (o: object) => ({ id: 'beto', nome: 'Beto', lado: 'pessoal' as const, bot: false, total: 1, ativos: [], fluxo: [], chats: [], ultimo: null, ...o })
  const aberta = tr({}), parada = tr({ parado: true }), pergunta = tr({ situacao: 'aguardando (x)', aberto: false, pergunta: 'Pode?' })
  const esperandoComEntrada = m({ ativos: [aberta], fluxo: [aberta], vivo: 'esperando' })
  assert.deepEqual([esperando(esperandoComEntrada as never), trabalhando(esperandoComEntrada as never)], [true, false], 'Orca esperando + entrada aberta = esperando')
  assert.equal(situacao(esperandoComEntrada), 'espera'); assert.equal(estadoDe(esperandoComEntrada, aberta), 'espera', 'o fluxo mostra espera')
  const q = { ok: true, pc: 'x', membros: [esperandoComEntrada] } as never
  assert.equal(barra(q).text, 'Equipe: 1 esperando resposta'); assert.equal(barra(q).tone, 'warning')
  // a mesma resposta em todas as combinações possíveis
  for (const vivo of [undefined, 'trabalhando', 'esperando'] as const) for (const ativos of [[], [aberta], [parada]]) for (const perg of [[], [pergunta]]) {
    const x = m({ vivo, ativos, fluxo: [...ativos, ...perg] }) as never
    const s = situacao(x)
    assert.equal(esperando(x), s === 'espera', JSON.stringify({ vivo, a: ativos.length, p: perg.length }))
    assert.equal(trabalhando(x), s === 'trabalhando', JSON.stringify({ vivo, a: ativos.length, p: perg.length }))
  }
  assert.equal(situacao(m({ vivo: 'trabalhando', ativos: [aberta], fluxo: [aberta] })), 'trabalhando')
  assert.equal(estadoDe(m({ vivo: 'esperando' }), null), 'espera', 'sem entrada também')
  assert.equal(barra({ ok: true, pc: 'x', membros: [m({ vivo: 'trabalhando', ativos: [aberta], fluxo: [aberta] }), esperandoComEntrada] } as never).tooltip, '1 trabalhando · 1 esperando resposta')
})

test('MÉDIA 4: a função editada vale; a reserva só entra quando o equipe.md não tem função', async () => {
  const { papel } = await import('../panel/grupos.js')
  assert.equal(papel({ id: 'beto', lado: 'pessoal', bot: false, funcao: 'servidor' }), 'servidor')
  assert.equal(papel({ id: 'bruno', lado: 'empresa', bot: false, funcao: 'desenho' }), 'desenho')
  assert.equal(papel({ id: 'beto', lado: 'pessoal', bot: false }), 'Especialista', 'sem função escrita: nada de lista embutida')
  assert.equal(papel({ id: 'novo', lado: 'pessoal', bot: false }), 'Especialista')
  assert.equal(papel({ id: 'constructor', lado: 'pessoal', bot: false }), 'Especialista')
  const { editar } = await import('./editar')
  const b = await base(); await writeFile(join(b, 'pessoal', 'equipe.md'), GUIA)
  assert.deepEqual(await editar(b, { lado: 'pessoal', id: 'beto', funcao: 'servidor' }), { ok: true })
  const m = (await quadro(b)).membros.find((v) => v.id === 'beto' && v.lado === 'pessoal')!
  assert.equal(papel(m), 'servidor', 'do equipe.md até o cartão')
  await rm(b, { recursive: true })
})

test('MÉDIA 5: leitura que falha não vira vazio nem apaga os ajustes', async () => {
  const { editar } = await import('./editar')
  const { readFile: ler, writeFile: grava } = await import('node:fs/promises')
  const b = await base(), arq = join(b, '.equipe', 'painel.json'), nomeDe = async () => (await quadro(b)).membros.find((v) => v.id === 'beto' && v.lado === 'pessoal')!.nome
  await writeFile(join(b, 'pessoal', 'equipe.md'), GUIA)
  assert.equal((await quadro(b)).aviso, undefined, 'sem arquivo: sem ajustes e sem aviso')
  assert.deepEqual(await editar(b, { lado: 'pessoal', id: 'beto', nome: 'Pedra' }), { ok: true })
  assert.equal(await nomeDe(), 'Pedra')
  const bom = await ler(arq, 'utf8')
  // JSON pela metade (sync concorrente no meio da gravação)
  await grava(arq, bom.slice(0, bom.length - 15))
  const q = await quadro(b)
  assert.equal(await nomeDe(), 'Pedra', 'mantém o último bom'); assert.ok(q.aviso?.includes('painel.json'), q.aviso)
  const r = await editar(b, { lado: 'pessoal', id: 'beto', emoji: '🪨' })
  assert.equal(r.ok, false); assert.ok(r.erro?.includes('painel.json'), r.erro)
  assert.equal(await ler(arq, 'utf8'), bom.slice(0, bom.length - 15), 'o arquivo não foi sobrescrito')
  // arquivo grande demais
  await grava(arq, JSON.stringify({ v: 1, membros: {}, lixo: 'x'.repeat(250_000) }))
  assert.equal(await nomeDe(), 'Pedra'); assert.ok((await quadro(b)).aviso)
  assert.equal((await editar(b, { lado: 'pessoal', id: 'beto', emoji: '🪨' })).ok, false)
  // formato estranho
  await grava(arq, '[1,2]'); assert.ok((await quadro(b)).aviso)
  // voltou ao normal: lê e grava de novo
  await grava(arq, bom); const q3 = await quadro(b)
  assert.equal(q3.aviso, undefined); assert.equal(await nomeDe(), 'Pedra')
  assert.deepEqual(await editar(b, { lado: 'pessoal', id: 'beto', emoji: '🪨' }), { ok: true })
  assert.ok((await ler(arq, 'utf8')).includes('Pedra'), 'o nome de antes continua')
  await rm(b, { recursive: true })
})

// PNG de ruído, grande de propósito (não comprime): para provar que a foto grande é reduzida antes de ir pela ponte.
function pngRuido(n: number): Buffer {
  const tabela = Array.from({ length: 256 }, (_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = tabela[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
  const chunk = (tipo: string, dados: Buffer) => { const t = Buffer.concat([Buffer.from(tipo), dados]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(dados.length); c.writeUInt32BE(crc(t)); return Buffer.concat([l, t, c]) }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(n, 0); ihdr.writeUInt32BE(n, 4); ihdr[8] = 8; ihdr[9] = 2
  const raw = Buffer.alloc((n * 3 + 1) * n)
  randomBytes(raw.length).copy(raw); for (let i = 0; i < raw.length; i += n * 3 + 1) raw[i] = 0
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

test('MÉDIA 6: imagem maior que a ponte não é enviada (sem Python); pequena vai como está', async () => {
  const { LIMITE_PONTE } = await import('./imagens')
  const b = await mkdtemp(join(tmpdir(), 'equipe-')), casa = join(b, 'bots'); await mkdir(join(casa, 'bia'), { recursive: true })
  const grande = pngRuido(300); assert.ok(grande.length > LIMITE_PONTE, 'o PNG de teste tem ' + grande.length + ' bytes')
  await writeFile(join(casa, 'bia', 'avatar.png'), grande)
  assert.equal(await foto('bia', casa, b, []), null, 'acima do limite da ponte: sem imagem, o painel usa emoji ou inicial')
  const pequena = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  await writeFile(join(casa, 'bia', 'avatar.png'), pequena)
  const u = (await foto('bia', casa, b, []))!
  assert.equal(u, 'data:image/png;base64,' + pequena.toString('base64'))
  assert.ok(u.length < 60_000)
  await rm(b, { recursive: true })
})
test('BAIXA: bot list falhou, id duplicado, Grupo: nas personas, mensagens e edição ocupada', async () => {
  const { editar, renomearGrupo } = await import('./editar')
  const { editaMembro } = await import('./equipemd')
  const { readFile: ler } = await import('node:fs/promises')
  // bot list falhou (lista ainda não carregada): erro claro, não trata bot como especialista
  const antes = Object.keys(BOTS).map((id) => ({ id, lado: BOTS[id], nome: id[0].toUpperCase() + id.slice(1), agente: AGENTE_BOT[id] }))
  const b = await base(); await writeFile(join(b, 'pessoal', 'equipe.md'), GUIA)
  for (const k of Object.keys(BOTS)) delete BOTS[k]
  resetarBotsCarregados()
  const sem = await editar(b, { lado: 'pessoal', id: 'beto', funcao: 'x' })
  assert.equal(sem.ok, false); assert.ok(sem.erro?.includes('orca bot list'), sem.erro)
  assert.equal(await ler(join(b, 'pessoal', 'equipe.md'), 'utf8'), GUIA)
  // com 0 bots carregados (CLI respondeu ok com bots: []): editar especialista funciona
  definirBots([])
  assert.deepEqual(await editar(b, { lado: 'pessoal', id: 'beto', funcao: 'servidor-zero' }), { ok: true })
  await writeFile(join(b, 'pessoal', 'equipe.md'), GUIA)
  definirBots(antes)
  // id duplicado no equipe.md: recusa e não grava
  const dup = GUIA.replace('| **bruno** · arquiteto', '| **beto** · outro | x | y |\n| **bruno** · arquiteto')
  assert.throws(() => editaMembro(dup, 'beto', { funcao: 'z' }), /aparece 2 vezes/)
  await writeFile(join(b, 'pessoal', 'equipe.md'), dup)
  const d = await editar(b, { lado: 'pessoal', id: 'beto', funcao: 'z' })
  assert.equal(d.ok, false); assert.ok(d.erro?.includes('2 vezes'), d.erro); assert.equal(await ler(join(b, 'pessoal', 'equipe.md'), 'utf8'), dup)
  await writeFile(join(b, 'pessoal', 'equipe.md'), GUIA)
  // renomear grupo atualiza "Grupo:" das personas criadas; mover atualiza a do especialista; as outras ficam
  await persona(b, 'pessoal', 'ugo', '- Grupo: Docs\n'); await persona(b, 'pessoal', 'bruno', '- Grupo: Software\r\n')
  assert.deepEqual(await renomearGrupo(b, { lado: 'pessoal', de: 'Docs', para: 'Provas' }), { ok: true })
  assert.ok((await ler(join(b, 'pessoal', 'personas', 'ugo.md'), 'utf8')).includes('- Grupo: Provas\n'))
  assert.ok((await ler(join(b, 'pessoal', 'personas', 'bruno.md'), 'utf8')).includes('- Grupo: Software\r\n'), 'persona de outro grupo não muda')
  assert.equal(await ler(join(b, 'pessoal', 'personas', 'beto.md'), 'utf8'), 'x', 'persona sem linha Grupo: intacta')
  assert.deepEqual(await editar(b, { lado: 'pessoal', id: 'bruno', grupo: 'Provas' }), { ok: true })
  assert.ok((await ler(join(b, 'pessoal', 'personas', 'bruno.md'), 'utf8')).includes('- Grupo: Provas\r\n'))
  // mensagens de grupo inválido dizem o que vale
  const ruim = await editar(b, { lado: 'pessoal', id: 'beto', grupo: '<x>' }), ruim2 = await renomearGrupo(b, { lado: 'pessoal', para: 'a|b' })
  assert.ok(ruim.erro?.includes('letras, números') && ruim2.erro?.includes('letras, números'), ruim.erro + ' / ' + ruim2.erro)
  await writeFile(join(b, 'empresa', 'equipe.md'), EMPRESA)
  const naoGrupo = await editar(b, { lado: 'empresa', id: 'beto', grupo: 'Roteiros' })
  assert.equal(naoGrupo.ok, false); assert.ok(naoGrupo.erro?.includes('não é um grupo') && naoGrupo.erro.includes('Software'), naoGrupo.erro)
  // edição paralela: mensagem clara e nada alterado
  const antesTexto = await ler(join(b, 'pessoal', 'equipe.md'), 'utf8')
  await mkdir(join(b, '.equipe-criar.lock'))
  const ocupado = await editar(b, { lado: 'pessoal', id: 'beto', funcao: 'y' })
  assert.equal(ocupado.ok, false); assert.ok(ocupado.erro?.includes('em andamento') && ocupado.erro.includes('Nada foi alterado'), ocupado.erro)
  assert.equal((await renomearGrupo(b, { lado: 'pessoal', para: 'Nova' })).ok, false)
  assert.equal(await ler(join(b, 'pessoal', 'equipe.md'), 'utf8'), antesTexto)
  await (await import('node:fs/promises')).rmdir(join(b, '.equipe-criar.lock'))
  // manifesto: versão nova, coerente com o README
  const man = JSON.parse(await ler(join(process.cwd(), 'orca-plugin.json'), 'utf8'))
  assert.notEqual(man.version, '0.5.0'); assert.match(man.version, /^\d+\.\d+\.\d+(-[a-z0-9.]+)?$/)
  await rm(b, { recursive: true })
})

test('criar na empresa usa a tabela principal sem título como Software, sem seção duplicada', async () => {
  const { listaGrupos } = await import('./equipemd')
  const { renomearGrupo } = await import('./editar')
  const { readFile: ler } = await import('node:fs/promises')
  const b = await base(), e = join(b, 'empresa', 'equipe.md')
  await writeFile(e, EMPRESA)
  assert.deepEqual(await criar(b, novo), { ok: true, id: 'lirio-azul' })
  const t = await ler(e, 'utf8')
  assert.ok(!/^## Software/m.test(t), 'não nasce ## Software')
  assert.deepEqual(listaGrupos(t), ['Software'])
  const linhas = t.split('\n'), pos = linhas.findIndex((l) => l.startsWith('| **lirio-azul**'))
  assert.equal(linhas[pos], '| **lirio-azul** · Arte | Arte | — |', 'colunas da tabela principal')
  assert.ok(pos > linhas.findIndex((l) => l.startsWith('| **beto**')) && pos < linhas.findIndex((l) => l.includes('trabalha em só leitura')), 'dentro da tabela principal')
  assert.deepEqual(await renomearGrupo(b, { lado: 'empresa', de: 'Software', para: 'Código' }), { ok: true })
  const grupos = (await quadro(b)).membros.filter((m) => m.lado === 'empresa' && !m.bot).map((m) => `${m.id}:${m.grupo}`)
  assert.ok(grupos.includes('lirio-azul:Código') && grupos.includes('beto:Código'), grupos.join(','))
  await rm(b, { recursive: true })
})

test('bot que também é especialista no equipe.md: um cartão só, com a tag bot; bot sem diário e sem entrada aparece no fluxo da empresa', async () => {
  const { descobreBots } = await import('./bots')
  const { liga } = await import('../panel/fluxo.js')
  const { papel, agrupa } = await import('../panel/grupos.js')
  const b = await base(), antes = Object.keys(BOTS).map((id) => ({ id, lado: BOTS[id], nome: id[0].toUpperCase() + id.slice(1), agente: AGENTE_BOT[id] }))
  await mkdir(join(b, 'empresa', 'diario', 'ora'), { recursive: true }) // Ora já tem diário; Zeca ainda não
  const tabela = (l: string) => `# Equipe\n\n**Emojis dos títulos:** 🥄 Zeca · 🪨 Beto.\n\n## Software\n\n| Quem | Chame quando | Não chame quando |\n|---|---|---|\n| **zeca** · demanda e horas | link | código |\n| **beto** · backend | API | visual |\n`
  await writeFile(join(b, 'empresa', 'equipe.md'), tabela('empresa')); const original = await (await import('node:fs/promises')).readFile(join(b, 'empresa', 'equipe.md'), 'utf8')
  await persona(b, 'empresa', 'zeca'); await persona(b, 'pessoal', 'zeca')
  const lista = { result: { bots: [{ name: 'Ora', agent: 'kiro', specialty: 'Orquestrador da EMPRESA do Ana' }, { name: 'Zeca', agent: 'kiro', specialty: 'Acompanhante de horas da EMPRESA do Ana: vigia o CI tracker' }, { name: 'Bia', agent: 'kiro', specialty: 'Orquestrador pessoal (lado PESSOAL)' }] } }
  await descobreBots(b, async () => lista)
  assert.deepEqual({ ...BOTS }, { ora: 'empresa', zeca: 'empresa', bia: 'pessoal' }, 'sem pasta de diário, o lado vem da especialidade no Orca')
  const q = await quadro(b)
  const zecas = q.membros.filter((m) => m.id === 'zeca').map((m) => `${m.lado}:${m.bot}`)
  assert.deepEqual(zecas, ['empresa:true'], 'id de bot é só bot, nos dois lados, mesmo com persona em ambos')
  const bot = q.membros.find((m) => m.id === 'zeca' && m.lado === 'empresa')!
  assert.deepEqual([bot.nome, bot.emoji, bot.grupo, bot.funcao], ['Zeca', '🥄', undefined, 'Acompanhante de horas'], 'bot não herda grupo nem função do especialista (a função é a do Orca)')
  assert.equal(papel(bot), 'Bot · Acompanhante de horas'); assert.ok(!/professor/i.test(papel(bot)))
  for (const m of q.membros.filter((x) => x.bot)) assert.ok(papel(m).startsWith('Bot · '), m.id)
  const empresa = agrupa(q.membros.filter((m) => m.lado === 'empresa'), q.grupos!.empresa)
  assert.deepEqual(empresa.map((g: { nome: string; ms: { id: string }[] }) => `${g.nome}:${g.ms.map((m) => m.id).join('+')}`), ['Bots:ora+zeca', 'Software:beto'])
  assert.deepEqual(q.membros.filter((m) => m.lado === 'empresa' && m.id === 'zeca').length, 1)
  const { ramos } = liga(q.membros, 'empresa')
  assert.deepEqual(ramos.map((r: { m: { id: string } }) => r.m.id), ['ora', 'zeca'], 'o bot sem entrada tem ramo no fluxo da empresa')
  assert.equal(ramos[1].estado, 'livre')
  assert.equal(liga(q.membros, 'pessoal').ramos.some((r: { m: { id: string } }) => r.m.id === 'zeca'), false, 'e não aparece no fluxo pessoal')
  assert.equal(await (await import('node:fs/promises')).readFile(join(b, 'empresa', 'equipe.md'), 'utf8'), original, 'equipe.md intacto')
  assert.equal(await ladoDoBot(b, 'zeca', 'sem pista', join(b, 'bots')), 'sem'); assert.equal(await ladoDoBot(b, 'novo', 'Bot da EMPRESA', join(b, 'bots')), 'empresa')
  definirBots(antes); await rm(b, { recursive: true })
})

test('lado do bot: escolha no config, pasta de diário, especialidade, SOUL.md, lado único; sem pista vai para "sem lado"', async () => {
  const { descobreBots, ladoPorPistas } = await import('./bots')
  const { liga } = await import('../panel/fluxo.js')
  const { editar } = await import('./editar')
  const { readFile: ler } = await import('node:fs/promises')
  const b = await base(), casa = join(b, 'bots'), antes = Object.keys(BOTS).map((id) => ({ id, lado: BOTS[id], nome: id[0].toUpperCase() + id.slice(1), agente: AGENTE_BOT[id] }))
  assert.deepEqual([ladoPorPistas('da EMPRESA'), ladoPorPistas('lado PESSOAL'), ladoPorPistas('EMPRESA e PESSOAL'), ladoPorPistas('empresa pessoal minúsculas')], ['empresa', 'pessoal', null, null])
  await mkdir(join(b, 'pessoal', 'diario', 'bia'), { recursive: true })
  await mkdir(join(casa, 'alma'), { recursive: true }); await writeFile(join(casa, 'alma', 'SOUL.md'), 'Você trabalha para a EMPRESA.')
  await mkdir(join(casa, 'ambiguo'), { recursive: true }); await writeFile(join(casa, 'ambiguo', 'SOUL.md'), 'EMPRESA ou PESSOAL, não diz')
  const bot = (name: string, specialty?: string) => ({ name, agent: 'kiro', ...(specialty ? { specialty } : {}) })
  const lista = { result: { bots: [bot('Bia', 'da EMPRESA'), bot('Escolhido', 'lado PESSOAL'), bot('Descrito', 'Acompanhante da EMPRESA'), bot('Alma'), bot('Ambiguo'), bot('Perdido')] } }
  definirConfig({ usuario: 'Ana', lados: LADOS_TESTE, padroes: { grupo: 'Software', emoji: '👤' }, bots: { escolhido: 'empresa' } })
  await descobreBots(b, async () => lista, casa)
  assert.deepEqual({ ...BOTS }, { bia: 'pessoal', escolhido: 'empresa', descrito: 'empresa', alma: 'empresa', ambiguo: 'sem', perdido: 'sem' }, 'escolha > pasta > especialidade > SOUL.md > sem lado')
  const q = await quadro(b, casa)
  assert.equal(q.ok && !q.incompleto, true, 'lado sem não conta como falha de leitura')
  assert.deepEqual(q.membros.filter((m) => m.bot && m.lado === 'sem').map((m) => m.id), ['ambiguo', 'perdido'])
  assert.deepEqual(liga(q.membros, 'tudo').ramos.map((r: { m: { id: string } }) => r.m.id).filter((i: string) => ['perdido', 'alma'].includes(i)), ['alma', 'perdido'])
  assert.equal(liga(q.membros, 'empresa').ramos.some((r: { m: { id: string } }) => r.m.id === 'perdido'), false)
  // editar o nome do bot sem lado grava no painel.json
  assert.deepEqual(await editar(b, { lado: 'sem', id: 'perdido', nome: 'Perdido 2' }), { ok: true })
  assert.equal((await quadro(b, casa)).membros.find((m) => m.id === 'perdido')!.nome, 'Perdido 2')
  assert.equal(JSON.parse(await ler(join(b, '.equipe', 'painel.json'), 'utf8')).membros['sem/perdido'].nome, 'Perdido 2')
  assert.equal((await editar(b, { lado: 'sem', id: 'beto', nome: 'X' })).ok, false, 'lado sem só vale para bot')
  // um lado só na configuração: bot sem pista fica nele, em vez de "sem lado"
  definirConfig({ usuario: 'Ana', lados: [{ id: 'geral', nome: 'Geral', emoji: '👥', pistas: ['GERAL'] }] })
  await descobreBots(b, async () => lista, casa)
  assert.equal(BOTS.perdido, 'geral')
  definirConfig({ usuario: 'Ana', lados: LADOS_TESTE, padroes: { grupo: 'Software', emoji: '👤' } })
  definirBots(antes); await rm(b, { recursive: true })
})
test('worker "🪨 Beto · Kiro · painel-equipe" trabalhando aparece no fluxo do lado certo, com entrada ou sem', async () => {
  const { liga } = await import('../panel/fluxo.js')
  const { utimes } = await import('node:fs/promises')
  const b = await base(), dEmp = join(b, 'empresa', 'diario', 'beto'), dPes = join(b, 'pessoal', 'diario', 'beto'), sessao = '00000000-0000-4000-8000-000000000002'
  await mkdir(dEmp, { recursive: true }); await mkdir(join(b, 'empresa', 'diario', 'ora'), { recursive: true })
  const entrada = (s: string, chat: string, por: string) => `# Painel\n\n- Situação: ${s}\n- Quem: Beto · Kiro\n- Chamado por: ${por}\n- Projeto: painel-equipe\n- PC: WORKSTATION\n- Início: 2026-12-22 10:26\n- Chat: orca_session_id:${chat}\n\n## Pedido\n\nx\n`
  const agentes = interpretaAgentes(JSON.stringify({ result: { agents: [{ orcaSessionId: sessao.toUpperCase(), title: '🪨 Beto · Kiro · painel-equipe', agent: 'kiro', state: 'working', hostId: 'local' }] } }))
  const aplica = async () => {
    const q = await quadro(b), info = new Map<string, { titulo: string; agente: string }>(), vivos = aoVivo(agentes, q, info)
    for (const m of q.membros) { const k = `${m.lado}/${m.id}`, v = vivos.get(k); if (v) { m.vivo = v; const i = info.get(k); if (i) { m.vivoTitulo = i.titulo; m.vivoAgente = i.agente } } }
    return { q, vivos, info }
  }
  const noFluxo = (q: Awaited<ReturnType<typeof quadro>>, lado: string) => liga(q.membros, lado).ramos.flatMap((r: { m: { id: string }; filhos: { m: { id: string }; x: unknown }[] }) => r.filhos.map((f) => `${r.m.id}>${f.m.id}:${f.x ? 'entrada' : 'ao-vivo'}`))
    .concat(liga(q.membros, lado).soltos.map((s: { m: { id: string }; x: unknown }) => `solto>${s.m.id}:${s.x ? 'entrada' : 'ao-vivo'}`))
  // 1) entrada aberta com o chat deste agente, na empresa: casa pelo chat, não pelo título
  await writeFile(join(dPes, '2026-12-20-100000-host-b-0002.md'), entrada('concluído', 'outro-chat', 'Bia'))
  await utimes(join(dPes, '2026-12-20-100000-host-b-0002.md'), new Date('2026-12-20T10:00:00'), new Date('2026-12-20T10:00:00'))
  await writeFile(join(dEmp, '2026-12-22-102630-host-a-0001.md'), entrada('em andamento', sessao, 'Ora'))
  let r = await aplica()
  assert.deepEqual([...r.vivos], [['empresa/beto', 'trabalhando']])
  assert.deepEqual(noFluxo(r.q, 'empresa'), ['ora>beto:entrada']); assert.deepEqual(noFluxo(r.q, 'pessoal'), [])
  // 2) entrada fechada entre duas (Orca ainda diz working): sem chat que case, vale o lado do trabalho mais recente, e aparece mesmo sem entrada aberta
  await writeFile(join(dEmp, '2026-12-22-102630-host-a-0001.md'), entrada('concluído (2026-12-22 10:40)', 'chat-antigo', 'Ora'))
  await utimes(join(dPes, '2026-12-20-100000-host-b-0002.md'), new Date('2026-12-20T10:00:00'), new Date('2026-12-20T10:00:00'))
  r = await aplica()
  assert.deepEqual([...r.vivos], [['empresa/beto', 'trabalhando']], 'o lado da empresa, não o primeiro (pessoal)')
  assert.deepEqual(noFluxo(r.q, 'empresa'), ['solto>beto:ao-vivo'], 'sem herdar o último chamador')
  assert.deepEqual(noFluxo(r.q, 'pessoal'), [])
  const m = r.q.membros.find((v) => v.id === 'beto' && v.lado === 'empresa')!
  assert.deepEqual([m.vivoTitulo, m.vivoAgente], ['🪨 Beto · Kiro · painel-equipe', 'kiro'], 'título do Orca: emoji, persona, agente e projeto')
  assert.equal(situacao(m), 'trabalhando')
  // 3) sem nenhuma entrada em lado nenhum: solto, ainda assim visível
  await rm(dEmp, { recursive: true }); await rm(dPes, { recursive: true }); await mkdir(dPes, { recursive: true })
  r = await aplica()
  assert.deepEqual(r.vivos.size, 1); assert.ok(noFluxo(r.q, 'tudo').some((s: string) => s.endsWith('beto:ao-vivo')), noFluxo(r.q, 'tudo').join())
  // esperando também aparece
  agentes[0].trabalhando = false; agentes[0].espera = true
  r = await aplica(); assert.equal(r.q.membros.find((v) => v.id === 'beto' && v.vivo)?.vivo, 'esperando')
  await rm(b, { recursive: true })
})

test('fluxo e retratos agrupados por lado; função do bot vem do Orca ou do painel; workers ligados ao bot no grupo dele', async () => {
  const { descobreBots, resumoDoPapel } = await import('./bots')
  const { liga, agrupaFluxo } = await import('../panel/fluxo.js')
  const { papel, agrupa } = await import('../panel/grupos.js')
  const { editar } = await import('./editar')
  const { readFile: ler } = await import('node:fs/promises')
  assert.deepEqual(['Orquestrador pessoal do Ana no Orca (lado PESSOAL). Entende o pedido', 'Orquestrador da EMPRESA do Ana no Orca: refina a demanda', 'Orquestrador da EMPRESA do Ana no Orca, com o mesmo papel do Ora: refina', 'Acompanhante de horas da EMPRESA do Ana: vigia o CI tracker da empresa a cada 30 minutos e avisa se o lancamento de…', ''].map(resumoDoPapel),
    ['Orquestrador pessoal', 'Orquestrador', 'Orquestrador', 'Acompanhante de horas', ''])
  const b = await base(), casa = join(b, 'bots'), antes = Object.keys(BOTS).map((id) => ({ id, lado: BOTS[id], nome: id[0].toUpperCase() + id.slice(1), agente: AGENTE_BOT[id] }))
  for (const [l, id] of [['pessoal', 'bia'], ['pessoal', 'kai'], ['empresa', 'ora'], ['empresa', 'zeca']]) await mkdir(join(b, l, 'diario', id), { recursive: true })
  const bot = (name: string, specialty: string) => ({ name, agent: 'kiro', specialty })
  await descobreBots(b, async () => ({ result: { bots: [bot('Bia', 'Orquestrador pessoal do Ana (lado PESSOAL)'), bot('Kai', 'Orquestrador pessoal (lado PESSOAL)'), bot('Ora', 'Orquestrador da EMPRESA do Ana no Orca: refina'), bot('Zeca', 'Acompanhante de horas da EMPRESA do Ana: vigia o CI tracker'), bot('Perdido', 'sem pista')] } }), casa)
  // worker da empresa ativado pelo Ora e outro, concluído há pouco, ativado pelo Zeca; um concluído há muito tempo
  const luis = join(b, 'empresa', 'diario', 'luis'), sonia = join(b, 'empresa', 'diario', 'sonia'), beto = join(b, 'empresa', 'diario', 'beto')
  for (const d of [luis, sonia, beto]) await mkdir(d, { recursive: true })
  for (const id of ['luis', 'sonia']) await persona(b, 'empresa', id)
  const ent = (s: string, por: string) => `# T\n\n- Situação: ${s}\n- Quem: X · Kiro\n- Chamado por: ${por}\n- Projeto: p\n- PC: WORKSTATION\n- Início: 2026-12-22 10:00\n`
  await writeFile(join(luis, '2026-12-22-100000-host-a-0001.md'), ent('em andamento', 'Ora'))
  await writeFile(join(sonia, '2026-12-22-100000-host-a-0001.md'), ent('concluído (2026-12-22 10:05)', 'Ora'))
  await writeFile(join(beto, '2026-12-22-100000-host-a-0001.md'), ent('concluído (2026-12-22 10:05)', 'Ora'))
  await utimes(join(beto, '2026-12-22-100000-host-a-0001.md'), new Date(Date.now() - 3 * (15 * 60_000)), new Date(Date.now() - 3 * (15 * 60_000)))
  const q = await quadro(b, casa)
  // função do bot: a do Orca; o painel pode trocar e limpar
  const fn = (id: string) => q.membros.find((m) => m.id === id && m.bot)!.funcao
  assert.deepEqual([fn('zeca'), fn('ora'), fn('bia')], ['Acompanhante de horas', 'Orquestrador', 'Orquestrador pessoal'])
  assert.equal(papel(q.membros.find((m) => m.id === 'zeca')!), 'Bot · Acompanhante de horas')
  assert.deepEqual(await editar(b, { lado: 'empresa', id: 'zeca', funcao: 'Acompanhamento de horas' }), { ok: true })
  assert.equal((await quadro(b, casa)).membros.find((m) => m.id === 'zeca')!.funcao, 'Acompanhamento de horas')
  assert.equal((await editar(b, { lado: 'empresa', id: 'zeca', quando: 'x' })).ok, false, 'Chame quando continua só de especialista')
  assert.ok((await ler(join(b, '.equipe', 'painel.json'), 'utf8')).includes('Acompanhamento de horas'))
  assert.deepEqual(await editar(b, { lado: 'empresa', id: 'zeca', funcao: '' }), { ok: true })
  assert.equal((await quadro(b, casa)).membros.find((m) => m.id === 'zeca')!.funcao, 'Acompanhante de horas', 'vazio volta à função do Orca')
  // fluxo com filtro Tudo: um grupo por lado, com o nome do lado; bot sem lado em "Sem lado"
  const q2 = await quadro(b, casa), { ramos, soltos } = liga(q2.membros, 'tudo')
  const grupos = agrupaFluxo({ ramos, soltos }, q2.lados)
  assert.deepEqual(grupos.map((g: { lado: string; titulo: string; ramos: { m: { id: string } }[] }) => `${g.titulo}:${g.ramos.map((r) => r.m.id).join('+')}`), ['Pessoal:bia+kai', 'Empresa:ora+zeca', 'Sem lado:perdido'])
  const ora = ramos.find((r: { m: { id: string } }) => r.m.id === 'ora')
  assert.deepEqual(ora.filhos.map((f: { m: { id: string }; x: { aberto: boolean } }) => `${f.m.id}:${f.x.aberto ? 'aberto' : 'concluído'}`).sort(), ['luis:aberto'], 'workers dentro do grupo do bot que os ativou; concluídos saem imediatamente')
  assert.equal(grupos[1].ramos.some((r: { m: { id: string } }) => r.m.id === 'ora'), true)
  assert.deepEqual(agrupaFluxo(liga(q2.membros, 'empresa'), q2.lados).map((g: { lado: string }) => g.lado), ['empresa'], 'filtro Empresa: só o grupo da empresa')
  assert.deepEqual(agrupaFluxo({ ramos: [], soltos: [] }), [])
  assert.equal(liga(q2.membros, 'tudo', Date.now() + 2 * (15 * 60_000)).ramos.find((r: { m: { id: string } }) => r.m.id === 'ora').filhos.length, 1, 'passado o prazo, só o que está em aberto')
  // retratos: bots separados por lado, cada um no grupo Bots do seu lado
  for (const l of ['pessoal', 'empresa']) assert.deepEqual(agrupa(q2.membros.filter((m) => m.lado === l), []).filter((g: { nome: string }) => g.nome === 'Bots').map((g: { ms: { id: string }[] }) => g.ms.map((m) => m.id)), [l === 'pessoal' ? ['bia', 'kai'] : ['ora', 'zeca']])
  // o painel usa tudo isso e não tem mais o texto fixo
  const js = await ler(join(process.cwd(), 'panel', 'equipe.js'), 'utf8'), css = await ler(join(process.cwd(), 'panel', 'equipe.css'), 'utf8')
  assert.ok(js.includes('agrupaFluxo') && js.includes('grupo-fluxo') && js.includes('T.bot') && !js.includes('Orquestração'))
  assert.ok(/\.grupo-fluxo \{[^}]*container-type: inline-size/.test(css) && /@container \(max-width: 520px\) \{ \.ramo \{ grid-template-columns: minmax\(0, 1fr\)/.test(css), 'grupo estreito empilha bot e workers')
  definirBots(antes); await rm(b, { recursive: true })
})

test('emoji vazio no Editar é "sem emoji" (gravado explicitamente); ausente herda do equipe.md; null volta a herdar', async () => {
  const { editar } = await import('./editar')
  const { readFile: ler } = await import('node:fs/promises')
  const EMO = '# Equipe · PESSOAL\n\n**Emojis dos títulos:** 👑 Sara · 🪨 Beto.\n\n## Docs\n\n| Quem | Chame quando |\n|---|---|\n| **sara** · docs | edital |\n| **beto** · backend | api |\n'
  const b = await base(), arq = join(b, '.equipe', 'painel.json'), emojiDe = async (id: string, lado = 'pessoal') => (await quadro(b, join(b, 'bots'))).membros.find((m) => m.id === id && m.lado === lado)!.emoji
  await writeFile(join(b, 'pessoal', 'equipe.md'), EMO); await persona(b, 'pessoal', 'sara')
  assert.equal(await emojiDe('sara'), '👑', 'sem ajuste: herda do equipe.md')
  assert.deepEqual(await editar(b, { lado: 'pessoal', id: 'sara', emoji: '' }), { ok: true })
  assert.equal(await emojiDe('sara'), '', 'ajuste explícito vazio: sem emoji, não cai de volta no 👑')
  assert.equal(JSON.parse(await ler(arq, 'utf8')).membros['pessoal/sara'].emoji, '', 'gravado como "" e não apagado')
  assert.equal(await emojiDe('beto'), '🪨', 'os outros continuam herdando')
  assert.ok((await ler(join(b, 'pessoal', 'equipe.md'), 'utf8')) === EMO, 'equipe.md intacto')
  // vale também depois de reler o arquivo do zero e ao mexer em outro campo do mesmo cartão
  assert.deepEqual(await editar(b, { lado: 'pessoal', id: 'sara', nome: 'Rei' }), { ok: true })
  const q = (await quadro(b, join(b, 'bots'))).membros.find((m) => m.id === 'sara')!
  assert.deepEqual([q.nome, q.emoji], ['Rei', ''])
  // escolher um emoji de novo, e voltar a herdar com null
  assert.deepEqual(await editar(b, { lado: 'pessoal', id: 'sara', emoji: '🐚' }), { ok: true }); assert.equal(await emojiDe('sara'), '🐚')
  assert.deepEqual(await editar(b, { lado: 'pessoal', id: 'sara', emoji: null }), { ok: true }); assert.equal(await emojiDe('sara'), '👑')
  assert.equal((await editar(b, { lado: 'pessoal', id: 'sara', emoji: 'abc' })).ok, false)
  // bot: sem emoji também vale
  await mkdir(join(b, 'bots', 'bia'), { recursive: true })
  assert.deepEqual(await editar(b, { lado: 'pessoal', id: 'bia', emoji: '🌳' }), { ok: true }); assert.equal(await emojiDe('bia'), '🌳')
  assert.deepEqual(await editar(b, { lado: 'pessoal', id: 'bia', emoji: '' }), { ok: true }); assert.equal(await emojiDe('bia'), '')
  // o painel: cartão e título não mostram emoji vazio
  const js = await ler(join(process.cwd(), 'panel', 'equipe.js'), 'utf8')
  assert.ok(js.includes("(m.emoji && fotos[fk(m)] ? m.emoji + ' ' : '')") && js.includes('`${m.lado}/${m.id}`') && js.includes('t(m.emoji || m.nome[0])'), 'emoji vazio: sem emoji no título e inicial no lugar do ícone')
  await rm(b, { recursive: true })
})

test('regra geral: id que é bot no Orca é só bot (quadro, fluxo, retratos), e chat concluído com o nome dele não é instanciado', async () => {
  const { descobreBots } = await import('./bots')
  const { liga, agrupaFluxo, situacao } = await import('../panel/fluxo.js')
  const { agrupa } = await import('../panel/grupos.js')
  const b = await base(), antes = Object.keys(BOTS).map((id) => ({ id, lado: BOTS[id], nome: id[0].toUpperCase() + id.slice(1), agente: AGENTE_BOT[id] }))
  // cópia do equipe.md da empresa com zeca na tabela principal (Software), persona nos dois lados e bot sem pasta de diário
  const EMP = '# Equipe · EMPRESA\n\n**Emojis dos títulos:** 🥄 Zeca · 🪨 Beto.\n\n| Quem | Chame quando | Não chame quando |\n|---|---|---|\n| **zeca** · demanda e horas | link de demanda | código |\n| **beto** · backend | NestJS | visual |\n\n## Roteiros\n\n| Pedido | Sequência |\n|---|---|\n| x | zeca → beto |\n'
  await writeFile(join(b, 'empresa', 'equipe.md'), EMP); await persona(b, 'empresa', 'zeca'); await persona(b, 'pessoal', 'zeca')
  await mkdir(join(b, 'empresa', 'diario', 'ora'), { recursive: true })
  const bot = (name: string, specialty: string) => ({ name, agent: 'kiro', specialty })
  await descobreBots(b, async () => ({ result: { bots: [bot('Ora', 'Orquestrador da EMPRESA'), bot('Zeca', 'Acompanhante de horas da EMPRESA do Ana: vigia')] } }), join(b, 'bots'))
  const q = await quadro(b, join(b, 'bots'))
  assert.deepEqual(q.membros.filter((m) => m.id === 'zeca').map((m) => `${m.lado}:${m.bot}:${m.grupo}`), ['empresa:true:undefined'], 'nenhum cartão de especialista')
  const chat = (state: string) => interpretaAgentes(JSON.stringify({ result: { agents: [{ orcaSessionId: 'aa11', title: 'Zeca', agent: 'kiro', state, hostId: 'local' }] } }))
  // chat concluído com o nome do bot (e da persona): não conta como trabalhando nem instanciado
  assert.deepEqual([...aoVivo(chat('done'), q)], [], 'done não é instanciado')
  assert.deepEqual(conferente()(chat('done'), q), [], 'nem gera alarme')
  assert.equal(situacao(q.membros.find((m) => m.id === 'zeca')!), 'livre')
  // rodando de verdade: vale para o bot da empresa, e só para ele
  assert.deepEqual([...aoVivo(chat('working'), q)], [['empresa/zeca', 'trabalhando']])
  // grupos dos retratos: bot só em Bots; Software só tem o beto
  const emp = agrupa(q.membros.filter((m) => m.lado === 'empresa'), q.grupos!.empresa).map((g: { nome: string; ms: { id: string }[] }) => `${g.nome}:${g.ms.map((m) => m.id).join('+')}`)
  assert.deepEqual(emp, ['Bots:ora+zeca', 'Software:beto'])
  assert.equal(q.membros.some((m) => m.lado === 'pessoal' && m.id === 'zeca'), false, 'pessoal não tem nada dele')
  // fluxo: sem entrada de diário, o bot está no grupo da empresa
  const g = agrupaFluxo(liga(q.membros, 'tudo'), q.lados).map((x: { titulo: string; ramos: { m: { id: string } }[] }) => `${x.titulo}:${x.ramos.map((r) => r.m.id).join('+')}`)
  assert.deepEqual(g, ['Empresa:ora+zeca'])
  definirBots(antes); await rm(b, { recursive: true })
})

test('Retratos da empresa: 4 bots + persona zeca no equipe.md = um Zeca só, em Bots, com a etiqueta Bot, fora do Software; grupos com caixa tracejada', async () => {
  const { descobreBots } = await import('./bots')
  const { agrupa, papel } = await import('../panel/grupos.js')
  const { readFile: ler } = await import('node:fs/promises')
  const b = await base(), antes = Object.keys(BOTS).map((id) => ({ id, lado: BOTS[id], nome: id[0].toUpperCase() + id.slice(1), agente: AGENTE_BOT[id] }))
  const EMP = '# Equipe · EMPRESA\n\n**Emojis dos títulos:** 🥄 Zeca · 🪨 Beto.\n\n| Quem | Chame quando | Não chame quando |\n|---|---|---|\n| **zeca** · demanda e horas | link | código |\n| **beto** · backend | API | visual |\n'
  await writeFile(join(b, 'empresa', 'equipe.md'), EMP); await persona(b, 'empresa', 'zeca')
  const bot = (name: string) => ({ name, agent: 'kiro', specialty: 'Orquestrador da EMPRESA do Ana' })
  await descobreBots(b, async () => ({ result: { bots: ['Ora', 'Rui', 'Sol', 'Zeca'].map(bot) } }), join(b, 'bots'))
  const q = await quadro(b, join(b, 'bots')), emp = q.membros.filter((m) => m.lado === 'empresa')
  assert.equal(emp.filter((m) => m.id === 'zeca').length, 1, 'um cartão só')
  const g = agrupa(emp, q.grupos!.empresa)
  assert.deepEqual(g.map((x: { nome: string; ms: { id: string }[] }) => `${x.nome}:${x.ms.map((m) => m.id).join('+')}`), ['Bots:ora+rui+sol+zeca', 'Software:beto'])
  const legenda = papel(emp.find((m) => m.id === 'zeca')!)
  assert.ok(legenda.startsWith('Bot · ') && !/professor/i.test(legenda), legenda)
  for (const f of ['equipe.js', 'grupos.js', 'index.html', 'equipe.css']) assert.ok(!/professor/i.test(await ler(join(process.cwd(), 'panel', f), 'utf8')), f + ' não tem "Professor" fixo')
  const js = await ler(join(process.cwd(), 'panel', 'equipe.js'), 'utf8'), css = await ler(join(process.cwd(), 'panel', 'equipe.css'), 'utf8')
  assert.ok(js.includes('grupo-caixa') && js.includes('com-titulo') && /\.grupo-caixa[^{]*\{[^}]*dashed/.test(css) && /\.grupo-fluxo\.com-titulo[^{]*\{[^}]*dashed/.test(css), 'caixa tracejada nos dois')
  definirBots(antes); await rm(b, { recursive: true })
})

test('persona sem linha na tabela (mara, nina): aparece no grupo da seção que a cita e pode ser movida e editada, sem mexer no equipe.md', async () => {
  const { editar, renomearGrupo } = await import('./editar')
  const { readFile: ler } = await import('node:fs/promises')
  // equipe.md com membros citados apenas em lista fora da tabela: paulo, rita e davi na tabela; mara e nina só nos bullets
  const REAL = '# Equipe · PESSOAL\n\n**Emojis dos títulos:** 🎮 Paulo · ⚡ Rita · 🧬 Davi · 🪙 Mara · 🦉 Nina · 📚 Ugo.\n\n## Docs\n\n| Quem | Chame quando |\n|---|---|\n| **ugo** | manual |\n\n## Localization\n\nConfira o alvo primeiro:\n\n| Quem | Alvo |\n|---|---|\n| **paulo** | Web (`.json`): app |\n| **rita** | Desktop (`.po`): ui |\n| **davi** | Mobile (`.xml`): strings |\n\n- **Tradução:** extrator gera → **mara** traduz → **nina** revisa → empacota. Reprovado volta para o mara.\n- Texto cortado ou caractere estranho: nina aponta; se for tamanho da frase, mara.\n'
  const b = await base(), eq = join(b, 'pessoal', 'equipe.md')
  await writeFile(eq, REAL); for (const id of ['mara', 'nina', 'paulo', 'ugo']) await persona(b, 'pessoal', id, '- Grupo: Localization\n')
  const m = async (id: string) => (await quadro(b, join(b, 'bots'))).membros.find((v) => v.id === id && v.lado === 'pessoal')!
  // 2) hoje ficariam em "Outros"; agora ficam no grupo da seção que os cita
  assert.deepEqual([(await m('mara')).grupo, (await m('nina')).grupo, (await m('paulo')).grupo, (await m('mara')).semLinha, (await m('paulo')).semLinha], ['Localization', 'Localization', 'Localization', true, undefined])
  assert.equal((await m('ugo')).grupo, 'Docs')
  // 1) mover e editar a função: guardado no painel; o equipe.md fica byte a byte igual
  assert.deepEqual(await editar(b, { lado: 'pessoal', id: 'mara', grupo: 'docs', funcao: 'Tradução PT-BR' }), { ok: true })
  assert.equal(await ler(eq, 'utf8'), REAL, 'equipe.md intacto')
  const mara = await m('mara')
  assert.deepEqual([mara.grupo, mara.funcao, mara.semLinha], ['Docs', 'Tradução PT-BR', true], 'grupo normalizado para o nome real do grupo')
  assert.equal((await m('nina')).grupo, 'Localization', 'o outro não mudou')
  assert.ok((await ler(join(b, 'pessoal', 'personas', 'mara.md'), 'utf8')).includes('- Grupo: Docs'), 'a linha Grupo: da persona acompanha')
  // "Chame quando" precisa de linha na tabela: erro claro
  const q = await editar(b, { lado: 'pessoal', id: 'nina', quando: 'auditar texto' })
  assert.equal(q.ok, false); assert.ok(q.erro?.includes('Chame quando') && q.erro.includes('equipe.md não é alterado'), q.erro)
  // renomear o grupo leva quem está só no painel
  assert.deepEqual(await renomearGrupo(b, { lado: 'pessoal', de: 'Docs', para: 'Provas' }), { ok: true })
  assert.equal((await m('mara')).grupo, 'Provas'); assert.equal((await m('ugo')).grupo, 'Provas')
  // voltar à seção original
  assert.deepEqual(await editar(b, { lado: 'pessoal', id: 'mara', grupo: 'Localization' }), { ok: true }); assert.equal((await m('mara')).grupo, 'Localization')
  // quem tem linha continua indo pelo equipe.md
  assert.deepEqual(await editar(b, { lado: 'pessoal', id: 'paulo', grupo: 'Provas' }), { ok: true })
  assert.ok((await ler(eq, 'utf8')).includes('| **paulo** | Web (`.json`): app |') && (await m('paulo')).semLinha === undefined)
  // 3) erro de verdade no painel: sem equipe.md, a causa vai junto
  await rm(eq)
  const sem = await editar(b, { lado: 'pessoal', id: 'mara', grupo: 'Provas' })
  assert.equal(sem.ok, false); assert.ok(sem.erro?.includes('não existe') && !/ENOENT|no such file/i.test(sem.erro), sem.erro) // erro de disco em português, com o que fazer
  const { readFile: ler2 } = await import('node:fs/promises')
  const js = await ler2(join(process.cwd(), 'panel', 'editar.js'), 'utf8')
  assert.ok(js.includes("erro.textContent = r.erro"), 'o painel mostra o erro do worker')
  await rm(b, { recursive: true })
})

test('abrir o chat de um agente do Orca: acha o espaço pelo agente ao vivo (não pela pasta do diário) e sempre diz o motivo', async () => {
  const { abreChat } = await import('./abrir')
  const HOME = 'C:/Users/fulano/orca/projects/Home'
  const agente = { id: '00000000-0000-4000-8000-000000000002', titulo: '🪨 Beto · Kiro · painel-equipe', agente: 'kiro', espaco: `00000000-0000-4000-8000-000000000003::C:\\Users\\fulano\\orca\\projects\\Home`, trabalhando: true }
  const feito = (opcoes: { terminal?: string | null; lista?: unknown[]; focado?: boolean; falha?: string } = {}) => {
    const chamadas: string[] = []
    const orca = { host: { call: async (m: string, p?: any) => {
      chamadas.push(m + (p?.workspaceId ? ' ' + p.workspaceId : '') + (p?.terminalId ? ' ' + p.terminalId : ''))
      if (opcoes.falha === m) throw new Error('falhou ' + m)
      if (m === 'workspace.list') return { workspaces: opcoes.lista ?? [{ id: 'ws-home', name: 'My Workspace', project: 'Home', path: HOME, hostId: 'local' }, { id: 'ws-outro', name: 'x', path: 'C:/outro', hostId: 'local' }] }
      if (m === 'agents.list') return { agents: [{ terminalId: opcoes.terminal ?? null, sessionId: agente.id.toUpperCase(), title: agente.titulo, agent: 'kiro', state: 'working' }] }
      if (m === 'terminal.focus') return { focused: opcoes.focado ?? true }
      if (m === 'workspace.open') return { opened: true }
      throw new Error('inesperado ' + m)
    } } } as never
    return { orca, chamadas }
  }
  // 1) há terminal do agente: foca o terminal
  let { orca, chamadas } = feito({ terminal: 't-1' })
  assert.deepEqual(await abreChat(orca, agente), { aberto: 'chat' }); assert.deepEqual(chamadas, ['workspace.list', 'agents.list ws-home', 'terminal.focus t-1'])
  // 2) chat estruturado (sem terminal): abre o espaço Home e diz o título para achar a aba; o id do espaço vem do caminho depois de "::"
  ;({ orca, chamadas } = feito())
  const r2 = await abreChat(orca, agente)
  assert.equal(r2.aberto, 'pasta'); assert.ok(r2.motivo?.includes('Abri Home') && r2.motivo.includes('🪨 Beto · Kiro · painel-equipe'), r2.motivo)
  assert.equal(chamadas.at(-1), 'workspace.open ws-home')
  // 3) terminal que não deixa focar: cai no espaço, sem silêncio
  ;({ orca, chamadas } = feito({ terminal: 't-1', focado: false })); assert.equal((await abreChat(orca, agente)).aberto, 'pasta')
  // 4) agents.list falha: ainda abre o espaço
  ;({ orca, chamadas } = feito({ falha: 'agents.list' })); assert.equal((await abreChat(orca, agente)).aberto, 'pasta'); assert.equal(chamadas.at(-1), 'workspace.open ws-home')
  // 5) o espaço não existe mais, ou o Orca não informou: motivo claro
  ;({ orca } = feito({ lista: [] })); const r5 = await abreChat(orca, agente); assert.equal(r5.aberto, null); assert.ok(r5.motivo?.includes('não mostra mais o espaço'))
  ;({ orca } = feito()); const r6 = await abreChat(orca, { ...agente, espaco: '' }); assert.equal(r6.aberto, null); assert.ok(r6.motivo?.includes('não informou') && r6.motivo.includes('painel-equipe'))
})

test('abrir pelo cartão: chat cuja pasta do diário não é um espaço do Orca (o caso do Beto) abre pelo agente ao vivo; sem agente, o motivo aparece', async () => {
  const b = await base(), d = join(b, 'empresa', 'diario', 'beto'), sessao = '00000000-0000-4000-8000-000000000002'
  await mkdir(d, { recursive: true })
  const arquivo = '2026-12-22-102630-host-a-0001.md'
  await writeFile(join(d, arquivo), `# Painel\n\n- Situação: em andamento\n- Quem: Beto · Kiro\n- Chamado por: Ora\n- Projeto: painel\n- PC: ${hostname()}\n- Início: 2026-12-22 10:26\n- Pasta: D:/Trabalho/painel\n- Chat: orca_session_id:${sessao}\n`)
  const agente = { id: sessao, titulo: 'Beto · Kiro', agente: 'kiro', espaco: 'repo::C:\\Orca\\Home', trabalhando: true }
  const chamadas: string[] = []
  const orca = { host: { call: async (m: string, p?: any) => {
    chamadas.push(m)
    if (m === 'workspace.list') return { workspaces: [{ id: 'ws-home', name: 'Home', path: 'C:/Orca/Home', hostId: 'local' }] }
    if (m === 'agents.list') return { agents: [] }
    return { opened: true }
  } } } as never
  const alvo = { lado: 'empresa', id: 'beto', arquivo }
  const r = await abrir(orca, alvo, b, async () => [agente])
  assert.equal(r.aberto, 'pasta'); assert.ok(r.motivo?.includes('Beto · Kiro'), r.motivo); assert.equal(chamadas.at(-1), 'workspace.open')
  // o agente já saiu da lista do Orca: nada de falha calada
  chamadas.length = 0
  const r2 = await abrir(orca, alvo, b, async () => [])
  assert.equal(r2.aberto, null); assert.match(r2.motivo!, /não está mais ativo/); assert.ok(!chamadas.includes('workspace.open'))
  // a lista de agentes não veio (Orca não respondeu): cai no caminho antigo e diz o motivo dele
  const r3 = await abrir(orca, alvo, b, async () => null)
  assert.equal(r3.aberto, null); assert.ok(r3.motivo, 'sempre há um motivo')
  // worker ativo no Orca sem entrada em andamento: o painel manda a sessão
  const r4 = await abrir(orca, { lado: 'empresa', id: 'beto', sessao }, b, async () => [agente])
  assert.equal(r4.aberto, 'pasta')
  // pelo worker montado: equipe.abrir e equipe.abrirAgente
  const w = await mountWorker({ default: (o: Parameters<typeof worker.default>[0]) => worker.iniciar(o, b), deactivate: worker.deactivate }, { host: mockHost({ 'workspace.list': { workspaces: [{ id: 'ws-home', name: 'Home', path: 'C:/Orca/Home', hostId: 'local' }] }, 'workspace.open': { opened: true } } as never) })
  try {
    const sem = await w.request('equipe.abrirAgente', { id: 'nao-existe' }); assert.deepEqual(sem, { aberto: null, motivo: 'Este agente não está mais ativo.' })
  } finally { await w.deactivate() }
  await rm(b, { recursive: true })
})

test('log de depuracao do clique: uma linha por clique, sem dados sensiveis, e um log que falha nao quebra o clique', async () => {
  const { abreChat, abrir } = await import('./abrir')
  const HOME = 'C:/Users/fulano/orca/projects/Home'
  const agente = { id: '00000000-0000-4000-8000-000000000004', titulo: 'Alex segredo-no-titulo', agente: 'kiro', espaco: `ws-id::${HOME}`, trabalhando: true }
  const monta = (terminal: string | null, focado = true) => ({ host: { call: async (m: string) => {
    if (m === 'workspace.list') return { workspaces: [{ id: 'ws-home', name: 'W', project: 'Home', path: HOME, hostId: 'local' }] }
    if (m === 'agents.list') return { agents: [{ terminalId: terminal, sessionId: agente.id, title: 'x', agent: 'kiro', state: 'working' }] }
    if (m === 'terminal.focus') return { focused: focado }
    if (m === 'workspace.open') return { opened: true }
    throw new Error('inesperado ' + m)
  } } } as never)
  const linhas: string[] = []
  const rastro = () => ({ passos: ['via=equipe.abrirAgente'], log: (m: string) => { linhas.push(m) } })
  // chat sem terminal: ramo workspace.open
  assert.equal((await abreChat(monta(null), agente, rastro())).aberto, 'pasta')
  assert.equal(linhas.length, 1)
  assert.match(linhas[0], /^clique: via=equipe\.abrirAgente agenteId=00000000 espacoId=sim espaco=achado agents\.list=1 mesmaSessao=1 comTerminal=nao ramo=workspace\.open$/)
  // com terminal: ramo terminal.focus
  assert.equal((await abreChat(monta('t-1'), agente, rastro())).aberto, 'chat')
  assert.match(linhas[1], /comTerminal=sim focused=true ramo=terminal\.focus$/)
  // terminal que nao deixa focar
  await abreChat(monta('t-1', false), agente, rastro())
  assert.match(linhas[2], /focused=false ramo=workspace\.open$/)
  // sem dados sensiveis: nem caminho, nem titulo, nem id inteiro
  for (const l of linhas) assert.ok(!l.includes('fulano') && !l.includes('segredo') && !l.includes(agente.id), l)
  // log que falha nao quebra o clique
  const quebrado = { passos: [], log: () => { throw new Error('log quebrou') } }
  assert.equal((await abreChat(monta('t-1'), agente, quebrado)).aberto, 'chat')
  // equipe.abrir: lista de agentes com o agente -> mesmo ramo, uma linha com via=equipe.abrir
  linhas.length = 0
  const r = await abrir(monta(null), { lado: 'empresa', id: 'alex', sessao: agente.id }, '/nao-existe', async () => [agente], (m) => linhas.push(m))
  assert.equal(r.aberto, 'pasta'); assert.equal(linhas.length, 1)
  assert.match(linhas[0], /^clique: via=equipe\.abrir lado=empresa id=alex .*sessao=00000000\(painel\) lista=1 achou=sim agenteId=00000000 .*ramo=workspace\.open$/)
  // sem o agente na lista: diz achou=nao
  linhas.length = 0
  await abrir(monta(null), { lado: 'empresa', id: 'alex', sessao: agente.id }, '/nao-existe', async () => [], (m) => linhas.push(m))
  assert.match(linhas[0], /lista=0 achou=nao/)
})

// ===== Zero-state, pure-Node moverLivre, cross-platform (win32/darwin/linux), and i18n (EN + PT-BR) =====

test('zero-state: 0 bots returns ok:true bots:[], allows editing specialists, and does not write to disk', async () => {
  const raiz = await mkdtemp(join(tmpdir(), 'equipe-zero-')), cfgDir = join(raiz, 'cfg')
  const prevDir = process.env.EQUIPE_CONFIG_DIR
  const antes = Object.keys(BOTS).map((id) => ({ id, lado: BOTS[id], nome: id[0].toUpperCase() + id.slice(1), agente: AGENTE_BOT[id] }))
  process.env.EQUIPE_CONFIG_DIR = cfgDir
  definirConfig({})
  for (const k of Object.keys(BOTS)) delete BOTS[k]
  resetarBotsCarregados()
  const w = await mountWorker(
    { default: (o: Parameters<typeof worker.default>[0]) => worker.iniciar(o, undefined, { orcaJson: async () => ({ result: { bots: [] } }), listaAgentes: async () => [], vigia: false, casa: join(raiz, 'bots') }), deactivate: worker.deactivate },
    { host: mockHost({}) }
  )
  try {
    const q = await w.request('equipe.quadro')
    assert.deepEqual([q.ok, q.soOrca, q.membros.length], [true, true, 0])
    const bl = await w.request('equipe.bots.listar')
    assert.deepEqual(bl, { ok: true, bots: [] })
    assert.equal(botsForamCarregados(), true)
    // Nothing written to config dir in zero-state
    const cfgExiste = await (await import('node:fs/promises')).stat(cfgDir).then(() => true, () => false)
    assert.equal(cfgExiste, false)
  } finally {
    await w.deactivate()
    process.env.EQUIPE_CONFIG_DIR = prevDir
    definirConfig({ idioma: 'pt-BR', usuario: 'Ana', lados: LADOS_TESTE, padroes: { grupo: 'Software', emoji: '👤' } })
    definirBots(antes)
    await rm(raiz, { recursive: true, force: true })
  }
})

test('zero-state: CLI failure distinguishes error from 0 bots', async () => {
  const raiz = await mkdtemp(join(tmpdir(), 'equipe-zero-err-'))
  const prevDir = process.env.EQUIPE_CONFIG_DIR
  const antes = Object.keys(BOTS).map((id) => ({ id, lado: BOTS[id], nome: id[0].toUpperCase() + id.slice(1), agente: AGENTE_BOT[id] }))
  process.env.EQUIPE_CONFIG_DIR = join(raiz, 'cfg')
  definirConfig({ idioma: 'en' })
  for (const k of Object.keys(BOTS)) delete BOTS[k]
  resetarBotsCarregados()
  const w = await mountWorker(
    { default: (o: Parameters<typeof worker.default>[0]) => worker.iniciar(o, undefined, { orcaJson: async () => { throw new Error('cli offline') }, listaAgentes: async () => [], vigia: false, casa: join(raiz, 'bots') }), deactivate: worker.deactivate },
    { host: mockHost({}) }
  )
  try {
    await w.request('equipe.idioma', { locale: 'en-US' })
    const bl = await w.request('equipe.bots.listar')
    assert.equal(bl.ok, false)
    assert.deepEqual(bl.bots, [])
    assert.ok(bl.erro?.includes('Could not reach Orca'), bl.erro)
  } finally {
    await w.deactivate()
    process.env.EQUIPE_CONFIG_DIR = prevDir
    definirIdeLocale('pt-BR')
    definirConfig({ idioma: 'pt-BR', usuario: 'Ana', lados: LADOS_TESTE, padroes: { grupo: 'Software', emoji: '👤' } })
    definirBots(antes)
    await rm(raiz, { recursive: true, force: true })
  }
})

test('moverLivre: pure Node link+unlink and COPYFILE_EXCL fallback never overwrite existing target', async () => {
  const { moverLivre } = await import('./criar')
  const { copyFile, unlink } = await import('node:fs/promises')
  const dir = await mkdtemp(join(tmpdir(), 'equipe-mover-'))
  try {
    // 1. Direct link + unlink
    const a1 = join(dir, 'a1.txt'), b1 = join(dir, 'b1.txt')
    await writeFile(a1, 'alpha')
    await moverLivre(a1, b1)
    assert.equal(await readFile(b1, 'utf8'), 'alpha')
    assert.equal(await readFile(a1, 'utf8').then(() => true, () => false), false)

    // 2. Existing target fails without overwriting or deleting source
    const a2 = join(dir, 'a2.txt'), b2 = join(dir, 'b2.txt')
    await writeFile(a2, 'new'); await writeFile(b2, 'keep')
    await assert.rejects(() => moverLivre(a2, b2), (e: NodeJS.ErrnoException) => e.code === 'EEXIST')
    assert.equal(await readFile(a2, 'utf8'), 'new')
    assert.equal(await readFile(b2, 'utf8'), 'keep')

    // 3. Fallback when link fails with EXDEV / ENOTSUP / EPERM
    for (const code of ['EXDEV', 'EPERM', 'ENOTSUP', 'ENOSYS', 'EINVAL']) {
      const src = join(dir, `src-${code}.txt`), dst = join(dir, `dst-${code}.txt`)
      await writeFile(src, `data-${code}`)
      await moverLivre(src, dst, {
        link: async () => { throw Object.assign(new Error(code), { code }) },
        copyFile,
        unlink
      })
      assert.equal(await readFile(dst, 'utf8'), `data-${code}`)
      assert.equal(await readFile(src, 'utf8').then(() => true, () => false), false)
    }

    // 4. Fallback also refuses to overwrite an existing target (COPYFILE_EXCL)
    const srcEx = join(dir, 'src-ex.txt'), dstEx = join(dir, 'dst-ex.txt')
    await writeFile(srcEx, 'incoming'); await writeFile(dstEx, 'existing')
    await assert.rejects(() => moverLivre(srcEx, dstEx, {
      link: async () => { throw Object.assign(new Error('EXDEV'), { code: 'EXDEV' }) },
      copyFile,
      unlink
    }), (e: NodeJS.ErrnoException) => e.code === 'EEXIST')
    assert.equal(await readFile(srcEx, 'utf8'), 'incoming')
    assert.equal(await readFile(dstEx, 'utf8'), 'existing')
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('cross-platform: comando(), ambiente(), pastasDoOrca(), abrir.ts path matching, and editar.ts path masking', async () => {
  const { ambiente } = await import('./agentes')
  const { mesmoCaminho, dentroDoCaminho } = await import('./abrir')
  const { mascararCaminhos } = await import('./editar')

  // ORCA_CLI_COMMAND takes priority on every OS
  for (const os of ['win32', 'darwin', 'linux'] as const) {
    assert.equal(comando(os, '/any/orca', () => false, { ORCA_CLI_COMMAND: '/opt/bin/custom-orca' }, '/home/u'), '/opt/bin/custom-orca')
  }
  // Control chars, leading '-', line separators, or oversized ORCA_CLI_COMMAND are ignored
  assert.equal(comando('linux', '/usr/bin/app', () => false, { ORCA_CLI_COMMAND: 'bad\ncmd' }, '/home/u'), 'orca-ide')
  assert.equal(comando('linux', '/usr/bin/app', () => false, { ORCA_CLI_COMMAND: '--version' }, '/home/u'), 'orca-ide')
  assert.equal(comando('linux', '/usr/bin/app', () => false, { ORCA_CLI_COMMAND: '-e' }, '/home/u'), 'orca-ide')
  assert.equal(comando('linux', '/usr/bin/app', () => false, { ORCA_CLI_COMMAND: '/bin/' + 'a'.repeat(1030) }, '/home/u'), 'orca-ide')
  assert.equal(comando('linux', '/usr/bin/app', () => false, { ORCA_CLI_COMMAND: '/bin/orca\u2028ide' }, '/home/u'), 'orca-ide')
  assert.equal(comando('linux', '/usr/bin/app', () => false, { ORCA_CLI_COMMAND: '/bin/orca\u2029ide' }, '/home/u'), 'orca-ide')

  // win32 lookup order + fallback
  const winPaths = new Set(['C:\\Users\\u\\AppData\\Local\\orca\\bin\\orca.exe'])
  assert.equal(comando('win32', 'C:\\Program Files\\Orca\\Orca.exe', (p) => winPaths.has(p), { LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' }, 'C:\\Users\\u'), 'C:\\Users\\u\\AppData\\Local\\orca\\bin\\orca.exe')
  assert.equal(comando('win32', 'C:\\Program Files\\Orca\\Orca.exe', () => false, {}, 'C:\\Users\\u'), 'orca.exe')

  // darwin Electron Helper bundle resolves outer Orca.app/Contents/Resources/bin/orca
  const helperExec = '/Applications/Orca.app/Contents/Frameworks/Orca Helper.app/Contents/MacOS/Orca Helper'
  assert.equal(
    comando('darwin', helperExec, (p) => p === '/Applications/Orca.app/Contents/Resources/bin/orca', {}, '/Users/u'),
    '/Applications/Orca.app/Contents/Resources/bin/orca'
  )
  assert.equal(
    comando('darwin', '/tmp/node', (p) => p === '/opt/homebrew/bin/orca', {}, '/Users/u'),
    '/opt/homebrew/bin/orca'
  )
  assert.equal(comando('darwin', '/tmp/node', () => false, {}, '/Users/u'), 'orca')

  // linux resolves orca-ide (APPDIR, /opt/Orca, ~/.local/bin, etc.) and NEVER falls back to bare 'orca'
  assert.equal(
    comando('linux', '/tmp/.mount_Orca/orca', (p) => p === '/tmp/.mount_Orca/resources/bin/orca-ide', { APPDIR: '/tmp/.mount_Orca' }, '/home/u'),
    '/tmp/.mount_Orca/resources/bin/orca-ide'
  )
  assert.equal(
    comando('linux', '/usr/bin/node', (p) => p === '/home/u/.local/bin/orca-ide', {}, '/home/u'),
    '/home/u/.local/bin/orca-ide'
  )
  assert.equal(comando('linux', '/usr/bin/node', () => false, {}, '/home/u'), 'orca-ide')

  // ambiente()
  const envMac = ambiente('darwin', { PATH: '/usr/bin' }, '/Users/alice')
  assert.equal(envMac.HOME, '/Users/alice')
  assert.ok(envMac.PATH!.includes('/Users/alice/.local/bin') && envMac.PATH!.includes('/opt/homebrew/bin') && envMac.PATH!.includes('/usr/local/bin'))
  const envLinux = ambiente('linux', { PATH: '/usr/bin' }, '/home/alice')
  assert.equal(envLinux.HOME, '/home/alice')
  assert.ok(envLinux.PATH!.includes('/home/alice/.local/bin') && envLinux.PATH!.includes('/usr/local/bin') && !envLinux.PATH!.includes('/opt/homebrew/bin'))
  const envWin = ambiente('win32', {}, 'C:\\Users\\alice')
  assert.equal(envWin.APPDATA, 'C:\\Users\\alice\\AppData\\Roaming')
  assert.equal(envWin.LOCALAPPDATA, 'C:\\Users\\alice\\AppData\\Local')

  // pastasDoOrca() on darwin and linux
  const macAssets = pastasDoOrca(helperExec, '/Users/alice', {}, 'darwin')
  assert.ok(macAssets.includes('/Applications/Orca.app/Contents/Resources/app.asar.unpacked/out/renderer/assets'))
  assert.ok(macAssets.includes('/Users/alice/Applications/Orca.app/Contents/Resources/app.asar.unpacked/out/renderer/assets'))
  const linuxAssets = pastasDoOrca('/opt/Orca/orca', '/home/alice', { APPDIR: '/tmp/appimg', XDG_DATA_HOME: '/home/alice/.data' }, 'linux')
  assert.ok(linuxAssets.includes('/tmp/appimg/resources/app.asar.unpacked/out/renderer/assets'))
  assert.ok(linuxAssets.includes('/opt/Orca/resources/app.asar.unpacked/out/renderer/assets'))
  assert.ok(linuxAssets.includes('/home/alice/.data/orca/resources/app.asar.unpacked/out/renderer/assets'))

  // abrir.ts path comparison: case-sensitive on linux, case-insensitive fallback on win32/darwin
  assert.equal(mesmoCaminho('/home/Alice/proj', '/home/alice/proj', 'linux'), false)
  assert.equal(mesmoCaminho('/home/alice/proj/', '/home/alice/proj', 'linux'), true)
  assert.equal(mesmoCaminho('/Users/Alice/proj', '/users/alice/proj', 'darwin'), true)
  assert.equal(dentroDoCaminho('/home/Alice/proj/src', '/home/alice/proj', 'linux'), false)
  assert.equal(dentroDoCaminho('/home/alice/proj/src', '/home/alice/proj', 'linux'), true)
  assert.equal(dentroDoCaminho('C:\\Proj\\Sub', 'c:/proj', 'win32'), true)

  // editar.ts masks Windows, UNC, and POSIX absolute paths
  const masked = mascararCaminhos("open '/Users/alice/secret/equipe.md' and C:\\Users\\alice\\x and \\\\server\\share\\file and /home/bob/data")
  assert.ok(!masked.includes('alice') && !masked.includes('bob') && !masked.includes('server'), masked)
})

test('i18n: resolveLocale, equipe.idioma sync, storage persistence, and bilingual EN/PT-BR parsers', async () => {
  // resolveLocale rules
  assert.equal(resolveLocale('auto', 'en-US', {}), 'en')
  assert.equal(resolveLocale('auto', 'pt-BR', {}), 'pt-BR')
  assert.equal(resolveLocale('auto', 'pt_PT.UTF-8', {}), 'pt-BR')
  assert.equal(resolveLocale('auto', 'pt', {}), 'pt-BR')
  assert.equal(resolveLocale('auto', 'de-DE', {}), 'en')
  assert.equal(resolveLocale('en', 'pt-BR', {}), 'en')
  assert.equal(resolveLocale('pt-BR', 'en-US', {}), 'pt-BR')

  // Worker equipe.idioma + storage persistence across restarts
  const raiz = await mkdtemp(join(tmpdir(), 'equipe-i18n-'))
  const prevDir = process.env.EQUIPE_CONFIG_DIR
  const antes = Object.keys(BOTS).map((id) => ({ id, lado: BOTS[id], nome: id[0].toUpperCase() + id.slice(1), agente: AGENTE_BOT[id] }))
  process.env.EQUIPE_CONFIG_DIR = join(raiz, 'cfg')
  definirIdeLocale('')
  definirConfig({ idioma: 'auto' })
  const store = new Map<string, unknown>()
  const makeHost = () => mockHost({
    results: {
      'storage.get': ({ key }: { key: string }) => ({ value: store.get(key) ?? null }),
      'storage.set': ({ key, value }: { key: string; value: unknown }) => { store.set(key, value); return { ok: true } }
    } as never
  })
  const sobe = () => mountWorker(
    { default: (o: Parameters<typeof worker.default>[0]) => worker.iniciar(o, undefined, { orcaJson: async () => ({ result: { bots: [] } }), listaAgentes: async () => [], vigia: false, casa: join(raiz, 'bots') }), deactivate: worker.deactivate },
    { host: makeHost() }
  )
  let w = await sobe()
  try {
    const r1 = await w.request('equipe.idioma', { locale: 'en-US' })
    assert.deepEqual(r1, { locale: 'en' })
    assert.equal(store.get('ideLocale'), 'en-US')
    const eEn = await w.request('equipe.estado')
    assert.equal(eEn.localeEfetivo, 'en')
    assert.ok(eEn.sugestao.endsWith('/Documents/Team'), eEn.sugestao)
    const qEn = await w.request('equipe.quadro')
    assert.equal(qEn.locale, 'en')
    assert.equal(barra(qEn).text, 'Team')
    assert.equal(barra(qEn).tooltip, 'Nobody working right now')

    // Restart worker with cleared in-memory ideLocale: restores 'en-US' from orca.storage on boot
    await w.deactivate()
    definirIdeLocale('')
    w = await sobe()
    const eRestored = await w.request('equipe.estado')
    assert.equal(eRestored.localeEfetivo, 'en')

    // Manual override in config beats IDE locale
    await w.request('equipe.config.gravar', { config: { idioma: 'pt-BR', usuario: 'Ana', baseDir: '', lados: [{ id: 'geral', nome: 'Geral', emoji: '👥', pistas: ['GERAL'] }], assistente: { passo: 0, concluido: true } } })
    const r2 = await w.request('equipe.idioma', { locale: 'en-US' })
    assert.deepEqual(r2, { locale: 'pt-BR' })
    assert.equal((await w.request('equipe.estado')).localeEfetivo, 'pt-BR')
    assert.equal((await w.request('equipe.quadro')).locale, 'pt-BR')

    // Bilingual parsers: English work log, English equipe.md, English persona Group:, English resumoDoPapel
    const enLog = `# Ship release\n\n- Status: in progress\n- Who: Riley · Claude\n- Called by: Casey\n- Project: team-panel\n- Host: DEVBOX\n- Started: 2026-12-22 14:00\n- Folder: /home/dev/repo\n- Chat: orca_session_id:00000000-0000-4000-8000-000000000009\n\n## Request\n`
    const parsedEn = interpreta('en.md', enLog)
    assert.deepEqual(
      [parsedEn.titulo, parsedEn.aberto, parsedEn.agente, parsedEn.chamadoPor, parsedEn.projeto, parsedEn.pc, parsedEn.inicio, parsedEn.pasta],
      ['Ship release', true, 'Claude', 'Casey', 'team-panel', 'DEVBOX', '2026-12-22 14:00', '/home/dev/repo']
    )
    const enWait = interpreta('wait.md', enLog.replace('in progress', 'waiting (user)') + '- Question: Should we publish?\n'.replace(/^/, ''))
    assert.equal(enWait.aberto, false)
    const enWait2 = interpreta('wait2.md', `# Wait\n\n- Status: waiting (user)\n- Question: Ready to tag?\n- Who: Riley · Kiro\n`)
    assert.equal(enWait2.pergunta, 'Ready to tag?')

    const { listaGrupos, editaMembro } = await import('./equipemd')
    const { resumoDoPapel } = await import('./bots')
    const enTeamMd = `# Team · Work\n\n**Title emojis:** 🔧 Riley.\n\n## Engineering\n\n| Who | Call when |\n|---|---|\n| **riley** · backend | API changes |\n`
    assert.deepEqual(listaGrupos(enTeamMd), ['Engineering'])
    assert.ok(editaMembro(enTeamMd, 'riley', { funcao: 'platform' }).includes('| **riley** · platform | API changes |'))

    // Create & edit specialist in English mode: **Title emojis:** and - Group: updated cleanly
    const enBase = join(raiz, 'en-team')
    await mkdir(join(enBase, 'work'), { recursive: true })
    await writeFile(join(enBase, 'work', 'equipe.md'), enTeamMd)
    definirConfig({ idioma: 'en', usuario: 'Casey', baseDir: enBase, lados: [{ id: 'work', nome: 'Work', emoji: '💼', pistas: ['WORK'] }], padroes: { grupo: 'General', emoji: '👤' } })
    definirBots([])
    const created = await criar(enBase, { lado: 'work', nome: 'Morgan', funcao: 'QA Lead', contexto: 'Verify edge cases.', grupo: 'Engineering', emoji: '🧪' })
    assert.deepEqual(created, { ok: true, id: 'morgan' })
    const updatedMd = await readFile(join(enBase, 'work', 'equipe.md'), 'utf8')
    assert.ok(updatedMd.includes('**Title emojis:** 🔧 Riley · 🧪 Morgan.'), updatedMd)
    const personaEn = await readFile(join(enBase, 'work', 'personas', 'morgan.md'), 'utf8')
    assert.ok(personaEn.includes('- Group: Engineering') && personaEn.includes('## Role'), personaEn)
    const { editar, renomearGrupo } = await import('./editar')
    assert.deepEqual(await renomearGrupo(enBase, { lado: 'work', de: 'Engineering', para: 'Core' }), { ok: true })
    assert.ok((await readFile(join(enBase, 'work', 'personas', 'morgan.md'), 'utf8')).includes('- Group: Core'))
    assert.deepEqual(await editar(enBase, { lado: 'work', id: 'morgan', grupo: 'Quality' }), { ok: true })
    assert.ok((await readFile(join(enBase, 'work', 'personas', 'morgan.md'), 'utf8')).includes('- Group: Quality'))

    // resumoDoPapel preserves English phrases while stripping "in Orca" / "for Orca"
    assert.equal(resumoDoPapel('Personal orchestrator for Orca: routes tasks'), 'Personal orchestrator')
    assert.equal(resumoDoPapel('Code reviewer in Orca (WORK)'), 'Code reviewer')
    assert.equal(resumoDoPapel('Monitors build health and releases'), 'Monitors build health and releases')
  } finally {
    await w.deactivate()
    process.env.EQUIPE_CONFIG_DIR = prevDir
    definirIdeLocale('pt-BR')
    definirConfig({ idioma: 'pt-BR', usuario: 'Ana', lados: LADOS_TESTE, padroes: { grupo: 'Software', emoji: '👤' } })
    definirBots(antes)
    await rm(raiz, { recursive: true, force: true })
  }
})

test('S1/R1: first boot on PT-BR OS with EN IDE recomputes in-memory defaults and status bar on equipe.idioma', async () => {
  const raiz = await mkdtemp(join(tmpdir(), 'equipe-s1-'))
  const prevDir = process.env.EQUIPE_CONFIG_DIR
  const antes = Object.keys(BOTS).map((id) => ({ id, lado: BOTS[id], nome: id[0].toUpperCase() + id.slice(1), agente: AGENTE_BOT[id] }))
  process.env.EQUIPE_CONFIG_DIR = join(raiz, 'cfg') // no config file on disk
  definirIdeLocale('pt-BR')
  definirConfig({ idioma: 'auto' })
  const statusUpdates: string[] = []
  const store = new Map<string, unknown>()
  const w = await mountWorker(
    { default: (o: Parameters<typeof worker.default>[0]) => worker.iniciar(o, undefined, { orcaJson: async () => ({ result: { bots: [] } }), listaAgentes: async () => [], vigia: false, casa: join(raiz, 'bots') }), deactivate: worker.deactivate },
    { host: mockHost({
      results: {
        'storage.get': ({ key }: { key: string }) => ({ value: store.get(key) ?? null }),
        'storage.set': ({ key, value }: { key: string; value: unknown }) => { store.set(key, value); return { ok: true } },
        'statusBar.update': (p: { text: string }) => { statusUpdates.push(p.text); return { ok: true } }
      } as never
    }) }
  )
  try {
    const before = await w.request('equipe.estado')
    assert.equal(before.config.usuario, 'Você')
    assert.equal(before.config.lados[0].nome, 'Geral')
    assert.equal(before.config.padroes.grupo, 'Geral')

    const res = await w.request('equipe.idioma', { locale: 'en-US' })
    assert.deepEqual(res, { locale: 'en' })
    const after = await w.request('equipe.estado')
    assert.equal(after.localeEfetivo, 'en')
    assert.equal(after.config.usuario, 'You')
    assert.equal(after.config.lados[0].nome, 'General')
    assert.equal(after.config.padroes.grupo, 'General')
    const q = await w.request('equipe.quadro')
    assert.equal(q.usuario, 'You')
    assert.equal(q.lados?.[0].nome, 'General')
    assert.ok(statusUpdates.includes('Team'), 'statusBar updated to EN: ' + statusUpdates.join(','))
  } finally {
    await w.deactivate()
    process.env.EQUIPE_CONFIG_DIR = prevDir
    definirIdeLocale('pt-BR')
    definirConfig({ idioma: 'pt-BR', usuario: 'Ana', lados: LADOS_TESTE, padroes: { grupo: 'Software', emoji: '👤' } })
    definirBots(antes)
    await rm(raiz, { recursive: true, force: true })
  }
})


test('flow isolates sessions and leaves unmatched work detached', async () => {
  const { liga } = await import('../panel/fluxo.js')
  const bot = { id: 'lead', bot: true, lado: 'a', fluxo: [], chats: [] }
  const entry = (id: string, pc = 'local') => ({ arquivo: id, chat: id && 'orca_session_id:' + id, pc, aberto: true, chamadoPor: 'lead', mexido: Date.now() })
  const fluxo = [entry('one'), entry('two'), entry('idle'), entry(''), entry('remote', 'other'), { ...entry('old'), parado: true }, { ...entry('ask'), aberto: false, pergunta: '?' }]
  const m: any = { id: 'dev', lado: 'a', fluxo, ativos: fluxo.slice(0,-1), chats: fluxo, ultimo: fluxo[2] }
  const q: any = { pc: 'local', membros: [bot, m] }
  const agents = ['one','two','free','remote'].map(id => ({ id, titulo: 'Dev', agente: 'test', espaco: '', trabalhando: id !== 'two', espera: id === 'two' }))
  const { aplicarSessoes } = await import('./agentes')
  aplicarSessoes(q, agents)
  const { ramos, soltos } = liga(q.membros, 'tudo')
  assert.deepEqual(ramos[0].filhos.map((f: any) => f.x.arquivo), ['one','two','ask'])
  assert.deepEqual(soltos.map((f: any) => f.m.vivoSessao), ['free','remote'])
  assert.equal(m.ultimo.arquivo, 'idle')
  assert.deepEqual(ramos[0].filhos.map((f: any) => f.m.vivo), ['trabalhando','esperando',undefined])
  assert.equal(m.ativos.length, 2)
  const check = conferente()
  check(agents, q, Date.now())
  assert.deepEqual(check(agents, q, Date.now() + TOLERANCIA_MS + 10).map(a => a.id), ['free','remote'])
  const stopped = { ...m, vivo: undefined, fluxo, ativos: fluxo.slice(0,-1) }
  aplicarSessoes({ ...q, membros: [stopped] }, [])
  assert.deepEqual(stopped.fluxo.map((x: any) => x.arquivo), ['ask'])
})

test('one current log per local session across order, ties, questions and shutdown', async () => {
  const { aplicarSessoes } = await import('./agentes')
  const { liga, situacao } = await import('../panel/fluxo.js')
  const agents = ['one', 'two'].map(id => ({ id, titulo: 'Dev', agente: 'test', espaco: '', trabalhando: true }))
  const entry = (arquivo: string, mexido: number, chamadoPor: string, id = 'one') => ({
    arquivo, mexido, chamadoPor, chat: 'orca_session_id:' + id, pc: 'Local', aberto: true
  })
  for (const tie of [false, true]) for (const reverse of [false, true]) {
    const logs = [entry(tie ? 'a' : 'z', 100, 'lead'), entry('b', tie ? 100 : 50, 'old'),
      entry('c', 120, 'lead', 'two'), { ...entry('q', 150, 'old'), aberto: false, pergunta: '?' },
      { ...entry('remote', 200, 'old'), pc: 'other' }]
    if (reverse) logs.reverse()
    const m: any = { id: 'dev', lado: 'a', fluxo: logs, ativos: logs.filter(x => x.aberto), chats: logs, total: logs.length }
    const bots = ['lead','old'].map(id => ({ id, bot: true, lado: 'a', fluxo: [], ativos: [], chats: [] }))
    const q: any = { pc: 'local', membros: [...bots, m] }
    aplicarSessoes(q, agents)
    assert.deepEqual(m.ativos.map((x: any) => x.arquivo).sort(), tie ? ['a','c'] : ['c','z'])
    const { ramos, soltos } = liga(q.membros, 'tudo')
    assert.equal(soltos.length, 0)
    assert.equal(ramos[0].filhos.length, 2)
    assert.equal(ramos[1].filhos.length, 1)
    assert.equal(ramos[1].filhos[0].m.vivo, undefined)
    assert.equal(ramos[1].filhos[0].m.vivoSessao, undefined)
    assert.equal(q.membros.filter((x: any) => situacao(x) === 'trabalhando').length, 1)
    aplicarSessoes(q, [])
    assert.equal(situacao(m), 'espera')
    assert.deepEqual(m.ativos, [])
    assert.deepEqual(m.fluxo.map((x: any) => x.arquivo), ['q'])
    assert.equal(m.chats.length, 5)
  }
})
