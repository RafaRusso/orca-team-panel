// Periodic watcher: updates the Orca status bar and sends desktop notifications once per pending question/alert.
import type { OrcaWorkerApi } from 'orca/worker'
import { localeEfetivo, t, type Locale } from './i18n'
import { TEMPOS } from './padroes'
import type { Membro, Quadro } from './protocol'

export type Espera = { chave: string; titulo: string; corpo: string }

const HORA_MS = 60 * 60 * 1000
function jaAvisada(chave: string, vistas: string[], agora: number): boolean {
  if (!chave.startsWith('sem-registro/')) return vistas.includes(chave)
  const base = chave.slice(0, chave.lastIndexOf('/') + 1)
  return vistas.some((v) => v.startsWith(base) && agora - Number(v.slice(base.length)) < HORA_MS)
}

export function esperas(q: Quadro, agora = Date.now(), locale: Locale = q.locale ?? localeEfetivo()): Espera[] {
  const cat = t(locale)
  const perguntas = q.membros.flatMap((m) => m.fluxo.filter((tr) => tr.pergunta).map((tr) => (
    { chave: `${m.lado}/${m.id}/${tr.arquivo}|${tr.situacao}|${tr.pergunta}`, titulo: cat.vigiaEsperaVoce(m.nome), corpo: `${tr.projeto}: ${tr.pergunta}` })))
  const faltas = (q.semRegistro ?? []).filter((s) => s.avisa).map((s) => (
    { chave: `sem-registro/${s.id}/${agora}`, titulo: cat.vigiaSemRegistroTitulo(s.nome), corpo: cat.vigiaSemRegistroCorpo(s.titulo) }))
  return [...perguntas, ...faltas]
}

/** Waiting for reply prevails over working. Matches situacao() in panel/fluxo.js. */
export const esperando = (m: Membro): boolean => m.vivo === 'esperando' || (!m.ativos.some((tr) => !tr.parado) && m.vivo !== 'trabalhando' && m.fluxo.some((tr) => tr.pergunta))
/** Working right now: fresh open log or live Orca working state (excluding those waiting for reply). */
export const trabalhando = (m: Membro): boolean => !esperando(m) && (m.ativos.some((tr) => !tr.parado) || m.vivo === 'trabalhando')

export function barra(q: Quadro, locale: Locale = q.locale ?? localeEfetivo()): { text: string; tone: 'neutral' | 'success' | 'warning' | 'danger'; tooltip: string } {
  const cat = t(locale)
  if (!q.ok) return { text: cat.vigiaSemPasta, tone: 'warning', tooltip: (q.erro ?? '').slice(0, 250) }
  const e = esperas(q, Date.now(), locale).filter((x) => !x.chave.startsWith('sem-registro/')), f = (q.semRegistro ?? []).filter((s) => s.avisa)
  const n = q.membros.filter(trabalhando).length, w = q.membros.filter(esperando).length
  const quem = [n ? cat.vigiaTrabalhando(n) : '', w ? cat.vigiaEsperandoResposta(w) : ''].filter(Boolean).join(' · ') || cat.vigiaNinguemTrabalhando
  if (f.length) return { text: cat.vigiaBarraSemRegistro(f.length, e.length), tone: 'danger', tooltip: cat.vigiaTooltipSemRegistro(f.map((s) => s.nome).join(', '), quem).slice(0, 250) }
  if (e.length) return { text: cat.vigiaBarraEspera(e.length), tone: 'warning', tooltip: `${e[0].titulo}. ${e[0].corpo} · ${quem}`.slice(0, 250) }
  return { text: n || w ? cat.vigiaBarraComStatus(quem) : cat.vigiaBarraNome, tone: n ? 'success' : w ? 'warning' : 'neutral', tooltip: quem }
}

export function aviso(novas: Espera[], locale: Locale = localeEfetivo()): { title: string; body: string } {
  if (novas.length === 1) return { title: novas[0].titulo, body: novas[0].corpo.slice(0, 240) }
  return { title: t(locale).vigiaMultiplosAvisos(novas.length), body: novas.map((n) => `${n.titulo}. ${n.corpo}`).join('\n').slice(0, 240) }
}

export async function ciclo(orca: Pick<OrcaWorkerApi, 'host' | 'log'>, q: Quadro, antes: string, recusa = { ate: 0, dita: false }, agoraMs = Date.now(), notifica = true): Promise<string> {
  const locale = q.locale ?? localeEfetivo()
  const cat = t(locale)
  const b = barra(q, locale), agora = JSON.stringify(b)
  let feito = agora
  if (agora !== antes) try { await orca.host.call('statusBar.update', { id: 'status', ...b }) } catch { feito = antes }
  if (!q.ok || !notifica || agoraMs < recusa.ate) return feito
  const e = esperas(q, agoraMs, locale)
  if (e.length) {
    const { value } = await orca.host.call('storage.get', { key: 'avisadas' })
    const vistas = Array.isArray(value) ? value.map(String) : []
    const novas = e.filter((x) => !jaAvisada(x.chave, vistas, agoraMs))
    if (novas.length) {
      await orca.host.call('storage.set', { key: 'avisadas', value: [...vistas, ...novas.map((x) => x.chave)].slice(-200) })
      let delivered = false
      try { delivered = (await orca.host.call('notifications.show', aviso(novas, locale))).delivered } catch { /* retry later */ }
      if (delivered) recusa.dita = false
      else {
        await orca.host.call('storage.set', { key: 'avisadas', value: vistas })
        recusa.ate = agoraMs + 60_000
      }
      if (delivered || !recusa.dita) orca.log(`notification ${delivered ? cat.vigiaLogEntregue : cat.vigiaLogRecusado}: ${novas.map((x) => x.titulo).join('; ')}`)
      recusa.dita = !delivered
    }
  }
  return feito
}

export function vigia(orca: OrcaWorkerApi, le: () => Promise<Quadro>, intervalo = TEMPOS.vigia, notifica: () => boolean = () => true): () => void {
  let antes = '', ocupado = false, erro = ''
  const recusa = { ate: 0, dita: false }
  const passo = async () => {
    if (ocupado) return
    ocupado = true
    try { antes = await ciclo(orca, await le(), antes, recusa, Date.now(), notifica()); erro = '' } catch (e) {
      const m = e instanceof Error ? e.message : String(e)
      if (m !== erro) orca.log(`vigia: ${erro = m}`)
    } finally { ocupado = false }
  }
  void passo()
  const relogio = setInterval(passo, intervalo)
  return () => clearInterval(relogio)
}
