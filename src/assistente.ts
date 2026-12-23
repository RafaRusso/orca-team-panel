// Worker-side logic for the setup assistant: validates team folders, saves config, and prepares folder structure.
// Safety invariant: never overwrites existing files and keeps all writes inside the chosen base folder via seguro().
import { lstat, mkdir, readdir, stat, unlink, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { caminhoBaseValido, configAtual, localeAtual, normalizaBase, partesDados } from './config'
import { mensagemDeDisco, traduzErroDeDisco } from './erros'
import { seguro } from './criar'
import { t } from './i18n'
import { CONFIG_PADRAO, LIMITES, PASTA_DADOS, SEM_LADO } from './padroes'
import { modeloEquipe, modeloLeiame, T } from './textos'
import type { EstadoGeral, PastaValidada } from './protocol'

/** Current assistant and configuration state. `existe`: whether a config file already exists on disk. */
export async function estadoGeral(existe: boolean): Promise<EstadoGeral> {
  const c = configAtual()
  const loc = localeAtual()
  const cat = t(loc)
  const baseOk = c.baseDir ? await stat(c.baseDir).then((s) => s.isDirectory(), () => false) : true
  const configurado = existe && c.assistente.concluido && baseOk
  const aviso = existe && c.assistente.concluido && !baseOk ? cat.baseSumiu(c.baseDir) : undefined
  return {
    configurado, passo: c.assistente.passo, soOrca: !c.baseDir, baseOk, localeEfetivo: loc, ...(aviso ? { aviso } : {}),
    config: {
      idioma: c.idioma,
      usuario: c.usuario,
      baseDir: c.baseDir,
      lados: c.lados.map((l) => ({ ...l, pistas: [...l.pistas] })),
      bots: { ...c.bots },
      padroes: { ...c.padroes },
      recursos: { ...c.recursos },
      pastas: { ...c.pastas },
      funcoes: { ...c.funcoes },
      imagens: { ...c.imagens }
    },
    sugestao: join(homedir(), 'Documents', cat.pastaSugerida).replace(/\\/g, '/')
  }
}

/** Validates user-submitted config before persisting (limpaConfig only sanitizes silently). Returns error string or null. */
export function erroDaConfig(bruto: unknown): string | null {
  const b = (bruto && typeof bruto === 'object' ? bruto : {}) as Record<string, unknown>
  if (b.lados !== undefined) {
    if (!Array.isArray(b.lados) || !b.lados.length) return T.ladoNomeVazio
    if (b.lados.length > LIMITES.lados) return T.ladosDemais(LIMITES.lados)
    const vistos = new Set<string>()
    for (const l of b.lados) {
      const o = (l && typeof l === 'object' ? l : {}) as Record<string, unknown>
      if (typeof o.id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(o.id) || o.id === SEM_LADO) return T.ladoIdInvalido
      if (vistos.has(o.id)) return T.ladoRepetido
      vistos.add(o.id)
      if (typeof o.nome !== 'string' || !o.nome.trim() || o.nome.length > LIMITES.nomeLado) return T.ladoNomeVazio
    }
  }
  if (typeof b.baseDir === 'string' && b.baseDir.trim()) return caminhoBaseValido(b.baseDir)
  return null
}

/** Inspects an existing team folder without mutating it, proposing matching sides and storage layout. */
export async function propostaDaBase(caminho: string): Promise<{ lados: { id: string; nome: string; emoji: string; pistas: string[] }[]; pastas: { dados: string; painel: string; retratos: string; extensao: string } } | null> {
  const lados: { id: string; nome: string; emoji: string; pistas: string[] }[] = []
  for (const n of await readdir(caminho).catch(() => [] as string[])) {
    if (/^[a-z0-9-]{1,40}$/.test(n) && n !== SEM_LADO && await stat(join(caminho, n, 'equipe.md')).then((s) => s.isFile(), () => false)) lados.push({ id: n, nome: n[0].toUpperCase() + n.slice(1), emoji: '', pistas: [n.toUpperCase()] })
  }
  if (!lados.length) return null
  const existe = (...p: string[]) => stat(join(caminho, ...p)).then(() => true, () => false)
  const antigo = (await existe('ferramentas', 'equipe-painel.json')) || (await existe('ferramentas', 'retratos'))
  const novo = (await existe(PASTA_DADOS)) && !antigo
  let extensao = novo ? CONFIG_PADRAO.pastas.extensao : '.png'
  if (antigo && !(await existe('ferramentas', 'retratos'))) extensao = CONFIG_PADRAO.pastas.extensao
  const pastas = antigo ? { dados: 'ferramentas', painel: 'equipe-painel.json', retratos: 'retratos', extensao } : { dados: PASTA_DADOS, painel: CONFIG_PADRAO.pastas.painel, retratos: CONFIG_PADRAO.pastas.retratos, extensao: CONFIG_PADRAO.pastas.extensao }
  return { lados, pastas }
}

/** Real write check: creates and deletes a temporary probe file (`access` misses Windows ACLs). */
export async function testeDeEscrita(dir: string): Promise<void> {
  const f = join(dir, `.equipe-teste-${randomUUID()}.tmp`)
  await writeFile(f, 'x', { flag: 'wx' })
  await unlink(f)
}

/** Validates whether a folder can be used as a team base (exists + writable, or creatable under nearest existing parent). */
export async function validarPasta(caminho: string, teste: (dir: string) => Promise<void> = testeDeEscrita): Promise<PastaValidada & { ladosEncontrados?: string[] }> {
  const invalido = (motivo: string): PastaValidada => ({ ok: false, estado: 'invalida', motivo })
  const erro = typeof caminho === 'string' && caminho.trim() ? caminhoBaseValido(caminho) : T.pastaVazia
  if (erro) return invalido(erro)
  caminho = normalizaBase(caminho)
  let st
  try { st = await lstat(caminho) } catch (e) {
    if ((e as { code?: string }).code !== 'ENOENT') return invalido(mensagemDeDisco(e))
    let pai = dirname(caminho)
    while (pai !== dirname(pai) && !(await lstat(pai).then(() => true, () => false))) pai = dirname(pai)
    try {
      const stPai = await lstat(pai)
      if (stPai.isSymbolicLink()) return invalido(T.pastaLink)
      if (!stPai.isDirectory()) return invalido(T.pastaNaoEhPasta)
      await teste(pai)
    } catch (e2) { return invalido(mensagemDeDisco(e2)) }
    return { ok: true, estado: 'nova' }
  }
  if (st.isSymbolicLink()) return invalido(T.pastaLink)
  if (!st.isDirectory()) return invalido(T.pastaNaoEhPasta)
  try { await teste(caminho) } catch (e) { return invalido(mensagemDeDisco(e)) }
  const ladosEncontrados: string[] = []
  for (const n of await readdir(caminho).catch(() => [] as string[])) {
    if (/^[a-z0-9-]{1,40}$/.test(n) && n !== SEM_LADO && await stat(join(caminho, n, 'equipe.md')).then((s) => s.isFile(), () => false)) ladosEncontrados.push(n)
  }
  const proposta = ladosEncontrados.length ? await propostaDaBase(caminho) : null
  return { ok: true, estado: 'existente', temEquipe: ladosEncontrados.length > 0, ladosEncontrados, ...(proposta ? { layout: proposta.pastas } : {}) }
}

/**
 * Idempotently prepares the configured team folder structure (one subfolder per side with equipe.md, personas/, memoria/, diario/).
 * Never overwrites existing files.
 */
export async function prepararBase(alvo?: { caminho: string; lados: { id: string; nome: string }[] }): Promise<string[]> {
  const c = configAtual(), loc = localeAtual(), cat = t(loc)
  // With an explicit target the folder is prepared before the configuration is saved (nothing is persisted if it fails).
  if (alvo) { const invalido = caminhoBaseValido(alvo.caminho); if (invalido) throw new Error(invalido) }
  const base = alvo ? normalizaBase(alvo.caminho) : c.baseDir
  const lados = alvo ? alvo.lados : c.lados
  if (!base) throw new Error(cat.semBase)
  const feitos: string[] = []
  try {
    const pasta = async (...partes: string[]) => {
      const p = await seguro(base, ...partes)
      const st = await lstat(p).catch(() => null)
      if (st && !st.isDirectory()) throw new Error(cat.prepararArquivoNoLugar(partes.join('/') || base))
      if (!st) { await mkdir(p, { recursive: true }); feitos.push(partes.join('/') || '.') }
    }
    const arquivo = async (conteudo: string, ...partes: string[]) => {
      const p = await seguro(base, ...partes)
      try { await writeFile(p, conteudo, { flag: 'wx' }); feitos.push(partes.join('/')) } catch (e) { if ((e as { code?: string }).code !== 'EEXIST') throw e }
    }
    await pasta()
    for (const l of lados) {
      await pasta(l.id)
      for (const sub of ['personas', 'memoria', 'diario']) await pasta(l.id, sub)
      await arquivo(modeloEquipe(l.nome, c.padroes.grupo, loc), l.id, 'equipe.md')
      await arquivo(modeloLeiame(l.nome, loc), l.id, cat.arquivoLeiame)
    }
    await mkdir(await seguro(...partesDados(base)), { recursive: true })
  } catch (e) {
    const msg = traduzErroDeDisco(e)
    throw msg ? new Error(msg) : e
  }
  return feitos
}
