// Panel configuration: stored OUTSIDE the plugin folder (~/.orca-team-panel/equipe.config.json) so it survives updates.
// Falls back to reading ~/.orca-equipe-painel/equipe.config.json when present for existing local setups.
// DO NOT MODIFY without tests: validation below keeps untrusted ids and paths off the filesystem.
import { copyFile, mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join, posix, win32 } from 'node:path'
import { traduzErroDeDisco } from './erros'
import { definirIdiomaConfig, localeEfetivo, resolveLocale, t, type IdiomaConfig, type Locale } from './i18n'
import { ARQUIVO_CONFIG, CONFIG_PADRAO, LADO_UNICO, LIMITES, PASTA_CONFIG, PASTA_CONFIG_LEGADA, SEM_LADO } from './padroes'

export type LadoCfg = { id: string; nome: string; emoji: string; pistas: string[] }
export type Config = {
  v: 1; idioma: IdiomaConfig; usuario: string; baseDir: string; lados: LadoCfg[]; bots: Record<string, string>
  padroes: { grupo: string; emoji: string }
  recursos: { diario: boolean; alarme: boolean; notificacoes: boolean }
  assistente: { passo: number; concluido: boolean }
  pastas: { dados: string; painel: string; retratos: string; extensao: string; imagens: string }
  funcoes: Record<string, string>
  imagens: { pixelAte: number }
}

const ID = /^[a-z0-9-]{1,40}$/
const CONTROLE = /[\p{Cc}\u2028\u2029<>|\\*"`]/u

/** Configuration folder. TEAM_PANEL_CONFIG_DIR / EQUIPE_CONFIG_DIR override it for isolated tests. */
export const pastaDeConfig = (env: NodeJS.ProcessEnv = process.env, casa = homedir()): string =>
  env.TEAM_PANEL_CONFIG_DIR || env.EQUIPE_CONFIG_DIR || join(casa, PASTA_CONFIG)

export const pastaDeConfigLegada = (casa = homedir()): string => join(casa, PASTA_CONFIG_LEGADA)

/** Where card overrides and portraits live: <base>/<pastas.dados>, or next to config in Orca-only mode. */
export const pastaDeDados = (base: string): string => base ? join(base, atual.pastas.dados) : pastaDeConfig()
/** Path parts for panel data directory starting from `base` (safe for `seguro(...partesDados(base))`). */
export const partesDados = (base: string): [string, ...string[]] =>
  base ? [base, ...atual.pastas.dados.split('/').filter(Boolean)] : [pastaDeConfig()]
/** Path parts for `id`'s portrait, passed to `seguro(...partes)`: starts at `base` (or config dir) and walks each segment. */
export const partesRetrato = (base: string, id: string): [string, ...string[]] =>
  [...partesDados(base), ...atual.pastas.retratos.split('/').filter(Boolean), id + atual.pastas.extensao]
/** Portrait of a specialist in one group: `<retratos>/<group>/<id><ext>`. Bots keep the shared `<retratos>/<id><ext>` (a bot exists once). */
export const partesRetratoGrupo = (base: string, lado: string, id: string): [string, ...string[]] =>
  [...partesDados(base), ...atual.pastas.retratos.split('/').filter(Boolean), lado, id + atual.pastas.extensao]
/** Filename of panel display overrides (name, emoji, role, group per card). */
export const arquivoDoPainel = (): string => atual.pastas.painel

const texto = (s: unknown, max: number, padrao: string): string => typeof s === 'string' && s.trim() && s.length <= max && !CONTROLE.test(s) ? s.trim() : padrao

function caminhoImagensValido(p: unknown, platform: NodeJS.Platform, casaDir: string, env: NodeJS.ProcessEnv): string {
  if (typeof p !== 'string' || !p.trim()) return ''
  const limpo = p.trim()
  // Block all UNC/network paths to uphold the local-only, no-network invariant.
  if (/^[\\/]{2}/.test(limpo)) return ''
  if (caminhoBaseValido(limpo, platform, casaDir, env) !== null) return ''
  return normalizaBase(limpo, platform)
}

/** Sanitizes any untrusted object from disk or the panel into a valid Config (bad fields fall back to defaults). */
export function limpaConfig(bruto: unknown, platform: NodeJS.Platform = process.platform, casaDir = homedir(), env: NodeJS.ProcessEnv = process.env): Config {
  const b = (bruto && typeof bruto === 'object' ? bruto : {}) as Record<string, unknown>
  const idioma: IdiomaConfig = b.idioma === 'en' || b.idioma === 'pt-BR' || b.idioma === 'auto' ? b.idioma : CONFIG_PADRAO.idioma
  const loc = resolveLocale(idioma, undefined, env)
  const cat = t(loc)
  const lados: LadoCfg[] = []
  if (Array.isArray(b.lados)) for (const l of b.lados.slice(0, LIMITES.lados)) {
    const o = (l && typeof l === 'object' ? l : {}) as Record<string, unknown>
    if (typeof o.id !== 'string' || !ID.test(o.id) || o.id === SEM_LADO || lados.some((x) => x.id === o.id)) continue
    const pistas = Array.isArray(o.pistas) ? o.pistas.filter((p): p is string => typeof p === 'string' && /^[\p{L}\d ]{2,40}$/u.test(p)).slice(0, 5) : []
    lados.push({ id: o.id, nome: texto(o.nome, LIMITES.nomeLado, o.id), emoji: texto(o.emoji, 32, ''), pistas: pistas.length ? pistas : [o.id.toUpperCase()] })
  }
  if (!lados.length) lados.push({ id: LADO_UNICO.id, nome: cat.padraoGrupo, emoji: LADO_UNICO.emoji, pistas: [...LADO_UNICO.pistas] })
  const bots: Record<string, string> = Object.create(null)
  if (b.bots && typeof b.bots === 'object') for (const [k, v] of Object.entries(b.bots)) if (ID.test(k) && typeof v === 'string' && (v === SEM_LADO || lados.some((x) => x.id === v))) bots[k] = v
  const p = (b.padroes && typeof b.padroes === 'object' ? b.padroes : {}) as Record<string, unknown>
  const r = (b.recursos && typeof b.recursos === 'object' ? b.recursos : {}) as Record<string, unknown>
  const a = (b.assistente && typeof b.assistente === 'object' ? b.assistente : {}) as Record<string, unknown>
  const bool = (x: unknown, padrao: boolean) => typeof x === 'boolean' ? x : padrao
  const pa = (b.pastas && typeof b.pastas === 'object' ? b.pastas : {}) as Record<string, unknown>
  /** Safe relative path: simple segments separated by "/", no "..", no backslashes, no drive letter. */
  const relativo = (x: unknown, padrao: string) => typeof x === 'string' && /^[\p{L}\d._ -]+(?:\/[\p{L}\d._ -]+)*$/u.test(x) && !x.split('/').some((s) => s === '..' || s === '.') && x.length <= 80 ? x : padrao
  const funcoes: Record<string, string> = Object.create(null)
  if (b.funcoes && typeof b.funcoes === 'object') for (const [k, v] of Object.entries(b.funcoes).slice(0, 300)) if (ID.test(k) && typeof v === 'string' && v.trim() && v.length <= 100 && !CONTROLE.test(v)) funcoes[k] = v.trim()
  const im = (b.imagens && typeof b.imagens === 'object' ? b.imagens : {}) as Record<string, unknown>
  return {
    v: 1,
    idioma,
    usuario: texto(b.usuario, LIMITES.usuario, cat.padraoUsuario),
    baseDir: typeof b.baseDir === 'string' && b.baseDir.trim() && caminhoBaseValido(b.baseDir, platform, casaDir, env, loc) === null ? normalizaBase(b.baseDir, platform) : '',
    lados, bots,
    padroes: { grupo: texto(p.grupo, LIMITES.grupo, cat.padraoGrupo), emoji: texto(p.emoji, 32, CONFIG_PADRAO.padroes.emoji) },
    recursos: { diario: bool(r.diario, true), alarme: bool(r.alarme, true), notificacoes: bool(r.notificacoes, true) },
    pastas: {
      dados: relativo(pa.dados, CONFIG_PADRAO.pastas.dados),
      painel: relativo(pa.painel, CONFIG_PADRAO.pastas.painel).replace(/\//g, '-'),
      retratos: relativo(pa.retratos, CONFIG_PADRAO.pastas.retratos),
      extensao: typeof pa.extensao === 'string' && /^\.[a-z0-9]{2,5}$/.test(pa.extensao) ? pa.extensao : CONFIG_PADRAO.pastas.extensao,
      imagens: caminhoImagensValido(pa.imagens, platform, casaDir, env)
    },
    funcoes,
    imagens: { pixelAte: typeof im.pixelAte === 'number' && im.pixelAte >= 0 && im.pixelAte <= 512 ? Math.floor(im.pixelAte) : 0 },
    assistente: { passo: typeof a.passo === 'number' && a.passo >= 0 && a.passo <= 20 ? Math.floor(a.passo) : 0, concluido: bool(a.concluido, false) }
  }
}

let atual: Config = limpaConfig({})
export const configAtual = (): Config => atual
export const localeAtual = (): Locale => resolveLocale(atual.idioma)
/** Updates the active in-memory configuration (sanitized). Callers persist with `gravarConfig`. */
export function definirConfig(nova: unknown): Config {
  atual = limpaConfig(nova)
  definirIdiomaConfig(atual.idioma)
  return atual
}
/** Whether `s` matches the configured user name (case-insensitive). */
export const ehUsuario = (s: unknown): boolean => typeof s === 'string' && s.trim().toLowerCase() === atual.usuario.toLowerCase()
export const baseAtual = (): string => atual.baseDir
export const idsDosLados = (): string[] => atual.lados.map((l) => l.id)
export const ehLado = (x: unknown): x is string => typeof x === 'string' && atual.lados.some((l) => l.id === x)
/** Known side or the reserved "no side" bucket for unmatched bots. */
export const ehLadoOuSem = (x: unknown): x is string => x === SEM_LADO || ehLado(x)
export const nomeDoLado = (id: string): string => id === SEM_LADO ? t(localeAtual()).semLado : atual.lados.find((l) => l.id === id)?.nome ?? id

/** Thrown when refusing to overwrite an unreadable configuration file. */
export class ConfigIlegivel extends Error {}

type Bruto = { existe: boolean; objeto?: Record<string, unknown>; motivo?: string }
/** Reads JSON tolerating UTF-8 BOM. Existing unreadable files return `motivo`. */
async function lerBruto(alvo: string): Promise<Bruto> {
  const cat = t(localeEfetivo())
  let textoLido: string
  try { textoLido = await readFile(alvo, 'utf8') } catch (e) {
    if ((e as { code?: string }).code === 'ENOENT') return { existe: false }
    return { existe: true, motivo: traduzErroDeDisco(e) ?? cat.motivoNaoAbriu }
  }
  let obj: unknown
  try { obj = JSON.parse(textoLido.replace(/^\uFEFF/, '')) } catch { return { existe: true, motivo: cat.motivoJsonInvalido } }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { existe: true, motivo: cat.motivoJsonObjeto }
  return { existe: true, objeto: obj as Record<string, unknown> }
}

/**
 * Reads the configuration file. When no explicit `dir` or env override is set and ~/.orca-team-panel has no config yet,
 * falls back to reading ~/.orca-equipe-painel/equipe.config.json if present.
 * Unreadable files are never overwritten; the panel falls back to Orca-only mode with a clear error.
 */
export async function lerConfigDoDisco(dir?: string, legadoDir?: string): Promise<{ config: Config; existe: boolean; erro?: string; aviso?: string }> {
  const usandoPadrao = dir === undefined && !process.env.TEAM_PANEL_CONFIG_DIR && !process.env.EQUIPE_CONFIG_DIR
  const pastaPrincipal = dir ?? pastaDeConfig()
  const pastaLegada = legadoDir ?? (usandoPadrao ? pastaDeConfigLegada() : undefined)
  let alvo = join(pastaPrincipal, ARQUIVO_CONFIG)
  let r = await lerBruto(alvo)
  if (!r.existe && pastaLegada && pastaLegada !== pastaPrincipal) {
    const alvoLegado = join(pastaLegada, ARQUIVO_CONFIG)
    const rLegado = await lerBruto(alvoLegado)
    if (rLegado.existe) { alvo = alvoLegado; r = rLegado }
  }
  const cat = t(localeEfetivo())
  if (!r.existe) return { config: limpaConfig({}), existe: false }
  if (!r.objeto) return { config: limpaConfig({}), existe: false, erro: cat.configIlegivelLer(r.motivo!, alvo) }
  const config = limpaConfig(r.objeto)
  const loc = resolveLocale(config.idioma)
  const bruta = typeof r.objeto.baseDir === 'string' ? r.objeto.baseDir.trim() : ''
  const motivo = bruta && !config.baseDir ? caminhoBaseValido(bruta, process.platform, homedir(), process.env, loc) : null
  return { config, existe: true, ...(motivo ? { aviso: t(loc).configBaseInvalidaAviso(motivo) } : {}) }
}

/**
 * Atomically writes the configuration file. Refuses to overwrite an unreadable file (saves `.ilegivel.bak` and throws ConfigIlegivel);
 * preserves unknown top-level keys and saves previous valid version to `.bak`.
 */
export async function gravarConfig(c: Config, dir = pastaDeConfig()): Promise<void> {
  await mkdir(dir, { recursive: true })
  const alvo = join(dir, ARQUIVO_CONFIG), lido = await lerBruto(alvo)
  const cat = t(resolveLocale(c.idioma))
  if (lido.existe && !lido.objeto) {
    let copia = alvo + '.ilegivel.bak'
    for (let n = 2; await stat(copia).then(() => true, () => false); n++) copia = `${alvo}.ilegivel${n}.bak`
    await copyFile(alvo, copia).catch(() => {})
    throw new ConfigIlegivel(cat.configIlegivelGravar(lido.motivo!, copia, alvo))
  }
  const proprios = new Set(Object.keys(c)), desconhecidos = Object.fromEntries(Object.entries(lido.objeto ?? {}).filter(([k]) => !proprios.has(k)))
  const tmp = alvo + '.' + randomUUID() + '.tmp'
  await writeFile(tmp, JSON.stringify({ ...desconhecidos, ...c }, null, 2) + '\n', { flag: 'wx' })
  if (lido.existe) await copyFile(alvo, alvo + '.bak').catch(() => {})
  try { await rename(tmp, alvo) } catch (e) { await unlink(tmp).catch(() => {}); throw e }
}

const RESERVADO = /^(?:con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])(?:\..*)?$/i

const SISTEMA_DARWIN = ['/system', '/library', '/usr', '/bin', '/sbin', '/etc', '/private', '/var', '/dev', '/applications']
const SISTEMA_LINUX = ['/bin', '/boot', '/dev', '/etc', '/lib', '/lib64', '/proc', '/root', '/run', '/sbin', '/sys', '/usr', '/var']

/** System folders that can never be used as a team base folder on each OS. */
export function pastasDoSistema(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): string[] {
  if (platform === 'win32') {
    return [env.SystemRoot, env.windir, env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramData, 'C:\\Windows', 'C:\\Program Files', 'C:\\Program Files (x86)', 'C:\\ProgramData']
      .filter((x): x is string => !!x).map((x) => win32.resolve(x).toLowerCase())
  }
  if (platform === 'darwin') return SISTEMA_DARWIN
  return SISTEMA_LINUX
}

/** Normalized absolute base path for the target OS (no trailing slash, resolved "."). */
export const normalizaBase = (p: string, platform: NodeJS.Platform = process.platform): string =>
  platform === 'win32' ? win32.resolve(p.trim()) : posix.resolve(p.trim())

/**
 * Pure path safety validation for win32, darwin, and linux.
 * Rejects empty, relative, "..", device prefixes, incomplete UNC, drive/filesystem roots,
 * OS system folders, bare home directory and its ancestors, and invalid Windows segments.
 */
export function caminhoBaseValido(
  p: string,
  platform: NodeJS.Platform = process.platform,
  casaDir = homedir(),
  env: NodeJS.ProcessEnv = process.env,
  locale: Locale = localeEfetivo()
): string | null {
  const cat = t(locale)
  if (typeof p !== 'string' || !p.trim()) return cat.pastaVazia
  p = p.trim()
  if (p.length > LIMITES.caminho || /[\p{Cc}]/u.test(p)) return cat.caminhoInvalidoOuLongo
  if (/(^|[\\/])\.\.([\\/]|$)/.test(p)) return cat.caminhoVoltaPasta

  if (platform === 'win32') {
    if (/^[\\/]{2}[?.][\\/]/.test(p)) return cat.caminhoPrefixoDispositivo
    if (/^[\\/]{2}/.test(p)) {
      if (!/^\\\\[^\\/\s<>:"|?*]+\\[^\\/\s<>:"|?*]+\\[^\\/]+/.test(p.replace(/\\+$/, ''))) return cat.caminhoRedeIncompleto
    } else if (!/^[A-Za-z]:[\\/]/.test(p)) {
      return cat.caminhoRelativo('win32')
    }
    const n = win32.resolve(p), { root } = win32.parse(n)
    if (n.startsWith('\\\\') && !/^\\\\[^\\/\s<>:"|?*]+\\[^\\/\s<>:"|?*]+\\[^\\]+/.test(n)) return cat.caminhoRedeIncompleto
    if (n.replace(/\\+$/, '').length <= root.replace(/\\+$/, '').length) return cat.caminhoRaiz('win32')
    const baixo = n.toLowerCase()
    for (const seg of n.slice(root.length).split('\\').filter(Boolean)) {
      if (RESERVADO.test(seg)) return cat.caminhoNomeReservado(seg)
      if (/[<>:"|?*]/.test(seg) || /[. ]$/.test(seg)) return cat.caminhoCharsInvalidos(seg)
    }
    if (pastasDoSistema('win32', env).some((s) => baixo === s || baixo.startsWith(s + '\\'))) return cat.caminhoPastaSistema('win32')
    if (win32.isAbsolute(casaDir)) {
      const casa = win32.resolve(casaDir).toLowerCase()
      if (baixo === casa || casa.startsWith(baixo + '\\')) return cat.caminhoPastaUsuario('win32')
    }
    return null
  }

  // darwin & linux (POSIX)
  if (!posix.isAbsolute(p)) return cat.caminhoRelativo(platform)
  const n = posix.resolve(p)
  if (n === '/') return cat.caminhoRaiz(platform)
  if (platform === 'darwin') {
    const baixo = n.toLowerCase()
    if (/^\/volumes(?:\/[^/]+)?$/.test(baixo)) return cat.caminhoRaiz('darwin')
    if (pastasDoSistema('darwin', env).some((s) => baixo === s || baixo.startsWith(s + '/'))) return cat.caminhoPastaSistema('darwin')
    if (posix.isAbsolute(casaDir)) {
      const casa = posix.resolve(casaDir).toLowerCase()
      if (baixo === casa || casa.startsWith(baixo + '/')) return cat.caminhoPastaUsuario('darwin')
    }
    return null
  }

  // linux (case-sensitive)
  if (pastasDoSistema('linux', env).some((s) => n === s || n.startsWith(s + '/'))) return cat.caminhoPastaSistema('linux')
  if (posix.isAbsolute(casaDir)) {
    const casa = posix.resolve(casaDir)
    if (n === casa || casa.startsWith(n + '/')) return cat.caminhoPastaUsuario('linux')
  }
  return null
}
