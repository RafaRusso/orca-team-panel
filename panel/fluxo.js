// Delegation flow: you → bots → workers. Lines run from who triggered work to who is doing it.
import { T } from './textos.js'

/** Bots listed by Orca, in its order. Updated by `liga` on every board read; nothing hardcoded. */
export let ORDEM = []
/** Panel user name, lowercase (from board). Triggered by this name = you. */
let USUARIO = ''
/** Live Orca status for members without an open log entry. */
const ao = (m) => m.vivo === 'trabalhando' ? 'vivo' : m.vivo === 'esperando' ? 'espera' : 'livre'
const PESO = { espera: 4, vivo: 3, parado: 2, livre: 0 }
/** Bot agent comes live from Orca (m.agenteBot); the log header only records who opened it. Worker: from log entry. */
export const agenteDe = (m, x) => (m?.bot && m.agenteBot) || x?.agente || ''
export const estado = (x) => !x ? 'livre' : x.pergunta ? 'espera' : x.aberto ? (x.parado ? 'parado' : 'vivo') : 'livre'
const maior = (es) => es.reduce((a, b) => PESO[b] > PESO[a] ? b : a, 'livre')
/** Card state combining log entry and live Orca status: live waiting prevails over working, even with an open entry. */
export const estadoDe = (m, x) => maior([estado(x), ao(m)])
/** Overall member status: 'espera' (Orca waiting, or open question with no active work), 'trabalhando', or 'livre'. Matches vigia.ts. */
export function situacao(m) {
  if (m.vivo === 'esperando') return 'espera'
  if (m.vivo === 'trabalhando' || m.ativos.some((x) => !x.parado)) return 'trabalhando'
  return m.fluxo.some((x) => x.pergunta) ? 'espera' : 'livre'
}
const bot = (s) => { const i = String(s ?? '').trim().toLowerCase(); return ORDEM.includes(i) ? i : null }

/** Origin of a delegation edge: you, a bot id, or null when unknown. */
export const origem = (s) => USUARIO && String(s ?? '').trim().toLowerCase() === USUARIO ? 'voce' : bot(s)

/** How long a recently finished worker stays visible in the flow linked to its caller. */
export const RECENTE_MS = 15 * 60 * 1000
/**
 * Splits `liga` output by side: one group per side with bots or workers, in config order, with "No side" last.
 * `lados` is the `{ id, nome }` list from the board; unknown side ids fall back to their id.
 */
export function agrupaFluxo({ ramos, soltos }, lados = []) {
  const presentes = [...new Set([...ramos.map((r) => r.m.lado), ...soltos.map((s) => s.m.lado)])]
  const ordem = [...lados.map((l) => l.id), 'sem']
  const pos = (l) => ordem.indexOf(l) < 0 ? 99 : ordem.indexOf(l)
  const titulo = (l) => lados.find((x) => x.id === l)?.nome ?? (l === 'sem' ? T.semLado : l)
  return presentes.sort((a, b) => pos(a) - pos(b)).map((l) => ({ lado: l, titulo: titulo(l), ramos: ramos.filter((r) => r.m.lado === l), soltos: soltos.filter((s) => s.m.lado === l) }))
}
/** Builds delegation links from the board. `lado` is 'tudo' or a side id. */
export function liga(membros, lado, agora = Date.now(), usuario = '') {
  USUARIO = String(usuario ?? '').trim().toLowerCase()
  ORDEM = [...new Set(membros.filter((m) => m.bot).map((m) => m.id))]
  const vis = membros.filter((m) => lado === 'tudo' || m.lado === lado)
  const ramos = ORDEM.map((id) => vis.find((m) => m.bot && m.id === id)).filter(Boolean).map((m) => {
    const x = [...m.fluxo].sort((a, b) => PESO[estado(b)] - PESO[estado(a)])[0] ?? null
    return { m, x, pais: [...new Set(m.fluxo.map((t) => origem(t.chamadoPor)).filter((p) => p && p !== m.id))], filhos: [] }
  })
  const soltos = []
  for (const m of vis) if (!m.bot) for (const x of m.fluxo) {
    (ramos.find((r) => r.m.id === bot(x.chamadoPor))?.filhos ?? soltos).push({ m, x })
  }
  // Live worker working/waiting without an open log entry: link to last caller if known, else detached.
  for (const m of vis) if (!m.bot && m.vivo && !m.fluxo.length) {
    (ramos.find((r) => r.m.id === bot(m.ultimo?.chamadoPor))?.filhos ?? soltos).push({ m, x: null })
  }
  // Recently finished worker stays briefly linked to the bot that called it.
  for (const m of vis) if (!m.bot && !m.vivo && !m.fluxo.length && m.ultimo && !m.ultimo.aberto && agora - m.ultimo.mexido < RECENTE_MS) {
    ramos.find((r) => r.m.id === bot(m.ultimo.chamadoPor))?.filhos.push({ m, x: m.ultimo })
  }
  // Each edge reflects the status of work coming from that specific caller.
  const m_ = (r, p) => r.m.fluxo.filter((t) => origem(t.chamadoPor) === p).map(estado)
  for (const r of ramos) { r.estado = maior([estado(r.x), ao(r.m), ...r.filhos.map((f) => maior([estado(f.x), ao(f.m)]))]); r.estados = Object.fromEntries(r.pais.map((p) => [p, maior([...m_(r, p), ...(p === 'voce' ? r.filhos.map((f) => estado(f.x)) : [])])])); r.pais = r.x ? r.pais.filter((p) => p === 'voce' || ramos.some((o) => o.m.id === p)) : ['voce'] }
  return { ramos, soltos }
}

/** Draws SVG connectors behind cards. Each linked card carries data-no, data-pai, and data-estado. */
export function linhas(raiz) {
  const svg = raiz?.querySelector('svg'); if (!svg) return
  const r0 = raiz.getBoundingClientRect(), nos = new Map([...raiz.querySelectorAll('[data-no]')].map((n) => [n.dataset.no, n]))
  svg.setAttribute('width', r0.width); svg.setAttribute('height', r0.height)
  let h = ''
  for (const n of nos.values()) for (const pai of (n.dataset.pai ?? '').split(' ').filter(Boolean)) {
    const p = nos.get(pai); if (!p) continue
    const mapa = JSON.parse(n.dataset.estados ?? '{}')
    const e = (mapa && Object.hasOwn(mapa, pai) ? mapa[pai] : undefined) ?? n.dataset.estado
    const a = p.getBoundingClientRect(), b = n.getBoundingClientRect()
    const y1 = a.top + a.height / 2 - r0.top, y2 = b.top + b.height / 2 - r0.top, x2 = b.left - r0.left
    const irmaos = p.dataset.tipo === 'bot' && n.dataset.tipo === 'bot'
    const x1 = irmaos ? a.left - r0.left : a.right - r0.left
    const dy = irmaos ? (y2 > y1 ? 12 : -12) : 0
    const meio = irmaos ? x1 - 30 : (x1 + x2) / 2
    // Narrow panel: worker stacks below bot and connector descends on the left.
    const desce = p.dataset.tipo === 'bot' && !irmaos && b.top >= a.bottom
    const xd = a.left - r0.left + 16, yd = a.bottom - r0.top
    const d = desce ? `M${xd} ${yd}V${y2 - 10}Q${xd} ${y2} ${Math.min(xd + 10, x2)} ${y2}H${x2}` : `M${x1} ${y1 + dy}C${meio} ${y1 + dy} ${meio} ${y2 - dy} ${x2} ${y2 - dy}`
    h += `<path class="${e}${irmaos ? ' ponte' : ''}" data-cor="${p.dataset.cor ?? ''}" d="${d}"/><circle class="${e}" data-cor="${p.dataset.cor ?? ''}" cx="${x2}" cy="${y2 - dy}" r="3.5"/>`
  }
  svg.innerHTML = h
}
