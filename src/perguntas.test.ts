import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as worker from './worker'
import { orcaEnvia } from './agentes'
import { definirConfig } from './config'
import { definirIdeLocale } from './i18n'
import { interpretaItens, interpretaQuestoes, lePerguntas, MAX_RESPOSTA, responder, textoValido } from './perguntas'
import { compoe, alterna } from '../panel/resposta.js'

const raiz0 = join(tmpdir(), 'equipe-perguntas-' + process.pid)
delete process.env.TEAM_PANEL_CONFIG_DIR
process.env.EQUIPE_CONFIG_DIR = join(raiz0, 'cfg')
definirIdeLocale('en')
definirConfig({ idioma: 'en' })

const CHAT = '11111111-2222-4333-8444-555555555555'
const item = (extra: Record<string, unknown> = {}) => ({ uid: 'uid-1', number: 7, title: 'Merge now?', status: 'needs-you', chat: { id: CHAT, kind: 'home', title: 'Home' }, lastActivityAt: 10, question: null, ...extra })
const lista = (...itens: unknown[]) => ({ result: { items: itens } })
const BOT = { id: 'ana-bot', nome: 'Ana Bot' }
const QUESTAO = { decisions: [{ question: 'Merge without review?', replies: [{ label: 'Merge now', detail: 'ships today', recommended: true }, { label: 'Wait', detail: '' }], multi: false }] }

test('perguntas: reads one question with options, details, recommendation and multi-choice', () => {
  const [q] = interpretaQuestoes(QUESTAO)
  assert.deepEqual(q, { pergunta: 'Merge without review?', opcoes: [{ rotulo: 'Merge now', detalhe: 'ships today', recomendada: true }, { rotulo: 'Wait', detalhe: '', recomendada: false }], multi: false })
  assert.equal(interpretaQuestoes({ question: 'Which?', replies: ['A', 'B'], multi: true })[0].multi, true)
  assert.deepEqual(interpretaQuestoes({ question: 'Which?', options: ['A', 'B', 'A'] })[0].opcoes.map((o) => o.rotulo), ['A', 'B'])
})

test('perguntas: accepts text-only and list shapes, ignores unknown ones and strips control characters', () => {
  assert.deepEqual(interpretaQuestoes('Can I go on?'), [{ pergunta: 'Can I go on?', opcoes: [], multi: false }])
  assert.equal(interpretaQuestoes([{ question: 'one' }, { question: 'two' }]).length, 2)
  assert.deepEqual([interpretaQuestoes(null), interpretaQuestoes(42), interpretaQuestoes({}), interpretaQuestoes({ decisions: 'x' })], [[], [], [], []])
  const [q] = interpretaQuestoes({ question: 'Hi\u0000\u001b[31m there\n\nnow', replies: [{ label: '  ok\t' }, { label: '' }, null] })
  assert.equal(q.pergunta, 'Hi [31m there now'); assert.deepEqual(q.opcoes.map((o) => o.rotulo), ['ok'])
  const grande = interpretaQuestoes({ question: 'x'.repeat(5000), replies: Array.from({ length: 40 }, (_, i) => `o${i}`) })[0]
  assert.equal(grande.pergunta.length, 1500); assert.equal(grande.opcoes.length, 12)
})

test('perguntas: lists only open "Needs you" items and flags bots whose chat cannot receive a reply', () => {
  const r = interpretaItens(lista(item({ question: QUESTAO }), item({ uid: 'u2', status: 'in-progress' }), item({ uid: 'u3', chat: null }), item({ uid: 'u4', chat: { id: '../x' } }), null), BOT.id, BOT.nome)
  assert.deepEqual(r.map((p) => [p.item, p.temChat, p.questoes.length]), [['uid-1', true, 1], ['u3', false, 0], ['u4', false, 0]])
  assert.deepEqual([r[0].botId, r[0].botNome, r[0].numero, r[0].titulo], ['ana-bot', 'Ana Bot', 7, 'Merge now?'])
  assert.equal(JSON.stringify(r).includes(CHAT), false, 'the chat id never goes to the panel')
  assert.deepEqual(interpretaItens(lista(), BOT.id, BOT.nome), [])
  assert.throws(() => interpretaItens({ result: {} }, BOT.id, BOT.nome), /unknown bot items format/)
})

test('perguntas: reads every bot with separate CLI args, tolerates one failure, and fails only when none can be read', async () => {
  const chamadas: string[][] = []
  const leitor = async (a: string[]) => { chamadas.push(a); if (a.includes('Bad Bot')) throw new Error('boom'); return lista(item({ uid: 'u-' + a[4] })) }
  const r = await lePerguntas(leitor, [BOT, { id: 'bad-bot', nome: 'Bad Bot' }, { id: 'c', nome: 'C' }])
  assert.equal(r.falhas, 1); assert.deepEqual(r.itens.map((p) => p.item).sort(), ['u-Ana Bot', 'u-C'])
  assert.deepEqual(chamadas[0], ['bot', 'item', 'list', '--bot', 'Ana Bot', '--status', 'needs-you', '--limit', '20', '--json'])
  await assert.rejects(() => lePerguntas(async () => { throw new Error('x') }, [BOT]), /Could not read the bots/)
  assert.deepEqual(await lePerguntas(async () => { throw new Error('never') }, []), { itens: [], falhas: 0 })
})

test('resposta: validates the text (empty, too long, control characters) and keeps multi-line text', () => {
  assert.equal(textoValido('  Merge now \r\n then wait '), 'Merge now \n then wait')
  for (const ruim of ['', '   ', 'a'.repeat(MAX_RESPOSTA + 1), 'x\u0000y', 'x\u001by', 42, null, undefined]) assert.equal(textoValido(ruim), null)
  assert.equal(textoValido('a'.repeat(MAX_RESPOSTA))?.length, MAX_RESPOSTA)
  assert.equal(textoValido('tab\there'), 'tab\there')
})

test('resposta: sends the exact text to the chat re-read from Orca, as one argument, and logs no reply text', async () => {
  const envios: [string, string][] = [], logs: string[] = []
  const texto = '-rf; $(calc) `id` "quoted" & echo %PATH%\nsecond line'
  const r = await responder(async () => lista(item({ question: QUESTAO })), async (chat, t) => { envios.push([chat, t]); return { ok: true } }, [BOT], { botId: BOT.id, item: 'uid-1', texto, chat: 'orca_session_id:evil' } as any, (m) => logs.push(m))
  assert.deepEqual(r, { ok: true })
  assert.deepEqual(envios, [[`orca_session_id:${CHAT}`, texto]])
  assert.ok(logs.length && logs.every((l) => !l.includes('calc') && !l.includes('quoted') && !l.includes('second line') && !l.includes(CHAT)), logs.join('|'))
})

test('resposta: refuses without sending when the question is gone, the bot has no chat, the bot is unknown or the text is bad', async () => {
  let enviou = 0
  const envio = async () => { enviou++; return { ok: true } }
  const msg = async (leitor: () => Promise<unknown>, pedido: Record<string, unknown>) => (await responder(leitor as any, envio, [BOT], pedido)).erro
  assert.match((await msg(async () => lista(item({ status: 'in-progress' })), { botId: BOT.id, item: 'uid-1', texto: 'ok' }))!, /no longer pending/)
  assert.match((await msg(async () => lista(item()), { botId: BOT.id, item: 'other', texto: 'ok' }))!, /no longer pending/)
  assert.match((await msg(async () => lista(item({ chat: null })), { botId: BOT.id, item: 'uid-1', texto: 'ok' }))!, /Ana Bot is not open|chat of Ana Bot/)
  assert.match((await msg(async () => lista(item()), { botId: 'nobody', item: 'uid-1', texto: 'ok' }))!, /no longer pending/)
  assert.match((await msg(async () => lista(item()), { botId: BOT.id, item: 'uid-1', texto: '   ' }))!, /up to 4000 characters/)
  assert.match((await msg(async () => { throw new Error('offline') }, { botId: BOT.id, item: 'uid-1', texto: 'ok' }))!, /Could not read/)
  assert.equal(enviou, 0)
})

test('resposta: reports a failed or uncertain send clearly, without echoing the reply', async () => {
  const leitor = async () => lista(item()), logs: string[] = []
  const falha = (codigo?: string) => responder(leitor, async () => ({ ok: false, ...(codigo ? { codigo } : {}) }), [BOT], { botId: BOT.id, item: 'uid-1', texto: 'secret reply' }, (m) => logs.push(m))
  const a = await falha('agent_unknown'), b = await falha('timeout'), c = await falha(), d = await responder(leitor, async () => { throw new Error('secret reply') }, [BOT], { botId: BOT.id, item: 'uid-1', texto: 'secret reply' }, (m) => logs.push(m))
  assert.match(a.erro!, /chat of Ana Bot is not open/); assert.match(b.erro!, /may or may not have arrived/); assert.match(c.erro!, /Nothing was sent/); assert.match(d.erro!, /Nothing was sent/)
  assert.deepEqual([a.ok, b.ok, c.ok, d.ok], [false, false, false, false])
  assert.ok(logs.every((l) => !l.includes('secret')), logs.join('|'))
})

test('resposta: orcaEnvia reports a CLI failure as not sent (never throws)', async () => {
  const antes = process.env.ORCA_CLI_COMMAND
  process.env.ORCA_CLI_COMMAND = process.execPath
  try {
    const r = await orcaEnvia(`orca_session_id:${CHAT}`, 'hello')
    assert.equal(r.ok, false); assert.equal(typeof r.codigo, 'string')
  } finally { if (antes === undefined) delete process.env.ORCA_CLI_COMMAND; else process.env.ORCA_CLI_COMMAND = antes }
})

test('painel: builds the reply text from options and free text, single and multi choice', () => {
  const q = [{ pergunta: 'A?', opcoes: [{ rotulo: 'Yes' }, { rotulo: 'No' }], multi: false }, { pergunta: 'B?', opcoes: [{ rotulo: 'x' }, { rotulo: 'y' }], multi: true }]
  let sel: string[][] = [[], []]
  assert.equal(compoe(q, sel, ''), '')
  sel = alterna(sel, 0, false, 'Yes'); sel = alterna(sel, 0, false, 'No')
  assert.deepEqual(sel[0], ['No'], 'single choice keeps one option')
  sel = alterna(sel, 1, true, 'x'); sel = alterna(sel, 1, true, 'y')
  assert.equal(compoe(q, sel, '  and thanks\r\n'), '1) No\n2) x, y\nand thanks')
  assert.deepEqual(alterna(sel, 0, false, 'No')[0], [], 'click again clears')
  assert.equal(compoe([q[0]], [['No']], ''), 'No')
  assert.equal(compoe([q[0]], [['Ghost']], 'free'), 'free', 'unknown labels are dropped')
  assert.equal(compoe([], [], 'only text'), 'only text')
})


test('painel: the reply screen escapes bot text, previews the exact reply and blocks sending when it cannot work', async () => {
  const { telaResposta } = await import('../panel/resposta.js')
  const { DIC } = await import('../panel/textos.js')
  const t = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
  const ctx = { t, T: DIC.en, retrato: () => '<i class="retrato"></i>' }
  const p = { botId: 'ana-bot', botNome: 'Ana <b>Bot', item: 'uid-1', numero: 7, titulo: '', temChat: true, desde: 0, questoes: [{ pergunta: 'Go <img src=x onerror=alert(1)>?', multi: false, opcoes: [{ rotulo: '"Yes" & <go>', detalhe: '', recomendada: true }] }] }
  const base = { p, m: undefined, sel: [['"Yes" & <go>']], livre: 'now <script>', enviando: false, erro: '', enviada: false }
  const html = telaResposta(base, ctx)
  assert.ok(!/<img src=x|<script>|<go>|<b>Bot/.test(html), 'bot and user text must be escaped')
  assert.ok(html.includes('&#34;Yes&#34; &#38; &#60;go&#62;') && html.includes('now &#60;script&#62;') && html.includes('This exact text will be sent'))
  assert.ok(!/id="resp-enviar"[^>]*disabled/.test(html))
  assert.ok(/id="resp-enviar"[^>]*disabled/.test(telaResposta({ ...base, sel: [[]], livre: '' }, ctx)), 'nothing to send: button disabled')
  assert.ok(/id="resp-enviar"[^>]*disabled/.test(telaResposta({ ...base, enviando: true }, ctx)), 'while sending: button disabled')
  const semChat = telaResposta({ ...base, p: { ...p, temChat: false } }, ctx)
  assert.ok(/id="resp-enviar"[^>]*disabled/.test(semChat) && semChat.includes('no open chat on this machine'))
  assert.ok(telaResposta({ ...base, p: { ...p, questoes: [] }, sel: [] }, ctx).includes('resp-livre'), 'item without question text still allows free text')
  assert.ok(telaResposta({ ...base, enviada: true }, ctx).includes('Reply sent to Ana &#60;b&#62;Bot'))
  assert.ok(telaResposta({ ...base, erro: 'Orca did not accept <x>' }, ctx).includes('Orca did not accept &#60;x&#62;'))
})
async function monta(fake: { leitor: (a: string[]) => Promise<any>; envio?: typeof orcaEnvia }) {
  const raiz = await mkdtemp(join(tmpdir(), 'equipe-perg-w-'))
  const w = await mountWorker(
    { default: (o: Parameters<typeof worker.default>[0]) => worker.iniciar(o, undefined, { orcaJson: fake.leitor, listaAgentes: async () => [], orcaEnvia: fake.envio, vigia: false, casa: join(raiz, 'bots') }), deactivate: worker.deactivate },
    { host: mockHost({}) }
  )
  return { w, limpa: async () => { await w.deactivate(); await rm(raiz, { recursive: true, force: true }) } }
}
const comBots = (nomes: string[], resto: (a: string[]) => unknown) => async (a: string[]) => a[0] === 'bot' && a[1] === 'list' ? { result: { bots: nomes.map((name) => ({ name, agent: 'kiro' })) } } : resto(a)

test('worker: zero-state with no bots reads nothing and shows no questions', async () => {
  const chamadas: string[][] = []
  const { w, limpa } = await monta({ leitor: comBots([], (a) => { chamadas.push(a); return lista() }) })
  try {
    assert.deepEqual(await w.request('equipe.perguntas'), { ok: true, perguntas: [] })
    assert.equal(chamadas.length, 0)
  } finally { await limpa() }
})

test('worker: bots without pending questions return an empty list', async () => {
  const { w, limpa } = await monta({ leitor: comBots(['Ana Bot'], () => lista(item({ status: 'in-progress' }))) })
  try {
    assert.deepEqual(await w.request('equipe.perguntas'), { ok: true, perguntas: [] })
  } finally { await limpa() }
})

test('worker: lists questions, replies once with the exact text and reports a refused reply', async () => {
  const envios: [string, string][] = []
  let aceita = true
  const { w, limpa } = await monta({
    leitor: comBots(['Ana Bot', 'Beto'], (a) => lista(a.includes('Ana Bot') ? item({ question: QUESTAO }) : null)),
    envio: async (chat, texto) => { envios.push([chat, texto]); return aceita ? { ok: true } : { ok: false, codigo: 'agent_unknown' } }
  })
  try {
    const l = await w.request('equipe.perguntas', { forcar: true })
    assert.equal(l.ok, true); assert.deepEqual(l.perguntas.map((p: any) => [p.botId, p.item, p.temChat]), [['ana-bot', 'uid-1', true]])
    assert.equal(JSON.stringify(l).includes(CHAT), false)
    assert.deepEqual(await w.request('equipe.responder', { botId: 'ana-bot', item: 'uid-1', texto: 'Merge now' }), { ok: true })
    assert.deepEqual(envios, [[`orca_session_id:${CHAT}`, 'Merge now']])
    aceita = false
    const r = await w.request('equipe.responder', { botId: 'ana-bot', item: 'uid-1', texto: 'again' })
    assert.equal(r.ok, false); assert.match(r.erro, /chat of Ana Bot is not open/)
    const vazio = await w.request('equipe.responder', { botId: 'ana-bot', item: 'uid-1', texto: '' })
    assert.equal(vazio.ok, false); assert.equal(envios.length, 2)
  } finally { await limpa() }
})

test('worker: a CLI failure while reading questions is reported, not shown as "no questions"', async () => {
  const { w, limpa } = await monta({ leitor: comBots(['Ana Bot'], () => { throw new Error('cli offline') }) })
  try {
    const r = await w.request('equipe.perguntas', { forcar: true })
    assert.equal(r.ok, false); assert.deepEqual(r.perguntas, []); assert.match(r.erro, /Could not read/)
  } finally { await limpa() }
})

test('worker: replies and questions are localized in Portuguese', async () => {
  definirIdeLocale('pt-BR'); definirConfig({ idioma: 'pt-BR' })
  const { w, limpa } = await monta({ leitor: comBots(['Ana Bot'], () => lista(item({ chat: null }))) })
  try {
    const r = await w.request('equipe.responder', { botId: 'ana-bot', item: 'uid-1', texto: 'sim' })
    assert.match(r.erro, /não está aberto neste computador/)
  } finally { await limpa(); definirIdeLocale('en'); definirConfig({ idioma: 'en' }) }
})

test('manifest: no new capability and no network, only the version and docs change', async () => {
  const { readFile } = await import('node:fs/promises')
  const man = JSON.parse(await readFile(join(process.cwd(), 'orca-plugin.json'), 'utf8'))
  assert.deepEqual(man.capabilities.map((c: { kind: string }) => c.kind).sort(), ['notifications:show', 'storage:own', 'workspace:read', 'workspace:write'])
  assert.equal(man.execution, 'trusted-worker')
})

test('perguntas: a failed read stays visible until a later read succeeds, and a vanished question is flagged', async () => {
  let falha = true
  const { w, limpa } = await monta({ leitor: comBots(['Ana Bot'], () => { if (falha) throw new Error('cli offline C:/secret'); return lista(item({ question: QUESTAO })) }) })
  try {
    for (let i = 0; i < 3; i++) { const r = await w.request('equipe.perguntas'); assert.deepEqual([r.ok, r.perguntas.length], [false, 0], 'call ' + i); assert.match(r.erro, /Could not read/) }
    falha = false
    const ok = await w.request('equipe.perguntas', { forcar: true })
    assert.deepEqual([ok.ok, ok.perguntas.length], [true, 1])
    assert.deepEqual((await w.request('equipe.perguntas')).ok, true)
    const sumiu = await w.request('equipe.responder', { botId: 'ana-bot', item: 'other', texto: 'x' })
    assert.deepEqual([sumiu.ok, sumiu.sumiu], [false, true])
    assert.ok(w.logs.every((l: string) => !l.includes('secret')))
  } finally { await limpa() }
})

test('perguntas: long option text is kept whole and shown with wrapping', async () => {
  const longo = 'Merge it now, but only after the nightly job finishes and the release notes are updated. '.repeat(5).trim()
  const [q] = interpretaQuestoes({ question: 'Which?', replies: [{ label: longo, detail: 'd'.repeat(700) }] })
  assert.equal(q.opcoes[0].rotulo, longo); assert.equal(q.opcoes[0].detalhe.length, 700)
  const { telaResposta } = await import('../panel/resposta.js')
  const { DIC } = await import('../panel/textos.js')
  const t = (s: unknown) => String(s ?? '')
  const p = { botId: 'a', botNome: 'A', item: 'u', numero: 1, titulo: '', temChat: true, desde: 0, questoes: [q] }
  const base = { p, m: undefined, sel: [[longo]], livre: '', enviando: false, erro: '', enviada: false }
  const html = telaResposta(base, { t, T: DIC.en, retrato: () => '' })
  assert.ok(html.includes(`<b title="${longo}">${longo}</b>`), 'full label shown and in the title')
  assert.ok(html.includes(longo + '</pre>'), 'the full text goes in the preview that is sent')
  assert.ok(telaResposta({ ...base, sumiu: true }, { t, T: DIC.en, retrato: () => '' }).includes('no longer pending'), 'vanished question screen')
})