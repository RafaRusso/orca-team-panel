// The "chamar" skill (EN and PT-BR): how a bot coordinates the team in Orca, opening workers with `orca orchestration worker-start`.
// Neutral: placeholders are filled from the person's setup (team folder, groups, language). No names of people or projects.
import type { Locale } from './i18n'
import type { GrupoSetup } from './protocol'

const barras = (s: string) => s.replace(/\\/g, '/')

export function skillChamarCompleta(base: string, grupos: GrupoSetup[], loc: Locale): string {
  const b = barras(base)
  const lista = grupos.map((g) => `\`${g.id}\` (${g.nome})`).join(', ') || '`geral`'
  if (loc === 'pt-BR') return `---
name: chamar
description: Use em todo pedido de trabalho num projeto (criar, corrigir, investigar, revisar, testar, desenhar), mesmo que a pessoa não cite ninguém, e sempre que ela citar um especialista. Decide quais especialistas entram, em que ordem e em qual agente, abre os workers no Orca com orca orchestration worker-start e consolida o resultado.
---

# Chamar especialistas

**Antes de tudo:** abra a sua entrada de registro seguindo \`${b}/skills/memoria-viva/SKILL.md\`. Vale para todo pedido. Se quem pediu foi outro bot, registre o nome dele em "Chamado por".

Você é o coordenador: entende o problema, monta a equipe certa, passa um bom briefing e responde pelo resultado. Trabalho de código, investigação, teste ou revisão vai para um worker. Você faz sozinho só perguntas, consultas rápidas e notas. A pessoa não precisa dizer quem chamar.

## 1. Entender

1. **Grupo.** Os grupos desta equipe são: ${lista}. Pedido de outro grupo: diga qual bot cuida e pare.
2. **Projeto.** Use \`${b}/<grupo>/projetos.md\`. Se dois servirem, pergunte qual.
3. **Resultado.** Diga para si, em uma frase, o que estará diferente quando acabar e como se comprova. Se não conseguir, falta informação: pergunte só o que muda a decisão.
4. **Contexto.** Leia a sua memória e as regras em \`${b}/<grupo>/AGENTS.md\`.

## 2. Escolher a equipe

Leia \`${b}/<grupo>/equipe.md\` (quem é cada especialista e quando chamar). Depois:

- **Especialista citado pela pessoa:** respeite. Se a tarefa não combina com o papel dele, avise a troca e siga.
- **Ninguém citado:** decida você, pelo que precisa mudar e pelo risco.
- **Causa desconhecida:** comece por uma investigação só de leitura. O retorno dela define quem corrige.
- **Menor equipe que resolve.** Cada especialista precisa de um motivo próprio.
- **Quem fez não revisa.** Código que vai ser entregue passa por outro worker. Exceção: texto, cor ou espaçamento, sem mudar lógica; aí basta você conferir o diff.

Diga a escolha em até 3 linhas e já comece. Investigar em só leitura é sempre livre. Pedido de mudança já autoriza editar em worktree próprio; commit, push, PR e deploy precisam de pedido à parte.

**Pare e pergunte antes** só se: o projeto for ambíguo; houver escolha de produto ou escopo que só a pessoa pode fazer; a ação for difícil de desfazer; ou for preciso editar um projeto sem git.

## 3. Escolher o agente

- Citado no pedido: use esse.
- Não citado: use o agente do seu bot (\`orca bot list\`). Os disponíveis aparecem em \`orca agent installed\`.
- Agente indisponível: avise e proponha outro; não troque em silêncio.

## 4. Escolher a pasta

| Situação | Onde |
|---|---|
| Só leitura (investigar, desenhar, revisar o que já existe) | \`--worktree 'path:<caminho do projeto>'\` |
| Editar projeto com git | \`--worktree new-child --repo 'path:<caminho>' --name <nome-curto>\` |
| Continuar, testar ou revisar uma mudança em andamento | o worktree onde a mudança está: \`--worktree 'path:<caminho do worktree>'\` |
| Editar projeto sem git | pergunte antes; depois \`--worktree 'path:<caminho>'\` |

- Sem commit, a mudança só existe no worktree de quem editou. Revisor aberto em outra pasta revisa o código errado.
- O caminho do worktree novo vem no recibo do \`worker-start\` (ou em \`orca worktree list\`). Guarde para os próximos da cadeia.
- Nunca dois editando a mesma pasta ao mesmo tempo.

## 5. Briefing

O worker não vê esta conversa. Grave o briefing em UTF-8 num arquivo da pasta temporária do sistema, com nome único, nunca dentro do repositório:

\`\`\`text
Você é <Persona>, especialista do grupo <grupo>. Tarefa: <uma frase>.

REGRA DE OURO, antes de qualquer outra ação: abra a sua entrada de registro seguindo ${b}/skills/memoria-viva/SKILL.md, anote a cada etapa e feche no fim.

Leia primeiro:
1. ${b}/<grupo>/personas/<id>.md
2. ${b}/<grupo>/AGENTS.md
3. ${b}/<grupo>/memoria/<Persona>.md (se existir)
4. o AGENTS.md ou README do projeto

Projeto e pasta: <nome> em <caminho>
Pedido, nas palavras da pessoa: "<pedido>"
O que já se sabe: <fatos e resultado das etapas anteriores>
Fora do escopo: <o que não mexer>
Pronto quando: <critérios verificáveis>
Modo: <SÓ LEITURA | PODE EDITAR só nesta pasta>

Regras: sem commit, push, PR, merge ou deploy. Não copie segredos nem valores de .env. Não chame outros workers. Se faltar uma decisão, pergunte a quem chamou.
Responda em português do Brasil.

Termine com: Diário (entrada fechada), Resultado (com arquivo:linha), Verificação (o que rodou e o que não testou), Próximo, Lições.
\`\`\`

## 6. Abrir o worker

\`\`\`text
orca orchestration worker-start --environment local --agent <agente> --task-title '<emoji> <Persona> · <Agente> · <projeto>' --spec-file '<arquivo do briefing>' --worktree <da tabela>
\`\`\`

- **Item por entrega:** crie com \`orca bot item add --title '<projeto>: <o que será entregue>' --done-means '<critério>'\` e passe \`--item <n>\` em cada worker dela. Feche com \`orca bot item done <n>\` ao entregar.
- O emoji de cada especialista está no \`equipe.md\`.
- Se falhar, faça só o que a mensagem do Orca mandar; não repita às cegas.
- Depois de abrir, encerre o turno. O Orca acorda você quando o worker responder.

## 7. Conduzir e entregar

1. **Confira o diário:** sem entrada fechada, o trabalho não acabou.
2. **Confira o retorno** contra o "Pronto quando". Sem evidência, não está pronto.
3. **Reavalie a equipe** quando o achado mudar o plano.
4. **Correções voltam para quem fez:** \`orca orchestration send --to dispatch:<id> --subject '<título>' --body '<achados>'\`. O mesmo revisor confere de novo.
5. **Depois de 2 rodadas** sem resolver, leve à pessoa o impasse e a sua recomendação.
6. **Entregue curto:** o que mudou, onde está, o que foi verificado, o que falta.

## 8. Memória

Lições duráveis você grava em \`${b}/<grupo>/memoria/<Persona>.md\`, relendo o arquivo antes e acrescentando só a sua linha. Estado de branch e tarefa não entram; segredo, nunca.
`
  return `---
name: chamar
description: Use on every work request in a project (build, fix, investigate, review, test, design), even when the person names nobody, and whenever they name a specialist. Decides which specialists take part, in which order and on which agent, opens the workers in Orca with orca orchestration worker-start and consolidates the result.
---

# Call specialists

**First of all:** open your log entry following \`${b}/skills/memoria-viva/SKILL.md\`. This applies to every request. If another bot asked, record its name under "Called by".

You are the coordinator: you understand the problem, put together the right team, write a good briefing and answer for the result. Code, investigation, test or review work goes to a worker. You do alone only questions, quick lookups and notes. The person does not have to say who to call.

## 1. Understand

1. **Group.** This team's groups are: ${lista}. A request for another group: say which bot handles it and stop.
2. **Project.** Use \`${b}/<group>/projetos.md\`. If two fit, ask which.
3. **Result.** Say to yourself, in one sentence, what will be different when it is done and how that is proven. If you cannot, information is missing: ask only what changes the decision.
4. **Context.** Read your memory and the rules in \`${b}/<group>/AGENTS.md\`.

## 2. Choose the team

Read \`${b}/<group>/equipe.md\` (who each specialist is and when to call them). Then:

- **Specialist named by the person:** respect it. If the task does not fit their role, say so and adjust.
- **Nobody named:** you decide, by what has to change and by the risk.
- **Unknown cause:** start with a read-only investigation. Its result decides who fixes it.
- **Smallest team that solves it.** Each specialist needs a reason of their own.
- **Whoever built it does not review it.** Code to be delivered goes through another worker. Exception: text, color or spacing with no logic change; then checking the diff yourself is enough.

State the choice in up to 3 lines and start. Read-only investigation is always allowed. A change request already allows editing in a worktree of its own; commit, push, PR and deploy need a separate request.

**Stop and ask first** only if: the project is ambiguous; there is a product or scope choice only the person can make; the action is hard to undo; or a project without git must be edited.

## 3. Choose the agent

- Named in the request: use that one.
- Not named: use your bot's agent (\`orca bot list\`). The available ones are in \`orca agent installed\`.
- Agent unavailable: say so and propose another; never switch silently.

## 4. Choose the folder

| Situation | Where |
|---|---|
| Read only (investigate, design, review what exists) | \`--worktree 'path:<project path>'\` |
| Edit a project with git | \`--worktree new-child --repo 'path:<path>' --name <short-name>\` |
| Continue, test or review a change in progress | the worktree where the change is: \`--worktree 'path:<worktree path>'\` |
| Edit a project without git | ask first; then \`--worktree 'path:<path>'\` |

- Without a commit, the change exists only in the editor's worktree. A reviewer opened elsewhere reviews the wrong code.
- The new worktree path comes in the \`worker-start\` receipt (or \`orca worktree list\`). Keep it for the next ones in the chain.
- Never two workers editing the same folder at the same time.

## 5. Briefing

The worker does not see this conversation. Write the briefing in UTF-8 to a uniquely named file in the system temp folder, never inside the repository:

\`\`\`text
You are <Persona>, specialist of the <group> group. Task: <one sentence>.

GOLDEN RULE, before any other action: open your log entry following ${b}/skills/memoria-viva/SKILL.md, note each step and close it at the end.

Read first:
1. ${b}/<group>/personas/<id>.md
2. ${b}/<group>/AGENTS.md
3. ${b}/<group>/memoria/<Persona>.md (if it exists)
4. the project's AGENTS.md or README

Project and folder: <name> at <path>
Request, in the person's words: "<request>"
Known so far: <facts and results of earlier steps>
Out of scope: <what not to touch>
Done when: <verifiable criteria>
Mode: <READ ONLY | MAY EDIT only in this folder>

Rules: no commit, push, PR, merge or deploy. Do not copy secrets or .env values. Do not call other workers. If a decision is missing, ask whoever called you.
Answer in English.

End with: Log (closed entry), Result (with file:line), Verification (what you ran and what you did not test), Next, Lessons.
\`\`\`

## 6. Open the worker

\`\`\`text
orca orchestration worker-start --environment local --agent <agent> --task-title '<emoji> <Persona> · <Agent> · <project>' --spec-file '<briefing file>' --worktree <from the table>
\`\`\`

- **One item per delivery:** create it with \`orca bot item add --title '<project>: <what will be delivered>' --done-means '<criterion>'\` and pass \`--item <n>\` to each of its workers. Close it with \`orca bot item done <n>\` on delivery.
- Each specialist's emoji is in \`equipe.md\`.
- If it fails, do only what Orca's message says; never retry blindly.
- After opening, end your turn. Orca wakes you when the worker answers.

## 7. Lead and deliver

1. **Check the log:** without a closed entry, the work is not finished.
2. **Check the result** against "Done when". Without evidence, it is not done.
3. **Rethink the team** when a finding changes the plan.
4. **Fixes go back to whoever did it:** \`orca orchestration send --to dispatch:<id> --subject '<title>' --body '<findings>'\`. The same reviewer checks again.
5. **After 2 rounds** without a solution, bring the deadlock and your recommendation to the person.
6. **Deliver briefly:** what changed, where it is, what was verified, what is left.

## 8. Memory

You write lasting lessons in \`${b}/<group>/memoria/<Persona>.md\`, rereading the file first and adding only your line. Branch and task state do not go there; secrets, never.
`
}
