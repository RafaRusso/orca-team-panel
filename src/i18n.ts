// Centralized worker translations (EN + PT-BR) and IDE locale resolution.
// No dependency on config.ts to avoid import cycles; config.ts calls resolveLocale().
import type { IdiomaConfig, Locale } from './protocol'

export type { IdiomaConfig, Locale }

let ideLocale = ''
let idiomaConfig: IdiomaConfig = 'auto'

/** Accepts a short, safe BCP-47/POSIX locale tag (e.g. 'en-US', 'pt-BR', 'pt_BR.UTF-8') or returns ''. */
export function normalizaTagLocale(tag: unknown): string {
  if (typeof tag !== 'string') return ''
  const limpo = tag.trim().split('.')[0]?.trim() ?? ''
  return /^[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{2,8})*$/.test(limpo) && limpo.length <= 32 ? limpo : ''
}

export function definirIdeLocale(tag: unknown): void {
  ideLocale = normalizaTagLocale(tag)
}

export function ideLocaleAtual(): string {
  return ideLocale
}

export function definirIdiomaConfig(idioma: IdiomaConfig): void {
  idiomaConfig = idioma === 'en' || idioma === 'pt-BR' ? idioma : 'auto'
}

export function localeEfetivo(env: NodeJS.ProcessEnv = process.env): Locale {
  return resolveLocale(idiomaConfig, undefined, env)
}

export function localeDoAmbiente(env: NodeJS.ProcessEnv = process.env): string {
  for (const v of [env.ORCA_LOCALE, env.LC_ALL, env.LC_MESSAGES, env.LANG]) {
    const tag = normalizaTagLocale(v)
    if (tag) return tag
  }
  try {
    return normalizaTagLocale(Intl.DateTimeFormat().resolvedOptions().locale) || 'en'
  } catch {
    return 'en'
  }
}

/** Resolves effective worker locale ('en' | 'pt-BR'). Any non-Portuguese tag falls back to 'en'. */
export function resolveLocale(configIdioma: IdiomaConfig = 'auto', ideTag?: string, env: NodeJS.ProcessEnv = process.env): Locale {
  if (configIdioma === 'en' || configIdioma === 'pt-BR') return configIdioma
  const tag = normalizaTagLocale(ideTag) || ideLocale || localeDoAmbiente(env)
  return /^pt(?:[-_]|$)/i.test(tag) ? 'pt-BR' : 'en'
}

export type Catalogo = {
  // Defaults & labels
  padraoUsuario: string
  padraoGrupo: string
  pastaSugerida: string
  semLado: string
  nenhum: string
  ocultado: string
  colunaExtra: (n: number) => string

  // Assistant & config
  semBase: string
  pastaVazia: string
  pastaSemPermissao: string
  pastaNaoEhPasta: string
  pastaLink: string
  pastaNaoAcessa: string
  ladoIdInvalido: string
  ladoRepetido: string
  ladoNomeVazio: string
  ladosDemais: (max: number) => string
  configNaoGravou: string
  orcaNaoRespondeu: string
  pastaPreparada: string
  baseSumiu: (base: string) => string
  prepararArquivoNoLugar: (nome: string) => string
  arquivoLeiame: string

  // Config reading/writing & path validation
  motivoNaoAbriu: string
  motivoJsonInvalido: string
  motivoJsonObjeto: string
  configIlegivelLer: (motivo: string, alvo: string) => string
  configBaseInvalidaAviso: (motivo: string) => string
  configIlegivelGravar: (motivo: string, copia: string, alvo: string) => string
  caminhoInvalidoOuLongo: string
  caminhoPrefixoDispositivo: string
  caminhoVoltaPasta: string
  caminhoRelativo: (platform: NodeJS.Platform) => string
  caminhoRedeIncompleto: string
  caminhoRaiz: (platform: NodeJS.Platform) => string
  caminhoNomeReservado: (seg: string) => string
  caminhoCharsInvalidos: (seg: string) => string
  caminhoPastaSistema: (platform: NodeJS.Platform) => string
  caminhoPastaUsuario: (platform: NodeJS.Platform) => string

  // Disk errors
  erroDiscoPermissao: (platform: NodeJS.Platform) => string
  erroDiscoNaoExiste: string
  erroDiscoNaoEhPasta: string
  erroDiscoJaExiste: string
  erroDiscoSemEspaco: string
  erroDiscoSomenteLeitura: string
  erroDiscoOcupado: string
  erroDiscoArquivosDemais: string
  erroDiscoLongoDemais: string
  erroDiscoNomeInvalido: (platform: NodeJS.Platform) => string
  erroDiscoGenerico: (codigo?: string) => string

  // Agents & bots
  agentePadrao: string
  agenteNaCasaDe: (nome: string) => string
  agentesFormatoDesconhecido: string
  botsFormatoDesconhecido: string
  perguntasFormatoDesconhecido: string
  perguntasNaoLi: string
  respostaInvalida: (max: number) => string
  respostaSemPergunta: string
  respostaSemChat: (nome: string) => string
  respostaFalhou: string
  respostaIncerta: string
  setupCampoInvalido: (campo: string) => string
  setupBaseInvalida: string
  setupGruposInvalidos: string
  setupBotRepetido: (nome: string) => string
  setupHashMudou: string
  setupRegraInvalida: (id: string) => string
  setupSemBase: string
  setupNaoGravou: string
  setupMantido: string
  setupEspecialistaRepetido: string
  setupBotForaDoPlano: string
  skillOutraOrigem: string
  skillAtualizada: string
  skillGlobalEditada: string
  skillsRegistroIlegivel: string
  manutSkillEditada: (lado: string) => string
  manutIndisponivel: string
  manutSemPermissao: string
  manutNadaADesfazer: string
  setupBotSemGrupo: (bot: string, grupo: string) => string
  setupBotAindaNao: string
  setupSemPermissao: string
  setupMotivo: Record<'sem-pasta' | 'id-diferente' | 'link' | 'nao-utf8' | 'alterada' | 'bloco-alterado' | 'previa-mudou' | 'mudou-durante' | 'sem-bloco' | 'sem-registro' | 'mudou-fora' | 'existe' | 'skill', string>
  quadroAntigo: string
  quadroErro: string
  skillSemPasta: string
  agenteNaoAtivo: string

  // Board / data
  baseNaoAbre: (base: string) => string
  pedidoInvalido: string
  semPastaBase: string

  // Panel overrides (painel.json)
  painelGrandeDemais: string
  painelFormatoDesconhecido: string
  painelErroLeitura: (motivo: string) => string

  // Create specialist (criar.ts)
  criarLadoInvalido: (lados: string) => string
  criarCampoInvalido: (rotulo: string) => string
  rotuloNome: string
  rotuloFuncao: string
  rotuloQuando: string
  rotuloGrupo: string
  rotuloNomeGrupo: string
  rotuloEmoji: string
  criarNomeOuIdInvalido: string
  criarNomeBot: string
  criarNomeReservadoSistema: string
  criarNomeReservado: string
  criarGrupoInvalido: string
  criarEmojiInvalido: string
  criarContextoInvalido: string
  imagemGrandeDemais: string
  imagemFormatoInvalido: string
  imagemInvalidaOuGrande: string
  imagemConteudoInvalido: string
  imagemPngInvalido: string
  imagemDimensoesInvalidas: string
  tabelaNaoReconhecida: string
  marcadorEmojis: string
  cabecalhoTabela: [string, string]
  caminhoComLink: string
  equipeMudouEdicao: string
  gravacaoInterrompida: string
  criarSemBase: string
  criarTravaOcupada: string
  equipePrecisaUtf8: string
  especialistaRepetido: string
  equipeMudouCriacao: string
  arquivoTempAlterado: string
  conflitoInterrupcao: (reserva: string) => string
  naoPublicouEquipe: string
  reservaAlterada: string
  criadoConfiraReserva: (reserva: string) => string
  gravadoConfiraReserva: (reserva: string) => string
  naoFoiPossivelCriar: string
  reversaoIncompleta: string
  gravacoesDesfeitas: string
  criadoPrefixo: string
  verifiqueTrava: string
  memoriaAvisoCabecalho: string

  // Edit specialist / group (editar.ts)
  editarCampoInvalido: (rotulo: string, dica: string) => string
  editarSemTrava: string
  editarOcupado: string
  editarDetalhe: (msg: string) => string
  editarFalhaSalvar: string
  editarJaSalvo: (itens: string) => string
  editarSemBots: string
  editarSoBots: string
  editarBotOutroLado: string
  editarEspecialistaNaoEncontrado: string
  editarBotCampos: string
  editarCamposVazios: string
  editarGrupoInvalido: (dica: string) => string
  editarTrocarOuRemoverFoto: string
  editarFotoCompartilhada: string
  editarSemLinhaQuando: string
  salvoFuncaoGrupo: string
  salvoFuncaoGrupoSoPainel: string
  salvoFoto: string
  editarNomeGrupoInvalido: (dica: string) => string
  editarGrupoPersonaAviso: string

  // equipe.md pure editor (equipemd.ts)
  grupoVale: string
  equipemdNaoEstaNaTabela: string
  equipemdIdDuplicado: (id: string, n: number) => string
  equipemdLinhaNaoReconhecida: string
  equipemdSecaoSemTabela: (grupo: string, existentes: string) => string
  equipemdGrupoNaoEncontrado: (existentes: string) => string
  equipemdGrupoJaExiste: string
  equipemdSecaoJaExiste: string

  // Open chat / workspace (abrir.ts)
  abrirSemEspaco: string
  abrirEspacoDesconhecido: (titulo: string) => string
  abrirPastaComAba: (onde: string, titulo: string) => string
  abrirOutroPc: (pc: string) => string
  abrirChatEncerrado: string
  abrirRegistroAntigo: string
  abrirPastaForaDoOrca: string
  abrirAguardandoPergunta: (onde: string, nome: string) => string
  abrirAguardandoOutro: (onde: string, nome: string) => string
  abrirAbertoAba: (onde: string, nome: string) => string
  abrirTerminou: (onde: string, nome: string) => string

  // Conversation reader (conversa.ts)
  conversaSemRegistroPc: string
  conversaOutroPc: (pc: string) => string
  conversaRegistroAntigo: string
  conversaFormatoDesconhecido: string
  conversaQuemAtivou: string
  conversaOutroAgente: string
  conversaCortado: string
  conversaAgenteInvalido: string
  conversaErroLeitura: string

  // Watcher / status bar / notifications (vigia.ts)
  vigiaEsperaVoce: (nome: string) => string
  vigiaSemRegistroTitulo: (nome: string) => string
  vigiaSemRegistroCorpo: (titulo: string) => string
  vigiaSemPasta: string
  vigiaTrabalhando: (n: number) => string
  vigiaEsperandoResposta: (w: number) => string
  vigiaNinguemTrabalhando: string
  vigiaBarraSemRegistro: (f: number, e: number) => string
  vigiaTooltipSemRegistro: (nomes: string, quem: string) => string
  vigiaBarraEspera: (e: number) => string
  vigiaBarraNome: string
  vigiaBarraComStatus: (quem: string) => string
  vigiaMultiplosAvisos: (n: number) => string
  vigiaLogEntregue: string
  vigiaLogRecusado: string
}

const EN: Catalogo = {
  padraoUsuario: 'You',
  padraoGrupo: 'General',
  pastaSugerida: 'Team',
  semLado: 'No side',
  nenhum: 'none',
  ocultado: '[REDACTED]',
  colunaExtra: (n) => `Column ${n}`,

  semBase: 'No team folder configured. Choose a folder in Configure.',
  pastaVazia: 'Enter the folder path.',
  pastaSemPermissao: 'No write permission for this folder.',
  pastaNaoEhPasta: 'That path exists, but it is not a folder.',
  pastaLink: 'That folder is a symbolic link. Choose a real folder.',
  pastaNaoAcessa: 'Could not access this folder.',
  ladoIdInvalido: 'Invalid side id: use lowercase letters without accents, numbers, and hyphens (up to 40), and do not use "sem".',
  ladoRepetido: 'Two sides have the same identifier.',
  ladoNomeVazio: 'Every side needs a name.',
  ladosDemais: (max) => `At most ${max} sides.`,
  configNaoGravou: 'Could not save the configuration. Check permissions on the configuration folder.',
  orcaNaoRespondeu: 'Could not reach Orca (orca bot list). Open Orca and try again.',
  pastaPreparada: 'Team folder prepared. Existing files were not overwritten.',
  baseSumiu: (base) => `The team folder (${base}) is not responding. Is its disk or sync drive connected? The panel will continue with your Orca bots only.`,
  prepararArquivoNoLugar: (nome) => `"${nome}" exists, but is a file and not a folder. Rename or delete the file and try again.`,
  arquivoLeiame: 'README.md',

  motivoNaoAbriu: 'could not open the file',
  motivoJsonInvalido: 'the file does not contain valid JSON',
  motivoJsonObjeto: 'the file content must be a JSON object (curly braces)',
  configIlegivelLer: (motivo, alvo) => `Could not read the configuration file (${motivo}). Nothing was deleted or overwritten: fix ${alvo} (or delete it) and reopen the panel.`,
  configBaseInvalidaAviso: (motivo) => `The team folder in the configuration is invalid: ${motivo} The panel will continue with your Orca bots only; fix it in Configure.`,
  configIlegivelGravar: (motivo, copia, alvo) => `Could not read the current configuration (${motivo}), so nothing was overwritten. Saved a backup copy at ${copia}. Fix ${alvo} (or delete it) and try again.`,
  caminhoInvalidoOuLongo: 'Invalid or too long path.',
  caminhoPrefixoDispositivo: 'Paths starting with \\\\?\\ or \\\\.\\ are not accepted. Use a standard path such as C:\\Users\\you\\Documents\\Team.',
  caminhoVoltaPasta: 'The path cannot contain ".." (parent folder traversal). Enter the full path.',
  caminhoRelativo: (platform) => platform === 'win32'
    ? 'Use an absolute path, for example C:/Users/you/Documents/Team.'
    : platform === 'darwin'
      ? 'Use an absolute path, for example /Users/you/Documents/Team.'
      : 'Use an absolute path, for example /home/you/Documents/Team.',
  caminhoRedeIncompleto: 'For a network folder use \\\\server\\share\\folder, with a subfolder inside the share.',
  caminhoRaiz: (platform) => platform === 'win32'
    ? 'Choose a subfolder, not a drive root or an entire network share.'
    : 'Choose a subfolder, not the filesystem root or volume root.',
  caminhoNomeReservado: (seg) => `The name "${seg}" is reserved by the system. Choose another.`,
  caminhoCharsInvalidos: (seg) => `The name "${seg}" is invalid (cannot contain : ? * < > | or end with a dot or space).`,
  caminhoPastaSistema: (platform) => platform === 'win32'
    ? 'Choose a folder outside system directories (Windows, Program Files).'
    : platform === 'darwin'
      ? 'Choose a folder outside macOS system directories (/System, /Library, /Applications, /usr, /etc, /var).'
      : 'Choose a folder outside system directories (/etc, /usr, /var, /bin, /proc, /sys).',
  caminhoPastaUsuario: (platform) => platform === 'win32'
    ? 'Choose a subfolder inside your user folder (for example Documents\\Team), not the entire home folder.'
    : 'Choose a subfolder inside your home folder (for example Documents/Team), not the entire home folder.',

  erroDiscoPermissao: (platform) => platform === 'win32'
    ? 'No permission to write to this folder. Choose another folder (for example inside Documents) or adjust its permissions in Properties › Security.'
    : 'No permission to write to this folder. Choose another folder (for example inside your home folder) or adjust its permissions.',
  erroDiscoNaoExiste: 'The folder, or a parent folder, does not exist (or the disk/cloud drive it lives on is disconnected). Check the path.',
  erroDiscoNaoEhPasta: 'One of the segments in the path is a file, not a folder. Choose another path.',
  erroDiscoJaExiste: 'A file already exists with the name of a folder the panel needs to create. Choose another folder or rename the file.',
  erroDiscoSemEspaco: 'No space left on disk. Free up space or choose another folder.',
  erroDiscoSomenteLeitura: 'This folder is read-only. Choose another folder.',
  erroDiscoOcupado: 'The folder is in use by another program. Close it and try again.',
  erroDiscoArquivosDemais: 'Too many open files right now. Wait a moment and try again.',
  erroDiscoLongoDemais: 'The path is too long. Choose a folder closer to the root.',
  erroDiscoNomeInvalido: (platform) => platform === 'win32'
    ? 'The path contains a name not allowed by the system. Avoid : ? * < > | and reserved names like CON.'
    : 'The path contains an invalid name or character. Choose another path.',
  erroDiscoGenerico: (codigo) => `Could not access the folder${codigo ? ` (code ${codigo})` : ''}. Check the path and permissions.`,

  agentePadrao: 'Agent',
  agenteNaCasaDe: (nome) => `Agent in ${nome}'s workspace`,
  agentesFormatoDesconhecido: 'unknown agents list format',
  botsFormatoDesconhecido: 'unknown bots list format',
  perguntasFormatoDesconhecido: 'unknown bot items format',
  perguntasNaoLi: 'Could not read the bots\' pending questions from Orca. Open Orca and try again.',
  respostaInvalida: (max) => `Write a reply of up to ${max} characters, without control characters.`,
  respostaSemPergunta: 'This question is no longer pending. Refresh the panel.',
  respostaSemChat: (nome) => `The chat of ${nome} is not open on this machine, so the reply was not sent.`,
  respostaFalhou: 'Orca did not accept the reply. Nothing was sent. Try again or answer in the chat.',
  skillSemPasta: 'The team folder does not exist yet. Create it first, then install the skill.',
  quadroAntigo: 'Team folder slow or unavailable: showing the last reading.',
  quadroErro: 'The panel could not read the team data. Will retry.',
  setupCampoInvalido: (campo) => `Check "${campo}": use plain text, without quotes, backticks, dollar signs, backslashes or line breaks, and respect the size limit.`,
  setupBaseInvalida: 'This team folder path cannot be used in the bot commands (it has quotes, backticks, dollar signs or backslashes). Choose another folder.',
  setupGruposInvalidos: 'Define 1 to 8 groups, each with a name and an id of lowercase letters, digits and hyphens.',
  setupBotRepetido: (nome) => `Two bots would be named "${nome}". Rename one.`,
  setupHashMudou: 'The plan changed after you reviewed it. Review it again before applying.',
  setupRegraInvalida: (id) => `The text of the rule "${id}" is not valid (up to 2000 characters, no control characters).`,
  setupSemBase: 'Choose a team folder first.',
  setupNaoGravou: 'The team folder could not be prepared. Nothing about the configuration was saved.',
  setupMantido: 'already exists, kept as it is',
  setupEspecialistaRepetido: 'The same specialist appears twice in one group. Each group can have a specialist only once.',
  setupBotForaDoPlano: 'This bot is not in the plan.',
  skillOutraOrigem: 'a skill with this name already exists there and was not installed by Team Panel: left as it is',
  skillAtualizada: 'updated (installed earlier by Team Panel)',
  skillGlobalEditada: `you edited this skill after Team Panel installed it, so it was kept; the new text goes next to it in SKILL.team-panel-novo.md`,
  skillsRegistroIlegivel: 'The record of installed skills (~/.orca-team-panel/skills-globais.json) cannot be read, so nothing was installed or removed. Fix or delete that file and try again.',
  manutSkillEditada: (lado) => `you edited this skill, so it was kept; the new text goes next to it in ${lado}`,
  manutIndisponivel: 'There is no team set up by Configure to update (team folder and kit-instalado.json not found).',
  manutSemPermissao: 'not updated: you did not tick this bot',
  manutNadaADesfazer: 'There is no update to undo.',
  setupBotSemGrupo: (bot, grupo) => `The bot "${bot}" is in the group "${grupo}", which is not in the list of groups. Choose one of the groups for it.`,
  setupBotAindaNao: 'This bot does not exist in Orca yet. Accept its card first.',
  setupSemPermissao: 'Tick the permission box for this bot first.',
  setupMotivo: {
    'sem-pasta': 'The bot folder was not found.',
    'id-diferente': 'The bot folder does not match this bot (different id in bot.json). Nothing was written.',
    link: 'The bot folder or file is a link. Nothing was written.',
    'nao-utf8': 'SOUL.md is not valid UTF-8 text. Nothing was written.',
    alterada: 'This SOUL already has its own sections. Nothing was written: copy the text and paste it by hand.',
    'bloco-alterado': 'The Team Panel block in this SOUL was edited after it was written. Nothing was changed: edit the block by hand.',
    'previa-mudou': 'The SOUL or the rules changed after the preview. Look at the preview again.',
    'mudou-durante': 'The SOUL changed while I was writing; it is untouched. Try again.',
    'sem-bloco': 'There is no Team Panel block to remove.',
    'sem-registro': 'Team Panel did not write this SOUL, so there is nothing to undo.',
    'mudou-fora': 'The SOUL changed outside the block; I will remove only the Team Panel block and keep your changes. Check the preview and confirm.',
    existe: 'already exists, kept as it is',
    skill: 'Unknown skill.'
  },
  respostaIncerta: 'Orca took too long to answer. The reply may or may not have arrived: check the chat before sending again.',
  agenteNaoAtivo: 'This agent is no longer active.',

  baseNaoAbre: (base) => `Could not open ${base}. Does the folder exist and is its disk or sync drive available?`,
  pedidoInvalido: 'Invalid request.',
  semPastaBase: 'No base folder configured.',

  painelGrandeDemais: 'file too large',
  painelFormatoDesconhecido: 'unknown format',
  painelErroLeitura: (motivo) => `Could not read the panel overrides file (painel.json) (${motivo}). Custom names and emojis may not appear right now; nothing will be written until reading succeeds again.`,

  criarLadoInvalido: (lados) => `Invalid side. Configured sides: ${lados}.`,
  criarCampoInvalido: (rotulo) => `${rotulo} is invalid or too long.`,
  rotuloNome: 'Name',
  rotuloFuncao: 'Role',
  rotuloQuando: 'Call when',
  rotuloGrupo: 'Group',
  rotuloNomeGrupo: 'Group name',
  rotuloEmoji: 'Emoji',
  criarNomeOuIdInvalido: 'Invalid name or identifier.',
  criarNomeBot: 'Name reserved by a bot.',
  criarNomeReservadoSistema: 'Reserved system name.',
  criarNomeReservado: 'Reserved name.',
  criarGrupoInvalido: 'Invalid group. Use letters, numbers, space, + & ( ) and hyphen, up to 60 characters.',
  criarEmojiInvalido: 'Invalid emoji.',
  criarContextoInvalido: 'Enter context up to 50000 characters.',
  imagemGrandeDemais: 'Image is too large. Choose a smaller photo (the panel resizes automatically).',
  imagemFormatoInvalido: 'Send PNG or WebP (the panel converts the chosen photo).',
  imagemInvalidaOuGrande: 'Image is invalid or too large.',
  imagemConteudoInvalido: 'Invalid image content.',
  imagemPngInvalido: 'Invalid PNG image.',
  imagemDimensoesInvalidas: 'Invalid image dimensions.',
  tabelaNaoReconhecida: 'Unrecognized team table.',
  marcadorEmojis: '**Title emojis:**',
  cabecalhoTabela: ['Who', 'Call when'],
  caminhoComLink: 'Path containing a symbolic link was rejected.',
  equipeMudouEdicao: 'Team file changed during edit. Try again.',
  gravacaoInterrompida: 'Write interrupted.',
  criarSemBase: 'Choose a team folder in Configure to create specialists.',
  criarTravaOcupada: 'Creation is busy or the team folder is unavailable.',
  equipePrecisaUtf8: 'equipe.md must be valid UTF-8.',
  especialistaRepetido: 'A specialist, memory file, or portrait with that name already exists.',
  equipeMudouCriacao: 'Team file changed during creation. Try again.',
  arquivoTempAlterado: 'Temporary file was modified externally.',
  conflitoInterrupcao: (reserva) => `Conflict or interruption. Check equipe.md and the backup file ${reserva}`,
  naoPublicouEquipe: 'Could not publish equipe.md. Check folder permissions and disk space; the original file was not changed.',
  reservaAlterada: 'Backup file was modified.',
  criadoConfiraReserva: (reserva) => `Created. Check the preserved backup at ${reserva}`,
  gravadoConfiraReserva: (reserva) => `Saved. Check the preserved backup at ${reserva}`,
  naoFoiPossivelCriar: 'Could not create specialist. Check the team folder, permissions, and existing files.',
  reversaoIncompleta: ' Incomplete rollback. Check the modified files.',
  gravacoesDesfeitas: ' Writes rolled back.',
  criadoPrefixo: 'Created.',
  verifiqueTrava: ' Check the .equipe-criar.lock folder.',
  memoriaAvisoCabecalho: '> Only the orchestrator that called this specialist writes here, reading the file first.\n',

  editarCampoInvalido: (rotulo, dica) => `${rotulo} is invalid or too long.${dica ? ' ' + dica : ''}`,
  editarSemTrava: 'Could not lock for editing (team folder unavailable or permission denied). Nothing was changed.',
  editarOcupado: 'Another edit or creation is in progress (.equipe-criar.lock exists). Wait a few seconds and try again; if it persists, check for an interrupted edit in the team folder. Nothing was changed.',
  editarDetalhe: (msg) => ` Detail: ${msg}`,
  editarFalhaSalvar: 'Could not save. Check the team folder and permissions.',
  editarJaSalvo: (itens) => ` Already saved: ${itens}.`,
  editarSemBots: 'Could not read the Orca bot list (orca bot list). Click Refresh and try again; nothing was changed.',
  editarSoBots: 'No team folder configured: only bots can be edited. Choose a folder in Configure.',
  editarBotOutroLado: 'Bot belongs to another side.',
  editarEspecialistaNaoEncontrado: 'Specialist not found.',
  editarBotCampos: 'Bots only accept name, emoji, role, and photo: "Call when" and group do not apply.',
  editarCamposVazios: 'Role, "Call when", and group cannot be empty.',
  editarGrupoInvalido: (dica) => `Invalid group. ${dica}`,
  editarTrocarOuRemoverFoto: 'Choose either to replace or remove the photo, not both.',
  editarFotoCompartilhada: 'This photo is shared with the same specialist in another group (it comes from an older version). Choose a new photo for this group instead, or remove it in the other group.',
  editarSemLinhaQuando: 'This specialist has no row in equipe.md, so "Call when" cannot be edited here. Group and role are saved only in the panel; equipe.md is not modified.',
  salvoFuncaoGrupo: 'role and group',
  salvoFuncaoGrupoSoPainel: 'role and group (panel only, no row in equipe.md)',
  salvoFoto: 'photo',
  editarNomeGrupoInvalido: (dica) => `Invalid group name. ${dica}`,
  editarGrupoPersonaAviso: 'Group renamed in equipe.md, but could not update the "Group:" line in some persona files.',

  grupoVale: 'Group: letters, numbers, space, + & ( ) and hyphen, up to 60 characters.',
  equipemdNaoEstaNaTabela: 'This specialist is not in equipe.md. Only name, emoji, and photo can be edited.',
  equipemdIdDuplicado: (id, n) => `The id "${id}" appears ${n} times in equipe.md. Keep only one row and try again; nothing was changed.`,
  equipemdLinhaNaoReconhecida: 'Unrecognized specialist row.',
  equipemdSecaoSemTabela: (grupo, existentes) => `"${grupo}" is not a group: it is a section in equipe.md without a specialist table. Existing groups: ${existentes}. Use another name for a new group.`,
  equipemdGrupoNaoEncontrado: (existentes) => `Group not found in equipe.md. Existing groups: ${existentes}.`,
  equipemdGrupoJaExiste: 'A group with that name already exists.',
  equipemdSecaoJaExiste: 'A section with that name already exists in equipe.md.',

  abrirSemEspaco: 'Orca no longer lists the workspace for this chat.',
  abrirEspacoDesconhecido: (titulo) => `Orca did not report the workspace for this chat. Look for the tab titled: ${titulo}`,
  abrirPastaComAba: (onde, titulo) => `Opened ${onde}. Orca does not let plugins focus chat tabs directly: look for the tab "${titulo}".`,
  abrirOutroPc: (pc) => `This task ran on host ${pc}. Open the chat there.`,
  abrirChatEncerrado: 'This chat is no longer active in Orca (finished or closed). Check the Log for its result.',
  abrirRegistroAntigo: 'This entry predates chat tracking. Newer entries open with one click.',
  abrirPastaForaDoOrca: 'The workspace folder for this task is no longer in Orca.',
  abrirAguardandoPergunta: (onde, nome) => `Opened ${onde}. ${nome} is waiting for your answer; see Log.`,
  abrirAguardandoOutro: (onde, nome) => `Opened ${onde}. ${nome} is waiting on another agent.`,
  abrirAbertoAba: (onde, nome) => `Opened ${onde}. If another tab appears, switch to ${nome}'s tab.`,
  abrirTerminou: (onde, nome) => `Opened ${onde}. ${nome} has already finished; see Log for the result.`,

  conversaSemRegistroPc: 'No conversation recorded on this machine yet.',
  conversaOutroPc: (pc) => `This conversation is on host ${pc}. Its work log is in the team folder.`,
  conversaRegistroAntigo: 'This entry predates chat tracking.',
  conversaFormatoDesconhecido: 'unknown conversation format',
  conversaQuemAtivou: 'Triggered by',
  conversaOutroAgente: 'Another agent',
  conversaCortado: '\n\n(truncated; open the chat for the rest)',
  conversaAgenteInvalido: 'Invalid agent.',
  conversaErroLeitura: 'Orca could not read this conversation right now. Check the Log or open the chat.',

  vigiaEsperaVoce: (nome) => `${nome} is waiting for you`,
  vigiaSemRegistroTitulo: (nome) => `${nome} has no open log`,
  vigiaSemRegistroCorpo: (titulo) => `${titulo}: working without an open log entry`,
  vigiaSemPasta: 'Team: folder unavailable',
  vigiaTrabalhando: (n) => `${n} working`,
  vigiaEsperandoResposta: (w) => `${w} waiting for reply`,
  vigiaNinguemTrabalhando: 'Nobody working right now',
  vigiaBarraSemRegistro: (f, e) => `Team: ${f} without log${e ? ` · ${e} waiting for you` : ''}`,
  vigiaTooltipSemRegistro: (nomes, quem) => `Without log: ${nomes} · ${quem}`,
  vigiaBarraEspera: (e) => `Team: ${e} waiting for you`,
  vigiaBarraNome: 'Team',
  vigiaBarraComStatus: (quem) => `Team: ${quem}`,
  vigiaMultiplosAvisos: (n) => `Team: ${n} notifications for you`,
  vigiaLogEntregue: 'delivered to system',
  vigiaLogRecusado: 'rejected by Orca; retrying every minute'
}

const PT_BR: Catalogo = {
  padraoUsuario: 'Você',
  padraoGrupo: 'Geral',
  pastaSugerida: 'Equipe',
  semLado: 'Sem lado',
  nenhum: 'nenhum',
  ocultado: '[OCULTADO]',
  colunaExtra: (n) => `Coluna ${n}`,

  semBase: 'Sem pasta de equipe configurada. Escolha uma pasta no assistente de configuração.',
  pastaVazia: 'Digite o caminho da pasta.',
  pastaSemPermissao: 'Sem permissão de escrita nesta pasta.',
  pastaNaoEhPasta: 'O caminho existe, mas não é uma pasta.',
  pastaLink: 'A pasta é um link (atalho). Escolha uma pasta de verdade.',
  pastaNaoAcessa: 'Não consegui acessar esta pasta.',
  ladoIdInvalido: 'Identificador de lado inválido: use letras minúsculas sem acento, números e hífen (até 40), e não use "sem".',
  ladoRepetido: 'Dois lados com o mesmo identificador.',
  ladoNomeVazio: 'Todo lado precisa de um nome.',
  ladosDemais: (max) => `No máximo ${max} lados.`,
  configNaoGravou: 'Não consegui gravar a configuração. Confira as permissões da pasta de configuração.',
  orcaNaoRespondeu: 'Não consegui falar com o Orca (orca bot list). Abra o Orca e tente de novo.',
  pastaPreparada: 'Pasta da equipe preparada. Nada que já existia foi sobrescrito.',
  baseSumiu: (base) => `A pasta da equipe (${base}) não responde. Ela está no disco ou na nuvem que você usa? O painel segue só com os bots do Orca.`,
  prepararArquivoNoLugar: (nome) => `"${nome}" existe, mas é um arquivo e não uma pasta. Renomeie ou apague o arquivo e tente de novo.`,
  arquivoLeiame: 'LEIAME.md',

  motivoNaoAbriu: 'não consegui abrir o arquivo',
  motivoJsonInvalido: 'o conteúdo não é um JSON válido',
  motivoJsonObjeto: 'o conteúdo precisa ser um objeto JSON (entre chaves)',
  configIlegivelLer: (motivo, alvo) => `O arquivo de configuração não pôde ser lido (${motivo}). Nada foi apagado nem será gravado por cima: corrija o arquivo ${alvo} (ou apague-o) e abra o painel de novo.`,
  configBaseInvalidaAviso: (motivo) => `A pasta da equipe escrita na configuração não vale: ${motivo} O painel segue só com os bots do Orca; corrija em Configurar.`,
  configIlegivelGravar: (motivo, copia, alvo) => `A configuração atual não pôde ser lida (${motivo}), então nada foi gravado por cima. Guardei uma cópia em ${copia}. Corrija o arquivo ${alvo} (ou apague-o) e tente de novo.`,
  caminhoInvalidoOuLongo: 'Caminho inválido ou longo demais.',
  caminhoPrefixoDispositivo: 'Caminhos que começam com \\\\?\\ ou \\\\.\\ não são aceitos. Use o caminho normal, como C:\\Users\\você\\Documents\\Equipe.',
  caminhoVoltaPasta: 'O caminho não pode ter ".." (volta de pasta). Escreva o caminho completo.',
  caminhoRelativo: (platform) => platform === 'win32'
    ? 'Use o caminho completo, por exemplo C:/Users/seu-nome/Documents/Equipe.'
    : platform === 'darwin'
      ? 'Use o caminho completo, por exemplo /Users/seu-nome/Documents/Equipe.'
      : 'Use o caminho completo, por exemplo /home/seu-nome/Documents/Equipe.',
  caminhoRedeIncompleto: 'Para uma pasta de rede use \\\\servidor\\compartilhamento\\pasta, com uma pasta dentro do compartilhamento.',
  caminhoRaiz: (platform) => platform === 'win32'
    ? 'Escolha uma subpasta, não a raiz do disco nem o compartilhamento inteiro.'
    : 'Escolha uma subpasta, não a raiz do sistema nem de um volume.',
  caminhoNomeReservado: (seg) => `O nome "${seg}" é reservado pelo sistema. Escolha outro.`,
  caminhoCharsInvalidos: (seg) => `O nome "${seg}" não é aceito (não pode ter : ? * < > | nem terminar em ponto ou espaço).`,
  caminhoPastaSistema: (platform) => platform === 'win32'
    ? 'Escolha uma pasta fora das pastas do sistema (Windows, Program Files).'
    : platform === 'darwin'
      ? 'Escolha uma pasta fora das pastas do sistema (/System, /Library, /Applications, /usr, /etc, /var).'
      : 'Escolha uma pasta fora das pastas do sistema (/etc, /usr, /var, /bin, /proc, /sys).',
  caminhoPastaUsuario: (platform) => platform === 'win32'
    ? 'Escolha uma subpasta da sua pasta de usuário (por exemplo Documentos\\Equipe), não ela inteira.'
    : 'Escolha uma subpasta da sua pasta pessoal (por exemplo Documents/Equipe), não ela inteira.',

  erroDiscoPermissao: (platform) => platform === 'win32'
    ? 'Sem permissão para gravar nesta pasta. Escolha outra pasta (por exemplo dentro de Documentos) ou ajuste as permissões dela em Propriedades › Segurança.'
    : 'Sem permissão para gravar nesta pasta. Escolha outra pasta (por exemplo dentro da sua pasta pessoal) ou ajuste as permissões dela.',
  erroDiscoNaoExiste: 'A pasta, ou uma pasta acima dela, não existe (ou o disco ou a nuvem em que ela fica está desligado). Confira o caminho.',
  erroDiscoNaoEhPasta: 'Um dos nomes do caminho é um arquivo, não uma pasta. Escolha outro caminho.',
  erroDiscoJaExiste: 'Já existe um arquivo com o nome de uma pasta que o painel precisa criar. Escolha outra pasta ou renomeie o arquivo.',
  erroDiscoSemEspaco: 'Sem espaço no disco. Libere espaço ou escolha outra pasta.',
  erroDiscoSomenteLeitura: 'Esta pasta é somente leitura. Escolha outra pasta.',
  erroDiscoOcupado: 'A pasta está em uso por outro programa. Feche-o e tente de novo.',
  erroDiscoArquivosDemais: 'Arquivos demais abertos agora. Espere um instante e tente de novo.',
  erroDiscoLongoDemais: 'O caminho é longo demais. Escolha uma pasta mais perto da raiz.',
  erroDiscoNomeInvalido: (platform) => platform === 'win32'
    ? 'O caminho tem um nome não aceito pelo sistema. Evite : ? * < > | e nomes reservados como CON.'
    : 'O caminho tem um nome ou caractere inválido. Escolha outro caminho.',
  erroDiscoGenerico: (codigo) => `Não consegui acessar a pasta${codigo ? ` (código ${codigo})` : ''}. Confira o caminho e as permissões.`,

  agentePadrao: 'Agente',
  agenteNaCasaDe: (nome) => `Agente na casa do ${nome}`,
  agentesFormatoDesconhecido: 'lista de agentes em formato desconhecido',
  botsFormatoDesconhecido: 'lista de bots em formato desconhecido',
  perguntasFormatoDesconhecido: 'itens do bot em formato desconhecido',
  perguntasNaoLi: 'Não consegui ler as perguntas pendentes dos bots no Orca. Abra o Orca e tente de novo.',
  respostaInvalida: (max) => `Escreva uma resposta de até ${max} caracteres, sem caracteres de controle.`,
  respostaSemPergunta: 'Esta pergunta não está mais pendente. Atualize o painel.',
  respostaSemChat: (nome) => `O chat de ${nome} não está aberto neste computador; a resposta não foi enviada.`,
  respostaFalhou: 'O Orca não aceitou a resposta. Nada foi enviado. Tente de novo ou responda no chat.',
  skillSemPasta: 'A pasta da equipe ainda não existe. Crie a pasta primeiro e depois instale a skill.',
  quadroAntigo: 'Pasta de equipe lenta ou indisponível: mostrando a última leitura.',
  quadroErro: 'O painel não conseguiu ler os dados da equipe. Vou tentar de novo.',
  setupCampoInvalido: (campo) => `Confira "${campo}": use texto simples, sem aspas, crases, cifrão, barra invertida nem quebra de linha, e respeite o limite de tamanho.`,
  setupBaseInvalida: 'O caminho desta pasta da equipe não pode entrar nos comandos dos bots (tem aspas, crase, cifrão ou barra invertida). Escolha outra pasta.',
  setupGruposInvalidos: 'Defina de 1 a 8 grupos, cada um com nome e um id de letras minúsculas, números e hífens.',
  setupBotRepetido: (nome) => `Dois bots teriam o nome "${nome}". Renomeie um deles.`,
  setupHashMudou: 'O plano mudou depois da sua revisão. Revise de novo antes de aplicar.',
  setupRegraInvalida: (id) => `O texto da regra "${id}" não é válido (até 2000 caracteres, sem caracteres de controle).`,
  setupSemBase: 'Escolha primeiro a pasta da equipe.',
  setupNaoGravou: 'Não consegui preparar a pasta da equipe. Nada da configuração foi gravado.',
  setupMantido: 'já existe, mantido como está',
  setupEspecialistaRepetido: 'O mesmo especialista aparece duas vezes num grupo. Cada grupo pode ter um especialista só uma vez.',
  setupBotForaDoPlano: 'Este bot não está no plano.',
  skillOutraOrigem: 'já existe ali uma skill com este nome que não foi instalada pelo Team Panel: ficou como está',
  skillAtualizada: 'atualizada (instalada antes pelo Team Panel)',
  skillGlobalEditada: `você editou esta skill depois que o Team Panel a instalou, então ela ficou como está; o texto novo vai ao lado, em SKILL.team-panel-novo.md`,
  skillsRegistroIlegivel: 'O registro de skills instaladas (~/.orca-team-panel/skills-globais.json) não pôde ser lido, então nada foi instalado nem removido. Corrija ou apague esse arquivo e tente de novo.',
  manutSkillEditada: (lado) => `você editou esta skill, então ela ficou como está; o texto novo vai ao lado, em ${lado}`,
  manutIndisponivel: 'Não há equipe montada pelo Configurar para atualizar (pasta da equipe e kit-instalado.json não encontrados).',
  manutSemPermissao: 'não atualizada: você não marcou este bot',
  manutNadaADesfazer: 'Não há atualização para desfazer.',
  setupBotSemGrupo: (bot, grupo) => `O bot "${bot}" está no grupo "${grupo}", que não está na lista de grupos. Escolha um dos grupos para ele.`,
  setupBotAindaNao: 'Este bot ainda não existe no Orca. Aceite o cartão dele primeiro.',
  setupSemPermissao: 'Marque primeiro a caixa de permissão deste bot.',
  setupMotivo: {
    'sem-pasta': 'Não achei a pasta do bot.',
    'id-diferente': 'A pasta do bot não confere com este bot (id diferente no bot.json). Nada foi gravado.',
    link: 'A pasta ou o arquivo do bot é um link. Nada foi gravado.',
    'nao-utf8': 'O SOUL.md não é texto UTF-8 válido. Nada foi gravado.',
    alterada: 'Esta SOUL já tem seções próprias. Nada foi gravado: copie o texto e cole à mão.',
    'bloco-alterado': 'O bloco do Team Panel nesta SOUL foi editado depois de gravado. Nada foi alterado: ajuste o bloco à mão.',
    'previa-mudou': 'A SOUL ou as regras mudaram depois da prévia. Veja a prévia de novo.',
    'mudou-durante': 'A SOUL mudou enquanto eu gravava; ela ficou intacta. Tente de novo.',
    'sem-bloco': 'Não há bloco do Team Panel para remover.',
    'sem-registro': 'O Team Panel não gravou esta SOUL, então não há o que desfazer.',
    'mudou-fora': 'A SOUL mudou fora do bloco; vou remover só o bloco do Team Panel e manter o que você mudou. Confira a prévia e confirme.',
    existe: 'já existe, mantido como está',
    skill: 'Skill desconhecida.'
  },
  respostaIncerta: 'O Orca demorou a responder. A resposta pode ou não ter chegado: confira o chat antes de enviar de novo.',
  agenteNaoAtivo: 'Este agente não está mais ativo.',

  baseNaoAbre: (base) => `Não consegui abrir ${base}. A pasta existe e está acessível (disco ou nuvem ligados)?`,
  pedidoInvalido: 'Pedido inválido.',
  semPastaBase: 'Sem pasta base configurada.',

  painelGrandeDemais: 'arquivo grande demais',
  painelFormatoDesconhecido: 'formato desconhecido',
  painelErroLeitura: (motivo) => `Não consegui ler o arquivo de ajustes do painel (painel.json) (${motivo}). Nomes e emojis editados podem não aparecer agora; nada será gravado nele até a leitura voltar.`,

  criarLadoInvalido: (lados) => `Lado inválido. Lados configurados: ${lados}.`,
  criarCampoInvalido: (rotulo) => `${rotulo} inválido ou longo demais.`,
  rotuloNome: 'Nome',
  rotuloFuncao: 'Função',
  rotuloQuando: 'Chame quando',
  rotuloGrupo: 'Grupo',
  rotuloNomeGrupo: 'Nome do grupo',
  rotuloEmoji: 'Emoji',
  criarNomeOuIdInvalido: 'Nome ou identificador inválido.',
  criarNomeBot: 'Nome reservado a um bot.',
  criarNomeReservadoSistema: 'Nome reservado pelo sistema.',
  criarNomeReservado: 'Nome reservado.',
  criarGrupoInvalido: 'Grupo inválido. Use letras, números, espaço, + & ( ) e hífen, até 60 caracteres.',
  criarEmojiInvalido: 'Emoji inválido.',
  criarContextoInvalido: 'Preencha o contexto em até 50000 caracteres.',
  imagemGrandeDemais: 'Imagem grande demais. Use uma foto menor (o painel reduz sozinho).',
  imagemFormatoInvalido: 'Envie PNG ou WebP (o painel converte a foto escolhida).',
  imagemInvalidaOuGrande: 'Imagem inválida ou grande demais.',
  imagemConteudoInvalido: 'Conteúdo da imagem inválido.',
  imagemPngInvalido: 'Imagem PNG inválida.',
  imagemDimensoesInvalidas: 'Imagem com dimensões inválidas.',
  tabelaNaoReconhecida: 'Tabela de equipe não reconhecida.',
  marcadorEmojis: '**Emojis dos títulos:**',
  cabecalhoTabela: ['Quem', 'Chame quando'],
  caminhoComLink: 'Caminho com link recusado.',
  equipeMudouEdicao: 'Equipe mudou durante a edição. Tente novamente.',
  gravacaoInterrompida: 'Gravação interrompida.',
  criarSemBase: 'Escolha uma pasta de equipe no assistente de configuração para criar especialistas.',
  criarTravaOcupada: 'Criação ocupada ou pasta da equipe indisponível.',
  equipePrecisaUtf8: 'Equipe precisa estar em UTF-8.',
  especialistaRepetido: 'Já existe especialista, memória ou retrato com esse nome.',
  equipeMudouCriacao: 'Equipe mudou durante a criação. Tente novamente.',
  arquivoTempAlterado: 'Arquivo temporário alterado.',
  conflitoInterrupcao: (reserva) => `Conflito ou interrupção. Confira equipe.md e a reserva ${reserva}`,
  naoPublicouEquipe: 'Não foi possível publicar equipe.md. Confira as permissões e o espaço na pasta da equipe; o arquivo original não foi alterado.',
  reservaAlterada: 'Reserva alterada.',
  criadoConfiraReserva: (reserva) => `Criado. Confira a versão preservada em ${reserva}`,
  gravadoConfiraReserva: (reserva) => `Gravado. Confira a versão preservada em ${reserva}`,
  naoFoiPossivelCriar: 'Não foi possível criar. Confira a pasta da equipe, permissões e arquivos existentes.',
  reversaoIncompleta: ' Reversão incompleta. Confira os arquivos alterados.',
  gravacoesDesfeitas: ' Gravações desfeitas.',
  criadoPrefixo: 'Criado.',
  verifiqueTrava: ' Verifique a trava .equipe-criar.lock.',
  memoriaAvisoCabecalho: '> Só o orquestrador que chamou o especialista grava aqui, relendo o arquivo antes.\n',

  editarCampoInvalido: (rotulo, dica) => `${rotulo} inválido ou longo demais.${dica ? ' ' + dica : ''}`,
  editarSemTrava: 'Não consegui reservar a edição (pasta da equipe indisponível ou sem permissão). Nada foi alterado.',
  editarOcupado: 'Outra edição ou criação está em andamento (existe a pasta .equipe-criar.lock). Espere alguns segundos e tente de novo; se continuar, confira se ficou uma edição interrompida na pasta da equipe. Nada foi alterado.',
  editarDetalhe: (msg) => ` Detalhe: ${msg}`,
  editarFalhaSalvar: 'Não foi possível salvar. Confira a pasta da equipe e as permissões.',
  editarJaSalvo: (itens) => ` Já salvo: ${itens}.`,
  editarSemBots: 'Não consegui ler a lista de bots do Orca (orca bot list). Use Atualizar e tente de novo; nada foi alterado.',
  editarSoBots: 'Sem pasta de equipe configurada: só dá para editar bots. Escolha uma pasta no assistente de configuração.',
  editarBotOutroLado: 'Bot de outro lado.',
  editarEspecialistaNaoEncontrado: 'Especialista não encontrado.',
  editarBotCampos: 'Bot só aceita nome, emoji, função e foto: Chame quando e grupo não se aplicam.',
  editarCamposVazios: 'Função, "chame quando" e grupo não podem ficar vazios.',
  editarGrupoInvalido: (dica) => `Grupo inválido. ${dica}`,
  editarTrocarOuRemoverFoto: 'Escolha trocar ou remover a foto, não os dois.',
  editarFotoCompartilhada: 'Esta foto é compartilhada com o mesmo especialista em outro grupo (vem de uma versão anterior). Escolha uma foto nova para este grupo, ou remova no outro grupo.',
  editarSemLinhaQuando: 'Este especialista não tem linha na tabela do equipe.md, então "Chame quando" não pode ser editado aqui. Grupo e função ficam só no painel; o equipe.md não é alterado.',
  salvoFuncaoGrupo: 'função e grupo',
  salvoFuncaoGrupoSoPainel: 'função e grupo (só no painel, sem linha no equipe.md)',
  salvoFoto: 'foto',
  editarNomeGrupoInvalido: (dica) => `Nome de grupo inválido. ${dica}`,
  editarGrupoPersonaAviso: 'Grupo renomeado no equipe.md, mas não consegui atualizar a linha "Grupo:" de algumas personas.',

  grupoVale: 'Grupo: letras, números, espaço, + & ( ) e hífen, até 60 caracteres.',
  equipemdNaoEstaNaTabela: 'Este especialista não está no equipe.md. Só nome, emoji e foto podem ser editados.',
  equipemdIdDuplicado: (id, n) => `O id "${id}" aparece ${n} vezes no equipe.md. Deixe uma linha só e tente de novo; nada foi alterado.`,
  equipemdLinhaNaoReconhecida: 'Linha do especialista não reconhecida.',
  equipemdSecaoSemTabela: (grupo, existentes) => `"${grupo}" não é um grupo: é uma seção do equipe.md sem tabela de especialistas. Grupos que existem: ${existentes}. Para um grupo novo, use outro nome.`,
  equipemdGrupoNaoEncontrado: (existentes) => `Grupo não encontrado no equipe.md. Grupos que existem: ${existentes}.`,
  equipemdGrupoJaExiste: 'Já existe um grupo com esse nome.',
  equipemdSecaoJaExiste: 'Já existe uma seção com esse nome no equipe.md.',

  abrirSemEspaco: 'O Orca não mostra mais o espaço deste chat.',
  abrirEspacoDesconhecido: (titulo) => `O Orca não informou o espaço deste chat. Procure a aba pelo título: ${titulo}`,
  abrirPastaComAba: (onde, titulo) => `Abri ${onde}. O Orca não deixa o plugin abrir a aba do chat: procure a aba "${titulo}".`,
  abrirOutroPc: (pc) => `Este trabalho está no PC ${pc}. Abra o chat por lá.`,
  abrirChatEncerrado: 'Este chat não está mais ativo no Orca (terminou ou foi fechado). O resultado está em Registro.',
  abrirRegistroAntigo: 'Este registro é de antes de o painel guardar o chat. Os próximos abrem com um clique.',
  abrirPastaForaDoOrca: 'A pasta deste trabalho não está mais no Orca.',
  abrirAguardandoPergunta: (onde, nome) => `Abri ${onde}. ${nome} espera uma resposta sua; veja em Registro`,
  abrirAguardandoOutro: (onde, nome) => `Abri ${onde}. ${nome} está aguardando outro agente`,
  abrirAbertoAba: (onde, nome) => `Abri ${onde}. Se cair em outra aba, escolha a de ${nome}.`,
  abrirTerminou: (onde, nome) => `Abri ${onde}. ${nome} já terminou; o resultado está em Registro.`,

  conversaSemRegistroPc: 'Ainda não há conversa registrada neste PC.',
  conversaOutroPc: (pc) => `Esta conversa está no PC ${pc}. O registro dela está na pasta da equipe.`,
  conversaRegistroAntigo: 'Este registro é de antes de o painel guardar o chat.',
  conversaFormatoDesconhecido: 'conversa em formato desconhecido',
  conversaQuemAtivou: 'Quem ativou',
  conversaOutroAgente: 'Outro agente',
  conversaCortado: '\n\n(cortado; o resto está no chat)',
  conversaAgenteInvalido: 'Agente inválido.',
  conversaErroLeitura: 'O Orca não conseguiu ler esta conversa agora. Veja o registro ou vá para o chat.',

  vigiaEsperaVoce: (nome) => `${nome} espera você`,
  vigiaSemRegistroTitulo: (nome) => `${nome} está sem registro`,
  vigiaSemRegistroCorpo: (titulo) => `${titulo}: trabalhando sem entrada aberta no diário`,
  vigiaSemPasta: 'Equipe: sem pasta',
  vigiaTrabalhando: (n) => `${n} trabalhando`,
  vigiaEsperandoResposta: (w) => `${w} esperando resposta`,
  vigiaNinguemTrabalhando: 'Ninguém trabalhando agora',
  vigiaBarraSemRegistro: (f, e) => `Equipe: ${f} sem registro${e ? ` · ${e} ${e === 1 ? 'espera' : 'esperam'} você` : ''}`,
  vigiaTooltipSemRegistro: (nomes, quem) => `Sem registro: ${nomes} · ${quem}`,
  vigiaBarraEspera: (e) => `Equipe: ${e} ${e === 1 ? 'espera' : 'esperam'} você`,
  vigiaBarraNome: 'Equipe',
  vigiaBarraComStatus: (quem) => `Equipe: ${quem}`,
  vigiaMultiplosAvisos: (n) => `Equipe: ${n} avisos para você`,
  vigiaLogEntregue: 'entregue ao sistema',
  vigiaLogRecusado: 'recusado pelo Orca; tento de novo a cada minuto'
}

const DIC: Record<Locale, Catalogo> = { en: EN, 'pt-BR': PT_BR }

export const t = (locale: Locale): Catalogo => DIC[locale]

/** Template for a new side's equipe.md. Never overwrites an existing file. */
export function modeloEquipe(nomeDoLado: string, grupo: string, locale: Locale): string {
  if (locale === 'en') {
    return `# Team · ${nomeDoLado}

Guide for choosing specialists: who to call and when.

**Title emojis:**

## ${grupo}

| Who | Call when |
|---|---|
`
  }
  return `# Equipe · ${nomeDoLado}

Guia para escolher especialistas: quem chamar e quando.

**Emojis dos títulos:**

## ${grupo}

| Quem | Chame quando |
|---|---|
`
}

export function modeloLeiame(nomeDoLado: string, locale: Locale): string {
  if (locale === 'en') {
    return `Folder for the "${nomeDoLado}" side in Team Panel.

- equipe.md: specialist directory (read and edited by the panel).
- personas/: one persona file per specialist.
- memoria/: durable notes per specialist.
- diario/<id>/: work history logs per bot or specialist (optional).
`
  }
  return `Pasta do lado "${nomeDoLado}" no Team Panel.

- equipe.md: guia dos especialistas (o painel lê e edita as tabelas).
- personas/: uma persona por especialista.
- memoria/: o que vale guardar de cada especialista.
- diario/<id>/: histórico de trabalho de cada bot ou especialista (opcional).
`
}
