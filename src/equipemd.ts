// Pure Markdown transformations for equipe.md.
// Specialist ids (`**ana**`) never change here so logs, personas, and memory files stay linked.
// Preserves original line endings (LF or CRLF).
import { configAtual } from './config'
import { exige } from './criar'
import { localeEfetivo, t } from './i18n'

/** Group name for a specialist table placed before the first `## ` heading. */
export const GRUPO_PADRAO = () => configAtual().padroes.grupo

type Doc = { linhas: string[]; finais: string[]; nl: string }
function abre(texto: string): Doc {
  const nl = texto.includes('\r\n') ? '\r\n' : '\n'
  return { linhas: texto.split(/\r?\n/), finais: texto.match(/\r?\n/g) ?? [], nl }
}
const fecha = (d: Doc) => d.linhas.map((l, k) => l + (k === d.linhas.length - 1 ? '' : d.finais[k] ?? d.nl)).join('')
const insere = (d: Doc, i: number, ...novas: string[]) => { d.linhas.splice(i, 0, ...novas); d.finais.splice(i, 0, ...novas.map(() => d.nl)) }
const tira = (d: Doc, i: number) => { d.linhas.splice(i, 1); d.finais.splice(Math.min(i, d.finais.length - 1), 1) }
const celulas = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())
const mesmo = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
const SEPARADOR = /^\|\s*:?-/
const LINHA_ID = /^\|\s*\*\*([a-z0-9-]+)\*\*/i
/** Bilingual first-column headers recognized as specialist tables (PT-BR + EN). */
const CABECALHOS = new Set(['quem', 'id', 'persona', 'especialista', 'who', 'specialist', 'member', 'name'])

export type Campos = { funcao?: string; quando?: string; grupo?: string }

type Tabela = { ini: number; fim: number; cab: string[]; especialista: boolean; secao: number; grupo: string }
type Grupo = { nome: string; secao: number; tabelas: Tabela[] }

function tabelas(ls: string[]): Tabela[] {
  const saida: Tabela[] = []
  let secao = -1, cerca = false
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i]
    if (/^\s*```/.test(l)) { cerca = !cerca; continue }
    if (cerca) continue
    if (l.startsWith('## ')) { secao = i; continue }
    if (!l.startsWith('|') || !SEPARADOR.test(ls[i + 1] ?? '')) continue
    let fim = i + 2
    while (ls[fim]?.startsWith('|')) fim++
    const cab = celulas(l)
    const especialista = CABECALHOS.has((cab[0] ?? '').toLowerCase()) || ls.slice(i + 2, fim).some((r) => LINHA_ID.test(r))
    saida.push({ ini: i, fim, cab, especialista, secao, grupo: secao >= 0 ? ls[secao].slice(3).trim() : GRUPO_PADRAO() })
    i = fim - 1
  }
  return saida
}

function gruposDe(ls: string[]): Grupo[] {
  const saida: Grupo[] = []
  for (const t of tabelas(ls).filter((x) => x.especialista)) {
    const g = saida.find((x) => x.secao === t.secao)
    if (g) g.tabelas.push(t); else saida.push({ nome: t.grupo, secao: t.secao, tabelas: [t] })
  }
  return saida
}
const nomes = (gs: Grupo[]) => gs.map((g) => g.nome).join(', ') || t(localeEfetivo()).nenhum
export const grupoVale = () => t(localeEfetivo()).grupoVale

/** Returns insertion index and column count for a specialist group table, or null if absent. */
export function tabelaDoGrupo(ls: string[], nome: string): { fim: number; colunas: number } | null {
  const tab = gruposDe(ls).find((g) => mesmo(g.nome, nome))?.tabelas[0]
  return tab ? { fim: tab.fim, colunas: tab.cab.length } : null
}

/** Updates role, "call when", and group for row `**id**`, preserving all columns. */
export function editaMembro(texto: string, id: string, c: Campos): string {
  const cat = t(localeEfetivo())
  const d = abre(texto), re = new RegExp('^\\|\\s*\\*\\*' + id + '\\*\\*', 'i')
  const achados: { t: Tabela; k: number }[] = []
  for (const tab of tabelas(d.linhas).filter((x) => x.especialista)) for (let k = tab.ini + 2; k < tab.fim; k++) if (re.test(d.linhas[k])) achados.push({ t: tab, k })
  exige(achados.length > 0, cat.equipemdNaoEstaNaTabela)
  exige(achados.length === 1, cat.equipemdIdDuplicado(id, achados.length))
  const { t: tab, k } = achados[0]
  const cs = celulas(d.linhas[k])
  exige(cs.length >= 2, cat.equipemdLinhaNaoReconhecida)
  if (c.funcao !== undefined) cs[0] = `**${id}** · ${c.funcao}`
  if (c.quando !== undefined) cs[1] = c.quando
  const linha = (n: number) => { const x = [...cs]; while (x.length < n) x.push('—'); return '| ' + x.join(' | ') + ' |' }
  if (c.grupo === undefined || mesmo(c.grupo, tab.grupo)) {
    d.linhas[k] = linha(0)
    return fecha(d)
  }
  tira(d, k)
  const destino = gruposDe(d.linhas).find((g) => mesmo(g.nome, c.grupo!))
  if (destino) {
    const t2 = destino.tabelas[0]
    insere(d, t2.fim, linha(t2.cab.length))
    return fecha(d)
  }
  exige(!d.linhas.some((l) => l.startsWith('## ') && mesmo(l.slice(3), c.grupo!)),
    cat.equipemdSecaoSemTabela(c.grupo!, nomes(gruposDe(d.linhas))))
  const cab = [...tab.cab]
  while (cab.length < cs.length) cab.push(cat.colunaExtra(cab.length + 1))
  insere(d, d.linhas.length, '', '## ' + c.grupo, '', '| ' + cab.join(' | ') + ' |', '|' + '---|'.repeat(cab.length), linha(cab.length), '')
  return fecha(d)
}

/** Renames `## de` to `## para` in place without merging two existing groups. */
export function renomeiaGrupo(texto: string, de: string, para: string): string {
  const cat = t(localeEfetivo())
  const d = abre(texto), gs = gruposDe(d.linhas)
  const g = gs.find((x) => mesmo(x.nome, de))
  exige(g, cat.equipemdGrupoNaoEncontrado(nomes(gs)))
  exige(!gs.some((x) => x !== g && mesmo(x.nome, para)), cat.equipemdGrupoJaExiste)
  exige(!d.linhas.some((l, i) => l.startsWith('## ') && i !== g.secao && mesmo(l.slice(3), para)), cat.equipemdSecaoJaExiste)
  if (g.secao >= 0) d.linhas[g.secao] = '## ' + para
  else insere(d, g.tabelas[0].ini, '## ' + para, '')
  return fecha(d)
}

/** Specialist group names in file order (non-specialist sections are ignored). */
export function listaGrupos(texto: string): string[] {
  const nomesVistos: string[] = []
  for (const g of gruposDe(texto.split(/\r?\n/))) if (!nomesVistos.some((n) => mesmo(n, g.nome))) nomesVistos.push(g.nome)
  return nomesVistos
}

/** Whether `**id**` has a row in any specialist table. */
export function temLinha(texto: string, id: string): boolean {
  const ls = texto.split(/\r?\n/), re = new RegExp('^\\|\\s*\\*\\*' + id + '\\*\\*', 'i')
  return tabelas(ls).some((tab) => tab.especialista && ls.slice(tab.ini + 2, tab.fim).some((l) => re.test(l)))
}

/** Finds specialists mentioned in bold (`**id**`) outside tables within a group section. */
export function grupoPorMencao(texto: string): Map<string, string> {
  const ls = texto.split(/\r?\n/), mapa = new Map<string, string>()
  for (const g of gruposDe(ls)) {
    if (g.secao < 0) continue
    let fim = g.secao + 1
    while (fim < ls.length && !ls[fim].startsWith('## ')) fim++
    for (const l of ls.slice(g.secao + 1, fim)) {
      if (l.startsWith('|')) continue
      for (const m of l.matchAll(/\*\*([a-z0-9-]+)\*\*/gi)) if (!mapa.has(m[1].toLowerCase())) mapa.set(m[1].toLowerCase(), g.nome)
    }
  }
  return mapa
}

/** Maps specialist id -> group name. */
export function grupoDosMembros(texto: string): Map<string, string> {
  const ls = texto.split(/\r?\n/), mapa = new Map<string, string>()
  for (const tab of tabelas(ls).filter((x) => x.especialista)) for (let k = tab.ini + 2; k < tab.fim; k++) {
    const m = LINHA_ID.exec(ls[k]); if (m && !mapa.has(m[1].toLowerCase())) mapa.set(m[1].toLowerCase(), tab.grupo)
  }
  return mapa
}

/** Appends a new empty group section and specialist table in the active locale. */
export function criaGrupo(texto: string, nome: string): string {
  const cat = t(localeEfetivo())
  const d = abre(texto)
  exige(!listaGrupos(texto).some((g) => mesmo(g, nome)) && !d.linhas.some((l) => l.startsWith('## ') && mesmo(l.slice(3), nome)), cat.equipemdGrupoJaExiste)
  const [c1, c2] = cat.cabecalhoTabela
  const novas = ['## ' + nome, '', `| ${c1} | ${c2} |`, '|---|---|', '']
  if (d.linhas[d.linhas.length - 1].trim()) novas.unshift('')
  d.linhas.push(...novas); d.finais.push(...novas.map(() => d.nl))
  return fecha(d)
}
