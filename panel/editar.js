// Right-click edit dialog for specialists, bots, and groups. All user input goes to the worker as data and is re-validated there.
import { lerFoto } from './cadastro.js'
import { T } from './textos.js'

/** `nomeDoLado(id)` returns the display name of a side; `atualizar(id, lado)` reloads the board. */
export function edicao(api, nomeDoLado, atualizar, listaLados = () => []) {
  const janela = document.getElementById('edicao'), form = janela.querySelector('form'), campos = form.elements
  const titulo = janela.querySelector('#ed-titulo'), aviso = janela.querySelector('#ed-aviso'), erro = janela.querySelector('[role=alert]')
  const arquivo = janela.querySelector('[type=file]'), foto = janela.querySelector('img'), remover = janela.querySelector('#ed-remover')
  const salvar = janela.querySelector('#ed-salvar'), cancelar = janela.querySelector('#ed-cancelar'), grupos = janela.querySelector('#ed-grupos')
  const so = [...janela.querySelectorAll('[data-so]')], rotuloNome = janela.querySelector('#ed-l-nome')
  const rotuloNomeTxt = () => janela.querySelector('#ed-l-nome-txt') ?? rotuloNome.firstChild
  const rotuloLado = janela.querySelector('#ed-l-lado')
  const escondeSeGrupo = [janela.querySelector('#ed-l-emoji'), janela.querySelector('#ed-l-foto'), janela.querySelector('.cartao'), remover]
  // alvo: { tipo: 'membro' | 'grupo' | 'novo-grupo', m?, lado, de? }. nova: undefined (unchanged), string (new photo) or null (remove current).
  let alvo = null, original = {}, nova, leitura = 0, enviando = false, temFotoPropria = false, fotoAtual = null

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
  function previa() {
    if (alvo?.tipo !== 'membro') return
    const mostra = typeof nova === 'string' ? nova : nova === null ? null : fotoAtual
    foto.hidden = !mostra
    if (mostra) foto.src = mostra; else foto.removeAttribute('src')
    janela.querySelector('strong').textContent = campos.emoji.value || (mostra ? '' : (campos.nome.value || original.nome || '?')[0])
    janela.querySelector('b').textContent = campos.nome.value || original.nome || ''
    janela.querySelector('span').textContent = campos.funcao.value || ''
    remover.hidden = !(typeof nova === 'string' || (nova === undefined && temFotoPropria))
    remover.textContent = typeof nova === 'string' ? T.edDescartarFoto : T.edRemoverFotoPainel
  }
  async function carregar(file) {
    if (!file || enviando || alvo?.tipo !== 'membro') return
    const vez = ++leitura
    salvar.disabled = true; erro.textContent = ''
    try {
      const url = await lerFoto(file)
      if (vez === leitura) { nova = url; previa() }
    } catch { if (vez === leitura) erro.textContent = T.edFotoInvalida }
    finally { if (vez === leitura) salvar.disabled = false }
  }
  arquivo.onchange = () => carregar(arquivo.files[0])
  remover.onclick = () => { leitura++; arquivo.value = ''; nova = typeof nova === 'string' ? undefined : null; salvar.disabled = false; previa() }
  janela.ondragover = (e) => e.preventDefault()
  janela.ondrop = (e) => { e.preventDefault(); carregar(e.dataTransfer.files[0]) }
  janela.onpaste = (e) => { if (e.clipboardData.files.length) { e.preventDefault(); carregar(e.clipboardData.files[0]) } }
  form.oninput = previa
  form.onsubmit = (e) => e.preventDefault()
  cancelar.onclick = () => janela.close()
  janela.oncancel = (e) => { if (enviando) e.preventDefault() }
  janela.onclose = () => {
    const a = alvo; form.reset(); arquivo.value = ''; nova = undefined; leitura++; alvo = null; fotoAtual = null
    if (a?.m) document.querySelector(`[data-id="${CSS.escape(a.m.id)}"][data-lado-de="${a.m.lado}"]`)?.focus()
  }

  salvar.onclick = async () => {
    if (enviando || salvar.disabled || !alvo) return
    const v = (n) => campos[n].value.trim()
    let pedido, rota = 'equipe.editar', ladoNovo = ''
    if (alvo.tipo === 'membro') {
      const { m } = alvo
      pedido = { lado: m.lado, id: m.id }
      // Send only changed fields. Empty name restores default; empty emoji explicitly clears emoji.
      if (v('nome') !== (original.nome ?? '')) pedido.nome = v('nome')
      if (v('emoji') !== (original.emoji ?? '')) pedido.emoji = v('emoji')
      if (m.bot) { if (v('funcao') !== (original.funcao ?? '')) pedido.funcao = v('funcao') }
      else {
        for (const n of ['funcao', 'quando', 'grupo']) if (v(n) !== (original[n] ?? '')) {
          if (!v(n)) { erro.textContent = T.edCamposObrigatorios; campos[n].focus(); return }
          pedido[n] = v(n)
        }
      }
      if (typeof nova === 'string') pedido.imagem = nova
      else if (nova === null) pedido.removerImagem = true
      if (m.bot && campos.lado.value && campos.lado.value !== m.lado) ladoNovo = campos.lado.value
      if (Object.keys(pedido).length === 2 && !ladoNovo) { janela.close(); return }
    } else {
      if (!v('nome')) { erro.textContent = T.edNomeGrupoObrigatorio; campos.nome.focus(); return }
      rota = 'equipe.grupo'
      pedido = alvo.tipo === 'grupo' ? { lado: alvo.lado, de: alvo.de, para: v('nome') } : { lado: alvo.lado, para: v('nome') }
      if (alvo.tipo === 'grupo' && pedido.para === alvo.de) { janela.close(); return }
    }
    enviando = janela.querySelector('fieldset').disabled = salvar.disabled = cancelar.disabled = true
    erro.textContent = T.edSalvando
    try {
      // Display overrides are saved under the current side first; the side change then carries them along.
      const r = Object.keys(pedido).length === 2 && ladoNovo ? { ok: true } : await api.plugin.request(rota, pedido)
      if (!r.ok) { erro.textContent = r.erro || T.edNaoSalvou; erro.scrollIntoView?.({ block: 'nearest' }); return }
      if (ladoNovo) {
        const l = await api.plugin.request('equipe.bot.lado', { id: alvo.m.id, lado: ladoNovo })
        if (!l.ok) { erro.textContent = l.erro || T.edNaoSalvou; return }
      }
      const m = alvo.m, lado = ladoNovo || alvo.lado
      erro.textContent = ''
      janela.close()
      await atualizar(m?.id, lado)
    } catch { erro.textContent = T.edSemConfirmacao }
    finally { enviando = janela.querySelector('fieldset').disabled = salvar.disabled = cancelar.disabled = false }
  }

  function mostra(foco) {
    erro.textContent = ''; previa(); janela.showModal(); campos[foco]?.focus()
  }
  /** Edit a specialist or bot. `listaGrupos`: suggested group names. `foco`: initial focused field. */
  function abreMembro(m, listaGrupos, foco = 'nome', imagemAtual = null) {
    fotoAtual = imagemAtual
    alvo = { tipo: 'membro', m, lado: m.lado }
    original = { nome: m.nome ?? '', emoji: m.emoji ?? '', funcao: m.funcao ?? '', quando: m.quando ?? '', grupo: m.grupo ?? '' }
    nova = undefined
    temFotoPropria = String(m.avatarChave ?? '').startsWith(m.bot ? 'painel:' : 'retrato:')
    titulo.textContent = T.edTituloMembro(m.nome)
    rotuloNomeTxt().textContent = T.edNomeExibicao
    for (const e of escondeSeGrupo) e.hidden = false
    for (const e of so) e.hidden = !!m.bot
    rotuloLado.hidden = !m.bot
    if (m.bot) { campos.lado.innerHTML = listaLados().map((l) => `<option value="${esc(l.id)}">${esc(l.nome)}</option>`).join(''); campos.lado.value = m.lado }
    aviso.textContent = m.bot ? T.edAvisoBot : T.edAvisoEspecialista
    grupos.innerHTML = (listaGrupos ?? []).map((g) => `<option value="${String(g).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)}">`).join('')
    for (const n of ['nome', 'emoji', 'funcao', 'quando', 'grupo']) campos[n].value = original[n]
    campos.nome.placeholder = m.nome ?? ''
    mostra(foco)
  }
  /** Create (de omitted) or rename (de provided) a group. */
  function abreGrupo(lado, de) {
    alvo = { tipo: de ? 'grupo' : 'novo-grupo', lado, de }
    original = { nome: de ?? '' }
    titulo.textContent = de ? T.edTituloRenomearGrupo(de) : T.edTituloNovoGrupo(nomeDoLado(lado))
    rotuloNomeTxt().textContent = T.edNomeGrupo
    for (const e of [...escondeSeGrupo, ...so, rotuloLado]) e.hidden = true
    aviso.textContent = de ? T.edAvisoRenomearGrupo : T.edAvisoNovoGrupo
    campos.nome.value = original.nome; campos.nome.placeholder = ''
    mostra('nome')
  }
  return { abreMembro, abreGrupo }
}
