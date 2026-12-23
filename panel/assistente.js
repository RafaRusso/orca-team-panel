// Configuration assistant: opt-in setup inside <dialog id="assistente"> (index.html).
// Nothing is written to disk while navigating or if canceled. Config and folder preparation only run
// when the user explicitly clicks "Create specialist" or "Save & open panel" on the final step.
import { detectaLocale, getLocale, resolveLocale, setLocale, T } from './textos.js'

const t = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const A = T.as

/** Side identifier derived from name: lowercase ASCII letters, digits, and hyphens (up to 40 chars). */
export const slugDoLado = (nome) => String(nome ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)

/** Localized side presets offered in the assistant (single General by default; Personal & Work optional). */
export const presets = () => ({
  unico: [{ id: 'geral', nome: A.presetGeral, emoji: '👥' }],
  exemplo: A.presetExemplo.map((l) => ({ ...l }))
})

/** Steps in order. 'pasta' and 'especialista' are hidden in Orca-only mode. */
export const TELAS = ['boasVindas', 'pasta', 'lados', 'bots', 'especialista', 'retratos', 'status', 'fim']
export const visiveis = (modo) => TELAS.filter((n) => !(modo === 'orca' && (n === 'pasta' || n === 'especialista')))

const ehUsuarioPadrao = (u) => !u || u === 'Você' || u === 'You'
const ehGrupoPadrao = (g) => !g || g === 'Geral' || g === 'General'
const pastaSugeridaPara = (sugestao, loc) => String(sugestao ?? '').replace(/([\\/])(?:Team|Equipe)$/, `$1${loc === 'pt-BR' ? 'Equipe' : 'Team'}`)
const nomeIdioma = (v) => v === 'en' ? A.idiomaEn : v === 'pt-BR' ? A.idiomaPtBr : A.idiomaAuto

export function assistente(api, aoFechar, aoMudarIdioma) {
  const janela = document.getElementById('assistente')
  janela.querySelector('form')?.addEventListener?.('submit', (e) => e.preventDefault())
  const titulo = janela.querySelector('#as-titulo'), passoEl = janela.querySelector('#as-passo'), corpo = janela.querySelector('#as-corpo')
  const erro = janela.querySelector('#as-erro'), cancelar = janela.querySelector('#as-cancelar')
  const voltar = janela.querySelector('#as-voltar'), pular = janela.querySelector('#as-pular'), continuar = janela.querySelector('#as-continuar')
  let st = null, ocupado = false

  const comeca = (estado) => {
    const c = estado.config
    const locInicial = estado.localeEfetivo || getLocale()
    if (locInicial !== getLocale()) setLocale(locInicial)
    const ps = presets()
    const temLados = c.lados.length > 1 || (c.lados[0] && c.lados[0].id !== 'geral')
    const ladosBase = temLados ? c.lados : ps.unico
    let preset = temLados ? 'custom' : 'unico'
    const ids = JSON.stringify(ladosBase.map((l) => l.id))
    if (preset === 'custom' && (ids === JSON.stringify(ps.exemplo.map((l) => l.id)) || ids === JSON.stringify(['pessoal', 'trabalho']) || ids === JSON.stringify(['personal', 'work']))) {
      preset = 'exemplo'
    }
    const sugestaoInicial = pastaSugeridaPara(estado.sugestao, locInicial)
    st = {
      modo: c.baseDir ? 'pasta' : 'orca',
      idioma: c.idioma || 'auto',
      localeInicial: locInicial,
      salvou: false,
      usuario: ehUsuarioPadrao(c.usuario) ? T.vocePadrao : c.usuario,
      grupoPadrao: ehGrupoPadrao(c.padroes?.grupo) ? T.padraoGrupo : c.padroes.grupo,
      baseDir: c.baseDir,
      sugestao: sugestaoInicial,
      preset,
      lados: ladosBase.map((l) => ({ id: l.id, nome: l.nome, emoji: l.emoji, mexeuNoId: true })),
      bots: [], botsLado: { ...c.bots }, botsErro: '',
      recursos: { ...c.recursos }, validacao: null, teste: '', criados: '', idx: 0,
      configAtual: c, layout: null
    }
  }
  const ordem = () => visiveis(st.modo)
  const config = (passo, concluido) => ({
    ...st.configAtual,
    idioma: st.idioma,
    usuario: st.usuario.trim() || T.vocePadrao,
    baseDir: st.modo === 'pasta' ? st.baseDir.trim() : '',
    lados: st.lados.map((l) => ({ id: l.id, nome: l.nome.trim(), emoji: l.emoji.trim(), pistas: [l.id.toUpperCase()] })),
    bots: Object.fromEntries(Object.entries(st.botsLado).filter(([, v]) => st.lados.some((l) => l.id === v))),
    padroes: { ...st.configAtual.padroes, grupo: st.grupoPadrao },
    recursos: st.recursos,
    assistente: { passo, concluido },
    // Existing folder with a legacy layout: point to it without moving files.
    pastas: { ...st.configAtual.pastas, ...(st.layout ?? {}) }
  })
  async function grava(passo, concluido = false) {
    const r = await api.plugin.request('equipe.config.gravar', { config: config(passo, concluido) })
    if (!r.ok) throw new Error(r.erro || A.erroSalvar)
    st.configAtual = r.estado.config
    st.salvou = true
    return r.estado
  }

  const TELA = {
    boasVindas: () => `<p>${t(A.boasVindasTexto)}</p>
      <label>${t(A.idiomaRotulo)}
        <select data-campo="idioma">
          <option value="auto" ${st.idioma === 'auto' ? 'selected' : ''}>${t(A.idiomaAuto)}</option>
          <option value="en" ${st.idioma === 'en' ? 'selected' : ''}>${t(A.idiomaEn)}</option>
          <option value="pt-BR" ${st.idioma === 'pt-BR' ? 'selected' : ''}>${t(A.idiomaPtBr)}</option>
        </select>
      </label>
      <label>${t(A.usuarioRotulo)}<input data-campo="usuario" value="${t(st.usuario)}" maxlength="40"></label>
      <div class="opcoes" role="radiogroup">
        <label><input type="radio" name="modo" value="orca" ${st.modo === 'orca' ? 'checked' : ''}> <b>${t(A.modoSoOrca)}</b><span class="detalhe">${t(A.modoSoOrcaDica)}</span></label>
        <label><input type="radio" name="modo" value="pasta" ${st.modo === 'pasta' ? 'checked' : ''}> <b>${t(A.modoPasta)}</b><span class="detalhe">${t(A.modoPastaDica)}</span></label>
      </div>`,
    pasta: () => `<h3>${t(A.pastaTitulo)}</h3>
      <label>${t(A.pastaRotulo)}<input data-campo="baseDir" value="${t(st.baseDir)}" maxlength="1024" placeholder="${t(st.sugestao)}"></label>
      <button type="button" data-acao="sugestao">${t(A.usarSugestao)}</button>
      <p class="detalhe" id="as-validacao" role="status">${t(textoValidacao())}</p>`,
    lados: () => `<h3>${t(A.ladosTitulo)}</h3><p class="detalhe">${t(A.ladosAjuda)}</p>
      <div class="chips" role="group">${[['unico', A.ladosUnico], ['exemplo', A.ladosExemplo], ['custom', A.ladosPersonalizado]].map(([k, n]) => `<button type="button" data-preset="${k}" aria-pressed="${st.preset === k}">${t(n)}</button>`).join('')}</div>
      <div id="as-lados">${st.lados.map((l, i) => `<div class="lado-linha" data-i="${i}">
        <label>${t(A.ladoNome)}<input data-lado-campo="nome" value="${t(l.nome)}" maxlength="40"></label>
        <label>${t(A.ladoId)}<input data-lado-campo="id" value="${t(l.id)}" maxlength="40"></label>
        <label>${t(A.ladoEmoji)}<input data-lado-campo="emoji" value="${t(l.emoji)}" maxlength="32"></label>
        ${st.lados.length > 1 ? `<button type="button" data-tirar="${i}">${t(A.ladoTirar)}</button>` : ''}</div>`).join('')}</div>
      ${st.preset === 'custom' && st.lados.length < 8 ? `<button type="button" data-acao="mais">${t(A.ladoMais)}</button>` : ''}`,
    bots: () => `<h3>${t(A.botsTitulo)}</h3>
      ${st.botsErro ? `<p class="aviso">${t(st.botsErro)}</p>` : st.bots.length ? `<ul class="lista-bots">${st.bots.map((b) => `<li><b>${t(b.nome)}</b> <span class="detalhe">${t(A.botsAgente)}: ${t(b.agente)}${b.funcao ? ' · ' + t(b.funcao) : ''}</span>
        ${st.lados.length > 1 ? `<label>${t(A.botsLado)} <select data-bot="${t(b.id)}"><option value="">${t(T.semLado)}</option>${st.lados.map((l) => `<option value="${t(l.id)}" ${(st.botsLado[b.id] ?? b.lado) === l.id ? 'selected' : ''}>${t(l.nome)}</option>`).join('')}</select></label>` : ''}</li>`).join('')}</ul>` : `<p class="detalhe">${t(A.botsNenhum)}</p>`}
      <button type="button" data-acao="botsLer">${t(A.botsLer)}</button>`,
    especialista: () => `<h3>${t(A.espTitulo)}</h3><p class="detalhe">${t(A.espAjuda)}</p>
      <div class="chips">${A.espExemplos.map(([n], i) => `<button type="button" data-exemplo="${i}">${t(n)}</button>`).join('')}</div>
      <label>${t(A.espNome)}<input data-esp="nome" maxlength="40"></label>
      <label>${t(A.espFuncao)}<input data-esp="funcao" maxlength="100"></label>
      <label>${t(A.espContexto)}<textarea data-esp="contexto" rows="4" maxlength="5000"></textarea></label>
      ${st.lados.length > 1 ? `<label>${t(A.espLado)} <select data-esp="lado">${st.lados.map((l) => `<option value="${t(l.id)}">${t(l.nome)}</option>`).join('')}</select></label>` : ''}
      <button type="button" data-acao="criarEsp">${t(A.espCriar)}</button><p class="detalhe" role="status">${t(st.criados)}</p>`,
    retratos: () => `<h3>${t(A.retTitulo)}</h3>
      <ul><li><b>${t(A.retInicial)}</b></li><li><b>${t(A.retFoto)}</b></li><li><b>${t(A.retMascotes)}</b></li></ul><p class="detalhe">${t(A.retDica)}</p>`,
    status: () => `<h3>${t(A.statusTitulo)}</h3>
      <button type="button" data-acao="testar">${t(A.statusTestar)}</button> <span class="detalhe" role="status">${t(st.teste)}</span>
      <label class="linha-check"><input type="checkbox" data-recurso="notificacoes" ${st.recursos.notificacoes ? 'checked' : ''}> ${t(A.statusNotif)}</label>
      <label class="linha-check"><input type="checkbox" data-recurso="alarme" ${st.recursos.alarme && st.modo === 'pasta' ? 'checked' : ''} ${st.modo === 'pasta' ? '' : 'disabled'}> ${t(A.statusAlarme)}</label>`,
    fim: () => `<h3>${t(A.fimTitulo)}</h3><h4>${t(A.fimResumo)}</h4>
      <ul><li>${t(A.fimIdioma)}: ${t(nomeIdioma(st.idioma))}</li>
      <li>${t(A.fimPasta)}: ${st.modo === 'pasta' ? `<code>${t(st.baseDir)}</code>` : t(A.fimSemPasta)}</li>
      <li>${t(A.fimLados)}: ${st.lados.map((l) => `${t(l.emoji)} ${t(l.nome)}`).join(', ')}</li>
      <li>${t(A.fimBots)}: ${st.bots.length}</li></ul><p class="detalhe">${t(A.fimDepois)}</p>`
  }
  const textoValidacao = () => !st.validacao ? '' : st.validacao.estado === 'invalida' ? st.validacao.motivo
    : st.validacao.temEquipe ? A.pastaEquipe(st.validacao.ladosEncontrados ?? []) : st.validacao.estado === 'nova' ? A.pastaNova : A.pastaExistente

  function desenha() {
    const lista = ordem(), n = st.idx + 1
    titulo.textContent = A.titulo
    passoEl.textContent = A.passo(n, lista.length)
    corpo.innerHTML = TELA[lista[st.idx]]()
    if (cancelar) cancelar.textContent = T.cancelar
    voltar.textContent = A.voltar; voltar.hidden = st.idx === 0
    continuar.textContent = lista[st.idx] === 'fim' ? A.concluir : A.continuar
    const opcional = ['bots', 'especialista', 'retratos', 'status'].includes(lista[st.idx])
    pular.textContent = A.pular; pular.hidden = !opcional || st.idx === lista.length - 1
    erro.textContent = ''
  }
  const diz = (s) => { erro.textContent = s }
  const trava = (sim) => { ocupado = sim; for (const b of [cancelar, voltar, pular, continuar]) if (b) b.disabled = sim }

  function aplicaPreviewIdioma(idioma) {
    const loc = idioma === 'auto' ? resolveLocale(detectaLocale()) : resolveLocale(idioma)
    const eraPadrao = ehUsuarioPadrao(st.usuario)
    const eraGrupoPadrao = ehGrupoPadrao(st.grupoPadrao)
    const antigaSugestao = st.sugestao
    setLocale(loc)
    if (eraPadrao) st.usuario = T.vocePadrao
    if (eraGrupoPadrao) st.grupoPadrao = T.padraoGrupo
    const novaSugestao = pastaSugeridaPara(antigaSugestao, loc)
    if (st.baseDir === antigaSugestao) st.baseDir = novaSugestao
    st.sugestao = novaSugestao
    if (st.preset === 'unico' || st.preset === 'exemplo') {
      st.lados = presets()[st.preset].map((l) => ({ ...l, mexeuNoId: true }))
    }
    aoMudarIdioma?.(loc)
    desenha()
  }

  function fechaSemSalvar() {
    if (ocupado) return
    if (st && !st.salvou && getLocale() !== st.localeInicial) {
      setLocale(st.localeInicial)
      aoMudarIdioma?.(st.localeInicial)
    }
    janela.close()
  }

  corpo.addEventListener('input', (e) => {
    const c = e.target
    if (c.dataset.campo === 'usuario') st.usuario = c.value
    else if (c.dataset.campo === 'baseDir') { st.baseDir = c.value; confere() }
    else if (c.dataset.ladoCampo) {
      const l = st.lados[Number(c.closest('[data-i]').dataset.i)], k = c.dataset.ladoCampo
      l[k] = c.value
      if (k === 'nome' && !l.mexeuNoId) { l.id = slugDoLado(l.nome); c.closest('[data-i]').querySelector('[data-lado-campo=id]').value = l.id }
      if (k === 'id') l.mexeuNoId = true
      st.preset = 'custom'
    }
  })
  corpo.addEventListener('change', (e) => {
    const c = e.target
    if (c.dataset.campo === 'idioma') { st.idioma = c.value; aplicaPreviewIdioma(st.idioma) }
    else if (c.name === 'modo') { st.modo = c.value; if (st.modo === 'pasta' && !st.baseDir) st.baseDir = st.sugestao; desenha() }
    else if (c.dataset.bot) { if (c.value) st.botsLado[c.dataset.bot] = c.value; else delete st.botsLado[c.dataset.bot] }
    else if (c.dataset.recurso) st.recursos[c.dataset.recurso] = c.checked
  })
  let esperaConferir = 0
  function confere() {
    clearTimeout(esperaConferir)
    st.validacao = null
    const alvo = corpo.querySelector('#as-validacao'); if (alvo) alvo.textContent = A.pastaConferindo
    esperaConferir = setTimeout(async () => {
      const caminho = st.baseDir
      try { const r = await api.plugin.request('equipe.pasta.validar', { caminho }); if (caminho === st.baseDir) st.validacao = r } catch { st.validacao = { ok: false, estado: 'invalida', motivo: A.erroSalvar } }
      const a = corpo.querySelector('#as-validacao'); if (a) a.textContent = textoValidacao()
    }, 300)
  }
  corpo.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b || ocupado) return
    const d = b.dataset
    if (d.preset) {
      st.preset = d.preset
      if (d.preset !== 'custom') st.lados = presets()[d.preset].map((l) => ({ ...l, mexeuNoId: true }))
      desenha()
    } else if (d.tirar !== undefined) { st.lados.splice(Number(d.tirar), 1); desenha() }
    else if (d.acao === 'mais') { st.lados.push({ id: '', nome: '', emoji: '', mexeuNoId: false }); desenha() }
    else if (d.acao === 'sugestao') { st.baseDir = st.sugestao; desenha(); confere() }
    else if (d.acao === 'botsLer') await leBots()
    else if (d.acao === 'testar') await testa()
    else if (d.acao === 'criarEsp') await criaEsp()
    else if (d.exemplo !== undefined) { const [n, f] = A.espExemplos[Number(d.exemplo)]; corpo.querySelector('[data-esp=nome]').value = n; corpo.querySelector('[data-esp=funcao]').value = f }
  })

  async function leBots() {
    trava(true); diz('')
    try {
      const r = await api.plugin.request('equipe.bots.listar')
      st.bots = r.bots ?? []; st.botsErro = r.ok ? '' : r.erro || A.botsErro
    } catch { st.bots = []; st.botsErro = A.botsErro } finally { trava(false) }
    desenha()
  }
  async function testa() {
    trava(true)
    try { const r = await api.plugin.request('equipe.agentes.testar'); st.teste = r.ok ? A.statusAchei(r.total, r.trabalhando, r.esperando) : r.erro || A.botsErro } catch { st.teste = A.botsErro } finally { trava(false) }
    desenha()
  }
  async function criaEsp() {
    const v = (k) => corpo.querySelector(`[data-esp=${k}]`)?.value.trim() ?? ''
    if (!v('nome') || !v('funcao') || !v('contexto')) { diz(A.espObrigatorios); return }
    trava(true); diz('')
    try {
      // Only prepare the team folder when the user explicitly requests creating a specialist.
      await grava(st.idx, false)
      const prep = await api.plugin.request('equipe.pasta.preparar')
      if (!prep.ok) { diz(prep.erro || A.erroSalvar); return }
      const r = await api.plugin.request('equipe.criar', { lado: v('lado') || st.lados[0].id, nome: v('nome'), funcao: v('funcao'), contexto: v('contexto') })
      if (!r.ok) { diz(r.erro || A.erroSalvar); return }
      st.criados = A.espCriado(v('nome'))
      desenha()
    } catch (e) { diz(`${A.erroSalvar} ${e instanceof Error ? e.message : ''}`.trim()) } finally { trava(false) }
  }

  /** Validates the current step and loads read-only data for the next step without writing to disk. */
  async function adiante() {
    const lista = ordem(), atual = lista[st.idx]
    if (atual === 'boasVindas' && st.modo === 'pasta' && !st.baseDir.trim()) st.baseDir = st.sugestao
    if (atual === 'pasta') {
      const r = await api.plugin.request('equipe.pasta.validar', { caminho: st.baseDir })
      st.validacao = r
      if (!r.ok) throw new Error(r.motivo || A.erroSalvar)
      st.layout = r.layout ?? null
      if (r.temEquipe && r.ladosEncontrados?.length && st.preset !== 'custom' && !st.lados.some((l) => r.ladosEncontrados.includes(l.id))) {
        st.lados = r.ladosEncontrados.map((id) => ({ id, nome: id[0].toUpperCase() + id.slice(1), emoji: '', mexeuNoId: true })); st.preset = 'custom'
      }
    }
    if (atual === 'lados') {
      if (st.lados.some((l) => !l.nome.trim() || !l.id.trim())) throw new Error(A.ladoNome + ' / ' + A.ladoId + '.')
      for (const l of st.lados) l.id = slugDoLado(l.id)
    }
    const prox = lista[st.idx + 1]
    if (prox === 'bots' && !st.bots.length && !st.botsErro) await leBots()
    if (prox === 'status') for (const b of st.bots) if (!(b.id in st.botsLado) && b.lado !== 'sem' && st.lados.some((l) => l.id === b.lado)) st.botsLado[b.id] = b.lado
  }
  continuar.onclick = async () => {
    if (ocupado) return
    trava(true); diz(ordem()[st.idx] === 'fim' ? A.salvando : '')
    try {
      const lista = ordem()
      if (lista[st.idx] === 'fim') {
        if (st.modo === 'pasta') {
          await grava(st.idx, false)
          const r = await api.plugin.request('equipe.pasta.preparar')
          if (!r.ok) throw new Error(r.erro || A.erroSalvar)
        }
        await grava(st.idx, true)
        janela.close(); await aoFechar?.()
        return
      }
      await adiante()
      st.idx++; desenha()
    } catch (e) { diz(`${A.erroSalvar} ${e instanceof Error ? e.message : ''}`.trim()) } finally { trava(false) }
  }
  voltar.onclick = () => { if (!ocupado && st.idx > 0) { st.idx--; desenha() } }
  if (cancelar) cancelar.onclick = fechaSemSalvar
  pular.onclick = () => { if (!ocupado && st.idx < ordem().length - 1) { st.idx++; desenha() } }
  janela.oncancel = (e) => {
    if (ocupado) { e.preventDefault(); return }
    if (st && !st.salvou && getLocale() !== st.localeInicial) {
      setLocale(st.localeInicial)
      aoMudarIdioma?.(st.localeInicial)
    }
  }

  return {
    abre(estado) {
      comeca(estado)
      st.idx = 0
      desenha()
      if (!janela.open) janela.showModal()
      if (st.modo === 'pasta' && st.baseDir) confere()
    }
  }
}
