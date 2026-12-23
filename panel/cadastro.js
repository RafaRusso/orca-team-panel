// Create specialist dialog. Resizes photos in the browser before sending over the Orca IPC bridge.
import { T } from './textos.js'

const LIMITE = 60000, LIMITE_FOTO = 16000
const atalhoCopiar = () => {
  const nav = globalThis.navigator
  if (!nav) return 'Cmd/Ctrl+C'
  return /Mac|iPhone|iPad|iPod/i.test(nav.platform || nav.userAgent || '') ? 'Cmd+C' : 'Ctrl+C'
}
function reduz(img) {
  const c = document.createElement('canvas')
  for (const lado of [256, 192, 128, 96]) {
    const k = Math.min(1, lado / Math.max(img.width, img.height))
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k))
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height)
    for (const q of [.9, .75, .6]) { const u = c.toDataURL('image/webp', q); if (u.startsWith('data:image/webp') && u.length <= LIMITE_FOTO) return u }
  }
  throw Error()
}
/** Reads and downscales a user-chosen photo (PNG, JPEG, or WebP up to 15 MB and 50 MP). Returns a small Data URL or throws. */
export async function lerFoto(file) {
  if (!file || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 15000000) throw Error()
  const inicio = String.fromCharCode(...new Uint8Array(await file.slice(0, 12).arrayBuffer()))
  if (!(inicio.startsWith('\x89PNG\r\n\x1a\n') || inicio.startsWith('\xff\xd8\xff') || (inicio.startsWith('RIFF') && inicio.slice(8) === 'WEBP'))) throw Error()
  const url = await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file) })
  const img = new Image(); img.src = url; await img.decode()
  if (img.width * img.height > 50000000) throw Error()
  return reduz(img)
}
/** orquestrador(lado): bot name for the side. nomeDoLado(lado): display name of side. atualizar(id, lado): reloads board. */
export function cadastro(api, orquestrador, nomeDoLado, atualizar) {
  const janela = document.querySelector('dialog')
  const busca = seletor => janela.querySelector(seletor)
  const form = busca('form'), campos = form.elements
  const arquivo = busca('[type=file]'), foto = busca('img')
  const criar = busca('#criar'), cancelar = busca('#cancelar'), limpar = busca('#limpar')
  const erro = busca('[role=alert]'), resultado = busca('section'), aviso = busca('[role=status]')
  const frase = busca('section textarea'), copiar = busca('#copiar')
  let lado, imagem, leitura = 0, enviando = false, id
  function previa() {
    foto.hidden = !imagem
    if (imagem) foto.src = imagem
    else foto.removeAttribute('src')
    busca('strong').textContent = imagem ? campos.emoji.value : campos.emoji.value || '👤'
    busca('b').textContent = campos.nome.value || T.cadPreviaNome
    busca('span').textContent = campos.funcao.value || T.cadPreviaFuncao
  }
  function remover() {
    leitura++
    imagem = null
    arquivo.value = ''
    limpar.hidden = true
    criar.disabled = false
    erro.textContent = ''
    previa()
  }
  async function carregar(file) {
    if (!file || enviando || form.hidden) return
    remover()
    const vez = leitura
    limpar.hidden = false
    criar.disabled = true
    try {
      if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 15000000) throw Error()
      const bytes = new Uint8Array(await file.slice(0,12).arrayBuffer())
      const inicio = String.fromCharCode(...bytes)
      if (!(inicio.startsWith('\x89PNG\r\n\x1a\n') || inicio.startsWith('\xff\xd8\xff') ||
        (inicio.startsWith('RIFF') && inicio.slice(8) === 'WEBP'))) throw Error()
      const url = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result)
        reader.onerror = reject
        reader.readAsDataURL(file)
      })
      const img = new Image()
      img.src = url
      await img.decode()
      if (img.width * img.height > 50000000) throw Error()
      if (vez !== leitura) return
      imagem = reduz(img)
      previa()
      criar.disabled = false
    } catch {
      if (vez === leitura) erro.textContent = T.cadFotoInvalida
    }
  }
  arquivo.onchange = () => carregar(arquivo.files[0])
  limpar.onclick = remover
  janela.ondragover = e => e.preventDefault()
  janela.ondrop = e => { e.preventDefault(); carregar(e.dataTransfer.files[0]) }
  janela.onpaste = e => {
    if (e.clipboardData.files.length) {
      e.preventDefault()
      carregar(e.clipboardData.files[0])
    }
  }
  form.oninput = previa
  form.onsubmit = e => e.preventDefault()
  cancelar.onclick = () => janela.close()
  janela.oncancel = e => { if (enviando) e.preventDefault() }
  janela.onclose = () => {
    form.reset()
    remover()
    frase.value = ''
    const seletor = id ? `[data-id="${CSS.escape(id)}"][data-lado-de="${lado}"]` : `[data-novo="${lado}"]`
    document.querySelector(seletor)?.focus()
  }
  busca('#ver').onclick = cancelar.onclick
  copiar.onclick = async () => {
    try {
      await navigator.clipboard.writeText(frase.value)
      copiar.textContent = T.copiado
    } catch {
      frase.select()
      copiar.textContent = T.cadUseAtalho(atalhoCopiar())
    }
  }
  criar.onclick = async () => {
    if (enviando || criar.disabled || form.hidden || !form.reportValidity()) return
    const novo = { lado }
    for (const [chave, valor] of new FormData(form)) {
      if (valor.trim()) novo[chave] = valor.trim()
      else if (campos[chave].required) {
        erro.textContent = T.cadCamposObrigatorios
        campos[chave].focus()
        return
      }
    }
    if (imagem) novo.imagem = imagem
    const sobra = new TextEncoder().encode(JSON.stringify(novo)).length - LIMITE
    if (sobra > 0) { erro.textContent = T.cadContextoGrande(sobra); campos.contexto.focus(); return }
    enviando = busca('fieldset').disabled = criar.disabled = cancelar.disabled = true
    erro.textContent = T.cadCriando
    try {
      const r = await api.plugin.request('equipe.criar', novo)
      if (!r.ok) {
        erro.textContent = r.erro || T.cadNaoCriou
        return
      }
      id = r.id
      form.hidden = true
      resultado.hidden = false
      frase.value = T.cadFrasePedido(orquestrador(lado), novo.nome, novo.quando || novo.funcao)
      aviso.textContent = r.erro || ''
      copiar.focus()
      if (!id || !await atualizar(id, lado).catch(() => false)) aviso.textContent += T.cadCartaoAguarde
    } catch {
      erro.textContent = T.cadSemConfirmacao
    } finally {
      enviando = busca('fieldset').disabled = criar.disabled = cancelar.disabled = false
    }
  }
  return l => {
    lado = l
    id = null
    busca('h2').textContent = T.cadTitulo(nomeDoLado(l))
    copiar.textContent = T.copiar
    form.hidden = false
    resultado.hidden = true
    previa()
    janela.showModal()
  }
}
