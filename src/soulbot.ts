// Writes the team rules into a bot's SOUL.md, only with the person's approval of the exact preview. The only file of the bot this
// module writes is SOUL.md (and, in copy mode, skills/<id>/SKILL.md through skillbot.ts). Invariants, all tested:
// - the bot folder is found from `orca bot list` and confirmed by `bot.json` id; links in the way are refused;
// - a SOUL is written only when it is Orca's original (title, purpose, optional "How I work", "Never") or when it already has our
//   marked block untouched since our last write; text outside the block is never changed;
// - the write is atomic (tmp + re-read + rename), keeps the line endings, and a backup goes outside the bot folder first;
// - a preview hash ties the write to what the person saw; nothing of the SOUL content is logged.
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { lstat, mkdir, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pastaDosBots, type BotOrca } from './acompanhar'
import { pastaDeConfig } from './config'
import { MARCA_FIM } from './modelos-setup'
import type { ItemResultado } from './protocol'

const sha = (s: string | Buffer) => createHash('sha256').update(s).digest('hex')
const INICIO = /<!-- team-panel:inicio v\d+ -->/
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export type Forma = 'original' | 'marcado' | 'alterado'
export type Motivo = 'sem-pasta' | 'id-diferente' | 'link' | 'nao-utf8' | 'alterada' | 'bloco-alterado' | 'previa-mudou' | 'mudou-durante' | 'sem-bloco' | 'sem-registro' | 'mudou-fora'

/** Finds the bot folder and checks it: real folder (no link), `bot.json` with the same id as `orca bot list`, SOUL.md a regular file. */
export async function seguroBot(b: BotOrca, raiz = pastaDosBots()): Promise<{ ok: true; pasta: string; soul: string } | { ok: false; motivo: Motivo }> {
  const nome = b.nome.toLowerCase()
  if (!UUID.test(b.uuid) || !nome || /[\\/]|^\.\.?$|\0/.test(nome)) return { ok: false, motivo: 'sem-pasta' }
  const raizSt = await lstat(raiz).catch(() => null)
  if (!raizSt || raizSt.isSymbolicLink() || !raizSt.isDirectory()) return { ok: false, motivo: raizSt?.isSymbolicLink() ? 'link' : 'sem-pasta' }
  const pasta = join(raiz, nome)
  const st = await lstat(pasta).catch(() => null)
  if (!st) return { ok: false, motivo: 'sem-pasta' }
  if (st.isSymbolicLink() || !st.isDirectory()) return { ok: false, motivo: 'link' }
  try {
    const j = JSON.parse(await readFile(join(pasta, 'bot.json'), 'utf8'))
    if (typeof j?.id !== 'string' || j.id.toLowerCase() !== b.uuid.toLowerCase()) return { ok: false, motivo: 'id-diferente' }
  } catch { return { ok: false, motivo: 'id-diferente' } }
  const soul = join(pasta, 'SOUL.md')
  const ss = await lstat(soul).catch(() => null)
  if (!ss) return { ok: false, motivo: 'sem-pasta' }
  if (ss.isSymbolicLink() || !ss.isFile()) return { ok: false, motivo: 'link' }
  return { ok: true, pasta, soul }
}

/** Orca's original SOUL: `# Name`, a purpose paragraph, optionally `## How I work`, then `## Never`, and no other heading. */
export function formaDaSoul(texto: string): Forma {
  if (INICIO.test(texto) || texto.includes(MARCA_FIM)) return 'marcado'
  const t = texto.replace(/\r\n/g, '\n')
  const titulos = [...t.matchAll(/^(#{1,6}) (.*)$/gm)].map((m) => `${m[1]} ${m[2].trim()}`)
  if (!titulos.length || !/^# \S/.test(titulos[0]) || !t.startsWith(titulos[0])) return 'alterado'
  const resto = titulos.slice(1)
  const ok = (resto.length === 1 && resto[0] === '## Never') || (resto.length === 2 && resto[0] === '## How I work' && resto[1] === '## Never')
  return ok ? 'original' : 'alterado'
}

const blocoDe = (texto: string): { ini: number; fim: number; conteudo: string } | null => {
  const m = INICIO.exec(texto)
  const fimIdx = texto.indexOf(MARCA_FIM)
  if (!m || fimIdx < m.index || texto.indexOf(MARCA_FIM, fimIdx + 1) >= 0 || INICIO.test(texto.slice(m.index + m[0].length))) return null
  let fim = fimIdx + MARCA_FIM.length
  if (texto.startsWith('\r\n', fim)) fim += 2; else if (texto[fim] === '\n') fim += 1
  return { ini: m.index, fim, conteudo: texto.slice(m.index, fim) }
}

/** Line ending of the file, used for the inserted block. */
const eolDe = (texto: string) => texto.includes('\r\n') ? '\r\n' : '\n'
const comEol = (s: string, eol: string) => s.replace(/\r\n/g, '\n').replace(/\n/g, eol)

/**
 * What writing `bloco` (LF, between the markers) into `atual` would give. `ultimo` is the hash of the block we wrote last time
 * (normalized to LF), when known. Pure function.
 */
export function novaSoul(atual: string, bloco: string, ultimo: string | null): { estado: 'novo' | 'igual'; texto: string } | { estado: 'bloqueado'; motivo: Motivo } {
  const eol = eolDe(atual), b = comEol(bloco, eol)
  const forma = formaDaSoul(atual)
  if (forma === 'alterado') return { estado: 'bloqueado', motivo: 'alterada' }
  if (forma === 'marcado') {
    const atualBloco = blocoDe(atual)
    if (!atualBloco) return { estado: 'bloqueado', motivo: 'bloco-alterado' }
    if (atualBloco.conteudo === b) return { estado: 'igual', texto: atual }
    if (!ultimo || sha(atualBloco.conteudo.replace(/\r\n/g, '\n')) !== ultimo) return { estado: 'bloqueado', motivo: 'bloco-alterado' }
    return { estado: 'novo', texto: atual.slice(0, atualBloco.ini) + b + atual.slice(atualBloco.fim) }
  }
  if (!b) return { estado: 'igual', texto: atual }
  const m = /^## (How I work|Never)\s*$/m.exec(atual)
  if (!m) return { estado: 'bloqueado', motivo: 'alterada' }
  return { estado: 'novo', texto: atual.slice(0, m.index) + b + eol + atual.slice(m.index) }
}

/** Hash shown with the preview: ties the approval to the current SOUL bytes and to the text that will be written. */
export const hashPrevia = (atual: Buffer, novo: string) => sha(Buffer.concat([Buffer.from(sha(atual)), Buffer.from(novo)]))

const lerUtf8 = (b: Buffer): string | null => {
  const s = b.toString('utf8')
  return Buffer.from(s, 'utf8').equals(b) ? s : null
}

type Registro = { hashBloco: string; backup: string; hashDepois: string }
const pastaRegistro = (uuid: string, dir = pastaDeConfig()) => join(dir, 'backups', 'bots', uuid.toLowerCase())
async function lerRegistro(uuid: string, dir?: string): Promise<Registro | null> {
  try { const j = JSON.parse(await readFile(join(pastaRegistro(uuid, dir), 'estado.json'), 'utf8')); return typeof j?.hashBloco === 'string' ? j : null } catch { return null }
}
async function gravarRegistro(uuid: string, r: Registro | null, dir?: string): Promise<void> {
  const p = pastaRegistro(uuid, dir); await mkdir(p, { recursive: true })
  const alvo = join(p, 'estado.json'), tmp = `${alvo}.${randomUUID()}.tmp`
  await writeFile(tmp, JSON.stringify(r ?? { hashBloco: '', backup: '', hashDepois: '' }) + '\n', { flag: 'wx' })
  try { await rename(tmp, alvo) } catch (e) { await unlink(tmp).catch(() => {}); throw e }
}

/** Preview for one bot: the current and the resulting SOUL plus the approval hash. Reads only. */
export async function previaSoul(b: BotOrca, bloco: string, raiz = pastaDosBots(), dir?: string): Promise<{ estado: 'novo' | 'igual' | 'bloqueado'; motivo?: Motivo; antes: string; depois: string; hash: string }> {
  const s = await seguroBot(b, raiz)
  if (!s.ok) return { estado: 'bloqueado', motivo: s.motivo, antes: '', depois: '', hash: '' }
  const bytes = await readFile(s.soul), atual = lerUtf8(bytes)
  if (atual === null) return { estado: 'bloqueado', motivo: 'nao-utf8', antes: '', depois: '', hash: '' }
  const r = novaSoul(atual, bloco, (await lerRegistro(b.uuid, dir))?.hashBloco ?? null)
  if (r.estado === 'bloqueado') return { estado: 'bloqueado', motivo: r.motivo, antes: atual, depois: '', hash: '' }
  return { estado: r.estado, antes: atual, depois: r.texto, hash: hashPrevia(bytes, r.texto) }
}

/** Test hook: runs between the read and the rename, to simulate the bot editing its SOUL meanwhile. */
export type Falhas = { antesDeTrocar?: (soul: string) => Promise<void> }

/** Writes the SOUL if the preview the person approved is still exactly what would be written now. */
export async function escreverSoul(b: BotOrca, bloco: string, hashAprovado: string, raiz = pastaDosBots(), dir?: string, falhas: Falhas = {}): Promise<ItemResultado> {
  const alvo = 'SOUL.md'
  const s = await seguroBot(b, raiz)
  if (!s.ok) return { alvo, estado: 'bloqueado', motivo: s.motivo }
  const bytes = await readFile(s.soul), atual = lerUtf8(bytes)
  if (atual === null) return { alvo, estado: 'bloqueado', motivo: 'nao-utf8' }
  const reg = await lerRegistro(b.uuid, dir)
  const r = novaSoul(atual, bloco, reg?.hashBloco ?? null)
  if (r.estado === 'bloqueado') return { alvo, estado: 'bloqueado', motivo: r.motivo }
  if (hashPrevia(bytes, r.texto) !== hashAprovado) return { alvo, estado: 'bloqueado', motivo: 'previa-mudou' }
  if (r.estado === 'igual') return { alvo, estado: 'igual' }
  // Backup outside the bot folder, never overwritten.
  const pr = pastaRegistro(b.uuid, dir); await mkdir(pr, { recursive: true })
  const backup = join(pr, `SOUL-${new Date().toISOString().replace(/[:.]/g, '-')}-${process.hrtime.bigint().toString().padStart(20, '0')}-${randomBytes(4).toString('hex')}.md`)
  await writeFile(backup, bytes, { flag: 'wx', mode: 0o600 })
  await podarBackups(pr)
  const recusa = await troca(s, bytes, r.texto, falhas)
  if (recusa) return { alvo, estado: 'bloqueado', motivo: recusa }
  const novoBloco = blocoDe(r.texto)
  await gravarRegistro(b.uuid, { hashBloco: novoBloco ? sha(novoBloco.conteudo.replace(/\r\n/g, '\n')) : '', backup, hashDepois: sha(r.texto) }, dir)
  return { alvo, estado: 'criado' }
}

/** What undo would give: the SOUL without our block. `mudouFora` when the owner changed text outside the block since our write. */
async function planoDesfazer(b: BotOrca, raiz: string, dir?: string): Promise<{ ok: true; s: { pasta: string; soul: string }; bytes: Buffer; depois: string; mudouFora: boolean } | { ok: false; motivo: Motivo }> {
  const s = await seguroBot(b, raiz)
  if (!s.ok) return { ok: false, motivo: s.motivo }
  const reg = await lerRegistro(b.uuid, dir)
  if (!reg?.hashDepois) return { ok: false, motivo: 'sem-registro' }
  const bytes = await readFile(s.soul), atual = lerUtf8(bytes)
  if (atual === null) return { ok: false, motivo: 'nao-utf8' }
  const bl = blocoDe(atual)
  if (!bl) return { ok: false, motivo: 'sem-bloco' }
  if (sha(bl.conteudo.replace(/\r\n/g, '\n')) !== reg.hashBloco) return { ok: false, motivo: 'bloco-alterado' }
  const eol = eolDe(atual)
  let depois = atual.slice(0, bl.ini) + atual.slice(bl.fim)
  if (depois.slice(bl.ini).startsWith(eol) && depois.slice(0, bl.ini).endsWith(eol + eol)) depois = depois.slice(0, bl.ini) + depois.slice(bl.ini + eol.length)
  return { ok: true, s, bytes, depois, mudouFora: sha(atual) !== reg.hashDepois }
}

/** Preview of undo. When the owner changed the SOUL outside our block, undo removes only our block and keeps their changes. */
export async function previaDesfazer(b: BotOrca, raiz = pastaDosBots(), dir?: string): Promise<{ estado: 'novo' | 'bloqueado'; motivo?: Motivo; mudouFora: boolean; depois: string; hash: string }> {
  const p = await planoDesfazer(b, raiz, dir)
  if (!p.ok) return { estado: 'bloqueado', motivo: p.motivo, mudouFora: false, depois: '', hash: '' }
  return { estado: 'novo', mudouFora: p.mudouFora, depois: p.depois, hash: hashPrevia(p.bytes, p.depois) }
}

/**
 * Undo: removes our block when it is untouched. If the SOUL is exactly as we left it, the original comes back byte by byte.
 * If the owner changed text outside the block, only the block is removed, and only with the hash of that preview.
 */
export async function desfazerSoul(b: BotOrca, raiz = pastaDosBots(), dir?: string, hashAprovado?: string): Promise<ItemResultado> {
  const alvo = 'SOUL.md'
  const p = await planoDesfazer(b, raiz, dir)
  if (!p.ok) return { alvo, estado: 'bloqueado', motivo: p.motivo }
  if (p.mudouFora && hashAprovado !== hashPrevia(p.bytes, p.depois)) return { alvo, estado: 'bloqueado', motivo: 'mudou-fora' }
  const r = await troca(p.s, p.bytes, p.depois)
  if (r) return { alvo, estado: 'bloqueado', motivo: r }
  await gravarRegistro(b.uuid, null, dir)
  return { alvo, estado: 'criado' }
}

/**
 * Restores the SOUL from the backup taken before Team Panel's last write, when the SOUL is still exactly as that write left it.
 * Used to undo an update (the previous block comes back). The record then describes the restored SOUL.
 */
export async function restaurarSoul(b: BotOrca, raiz = pastaDosBots(), dir?: string): Promise<ItemResultado> {
  const alvo = 'SOUL.md'
  const s = await seguroBot(b, raiz)
  if (!s.ok) return { alvo, estado: 'bloqueado', motivo: s.motivo }
  const reg = await lerRegistro(b.uuid, dir)
  if (!reg?.hashDepois || !reg.backup) return { alvo, estado: 'bloqueado', motivo: 'sem-registro' }
  const bytes = await readFile(s.soul), atual = lerUtf8(bytes)
  if (atual === null) return { alvo, estado: 'bloqueado', motivo: 'nao-utf8' }
  if (sha(atual) !== reg.hashDepois) return { alvo, estado: 'bloqueado', motivo: 'mudou-fora' }
  const antes = await readFile(reg.backup, 'utf8').catch(() => null)
  if (antes === null) return { alvo, estado: 'bloqueado', motivo: 'sem-registro' }
  const r = await troca(s, bytes, antes)
  if (r) return { alvo, estado: 'bloqueado', motivo: r }
  const bl = blocoDe(antes)
  await gravarRegistro(b.uuid, bl ? { hashBloco: sha(bl.conteudo.replace(/\r\n/g, '\n')), backup: '', hashDepois: sha(antes) } : null, dir)
  return { alvo, estado: 'criado' }
}

/** Atomic replace: tmp with an unpredictable name and the same permissions as the SOUL, re-read, rename. Returns a reason when refused. */
async function troca(s: { pasta: string; soul: string }, lido: Buffer, novo: string, falhas: Falhas = {}): Promise<Motivo | null> {
  const modo = ((await stat(s.soul)).mode & 0o777) || 0o600
  const tmp = join(s.pasta, `.SOUL.md.${randomBytes(16).toString('hex')}.tmp`)
  await writeFile(tmp, novo, { flag: 'wx', mode: modo })
  try {
    await falhas.antesDeTrocar?.(s.soul)
    if (!(await readFile(s.soul)).equals(lido)) { await unlink(tmp).catch(() => {}); return 'mudou-durante' }
    await rename(tmp, s.soul)
  } catch (e) { await unlink(tmp).catch(() => {}); throw e }
  return null
}

/** How many SOUL backups are kept per bot: the oldest one (the SOUL before Team Panel first wrote it) and the newest ones. */
export const MAX_BACKUPS = 10
async function podarBackups(pasta: string): Promise<void> {
  const nomes = (await readdir(pasta)).filter((n) => /^SOUL-.*\.md$/.test(n)).sort()
  if (nomes.length <= MAX_BACKUPS) return
  for (const n of nomes.slice(1, nomes.length - (MAX_BACKUPS - 1))) await unlink(join(pasta, n)).catch(() => {})
}
