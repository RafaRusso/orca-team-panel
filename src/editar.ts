// Card editing and group creation/renaming from the panel menu.
// Member ids never change. Bots only receive panel overrides and portraits; bot.json is never touched.
import { lstat, mkdir, readdir, readFile, rename, rmdir, unlink, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import { BOTS, botsForamCarregados } from './bots'
import { mascararCaminhos, traduzErroDeDisco } from './erros'
import { ehLado, ehLadoOuSem, idsDosLados, partesRetrato, partesRetratoGrupo, pastaDeConfig } from './config'
import { localeEfetivo, t } from './i18n'
import { SEM_LADO } from './padroes'
import { alterarEquipe, Aviso, exige, imagem, ocultar, seguro } from './criar'
import { criaGrupo, editaMembro, grupoVale, listaGrupos, renomeiaGrupo, temLinha } from './equipemd'
import { gravarAjuste, renomearGrupoNosAjustes } from './painel'
import type { Edicao } from './protocol'

const ID = /^[a-z0-9-]{1,40}$/
const EMOJI = /^(?:\p{Regional_Indicator}{2}|\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)$/u
const GRUPO = /^[\p{L}\d][\p{L}\d +&()-]*$/u
type Resposta = { ok: boolean; erro?: string }

function campo(s: unknown, max: number, rotulo: string, dica = ''): string {
  exige(typeof s === 'string' && s.length <= max && !/[<>|\p{Cc}\u2028\u2029\\\[\]*\x60]/u.test(s), t(localeEfetivo()).editarCampoInvalido(rotulo, dica))
  return ocultar(s.trim())
}

async function comTrava<T>(base: string, ocupado: string, f: () => Promise<T>): Promise<T> {
  const dir = base || pastaDeConfig()
  await mkdir(dir, { recursive: true })
  await seguro(dir)
  const lock = join(dir, '.equipe-criar.lock')
  await mkdir(lock).catch((e: NodeJS.ErrnoException) => {
    throw new Aviso(e?.code === 'EEXIST' ? ocupado : t(localeEfetivo()).editarSemTrava)
  })
  try { return await f() } finally { await rmdir(lock).catch(() => {}) }
}

const mesmo = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Keeps `- Grupo:` / `- Group:` in panel-created persona files aligned with equipe.md. */
async function atualizaGrupoNasPersonas(base: string, lado: string, de: string | null, para: string, so?: string): Promise<number> {
  const pasta = await seguro(base, lado, 'personas')
  let mudou = 0
  for (const n of await readdir(pasta).catch(() => [] as string[])) {
    if (!/^[a-z0-9-]{1,40}\.md$/.test(n) || (so && n !== so + '.md')) continue
    let caminho = ''
    try { caminho = await seguro(pasta, n) } catch { continue }
    const texto = await readFile(caminho, 'utf8').catch(() => '')
    const re = /^(- (?:Grupo|Group): )(.*?)(\r?)$/m, m = re.exec(texto)
    if (!m || (de !== null && !mesmo(m[2], de)) || m[2] === para) continue
    const tmp = caminho + '.' + randomUUID() + '.tmp'
    await writeFile(tmp, texto.replace(re, (_t, a: string, _b: string, c: string) => a + para + c), { flag: 'wx' })
    try { await rename(tmp, caminho) } catch (err) { await unlink(tmp).catch(() => {}); throw err }
    mudou++
  }
  return mudou
}

export { mascararCaminhos }

const detalhe = (e: unknown) => {
  const disco = traduzErroDeDisco(e)
  if (disco) return ' ' + disco
  if (e instanceof Error && e.message) return t(localeEfetivo()).editarDetalhe(mascararCaminhos(e.message).slice(0, 160))
  return ''
}

const falha = (e: unknown, parcial: string[]): Resposta => {
  const cat = t(localeEfetivo())
  return {
    ok: false,
    erro: (e instanceof Aviso ? e.message : cat.editarFalhaSalvar + detalhe(e)) + (parcial.length ? cat.editarJaSalvo(parcial.join(', ')) : '')
  }
}

export async function editar(base: string, x: Edicao): Promise<Resposta> {
  const cat = t(localeEfetivo())
  const salvo: string[] = []
  try {
    exige(x && typeof x === 'object' && ehLadoOuSem(x.lado) && typeof x.id === 'string' && ID.test(x.id), cat.pedidoInvalido)
    // Require bots to have loaded at least once (0 bots is valid; CLI failure is not).
    exige(botsForamCarregados(), cat.editarSemBots)
    const { lado, id } = x, ehBot = Object.hasOwn(BOTS, id)
    exige(ehBot || lado !== SEM_LADO, cat.pedidoInvalido)
    exige(ehBot || base, cat.editarSoBots)
    if (ehBot) exige(BOTS[id] === lado, cat.editarBotOutroLado)
    else exige((await readdir(await seguro(base, lado, 'personas')).catch(() => [] as string[])).includes(id + '.md'), cat.editarEspecialistaNaoEncontrado)
    const nome = x.nome === undefined ? undefined : campo(x.nome, 40, cat.rotuloNome)
    const emoji = x.emoji === undefined ? undefined : x.emoji === null ? null : campo(x.emoji, 32, cat.rotuloEmoji)
    exige(emoji === undefined || emoji === null || emoji === '' || EMOJI.test(emoji), cat.criarEmojiInvalido)
    const mexeEquipe = !ehBot && (x.funcao !== undefined || x.quando !== undefined || x.grupo !== undefined)
    exige(!(ehBot && (x.quando !== undefined || x.grupo !== undefined)), cat.editarBotCampos)
    const funcao = x.funcao === undefined ? undefined : campo(x.funcao, 100, cat.rotuloFuncao)
    const quando = x.quando === undefined ? undefined : campo(x.quando, 400, cat.rotuloQuando)
    const dicaGrupo = grupoVale()
    const grupo = x.grupo === undefined ? undefined : campo(x.grupo, 60, cat.rotuloGrupo, dicaGrupo)
    exige((ehBot || funcao !== '') && quando !== '' && grupo !== '', cat.editarCamposVazios)
    exige(grupo === undefined || GRUPO.test(grupo), cat.editarGrupoInvalido(dicaGrupo))
    exige(!(x.removerImagem && x.imagem), cat.editarTrocarOuRemoverFoto)
    const png = x.imagem == null || x.imagem === '' ? null : await imagem(x.imagem)
    await comTrava(base, cat.editarOcupado, async () => {
      if (mexeEquipe) {
        const texto = await readFile(await seguro(base, lado, 'equipe.md'), 'utf8')
        const real = grupo === undefined ? undefined : listaGrupos(texto).find((g) => mesmo(g, grupo))
        if (temLinha(texto, id)) {
          await alterarEquipe(base, lado, (t0) => editaMembro(t0, id, { funcao, quando, grupo }))
          salvo.push(cat.salvoFuncaoGrupo)
        } else {
          exige(quando === undefined, cat.editarSemLinhaQuando)
          await gravarAjuste(base, `${lado}/${id}`, { funcao, grupo: real ?? grupo })
          salvo.push(cat.salvoFuncaoGrupoSoPainel)
        }
        if (grupo !== undefined) await atualizaGrupoNasPersonas(base, lado, null, real ?? grupo, id)
      }
      if (png || x.removerImagem) {
        // Bots keep one shared portrait; a specialist has its own per group (identity is group + id).
        const retrato = await seguro(...(ehBot ? partesRetrato(base, id) : partesRetratoGrupo(base, lado, id)))
        if (!png && !ehBot) {
          // Shared portrait from before 1.2.0: remove it only when no other group has this specialist (it would lose its photo).
          const outros = (await Promise.all(idsDosLados().filter((l) => l !== lado).map((l) => readdir(join(base, l, 'personas')).then((n) => n.includes(id + '.md'), () => false)))).some(Boolean)
          if (!outros) await unlink(await seguro(...partesRetrato(base, id))).catch((e) => { if (e.code !== 'ENOENT') throw e })
          else if (await lstat(await seguro(...partesRetrato(base, id))).then(() => true, () => false) && !(await lstat(retrato).then(() => true, () => false))) throw new Aviso(cat.editarFotoCompartilhada)
        }
        if (png) {
          await mkdir(dirname(retrato), { recursive: true })
          const tmp = retrato + '.' + randomUUID() + '.tmp'
          await writeFile(tmp, png, { flag: 'wx' })
          try { await rename(tmp, retrato) } catch (e) { await unlink(tmp).catch(() => {}); throw e }
        } else await unlink(retrato).catch((e) => { if (e.code !== 'ENOENT') throw e })
        salvo.push(cat.salvoFoto)
      }
      if (nome !== undefined || emoji !== undefined || (ehBot && funcao !== undefined)) await gravarAjuste(base, `${lado}/${id}`, { nome, emoji, ...(ehBot ? { funcao } : {}) })
    })
    return { ok: true }
  } catch (e) { return falha(e, salvo) }
}

/** Creates an empty group (`de` omitted) or renames `## de` -> `## para` in equipe.md without changing specialist ids. */
export async function renomearGrupo(base: string, x: { lado: string; de?: string; para: string }): Promise<Resposta> {
  const cat = t(localeEfetivo())
  try {
    exige(x && ehLado(x.lado), cat.pedidoInvalido)
    exige(base, cat.semBase)
    const dicaGrupo = grupoVale()
    const de = x.de === undefined ? undefined : campo(x.de, 60, cat.rotuloGrupo, dicaGrupo), para = campo(x.para, 60, cat.rotuloNomeGrupo, dicaGrupo)
    exige(para && GRUPO.test(para) && de !== '', cat.editarNomeGrupoInvalido(dicaGrupo))
    await comTrava(base, cat.editarOcupado, async () => {
      await alterarEquipe(base, x.lado, (t0) => de === undefined ? criaGrupo(t0, para) : renomeiaGrupo(t0, de, para))
      if (de !== undefined) await renomearGrupoNosAjustes(base, x.lado, de, para)
      if (de !== undefined) await atualizaGrupoNasPersonas(base, x.lado, de, para).catch(() => { throw new Aviso(cat.editarGrupoPersonaAviso) })
    })
    return { ok: true }
  } catch (e) { return falha(e, []) }
}
