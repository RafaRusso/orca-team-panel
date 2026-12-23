// "Update skills and rules": one preview of every file that changes, a box per bot SOUL, Apply and Undo. Nothing is written
// without a click. Every string from the worker goes through `t()` before it becomes HTML.

export function criaManutencao(api, { t, T, aoMudar, aoFechar }) {
  const M = () => T.mt
  let st = null
  const chama = (nome, entrada) => api.plugin.request(nome, entrada, { timeoutMs: 120_000 })

  async function le() {
    st.ocupado = true; st.erro = ''; aoMudar()
    try {
      const r = await chama('equipe.manutencao.plano')
      if (!r.ok) { st.erro = r.erro || M().erro; st.plano = null } else { st.plano = r; st.souls = {} }
    } catch { st.erro = M().erro; st.plano = null } finally { st.ocupado = false; aoMudar() }
  }
  async function aplica() {
    if (!st.plano) return
    st.ocupado = true; st.erro = ''; aoMudar()
    try {
      const r = await chama('equipe.manutencao.aplicar', { hash: st.plano.hash, souls: Object.keys(st.souls).filter((b) => st.souls[b]) })
      if (r.ok) { st.resultado = r.resultado; st.feito = true } else st.erro = r.erro || M().erro
    } catch { st.erro = M().erro } finally { st.ocupado = false; aoMudar() }
  }
  async function desfaz() {
    st.ocupado = true; aoMudar()
    try { const r = await chama('equipe.manutencao.desfazer'); st.desfeito = r.ok ? M().desfeito(r.restaurados, r.mantidos) : r.erro || M().erro } catch { st.desfeito = M().erro } finally { st.ocupado = false; aoMudar() }
  }

  async function previaRemover() {
    st.ocupado = true; aoMudar()
    try { const r = await chama('equipe.skills.previaRemover'); st.remover = r.ok ? { remover: r.remover, manter: r.manter } : null; if (!r.ok) st.erro = r.erro || M().erro } catch { st.erro = M().erro } finally { st.ocupado = false; aoMudar() }
  }
  async function remove() {
    st.ocupado = true; aoMudar()
    try { const r = await chama('equipe.setup.desfazerSkills'); if (r.ok) { st.removidas = M().removidas(r.removidos, r.mantidos); st.remover = null } else st.erro = r.erro || M().erro } catch { st.erro = M().erro } finally { st.ocupado = false; aoMudar() }
  }
  /** Section "Remove the skills Team Panel installed": preview first, then confirm. */
  function secaoRemover() {
    const s = M(), dis = st.ocupado ? ' disabled' : ''
    let h = `<h3>${t(s.remover)}</h3><p class="detalhe">${t(s.removerAjuda)}</p>`
    if (st.removidas) return h + `<p class="ok" role="status">${t(st.removidas)}</p>`
    if (!st.remover) return h + `<p><button type="button" data-mt="previaRemover"${dis}>${t(s.remover)}</button></p>`
    const { remover, manter } = st.remover
    if (!remover.length) h += `<p class="detalhe">${t(s.nadaARemover)}</p>`
    else h += `<p>${t(s.removerLista)}</p><ul class="su-lista">${remover.map((x) => `<li><code>${t(x)}</code></li>`).join('')}</ul>`
    if (manter.length) h += `<p class="detalhe">${t(s.manterLista)}</p><ul class="su-lista">${manter.map((x) => `<li><code>${t(x)}</code></li>`).join('')}</ul>`
    return h + (remover.length ? `<p><button type="button" class="acao-primaria" data-mt="remover"${dis}>${t(s.confirmarRemover)}</button></p>` : '')
  }

  const estado = (e) => M().estado[e] ?? e
  function html() {
    const s = M(), dis = st.ocupado ? ' disabled' : ''
    let h = `<section class="su" data-manut><div class="su-topo"><button type="button" class="volta" data-mt="sair">${t(s.sair)}</button></div><h2>${t(st.modo === 'remover' ? s.remover : s.titulo)}</h2>${st.modo === 'remover' ? '' : `<p class="detalhe">${t(s.ajuda)}</p>`}`
    if (st.erro) h += `<p class="aviso" role="alert">${t(st.erro)}</p>`
    if (st.modo === 'remover') return h + secaoRemover() + `<footer class="su-nav"><button type="button" data-mt="sair"${dis}>${t(s.fechar)}</button></footer></section>`
    if (st.feito) {
      h += `<p class="ok" role="status">${t(s.aplicado)}</p><ul class="su-lista">${(st.resultado ?? []).map((r) => `<li><code>${t(r.alvo)}</code> · ${t(estado(r.estado))}${r.motivo ? ` · ${t(r.motivo)}` : ''}</li>`).join('')}</ul>`
      h += `<p><button type="button" data-mt="desfazer"${dis}>${t(s.desfazer)}</button> <span class="detalhe" role="status">${t(st.desfeito ?? '')}</span></p>`
      return h + `<footer class="su-nav"><button type="button" class="acao-primaria" data-mt="sair">${t(s.fechar)}</button></footer></section>`
    }
    if (!st.plano) return h + `<p class="detalhe">${t(st.ocupado ? s.lendo : '')}</p></section>`
    const itens = st.plano.itens
    const grupo = (tipo, titulo) => {
      const lista = itens.filter((i) => i.tipo === tipo)
      if (!lista.length) return ''
      return `<h3>${t(titulo)}</h3><ul class="su-lista">${lista.map((i) => {
        let x = `<li><code>${t(i.alvo)}</code> · ${t(estado(i.estado))}${i.motivo ? ` · ${t(i.motivo)}` : ''}`
        if (i.tipo === 'soul' && i.estado === 'atualizar') x += `<details><summary>${t(s.verPrevia)}</summary><pre class="resp-previa">${t(i.previa)}</pre></details><label class="linha-check"><input type="checkbox" data-mt-soul="${t(i.bot)}"${st.souls[i.bot] ? ' checked' : ''}> ${t(s.permito(i.bot))}</label>`
        if (i.tipo === 'soul' && i.estado === 'bloqueado' && i.textoNovo) x += `<details><summary>${t(s.textoParaColar)}</summary><pre class="resp-previa">${t(i.textoNovo)}</pre></details>`
        return x + '</li>'
      }).join('')}</ul>`
    }
    const muda = itens.some((i) => ['novo', 'atualizar', 'editada'].includes(i.estado))
    h += grupo('skill', s.base) + grupo('skill-global', s.globais) + grupo('soul', s.souls)
    if (!muda) h += `<p class="ok" role="status">${t(s.nadaAMudar)}</p>`
    h += `<hr>${secaoRemover()}`
    return h + `<footer class="su-nav"><button type="button" data-mt="sair"${dis}>${t(s.cancelar)}</button>${muda ? `<button type="button" class="acao-primaria" data-mt="aplicar"${dis}>${t(s.aplicar)}</button>` : ''}</footer></section>`
  }

  async function clique(d) {
    if (!st || st.ocupado) return
    if (d.mt === 'sair') { const mudou = !!st.feito; st = null; aoFechar(mudou); return }
    if (d.mt === 'aplicar') return aplica()
    if (d.mt === 'desfazer') return desfaz()
    if (d.mt === 'previaRemover') return previaRemover()
    if (d.mt === 'remover') return remove()
  }
  function muda(alvo) { if (st && alvo.dataset.mtSoul) st.souls[alvo.dataset.mtSoul] = !!alvo.checked }

  return {
    /** `modo`: 'atualizar' (default) or 'remover' (only the remove section). */
    async abre(modo = 'atualizar') { st = { modo, ocupado: false, erro: '', plano: null, souls: {}, feito: false, remover: null, removidas: '' }; if (modo === 'remover') await previaRemover(); else await le() },
    ativo: () => !!st, html, clique, muda, _estado: () => st
  }
}
