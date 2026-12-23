// Offering the bots: one prompt with every `orca bot create --offer` command (P1). The person pastes it into any agent chat and
// accepts each card by hand. The plugin only builds text here; nothing is run or sent.
import { localeEfetivo, t } from './i18n'
import type { BotSetup, Oferta, SetupEntrada } from './protocol'
import { propositoDoBot } from './modelos-setup'

const NOME = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} _.-]{0,29}$/u
const AGENTE = /^[a-z0-9][a-z0-9-]{0,39}$/
/**
 * Only these characters may go into a command (allowlist): letters with accents, digits, space and - _ . , : ( ) /.
 * Everything else is refused, including every kind of quote or apostrophe (typographic ones close a string in PowerShell),
 * backticks, dollar signs, backslashes, line breaks and control characters.
 */
// Letters exclude modifier letters (Lm): U+02BC and U+02B9 look like an apostrophe and a quote.
const SEGURO = /^[[\p{L}--\p{Lm}]\p{M}\p{N} _.,:\(\)\/\-]*$/v
const perigoso = (s: string) => !SEGURO.test(s)
const MAX_FAZ = 300, MAX_PROPOSITO = 900

/** The offered bot with the agent resolved (the first installed one when empty). Throws a localized message when a field is not acceptable. */
export function ofertaValida(e: SetupEntrada, b: BotSetup, agentePadrao: string): BotSetup {
  const cat = t(localeEfetivo())
  const nome = typeof b.nome === 'string' ? b.nome.trim() : ''
  if (!NOME.test(nome) || perigoso(nome)) throw new Error(cat.setupCampoInvalido('name'))
  const faz = typeof b.faz === 'string' ? b.faz.trim() : ''
  if (!faz || faz.length > MAX_FAZ || perigoso(faz)) throw new Error(cat.setupCampoInvalido('purpose'))
  const agente = (typeof b.agente === 'string' ? b.agente.trim() : '') || agentePadrao
  if (agente && !AGENTE.test(agente)) throw new Error(cat.setupCampoInvalido('agent'))
  const g = e.grupos.find((x) => x.id === b.grupo)
  if (!g) throw new Error(cat.setupBotSemGrupo(nome, String(b.grupo ?? '')))
  if (perigoso(g.nome)) throw new Error(cat.setupCampoInvalido(g.nome))
  if (perigoso(e.base.replace(/\\/g, '/'))) throw new Error(cat.setupBaseInvalida)
  const proposito = propositoDoBot(e, { nome, grupo: b.grupo, agente, faz })
  if (proposito.length > MAX_PROPOSITO || perigoso(proposito)) throw new Error(cat.setupBaseInvalida)
  return { nome, grupo: b.grupo, agente, faz }
}

/** One `orca bot create --offer` command (single line, single quotes, no characters that break PowerShell or Bash quoting). */
export function comandoOferta(e: SetupEntrada, b: BotSetup): string {
  return `orca bot create --offer --name '${b.nome}'${b.agente ? ` --agent ${b.agente}` : ''} --purpose '${propositoDoBot(e, b)}' --does '${b.faz}'`
}

/** Offers for every bot in the plan. A name already in `orca bot list` (case-insensitive) is flagged `existe` and left out of the prompt. */
export function ofertasDoPlano(e: SetupEntrada, existentes: string[], agentePadrao: string): Oferta[] {
  const cat = t(localeEfetivo())
  const ja = new Set(existentes.map((n) => n.trim().toLowerCase())), vistos = new Set<string>()
  return e.bots.map((b0) => {
    const b = ofertaValida(e, b0, agentePadrao), chave = b.nome.toLowerCase()
    if (vistos.has(chave)) throw new Error(cat.setupBotRepetido(b.nome))
    vistos.add(chave)
    return { bot: b.nome, grupo: b.grupo, comando: comandoOferta(e, b), existe: ja.has(chave) }
  })
}

/** The single prompt for P1: instructions plus the commands of the bots that do not exist yet. */
export function promptDasOfertas(ofertas: Oferta[], loc: 'en' | 'pt-BR'): string {
  const novas = ofertas.filter((o) => !o.existe)
  if (!novas.length) return ''
  const cab = loc === 'pt-BR'
    ? `Rode cada comando abaixo no terminal, um por vez. Não aceite nada por mim. Avise quando os ${novas.length} cartões estiverem na tela.`
    : `Run each command below in the terminal, one at a time. Do not accept anything for me. Tell me when all ${novas.length} cards are on screen.`
  return `${cab}\n\n${novas.map((o, i) => `${i + 1}. ${o.comando}`).join('\n')}\n`
}
