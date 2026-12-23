// Pending bot questions ("Needs you" items) and direct replies.
// Reads `orca bot item list --status needs-you --json`; sends a reply with `orca agent send` (separate args, never a shell).
// A reply is sent only on an explicit panel request, always re-resolved from fresh Orca data. Reply text is never logged.
import { idDoBot } from './bots'
import { localeEfetivo, t } from './i18n'
import type { Opcao, PerguntaBot, Questao } from './protocol'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const CONTROLE = /[\p{Cc}\u2028\u2029]/gu
/** Largest reply the worker accepts (also the panel's field limit). Keeps the CLI command line far below OS limits. */
export const MAX_RESPOSTA = 4000
const MAX_PERGUNTA = 1500, MAX_ROTULO = 500, MAX_DETALHE = 800, MAX_OPCOES = 12, MAX_QUESTOES = 6, MAX_TITULO = 200, MAX_ITENS = 20

const limpa = (s: unknown, max: number): string => typeof s === 'string' ? s.replace(CONTROLE, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : ''

function opcao(o: unknown): Opcao | null {
  if (typeof o === 'string') { const rotulo = limpa(o, MAX_ROTULO); return rotulo ? { rotulo, detalhe: '', recomendada: false } : null }
  if (!o || typeof o !== 'object') return null
  const x = o as Record<string, unknown>, rotulo = limpa(x.label ?? x.text ?? x.title, MAX_ROTULO)
  return rotulo ? { rotulo, detalhe: limpa(x.detail, MAX_DETALHE), recomendada: x.recommended === true } : null
}

/**
 * Normalizes the `question` of an Orca item into display questions. Accepts a plain string, one question
 * (`question`/`text` + `replies`/`options`), a list of them, or `{ decisions: [...] }`. Unknown shapes yield no questions.
 */
export function interpretaQuestoes(q: unknown, profundidade = 0): Questao[] {
  if (q === null || q === undefined || profundidade > 2) return []
  if (typeof q === 'string') { const pergunta = limpa(q, MAX_PERGUNTA); return pergunta ? [{ pergunta, opcoes: [], multi: false }] : [] }
  if (Array.isArray(q)) return q.flatMap((x) => interpretaQuestoes(x, profundidade + 1)).slice(0, MAX_QUESTOES)
  if (typeof q !== 'object') return []
  const x = q as Record<string, unknown>
  if (Array.isArray(x.decisions)) return interpretaQuestoes(x.decisions, profundidade + 1)
  const pergunta = limpa(x.question ?? x.prompt ?? x.text, MAX_PERGUNTA)
  const lista = [x.replies, x.options, x.choices].find(Array.isArray) as unknown[] | undefined
  const opcoes: Opcao[] = [], vistos = new Set<string>()
  for (const o of lista ?? []) {
    const p = opcao(o)
    if (p && !vistos.has(p.rotulo) && opcoes.length < MAX_OPCOES) { vistos.add(p.rotulo); opcoes.push(p) }
  }
  return pergunta || opcoes.length ? [{ pergunta, opcoes, multi: x.multi === true }] : []
}

/** Parses one `orca bot item list --json` payload, keeping only open "Needs you" items. */
export function interpretaItens(json: unknown, botId: string, botNome: string): PerguntaBot[] {
  const itens = (json as { result?: { items?: unknown } })?.result?.items
  if (!Array.isArray(itens)) throw new Error(t(localeEfetivo()).perguntasFormatoDesconhecido)
  return itens.flatMap((i): PerguntaBot[] => {
    if (!i || typeof i !== 'object' || i.status !== 'needs-you' || typeof i.uid !== 'string' || !i.uid) return []
    const chat = typeof i.chat?.id === 'string' ? i.chat.id.toLowerCase() : ''
    return [{
      botId, botNome, item: i.uid.slice(0, 80), numero: Number.isInteger(i.number) ? i.number : 0,
      titulo: limpa(i.title, MAX_TITULO), questoes: interpretaQuestoes(i.question),
      temChat: UUID.test(chat), desde: Number.isFinite(i.lastActivityAt) ? i.lastActivityAt : 0
    }]
  }).slice(0, MAX_ITENS)
}

export type Leitor = (args: string[]) => Promise<any>

/** Reads the pending questions of one bot. */
export const perguntasDoBot = async (leitor: Leitor, nome: string): Promise<PerguntaBot[]> =>
  interpretaItens(await leitor(['bot', 'item', 'list', '--bot', nome, '--status', 'needs-you', '--limit', '20', '--json']), idDoBot(nome), nome)

/** Reads every bot's pending questions with a small concurrency. Fails only when no bot could be read. */
export async function lePerguntas(leitor: Leitor, bots: { id: string; nome: string }[], paralelo = 3): Promise<{ itens: PerguntaBot[]; falhas: number }> {
  const itens: PerguntaBot[] = []
  let falhas = 0, i = 0
  const fila = async () => {
    while (i < bots.length) {
      const b = bots[i++]
      try { itens.push(...(await perguntasDoBot(leitor, b.nome))) } catch { falhas++ }
    }
  }
  await Promise.all(Array.from({ length: Math.min(paralelo, bots.length) }, fila))
  if (bots.length && falhas === bots.length) throw new Error(t(localeEfetivo()).perguntasNaoLi)
  return { itens: itens.sort((a, b) => b.desde - a.desde), falhas }
}

/** Valid reply text: non-empty after trim, at most MAX_RESPOSTA characters, no control characters except newline and tab. */
export function textoValido(texto: unknown): string | null {
  if (typeof texto !== 'string') return null
  const limpo = texto.replace(/\r\n?/g, '\n').trim()
  if (!limpo || limpo.length > MAX_RESPOSTA || /[\p{Cc}\u2028\u2029]/u.test(limpo.replace(/[\n\t]/g, ''))) return null
  return limpo
}

export type Envio = (chat: string, texto: string) => Promise<{ ok: boolean; codigo?: string }>

/**
 * Sends a reply to the chat of a pending question. The target is re-read from Orca (never taken from the panel):
 * the item must still be "Needs you" and carry a valid chat id. Returns a localized message on failure.
 */
export async function responder(leitor: Leitor, envio: Envio, bots: { id: string; nome: string }[], pedido: { botId?: unknown; item?: unknown; texto?: unknown }, log: (m: string) => void = () => {}): Promise<{ ok: boolean; erro?: string; sumiu?: boolean }> {
  const cat = t(localeEfetivo())
  const texto = textoValido(pedido.texto)
  if (!texto) return { ok: false, erro: cat.respostaInvalida(MAX_RESPOSTA) }
  const bot = typeof pedido.botId === 'string' ? bots.find((b) => b.id === pedido.botId) : undefined
  if (!bot || typeof pedido.item !== 'string') return { ok: false, erro: cat.respostaSemPergunta }
  let achada: PerguntaBot | undefined, chat = ''
  try {
    const bruto = await leitor(['bot', 'item', 'list', '--bot', bot.nome, '--status', 'needs-you', '--limit', '20', '--json'])
    achada = interpretaItens(bruto, bot.id, bot.nome).find((p) => p.item === pedido.item)
    chat = ((bruto as any).result.items as any[]).find((i) => i?.uid === pedido.item)?.chat?.id?.toLowerCase() ?? ''
  } catch { return { ok: false, erro: cat.perguntasNaoLi } }
  if (!achada) return { ok: false, erro: cat.respostaSemPergunta, sumiu: true }
  if (!UUID.test(chat)) return { ok: false, erro: cat.respostaSemChat(bot.nome) }
  try {
    const r = await envio(`orca_session_id:${chat}`, texto)
    if (r.ok) { log(`resposta enviada bot=${bot.id.slice(0, 20)} caracteres=${texto.length}`); return { ok: true } }
    log(`resposta nao enviada bot=${bot.id.slice(0, 20)} codigo=${String(r.codigo ?? 'erro').slice(0, 40)}`)
    return { ok: false, erro: r.codigo === 'agent_unknown' ? cat.respostaSemChat(bot.nome) : r.codigo === 'timeout' ? cat.respostaIncerta : cat.respostaFalhou }
  } catch { log(`resposta nao enviada bot=${bot.id.slice(0, 20)} codigo=excecao`); return { ok: false, erro: cat.respostaFalhou } }
}
