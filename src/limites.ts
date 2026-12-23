// Keeps the board sent to the panel well under the Orca bridge message limit (~60 KB) however many logs exist.
import type { Quadro } from './protocol'

/** Target for the serialized board, in bytes. The bridge rejects messages near 60000. */
export const LIMITE_QUADRO = 45_000

const tamanho = (q: Quadro): number => Buffer.byteLength(JSON.stringify(q))

/**
 * Returns a board that fits LIMITE_QUADRO by trimming the lists that grow with history, newest entries first:
 * `chats`, then `ativos`/`fluxo`, then the "without log" list, then `ultimo`. Never changes the input.
 * When anything was cut, `incompleto` is set so the panel does not trust absent entries.
 */
export function encolheQuadro(q: Quadro, limite = LIMITE_QUADRO): Quadro {
  if (tamanho(q) <= limite) return q
  let r: Quadro = q
  const passo = (f: (m: Quadro['membros'][number]) => Quadro['membros'][number]) => { r = { ...r, incompleto: true, membros: r.membros.map(f) } }
  for (const n of [60, 20, 8, 3, 1, 0]) {
    passo((m) => ({ ...m, chats: m.chats.slice(0, n) }))
    if (tamanho(r) <= limite) return r
  }
  for (const n of [20, 8, 3, 1]) {
    passo((m) => ({ ...m, ativos: m.ativos.slice(0, n), fluxo: m.fluxo.slice(0, n) }))
    if (tamanho(r) <= limite) return r
  }
  if (r.semRegistro?.length) { r = { ...r, semRegistro: r.semRegistro.slice(0, 10) }; if (tamanho(r) <= limite) return r }
  passo((m) => ({ ...m, ativos: [], fluxo: [], ultimo: null }))
  return r
}