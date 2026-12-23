// Navigates to an existing bot or worker chat/workspace in Orca. Never creates or writes to terminals.
import type { OrcaWorkerApi } from 'orca/worker'
import { homedir, hostname } from 'node:os'
import { join } from 'node:path'
import { baseAtual } from './config'
import { BOTS, entrada, interpreta, trabalhos } from './dados'
import { localeEfetivo, t } from './i18n'
import type { Agente } from './agentes'
import type { Abertura } from './protocol'

const CHAT = /^[\w:.-]{1,120}$/
const SESSAO = /^orca_session_id:([\w-]{8,64})$/i
const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '')

/** Cross-platform path comparison: exact match first, case-insensitive fallback only on win32/darwin. */
export function mesmoCaminho(a: string, b: string, sistema: NodeJS.Platform = process.platform): boolean {
  const na = norm(a), nb = norm(b)
  if (na === nb) return true
  return (sistema === 'win32' || sistema === 'darwin') && na.toLowerCase() === nb.toLowerCase()
}

/** Whether `filho` equals `pai` or sits inside `pai`, respecting Linux case-sensitivity. */
export function dentroDoCaminho(filho: string, pai: string, sistema: NodeJS.Platform = process.platform): boolean {
  const nf = norm(filho), np = norm(pai)
  if (nf === np || nf.startsWith(`${np}/`)) return true
  if (sistema === 'win32' || sistema === 'darwin') {
    const lf = nf.toLowerCase(), lp = np.toLowerCase()
    return lf === lp || lf.startsWith(`${lp}/`)
  }
  return false
}

async function acharEspaco(orca: Pick<OrcaWorkerApi, 'host'>, worktreeId: string, sistema: NodeJS.Platform = process.platform) {
  if (!worktreeId) return null
  const { workspaces } = await orca.host.call('workspace.list')
  const locais = workspaces.filter((x) => !x.hostId || x.hostId === 'local')
  const caminho = worktreeId.includes('::') ? worktreeId.slice(worktreeId.indexOf('::') + 2) : ''
  const exato = locais.find((x) => x.id === worktreeId) ?? (caminho ? locais.find((x) => norm(x.path) === norm(caminho)) : undefined)
  if (exato) return exato
  if (caminho && (sistema === 'win32' || sistema === 'darwin')) return locais.find((x) => mesmoCaminho(x.path, caminho, sistema)) ?? null
  return null
}

/** One compact debug line per click (no sensitive paths, titles, or full session ids). */
export type Rastro = { passos: string[]; log?: (m: string) => void }
const curto = (s: string) => s.slice(0, 8)
const ramoDe = (r: Abertura) => r.aberto === 'chat' ? 'terminal.focus' : r.aberto === 'pasta' ? 'workspace.open' : 'nao-abriu'
const erroCurto = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/\s+/g, ' ').slice(0, 80)
function emite(r: Rastro | undefined, resultado: Abertura) {
  if (!r?.log) return
  try { r.log(`clique: ${r.passos.join(' ')} ramo=${ramoDe(resultado)}`) } catch { /* logging never breaks navigation */ }
}

export async function abreChat(orca: Pick<OrcaWorkerApi, 'host'>, a: Agente, rastro?: Rastro, sistema: NodeJS.Platform = process.platform): Promise<Abertura> {
  const r = rastro ?? { passos: [] }
  const res = await abreChatPassos(orca, a, r.passos, sistema)
  if (!rastro) return res
  emite(rastro, res)
  return res
}

async function abreChatPassos(orca: Pick<OrcaWorkerApi, 'host'>, a: Agente, tr: string[], sistema: NodeJS.Platform): Promise<Abertura> {
  const cat = t(localeEfetivo())
  const espaco = await acharEspaco(orca, a.espaco, sistema)
  tr.push(`agenteId=${curto(a.id)} espacoId=${a.espaco ? 'sim' : 'vazio'} espaco=${espaco ? 'achado' : 'nao'}`)
  if (!espaco) return { aberto: null, motivo: a.espaco ? cat.abrirSemEspaco : cat.abrirEspacoDesconhecido(a.titulo.slice(0, 80)) }
  try {
    const { agents } = await orca.host.call('agents.list', { workspaceId: espaco.id })
    const dele = agents.find((x) => x.sessionId?.toLowerCase() === a.id && x.terminalId)
    const mesmo = agents.filter((x) => x.sessionId?.toLowerCase() === a.id).length
    tr.push(`agents.list=${agents.length} mesmaSessao=${mesmo} comTerminal=${dele ? 'sim' : 'nao'}`)
    if (dele?.terminalId) {
      const f = (await orca.host.call('terminal.focus', { terminalId: dele.terminalId })).focused
      tr.push(`focused=${f}`)
      if (f) return { aberto: 'chat' }
    }
  } catch (e) { tr.push(`erro=${erroCurto(e)}`) }
  await orca.host.call('workspace.open', { workspaceId: espaco.id })
  return { aberto: 'pasta', motivo: cat.abrirPastaComAba(espaco.project || espaco.name, a.titulo.slice(0, 80)) }
}

export async function abrir(
  orca: Pick<OrcaWorkerApi, 'host'>,
  alvo: { lado: string; id: string; arquivo?: string; sessao?: string },
  base = baseAtual(),
  agentesAgora?: () => Promise<Agente[] | null>,
  log?: (m: string) => void,
  sistema: NodeJS.Platform = process.platform
): Promise<Abertura> {
  const rastro: Rastro = { passos: [`via=equipe.abrir lado=${String(alvo.lado).slice(0, 20)} id=${String(alvo.id).slice(0, 30)}`], log }
  try {
    const r = await abrirPassos(orca, alvo, base, agentesAgora, rastro.passos, sistema)
    emite(rastro, r)
    return r
  } catch (e) { rastro.passos.push(`excecao=${erroCurto(e)}`); emite(rastro, { aberto: null }); throw e }
}

async function abrirPassos(
  orca: Pick<OrcaWorkerApi, 'host'>,
  alvo: { lado: string; id: string; arquivo?: string; sessao?: string },
  base: string,
  agentesAgora: (() => Promise<Agente[] | null>) | undefined,
  tr: string[],
  sistema: NodeJS.Platform
): Promise<Abertura> {
  const cat = t(localeEfetivo())
  const { lado, id, arquivo } = alvo
  const eBot = Object.hasOwn(BOTS, id)
  const trb = arquivo
    ? interpreta(arquivo, await entrada(lado, id, arquivo, base))
    : eBot ? (await trabalhos(base, lado, id)).itens.find((x) => x.chat && x.pc.toLowerCase() === hostname().toLowerCase()) : undefined
  if (trb && trb.pc.toLowerCase() !== hostname().toLowerCase()) return { aberto: null, motivo: cat.abrirOutroPc(trb.pc) }
  const sessao = (alvo.sessao && /^[\w-]{8,64}$/.test(alvo.sessao) ? alvo.sessao : SESSAO.exec(trb?.chat ?? '')?.[1])?.toLowerCase()
  let naoAtivo = false
  tr.push(`bot=${eBot} arquivo=${arquivo ? 'sim' : 'nao'} entrada=${trb ? 'sim' : 'nao'} sessao=${sessao ? curto(sessao) + (alvo.sessao ? '(painel)' : '(entrada)') : 'nenhuma'}`)
  if (sessao && agentesAgora) {
    const lista = await agentesAgora()
    const a = lista?.find((x) => x.id === sessao)
    tr.push(`lista=${lista ? lista.length : 'indisponivel'} achou=${a ? 'sim' : 'nao'}`)
    if (a) return abreChatPassos(orca, a, tr, sistema)
    naoAtivo = lista !== null
  }
  if (trb && CHAT.test(trb.chat) && !trb.chat.startsWith('orca_session_id:')) {
    try { const f = (await orca.host.call('terminal.focus', { terminalId: trb.chat })).focused; tr.push(`focusEntrada=${f}`); if (f) return { aberto: 'chat' } } catch (e) { tr.push(`erroFocusEntrada=${erroCurto(e)}`) }
  }
  tr.push(`caminho=pasta`)
  const pasta = eBot ? join(homedir(), '.orca', 'bots', id) : trb?.pasta
  const semAtivo = cat.abrirChatEncerrado
  if (!pasta) return { aberto: null, motivo: naoAtivo ? semAtivo : cat.abrirRegistroAntigo }
  const { workspaces } = await orca.host.call('workspace.list')
  const locais = workspaces.filter((x) => !x.hostId || x.hostId === 'local')
  const exatos = locais.filter((x) => norm(pasta) === norm(x.path) || norm(pasta).startsWith(`${norm(x.path)}/`))
  const candidatos = exatos.length ? exatos : locais.filter((x) => dentroDoCaminho(pasta, x.path, sistema))
  const w = candidatos.sort((a, b) => b.path.length - a.path.length)[0]
  if (!w) return { aberto: null, motivo: naoAtivo ? semAtivo : cat.abrirPastaForaDoOrca }
  await orca.host.call('workspace.open', { workspaceId: w.id })
  if (eBot) return { aberto: 'pasta' }
  const onde = w.project || w.name, nome = id[0].toUpperCase() + id.slice(1)
  if (trb && /^(?:aguardando|waiting)\b/i.test(trb.situacao)) return { aberto: 'pasta', motivo: trb.pergunta ? cat.abrirAguardandoPergunta(onde, nome) : cat.abrirAguardandoOutro(onde, nome) }
  return { aberto: 'pasta', motivo: trb?.aberto ? cat.abrirAbertoAba(onde, nome) : cat.abrirTerminou(onde, nome) }
}
