// Direct reply to a bot's pending question. Pure helpers: the exact text shown in the preview is the text sent.
export const MAX_RESPOSTA = 4000

/** Builds the reply text from selected option labels (one list per question) and the free text. */
export function compoe(questoes, selecionadas, livre) {
  const linhas = questoes.map((q, i) => {
    const rotulos = (selecionadas[i] ?? []).filter((r) => q.opcoes.some((o) => o.rotulo === r))
    if (!rotulos.length) return ''
    return `${questoes.length > 1 ? `${i + 1}) ` : ''}${rotulos.join(', ')}`
  }).filter(Boolean)
  const proprio = String(livre ?? '').replace(/\r\n?/g, '\n').trim()
  if (proprio) linhas.push(proprio)
  return linhas.join('\n')
}

/** Marks or unmarks an option. A single-choice question keeps one option; clicking it again clears it. */
export function alterna(selecionadas, i, multi, rotulo) {
  const atual = selecionadas[i] ?? []
  const marcada = atual.includes(rotulo)
  const novo = multi ? (marcada ? atual.filter((r) => r !== rotulo) : [...atual, rotulo]) : (marcada ? [] : [rotulo])
  return selecionadas.map((s, k) => k === i ? novo : s)
}

/** HTML of the reply screen. `t` escapes text, `retrato` draws the bot portrait, `T` is the translation catalog. */
export function telaResposta(tela, { t, T, retrato }) {
  const { p, m, sel, livre, enviando, erro, enviada } = tela
  const nome = p.botNome
  const voltar = `<button type="button" class="volta" data-volta="equipe">${t(T.voltar)}</button>`
  const conversa = m ? `<button type="button" class="volta" data-conversa data-sem-resposta data-id="${t(m.id)}" data-lado-de="${t(m.lado)}">${t(T.verConversa)}</button>` : ''
  const topo = `${voltar} ${conversa}<div class="topo">${retrato(m ?? { id: p.botId, nome })}<div><h2>${t(T.respostaTitulo(nome))}</h2><span class="detalhe">${t(T.respostaItem(p.numero))}${p.titulo ? ` · ${t(p.titulo)}` : ''}</span></div></div>`
  if (enviada) return `${topo}<p class="ok" role="status">${t(T.respostaEnviada(nome))}</p><p class="detalhe">${t(T.respostaEnviadaAviso)}</p>`
  if (tela.sumiu) return `${topo}<p class="aviso" role="status">${t(T.respostaNaoPendente)}</p>`
  const texto = compoe(p.questoes, sel, livre)
  const questoes = p.questoes.length ? p.questoes.map((q, i) => `<fieldset class="resp-questao"><legend>${t(q.pergunta || p.titulo)}</legend>${q.opcoes.length ? `<span class="detalhe">${t(q.multi ? T.respostaMulti : T.respostaUma)}</span><div class="resp-opcoes">${q.opcoes.map((o, k) => {
    const marcada = (sel[i] ?? []).includes(o.rotulo)
    return `<button type="button" class="resp-opcao${marcada ? ' marcada' : ''}" data-opcao="${i}:${k}" aria-pressed="${marcada}"><b title="${t(o.rotulo)}">${t(o.rotulo)}</b>${o.recomendada ? ` <i class="tipo">${t(T.respostaRecomendada)}</i>` : ''}${o.detalhe ? `<span class="detalhe">${t(o.detalhe)}</span>` : ''}</button>`
  }).join('')}</div>` : ''}</fieldset>`).join('') : `<p class="detalhe">${t(p.titulo || T.respostaSemTexto)}</p>`
  const bloqueado = !p.temChat
  const pode = !bloqueado && !enviando && texto.length > 0 && texto.length <= MAX_RESPOSTA
  return `${topo}${bloqueado ? `<p class="aviso" role="alert">${t(T.respostaSemChat)}</p>` : ''}${questoes}
    <label class="resp-livre"><span>${t(T.respostaLivre)}</span><textarea id="resp-livre" rows="4" maxlength="${MAX_RESPOSTA}" placeholder="${t(T.respostaLivrePh)}"${bloqueado ? ' disabled' : ''}>${t(livre)}</textarea></label>
    <p class="detalhe">${t(T.respostaPrevia(nome))}</p><pre id="resp-previa" class="resp-previa">${texto ? t(texto) : `<i>${t(T.respostaPreviaVazia)}</i>`}</pre>
    <p class="detalhe" id="resp-contagem">${t(T.respostaCaracteres(texto.length, MAX_RESPOSTA))}</p>
    ${erro ? `<p class="aviso" role="alert">${t(erro)}</p>` : ''}
    <button type="button" class="acao-primaria" id="resp-enviar" data-enviar-resposta${pode ? '' : ' disabled'}>${t(enviando ? T.respostaEnviando : T.respostaEnviar)}</button>`
}
