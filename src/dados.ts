// Work log reader and board assembly (read-only: nothing here writes to disk).
import { catalogo, seguro } from './criar'
import { grupoPorMencao, listaGrupos } from './equipemd'
import { AGENTE_BOT, BOTS, FUNCAO_BOT, NOME_BOT } from './bots'
import { baseAtual, configAtual, ehLadoOuSem, idsDosLados, localeAtual } from './config'
import { t } from './i18n'
import { SEM_LADO } from './padroes'
import { casaDosBots, chaveImagem } from './imagens'
import { lerPainelSeguro } from './painel'
import { readdir, readFile, stat } from 'node:fs/promises'
import { hostname } from 'node:os'
import { join } from 'node:path'
import type { Membro, Quadro, Trabalho } from './protocol'

const LADOS = (): string[] => [...idsDosLados(), SEM_LADO]
export { BOTS }
/** Open work log untouched for this long is flagged as stale. */
export const PARADO_MS = 2 * 60 * 60 * 1000
const RECENTES = 40
/** Closed historical logs beyond RECENTES are only rechecked after this interval to avoid excessive disk I/O. */
const REVISAO_MS = 60_000
const ID = /^[a-z0-9-]{1,40}$/
const ARQUIVO = /^[a-z0-9-]{1,160}\.md$/

type Lido = Omit<Trabalho, 'parado' | 'mexido'>
const cache = new Map<string, { marca: string; t: Lido; visto: number; mexido: number }>()

/** Clears cached work logs (called on Refresh). */
export function limpaCache(): void { cache.clear() }

/** Bilingual work-log header parser (PT-BR and EN headers & status values). */
export function interpreta(arquivo: string, texto: string): Lido {
  const cabeca = texto.replace(/\r/g, '').split('\n## ')[0]
  const campo = (...nomes: string[]) => {
    for (const n of nomes) {
      const m = cabeca.match(new RegExp(`^- ${n}: (.*)$`, 'im'))
      if (m) return m[1].trim()
    }
    return ''
  }
  const situacao = campo('Situação', 'Status')
  const aberto = /^(?:em andamento|in progress)\b/i.test(situacao)
  const aguardando = /^(?:aguardando|waiting)\b/i.test(situacao)
  return {
    arquivo,
    titulo: cabeca.match(/^# (.*)$/m)?.[1].trim() ?? arquivo,
    situacao,
    aberto,
    agente: campo('Quem', 'Who').split('·').slice(1).join('·').trim(),
    projeto: campo('Projeto', 'Project'),
    pc: campo('PC', 'Host'),
    inicio: campo('Início', 'Started'),
    chamadoPor: campo('Chamado por', 'Called by'),
    pergunta: aguardando ? campo('Pergunta', 'Question') : '',
    chat: campo('Chat'),
    pasta: campo('Pasta', 'Folder')
  }
}

async function lista(pasta: string): Promise<string[]> {
  try { return await readdir(pasta) } catch (e) { if ((e as { code?: string }).code === 'ENOENT') return []; throw e }
}

export async function trabalhos(base: string, lado: string, id: string, agora = Date.now()): Promise<{ total: number; itens: Trabalho[]; incompleto: boolean }> {
  if (!base) return { total: 0, itens: [], incompleto: false }
  let incompleto = false, nomes: string[] = [], pasta = ''
  try {
    pasta = await seguro(base, lado, 'diario', id)
    nomes = (await lista(pasta)).filter((n) => ARQUIVO.test(n)).sort().reverse()
  } catch { incompleto = true }
  const lidos = await Promise.all(nomes.map(async (n, i): Promise<Trabalho | null> => {
    const caminho = join(pasta, n)
    const velho = i >= RECENTES ? cache.get(caminho) : undefined
    if (velho && !velho.t.aberto && !velho.t.pergunta && agora - velho.visto < REVISAO_MS) return { ...velho.t, parado: false, mexido: velho.mexido }
    try {
      const seguroArq = await seguro(pasta, n)
      const s = await stat(seguroArq)
      const marca = `${s.mtimeMs}:${s.size}`
      let c = cache.get(caminho)
      if (c?.marca !== marca) {
        const lido = interpreta(n, await readFile(seguroArq, 'utf8'))
        if (!lido.situacao) { if (agora - s.mtimeMs > 5 * 60_000) return null; throw new Error('incomplete') }
        c = { marca, t: lido, visto: agora, mexido: s.mtimeMs }; cache.set(caminho, c)
      }
      c.visto = agora
      return { ...c.t, parado: c.t.aberto && agora - s.mtimeMs > PARADO_MS, mexido: s.mtimeMs }
    } catch {
      const c = cache.get(caminho)
      if (c) return { ...c.t, parado: false, mexido: c.mexido }
      incompleto = true
      return null
    }
  }))
  return { total: nomes.length, itens: lidos.filter((tr): tr is Trabalho => tr !== null), incompleto }
}

async function gruposDe(base: string, lado: string): Promise<string[]> {
  if (!base) return []
  try { return listaGrupos(await readFile(await seguro(base, lado, 'equipe.md'), 'utf8')) } catch { return [] }
}

const semLinha = (a?: { grupo?: string; funcao?: string }, citado?: string) => ({ semLinha: true, ...((a?.grupo ?? citado) ? { grupo: (a?.grupo ?? citado)! } : {}), ...(a?.funcao ? { funcao: a.funcao } : {}) })
const emojiDoBot = (f?: { emoji?: string }) => f?.emoji ? { emoji: f.emoji } : {}

export async function quadro(base = baseAtual(), casa = casaDosBots()): Promise<Quadro> {
  const pc = hostname()
  const loc = localeAtual()
  if (base) try { await stat(base) } catch {
    return { ok: false, locale: loc, erro: t(loc).baseNaoAbre(base), pc, membros: [] }
  }
  const membros: Membro[] = []
  const { valor: ajustes, erro: avisoPainel } = await lerPainelSeguro(base)
  let falhou = false
  for (const lado of LADOS()) {
    const sem = lado === SEM_LADO || !base
    const fichas = sem ? new Map<string, { emoji?: string }>() : await catalogo(base, lado)
    const bots = Object.keys(BOTS).filter((b) => BOTS[b] === lado)
    const personas = (sem ? [] : await seguro(base, lado, 'personas').then(lista).catch(() => { falhou = true; return [] as string[] })).filter((n) => n.endsWith('.md')).map((n) => n.slice(0, -3)).filter((n) => ID.test(n) && !Object.hasOwn(BOTS, n))
    const mencoes = sem ? new Map<string, string>() : grupoPorMencao(await readFile(await seguro(base, lado, 'equipe.md'), 'utf8').catch(() => ''))
    const posicao = [...fichas.keys()]
    personas.sort((a, b) => { const x = posicao.indexOf(a), y = posicao.indexOf(b); return (x < 0 ? 1e9 : x) - (y < 0 ? 1e9 : y) || a.localeCompare(b) })
    membros.push(...await Promise.all([...bots, ...personas].map(async (id): Promise<Membro> => {
      const { total, itens, incompleto } = await trabalhos(base, lado, id)
      if (incompleto) falhou = true
      const ehBot = bots.includes(id), { mascote, chave } = await chaveImagem(id, base, casa, ehBot ? undefined : lado)
      return { id, nome: ehBot ? NOME_BOT[id] : id[0].toUpperCase() + id.slice(1), ...(!ehBot && configAtual().funcoes[id] ? { funcao: configAtual().funcoes[id] } : {}), ...(ehBot ? { ...emojiDoBot(fichas.get(id)), ...(FUNCAO_BOT[id] ? { funcao: FUNCAO_BOT[id] } : {}) } : fichas.get(id)), ...(!ehBot && !fichas.has(id) ? semLinha(ajustes[`${lado}/${id}`], mencoes.get(id)) : {}), ...(ajustes[`${lado}/${id}`]?.nome ? { nome: ajustes[`${lado}/${id}`].nome } : {}), ...(ajustes[`${lado}/${id}`]?.emoji !== undefined ? { emoji: ajustes[`${lado}/${id}`].emoji } : {}), ...(ehBot && ajustes[`${lado}/${id}`]?.funcao ? { funcao: ajustes[`${lado}/${id}`].funcao } : {}), lado, bot: ehBot, ...(ehBot && AGENTE_BOT[id] ? { agenteBot: AGENTE_BOT[id] } : {}), ...(mascote ? { mascote } : {}), avatarChave: chave, total, ativos: itens.filter((tr) => tr.aberto), fluxo: itens.filter((tr) => tr.aberto || tr.pergunta), chats: itens.filter((tr) => tr.chat).map(({ pc, chat, aberto, mexido }) => ({ pc, chat, aberto, mexido })), ultimo: itens[0] ?? null }
    })))
  }
  const grupos: Record<string, string[]> = {}
  for (const l of idsDosLados()) grupos[l] = await gruposDe(base, l)
  const c = configAtual()
  return { ok: true, locale: loc, pc, membros, grupos, lados: c.lados.map(({ id, nome, emoji }) => ({ id, nome, emoji })), usuario: c.usuario, imagemPixelAte: c.imagens.pixelAte, soOrca: !base, incompleto: falhou, ...(avisoPainel ? { aviso: avisoPainel } : {}) }
}

function confere(lado: string, id: string): void {
  if (!ehLadoOuSem(lado) || !ID.test(id)) throw new Error(t(localeAtual()).pedidoInvalido)
}

export async function historico(lado: string, id: string, base = baseAtual()): Promise<Trabalho[]> {
  confere(lado, id)
  return (await trabalhos(base, lado, id)).itens.slice(0, 20)
}

export async function entrada(lado: string, id: string, arquivo: string, base = baseAtual()): Promise<string> {
  confere(lado, id)
  const cat = t(localeAtual())
  if (!base) throw new Error(cat.semPastaBase)
  if (!ARQUIVO.test(arquivo)) throw new Error(cat.pedidoInvalido)
  return (await readFile(await seguro(base, lado, 'diario', id, arquivo), 'utf8')).slice(0, 60_000)
}
