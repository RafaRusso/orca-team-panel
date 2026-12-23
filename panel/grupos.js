// Card groups and role labels with no hardcoded lists: everything comes from equipe.md (m.grupo, m.funcao, dados.grupos) in file order.
// Kept outside equipe.js so plugin tests can import it directly. UI strings live in textos.js.
import { T } from './textos.js'

const maiuscula = (s) => s ? s[0].toUpperCase() + s.slice(1) : ''

/** Secondary line on each card. Bot: "Bot · role" (or agent). Specialist: role from equipe.md/override, or localized fallback. */
export function papel(m) {
  if (m.bot) return T.papelBot(m.funcao || maiuscula(m.agenteBot) || 'Orca')
  return m.funcao || T.especialista
}

/**
 * Groups for one side, in order: Orca bots first, then groups from equipe.md in file order (including empty ones),
 * then groups present only on specialist cards, and finally "Other". `real` is the exact group name in equipe.md (renameable) or null.
 */
export function agrupa(membros, reais) {
  const saida = []
  const profs = membros.filter((m) => m.bot)
  if (profs.length) saida.push({ nome: profs.length === 1 ? T.botUm : T.bots, ms: profs, real: null })
  const porNome = new Map()
  const garante = (nome, real) => {
    const k = nome.toLowerCase()
    if (!porNome.has(k)) { const g = { nome, ms: [], real }; porNome.set(k, g); saida.push(g) }
    return porNome.get(k)
  }
  for (const g of reais ?? []) garante(g, g)
  let outros = null
  for (const m of membros.filter((x) => !x.bot)) {
    if (m.grupo) garante(m.grupo, null).ms.push(m)
    else (outros ??= []).push(m)
  }
  if (outros) saida.push({ nome: T.outros, ms: outros, real: null })
  return saida.filter((g) => g.ms.length || g.real)
}
