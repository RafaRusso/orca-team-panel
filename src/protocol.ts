// Contract between the panel (panel/equipe.js) and the worker (src/worker.ts).
export type Locale = 'en' | 'pt-BR'
export type IdiomaConfig = 'auto' | Locale

export type Trabalho = {
  arquivo: string; titulo: string; situacao: string; aberto: boolean; parado: boolean; mexido: number
  chamadoPor: string; pergunta: string; chat: string; pasta: string
  agente: string; projeto: string; pc: string; inicio: string
}
/** Send only when clicking Create. Never log context or image payloads.
 * nome (40) Latin letters, digits, spaces, or single hyphens. Omit id to derive it.
 * funcao (100), contexto (50000, multiline) required. Single-line fields reject
 * HTML, pipes, control chars, backslashes, brackets, asterisks, and backticks.
 * quando (400) defaults to funcao, grupo (60) defaults to config default or new name,
 * emoji (32) defaults to config default. imagem: base64 PNG/WebP Data URL up to 300000 bytes
 * (resized in browser before sending); worker validates and stores without conversion.
 */
export type Novo = { lado: string; nome: string; id?: string; funcao: string; contexto: string; quando?: string; grupo?: string; emoji?: string; imagem?: string | null }
/** Live status reported by Orca: working, or paused waiting for a human (blocked, waiting, permission). */
export type Vivo = 'trabalhando' | 'esperando'
/** Panel edit payload. Send only changed fields; empty string clears display overrides. Id never changes. */
export type Edicao = { lado: string; id: string; nome?: string; emoji?: string | null; funcao?: string; quando?: string; grupo?: string; imagem?: string | null; removerImagem?: boolean }
export type Sessao = { vivo: Vivo; vivoSessao: string; vivoTitulo: string; vivoAgente: string }
export type Membro = { sessoes?: Sessao[]; vivoSessao?: string; semLinha?: boolean; vivoTitulo?: string; vivoAgente?: string; quando?: string; agenteBot?: string; mascote?: string; avatarChave?: string; vivo?: Vivo; grupo?: string; funcao?: string; emoji?: string; id: string; nome: string; lado: string; bot: boolean; total: number; ativos: Trabalho[]; fluxo: Trabalho[]; chats: { pc?: string; chat: string; aberto: boolean; mexido: number }[]; ultimo: Trabalho | null }
/** Groups from each side's equipe.md in file order, including empty ones. */
export type Grupos = Record<string, string[]>
export type LadoInfo = { id: string; nome: string; emoji: string }
export type Quadro = { lendo?: boolean; locale?: Locale; imagemPixelAte?: number; lados?: LadoInfo[]; usuario?: string; soOrca?: boolean; aviso?: string; grupos?: Grupos; ok: boolean; erro?: string; pc: string; membros: Membro[]; semRegistro?: SemRegistro[]; conferido?: boolean; incompleto?: boolean }
/** Live Orca agent working without an open work log entry. */
export type SemRegistro = { id: string; nome: string; persona: string | null; bot: boolean; avisa: boolean; agente: string; titulo: string; espaco: string; desde: number }
export type Fala = { tipo: 'pedido'; de: string; texto: string } | { tipo: 'agente'; texto: string } | { tipo: 'acoes'; n: number }
export type Conversa = { falas: Fala[]; trabalhando: boolean; motivo?: string }
export type Abertura = { aberto: 'chat' | 'pasta' | null; motivo?: string }

/** Setup and configuration state. `localeEfetivo` is the resolved active locale ('en' | 'pt-BR'). */
export type EstadoGeral = {
  configurado: boolean; passo: number; soOrca: boolean; baseOk: boolean; localeEfetivo: Locale; aviso?: string
  config: {
    idioma: IdiomaConfig
    usuario: string; baseDir: string
    lados: { id: string; nome: string; emoji: string; pistas: string[] }[]
    bots: Record<string, string>
    padroes: { grupo: string; emoji: string }
    recursos: { diario: boolean; alarme: boolean; notificacoes: boolean }
    pastas: { dados: string; painel: string; retratos: string; extensao: string; imagens: string }
    funcoes: Record<string, string>
    imagens: { pixelAte: number }
  }
  sugestao: string
}
export type PastaValidada = { ok: boolean; estado: 'nova' | 'existente' | 'invalida'; motivo?: string; temEquipe?: boolean; ladosEncontrados?: string[]; layout?: { dados: string; painel: string; retratos: string; extensao: string } }
export type BotInfo = { id: string; nome: string; agente: string; funcao: string; lado: string }

// ---- Team setup (Configure, 1.2.0) ----
export type PresetId = 'completa' | 'minima' | 'personalizada'
export type RegraId = 'memoria-viva' | 'base-atualizada' | 'chamar' | 'never' | 'limites-grupo'
export type SkillId = 'memoria-viva' | 'chamar'
export type GrupoSetup = { id: string; nome: string; emoji: string }
/** A bot to offer. `agente` empty = the first installed agent. `existe` is filled by the worker from `orca bot list`. */
export type BotSetup = { nome: string; grupo: string; agente: string; faz: string }
export type EspecialistaSetup = { id: string; nome: string; grupo: string; funcao: string; quando: string; contexto: string }
export type SetupEntrada = {
  preset: PresetId; locale: Locale; base: string; usuario: string; grupoPadrao: string
  grupos: GrupoSetup[]; bots: BotSetup[]; especialistas: EspecialistaSetup[]
  skills: { id: SkillId; modo: 'atalho' | 'copia' }[]
  /** Install the skills in the agents' global skill folders (~/.agents/skills and the agents found). Pointer by default. */
  skillsGlobais?: { instalar: boolean; modo: 'ponteiro' | 'completa' }
  regras: { id: RegraId; texto?: string }[]
}
export type OperacaoPlano = { alvo: string; tipo: 'pasta' | 'arquivo' | 'especialista'; estado: 'novo' | 'mantido' }
export type Oferta = { bot: string; grupo: string; comando: string; existe: boolean }
export type RegraPrevia = { id: RegraId; titulo: string; texto: string; exige: string }
export type Plano = {
  hash: string; operacoes: OperacaoPlano[]; ofertas: Oferta[]; regras: RegraPrevia[]
  soul: { bot: string; grupo: string; texto: string }[]; problemas: string[]
  skillsGlobais: { agente: string; skill: SkillId; alvo: string; estado: 'novo' | 'atualizar' | 'igual' | 'editada' | 'pular'; motivo?: string }[]
  /** Agents' skill folders found (shown in the review even when the person turns the global install off). */
  destinosSkills: string[]
}
export type ItemResultado = { alvo: string; estado: 'criado' | 'igual' | 'mantido' | 'bloqueado' | 'erro'; motivo?: string }
export type CatalogoEspecialista = { id: string; nome: string; funcao: string; quando: string; contexto: string }
export type EstadoBotSetup = { nome: string; grupo: string; etapa: 'pendente' | 'aceito'; id: string; agente: string; lado: 'ok' | 'pendente'; pasta: 'ok' | 'ausente' | 'id-diferente' | 'desconhecida' }

/** A choice offered by the bot with its question. */
export type Opcao = { rotulo: string; detalhe: string; recomendada: boolean }
/** One question of a pending item; `opcoes` may be empty (free text only). */
export type Questao = { pergunta: string; opcoes: Opcao[]; multi: boolean }
/** An open "Needs you" item of an Orca bot. `temChat` is true when its chat can receive a reply from this panel. */
export type PerguntaBot = { botId: string; botNome: string; item: string; numero: number; titulo: string; questoes: Questao[]; temChat: boolean; desde: number }

declare module 'orca' {
  interface PluginRequests {
    'equipe.setup.preset': { input: { preset: PresetId; locale?: string }; output: { ok: boolean; erro?: string; entrada?: SetupEntrada; catalogo: CatalogoEspecialista[]; agentes: string[]; destinosSkills: string[] } }
    'equipe.setup.plano': { input: { entrada: SetupEntrada }; output: { ok: boolean; erro?: string; plano?: Plano } }
    'equipe.setup.aplicar': { input: { entrada: SetupEntrada; hashPlano: string }; output: { ok: boolean; erro?: string; resultado: ItemResultado[] } }
    'equipe.setup.bots': { input: { bots: { nome: string; grupo: string }[]; forcar?: boolean }; output: { ok: boolean; erro?: string; bots: EstadoBotSetup[] } }
    'equipe.setup.previa': { input: { entrada: SetupEntrada; bot: string }; output: { ok: boolean; erro?: string; estado?: 'novo' | 'igual' | 'bloqueado'; motivo?: string; antes?: string; depois?: string; hash?: string; bloco?: string } }
    'equipe.setup.completar': { input: { entrada: SetupEntrada; bot: string; hashPrevia: string; permitido: boolean }; output: { ok: boolean; erro?: string; resultado: ItemResultado[] } }
    'equipe.setup.regras': { input: { entrada: SetupEntrada }; output: { ok: boolean; erro?: string; regras: RegraPrevia[] } }
    'equipe.manutencao.estado': { output: { ok: boolean; disponivel: boolean; novo: boolean } }
    'equipe.manutencao.plano': { output: { ok: boolean; erro?: string; hash: string; itens: { tipo: 'skill' | 'skill-global' | 'soul'; alvo: string; estado: 'novo' | 'atualizar' | 'igual' | 'editada' | 'pular' | 'bloqueado'; motivo?: string; bot?: string; previa?: string; textoNovo?: string; hash?: string }[] } }
    'equipe.manutencao.aplicar': { input: { hash: string; souls: string[] }; output: { ok: boolean; erro?: string; resultado: ItemResultado[] } }
    'equipe.manutencao.desfazer': { output: { ok: boolean; erro?: string; restaurados: number; mantidos: number } }
    'equipe.skills.previaRemover': { output: { ok: boolean; erro?: string; remover: string[]; manter: string[] } }
    'equipe.setup.desfazerSkills': { output: { ok: boolean; erro?: string; removidos: number; mantidos: number } }
    'equipe.setup.desfazer': { input: { bot: string; hashPrevia?: string }; output: { ok: boolean; erro?: string; restaurado: boolean; previa?: { depois: string; hash: string } } }
    'equipe.bot.lado': { input: { id: string; lado: string }; output: { ok: boolean; erro?: string } }
    'equipe.skill.instalar': { input: { caminho: string }; output: { ok: boolean; erro?: string; caminho?: string; jaExistia?: boolean } }
    'equipe.perguntas': { input: { forcar?: boolean } | undefined; output: { ok: boolean; erro?: string; perguntas: PerguntaBot[] } }
    'equipe.responder': { input: { botId: string; item: string; texto: string }; output: { ok: boolean; erro?: string; sumiu?: boolean } }
    'equipe.quadro': { output: Quadro }
    'equipe.historico': { input: { lado: string; id: string }; output: { trabalhos: Trabalho[] } }
    'equipe.entrada': { input: { lado: string; id: string; arquivo: string }; output: { texto: string } }
    'equipe.abrir': { input: { lado: string; id: string; arquivo?: string; sessao?: string }; output: Abertura }
    'equipe.abrirAgente': { input: { id: string }; output: Abertura }
    'equipe.conversa': { input: { lado?: string; id?: string; arquivo?: string; agente?: string }; output: Conversa }
    'equipe.criar': { input: Novo; output: { ok: boolean; id?: string; erro?: string } }
    'equipe.foto': { input: { id: string; lado?: string }; output: { dados: string | null; grande?: { tipo: string; bytes: number; pedacos: number } } }
    'equipe.foto.parte': { input: { id: string; i: number; lado?: string }; output: { b64: string; bytes: number } }
    'equipe.atualizar': { output: Quadro }
    'equipe.editar': { input: Edicao; output: { ok: boolean; erro?: string } }
    'equipe.grupo': { input: { lado: string; de?: string; para: string }; output: { ok: boolean; erro?: string } }
    'equipe.estado': { output: EstadoGeral }
    'equipe.idioma': { input: { locale: string }; output: { locale: Locale } }
    'equipe.config.gravar': { input: { config: unknown }; output: { ok: boolean; erro?: string; estado?: EstadoGeral } }
    'equipe.pasta.validar': { input: { caminho: string }; output: PastaValidada }
    'equipe.pasta.preparar': { input: { caminho?: string; lados?: { id: string; nome: string }[] }; output: { ok: boolean; erro?: string; criados?: string[] } }
    'equipe.bots.listar': { output: { ok: boolean; erro?: string; bots: BotInfo[] } }
    'equipe.agentes.testar': { output: { ok: boolean; erro?: string; total: number; trabalhando: number; esperando: number } }
  }
}
