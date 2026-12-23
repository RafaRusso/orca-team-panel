// Default worker settings in one place.
// Panel timing defaults live in panel/padroes.js; localized strings in src/i18n.ts and panel/textos.js.
import type { IdiomaConfig } from './protocol'

/** Reserved side id for bots whose side could not be determined. No configured side may use this id. */
export const SEM_LADO = 'sem'

/** Data folder inside the team base folder (card overrides and portraits). In Orca-only mode, stored next to config. */
export const PASTA_DADOS = '.equipe'
/** Extension for saved portrait files (content may be PNG or WebP; detected from magic bytes). */
export const EXT_RETRATO = '.img'

/** Configuration directory name under home (~) and config filename. Stored outside the plugin folder so it survives updates. */
export const PASTA_CONFIG = '.orca-team-panel'
/** Legacy configuration directory name checked as read fallback when PASTA_CONFIG has no config yet. */
export const PASTA_CONFIG_LEGADA = '.orca-equipe-painel'
export const ARQUIVO_CONFIG = 'equipe.config.json'

/** Example sides offered in the setup assistant (fully customizable). */
export const LADOS_EXEMPLO = [
  { id: 'pessoal', nome: 'Pessoal', emoji: '🏠', pistas: ['PESSOAL'] },
  { id: 'trabalho', nome: 'Trabalho', emoji: '💼', pistas: ['TRABALHO'] }
]
export const LADO_UNICO = { id: 'geral', nome: 'Geral', emoji: '👥', pistas: ['GERAL', 'GENERAL'] }

export const LIMITES = {
  lados: 8, nomeLado: 40, usuario: 40, grupo: 60, caminho: 1024,
  /** Portrait sent by the panel (already resized to 256 px in the browser). */
  fotoBytes: 300_000, fotoLado: 1024
}

export const CONFIG_PADRAO = {
  v: 1 as const,
  /** Language mode: follow Orca IDE locale ('auto') or force 'en' / 'pt-BR'. */
  idioma: 'auto' as IdiomaConfig,
  /** Display name for the user (used in delegation flow and "triggered by"). */
  usuario: 'Você',
  /** Optional team base folder. Empty = Orca-only mode (`orca bot list` + `orca agent list`). */
  baseDir: '',
  lados: [] as { id: string; nome: string; emoji: string; pistas: string[] }[],
  /** Manual bot -> side overrides. */
  bots: {} as Record<string, string>,
  padroes: { grupo: 'Geral', emoji: '👤' },
  /**
   * Storage layout inside the team folder. Default: `<base>/.equipe/painel.json` and `<base>/.equipe/retratos/<id>.img`.
   * Existing folders using a legacy layout can point here without moving files.
   * `imagens`: optional local absolute folder with fallback images (`<id>.png|webp|jpg` and `mascote/<code>.webp`).
   */
  pastas: { dados: PASTA_DADOS, painel: 'painel.json', retratos: 'retratos', extensao: EXT_RETRATO, imagens: '' },
  /** Default role by id when omitted in equipe.md (equipe.md and Edit menu take precedence). */
  funcoes: {} as Record<string, string>,
  /** `pixelAte`: images up to this width (px) render with crisp nearest-neighbor scaling. 0 disables. */
  imagens: { pixelAte: 0 },
  recursos: { diario: true, alarme: true, notificacoes: true },
  assistente: { passo: 0, concluido: false }
}

/** Worker polling intervals and timeouts, in milliseconds. */
export const TEMPOS = {
  /** Minimum interval between `orca bot list` and `orca agent list` calls. */
  leituraOrca: 20_000,
  /** Status bar and notification watcher interval. */
  vigia: 5_000,
  /** How long the worker waits for a board read before answering with the last good one (ms). The panel's own request timeout is longer. */
  quadroPrazo: 20_000,
  /** Timeout for Orca CLI read commands. */
  comandoOrca: 15_000
}
