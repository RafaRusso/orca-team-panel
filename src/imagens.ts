// Panel avatars and Orca mascot discovery. Read-only.
// Max 2 MB file read, magic-byte validation, and chunked transfer over the Orca bridge (LIMITE_PONTE).
import { readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, posix, win32 } from 'node:path'
import { recursosAppDarwin } from './agentes'
import { BOTS } from './bots'
import { seguro } from './criar'
import { configAtual, idsDosLados, partesRetrato, partesRetratoGrupo } from './config'

export const LIMITE = 2_000_000
const ID = /^[a-z0-9-]{1,40}$/
const MASCOTE = /^mascot:([A-Z][0-9])$/

/** Validates real PNG, JPEG, or WebP magic bytes (filename extensions are ignored). */
export function tipoImagem(b: Uint8Array): 'png' | 'jpeg' | 'webp' | null {
  if (b.length > 12 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png'
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg'
  if (b.length > 12 && String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WEBP') return 'webp'
  return null
}
/**
 * Orca's plugin bridge rejects large single messages (~60 KB passes, 120 KB fails).
 * Images above LIMITE_PONTE are transferred in chunks via `fotoPedaco` and resized in the panel.
 */
export const LIMITE_PONTE = 40_000

function dataUrl(b: Buffer): string | null {
  const t = tipoImagem(b)
  return t && b.length <= LIMITE && b.length <= LIMITE_PONTE ? `data:image/${t};base64,${b.toString('base64')}` : null
}
export const casaDosBots = () => join(homedir(), '.orca', 'bots')

/**
 * Locates Orca's installed mascot assets across Windows, macOS, and Linux.
 * Accepts `env` as ProcessEnv or (for backward compatibility) a LOCALAPPDATA string.
 */
export function pastasDoOrca(
  execPath = process.execPath,
  casa = homedir(),
  envOrLocalAppData: NodeJS.ProcessEnv | string | undefined = process.env,
  sistema: NodeJS.Platform = process.platform
): string[] {
  const env: NodeJS.ProcessEnv = typeof envOrLocalAppData === 'string'
    ? { LOCALAPPDATA: envOrLocalAppData }
    : (envOrLocalAppData ?? {})
  const rel = ['app.asar.unpacked', 'out', 'renderer', 'assets']

  if (sistema === 'win32') {
    const localApp = env.LOCALAPPDATA ?? win32.join(casa, 'AppData', 'Local')
    const recursos = [
      win32.join(win32.dirname(execPath), 'resources'),
      win32.join(localApp, 'Programs', 'orca', 'resources')
    ]
    return [...new Set(recursos)].map((r) => win32.join(r, ...rel))
  }

  if (sistema === 'darwin') {
    const recursos = [
      ...recursosAppDarwin(execPath),
      posix.join(posix.dirname(execPath), '..', 'Resources'),
      '/Applications/Orca.app/Contents/Resources',
      posix.join(casa, 'Applications', 'Orca.app', 'Contents', 'Resources')
    ]
    return [...new Set(recursos)].map((r) => posix.join(r, ...rel))
  }

  // Linux (and other POSIX)
  const xdgData = env.XDG_DATA_HOME || posix.join(casa, '.local', 'share')
  const recursos = [
    posix.join(posix.dirname(execPath), 'resources'),
    ...(env.APPDIR ? [posix.join(env.APPDIR, 'resources')] : []),
    '/opt/Orca/resources',
    '/usr/lib/orca/resources',
    posix.join(xdgData, 'orca', 'resources')
  ]
  return [...new Set(recursos)].map((r) => posix.join(r, ...rel))
}

/** Reads `bot.json` avatar string (e.g. `mascot:G1`), or '' if absent/invalid. */
export async function leAvatar(id: string, casa = casaDosBots()): Promise<string> {
  try { const a = JSON.parse(await readFile(join(casa, id, 'bot.json'), 'utf8'))?.avatar; return typeof a === 'string' ? a.slice(0, 80) : '' } catch { return '' }
}
export const codigoMascote = (avatar: string): string | null => MASCOTE.exec(avatar)?.[1] ?? null

const PROPRIAS = ['avatar.png', 'avatar.jpg', 'avatar.jpeg']
const RESERVA = ['.png', '.webp', '.jpg']

const retratoDoPainel = (base: string, id: string) => seguro(...partesRetrato(base, id))
const LADO = /^[a-z0-9-]{1,40}$/
/** Portrait files of a specialist, in order: its own in the group, then the shared one from before 1.2.0 (compatible migration). */
export async function retratosDoEspecialista(base: string, id: string, lado?: string): Promise<string[]> {
  const lista: string[] = []
  // Callers that do not say the group (older panels) get the first group that has its own portrait.
  for (const l of lado ? (LADO.test(lado) ? [lado] : []) : idsDosLados()) try { lista.push(await seguro(...partesRetratoGrupo(base, l, id))) } catch { /* rejected path */ }
  try { lista.push(await retratoDoPainel(base, id)) } catch { /* rejected path */ }
  return lista
}

async function reserva(quem: { id: string } | { mascote: string }): Promise<{ caminho: string; mtimeMs: number; size: number } | null> {
  const dir = configAtual().pastas.imagens
  if (!dir) return null
  const partesLista: string[][] = 'id' in quem ? RESERVA.map((e) => [quem.id + e]) : [['mascote', quem.mascote + '.webp']]
  for (const partes of partesLista) try {
    const caminho = await seguro(dir, ...partes)
    const s = await stat(caminho)
    if (s.isFile()) return { caminho, mtimeMs: s.mtimeMs, size: s.size }
  } catch { /* next or rejected symlink */ }
  return null
}

/** Cheap cache key so the panel only re-fetches avatars when the underlying file changes. */
export async function chaveImagem(id: string, base: string, casa = casaDosBots(), lado?: string): Promise<{ mascote: string | null; chave: string }> {
  if (Object.hasOwn(BOTS, id)) {
    const avatar = await leAvatar(id, casa)
    let marca = '0'
    try { const s = await stat(await retratoDoPainel(base, id)); return { mascote: codigoMascote(avatar), chave: `painel:${s.mtimeMs}:${s.size}|${avatar}` } } catch { /* no panel photo */ }
    for (const n of PROPRIAS) try { const s = await stat(join(casa, id, n)); marca = `${n}:${s.mtimeMs}:${s.size}`; break } catch { /* next */ }
    const codigo = codigoMascote(avatar), r = codigo ? await reserva({ mascote: codigo }) : null
    return { mascote: codigo, chave: `${avatar}|${marca}${r ? `|reserva:${r.mtimeMs}:${r.size}` : ''}` }
  }
  for (const p of await retratosDoEspecialista(base, id, lado)) try { const s = await stat(p); return { mascote: null, chave: `retrato:${s.mtimeMs}:${s.size}:${p.length}` } } catch { /* try next */ }
  const r = await reserva({ id })
  return { mascote: null, chave: r ? `reserva:${r.mtimeMs}:${r.size}` : 'sem' }
}

async function mascoteDoOrca(codigo: string, pastas: string[]): Promise<Buffer | null> {
  const nome = new RegExp(`^${codigo}-(?!rim-|cut-)[A-Za-z0-9_-]+\\.webp$`)
  for (const p of pastas) {
    try {
      const achado = (await readdir(p)).find((n) => nome.test(n))
      if (achado) { const b = await readFile(join(p, achado)); if (valida(b)) return b }
    } catch { /* directory missing: try next */ }
  }
  const r = await reserva({ mascote: codigo })
  if (!r) return null
  const b = await readFile(r.caminho)
  return valida(b) ? b : null
}
const valida = (b: Buffer): boolean => !!tipoImagem(b) && b.length <= LIMITE

async function escolhe(id: string, casa: string, base: string, pastas: string[], lado?: string): Promise<Buffer | null> {
  if (typeof id !== 'string' || !ID.test(id)) return null
  const le = async (p: string) => { try { const b = await readFile(p); return valida(b) ? b : null } catch { return null } }
  if (!Object.hasOwn(BOTS, id)) {
    for (const p of await retratosDoEspecialista(base, id, lado)) { const b = await le(p); if (b) return b }
    const r = await reserva({ id })
    return r ? le(r.caminho) : null
  }
  try { const b = await le(await retratoDoPainel(base, id)); if (b) return b } catch { /* no panel photo */ }
  for (const n of PROPRIAS) { const b = await le(join(casa, id, n)); if (b) return b }
  const codigo = codigoMascote(await leAvatar(id, casa))
  return codigo ? mascoteDoOrca(codigo, pastas) : null
}

/** Returns a Data URL if it fits in the bridge (LIMITE_PONTE), or null (use `fotoInfo` for chunked transfer). */
export async function foto(id: string, casa = casaDosBots(), base: string, pastas = pastasDoOrca(), lado?: string): Promise<string | null> {
  const b = await escolhe(id, casa, base, pastas, lado)
  return b ? dataUrl(b) : null
}

/** Chunk size in bytes (base64 stays well below the 60 KB bridge limit). */
export const PEDACO = 30_000

/** Returns either a direct Data URL or chunk metadata (`grande`) when larger than LIMITE_PONTE. */
export async function fotoInfo(id: string, casa = casaDosBots(), base: string, pastas = pastasDoOrca(), lado?: string): Promise<{ dados: string | null; grande?: { tipo: string; bytes: number; pedacos: number } }> {
  const b = await escolhe(id, casa, base, pastas, lado)
  if (!b) return { dados: null }
  const u = dataUrl(b)
  if (u) return { dados: u }
  return { dados: null, grande: { tipo: tipoImagem(b)!, bytes: b.length, pedacos: Math.ceil(b.length / PEDACO) } }
}

/** Returns chunk `i` (base64) plus total byte length so the panel detects concurrent file changes. */
export async function fotoPedaco(id: string, i: number, casa = casaDosBots(), base: string, pastas = pastasDoOrca(), lado?: string): Promise<{ b64: string; bytes: number } | null> {
  const b = await escolhe(id, casa, base, pastas, lado)
  if (!b || !Number.isInteger(i) || i < 0 || i * PEDACO >= b.length) return null
  return { b64: b.subarray(i * PEDACO, (i + 1) * PEDACO).toString('base64'), bytes: b.length }
}
