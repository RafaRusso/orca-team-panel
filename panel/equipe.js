// Team Panel UI. All data comes from the worker; every external string passes through `t()` before becoming HTML.
import { agenteDe, agrupaFluxo, estadoDe, liga, linhas, origem, situacao } from './fluxo.js'
import { edicao } from './editar.js'
import { agrupa, papel } from './grupos.js'
import { assistente } from './assistente.js'
import { fotoGrande } from './fotos.js'
import { PADROES } from './padroes.js'
import { alterna, compoe, MAX_RESPOSTA, telaResposta } from './resposta.js'
import { criaSetup } from './setup.js'
import { criaManutencao } from './manutencao.js'
import { detectaLocale, getLocale, resolveLocale, setLocale, T } from './textos.js'
const api = window.orca
const vista = document.getElementById('vista')
const resumo = document.getElementById('resumo')
const recado = document.getElementById('recado')
const t = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
/** Bot accent color by position in Orca's list (up to 8 colors, then cycles). Nothing hardcoded by name. */
const corDe = (id) => { const i = (dados?.membros ?? []).filter((m) => m.bot).findIndex((m) => m.id === id); return i < 0 ? '' : 'c' + (i % PADROES.cores) }

let lado = 'tudo', modo = 'fluxo', dados = null, tela = { nome: 'equipe' }, ultimoHtml = '', falha = ''
/** Pending bot questions read from Orca ("Needs you" items), reply error shown only after a manual refresh, and items already answered here. */
let perguntas = [], perguntasErro = '', lendoPerguntas = false
const respondidas = new Set()
const perguntaDoBot = (id) => perguntas.find((p) => p.botId === id)
/** Indicator on a bot's card: a pending question, or one already answered while the item still waits for the bot. */
function marcaDe(m) {
  const ps = m.bot ? perguntas.filter((p) => p.botId === m.id) : []
  if (!ps.length) return ''
  const resp = ps.every((p) => respondidas.has(p.item)), txt = t(resp ? T.respondidaMarca : T.marcaPergunta)
  return `<span class="marca-pergunta${resp ? ' respondida' : ''}" role="img" aria-label="${txt}" title="${txt}">?</span>`
}
const fotos = Object.create(null), chaves = Object.create(null)
try { lado = localStorage.getItem('lado') || 'tudo'; modo = localStorage.getItem('modo') || 'fluxo' } catch { /* no storage: start on All */ }

// Pixel art: images up to imagemPixelAte px wide render with nearest-neighbor scaling.
document.addEventListener('load', (e) => { const i = e.target; if (i?.tagName === 'IMG' && i.classList.contains('retrato')) i.classList.toggle('px', (dados?.imagemPixelAte ?? 0) > 0 && i.naturalWidth > 0 && i.naturalWidth <= dados.imagemPixelAte) }, true)
/** Worker photo, emoji, or initial letter. No images are bundled in the panel. */
/** Photo cache key: a bot has one photo; a specialist has one per group (identity is group + id). */
const fk = (m) => !m?.id ? '' : m.id === 'voce' || m.bot || !m.lado ? m.id : `${m.lado}/${m.id}`
function retrato(m) {
  if (fotos[fk(m)]) return `<img class="retrato foto" src="${fotos[fk(m)]}" alt="">`
  return `<div class="retrato sem" aria-hidden="true">${t(m.emoji || m.nome[0])}</div>`
}
function horaTimestamp(ms) {
  try { return new Intl.DateTimeFormat(getLocale(), { hour: '2-digit', minute: '2-digit' }).format(new Date(ms)) }
  catch { return new Date(ms).toTimeString().slice(0, 5) }
}
function hora(s) {
  const [d, h] = String(s ?? '').split(' ')
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d ?? '')
  const hm = /^(\d{2}):(\d{2})/.exec(h ?? '')
  if (!m) return String(s ?? '')
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), hm ? Number(hm[1]) : 0, hm ? Number(hm[2]) : 0)
  const n = new Date()
  const hoje = dt.getFullYear() === n.getFullYear() && dt.getMonth() === n.getMonth() && dt.getDate() === n.getDate()
  try {
    return new Intl.DateTimeFormat(getLocale(), hoje
      ? { hour: '2-digit', minute: '2-digit' }
      : { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(dt)
  } catch { return hoje ? (h ?? '') : `${d.slice(8)}/${d.slice(5, 7)} ${h ?? ''}`.trim() }
}
const noPc = (x) => x.pc && dados && x.pc.toLowerCase() !== dados.pc.toLowerCase() ? T.noPc(t(x.pc)) : ''
const ehUsuarioPadrao = (u) => !u || u === 'Você' || u === 'You'
const nomeUsuarioVisivel = (u) => {
  const limpo = String(u ?? '').trim()
  if (!limpo) return T.voce
  if ((getLocale() === 'en' && limpo === 'Você') || (getLocale() === 'pt-BR' && limpo === 'You')) return T.vocePadrao
  return limpo
}
const nomeLadoVisivel = (l) => {
  if (!l) return ''
  if (l.id === 'geral' && ((getLocale() === 'en' && l.nome === 'Geral') || (getLocale() === 'pt-BR' && l.nome === 'General'))) return T.padraoGrupo
  return l.nome
}
function traduzSituacao(s) {
  const base = String(s ?? '').replace(/ \(.*/, '').trim()
  const k = base.toLowerCase()
  if (k === 'em andamento' || k === 'in progress') return T.trabalhando
  if (k === 'concluído' || k === 'concluido' || k === 'done' || k === 'completed') return T.concluido
  if (k === 'aguardando' || k === 'waiting') return T.esperandoResposta
  return base
}

function cartaoBase(m) {
  const vivo = m.ativos.find((x) => !x.parado) ?? m.ativos[0]
  const pergunta = m.fluxo.find((x) => x.pergunta)
  const sit = situacao(m)
  const nome = t((m.emoji && fotos[fk(m)] ? m.emoji + ' ' : '') + m.nome)
  const chave = `data-retrato data-id="${t(m.id)}" data-lado-de="${t(m.lado)}"`
  const esperando = sit === 'espera'
  const tag = m.bot ? ` <i class="tipo">${T.bot}</i>` : ''
  if (!vivo && sit !== 'livre') {
    return `<button type="button" class="cartao ativo${esperando ? ' esquecido' : ''}" ${chave}>${retrato(m)}<div><b>${nome}</b>${tag}<span class="estado">${esperando ? T.esperandoResposta : T.trabalhando}${m.agenteBot ? ' · ' + t(m.agenteBot) : ''}</span><span class="tarefa">${t(pergunta ? `${pergunta.projeto}: ${pergunta.pergunta}` : T.aoVivoSemEntrada)}</span></div></button>`
  }
  if (!vivo) return `<button type="button" class="cartao folga" ${chave}>${retrato(m)}<b>${nome}</b>${tag}<span>${t(papel(m))}</span></button>`
  const mais = m.ativos.length > 1 ? T.maisAtivos(m.ativos.length - 1) : ''
  const texto = esperando ? T.esperandoResposta : vivo.parado && m.vivo !== 'trabalhando' ? T.semNoticia : T.trabalhando
  return `<button type="button" class="cartao ativo${esperando || vivo.parado ? ' esquecido' : ''}" ${chave}>${retrato(m)}<div><b>${nome}</b>${tag}<span class="estado">${texto} · ${t(agenteDe(m, vivo))}</span><span class="tarefa">${t(vivo.projeto)}: ${t(vivo.titulo)}</span><span>${t(T.desde(hora(vivo.inicio)))}${t(mais)}${noPc(vivo)}</span></div></button>`
}

/** Section listing the bots' pending questions; empty (and invisible) when none are pending. */
function blocoPerguntas() {
  const visiveis = perguntas.filter((p) => { const m = dados.membros.find((x) => x.bot && x.id === p.botId); return lado === 'tudo' || (m && m.lado === lado) })
  let h = ''
  if (visiveis.length) h += `<section class="perguntas-bot"><h2>${t(T.perguntasBot(visiveis.length))}</h2>${visiveis.map((p) => {
    const m = dados.membros.find((x) => x.bot && x.id === p.botId) ?? { id: p.botId, nome: p.botNome }
    return `<button type="button" class="pergunta" data-responder="${t(p.item)}">${retrato(m)}<span><b>${t(p.questoes[0]?.pergunta || p.titulo)}</b><span class="detalhe">${t(p.botNome)} · ${t(respondidas.has(p.item) ? T.respondidaMarca : T.marcaPergunta)}</span></span></button>`
  }).join('')}</section>`
  if (perguntasErro) h += `<p class="detalhe" role="status">${t(perguntasErro)}</p>`
  return h
}
const cartao = (m) => cartaoBase(m).replace(/<\/button>$/, () => `${marcaDe(m)}</button>`)

/** Display name of a side from configuration, or localized "No side". */
const nomeLado = (id) => {
  if (id === 'sem') return T.semLado
  const l = dados?.lados?.find((x) => x.id === id)
  return l ? nomeLadoVisivel(l) : id
}
const avisoLeitura = () => dados?.aviso ? `<p class="detalhe" role="status">${t(dados.aviso)}</p>` : ''
function estadoVazio() {
  return `<section class="vazio" role="status"><h2>${t(T.vazioTitulo)}</h2><p>${t(T.vazioTexto)}</p><p class="detalhe">${t(T.vazioDica)}</p><div class="vazio-acoes"><button type="button" class="acao-primaria" data-atualizar>${t(T.atualizar)}</button><button type="button" data-configurar>${t(T.configurar)}</button><button type="button" data-montar>${t(T.su.montar)}</button></div></section>`
}
/** Orca-only mode: the create buttons stay visible but disabled, with a short hint and a shortcut to Configure. */
const botoesSemPasta = () => `<span class="novos-sem-pasta"><button type="button" class="cartao novo" disabled aria-disabled="true" title="${t(T.novoSemPasta)}">${t(T.novoEspecialista)}</button> <button type="button" class="cartao novo" disabled aria-disabled="true" title="${t(T.novoSemPasta)}">${t(T.novoGrupo)}</button><span class="detalhe" role="note">${t(T.novoSemPasta)} <button type="button" data-configurar>${t(T.configurar)}</button></span></span>`
function equipe() {
  let h = avisoLeitura()
  if (dados.soOrca && !dados.membros.length) return h + estadoVazio()
  h += blocoPerguntas()
  if (dados.soOrca) h += `<p class="detalhe" role="status">${t(T.soOrcaAviso)}</p>`
  const lados = [...(dados.lados ?? []).map((l) => ({ ...l, nome: nomeLadoVisivel(l) })), ...(dados.membros.some((m) => m.lado === 'sem') ? [{ id: 'sem', nome: T.semLado }] : [])]
  for (const l of lados) {
    if (l.id === 'sem' ? lado !== 'tudo' : lado !== 'tudo' && lado !== l.id) continue
    const titulo = lados.length > 1 || l.id === 'sem' ? `<h2>${l.emoji ? t(l.emoji) + ' ' : ''}${t(l.nome)}</h2>` : ''
    h += l.id === 'sem' ? `${titulo}<p class="detalhe">${t(T.semLadoAviso)}</p>` : `${titulo}
      ${dados.soOrca ? botoesSemPasta() : `<button class="cartao novo" data-novo="${t(l.id)}">${t(T.novoEspecialista)}</button> <button class="cartao novo" data-novo-grupo="${t(l.id)}">${t(T.novoGrupo)}</button>`}`
    for (const { nome, ms, real } of agrupa(dados.membros.filter(m => m.lado === l.id), dados.grupos?.[l.id] ?? [])) {
      h += `<section class="grupo-caixa" data-grupo-caixa="${t(nome)}"><h3${real ? ` data-grupo="${t(real)}" data-lado-grupo="${t(l.id)}" tabindex="0"` : ''}>${t(nome)}</h3>${ms.length ? '' : `<p class="detalhe grupo-vazio">${t(T.grupoVazio)}</p>`}<div class="grade">${ms.map(cartao).join('')}</div></section>`
    }
  }
  return h
}

const rotulo = (e) => e === 'espera' ? T.espera : e === 'vivo' ? T.trabalhando : e === 'parado' ? T.semNoticia : T.livre
const quemAtivou = (x) => dados?.usuario && x.chamadoPor?.trim().toLowerCase() === dados.usuario.toLowerCase() ? T.voce : x.chamadoPor || T.naoRegistrado
function noBase({ m, x, filhos = [] }, extra) {
  const e = estadoDe(m, x)
  const alvo = !m.bot && !x && m.vivoSessao ? `data-agente="${t(m.vivoSessao)}" data-persona="${t(m.id)}" data-nome="${t(m.nome)}"` : `data-id="${t(m.id)}" data-lado-de="${t(m.lado)}"${x ? ` data-arquivo="${t(x.arquivo)}"` : ''}`
  const info = x
    ? `<span class="estado">${t(!x.aberto && !x.pergunta ? T.concluido : rotulo(e))} · ${t(agenteDe(m, x))}</span><span class="tarefa">${t(x.projeto)}: ${t(x.titulo)}</span><span class="por">${T.ativadoPorAs(t(quemAtivou(x)), t(hora(x.inicio)))}${noPc(x)}${m.bot && m.fluxo.length > 1 ? t(T.maisEmAberto(m.fluxo.length - 1)) : ''}</span>`
    : `<span class="estado">${m.vivo === 'trabalhando' ? T.trabalhando : m.vivo === 'esperando' ? T.esperandoResposta : filhos.length ? T.acompanhando : T.livre}${m.agenteBot || m.vivoAgente ? ' · ' + t(m.agenteBot || m.vivoAgente) : ''}</span>${m.vivoTitulo && !m.bot ? `<span class="tarefa">${t(m.vivoTitulo)}</span>` : ''}`
  return `<div class="no ${m.bot ? 'bot' : 'worker'} ${e}" data-tipo="${m.bot ? 'bot' : 'worker'}" ${extra}>${retrato(m)}<span class="dados"><span class="nome"><button type="button" class="abre" data-conversa ${alvo} title="${t(T.verConversa)}">${t(m.nome)}</button><i class="tipo">${m.bot ? T.bot : T.worker}</i><span class="especialidade">${t(m.bot ? (m.funcao || T.botUm) : papel(m))}</span></span>${info}</span>${x ? `<button type="button" class="registro" ${alvo} aria-label="${t(T.verRegistroDe(m.nome))}">${t(T.registro)}</button>` : ''}</div>`
}

const no = (a, extra) => noBase(a, extra).replace(/<\/div>$/, () => `${marcaDe(a.m)}</div>`)

function fluxo() {
  const { ramos, soltos } = liga(dados.membros, lado, undefined, dados.usuario)
  const perguntas = dados.membros.filter((m) => lado === 'tudo' || m.lado === lado).flatMap((m) => m.fluxo.filter((x) => x.pergunta).map((x) => ({ m, x })))
  let h = ''
  const faltas = (dados.semRegistro ?? []).filter((s) => { const m = dados.membros.filter((x) => x.id === s.persona); return lado === 'tudo' || !m.length || m.some((x) => x.lado === lado) })
  if (faltas.length) h += `<section class="falta" role="alert"><h2>${t(T.semRegistro(faltas.length))}</h2>${faltas.map((s) => `<button type="button" class="pergunta" data-conversa data-agente="${t(s.id)}" data-nome="${t(s.nome)}" data-persona="${t(s.persona ?? '')}">${retrato(dados.membros.find((m) => m.id === s.persona) ?? { id: '', nome: s.nome })}<span><b>${t(s.nome)}</b><span class="detalhe">${t(s.titulo)} · ${t(s.agente)} · ${t(T.semRegistroDetalhe(horaTimestamp(s.desde)))}</span></span></button>`).join('')}</section>`
  h += avisoLeitura()
  h += blocoPerguntas()
  if (dados.conferido === false) h += `<p class="detalhe" role="status">${t(T.naoConferi)}</p>`
  if (!dados.membros.length && !faltas.length && !perguntas.length) return h + estadoVazio()
  if (perguntas.length) h += `<section class="esperando"><h2>${t(T.esperandoVoce(perguntas.length))}</h2>${perguntas.map(({ m, x }) => {
    const dono = m.bot ? null : dados.membros.find((o) => o.bot && o.id === x.chamadoPor.toLowerCase())
    const chat = m.bot ? m.nome : dono?.nome ?? ''
    return `<button type="button" class="pergunta" data-conversa data-id="${t((dono ?? m).id)}" data-lado-de="${t((dono ?? m).lado)}"${dono ? '' : ` data-arquivo="${t(x.arquivo)}"`}>${retrato(m)}<span><b>${t(x.pergunta)}</b><span class="detalhe">${t(m.nome)} · ${t(x.projeto)}${chat ? t(T.cliqueVerConversaCom(chat)) : ''}</span></span></button>`
  }).join('')}</section>`
  const filho = (f, pai, cor, i) => no(f, `data-no="${t(pai || 'solto')}-w${i}" data-pai="${t(pai)}" data-estado="${t(estadoDe(f.m, f.x))}" data-cor="${t(cor)}"`)
  h += `<div class="fluxo"><svg aria-hidden="true"></svg><div class="no voce" data-no="voce" data-tipo="voce">${fotos.voce ? `<img class="retrato foto" src="${fotos.voce}" alt="">` : `<div class="retrato sem" aria-hidden="true">🙂</div>`}<b>${t(nomeUsuarioVisivel(dados.usuario))}</b></div><div class="ramos">`
  let k = 0
  const ladosVisiveis = (dados.lados ?? []).map((l) => ({ ...l, nome: nomeLadoVisivel(l) }))
  const gruposFluxo = agrupaFluxo({ ramos, soltos }, ladosVisiveis)
  const temSem = dados.membros.some((m) => m.lado === 'sem')
  const comTitulo = lado === 'tudo' && (ladosVisiveis.length > 1 || temSem || gruposFluxo.length > 1)
  for (const g of gruposFluxo) {
    h += `<section class="grupo-fluxo${comTitulo ? ' com-titulo' : ''}" data-lado-fluxo="${t(g.lado)}" aria-label="${t(g.titulo)}">${comTitulo ? `<h3 class="grupo-titulo">${t(g.titulo)}</h3>` : ''}`
    for (const r of g.ramos) {
      h += `<div class="ramo">${no(r, `data-no="${t(r.m.id)}" data-pai="${t(r.pais.join(' '))}" data-estado="${t(r.estado)}" data-estados="${t(JSON.stringify(r.estados))}" data-cor="${t(corDe(r.m.id))}"`)}<div class="filhos">${r.filhos.map((f, i) => filho(f, r.m.id, corDe(r.m.id), i)).join('')}</div></div>`
    }
    h += g.soltos.map((f) => `<div class="ramo">${filho(f, f.x && origem(f.x.chamadoPor) === 'voce' ? 'voce' : '', '', k++)}<div class="filhos"></div></div>`).join('')
    h += '</section>'
  }
  h += `</div></div><p class="detalhe legenda"><i class="amostra vivo"></i>${t(T.legenda[0])} <i class="amostra espera"></i>${t(T.legenda[1])} <i class="amostra parado"></i>${t(T.legenda[2])}</p>`
  if (!ramos.some((r) => r.filhos.length) && !soltos.length) h += `<p class="detalhe">${t(T.fluxoVazio)}</p>`
  return h
}

function texto(md) {
  const linha = (s) => t(s).replace(/\[([^[\]\n]{1,300})\]\([^)\s]{1,2000}\)/g, '$1').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
  return md.replace(/\r/g, '').split(/^(```[^\n]*\n[\s\S]*?(?:^```|(?![\s\S]))|(?:\|.*\|[ \t]*(?:\n|(?![\s\S]))){2,})/m).map((bloco, i) => {
    if (i % 2 === 0) return prosa(bloco)
    if (bloco.startsWith('```')) return `<pre>${t(bloco.replace(/^```[^\n]*\n/, '').replace(/\n?```$/, ''))}</pre>`
    const ls = bloco.trim().split('\n').filter((l) => !/^[|\s:-]+$/.test(l)).map((l) => l.trim().slice(1, -1).split('|'))
    return `<div class="rola"><table>${ls.map((cs, j) => `<tr>${cs.map((c) => j ? `<td>${linha(c.trim())}</td>` : `<th>${linha(c.trim())}</th>`).join('')}</tr>`).join('')}</table></div>`
  }).join('')
  function prosa(p) { return p.split('\n').map((s) => /^#{1,6} /.test(s) ? `<h4>${linha(s.replace(/^#+ /, ''))}</h4>` : /^\s*- /.test(s) ? `<p class="item">• ${linha(s.replace(/^\s*- /, ''))}</p>` : s.trim() ? `<p>${linha(s)}</p>` : '').join('') }
}

/** Side filter buttons: omitted when there is only one side and no unassigned bots. */
function renderFiltros() {
  const caixa = document.getElementById('filtro-lados')
  const lados = [...(dados?.lados ?? []).map((l) => ({ ...l, nome: nomeLadoVisivel(l) })), ...(dados?.membros?.some((m) => m.lado === 'sem') ? [{ id: 'sem', nome: T.semLado }] : [])]
  if (lado !== 'tudo' && !lados.some((l) => l.id === lado)) lado = 'tudo'
  const html = lados.length > 1 ? [{ id: 'tudo', nome: T.tudo }, ...lados].map((l) => `<button type="button" data-lado="${t(l.id)}" aria-pressed="false">${t(l.nome)}</button>`).join('') : ''
  if (caixa._html !== html) { caixa.innerHTML = caixa._html = html }
  caixa.hidden = !html
}
/** Applies active locale to static HTML: <html lang>, <title>, data-t, data-t-title, data-t-aria, and data-t-placeholder. */
function aplicaTextos() {
  if (document.documentElement) document.documentElement.lang = getLocale()
  if (typeof document.title === 'string') document.title = T.tituloPagina
  for (const e of document.querySelectorAll('[data-t]')) if (T[e.dataset.t]) e.textContent = T[e.dataset.t]
  for (const e of document.querySelectorAll('[data-t-title]')) if (T[e.dataset.tTitle]) e.title = T[e.dataset.tTitle]
  for (const e of document.querySelectorAll('[data-t-aria]')) if (T[e.dataset.tAria]) e.setAttribute('aria-label', T[e.dataset.tAria])
  for (const e of document.querySelectorAll('[data-t-placeholder]')) if (T[e.dataset.tPlaceholder]) e.placeholder = T[e.dataset.tPlaceholder]
}
function aplicaIdioma(loc) {
  setLocale(loc)
  aplicaTextos()
  ultimoHtml = ''
}

function desenha() {
  renderFiltros()
  document.querySelectorAll('[data-modo]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.modo === modo)))
  document.querySelectorAll('[data-lado]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lado === lado)))
  let h
  if (tela.nome === 'conversa') h = conversa()
  else if (tela.nome === 'resposta') h = telaResposta(tela, { t, T, retrato })
  else if (tela.nome === 'setup') h = montagem.html()
  else if (tela.nome === 'manutencao' && manut.ativo()) h = manut.html()
  else if (tela.nome === 'entrada') h = `<button type="button" class="volta" data-volta="${t(tela.de)}">${t(T.voltar)}</button> <button type="button" class="volta" data-conversa data-id="${t(tela.m.id)}" data-lado-de="${t(tela.m.lado)}" data-arquivo="${t(tela.arquivo)}">${t(T.verConversa)}</button><article class="entrada">${texto(tela.texto)}</article>`
  else if (tela.nome === 'membro') {
    const m = tela.m
    h = `<button type="button" class="volta" data-volta="equipe">${t(T.voltarEquipe)}</button> <button type="button" class="volta" data-editar="${t(m.id)}" data-lado-de="${t(m.lado)}">${t(T.editarBotao)}</button><div class="topo">${retrato(m)}<div><h2>${t(m.nome)}</h2><span class="detalhe">${t(papel(m))} · ${t(nomeLado(m.lado))} · ${t(T.trabalhosTotal(m.total))}</span></div></div>`
    h += tela.trabalhos.map((x) => `<button type="button" class="linha" data-arquivo="${t(x.arquivo)}"><b>${t(x.titulo)}</b><span class="detalhe">${t(x.projeto)} · ${t(agenteDe(tela.m, x))} · ${t(hora(x.inicio))} · ${t(T.ativadoPor(quemAtivou(x)))} · ${t(x.parado ? T.semNoticia : traduzSituacao(x.situacao))}${noPc(x)}</span></button>`).join('') || `<p class="detalhe">${t(T.semTrabalhos)}</p>`
  } else if (dados?.lendo) h = `<p class="detalhe" role="status">${t(T.lendo)}</p>`
  else if (dados && !dados.ok) h = `<p class="aviso" role="alert">${t(falha || dados.erro)}</p>`
  else if (!dados) h = falha ? `<p class="aviso" role="alert">${t(falha)}</p>` : `<p class="detalhe">${t(T.lendo)}</p>`
  else h = avisoManutencao() + (falha ? `<p class="aviso" role="alert">${t(falha)} ${t(T.mostrandoUltima)}</p>` : '') + (modo === 'fluxo' ? fluxo() : equipe())
  const vis = dados?.ok ? dados.membros.filter((m) => lado === 'tudo' || m.lado === lado) : []
  const n = vis.filter((m) => situacao(m) === 'trabalhando').length
  const w = vis.filter((m) => situacao(m) === 'espera').length
  const r = !dados?.ok || falha ? '' : [n ? T.trabalhandoAgora(n) : '', w ? T.esperandoN(w) : ''].filter(Boolean).join(' · ') || T.ninguemTrabalhando
  if (resumo.textContent !== r) resumo.textContent = r
  if (h === ultimoHtml) return
  observa.disconnect()
  const chave = (x) => JSON.stringify([x.tagName, x.hasAttribute('data-retrato') ? 'retrato' : x.className,
    { ...x.dataset }, x.parentElement?.dataset.d])
  const emFoco = vista.contains(document.activeElement) ? chave(document.activeElement) : null, altura = scrollY
  const noFim = innerHeight + scrollY >= document.body.scrollHeight - 40, abertos = [...vista.querySelectorAll('details[open]')].map((x) => x.dataset.d)
  vista.innerHTML = ultimoHtml = h
  if (tela.nome === 'conversa') { for (const x of vista.querySelectorAll('details')) if (abertos.includes(x.dataset.d)) x.open = true }
  scrollTo(0, tela.nome === 'conversa' && noFim ? document.body.scrollHeight : altura)
  if (emFoco) [...vista.querySelectorAll('button, summary')].find((x) => chave(x) === emFoco)?.focus({ preventScroll: true })
  const f = vista.querySelector('.fluxo'); if (f) { linhas(f); observa.observe(f) }
}
const observa = new ResizeObserver(() => linhas(vista.querySelector('.fluxo')))

function avisa(motivo, erro = false) {
  diz(motivo)
  if (!motivo) return
  vista.insertAdjacentHTML('afterbegin', `<p class="aviso" role="${erro ? 'alert' : 'status'}">${t(motivo)}</p>`)
  ultimoHtml = ''
}
let some = 0
function diz(s) { recado.textContent = s; clearTimeout(some); if (s) some = setTimeout(() => { recado.textContent = '' }, PADROES.recadoMs) }

import { cadastro } from './cadastro.js'
const iniciar = cadastro(api, (l) => dados?.membros?.find((m) => m.bot && m.lado === l)?.nome ?? '', (l) => nomeLado(l), async (id, l) => {
  for (const k of [id, `${l}/${id}`]) { delete fotos[k]; delete chaves[k] }
  await atualiza(true)
  const alvo = vista.querySelector(`button[data-id="${CSS.escape(id)}"][data-lado-de="${l}"]`)
  alvo?.focus()
  return !!alvo
})

/** Reads pending bot questions. A read failure stays visible until a later read succeeds. */
async function lePerguntasBot(forcar = false) {
  if (lendoPerguntas && !forcar) return
  lendoPerguntas = true
  try {
    const r = await api.plugin.request('equipe.perguntas', forcar ? { forcar: true } : {})
    perguntas = r.ok ? r.perguntas : []
    perguntasErro = r.ok ? '' : r.erro || T.perguntasNaoLi
  } catch { perguntas = []; perguntasErro = T.perguntasNaoLi }
  finally { lendoPerguntas = false }
  const vivas = new Set(perguntas.map((p) => p.item))
  for (const u of respondidas) if (!vivas.has(u)) respondidas.delete(u)
  if (tela.nome === 'equipe') desenha()
}

/** Opens the reply screen for a pending question. Nothing is sent until the person clicks Send. */
function abreResposta(p) {
  const m = dados.membros.find((x) => x.bot && x.id === p.botId)
  tela = { nome: 'resposta', p, m, sel: p.questoes.map(() => []), livre: '', enviando: false, erro: '', enviada: false, sumiu: false }
  desenha(); scrollTo(0, 0); vista.querySelector('.volta')?.focus({ preventScroll: true })
}
function atualizaPrevia() {
  const x = tela.p, texto = compoe(x.questoes, tela.sel, tela.livre), previa = document.getElementById('resp-previa'), envia = document.getElementById('resp-enviar')
  if (previa) { previa.textContent = texto; if (!texto) previa.innerHTML = `<i>${t(T.respostaPreviaVazia)}</i>` }
  const n = document.getElementById('resp-contagem'); if (n) n.textContent = T.respostaCaracteres(texto.length, MAX_RESPOSTA)
  if (envia) envia.disabled = !x.temChat || tela.enviando || !texto || texto.length > MAX_RESPOSTA
  ultimoHtml = ''
}
async function enviaResposta() {
  const tl = tela
  if (tl.nome !== 'resposta' || tl.enviando || !tl.p.temChat) return
  const texto = compoe(tl.p.questoes, tl.sel, tl.livre)
  if (!texto || texto.length > MAX_RESPOSTA) return
  tl.enviando = true; tl.erro = ''; ultimoHtml = ''; desenha()
  try {
    const r = await api.plugin.request('equipe.responder', { botId: tl.p.botId, item: tl.p.item, texto })
    if (r.ok) { tl.enviada = true; respondidas.add(tl.p.item) } else if (r.sumiu) { tl.sumiu = true } else tl.erro = r.erro || T.respostaNaoEnviou
  } catch (e) { tl.erro = (e instanceof Error && e.message ? e.message.slice(0, 200).trim() : '') || T.respostaNaoEnviou }
  tl.enviando = false
  if (tela === tl) { ultimoHtml = ''; desenha(); vista.querySelector('.volta')?.focus({ preventScroll: true }) }
  void lePerguntasBot(true)
}
// Team setup screen: text fields update the plan state without redrawing (keeps the cursor); boxes and selects redraw.
const manut = criaManutencao(api, { t, T, aoMudar: () => { if (tela.nome === 'manutencao') { ultimoHtml = ''; desenha() } }, aoFechar: async (mudou) => { tela = { nome: 'equipe' }; ultimoHtml = ''; desenha(); await leManutencao(); if (mudou) await relerTudo() } })
/** Maintenance availability: the header button when a team was set up by Configure, and a short notice when its templates are older. */
let manutInfo = { disponivel: false, novo: false }
async function leManutencao() {
  try { const r = await api.plugin.request('equipe.manutencao.estado'); manutInfo = { disponivel: !!r?.disponivel, novo: !!r?.novo } } catch { manutInfo = { disponivel: false, novo: false } }
  if (typeof document === 'undefined' || !document?.getElementById) return
  const b = document.getElementById('manutencao'); if (b) b.hidden = !manutInfo.disponivel
  if (tela.nome === 'equipe' && manutInfo.novo) { ultimoHtml = ''; desenha() }
}
async function abreManutencao(modo = 'atualizar') { tela = { nome: 'manutencao' }; ultimoHtml = ''; await manut.abre(modo) }
const avisoManutencao = () => manutInfo.novo ? `<p class="aviso" role="status">${t(T.mt.aviso)} <button type="button" data-manutencao>${t(T.mt.botao)}</button></p>` : ''
const montagem = criaSetup(api, { t, T, dados: () => dados, aoMudar: () => { if (tela.nome === 'setup') { ultimoHtml = ''; desenha() } }, aoFechar: async (mudou) => { montagem.fecha(); tela = { nome: 'equipe' }; ultimoHtml = ''; desenha(); if (mudou) await relerTudo() } })
async function abreMontagem() { const e = await api.plugin.request('equipe.estado').catch(() => null); tela = { nome: 'setup' }; montagem.abre(e) }
for (const ev of ['input', 'change']) document.addEventListener(ev, (e) => {
  if (tela.nome === 'manutencao' && e.target instanceof Element && e.target.closest('[data-manut]')) { if (ev === 'change') manut.muda(e.target); return }
  if (tela.nome !== 'setup' || !(e.target instanceof Element) || !e.target.closest('[data-setup]')) return
  const tipo = e.target.type, redesenha = ev === 'change' && (tipo === 'checkbox' || tipo === 'radio' || e.target.tagName === 'SELECT')
  if (ev === 'input' && (tipo === 'checkbox' || tipo === 'radio')) return
  if (ev === 'change' && !redesenha) return
  montagem.muda(e.target)
})
document.addEventListener('input', (e) => {
  if (tela.nome !== 'resposta' || !(e.target instanceof Element) || e.target.id !== 'resp-livre') return
  tela.livre = e.target.value; tela.erro = ''; atualizaPrevia()
})

let sequencia = 0, lendo = false
async function atualiza(forcar = false, relida = false) {
  if (forcar !== true && (lendo || document.hidden)) return
  const vez = ++sequencia
  lendo = true
  try {
    const quadro = await api.plugin.request(relida ? 'equipe.atualizar' : 'equipe.quadro', {}, { timeoutMs: PADROES.quadroTimeoutMs })
    if (vez !== sequencia) return
    if (quadro.locale && quadro.locale !== getLocale()) aplicaIdioma(quadro.locale)
    dados = quadro
    falha = ''
    if (quadro.ok) void lePerguntasBot(relida)
    if (quadro.ok) {
      if (tela.nome === 'equipe') desenha()
      const chaveDe = new Map([...quadro.membros.map(m => [fk(m), m.avatarChave ?? '']), ['voce', '']])
      await Promise.all([...chaveDe].filter(([k, c]) => !(k in fotos) || chaves[k] !== c).map(async ([k, c]) => {
        try {
          const [lado, id] = k.includes('/') ? k.split('/') : ['', k], alvo = { id, ...(lado ? { lado } : {}) }
          const r = await api.plugin.request('equipe.foto', alvo)
          const url = r.dados ?? (r.grande ? await fotoGrande(api, alvo, r.grande) : null)
          if (vez === sequencia) { fotos[k] = /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/]+=*$/i.test(url) ? url : null; chaves[k] = c }
        } catch { /* retry on next refresh */ }
      }))
      if (tela.nome === 'equipe') desenha()
    }
  } catch { if (vez !== sequencia) return; falha = T.naoLi } finally { if (vez === sequencia) lendo = false }
  if (vez !== sequencia) return
  if (tela.nome === 'equipe') desenha()
  else if (tela.nome === 'conversa') await leConversa()
}

function conversa() {
  const { m, alvo, r } = tela
  const chaves = alvo.agente ? `data-agente="${t(alvo.agente)}"` : `data-abrir data-id="${t(alvo.id)}" data-lado-de="${t(alvo.lado)}"${alvo.arquivo ? ` data-arquivo="${t(alvo.arquivo)}"` : ''}`
  const registro = alvo.arquivo ? `<button type="button" class="volta" data-id="${t(alvo.id)}" data-lado-de="${t(alvo.lado)}" data-arquivo="${t(alvo.arquivo)}">${t(T.registro)}</button>` : ''
  const estadoDele = !r ? T.lendoConversa : r.motivo ? '' : r.trabalhando ? T.trabalhandoAtualiza : T.parado
  let h = `<div class="barra-conversa"><button type="button" class="volta" data-volta="${t(tela.de)}">${t(T.voltar)}</button>${retrato(m)}<span class="dados"><b>${t(m.nome)}</b><span class="detalhe${r?.trabalhando ? ' viva' : ''}">${t(estadoDele)}</span></span>${registro}<button type="button" class="ir" ${chaves}>${t(T.irParaChat)}</button></div>`
  if (!r) return h
  if (r.motivo) return `${h}<p class="aviso">${t(r.motivo)}</p>`
  if (!r.falas.length) return `${h}<p class="detalhe">${t(T.conversaVazia)}</p>`
  h += r.falas.map((f) => {
    if (f.tipo === 'acoes') return `<p class="acoes">${t(T.acoesN(f.n))}</p>`
    const corpo = texto(f.texto)
    if (f.tipo === 'agente') return `<article class="fala dele"><b class="autor">${t(m.nome)}</b>${corpo}</article>`
    const longo = f.texto.length > 700
    const autor = nomeUsuarioVisivel(f.de)
    const ehSeu = f.de === dados.usuario || (ehUsuarioPadrao(f.de) && ehUsuarioPadrao(dados.usuario))
    return `<article class="fala pedido${ehSeu ? ' seu' : ''}"><b class="autor">${t(autor)}</b>${longo ? `<details data-d="${t(`${f.de}${f.texto.length}${f.texto.slice(0, 60)}`)}"><summary>${t(f.texto.replace(/[*#`]/g, '').slice(0, 160))}…</summary>${corpo}</details>` : corpo}</article>`
  }).join('')
  return h
}
async function leConversa() {
  const de = tela
  if (de.r && !de.r.trabalhando && !de.r.motivo && Date.now() - de.lida < PADROES.conversaParadaMs) return
  de.lida = Date.now()
  try { de.r = await api.plugin.request('equipe.conversa', de.alvo, { timeoutMs: PADROES.quadroTimeoutMs }) } catch { de.r ??= { falas: [], motivo: T.naoLiConversa } }
  if (tela === de) desenha()
}
async function abreConversa(d) {
  const m = d.agente ? dados.membros.find((x) => x.id === d.persona) ?? { id: '', nome: d.nome } : dados.membros.find((x) => x.id === d.id && x.lado === d.ladoDe)
  const sessao = !d.agente && !d.arquivo && m?.vivoSessao ? m.vivoSessao : ''
  const alvo = d.agente ? { agente: d.agente } : sessao ? { agente: sessao } : { lado: d.ladoDe, id: d.id, ...(d.arquivo ? { arquivo: d.arquivo } : {}) }
  tela = { nome: 'conversa', m, alvo, r: null, de: 'equipe' }
  const minha = tela
  desenha(); await leConversa()
  if (tela !== minha) return
  scrollTo(0, document.body.scrollHeight); vista.querySelector('.volta')?.focus({ preventScroll: true })
}
async function abreMembro(id, l) {
  const m = dados.membros.find((x) => x.id === id && x.lado === l)
  const { trabalhos } = await api.plugin.request('equipe.historico', { lado: l, id })
  tela = { nome: 'membro', m, trabalhos }; desenha(); scrollTo(0, 0); vista.querySelector('button')?.focus()
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return
  const d = b.dataset
  try {
    if (d.responder) { const p = perguntas.find((x) => x.item === d.responder); if (p) abreResposta(p) }
    else if (d.opcao && tela.nome === 'resposta') {
      const [i, k] = d.opcao.split(':').map(Number), q = tela.p.questoes[i], o = q?.opcoes[k]
      if (o) { tela.sel = alterna(tela.sel, i, q.multi, o.rotulo); tela.erro = ''; ultimoHtml = ''; desenha() }
    }
    else if ('enviarResposta' in d) await enviaResposta()
    else if (('retrato' in d || 'conversa' in d) && !('semResposta' in d) && d.id && !d.arquivo && !d.agente && dados?.membros.some((m) => m.bot && m.id === d.id && m.lado === d.ladoDe) && perguntaDoBot(d.id)) abreResposta(perguntaDoBot(d.id))
    else if (b.closest('#menu')) acaoMenu(d.acao)
    else if (d.novo) { document.getElementById('grupos').innerHTML = nomesGrupos(d.novo).map((g) => `<option value="${t(g)}">`).join(''); iniciar(d.novo) }
    else if ('configurar' in d) await abreAssistente()
    else if ('montar' in d) await abreMontagem()
    else if ('manutencao' in d) await abreManutencao(d.manutencao === 'remover' ? 'remover' : 'atualizar')
    else if (tela.nome === 'manutencao' && b.closest('[data-manut]')) await manut.clique(d)
    else if (tela.nome === 'setup' && b.closest('[data-setup]')) await montagem.clique(d, b)
    else if ('atualizar' in d) await relerTudo()
    else if (d.novoGrupo) editor.abreGrupo(d.novoGrupo)
    else if (d.editar) { const m = dados.membros.find((x) => x.id === d.editar && x.lado === d.ladoDe); if (m) editor.abreMembro(m, nomesGrupos(m.lado), 'nome', fotos[fk(m)] ?? null) }
    else if (d.modo) { modo = d.modo; tela = { nome: 'equipe' }; try { localStorage.setItem('modo', modo) } catch { /* ignore */ } desenha() }
    else if (d.lado) { lado = d.lado; tela = { nome: 'equipe' }; try { localStorage.setItem('lado', lado) } catch { /* ignore */ } desenha() }
    else if (d.volta === 'equipe') { const m = tela.m; tela = { nome: 'equipe' }; desenha(); if (m) vista.querySelector(`button[data-id="${CSS.escape(m.id)}"][data-lado-de="${m.lado}"]`)?.focus(); atualiza() }
    else if (d.volta === 'membro') await abreMembro(tela.m.id, tela.m.lado)
    else if ('conversa' in d) await abreConversa(d)
    else if ('ultimas' in d) scrollTo(0, document.body.scrollHeight)
    else if (d.agente) avisa((await api.plugin.request('equipe.abrirAgente', { id: d.agente })).motivo ?? '')
    else if ('abrir' in d) {
      const r = await api.plugin.request('equipe.abrir', { lado: d.ladoDe, id: d.id, ...(d.arquivo ? { arquivo: d.arquivo } : {}) })
      avisa(r.motivo ?? '')
    }
    else if (d.arquivo) { const m = d.id ? dados.membros.find((x) => x.id === d.id && x.lado === d.ladoDe) : tela.m; const r = await api.plugin.request('equipe.entrada', { lado: m.lado, id: m.id, arquivo: d.arquivo }); tela = { nome: 'entrada', m, texto: r.texto, arquivo: d.arquivo, de: tela.nome === 'membro' ? 'membro' : 'equipe' }; desenha(); scrollTo(0, 0); vista.querySelector('button')?.focus() }
    else if (d.id) await abreMembro(d.id, d.ladoDe)
  } catch (e) { avisa((e instanceof Error && e.message ? e.message.slice(0, 160).trim() : '') || T.naoAbri, true) }
})

async function relerTudo() {
  const botoes = [...document.querySelectorAll('[data-atualizar]')]
  const cab = document.getElementById('atualizar')
  if (cab && !botoes.includes(cab)) botoes.push(cab)
  for (const b of botoes) b.disabled = true
  diz(T.atualizando)
  for (const k of Object.keys(fotos)) delete fotos[k]
  for (const k of Object.keys(chaves)) delete chaves[k]
  ultimoHtml = ''
  try {
    await atualiza(true, true)
    if (tela.nome === 'membro') await abreMembro(tela.m.id, tela.m.lado)
    diz(falha || T.atualizadoAs(horaTimestamp(Date.now())))
  } finally { for (const b of botoes) b.disabled = false }
}

const editor = edicao(api, nomeLado, async (id, l) => {
  if (id) for (const k of [id, `${l}/${id}`]) { delete fotos[k]; delete chaves[k] }
  ultimoHtml = ''
  await atualiza(true)
  if (id && tela.nome === 'membro') await abreMembro(id, l)
}, () => [...(dados?.lados ?? []).map((l) => ({ id: l.id, nome: nomeLadoVisivel(l) })), { id: 'sem', nome: T.semLado }])
const menu = document.getElementById('menu')
let alvoMenu = null
const nomesGrupos = (l) => [...new Set([...(dados?.grupos?.[l] ?? []), ...(dados?.membros ?? []).filter((m) => m.lado === l && m.grupo).map((m) => m.grupo)])]
function fechaMenu() { if (!menu.hidden) { menu.hidden = true; alvoMenu = null } }
function abreMenu(x, y, itens, alvo) {
  alvoMenu = alvo
  menu.innerHTML = itens.map((i) => i === '-' ? '<hr>' : `<button type="button" role="menuitem" data-acao="${i[0]}">${t(i[1])}</button>`).join('')
  menu.hidden = false
  menu.style.left = Math.max(4, Math.min(x, innerWidth - menu.offsetWidth - 4)) + 'px'
  menu.style.top = Math.max(4, Math.min(y, innerHeight - menu.offsetHeight - 4)) + 'px'
  menu.querySelector('button')?.focus()
}
function acaoMenu(a) {
  const alvo = alvoMenu; fechaMenu()
  if (!alvo) return
  if (a === 'editar' || a === 'mover') editor.abreMembro(alvo.m, nomesGrupos(alvo.m.lado), a === 'mover' ? 'grupo' : 'nome', fotos[fk(alvo.m)] ?? null)
  else if (a === 'renomear-grupo') editor.abreGrupo(alvo.lado, alvo.grupo)
  else if (a === 'novo-grupo') editor.abreGrupo(alvo.lado)
}
document.addEventListener('contextmenu', (e) => {
  if (!dados?.ok || tela.nome !== 'equipe' || !(e.target instanceof Element)) return
  const alvoEl = e.target.closest('h3[data-grupo], [data-id][data-lado-de], .no')
  if (!alvoEl || !vista.contains(alvoEl)) return
  e.preventDefault()
  const r = alvoEl.getBoundingClientRect(), x = e.clientX || r.left + 12, y = e.clientY || r.bottom
  if (alvoEl.dataset.grupo) {
    const l = alvoEl.dataset.ladoGrupo
    return abreMenu(x, y, [['renomear-grupo', T.renomearGrupo], ['novo-grupo', T.novoGrupoMenu]], { lado: l, grupo: alvoEl.dataset.grupo })
  }
  const ref = alvoEl.dataset.id ? alvoEl : alvoEl.querySelector('[data-id][data-lado-de]')
  const m = ref && dados.membros.find((v) => v.id === ref.dataset.id && v.lado === ref.dataset.ladoDe)
  if (!m) return
  const itens = m.bot
    ? (!dados.soOrca && m.lado !== 'sem' ? [['editar', T.editar], '-', ['novo-grupo', T.novoGrupoMenu]] : [['editar', T.editar]])
    : [['editar', T.editar], ['mover', T.mover], '-', ['novo-grupo', T.novoGrupoMenu]]
  abreMenu(x, y, itens, { m, lado: m.lado })
})
document.addEventListener('click', (e) => { if (!(e.target instanceof Element) || !e.target.closest('#menu')) fechaMenu() }, true)
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { const abertoAntes = !menu.hidden; fechaMenu(); if (abertoAntes) e.stopPropagation() } })
addEventListener('scroll', fechaMenu, { passive: true }); addEventListener('blur', fechaMenu)
document.addEventListener('visibilitychange', atualiza)

/** Configuration assistant: strictly opt-in via the Configure button (never opens automatically). */
const assist = assistente(api, async () => {
  try {
    const r = await api.plugin.request('equipe.idioma', { locale: detectaLocale() })
    if (r?.locale) aplicaIdioma(r.locale)
  } catch { /* ignore */ }
  for (const k of Object.keys(fotos)) delete fotos[k]
  for (const k of Object.keys(chaves)) delete chaves[k]
  ultimoHtml = ''; lado = 'tudo'
  await atualiza(true, true)
}, (loc) => {
  aplicaIdioma(loc)
  desenha()
}, () => abreMontagem(), (modo) => abreManutencao(modo), () => manutInfo.disponivel)
async function abreAssistente() { assist.abre(await api.plugin.request('equipe.estado')) }

// Sync IDE locale (`window.orca.locale`) with worker before first render; never auto-open the assistant.
const ideTag = detectaLocale()
aplicaIdioma(resolveLocale(ideTag))
try {
  const r = await api.plugin.request('equipe.idioma', { locale: ideTag })
  if (r?.locale) aplicaIdioma(r.locale)
} catch { /* worker unavailable: keep IDE locale */ }
desenha()
await atualiza()
void leManutencao()
setInterval(atualiza, PADROES.leituraTelaMs)
