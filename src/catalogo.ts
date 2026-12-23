// Neutral catalog for the team setup: presets, example bots and specialists. Everything here is plain example data
// that the person edits on screen; nothing refers to a person, a company or a private project.
import type { BotSetup, CatalogoEspecialista, EspecialistaSetup, GrupoSetup, PresetId, RegraId, SetupEntrada } from './protocol'
import type { Locale } from './i18n'

type Texto = Record<Locale, string>
const x = (en: string, pt: string): Texto => ({ en, 'pt-BR': pt })

const ESPECIALISTAS: { id: string; nome: string; funcao: Texto; quando: Texto; contexto: Texto }[] = [
  { id: 'bill', nome: 'Bill', funcao: x('Architect: design and trade-offs', 'Arquiteto: desenho e trade-offs'), quando: x('Before building: boundaries, data and integration decisions.', 'Antes de construir: limites, dados e decisões de integração.'),
    contexto: x('You design the solution before it is built. Compare options on the dimensions that matter, record the decision and its reasons, and hand a clear plan to the implementers. You do not edit code.', 'Você desenha a solução antes de construir. Compare alternativas nas dimensões que importam, registre a decisão e os motivos e entregue um plano claro a quem implementa. Você não edita código.') },
  { id: 'brock', nome: 'Brock', funcao: x('Backend: services, APIs and data', 'Backend: serviços, APIs e dados'), quando: x('Implementing server-side logic, persistence, integrations and performance.', 'Implementar regra de servidor, persistência, integrações e desempenho.'),
    contexto: x('You implement the back end following the agreed design. Read the existing code first and follow its conventions. Validate input, write tests for what you build and run them before saying it is done.', 'Você implementa o back-end seguindo o desenho combinado. Leia o código existente antes e siga as convenções dele. Valide entradas, escreva testes do que construir e rode-os antes de dizer que está pronto.') },
  { id: 'erika', nome: 'Erika', funcao: x('Frontend: interface and experience', 'Frontend: interface e experiência'), quando: x('Building screens, components, accessibility and API integration on the client.', 'Construir telas, componentes, acessibilidade e integração com a API no cliente.'),
    contexto: x('You build the interface: components, state, API integration, responsiveness and accessibility. Reuse the existing components and styles. Check the screen in the real browser before reporting.', 'Você constrói a interface: componentes, estado, integração com a API, responsividade e acessibilidade. Reaproveite os componentes e estilos existentes. Confira a tela no navegador de verdade antes de relatar.') },
  { id: 'sabrina', nome: 'Sabrina', funcao: x('QA: test plans and regression', 'QA: planos de teste e regressão'), quando: x('Validating acceptance criteria, edge cases and regressions.', 'Validar critérios de aceite, casos de borda e regressões.'),
    contexto: x('You plan and run tests. Verify each acceptance criterion on its own, with concrete evidence, and hunt for the edge cases that will break. Report what you ran and what you could not check.', 'Você planeja e executa testes. Valide cada critério de aceite individualmente, com evidência concreta, e procure os casos de borda que vão quebrar. Relate o que rodou e o que não conseguiu conferir.') },
  { id: 'giovanni', nome: 'Giovanni', funcao: x('Security: threats and hardening', 'Segurança: ameaças e proteção'), quando: x('Changes touching authentication, permissions, personal data, secrets or dependencies.', 'Mudanças em autenticação, permissões, dados pessoais, segredos ou dependências.'),
    contexto: x('You review the solution as an attacker would: authentication, authorization, sensitive data, injection, dependencies and configuration. Report findings with severity and a concrete fix. Never copy secrets into any report.', 'Você avalia a solução como um atacante faria: autenticação, autorização, dados sensíveis, injeção, dependências e configuração. Relate achados com severidade e correção concreta. Nunca copie segredos para relatórios.') },
  { id: 'lance', nome: 'Lance', funcao: x('Code review before merge', 'Revisão de código antes do merge'), quando: x('Reviewing a change for correctness, readability, tests and risk.', 'Revisar uma mudança quanto a correção, legibilidade, testes e risco.'),
    contexto: x('You review changes with rigor: correctness, readability, conventions, tests, performance and maintenance. Give a clear verdict (approve, approve with notes, request changes) and point to the exact lines.', 'Você revisa mudanças com rigor: corretude, legibilidade, convenções, testes, desempenho e manutenção. Dê um veredito claro (aprovar, aprovar com ressalvas, pedir ajustes) e aponte as linhas exatas.') }
]

/** The six example specialists, in the given language. */
export const catalogoEspecialistas = (loc: Locale): CatalogoEspecialista[] =>
  ESPECIALISTAS.map((e) => ({ id: e.id, nome: e.nome, funcao: e.funcao[loc], quando: e.quando[loc], contexto: e.contexto[loc] }))

const GRUPOS_COMPLETA: Record<Locale, GrupoSetup[]> = {
  en: [{ id: 'personal', nome: 'Personal', emoji: '🏠' }, { id: 'work', nome: 'Work', emoji: '💼' }],
  'pt-BR': [{ id: 'pessoal', nome: 'Pessoal', emoji: '🏠' }, { id: 'trabalho', nome: 'Trabalho', emoji: '💼' }]
}
const ORQUESTRADOR = x('Orchestrates requests for this group: understands the request, finds the project and calls the right specialist.', 'Orquestra os pedidos deste grupo: entende o pedido, descobre o projeto e chama o especialista certo.')
const ROTINA = x('Routine companion: watches a routine you define and only warns you. Never changes anything without asking.', 'Acompanhante de rotina: vigia uma rotina que você definir e só avisa. Nunca altera nada sem perguntar.')
const BOTS_COMPLETA: { nome: string; grupo: 0 | 1; faz: Texto }[] = [
  { nome: 'Birch', grupo: 0, faz: ORQUESTRADOR }, { nome: 'Kukui', grupo: 0, faz: ORQUESTRADOR }, { nome: 'Elm', grupo: 0, faz: ORQUESTRADOR },
  { nome: 'Rowan', grupo: 1, faz: ORQUESTRADOR }, { nome: 'Oak', grupo: 1, faz: ORQUESTRADOR }, { nome: 'Sycamore', grupo: 1, faz: ORQUESTRADOR },
  { nome: 'Alakazam', grupo: 1, faz: ROTINA }
]
const REGRAS_COMPLETA: RegraId[] = ['memoria-viva', 'base-atualizada', 'chamar', 'never']

const espec = (e: (typeof ESPECIALISTAS)[number], grupo: string, loc: Locale): EspecialistaSetup => ({ id: e.id, nome: e.nome, grupo, funcao: e.funcao[loc], quando: e.quando[loc], contexto: e.contexto[loc] })

/**
 * Starting point for a preset (without folder, user name or default group, which the person sets).
 * `completa`: two groups, seven bots, the six specialists in each group. `minima`: one group, one orchestrator.
 * `personalizada`: one empty group for the person to fill in.
 */
export function entradaDoPreset(preset: PresetId, loc: Locale): Omit<SetupEntrada, 'base' | 'usuario' | 'grupoPadrao'> {
  const base = { preset, locale: loc }
  if (preset === 'completa') {
    const grupos = GRUPOS_COMPLETA[loc].map((g) => ({ ...g }))
    return {
      ...base, grupos,
      bots: BOTS_COMPLETA.map((b): BotSetup => ({ nome: b.nome, grupo: grupos[b.grupo].id, agente: '', faz: b.faz[loc] })),
      // A specialist is identified by (group, id): each group gets its own copy, with its own persona and memory.
      especialistas: grupos.flatMap((g) => ESPECIALISTAS.map((e) => espec(e, g.id, loc))),
      skills: [{ id: 'memoria-viva', modo: 'atalho' }, { id: 'chamar', modo: 'atalho' }], skillsGlobais: { instalar: true, modo: 'ponteiro' },
      regras: REGRAS_COMPLETA.map((id) => ({ id }))
    }
  }
  if (preset === 'minima') {
    const g = { id: 'geral', nome: loc === 'en' ? 'General' : 'Geral', emoji: '👥' }
    return { ...base, grupos: [g], bots: [{ nome: 'Birch', grupo: g.id, agente: '', faz: ORQUESTRADOR[loc] }], especialistas: [], skills: [{ id: 'memoria-viva', modo: 'atalho' }], skillsGlobais: { instalar: true, modo: 'ponteiro' }, regras: [{ id: 'memoria-viva' }] }
  }
  const g = { id: 'geral', nome: loc === 'en' ? 'General' : 'Geral', emoji: '👥' }
  return { ...base, grupos: [g], bots: [], especialistas: [], skills: [], skillsGlobais: { instalar: true, modo: 'ponteiro' }, regras: [] }
}
