// Team setup (Configure, 1.2.0): turns what the person chose on screen into a plan and applies it to the team folder.
// `montaPlano` is pure with respect to the disk except for the optional `existe` probe; `aplicarPasta` writes only inside the
// chosen folder, only new files (flag `wx`), never overwrites, and refuses symlinks through `seguro()`.
import { createHash } from 'node:crypto'
import { lstat, mkdir, writeFile } from 'node:fs/promises'
import { caminhoBaseValido, configAtual, normalizaBase, partesDados } from './config'
import { criar, seguro, slug } from './criar'
import { traduzErroDeDisco } from './erros'
import { localeEfetivo, t, type Locale } from './i18n'
import { ofertasDoPlano } from './ofertas'
import { LIMITES, SEM_LADO } from './padroes'
import type { GrupoSetup, ItemResultado, OperacaoPlano, Plano, RegraId, SetupEntrada } from './protocol'
import {
  agentsGrupo, agentsRaiz, blocoSoul, exigeTexto, handoffMd, leiameRaiz, projetosMd, REGRAS, textoDaRegra, textoDaSkill, VERSAO_MODELOS
} from './modelos-setup'
import { modeloEquipe, modeloLeiame } from './textos'
import { planoSkillsGlobais, textoGlobal, type Destino } from './skillsglobais'

const ID = /^[a-z0-9-]{1,40}$/
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const SKILLS = ['memoria-viva', 'chamar'] as const
const REGRA_IDS = Object.keys(REGRAS) as RegraId[]

/** Checks the shape and limits of the setup input. Returns a copy with trimmed text; throws a localized message when something is not acceptable. */
export function validaEntrada(bruto: unknown): SetupEntrada {
  const cat = t(localeEfetivo())
  const e = (bruto && typeof bruto === 'object' ? bruto : {}) as Partial<SetupEntrada>
  const loc: Locale = e.locale === 'pt-BR' ? 'pt-BR' : 'en'
  const preset = e.preset === 'completa' || e.preset === 'minima' ? e.preset : 'personalizada'
  const grupos = Array.isArray(e.grupos) ? e.grupos : []
  if (grupos.length < 1 || grupos.length > LIMITES.lados) throw new Error(cat.setupGruposInvalidos)
  const vistos = new Set<string>()
  const gs: GrupoSetup[] = grupos.map((g) => {
    const id = typeof g?.id === 'string' ? g.id : '', nome = typeof g?.nome === 'string' ? g.nome.trim() : ''
    if (!ID.test(id) || id === SEM_LADO || vistos.has(id) || !nome || nome.length > LIMITES.nomeLado || /[<>\p{Cc}]/u.test(nome)) throw new Error(cat.setupGruposInvalidos)
    vistos.add(id)
    const emoji = typeof g.emoji === 'string' ? g.emoji.trim().slice(0, 32) : ''
    return { id, nome, emoji }
  })
  const base = typeof e.base === 'string' ? e.base.trim() : ''
  if (base) { const erro = caminhoBaseValido(base); if (erro) throw new Error(erro) }
  const especialistas = (Array.isArray(e.especialistas) ? e.especialistas : []).map((x) => {
    const nome = typeof x?.nome === 'string' ? x.nome.trim() : '', id = slug(nome)
    if (!/^[\p{L}0-9]+(?:[ -][\p{L}0-9]+)*$/u.test(nome) || !ID.test(id) || !vistos.has(String(x.grupo))) throw new Error(cat.setupCampoInvalido('specialist'))
    const campo = (v: unknown, max: number, rotulo: string) => {
      if (typeof v !== 'string' || !v.trim() || v.length > max || /[<>|\p{Cc}\\[\]*`]/u.test(v)) throw new Error(cat.setupCampoInvalido(rotulo))
      return v.trim()
    }
    return { id, nome, grupo: String(x.grupo), funcao: campo(x.funcao, 100, 'role'), quando: campo(x.quando, 400, 'call when'), contexto: typeof x.contexto === 'string' && x.contexto.trim() && x.contexto.length <= 5000 && !x.contexto.includes('\0') ? x.contexto.trim() : (() => { throw new Error(cat.setupCampoInvalido('context')) })() }
  })
  if (new Set(especialistas.map((x) => `${x.grupo}/${x.id}`)).size !== especialistas.length) throw new Error(cat.setupEspecialistaRepetido)
  const skills = (Array.isArray(e.skills) ? e.skills : []).filter((s) => SKILLS.includes(s?.id as never)).map((s) => ({ id: s.id, modo: s.modo === 'copia' ? 'copia' as const : 'atalho' as const }))
  const regras = (Array.isArray(e.regras) ? e.regras : []).filter((r) => REGRA_IDS.includes(r?.id as RegraId))
    .map((r) => ({ id: r.id, ...(typeof r.texto === 'string' && r.texto !== '' ? { texto: r.texto } : {}) }))
  const usuario = typeof e.usuario === 'string' ? e.usuario.trim().slice(0, 40) : ''
  const sg = e.skillsGlobais && typeof e.skillsGlobais === 'object' ? e.skillsGlobais : null
  const skillsGlobais = { instalar: sg ? sg.instalar === true : false, modo: sg?.modo === 'completa' ? 'completa' as const : 'ponteiro' as const }
  const grupoPadrao = typeof e.grupoPadrao === 'string' && e.grupoPadrao.trim() && e.grupoPadrao.length <= 60 && /^[\p{L}\d][\p{L}\d +&()-]*$/u.test(e.grupoPadrao.trim()) ? e.grupoPadrao.trim() : (loc === 'en' ? 'Software' : 'Software')
  return { preset, locale: loc, base: base ? normalizaBase(base) : '', usuario, grupoPadrao, grupos: gs, bots: Array.isArray(e.bots) ? e.bots : [], especialistas, skills, regras, skillsGlobais }
}

type Arquivo = { alvo: string; tipo: 'pasta' | 'arquivo'; conteudo: string }

/** Folders and files the plan creates (relative to the team folder, forward slashes), in creation order. Empty without a team folder. */
export function arquivosDoPlano(e: SetupEntrada): Arquivo[] {
  if (!e.base) return []
  const loc = e.locale, cat = t(loc), saida: Arquivo[] = []
  const pasta = (alvo: string) => saida.push({ alvo, tipo: 'pasta', conteudo: '' })
  const arq = (alvo: string, conteudo: string) => saida.push({ alvo, tipo: 'arquivo', conteudo })
  const skillsMarcadas = e.skills.map((s) => s.id).filter((id) => id === 'memoria-viva' || e.especialistas.length > 0)
  pasta('')
  arq('AGENTS.md', agentsRaiz(e))
  arq(loc === 'pt-BR' ? 'LEIA-ME.md' : 'README.md', leiameRaiz(loc))
  if (skillsMarcadas.length) pasta('skills')
  for (const id of skillsMarcadas) { pasta(`skills/${id}`); arq(`skills/${id}/SKILL.md`, textoDaSkill(id, e)) }
  const kit = { origem: 'team-panel', versaoModelos: VERSAO_MODELOS, preset: e.preset, idioma: loc, grupos: e.grupos.map((g) => g.id), skills: skillsMarcadas }
  arq('kit-instalado.json', JSON.stringify(kit, null, 2) + '\n')
  for (const g of e.grupos) {
    pasta(g.id)
    for (const sub of ['personas', 'memoria', 'diario']) pasta(`${g.id}/${sub}`)
    arq(`${g.id}/AGENTS.md`, agentsGrupo(e, g))
    arq(`${g.id}/equipe.md`, modeloEquipe(g.nome, e.grupoPadrao, loc))
    arq(`${g.id}/projetos.md`, projetosMd(g, loc))
    arq(`${g.id}/HANDOFF.md`, handoffMd(g, loc))
    arq(`${g.id}/${cat.arquivoLeiame}`, modeloLeiame(g.nome, loc))
  }
  return saida
}

/** Regras whose dependencies are not met are left out, with a note for the review screen. */
export function regrasAplicaveis(e: SetupEntrada): { ativas: RegraId[]; problemas: string[] } {
  const loc = e.locale, ativas: RegraId[] = [], problemas: string[] = []
  const marcadas = e.regras.map((r) => r.id)
  for (const id of marcadas) {
    const exige = REGRAS[id].exige
    const temSkill = (s: string) => e.skills.some((x) => x.id === s)
    const ok = exige === 'nada' || (exige === 'base' && !!e.base && (id !== 'memoria-viva' || temSkill('memoria-viva'))) || (exige === 'especialista' && e.especialistas.length > 0 && temSkill('chamar'))
    if (ok) ativas.push(id)
    else problemas.push(`${REGRAS[id].titulo[loc]}: ${loc === 'pt-BR' ? 'exige' : 'requires'} ${exigeTexto(id, loc)}`)
  }
  return { ativas, problemas }
}

/**
 * Builds the plan. `existe(alvo)` probes the team folder (omit it for a purely in-memory plan); `existentes` are the bot names
 * already in Orca. The hash covers the content and commands only, so it does not change when files appear on disk.
 */
export async function montaPlano(bruto: unknown, ctx: { existe?: (alvo: string) => Promise<boolean>; existentes?: string[]; agentePadrao?: string; destinosSkills?: Destino[] } = {}): Promise<Plano> {
  const e = validaEntrada(bruto)
  const cat = t(e.locale)
  const arquivos = arquivosDoPlano(e)
  const { ativas, problemas } = regrasAplicaveis(e)
  const existe = ctx.existe ?? (async () => false)
  const operacoes: OperacaoPlano[] = []
  for (const a of arquivos) operacoes.push({ alvo: a.alvo, tipo: a.tipo, estado: await existe(a.alvo) ? 'mantido' : 'novo' })
  for (const x of e.especialistas) { const alvo = `${x.grupo}/personas/${x.id}.md`; operacoes.push({ alvo, tipo: 'especialista', estado: await existe(alvo) ? 'mantido' : 'novo' }) }
  const ofertas = ofertasDoPlano(e, ctx.existentes ?? [], ctx.agentePadrao ?? '')
  const regras = ativas.concat(REGRA_IDS.filter((id) => e.regras.some((r) => r.id === id) && !ativas.includes(id))).map((id) => {
    const g = e.grupos[0]
    const texto = textoDaRegra(id, e, g)
    if (texto === null) throw new Error(cat.setupRegraInvalida(id))
    return { id, titulo: REGRAS[id].titulo[e.locale], texto, exige: exigeTexto(id, e.locale) }
  })
  if (e.regras.some((r) => r.texto !== undefined)) for (const r of e.regras) if (textoDaRegra(r.id, e, e.grupos[0]) === null) throw new Error(cat.setupRegraInvalida(r.id))
  const soul = e.bots.length && ativas.length ? e.grupos.flatMap((g) => {
    const filtrada = { ...e, regras: e.regras.filter((r) => ativas.includes(r.id)) }
    const texto = blocoSoul(filtrada, g)
    return texto ? ofertas.filter((o) => o.grupo === g.id).map((o) => ({ bot: o.bot, grupo: g.id, texto })) : []
  }) : []
  const globais = await planoGlobais(e, ctx.destinosSkills ?? [])
  const miolo = { v: VERSAO_MODELOS, a: arquivos.map((a) => [a.alvo, a.tipo, sha(a.conteudo)]), x: e.especialistas.map((x) => [x.grupo, x.id, sha(x.contexto + x.funcao + x.quando)]), o: ofertas.map((o) => o.comando), s: soul.map((s) => [s.bot, sha(s.texto)]), r: ativas, g: globais.map((x) => [x.alvo, sha(x.conteudo)]) }
  return { hash: sha(JSON.stringify(miolo)), operacoes, ofertas, regras, soul, problemas, skillsGlobais: globais.map(({ conteudo: _c, caminho: _p, ...x }) => x), destinosSkills: (ctx.destinosSkills ?? []).map((d) => d.mostrar + (d.link ? ' (link)' : '')) }
}

/** Skills to install for the agents: only with a team folder (the pointer sends there) and the person's choice. */
export async function planoGlobais(e: SetupEntrada, destinos: Destino[]) {
  if (!e.base || !e.skillsGlobais?.instalar || !destinos.length) return []
  const ids = e.skills.map((s) => s.id).filter((id) => id === 'memoria-viva' || e.especialistas.length > 0)
  return planoSkillsGlobais(ids.map((id) => ({ id, texto: textoGlobal(id, textoDaSkill(id, e), e.base, e.skillsGlobais!.modo, e.locale) })), destinos)
}

/** Writes the folders and files of the plan. Never overwrites: an existing file is reported as `mantido`. */
export async function aplicarPasta(e: SetupEntrada): Promise<ItemResultado[]> {
  const cat = t(e.locale), base = e.base, resultado: ItemResultado[] = []
  if (!base) return resultado
  try {
    await seguro(base)
    const itens = arquivosDoPlano(e)
    // Preflight: nothing is written when any target is blocked (a file where a folder must go, or a link on the way).
    const bloqueados: ItemResultado[] = []
    for (const a of itens) {
      if (bloqueados.some((b) => a.alvo.startsWith(b.alvo + '/'))) continue
      try {
        const st = await lstat(await seguro(base, ...(a.alvo ? a.alvo.split('/') : []))).catch((err) => { if ((err as { code?: string }).code === 'ENOENT') return null; throw err })
        if (st && (a.tipo === 'pasta') !== st.isDirectory()) bloqueados.push({ alvo: a.alvo || '.', estado: 'bloqueado', motivo: a.tipo === 'pasta' ? cat.prepararArquivoNoLugar(a.alvo || base) : cat.pastaNaoEhPasta })
      } catch (err) { bloqueados.push({ alvo: a.alvo || '.', estado: 'bloqueado', motivo: traduzErroDeDisco(err) ?? (err instanceof Error ? err.message : cat.setupNaoGravou) }) }
    }
    if (bloqueados.length) return bloqueados
    for (const a of itens) {
      const partes = a.alvo ? a.alvo.split('/') : []
      const p = await seguro(base, ...partes)
      const st = await lstat(p).catch(() => null)
      if (a.tipo === 'pasta') {
        if (st && !st.isDirectory()) { resultado.push({ alvo: a.alvo || '.', estado: 'bloqueado', motivo: cat.prepararArquivoNoLugar(a.alvo || base) }); continue }
        if (!st) { await mkdir(p, { recursive: true }); resultado.push({ alvo: a.alvo || '.', estado: 'criado' }) } else resultado.push({ alvo: a.alvo || '.', estado: 'igual' })
        continue
      }
      try { await writeFile(p, a.conteudo, { flag: 'wx' }); resultado.push({ alvo: a.alvo, estado: 'criado' }) } catch (err) {
        if ((err as { code?: string }).code !== 'EEXIST') throw err
        resultado.push({ alvo: a.alvo, estado: 'mantido', motivo: cat.setupMantido })
      }
    }
    await mkdir(await seguro(...partesDados(base)), { recursive: true })
  } catch (err) {
    const msg = traduzErroDeDisco(err)
    throw msg ? new Error(msg) : err
  }
  return resultado
}

/** Creates the chosen specialists through the same safe path as "Create specialist" (persona, memory and equipe.md row). Needs the groups in the active configuration. */
export async function aplicarEspecialistas(e: SetupEntrada): Promise<ItemResultado[]> {
  const resultado: ItemResultado[] = []
  if (!e.base) return resultado
  for (const x of e.especialistas) {
    const alvo = `${x.grupo}/personas/${x.id}.md`
    const existe = await lstat(await seguro(e.base, x.grupo, 'personas', `${x.id}.md`)).then(() => true, () => false)
    if (existe) { resultado.push({ alvo, estado: 'mantido', motivo: t(e.locale).setupMantido }); continue }
    const r = await criar(e.base, { lado: x.grupo, nome: x.nome, funcao: x.funcao, quando: x.quando, contexto: x.contexto, grupo: e.grupoPadrao })
    resultado.push(r.ok ? { alvo, estado: 'criado' } : { alvo, estado: 'erro', motivo: r.erro ?? t(e.locale).setupNaoGravou })
  }
  return resultado
}

/** Config fields the setup owns (groups, folder, default group, features); the rest of the saved configuration is kept. */
export function configDoSetup(e: SetupEntrada): Record<string, unknown> {
  const c = configAtual()
  return {
    ...c, baseDir: e.base, usuario: e.usuario || c.usuario,
    lados: e.grupos.map((g) => ({ id: g.id, nome: g.nome, emoji: g.emoji, pistas: [g.id.toUpperCase()] })),
    padroes: { ...c.padroes, grupo: e.grupoPadrao },
    recursos: { ...c.recursos, diario: true }
  }
}
