// Live agent discovery (`orca agent list --json`) and "working without log" detection. Reads only, except orcaEnvia (one orca agent send, called only for an explicit panel reply).
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { posix, win32 } from 'node:path'
import { BOTS } from './bots'
import { localeEfetivo, t } from './i18n'
import { TEMPOS } from './padroes'
import type { Sessao, Membro, Quadro, SemRegistro, Vivo } from './protocol'

/** Grace period before an active agent without an open log triggers the alert. */
export const TOLERANCIA_MS = 90_000
/** An open log untouched for this long no longer counts as an active record. */
export const ESQUECIDA_MS = 2 * 60 * 60_000
/** trabalhando: Orca reports active work. espera: paused waiting for a person (waiting, blocked, permission). */
export type Agente = { id: string; titulo: string; agente: string; espaco: string; trabalhando: boolean; espera?: boolean }
const ESPERA = new Set(['waiting', 'blocked', 'permission'])

export function interpretaAgentes(texto: string): Agente[] {
  const lista = JSON.parse(texto)?.result?.agents
  const cat = t(localeEfetivo())
  if (!Array.isArray(lista)) throw new Error(cat.agentesFormatoDesconhecido)
  return lista.filter((a) => a && typeof a.orcaSessionId === 'string' && (!a.hostId || a.hostId === 'local')).map((a) => ({
    id: a.orcaSessionId.toLowerCase(),
    titulo: String(a.title || a.workspace || cat.agentePadrao),
    agente: String(a.agent ?? ''),
    espaco: String(a.worktreeId ?? ''),
    trabalhando: a.state === 'working',
    espera: ESPERA.has(a.state)
  }))
}

/** Collects all `*.app/Contents/Resources` ancestors of a macOS executable (handles Electron Helper.app bundles). */
export function recursosAppDarwin(executavel: string): string[] {
  const achados: string[] = []
  let cur = posix.dirname(executavel)
  while (cur && cur !== posix.dirname(cur)) {
    if (cur.endsWith('.app')) achados.push(posix.join(cur, 'Contents', 'Resources'))
    cur = posix.dirname(cur)
  }
  // Prefer outer .app (e.g. Orca.app) over nested Helper.app
  return achados.reverse()
}

/**
 * Resolves the Orca CLI executable across Windows, macOS, and Linux.
 * Priority 1: `ORCA_CLI_COMMAND` env var.
 * Linux never falls back to bare `orca` because `/usr/bin/orca` is the GNOME Orca screen reader (`orca-ide` is used).
 */
export function comando(
  sistema: NodeJS.Platform = process.platform,
  executavel = process.execPath,
  existe: (p: string) => boolean = existsSync,
  env: NodeJS.ProcessEnv = process.env,
  casa = homedir()
): string {
  const override = typeof env.ORCA_CLI_COMMAND === 'string' ? env.ORCA_CLI_COMMAND.trim() : ''
  if (override && override.length <= 1024 && !override.startsWith('-') && !/[\p{Cc}\u2028\u2029]/u.test(override)) return override

  if (sistema === 'win32') {
    const localApp = env.LOCALAPPDATA || win32.join(casa, 'AppData', 'Local')
    const candidatos = [
      win32.join(win32.dirname(executavel), 'resources', 'bin', 'orca.exe'),
      win32.join(localApp, 'Programs', 'orca', 'resources', 'bin', 'orca.exe'),
      win32.join(localApp, 'orca', 'bin', 'orca.exe')
    ]
    return candidatos.find((x) => existe(x)) ?? 'orca.exe'
  }

  if (sistema === 'darwin') {
    const candidatos = [
      ...recursosAppDarwin(executavel).map((r) => posix.join(r, 'bin', 'orca')),
      '/Applications/Orca.app/Contents/Resources/bin/orca',
      posix.join(casa, 'Applications', 'Orca.app', 'Contents', 'Resources', 'bin', 'orca'),
      posix.join(casa, '.local', 'bin', 'orca'),
      '/opt/homebrew/bin/orca',
      '/usr/local/bin/orca'
    ]
    return [...new Set(candidatos)].find((x) => existe(x)) ?? 'orca'
  }

  // Linux (and other POSIX): use `orca-ide`, never fall back to bare `orca` (GNOME screen reader)
  const candidatos = [
    posix.join(posix.dirname(executavel), 'resources', 'bin', 'orca-ide'),
    ...(env.APPDIR ? [posix.join(env.APPDIR, 'resources', 'bin', 'orca-ide')] : []),
    '/opt/Orca/resources/bin/orca-ide',
    posix.join(casa, '.local', 'share', 'orca', 'bin', 'orca-ide'),
    posix.join(casa, '.local', 'bin', 'orca-ide'),
    '/usr/local/bin/orca-ide',
    '/usr/bin/orca-ide',
    posix.join(posix.dirname(executavel), 'resources', 'bin', 'orca')
  ]
  return [...new Set(candidatos)].find((x) => existe(x)) ?? 'orca-ide'
}

/** Builds the child-process environment so the Orca CLI finds the running app on all platforms. */
export function ambiente(
  sistema: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  casa = homedir()
): NodeJS.ProcessEnv {
  if (sistema === 'win32') {
    return {
      ...env,
      APPDATA: env.APPDATA ?? win32.join(casa, 'AppData', 'Roaming'),
      LOCALAPPDATA: env.LOCALAPPDATA ?? win32.join(casa, 'AppData', 'Local')
    }
  }
  const home = env.HOME ?? casa
  const atuais = (env.PATH ?? '').split(':').filter(Boolean)
  const extras = [posix.join(home, '.local', 'bin'), '/usr/local/bin', ...(sistema === 'darwin' ? ['/opt/homebrew/bin'] : [])]
  for (const dir of extras) if (!atuais.includes(dir)) atuais.push(dir)
  return { ...env, HOME: home, PATH: atuais.join(':') }
}

export const listaAgentes = async (): Promise<Agente[]> => interpretaAgentes(await orcaTexto(['agent', 'list', '--json']))
export const orcaJson = async (args: string[]): Promise<any> => JSON.parse(await orcaTexto(args))

/**
 * Sends one message to a chat (`orca agent send`), the only Orca CLI command here that writes. Args are passed
 * separately (never through a shell) and `--text=<reply>` (one argument) keeps a reply starting with `-` or `--` from being read as an option.
 * Never logs or returns the text. `codigo` is Orca's error code (or `timeout`) on failure.
 */
export const argsEnvio = (chat: string, texto: string): string[] => ['agent', 'send', '--id', chat, `--text=${texto}`, '--json']

export function orcaEnvia(chat: string, texto: string): Promise<{ ok: boolean; codigo?: string }> {
  return new Promise((ok) => execFile(comando(), argsEnvio(chat, texto), { env: ambiente(), windowsHide: true, timeout: TEMPOS.comandoOrca, maxBuffer: 1_000_000 },
    (e, saida) => {
      let r: any = null
      try { r = JSON.parse(String(saida)) } catch { /* not JSON */ }
      if (!e && r?.ok !== false) return ok({ ok: true })
      const codigo = typeof r?.error?.code === 'string' ? r.error.code : (e as { killed?: boolean } | null)?.killed ? 'timeout' : 'erro'
      ok({ ok: false, codigo })
    }))
}

/** Runs a read-only Orca CLI command with separated args (never through a shell). */
function orcaTexto(args: string[]): Promise<string> {
  return new Promise((ok, falha) => execFile(comando(), args, { env: ambiente(), windowsHide: true, timeout: TEMPOS.comandoOrca, maxBuffer: 8_000_000 },
    (e, saida) => e ? falha(e) : ok(saida)))
}

/** Tracks how long each agent has been working without an open log entry. */
export function conferente() {
  const desde = new Map<string, number>()
  return (agentes: Agente[], q: Quadro, agora = Date.now()): SemRegistro[] => {
    const ativos = agentes.filter((a) => a.trabalhando)
    for (const id of desde.keys()) if (!ativos.some((a) => a.id === id)) desde.delete(id)
    const nomes = new Set(q.membros.map((m) => m.id))
    const cat = t(localeEfetivo())
    return ativos.flatMap((a): SemRegistro[] => {
      if (!desde.has(a.id)) desde.set(a.id, agora)
      const dele = q.membros.flatMap((m) => m.chats.map((c) => ({ ...c, m }))).filter((c) => (!c.pc || c.pc.toLowerCase() === q.pc.toLowerCase()) && c.chat.toLowerCase() === `orca_session_id:${a.id}`)
      if (dele.some((c) => c.aberto && agora - c.mexido < ESQUECIDA_MS)) return []
      const conta = Math.max(desde.get(a.id)!, ...dele.map((c) => c.mexido))
      if (agora - conta < TOLERANCIA_MS) return []
      const { autor, bot, intruso, persona } = identifica(a, q, nomes, dele), maiuscula = (s: string) => s[0].toUpperCase() + s.slice(1)
      return [{ id: a.id, nome: intruso ? cat.agenteNaCasaDe(maiuscula(autor!)) : persona ? maiuscula(persona) : a.titulo.slice(0, 80), persona, bot: bot && !intruso, avisa: autor !== null, agente: a.agente, titulo: a.titulo.slice(0, 120), espaco: a.espaco, desde: conta }]
    })
  }
}

type Dele = { chat: string; aberto: boolean; mexido: number; m: Membro }[]
function identifica(a: Agente, q: Quadro, nomes: Set<string>, dele: Dele) {
  const quem = a.titulo.split('·')[0].normalize('NFD').replace(/[^a-zA-Z0-9 -]/g, '').trim().toLowerCase().replace(/ +/g, '-')
  const autor = dele[0]?.m.id ?? (nomes.has(quem) ? quem : null)
  const bot = autor !== null && Object.hasOwn(BOTS, autor)
  const intruso = bot && !dele.length && q.membros.some((m) => m.id === autor && m.chats.length > 0)
  return { autor, bot, intruso, persona: intruso ? null : autor }
}

function maisRecente(ms: Membro[]): Membro | undefined {
  const nota = (m: Membro) => (m.ativos.length ? 1e15 : 0) + Math.max(0, ...m.chats.map((c) => c.mexido), m.ultimo?.mexido ?? 0)
  return [...ms].sort((a, b) => nota(b) - nota(a))[0]
}

/** A local session can be reused across logs. Resolve ownership before grouping by member. */
function currentLogs(q: Quadro) {
  const chosen = new Map<string, { m: Membro; file: string; time: number; key: string }>()
  for (const m of q.membros) for (const x of m.fluxo) {
    if (m.bot || !x.aberto || x.parado || x.pergunta || !x.chat || !x.pc ||
        x.pc.toLowerCase() !== q.pc.toLowerCase()) continue
    const chat = x.chat.toLowerCase()
    const key = [x.arquivo, m.lado, m.id].join('/')
    const prev = chosen.get(chat)
    if (!prev || x.mexido > prev.time || (x.mexido === prev.time && key < prev.key)) {
      chosen.set(chat, { m, file: x.arquivo, time: x.mexido, key })
    }
  }
  return chosen
}

/** Live status per team member (`side/id`) reported by Orca right now, with or without an open log. */
export function aoVivo(agentes: Agente[], q: Quadro, info?: Map<string, { titulo: string; agente: string; sessao: string }>, sessions?: Map<string, Sessao[]>, chosen = currentLogs(q)): Map<string, Vivo> {
  const nomes = new Set(q.membros.map((m) => m.id)), r = new Map<string, Vivo>()
  for (const a of agentes) {
    const estado: Vivo | null = a.trabalhando ? 'trabalhando' : a.espera ? 'esperando' : null
    if (!estado) continue
    const dele: Dele = q.membros.flatMap((m) => m.chats.map((c) => ({ ...c, m }))).filter((c) => (!c.pc || c.pc.toLowerCase() === q.pc.toLowerCase()) && c.chat.toLowerCase() === `orca_session_id:${a.id}`)
    const { persona } = identifica(a, q, nomes, dele)
    const dono = chosen.get('orca_session_id:' + a.id)?.m ??
      (persona === null ? undefined : dele[0]?.m ?? maisRecente(q.membros.filter((m) => m.id === persona)))
    if (!dono) continue
    const chave = `${dono.lado}/${dono.id}`
    if (sessions && !dono.bot) {
      const list = sessions.get(chave) ?? []
      list.push({ vivo: estado, vivoTitulo: a.titulo.slice(0, 120), vivoAgente: a.agente, vivoSessao: a.id })
      sessions.set(chave, list)
    }
    if (r.get(chave) !== 'trabalhando') { r.set(chave, estado); info?.set(chave, { titulo: a.titulo.slice(0, 120), agente: a.agente, sessao: a.id }) }
  }
  return r
}

/** Project the live snapshot onto fresh board records. History and alert inputs stay intact. */
export function aplicarSessoes(q: Quadro, agentes: Agente[] | null) {
  const sessions = new Map<string, Sessao[]>()
  const info = new Map<string, { titulo: string; agente: string; sessao: string }>()
  const chosen = currentLogs(q)
  const vivos = aoVivo(agentes ?? [], q, info, sessions, chosen)
  for (const m of q.membros) {
    const key = m.lado + '/' + m.id
    const i = info.get(key)
    if (!i && !m.bot) { delete m.vivo; delete m.vivoSessao; delete m.vivoTitulo; delete m.vivoAgente }
    if (i) Object.assign(m, { vivo: vivos.get(key), vivoTitulo: i.titulo, vivoAgente: i.agente, vivoSessao: i.sessao })
    if (m.bot) continue
    m.sessoes = sessions.get(key) ?? []
    const live = new Set(m.sessoes.map(s => 'orca_session_id:' + s.vivoSessao))
    const active = (x: Membro['fluxo'][number]) => {
      const chat = x.chat.toLowerCase()
      const winner = chosen.get(chat)
      return live.has(chat) && winner?.m === m && winner.file === x.arquivo
    }
    m.ativos = m.ativos.filter(active)
    m.fluxo = m.fluxo.filter(x => x.pergunta || active(x))
  }
}
