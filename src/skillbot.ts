// Optional extra: copies a shared skill into the bot's own `skills/<id>/SKILL.md` (copy mode). The SOUL pointer is what makes the bot
// use the skill (verified with kiro); some agents may also read `skills/` (not verified for claude or codex). Never overwrites, refuses
// links, and writes nothing else in the bot folder.
import { lstat, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pastaDosBots, type BotOrca } from './acompanhar'
import type { ItemResultado, SkillId } from './protocol'
import { seguroBot } from './soulbot'

export async function copiarSkill(b: BotOrca, id: SkillId, conteudo: string, raiz = pastaDosBots()): Promise<ItemResultado> {
  const alvo = `skills/${id}/SKILL.md`
  if (id !== 'memoria-viva' && id !== 'chamar') return { alvo, estado: 'bloqueado', motivo: 'skill' }
  const s = await seguroBot(b, raiz)
  if (!s.ok) return { alvo, estado: 'bloqueado', motivo: s.motivo }
  for (const parte of [join(s.pasta, 'skills'), join(s.pasta, 'skills', id)]) {
    const st = await lstat(parte).catch(() => null)
    if (st && (st.isSymbolicLink() || !st.isDirectory())) return { alvo, estado: 'bloqueado', motivo: 'link' }
    if (!st) await mkdir(parte)
  }
  const arq = join(s.pasta, 'skills', id, 'SKILL.md')
  const st = await lstat(arq).catch(() => null)
  if (st) return { alvo, estado: st.isSymbolicLink() ? 'bloqueado' : 'mantido', motivo: st.isSymbolicLink() ? 'link' : 'existe' }
  try { await writeFile(arq, conteudo, { flag: 'wx' }) } catch (e) { if ((e as { code?: string }).code === 'EEXIST') return { alvo, estado: 'mantido', motivo: 'existe' }; throw e }
  return { alvo, estado: 'criado' }
}
