// Read-only conversation viewer (`orca agent read`). Never wakes or sends input to an agent.
import { hostname } from 'node:os'
import { baseAtual, configAtual, ehUsuario } from './config'
import { BOTS, entrada, interpreta, trabalhos } from './dados'
import { orcaJson } from './agentes'
import { localeEfetivo, t } from './i18n'
import type { Conversa, Fala, Quadro } from './protocol'

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const MAX_FALA = 12_000
const MAX_TOTAL = 150_000

/** Finds the chat session for a work log entry, or a bot's most recent chat on this machine. */
export async function chatDe(alvo: { lado: string; id: string; arquivo?: string }, base = baseAtual()): Promise<{ chat?: string; chamadoPor?: string; motivo?: string }> {
  const cat = t(localeEfetivo())
  const { lado, id, arquivo } = alvo, aqui = hostname().toLowerCase()
  const trb = arquivo ? interpreta(arquivo, await entrada(lado, id, arquivo, base))
    : Object.hasOwn(BOTS, id) ? (await trabalhos(base, lado, id)).itens.find((x) => x.chat && x.pc.toLowerCase() === aqui) : undefined
  if (!trb) return { motivo: cat.conversaSemRegistroPc }
  if (trb.pc.toLowerCase() !== aqui) return { motivo: cat.conversaOutroPc(trb.pc) }
  const chat = trb.chat.replace(/^orca_session_id:/, '').toLowerCase()
  return ID.test(chat) ? { chat, chamadoPor: trb.chamadoPor } : { motivo: cat.conversaRegistroAntigo }
}

/** Converts Orca `agent read` entries into clean display turns (strips inter-agent mail envelopes and collapses consecutive tool calls). */
export function interpretaConversa(r: any, nomeDoChat: (id: string) => string | null, chamadoPor = ''): { falas: Fala[]; trabalhando: boolean } {
  const cat = t(localeEfetivo())
  if (!Array.isArray(r?.entries)) throw new Error(cat.conversaFormatoDesconhecido)
  const falas: Fala[] = []
  for (const e of r.entries) {
    if (e?.kind === 'tool') {
      const u = falas.at(-1)
      if (u?.tipo === 'acoes') u.n++; else falas.push({ tipo: 'acoes', n: 1 })
      continue
    }
    if (e?.kind !== 'message' || typeof e.text !== 'string') continue
    let texto = e.text.trim(), de = configAtual().usuario
    if (e.role === 'assistant') { if (!texto || texto === 'NO_REPLY') continue; falas.push({ tipo: 'agente', texto: corta(texto) }); continue }
    if (e.role !== 'user') continue
    const tarefa = texto.startsWith('You are working inside Orca') ? texto.indexOf('=== TASK ===') : -1
    const correio = texto.match(/^──── From: (\S+)[^\n]*────\n/)
    if (tarefa >= 0) { de = !chamadoPor || ehUsuario(chamadoPor) ? cat.conversaQuemAtivou : chamadoPor; texto = texto.slice(tarefa + 12).trim() }
    else if (correio) {
      const id = correio[1].toLowerCase()
      de = id.startsWith('orca:') ? 'Orca' : nomeDoChat(id.replace(/^orca_session_id:/, '')) ?? (id.startsWith('structworker') ? 'Worker' : cat.conversaOutroAgente)
      texto = texto.slice(correio[0].length).split(/\n(?:\[(?:Payload|Reply|To give this worker|This worker was)|─{20,})/)[0].replace(/^Subject: (.*)$/m, '**$1**\n').trim()
    }
    else if (/^Orca: you were just created\b/.test(texto)) de = 'Orca'
    if (texto) falas.push({ tipo: 'pedido', de, texto: corta(texto) })
  }
  let total = 0, i = falas.length
  while (i > 0) { const f = falas[i - 1]; total += f.tipo === 'acoes' ? 0 : f.texto.length; if (total > MAX_TOTAL) break; i-- }
  return { falas: falas.slice(i), trabalhando: r.state === 'working' }
}
const corta = (s: string) => s.length > MAX_FALA ? `${s.slice(0, MAX_FALA)}${t(localeEfetivo()).conversaCortado}` : s

const cache = new Map<string, { ate: number; valor: Promise<any> }>()
function le(chat: string): Promise<any> {
  const c = cache.get(chat)
  if (c && Date.now() < c.ate) return c.valor
  const valor = orcaJson(['agent', 'read', `orca_session_id:${chat}`, '--limit', '80', '--json'])
  cache.set(chat, { ate: Date.now() + 3000, valor })
  valor.catch(() => cache.delete(chat))
  if (cache.size > 20) cache.delete(cache.keys().next().value!)
  return valor
}

export async function conversa(alvo: { lado?: string; id?: string; arquivo?: string; agente?: string }, q: Quadro, base = baseAtual(), leitor = le): Promise<Conversa> {
  const cat = t(localeEfetivo())
  const c: { chat?: string; chamadoPor?: string; motivo?: string } = alvo.agente !== undefined
    ? (ID.test(alvo.agente) ? { chat: alvo.agente } : { motivo: cat.conversaAgenteInvalido })
    : await chatDe({ lado: alvo.lado ?? '', id: alvo.id ?? '', arquivo: alvo.arquivo }, base)
  if (!c.chat) return { falas: [], trabalhando: false, motivo: c.motivo }
  const nome = (id: string) => q.membros.find((m) => m.chats.some((x) => x.chat.toLowerCase() === `orca_session_id:${id}`))?.nome ?? null
  try { return interpretaConversa((await leitor(c.chat))?.result, nome, c.chamadoPor) } catch { return { falas: [], trabalhando: false, motivo: cat.conversaErroLeitura } }
}
