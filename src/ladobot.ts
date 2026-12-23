// Assigns a bot to a side (or "No side") in the panel's own configuration. Orca's bot.json is never touched.
import { BOTS } from './bots'
import { ConfigIlegivel, baseAtual, configAtual, definirConfig, gravarConfig, limpaConfig, localeAtual } from './config'
import { traduzErroDeDisco } from './erros'
import { t } from './i18n'
import { SEM_LADO } from './padroes'
import { moverAjuste } from './painel'

/** `lado` is a configured side id or `sem`. Saves `config.bots[id]`, updates the live bot map and moves the card's display overrides. */
export async function mudarLadoDoBot(x: { id?: unknown; lado?: unknown }): Promise<{ ok: boolean; erro?: string }> {
  const cat = t(localeAtual())
  const c = configAtual()
  if (typeof x?.id !== 'string' || !Object.hasOwn(BOTS, x.id) || typeof x.lado !== 'string' || (x.lado !== SEM_LADO && !c.lados.some((l) => l.id === x.lado))) return { ok: false, erro: cat.pedidoInvalido }
  const antes = BOTS[x.id]
  if (antes === x.lado && c.bots[x.id] === x.lado) return { ok: true }
  const nova = limpaConfig({ ...c, bots: { ...c.bots, [x.id]: x.lado } })
  try { await gravarConfig(nova) } catch (e) { return { ok: false, erro: e instanceof ConfigIlegivel ? e.message : traduzErroDeDisco(e) ?? cat.configNaoGravou } }
  definirConfig(nova)
  BOTS[x.id] = x.lado
  // Display overrides are keyed by side/id: carry them along. A failure here only loses cosmetic overrides, so it is not fatal.
  await moverAjuste(baseAtual(), `${antes}/${x.id}`, `${x.lado}/${x.id}`).catch(() => {})
  return { ok: true }
}