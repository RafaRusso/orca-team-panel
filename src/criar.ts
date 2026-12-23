// Specialist creation, atomic equipe.md publishing, symlink safety, and pure-Node non-overwriting rollback.
import { constants } from 'node:fs'
import { copyFile, link, lstat, mkdir, open, readFile, readdir, rename, unlink, rmdir, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Novo } from './protocol'
import { BOTS } from './bots'
import { configAtual, ehLado, idsDosLados, nomeDoLado, partesDados, partesRetratoGrupo } from './config'
import { localeEfetivo, t } from './i18n'
import { LIMITES } from './padroes'
import { tabelaDoGrupo } from './equipemd'

export class Aviso extends Error {}
export function exige(ok: unknown, mensagem: string): asserts ok {
  if (!ok) throw new Aviso(mensagem)
}
export function ocultar(s: string) {
  const tag = t(localeEfetivo()).ocultado
  return s.replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/gis, tag)
    .replace(/\b(gh[pousr]_\w{20,}|github_pat_\w{20,}|glpat-[\w-]{15,}|sk-[\w-]{20,}|AKIA[0-9A-Z]{16}|xox[abprs]-[\w-]{10,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]+)/gi, tag)
    .replace(/(:\/\/[^:/\s@]+:)[^@\s]+@/g, `$1${tag}@`)
    .replace(/\bBearer[ \t]+[^\s"',;]+/gi, `Bearer ${tag}`)
    .replace(/\b((?:senha|password|passwd|pwd|secret|(?:access_|refresh_)?token|api[_-]?key|client_secret)["']?\s*(?:[:=]|é)\s*)("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;]+)/gi, `$1${tag}`)
}
export function slug(s: string) {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ +/g, '-')
}
function validar(x: Novo) {
  const cat = t(localeEfetivo())
  exige(x && ehLado(x.lado), cat.criarLadoInvalido(idsDosLados().join(', ')))
  function campo(s: string, max: number, rotulo: string, obrigatorio = false) {
    exige(typeof s === 'string' && s.length <= max && (!obrigatorio || s.trim()) &&
      !/[<>|\p{Cc}\u2028\u2029\\\[\]*\x60]/u.test(s), cat.criarCampoInvalido(rotulo))
    return ocultar(s.trim())
  }
  const nome = campo(x.nome, 40, cat.rotuloNome, true), id = slug(nome)
  exige(/^[\p{L}0-9]+(?:[ -][\p{L}0-9]+)*$/u.test(nome) && /^[a-z0-9-]{1,40}$/.test(id) &&
    (x.id === undefined || x.id === id), cat.criarNomeOuIdInvalido)
  exige(!Object.hasOwn(BOTS, id), cat.criarNomeBot)
  // Keep reserved device-name check on all OSes to protect cross-OS synced folders.
  exige(!/^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/.test(id), cat.criarNomeReservadoSistema)
  exige(!['constructor', 'prototype', 'orquestracao'].includes(id), cat.criarNomeReservado)
  const funcao = campo(x.funcao, 100, cat.rotuloFuncao, true)
  const quando = campo(x.quando ?? '', 400, cat.rotuloQuando) || funcao
  const grupo = campo(x.grupo ?? '', 60, cat.rotuloGrupo) || configAtual().padroes.grupo
  exige(/^[\p{L}\d][\p{L}\d +&()-]*$/u.test(grupo), cat.criarGrupoInvalido)
  const emoji = campo(x.emoji ?? '', 32, cat.rotuloEmoji) || configAtual().padroes.emoji
  exige(/^(?:\p{Regional_Indicator}{2}|\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)$/u.test(emoji), cat.criarEmojiInvalido)
  exige(typeof x.contexto === 'string' && x.contexto.length <= 50000 && x.contexto.trim() && !x.contexto.includes('\0'), cat.criarContextoInvalido)
  const contexto = ocultar(x.contexto.trim()).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return { nome, id, funcao, quando, grupo, emoji, contexto, lado: x.lado }
}
type Dados = ReturnType<typeof validar>

/** Validates PNG/WebP Data URL uploaded by the panel (already resized in the browser). */
export async function imagem(s: string) {
  const cat = t(localeEfetivo())
  exige(typeof s === 'string' && s.length <= Math.ceil(LIMITES.fotoBytes * 4 / 3) + 64, cat.imagemGrandeDemais)
  const m = /^data:image\/(png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(s)
  exige(m, cat.imagemFormatoInvalido)
  const b = Buffer.from(m[2], 'base64')
  exige(b.length <= LIMITES.fotoBytes && b.toString('base64') === m[2], cat.imagemInvalidaOuGrande)
  const png = b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a', webp = b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP'
  exige((m[1] === 'png' && png) || (m[1] === 'webp' && webp), cat.imagemConteudoInvalido)
  if (png) {
    exige(b.length > 24 && b.toString('latin1', 12, 16) === 'IHDR', cat.imagemPngInvalido)
    const w = b.readUInt32BE(16), h = b.readUInt32BE(20)
    exige(w > 0 && h > 0 && w <= LIMITES.fotoLado && h <= LIMITES.fotoLado, cat.imagemDimensoesInvalidas)
  }
  return b
}

/** Bilingual title-emoji marker: accepts both Portuguese and English headers. */
const marcador = /^\*\*(?:Emojis dos títulos|Title emojis):\*\*[ \t]*(.*)$/im

function inserir(texto: string, d: Dados) {
  const cat = t(localeEfetivo())
  const nl = texto.includes('\r\n') ? '\r\n' : '\n'
  const finais = texto.match(/\r?\n/g) ?? []
  const linhas = texto.split(/\r?\n/)
  function adicionar(i: number, ...novas: string[]) {
    linhas.splice(i, 0, ...novas)
    finais.splice(i, 0, ...novas.map(() => nl))
  }
  const extra = d.emoji + ' ' + d.nome
  const lista = linhas.findIndex(l => marcador.test(l))
  if (lista >= 0 && !(marcador.exec(linhas[lista])?.[1] ?? '').replace(/[.\s]/g, '')) {
    linhas[lista] = linhas[lista].replace(/^(\*\*(?:Emojis dos títulos|Title emojis):\*\*).*$/i, '$1 ' + extra + '.')
  } else if (lista >= 0) {
    linhas[lista] = linhas[lista].replace(/(\.?[ \t]*\r?)$/, ' · ' + extra + '$1')
  } else {
    linhas.push('', cat.marcadorEmojis + ' ' + extra + '.')
  }
  const existente = tabelaDoGrupo(linhas, d.grupo)
  const inicio = existente ? 0 : linhas.findIndex(l => l.trim().toLowerCase() === '## ' + d.grupo.toLowerCase())
  let i = existente ? existente.fim : inicio + 1
  if (!existente && inicio >= 0) {
    while (i < linhas.length && !/^## |^\|/.test(linhas[i])) i++
  }
  if (!existente && (inicio < 0 || !linhas[i]?.startsWith('|'))) {
    const [c1, c2] = cat.cabecalhoTabela
    const bloco = [`| ${c1} | ${c2} |`, '|---|---|']
    if (inicio < 0) {
      linhas.push('', '## ' + d.grupo, '')
      i = linhas.length
    }
    adicionar(i, ...bloco, '')
  }
  const n = existente ? existente.colunas : linhas[i].trim().split('|').length - 2
  if (!existente) {
    exige(n >= 2 && /^\|\s*:?-/.test(linhas[i + 1]), cat.tabelaNaoReconhecida)
    while (linhas[i]?.startsWith('|')) i++
  }
  exige(n >= 2, cat.tabelaNaoReconhecida)
  const linha = '| **' + d.id + '** · ' + d.funcao + ' | ' + d.quando + ' |' + ' — |'.repeat(n - 2)
  adicionar(i, linha)
  return linhas.map((l, k) => l + (k === linhas.length - 1 ? '' : finais[k] ?? nl)).join('')
}

function persona(d: Dados) {
  if (localeEfetivo() === 'en') {
    return `# ${d.nome} · ${d.funcao}

- Side: ${nomeDoLado(d.lado)}
- Agent: any, chosen by whoever calls you
- Mode: follow the caller's briefing and the team folder rules
- Group: ${d.grupo}
- Emoji: ${d.emoji}

## Role

You are ${d.nome}. Your role is ${d.funcao}.
Call when: ${d.quando}

## Context

${d.contexto}

## Memory and delivery

- Before starting, read ${d.lado}/memoria/${d.nome}.md in the team folder if it exists.
- Record what you did and finish with the result and lessons learned so whoever called you decides what to save.
- Do not write to memoria/: whoever called you handles that. Report if these instructions conflict with project rules.
`
  }
  return `# ${d.nome} · ${d.funcao}

- Lado: ${nomeDoLado(d.lado)}
- Agente: qualquer um, quem chama escolhe
- Modo: siga o briefing de quem chamou e as regras da pasta da equipe
- Grupo: ${d.grupo}
- Emoji: ${d.emoji}

## Papel

Você é ${d.nome}. Sua função é ${d.funcao}.
Chame quando: ${d.quando}

## Contexto

${d.contexto}

## Memória e entrega

- Antes de começar, leia ${d.lado}/memoria/${d.nome}.md na pasta da equipe, se existir.
- Registre o que fez e termine com o resultado e as lições, para quem chamou você decidir o que guardar.
- Não grave em memoria/: quem chamou você faz isso. Avise se este texto conflitar com as regras do projeto.
`
}

export async function seguro(base: string, ...partes: string[]) {
  const cat = t(localeEfetivo())
  const baseResolvida = resolve(base)
  const stBase = await lstat(baseResolvida).catch(e => { if (e.code !== 'ENOENT') throw e })
  exige(!stBase?.isSymbolicLink(), cat.caminhoComLink)
  let p = baseResolvida
  for (const parte of partes) {
    exige(typeof parte === 'string' && !isAbsolute(parte) && !/^[A-Za-z]:/.test(parte) && !/^[\\/]{2}/.test(parte), cat.caminhoVoltaPasta)
    for (const seg of parte.split(/[\\/]+/).filter(Boolean)) {
      exige(seg !== '.' && seg !== '..', cat.caminhoVoltaPasta)
      p = join(p, seg)
      const st = await lstat(p).catch(e => { if (e.code !== 'ENOENT') throw e })
      exige(!st?.isSymbolicLink(), cat.caminhoComLink)
    }
  }
  const rel = relative(baseResolvida, resolve(p))
  exige(!rel.startsWith('..') && !isAbsolute(rel), cat.caminhoVoltaPasta)
  return p
}

const FALLBACK_LINK = new Set(['EXDEV', 'EPERM', 'ENOTSUP', 'ENOSYS', 'EINVAL'])

/**
 * Pure-Node non-overwriting file move (Windows, macOS, Linux — no external shell or helper).
 * Tries atomic `link` + `unlink`; when hard links are unsupported (cloud/FUSE/FAT/cross-device),
 * falls back to `copyFile(COPYFILE_EXCL)` (fails with EEXIST if target exists) + `unlink`.
 */
export async function moverLivre(
  de: string,
  para: string,
  ops: { link: typeof link; copyFile: typeof copyFile; unlink: typeof unlink } = { link, copyFile, unlink }
): Promise<void> {
  try {
    await ops.link(de, para)
  } catch (e) {
    const code = (e as NodeJS.ErrnoException)?.code
    if (!code || !FALLBACK_LINK.has(code)) throw e
    await ops.copyFile(de, para, constants.COPYFILE_EXCL)
  }
  await ops.unlink(de)
}

/** Atomically replaces `alvo` with `tmp` after creating an exclusive backup `bak` and verifying `alvo` did not change. */
export async function publicar(alvo: string, bak: string, tmp: string, conferir: () => Promise<void>) {
  const original = await readFile(alvo)
  await copyFile(alvo, bak, constants.COPYFILE_EXCL)
  try {
    await conferir()
    exige((await readFile(alvo)).equals(original), t(localeEfetivo()).equipeMudouEdicao)
    await rename(tmp, alvo)
  } catch (e) {
    const intacta = await readFile(bak).then(b => b.equals(original), () => false)
    if (intacta) await unlink(bak).catch(() => {})
    throw e
  }
}

type Falhas = { aposReserva?: () => Promise<void>, aposEscrita?: (p: string) => Promise<void> }
export async function criar(base: string, x: Novo, antesDePublicar?: () => Promise<void>, teste: Falhas = {}) {
  const cat = t(localeEfetivo())
  const proprios = new Map<string, { bytes: Buffer, ino: bigint }>()
  const pastas: string[] = []
  let trava = '', sucesso = false, pendente = false
  let resposta: { ok: boolean, id?: string, erro?: string } = { ok: false }
  async function novo(p: string, bytes: Buffer) {
    const f = await open(p, 'wx')
    try {
      const { ino } = await f.stat({ bigint: true })
      const registro = { bytes: bytes.subarray(0, 0), ino }
      proprios.set(p, registro)
      for (let i = 0; i < bytes.length;) {
        const { bytesWritten } = await f.write(bytes, i, Math.min(16384, bytes.length - i))
        exige(bytesWritten > 0, cat.gravacaoInterrompida)
        i += bytesWritten
        registro.bytes = bytes.subarray(0, i)
        await teste.aposEscrita?.(p)
      }
      await f.sync()
    } finally { await f.close() }
  }
  async function pasta(p: string) {
    try { await mkdir(p); pastas.push(p) }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e }
  }
  try {
    const d = validar(x), { id, lado, nome } = d
    exige(base, cat.criarSemBase)
    const png = x.imagem == null || x.imagem === '' ? null : await imagem(x.imagem)
    await seguro(base)
    const lock = join(base, '.equipe-criar.lock')
    await mkdir(lock).catch(() => { throw new Aviso(cat.criarTravaOcupada) })
    trava = lock
    const equipe = await seguro(base, lado, 'equipe.md')
    const original = await readFile(equipe)
    const texto = original.toString('utf8')
    exige(Buffer.from(texto).equals(original), cat.equipePrecisaUtf8)
    const repetido = cat.especialistaRepetido
    // A specialist is identified by (group, id): the same id may exist in other groups, never twice in the same one.
    for (const l of [lado]) {
      for (const dir of ['personas', 'memoria']) {
        const nomes = await readdir(await seguro(base, l, dir)).catch(e => {
          if (e.code !== 'ENOENT') throw e
          return [] as string[]
        })
        exige(!nomes.some(n => n.toLowerCase().endsWith('.md') && slug(n.slice(0, -3)) === id), repetido)
      }
    }
    exige(!new RegExp('^\\|\\s*\\*\\*' + id + '\\*\\*', 'im').test(texto), repetido)
    const retrato = await seguro(...partesRetratoGrupo(base, lado, id))
    exige(!(await lstat(retrato).catch(e => { if (e.code !== 'ENOENT') throw e })), repetido)
    const atualizado = inserir(texto, d)
    for (const dir of ['personas', 'memoria']) await pasta(await seguro(base, lado, dir))
    await novo(join(base, lado, 'personas', id + '.md'), Buffer.from(persona(d)))
    await novo(join(base, lado, 'memoria', nome + '.md'), Buffer.from(cat.memoriaAvisoCabecalho))
    if (png) {
      const dadosParts = partesDados(base)
      for (let k = 1; k < dadosParts.length; k++) await pasta(await seguro(dadosParts[0], ...dadosParts.slice(1, k + 1)))
      const retratoParts = configAtual().pastas.retratos.split('/').filter(Boolean)
      for (let k = 0; k < retratoParts.length; k++) await pasta(await seguro(...dadosParts, ...retratoParts.slice(0, k + 1)))
      await pasta(await seguro(...dadosParts, ...retratoParts, lado))
      await novo(retrato, png)
    }
    const tmp = equipe + '.' + randomUUID() + '.tmp'
    await novo(tmp, Buffer.from(atualizado))
    await antesDePublicar?.()
    exige((await readFile(equipe)).equals(original), cat.equipeMudouCriacao)
    const reserva = equipe + '.' + randomUUID() + '.bak'
    try {
      await publicar(equipe, reserva, tmp, async () => {
        await teste.aposReserva?.()
        exige((await readFile(reserva)).equals(original), cat.equipeMudouCriacao)
        exige((await readFile(tmp)).equals(Buffer.from(atualizado)), cat.arquivoTempAlterado)
      })
    } catch (e) {
      const semReserva = await lstat(reserva).then(() => false, err => err.code === 'ENOENT')
      if (!semReserva || !(await lstat(equipe).then(st => st.isFile(), () => false))) {
        pendente = true
        throw new Aviso(cat.conflitoInterrupcao(reserva))
      }
      if (e instanceof Aviso) throw e
      throw new Aviso(cat.naoPublicouEquipe)
    }
    sucesso = true
    resposta = { ok: true, id }
    try {
      exige((await readFile(reserva)).equals(original), cat.reservaAlterada)
      await unlink(reserva)
    } catch { resposta.erro = cat.criadoConfiraReserva(reserva) }
  } catch (e) {
    resposta.erro = e instanceof Aviso ? e.message : cat.naoFoiPossivelCriar
    for (const [p, { ino, bytes }] of [...proprios].reverse()) {
      try {
        const st = await lstat(p, { bigint: true })
        if (st.ino !== ino || !st.isFile() || !(await readFile(p)).equals(bytes)) {
          pendente = true
          continue
        }
        const isolado = p + '.' + randomUUID() + '.rollback'
        await rename(p, isolado)
        const final = await lstat(isolado, { bigint: true })
        if (final.ino === ino && final.isFile() && (await readFile(isolado)).equals(bytes)) await unlink(isolado)
        else {
          pendente = true
          await moverLivre(isolado, p)
        }
      } catch { pendente = true }
    }
    for (const p of pastas.reverse()) await rmdir(p).catch(() => {})
    if (proprios.size) resposta.erro += pendente ? cat.reversaoIncompleta : cat.gravacoesDesfeitas
  } finally {
    if (trava) await rmdir(trava).catch(() => { resposta.erro = (sucesso ? cat.criadoPrefixo : resposta.erro) + cat.verifiqueTrava })
  }
  return resposta
}

/** Atomically transforms equipe.md under the caller's `.equipe-criar.lock`. */
export async function alterarEquipe(base: string, lado: string, transforma: (texto: string) => string): Promise<void> {
  const cat = t(localeEfetivo())
  const equipe = await seguro(base, lado, 'equipe.md')
  const original = await readFile(equipe)
  const texto = original.toString('utf8')
  exige(Buffer.from(texto).equals(original), cat.equipePrecisaUtf8)
  const novo = Buffer.from(transforma(texto))
  if (novo.equals(original)) return
  const tmp = equipe + '.' + randomUUID() + '.tmp', reserva = equipe + '.' + randomUUID() + '.bak'
  await writeFile(tmp, novo, { flag: 'wx' })
  try {
    try {
      await publicar(equipe, reserva, tmp, async () => {
        exige((await readFile(reserva)).equals(original), cat.equipeMudouEdicao)
        exige((await readFile(tmp)).equals(novo), cat.arquivoTempAlterado)
      })
    } catch (e) {
      const semReserva = await lstat(reserva).then(() => false, (err) => err.code === 'ENOENT')
      if (!semReserva || !(await lstat(equipe).then((st) => st.isFile(), () => false))) throw new Aviso(cat.conflitoInterrupcao(reserva))
      if (e instanceof Aviso) throw e
      throw new Aviso(cat.naoPublicouEquipe)
    }
    try {
      exige((await readFile(reserva)).equals(original), cat.reservaAlterada)
      await unlink(reserva)
    } catch { throw new Aviso(cat.gravadoConfiraReserva(reserva)) }
  } finally { await unlink(tmp).catch(() => {}) }
}

export async function catalogo(base: string, lado: string) {
  // Never return undefined fields over the Orca bridge.
  const mapa = new Map<string, { grupo: string, funcao?: string, quando?: string, emoji?: string, nome?: string }>()
  try {
    const texto = await readFile(await seguro(base, lado, 'equipe.md'), 'utf8')
    let grupo = configAtual().padroes.grupo
    for (const l of texto.split(/\r?\n/)) {
      if (l.startsWith('## ')) grupo = l.slice(3).trim()
      const m = /^\|\s*\*\*([a-z0-9-]+)\*\*\s*(?:·\s*([^|]+))?\|/i.exec(l)
      if (m) { const quando = l.trim().replace(/^\||\|$/g, '').split('|')[1]?.trim(); mapa.set(m[1].toLowerCase(), { grupo, ...(m[2] ? { funcao: m[2].trim() } : {}), ...(quando && quando !== '—' ? { quando } : {}) }) }
    }
    const lista = texto.match(marcador)?.[1] ?? ''
    for (const item of lista.replace(/\.$/, '').split(' · ')) {
      const [emoji, ...resto] = item.trim().split(' ')
      const nome = resto.join(' '), ficha = mapa.get(slug(nome))
      if (ficha) Object.assign(ficha, { emoji, nome })
    }
  } catch { /* optional catalog */ }
  return mapa
}
