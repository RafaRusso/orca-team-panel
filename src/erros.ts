// Translates Node filesystem error codes into actionable localized messages (win32 / darwin / linux)
// and masks local/network filesystem paths from raw error messages.
import { localeEfetivo, t, type Locale } from './i18n'

/** Strips Windows, UNC (\\, //, \/, /\), and absolute POSIX paths (quoted with spaces or unquoted) from error details. */
export function mascararCaminhos(s: string): string {
  return s
    .replace(/'(?:[A-Za-z]:[\\/]|[\\/]{2}|\/)[^']*'/g, "'…'")
    .replace(/"(?:[A-Za-z]:[\\/]|[\\/]{2}|\/)[^"]*"/g, '"…"')
    .replace(/(^|[\s(=])[\\/]{2}[^\s:'")]+/g, '$1…')
    .replace(/[A-Za-z]:[\\/][^\s:'")]+/g, '…')
    .replace(/(^|[\s(=])\/(?:[^\s:'")/]+\/)*[^\s:'")/]+/g, '$1…')
}

/** Actionable message for known disk errors, or null when unknown. */
export function traduzErroDeDisco(e: unknown, platform: NodeJS.Platform = process.platform, locale?: Locale): string | null {
  const codigo = (e as { code?: unknown } | null)?.code
  if (typeof codigo !== 'string') return null
  const c = t(locale ?? localeEfetivo())
  switch (codigo) {
    case 'EPERM':
    case 'EACCES': return c.erroDiscoPermissao(platform)
    case 'ENOENT': return c.erroDiscoNaoExiste
    case 'ENOTDIR': return c.erroDiscoNaoEhPasta
    case 'EEXIST': return c.erroDiscoJaExiste
    case 'ENOSPC': return c.erroDiscoSemEspaco
    case 'EROFS': return c.erroDiscoSomenteLeitura
    case 'EBUSY': return c.erroDiscoOcupado
    case 'EMFILE': return c.erroDiscoArquivosDemais
    case 'ENAMETOOLONG': return c.erroDiscoLongoDemais
    case 'EINVAL': return c.erroDiscoNomeInvalido(platform)
    default: return null
  }
}

/** Always returns an actionable message: known translation or generic fallback with error code. */
export function mensagemDeDisco(e: unknown, platform: NodeJS.Platform = process.platform, locale?: Locale): string {
  const msg = traduzErroDeDisco(e, platform, locale)
  if (msg) return msg
  const codigo = (e as { code?: unknown } | null)?.code
  return t(locale ?? localeEfetivo()).erroDiscoGenerico(typeof codigo === 'string' ? codigo : undefined)
}
