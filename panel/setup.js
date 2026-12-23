// Team setup in Configure (1.2.0): a step-by-step screen in the panel. Nothing is written while the person navigates; the team folder
// and the configuration are written only on "Apply", and a bot's SOUL only after its own permission box and its exact preview.
// Every string from the worker or the person goes through `t()` before it becomes HTML.

/** Step ids in order. Without a team folder the specialists step is skipped. */
export const PASSOS = ['preset', 'pasta', 'grupos', 'bots', 'especialistas', 'skills', 'regras', 'revisao', 'aplicado', 'criarBots', 'completarBots', 'organizar', 'fim']
export const passosVisiveis = (st) => PASSOS.filter((p) => !(p === 'especialistas' && !st.entrada?.base))
/** Polling interval and limit for "Create bots" (ms). */
export const POLLING_MS = 3000, POLLING_MAX_MS = 15 * 60_000

import { getLocale } from './textos.js'

const slug = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)

/** Consent boxes are tied to the plan hash: any change to the plan clears them. Pure. */
export function consentimentos(atual, hashAnterior, hashNovo) {
  return hashAnterior === hashNovo ? { ...atual } : {}
}

export function criaSetup(api, { t, T, dados, aoMudar, aoFechar }) {
  const S = () => T.su
  let st = null, timer = 0, inicioPolling = 0

  function novo(estado) {
    st = { passo: 'preset', entrada: null, catalogo: [], agentes: [], plano: null, hashConsent: '', consent: {}, regrasTexto: [], resultado: null, erro: '', ocupado: false, bots: [], botsErro: '', previas: {}, feitos: {}, organizado: {}, sugestao: estado?.sugestao ?? '', copiado: '' }
  }
  const idx = () => passosVisiveis(st).indexOf(st.passo)
  const vai = (p) => { st.passo = p; st.erro = ''; if (p === 'criarBots') comecaPolling(); else paraPolling(); aoMudar() }
  const chama = async (nome, entrada) => api.plugin.request(nome, entrada, { timeoutMs: 120_000 })

  async function escolhePreset(preset) {
    st.ocupado = true; aoMudar()
    try {
      const r = await chama('equipe.setup.preset', { preset, locale: getLocale() })
      if (!r.ok) throw new Error(r.erro)
      const base = st.entrada?.base ?? r.entrada.base
      st.entrada = { ...r.entrada, base: base || '' }; st.catalogo = r.catalogo; st.agentes = r.agentes; st.destinosSkills = r.destinosSkills ?? []; st.plano = null; st.consent = {}
    } catch (e) { st.erro = e?.message || S().erroGeral } finally { st.ocupado = false; aoMudar() }
  }

  async function revisa() {
    st.ocupado = true; st.erro = ''; aoMudar()
    try {
      const r = await chama('equipe.setup.plano', { entrada: st.entrada })
      if (!r.ok) throw new Error(r.erro)
      st.consent = consentimentos(st.consent, st.hashConsent, r.plano.hash)
      st.hashConsent = r.plano.hash; st.plano = r.plano
    } catch (e) { st.plano = null; st.erro = e?.message || S().erroGeral } finally { st.ocupado = false; aoMudar() }
  }

  async function aplica() {
    if (!st.plano) return
    st.ocupado = true; st.erro = ''; aoMudar()
    try {
      const r = await chama('equipe.setup.aplicar', { entrada: st.entrada, hashPlano: st.plano.hash })
      st.resultado = r.resultado ?? []
      if (!r.ok) { st.erro = r.erro || S().erroGeral; return }
      vai('aplicado')
    } catch (e) { st.erro = e?.message || S().erroGeral } finally { st.ocupado = false; aoMudar() }
  }

  async function leBots() {
    try {
      const r = await chama('equipe.setup.bots', { bots: st.entrada.bots.map((b) => ({ nome: b.nome, grupo: b.grupo })), forcar: true })
      st.botsErro = r.ok ? '' : r.erro || S().erroGeral
      if (r.ok) st.bots = r.bots
    } catch { st.botsErro = S().erroGeral }
    aoMudar()
  }
  function comecaPolling() {
    paraPolling(); inicioPolling = Date.now()
    const passo = async () => {
      if (st?.passo !== 'criarBots' || Date.now() - inicioPolling > POLLING_MAX_MS) { timer = 0; aoMudar(); return }
      await leBots()
      if (st?.passo === 'criarBots' && st.bots.some((b) => b.etapa === 'pendente')) timer = setTimeout(passo, POLLING_MS)
      else timer = 0
    }
    void passo()
  }
  function paraPolling() { if (timer) clearTimeout(timer); timer = 0 }

  async function previa(bot) {
    st.ocupado = true; aoMudar()
    try {
      const r = await chama('equipe.setup.previa', { entrada: st.entrada, bot })
      st.previas[bot] = r.ok ? r : { estado: 'bloqueado', motivo: r.erro }
    } catch { st.previas[bot] = { estado: 'bloqueado', motivo: S().erroGeral } } finally { st.ocupado = false; aoMudar() }
  }
  async function completa(bot) {
    const p = st.previas[bot]
    if (!p?.hash || !st.consent[bot]) return
    st.ocupado = true; aoMudar()
    try {
      const r = await chama('equipe.setup.completar', { entrada: st.entrada, bot, hashPrevia: p.hash, permitido: true })
      st.feitos[bot] = r.ok ? { ok: true, itens: r.resultado } : { ok: false, erro: r.erro }
      delete st.previas[bot]
    } catch { st.feitos[bot] = { ok: false, erro: S().erroGeral } } finally { st.ocupado = false; aoMudar() }
  }
  async function desfaz(bot, hash) {
    st.ocupado = true; aoMudar()
    try {
      const r = await chama('equipe.setup.desfazer', { bot, ...(hash ? { hashPrevia: hash } : {}) })
      st.feitos[bot] = r.ok ? { ok: true, desfeito: true } : r.previa ? { ok: true, itens: st.feitos[bot]?.itens, aviso: r.erro, desfazerPrevia: r.previa } : { ok: false, erro: r.erro }
    } catch { st.feitos[bot] = { ok: false, erro: S().erroGeral } } finally { st.ocupado = false; aoMudar() }
  }
  async function carregaRegras() {
    try { const r = await chama('equipe.setup.regras', { entrada: st.entrada }); st.regrasTexto = r.ok ? r.regras : []; if (!r.ok) st.erro = r.erro || S().erroGeral } catch { st.regrasTexto = []; st.erro = S().erroGeral }
    aoMudar()
  }

  /** Validates the current step before moving on. Returns an error text or ''. */
  function confere() {
    const e = st.entrada, s = S()
    if (st.passo === 'preset' && !e) return s.escolhaPreset
    if (st.passo === 'grupos') {
      if (!e.grupos.length || e.grupos.length > 8) return s.gruposLimite
      const ids = e.grupos.map((g) => g.id)
      if (e.grupos.some((g) => !g.nome.trim() || !/^[a-z0-9-]{1,40}$/.test(g.id) || g.id === 'sem') || new Set(ids).size !== ids.length) return s.gruposInvalidos
    }
    if (st.passo === 'bots') {
      const sem = e.bots.find((b) => b.nome.trim() && !e.grupos.some((g) => g.id === b.grupo))
      if (sem) return s.botSemGrupo(sem.nome)
      if (e.bots.some((b) => !b.nome.trim() || !b.faz.trim())) return s.botsIncompletos
    }
    return ''
  }
  async function avanca() {
    const erro = confere()
    if (erro) { st.erro = erro; aoMudar(); return }
    const lista = passosVisiveis(st), prox = lista[idx() + 1]
    if (!prox) return
    if (st.passo === 'grupos') { const ids = new Set(st.entrada.grupos.map((g) => g.id)); st.entrada.bots = st.entrada.bots.map((b) => ids.has(b.grupo) ? b : { ...b, grupo: st.entrada.grupos[0].id }); st.entrada.especialistas = st.entrada.especialistas.filter((x) => ids.has(x.grupo)) }
    vai(prox)
    if (prox === 'regras') await carregaRegras()
    if (prox === 'revisao') await revisa()
  }
  const volta = () => { const lista = passosVisiveis(st); if (idx() > 0 && st.passo !== 'aplicado') vai(lista[idx() - 1]) }

  // ---- rendering ----
  const marcado = (v) => v ? ' checked' : ''
  const botoes = (extra = '') => {
    const s = S(), i = idx(), ultimo = st.passo === 'fim'
    const pode = !st.ocupado && !['revisao'].includes(st.passo)
    return `<footer class="su-nav">${i > 0 && st.passo !== 'aplicado' ? `<button type="button" data-su="voltar"${st.ocupado ? ' disabled' : ''}>${t(s.voltar)}</button>` : ''}${extra}${!ultimo && pode ? `<button type="button" class="acao-primaria" data-su="avancar"${st.ocupado ? ' disabled' : ''}>${t(s.continuar)}</button>` : ''}${ultimo ? `<button type="button" class="acao-primaria" data-su="fechar">${t(s.abrirPainel)}</button>` : ''}</footer>`
  }
  const cab = (titulo, ajuda = '') => {
    const s = S(), lista = passosVisiveis(st)
    return `<div class="su-topo"><button type="button" class="volta" data-su="sair">${t(s.sair)}</button><span class="detalhe">${t(s.passo(lista.indexOf(st.passo) + 1, lista.length))}</span></div><h2>${t(titulo)}</h2>${ajuda ? `<p class="detalhe">${t(ajuda)}</p>` : ''}${st.erro ? `<p class="aviso" role="alert">${t(st.erro)}</p>` : ''}`
  }
  const estadoTxt = (e) => S().estado[e] ?? e

  const TELAS = {
    preset: () => {
      const s = S(), atual = st.entrada?.preset
      return cab(s.presetTitulo, s.presetAjuda) + `<div class="su-opcoes" role="radiogroup">${['completa', 'minima', 'personalizada'].map((p) => `<button type="button" class="resp-opcao${atual === p ? ' marcada' : ''}" data-su-preset="${p}" aria-pressed="${atual === p}"><b>${t(s.presets[p][0])}</b><span class="detalhe">${t(s.presets[p][1])}</span></button>`).join('')}</div>` + botoes()
    },
    pasta: () => {
      const s = S(), e = st.entrada
      return cab(s.pastaTitulo, s.pastaAjuda) + `<label class="su-campo">${t(s.pastaRotulo)}<input data-su-campo="base" value="${t(e.base)}" maxlength="1024" placeholder="${t(st.sugestao)}"></label>
        <p><button type="button" data-su="sugestao">${t(s.usarSugestao)}</button> <button type="button" data-su="semPasta">${t(s.semPasta)}</button></p>
        <p class="detalhe">${t(e.base ? s.pastaComBase : s.pastaSemBase)}</p>` + botoes()
    },
    grupos: () => {
      const s = S(), e = st.entrada
      return cab(s.gruposTitulo, s.gruposAjuda) + e.grupos.map((g, i) => `<div class="su-linha" data-su-i="${i}"><label>${t(s.nome)}<input data-su-grupo="nome" value="${t(g.nome)}" maxlength="40"></label><label>${t(s.id)}<input data-su-grupo="id" value="${t(g.id)}" maxlength="40"></label><label>${t(s.emoji)}<input data-su-grupo="emoji" value="${t(g.emoji)}" maxlength="32"></label>${e.grupos.length > 1 ? `<button type="button" data-su-tirar-grupo="${i}">${t(s.remover)}</button>` : ''}</div>`).join('') +
        (e.grupos.length < 8 ? `<p><button type="button" data-su="maisGrupo">${t(s.maisGrupo)}</button></p>` : '') + botoes()
    },
    bots: () => {
      const s = S(), e = st.entrada, existentes = new Set((dados()?.membros ?? []).filter((m) => m.bot).map((m) => m.nome.toLowerCase()))
      const agentes = ['', ...st.agentes]
      return cab(s.botsTitulo, s.botsAjuda) + e.bots.map((b, i) => `<div class="su-linha" data-su-i="${i}"><label>${t(s.nome)}<input data-su-bot="nome" value="${t(b.nome)}" maxlength="30"></label>
        <label>${t(s.grupo)}<select data-su-bot="grupo">${e.grupos.map((g) => `<option value="${t(g.id)}"${b.grupo === g.id ? ' selected' : ''}>${t(g.nome)}</option>`).join('')}</select></label>
        <label>${t(s.agente)}<select data-su-bot="agente">${agentes.map((a) => `<option value="${t(a)}"${b.agente === a ? ' selected' : ''}>${t(a || s.agentePadrao(st.agentes[0] ?? ''))}</option>`).join('')}</select></label>
        <label class="su-largo">${t(s.faz)}<input data-su-bot="faz" value="${t(b.faz)}" maxlength="300"></label>
        ${existentes.has(b.nome.trim().toLowerCase()) ? `<span class="detalhe">${t(s.jaExiste)}</span>` : ''}<button type="button" data-su-tirar-bot="${i}">${t(s.remover)}</button></div>`).join('') +
        `<p><button type="button" data-su="maisBot">${t(s.maisBot)}</button></p><p class="detalhe">${t(s.semApostrofo)}</p>` + botoes()
    },
    especialistas: () => {
      const s = S(), e = st.entrada
      return cab(s.espTitulo, s.espAjuda) + e.grupos.map((g) => `<fieldset class="resp-questao"><legend>${t(g.emoji ? g.emoji + ' ' : '')}${t(g.nome)}</legend>${st.catalogo.map((c) => {
        const ok = e.especialistas.some((x) => x.grupo === g.id && x.id === c.id)
        return `<label class="linha-check"><input type="checkbox" data-su-esp="${t(g.id)}/${t(c.id)}"${marcado(ok)}> <b>${t(c.nome)}</b> <span class="detalhe">${t(c.funcao)}</span></label>`
      }).join('')}</fieldset>`).join('') + botoes()
    },
    skills: () => {
      const s = S(), e = st.entrada, tem = (id) => e.skills.find((x) => x.id === id)
      const linha = (id, bloqueada) => `<fieldset class="resp-questao"><legend><label class="linha-check"><input type="checkbox" data-su-skill="${id}"${marcado(tem(id))}${bloqueada ? ' disabled' : ''}> ${t(s.skills[id][0])}</label></legend><p class="detalhe">${t(s.skills[id][1])}</p>${bloqueada ? `<p class="detalhe">${t(s.skillPrecisa[id])}</p>` : ''}${tem(id) ? `<label class="linha-check"><input type="radio" name="modo-${id}" data-su-modo="${id}" value="atalho"${marcado(tem(id).modo === 'atalho')}> ${t(s.modoAtalho)}</label><label class="linha-check"><input type="radio" name="modo-${id}" data-su-modo="${id}" value="copia"${marcado(tem(id).modo === 'copia')}> ${t(s.modoCopia)}</label>` : ''}</fieldset>`
      const sg = e.skillsGlobais ?? { instalar: false, modo: 'ponteiro' }, algum = e.base && e.skills.length
      const globais = `<fieldset class="resp-questao"><legend><label class="linha-check"><input type="checkbox" data-su-globais${marcado(sg.instalar && algum)}${algum ? '' : ' disabled'}> ${t(s.globaisTitulo)}</label></legend><p class="detalhe">${t(s.globaisAjuda)}</p>${st.destinosSkills?.length ? `<ul class="su-lista">${st.destinosSkills.map((d) => `<li><code>${t(d)}/&lt;skill&gt;/SKILL.md</code></li>`).join('')}</ul>` : ''}${sg.instalar && algum ? `<label class="linha-check"><input type="radio" name="modo-globais" data-su-globais-modo value="ponteiro"${marcado(sg.modo !== 'completa')}> ${t(s.globaisPonteiro)}</label><label class="linha-check"><input type="radio" name="modo-globais" data-su-globais-modo value="completa"${marcado(sg.modo === 'completa')}> ${t(s.globaisCompleta)}</label>` : ''}<p class="detalhe">${t(s.globaisSoul)}</p></fieldset>`
      return cab(s.skillsTitulo, s.skillsAjuda) + linha('memoria-viva', !e.base) + linha('chamar', !e.base || !e.especialistas.length) + globais + botoes()
    },
    regras: () => {
      const s = S(), e = st.entrada
      return cab(s.regrasTitulo, s.regrasAjuda) + (st.regrasTexto.length ? st.regrasTexto.map((r) => {
        const marcada = e.regras.find((x) => x.id === r.id)
        return `<fieldset class="resp-questao"><legend><label class="linha-check"><input type="checkbox" data-su-regra="${t(r.id)}"${marcado(marcada)}> ${t(r.titulo)}</label></legend>${r.exige ? `<p class="detalhe">${t(s.exige(r.exige))}</p>` : ''}<details><summary>${t(s.verTexto)}</summary><textarea class="su-texto" data-su-texto="${t(r.id)}" rows="8" maxlength="2000">${t(marcada?.texto ?? r.texto)}</textarea><p class="detalhe">${t(s.textoEditavel)}</p></details></fieldset>`
      }).join('') : `<p class="detalhe">${t(s.lendo)}</p>`) + botoes()
    },
    revisao: () => {
      const s = S(), p = st.plano
      if (!p) return cab(s.revisaoTitulo) + `<p class="detalhe">${t(st.ocupado ? s.lendo : s.semPlano)}</p>` + botoes(`<button type="button" data-su="revisar">${t(s.revisarDeNovo)}</button>`)
      const ops = p.operacoes.map((o) => `<li><code>${t(o.alvo || '.')}</code> · ${t(estadoTxt(o.estado))}</li>`).join('')
      const ofertas = p.ofertas.map((o) => `<li><b>${t(o.bot)}</b> · ${t(o.existe ? s.jaExisteNaoRecria : s.seraOferecido)}</li>`).join('')
      const souls = p.soul.map((x) => `<fieldset class="resp-questao"><legend><b>${t(x.bot)}</b></legend><pre class="resp-previa">${t(x.texto)}</pre><label class="linha-check"><input type="checkbox" data-su-consent="${t(x.bot)}"${marcado(st.consent[x.bot])}> ${t(s.permito(x.bot))}</label><p class="detalhe">${t(s.permitoDetalhe)}</p></fieldset>`).join('')
      const globais = (p.skillsGlobais ?? []).map((g) => `<li><code>${t(g.alvo)}</code> · ${t(s.globaisEstado[g.estado] ?? g.estado)}</li>`).join('')
      return cab(s.revisaoTitulo, s.revisaoAjuda) + (p.problemas.length ? `<div class="aviso">${p.problemas.map((x) => `<p>${t(x)}</p>`).join('')}</div>` : '') +
        `<h3>${t(s.pastasArquivos)}</h3>${ops ? `<ul class="su-lista">${ops}</ul>` : `<p class="detalhe">${t(s.nadaNaPasta)}</p>`}<h3>${t(s.botsOferecidos)}</h3>${ofertas ? `<ul class="su-lista">${ofertas}</ul>` : `<p class="detalhe">${t(s.nenhumBot)}</p>`}` +
        (st.entrada.base && st.entrada.skills.length ? `<h3>${t(s.globaisRevisao)}</h3><fieldset class="resp-questao"><legend><label class="linha-check"><input type="checkbox" data-su-globais${st.entrada.skillsGlobais?.instalar ? ' checked' : ''}> ${t(s.globaisTitulo)}</label></legend><p class="detalhe">${t(s.globaisAjuda)}</p>${(p.destinosSkills ?? []).length ? `<ul class="su-lista">${p.destinosSkills.map((d) => `<li><code>${t(d)}</code></li>`).join('')}</ul>` : ''}${globais ? `<ul class="su-lista">${globais}</ul>` : `<p class="detalhe">${t(s.globaisNada)}</p>`}</fieldset>` : '') +
        (souls ? `<h3>${t(s.soulTitulo)}</h3><p class="detalhe">${t(s.soulAjuda)}</p>${souls}` : '') +
        botoes(`<button type="button" data-su="revisar"${st.ocupado ? ' disabled' : ''}>${t(s.revisarDeNovo)}</button><button type="button" class="acao-primaria" data-su="aplicar"${st.ocupado ? ' disabled' : ''}>${t(s.aplicar)}</button>`)
    },
    aplicado: () => {
      const s = S()
      if (!(st.resultado ?? []).length) return cab(s.aplicadoTitulo, s.aplicadoAjuda) + `<p class="detalhe" role="status">${t(s.soConfig)}</p>` + botoes()
      return cab(s.aplicadoTitulo, s.aplicadoAjuda) + `<ul class="su-lista">${(st.resultado ?? []).map((r) => `<li><code>${t(r.alvo)}</code> · ${t(estadoTxt(r.estado))}${r.motivo ? ` · ${t(r.motivo)}` : ''}</li>`).join('')}</ul>` + botoes()
    },
    criarBots: () => {
      const s = S(), p = st.plano
      const prompt = p ? promptTexto(p) : ''
      const lista = (st.bots.length ? st.bots : st.entrada.bots.map((b) => ({ nome: b.nome, etapa: 'pendente', lado: 'pendente', pasta: 'desconhecida' }))).map((b) => `<li><b>${t(b.nome)}</b> · ${t(estadoTxt(b.etapa))}${b.etapa === 'aceito' ? ` · ${t(b.lado === 'ok' ? s.noGrupo : s.organizando)}${b.pasta !== 'ok' ? ` · ${t(estadoTxt(b.pasta))}` : ''}` : ''}</li>`).join('')
      return cab(s.criarTitulo, s.criarAjuda) + (prompt ? `<pre class="resp-previa" id="su-prompt">${t(prompt)}</pre><p><button type="button" data-su="copiar">${t(s.copiarPrompt)}</button> <span class="detalhe" role="status">${t(st.copiado)}</span></p>` : `<p class="detalhe">${t(s.nadaACriar)}</p>`) +
        `<h3>${t(s.estadoBots)}</h3>${st.botsErro ? `<p class="aviso" role="alert">${t(st.botsErro)}</p>` : ''}<ul class="su-lista">${lista}</ul><p class="detalhe">${t(timer ? s.verificando : s.verificacaoParada)} <button type="button" data-su="verificar">${t(s.verificarAgora)}</button></p>` + botoes()
    },
    completarBots: () => {
      const s = S(), p = st.plano
      const linhas = (p?.soul ?? []).map((x) => {
        const b = st.bots.find((y) => y.nome.toLowerCase() === x.bot.toLowerCase()), aceito = b?.etapa === 'aceito', ok = !!st.consent[x.bot]
        const pv = st.previas[x.bot], feito = st.feitos[x.bot]
        let corpo = ''
        if (!aceito) corpo = `<p class="detalhe">${t(s.aindaNaoAceito)}</p>`
        else if (!ok) corpo = `<p class="detalhe">${t(s.semPermissao)}</p><p class="detalhe">${t(s.copiarAMao)}</p><pre class="resp-previa">${t(x.texto)}</pre>`
        else if (pv) corpo = pv.estado === 'bloqueado' ? `<p class="aviso">${t(pv.motivo || s.erroGeral)}</p><pre class="resp-previa">${t(x.texto)}</pre>` : pv.estado === 'igual' ? `<p class="detalhe">${t(s.jaIgual)}</p>` : `<p class="detalhe">${t(s.previaFinal)}</p><pre class="resp-previa">${t(pv.depois)}</pre><button type="button" class="acao-primaria" data-su-gravar="${t(x.bot)}"${st.ocupado ? ' disabled' : ''}>${t(s.gravarSoul)}</button>`
        else corpo = `<button type="button" data-su-previa="${t(x.bot)}"${st.ocupado ? ' disabled' : ''}>${t(s.verPrevia)}</button>`
        const aviso = feito?.aviso ? `<p class="aviso" role="status">${t(feito.aviso)}</p>${feito.desfazerPrevia ? `<pre class="resp-previa">${t(feito.desfazerPrevia.depois)}</pre><button type="button" class="acao-primaria" data-su-desfazer-ok="${t(x.bot)}">${t(s.confirmarDesfazer)}</button>` : ''}` : ''
        const res = feito ? (feito.ok ? `${aviso || `<p class="ok" role="status">${t(feito.desfeito ? s.desfeito : s.gravado)}</p>`}${feito.itens ? `<ul class="su-lista">${feito.itens.map((r) => `<li><code>${t(r.alvo)}</code> · ${t(estadoTxt(r.estado))}${r.motivo ? ` · ${t(r.motivo)}` : ''}</li>`).join('')}</ul>` : ''}` : `<p class="aviso" role="alert">${t(feito.erro || s.erroGeral)}</p>`) : ''
        return `<fieldset class="resp-questao"><legend><b>${t(x.bot)}</b></legend>${res}${corpo}${feito?.ok && !feito.desfeito ? `<button type="button" data-su-desfazer="${t(x.bot)}">${t(s.desfazer)}</button>` : ''}</fieldset>`
      }).join('')
      return cab(s.completarTitulo, s.completarAjuda) + (linhas || `<p class="detalhe">${t(s.nadaACompletar)}</p>`) + botoes()
    },
    organizar: () => {
      const s = S(), e = st.entrada
      return cab(s.organizarTitulo, s.organizarAjuda) + e.grupos.map((g) => {
        const nomes = e.bots.filter((b) => b.grupo === g.id).map((b) => b.nome)
        return `<fieldset class="resp-questao"><legend><b>${t(g.emoji ? g.emoji + ' ' : '')}${t(g.nome)}</b></legend>${nomes.length ? `<p>${t(s.passosGrupo(g.nome, nomes))}</p>` : `<p class="detalhe">${t(s.grupoSemBots)}</p>`}<label class="linha-check"><input type="checkbox" data-su-fiz="${t(g.id)}"${marcado(st.organizado[g.id])}> ${t(s.fiz)}</label></fieldset>`
      }).join('') + `<p class="detalhe">${t(s.organizarNota)}</p>` + botoes()
    },
    fim: () => {
      const s = S(), pend = st.bots.filter((b) => b.etapa === 'pendente').map((b) => b.nome)
      return cab(s.fimTitulo) + `<ul><li>${t(s.fimGrupos(st.entrada.grupos.length))}</li><li>${t(s.fimBots(st.entrada.bots.length, pend))}</li><li>${t(s.fimRefazer)}</li></ul>` +
        ((st.plano?.skillsGlobais ?? []).some((g) => g.estado === 'novo' || g.estado === 'atualizar') ? `<p><button type="button" data-su="desfazerSkills"${st.ocupado ? ' disabled' : ''}>${t(s.globaisDesfazer)}</button> <span class="detalhe" role="status">${t(st.skillsDesfeitas ?? '')}</span></p>` : '') + botoes()
    }
  }
  const promptTexto = (p) => {
    const novas = p.ofertas.filter((o) => !o.existe)
    return novas.length ? `${S().promptCab(novas.length)}\n\n${novas.map((o, i) => `${i + 1}. ${o.comando}`).join('\n')}\n` : ''
  }

  function html() { return `<section class="su" data-setup>${(TELAS[st.passo] ?? TELAS.preset)()}</section>` }

  async function clique(d, b) {
    if (!st || st.ocupado) return
    const e = st.entrada
    if (d.su === 'sair' || d.su === 'fechar') { paraPolling(); aoFechar(st.passo === 'fim' || !!st.resultado); return }
    if (d.su === 'voltar') return volta()
    if (d.su === 'avancar') return avanca()
    if (d.suPreset) return escolhePreset(d.suPreset)
    if (d.su === 'sugestao') { e.base = st.sugestao; return aoMudar() }
    if (d.su === 'semPasta') { e.base = ''; e.especialistas = []; e.skills = []; return aoMudar() }
    if (d.su === 'maisGrupo' && e.grupos.length < 8) { e.grupos.push({ id: '', nome: '', emoji: '' }); return aoMudar() }
    if (d.suTirarGrupo !== undefined && e.grupos.length > 1) { e.grupos.splice(Number(d.suTirarGrupo), 1); return aoMudar() }
    if (d.su === 'maisBot') { e.bots.push({ nome: '', grupo: e.grupos[0].id, agente: '', faz: '' }); return aoMudar() }
    if (d.suTirarBot !== undefined) { e.bots.splice(Number(d.suTirarBot), 1); return aoMudar() }
    if (d.su === 'revisar') return revisa()
    if (d.su === 'aplicar') return aplica()
    if (d.su === 'verificar') { await leBots(); if (!timer && st.bots.some((x) => x.etapa === 'pendente')) comecaPolling(); return }
    if (d.su === 'copiar') {
      try { await navigator.clipboard.writeText(promptTexto(st.plano)); st.copiado = S().copiado } catch { st.copiado = S().copieAMao }
      return aoMudar()
    }
    if (d.su === 'desfazerSkills') {
      st.ocupado = true; aoMudar()
      try { const r = await chama('equipe.setup.desfazerSkills'); st.skillsDesfeitas = r.ok ? S().globaisDesfeitas(r.removidos, r.mantidos) : r.erro || S().erroGeral } catch { st.skillsDesfeitas = S().erroGeral } finally { st.ocupado = false; aoMudar() }
      return
    }
    if (d.suPrevia) return previa(d.suPrevia)
    if (d.suGravar) return completa(d.suGravar)
    if (d.suDesfazer) return desfaz(d.suDesfazer)
    if (d.suDesfazerOk) return desfaz(d.suDesfazerOk, st.feitos[d.suDesfazerOk]?.desfazerPrevia?.hash)
  }

  function muda(alvo) {
    if (!st?.entrada) return
    const d = alvo.dataset, e = st.entrada, linha = alvo.closest?.('[data-su-i]'), i = linha ? Number(linha.dataset.suI) : -1
    if (d.suCampo === 'base') e.base = alvo.value.trim()
    else if (d.suGrupo && e.grupos[i]) {
      const g = e.grupos[i], antigo = g.id
      g[d.suGrupo] = alvo.value
      if (d.suGrupo === 'nome' && (!antigo || antigo === slug(g.nomeAnterior ?? ''))) { g.id = slug(alvo.value); const campoId = linha.querySelector?.('[data-su-grupo=id]'); if (campoId) campoId.value = g.id }
      g.nomeAnterior = g.nome
      if (d.suGrupo === 'id' || g.id !== antigo) { for (const b of e.bots) if (b.grupo === antigo) b.grupo = g.id; for (const x of e.especialistas) if (x.grupo === antigo) x.grupo = g.id }
    }
    else if (d.suBot && e.bots[i]) e.bots[i][d.suBot] = alvo.value
    else if (d.suEsp) {
      const [grupo, id] = d.suEsp.split('/'), c = st.catalogo.find((x) => x.id === id)
      e.especialistas = e.especialistas.filter((x) => !(x.grupo === grupo && x.id === id))
      if (alvo.checked && c) e.especialistas.push({ ...c, grupo })
      if (!e.especialistas.length) e.skills = e.skills.filter((s) => s.id !== 'chamar')
      aoMudar()
    }
    else if (d.suSkill) { e.skills = e.skills.filter((s) => s.id !== d.suSkill); if (alvo.checked) { e.skills.push({ id: d.suSkill, modo: 'atalho' }); if (!e.skillsGlobais) e.skillsGlobais = { instalar: true, modo: 'ponteiro' } } aoMudar() }
    else if ('suGlobais' in d) { e.skillsGlobais = { modo: e.skillsGlobais?.modo ?? 'ponteiro', instalar: !!alvo.checked }; if (st.passo === 'revisao') { void revisa(); return } aoMudar() }
    else if ('suGlobaisModo' in d) { e.skillsGlobais = { instalar: true, modo: alvo.value === 'completa' ? 'completa' : 'ponteiro' } }
    else if (d.suModo) { const s = e.skills.find((x) => x.id === d.suModo); if (s) s.modo = alvo.value === 'copia' ? 'copia' : 'atalho' }
    else if (d.suRegra) {
      const atual = e.regras.find((r) => r.id === d.suRegra)
      e.regras = e.regras.filter((r) => r.id !== d.suRegra)
      if (alvo.checked) e.regras.push(atual ?? { id: d.suRegra })
      aoMudar()
    }
    else if (d.suTexto) {
      const r = e.regras.find((x) => x.id === d.suTexto), padrao = st.regrasTexto.find((x) => x.id === d.suTexto)?.texto
      if (r) { if (alvo.value === padrao) delete r.texto; else r.texto = alvo.value }
    }
    else if (d.suConsent) { st.consent[d.suConsent] = !!alvo.checked; delete st.previas[d.suConsent] }
    else if (d.suFiz) st.organizado[d.suFiz] = !!alvo.checked
    // Any change to the plan invalidates the reviewed plan and the consent boxes.
    if (!d.suConsent && !d.suFiz && st.passo !== 'revisao') { st.plano = null }
  }

  return {
    abre(estado) { novo(estado); aoMudar() },
    ativo: () => !!st,
    html, clique, muda,
    fecha() { paraPolling(); st = null },
    /** Test helper: current state. */
    _estado: () => st
  }
}
