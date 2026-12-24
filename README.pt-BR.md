# Team Panel (`team-panel`)

> **[Read in English](README.md)**

Plugin local do Orca que mostra a sua equipe de bots e especialistas opcionais ao vivo: quem está trabalhando agora, quem espera por você, o histórico de cada membro e o fluxo de delegação separado por lado (por exemplo Pessoal e Trabalho).

O Fluxo mostra um cartão ativo por sessão de especialista. Quando vários diários correspondem à mesma sessão neste computador, o mais recente por data de edição determina quem chamou o especialista. Uma sessão sem diário correspondente aparece sem ligação. Várias sessões da mesma pessoa contam como uma pessoa.

- **Zero-state de fábrica:** abre imediatamente com os bots que você já tem no Orca (inclusive 0 bots, com estado vazio acolhedor). Nada é gravado em disco e nenhum especialista é criado até você escolher configurar uma pasta de equipe.
- **Multiplataforma:** funciona em **Windows**, **macOS** e **Linux** em Node.js puro (sem PowerShell, sem Python, sem dependências externas).
- **Bilíngue (EN + PT-BR):** acompanha automaticamente o idioma da IDE do Orca (`window.orca.locale`), com troca manual em **Configurar**.
- **100% local e privado:** sem permissão de rede, sem telemetria e sem imagens de terceiros no pacote. A única coisa que ele envia é a resposta ao chat de um bot (`orca agent send`), e só depois que você clica em **Enviar resposta**, com o texto exato mostrado antes.

## O que você precisa

- **Orca 1.4.259 ou mais novo**, com o CLI do Orca acessível (`orca.exe` no Windows, `orca` no macOS, `orca-ide` no Linux ou `ORCA_CLI_COMMAND`).
- Windows, macOS ou Linux. Sem Python, sem Node extra e sem conta.

## Instalar

Instale pela URL do repositório no GitHub ou a partir de uma pasta local:

```text
orca plugin inspect https://github.com/RafaRusso/orca-team-panel
orca plugin install https://github.com/RafaRusso/orca-team-panel
```

Como o plugin executa um `trusted-worker` no seu computador, o Orca mostra as permissões pedidas e imprime o comando de confirmação com `--approve <código>`.

Abra a aba **Team** na barra lateral do Orca.

- **Atualizar:** `orca plugin update <plugin-key>` (a configuração fica fora da pasta do plugin e não se perde).
- **Desinstalar:** `orca plugin uninstall <plugin-key>` (nunca apaga sua pasta de equipe).

## Dois modos de uso

### 1. Só com os bots do Orca (padrão)
Funciona sem configurar nada. O Team Panel lê seus bots (`orca bot list`) e agentes ao vivo (`orca agent list`) e mostra o fluxo, retratos e barra de status imediatamente. Você ainda pode personalizar nome de exibição, emoji, função e foto pelo botão direito → **Editar**, sem alterar o `bot.json` do Orca.

### Responder a pergunta de um bot sem abrir o chat
Quando um bot tem um item em **Precisa de você**, o cartão dele mostra a marca **?** e aparece a seção **Perguntas dos bots** no topo. Clique no bot (ou na entrada) para ver a pergunta, as opções do bot como botões e um campo de texto livre. O painel mostra o texto exato que será enviado. Nada é enviado até você clicar em **Enviar resposta**. A resposta chega ao chat do bot como uma mensagem sua, igual a digitar nesse chat, então a aba do chat não precisa estar aberta. O Orca mantém o item em **Precisa de você** até o bot atualizá-lo, e o cartão mostra **Respondida, aguardando o bot** nesse meio tempo.

Se o bot não tem chat aberto neste computador, se a pergunta não está mais pendente ou se o Orca recusa a mensagem, o painel avisa e nada é enviado. Sem bots, ou sem perguntas pendentes, o painel fica exatamente como antes.

### Aviso de trabalho sem registro e a skill opcional
Em **Configurar → Status**, marque *Avisar quem trabalha sem registro*. Se ainda não existe pasta de equipe, o painel diz primeiro o que vai fazer ("Vou criar esta pasta: …") e só depois do clique em **Criar pasta** cria, para cada lado, `equipe.md` (um modelo), `personas/`, `memoria/` e `diario/`. Escreve só dentro dessa pasta e nunca sobrescreve um arquivo.

Em seguida pergunta se você quer instalar a **skill de registro de trabalho**: um arquivo de texto que ensina o bot a escrever um registro Markdown por pedido em `diario/` (o formato que este painel lê). Ela é gravada em `<pasta da equipe>/skills/memoria-viva/SKILL.md` (o caminho aparece antes; um arquivo que já exista nunca é alterado). Para usar, acrescente uma linha às instruções do seu bot no Orca, "Siga `<esse caminho>` em todo pedido"; o Team Panel nunca altera seus bots. Se disser **Agora não**, nada é gravado e o aviso continua funcionando para os registros que já existem.

Sem pasta de equipe, os botões **Novo especialista** e **Novo grupo** continuam visíveis, só desativados, com uma dica e o atalho para **Configurar**.

### Atualizar skills e regras (equipes montadas numa versão anterior)
Se você já montou a equipe pelo Configurar, nunca precisa refazê-lo para ter skills e regras novas: clique em **Atualizar skills e regras** (no cabeçalho, no aviso "Há skills e regras novas para a sua equipe" ou em Configurar → Manutenção). Você vê uma prévia única de cada arquivo que muda, marca os bots cuja SOUL pode ser atualizada e clica em **Atualizar**. Skills que você editou ficam como estão (o texto novo vai ao lado), blocos da SOUL editados não são tocados, e **Desfazer esta atualização** restaura os arquivos anteriores.

### Montar a equipe no Configurar (1.2.0)
Clique em **Configurar → Montar minha equipe (passo a passo)**, ou no mesmo botão do painel vazio. Escolha **Completa** (dois grupos, sete bots, seis especialistas em cada grupo, duas skills e as regras principais), **Mínima** (um grupo, um bot) ou **Personalizada**, e ajuste a pasta da equipe, os grupos, bots, especialistas, skills e regras. Cada regra tem prévia editável. Nada é gravado até a tela **Revisão**, onde você vê cada pasta e arquivo, cada bot que será oferecido e o bloco da SOUL de cada bot, e clica em **Aplicar**.

- **Aplicar** grava a pasta da equipe (só arquivos novos, nunca por cima de um existente) e a configuração do painel. Se algum destino estiver bloqueado (por exemplo um arquivo onde deveria haver uma pasta), nada é gravado e a configuração fica como estava.
- **Criar os bots:** o painel monta um prompt com um comando `orca bot create --offer` por bot. Cole no chat de qualquer agente que você já usa; cada comando mostra um cartão nesse chat e você aceita um por um ali. O painel confere o Orca a cada 3 segundos (por até 15 minutos) e põe cada bot aceito no grupo dele na hora. Bots que já existem não são oferecidos de novo.
- **Completar os bots:** para cada bot aceito cuja caixa de permissão você marcou, veja o `SOUL.md` final e grave. O bloco entra antes de `## How I work` ou `## Never`, só se a SOUL ainda é a que o Orca criou ou já tem o bloco do Team Panel intacto; uma SOUL com seções suas fica como está e você recebe o texto para colar. Antes, uma cópia de segurança vai para `~/.orca-team-panel/backups/bots/<id>/`, e **Desfazer** restaura a SOUL quando ela não mudou depois.
- **Skills: onde ficam e por quê.** A fonte de cada skill é `<pasta da equipe>/skills/<nome>/SKILL.md`. Os agentes só leem skills nas pastas globais deles (uma skill em `~/.orca/bots/<bot>/skills` não foi vista por um bot kiro real), então por padrão a montagem também instala um atalho curto, com o mesmo nome e descrição, em `~/.agents/skills/<nome>/` e, quando o agente está instalado, em `~/.kiro/skills`, `~/.claude/skills` e `~/.codex/skills`. Elas são globais: valem para todos os chats daquele agente, não só para os seus bots. A cópia completa é opcional. Uma skill de mesmo nome que não foi instalada pelo Team Panel nunca é tocada, e **Remover as skills que o Team Panel instalou** apaga só os arquivos do Team Panel. O bloco da SOUL também aponta para a pasta da equipe, para quem preferir não instalar globalmente.
- **Organizar na barra lateral:** o Orca não deixa plugins criarem pastas de bots, então o último passo lista, por grupo, a pasta a criar no Orca e os bots a arrastar para ela.
- **Especialistas em vários grupos:** o mesmo especialista pode existir em cada grupo, com persona, memória, registro e retrato próprios.

Verificado com um bot real: o Orca põe o cartão da oferta no chat que rodou o comando; um bot kiro segue o bloco marcado na SOUL; trocar o agente do bot com `orca bot set` não regravou a SOUL. Não verificado: se reiniciar o Orca mantém a SOUL como gravada, e se bots claude ou codex leem skills copiadas na pasta do bot (um bot kiro não leu).

### 2. Pasta de equipe opcional (especialistas e histórico)
Clique em **Configurar** e escolha **Com uma pasta de equipe** se quiser:
- organizar bots e especialistas em lados livres (até 8);
- criar e editar personas de especialistas (`<lado>/equipe.md`, `personas/`, `memoria/`);
- acompanhar registros em Markdown (`diario/`), perguntas aguardando você e alertas de "trabalhando sem registro".

Especialistas são 100% opcionais e só são criados quando você escolhe criar um.

## Onde os dados ficam

| O quê | Onde |
|---|---|
| Configuração do plugin | `~/.orca-team-panel/equipe.config.json` (lê `~/.orca-equipe-painel/equipe.config.json` automaticamente como fallback se existir) |
| Pasta da equipe (opcional) | a pasta local que você escolher: uma subpasta por lado com `equipe.md`, `personas/`, `memoria/`, `diario/` |
| Ajustes de cartão e retratos | `<pasta da equipe>/.equipe/` (ou dentro de `~/.orca-team-panel/` no modo só Orca) |

## O que o plugin acessa

- **CLI do Orca (leitura):** `bot list --json`, `bot item list --bot <nome> --status needs-you --json` (perguntas pendentes dos bots), `agent list --json` e `agent read` (para ler a conversa dentro do painel).
- **CLI do Orca (escrita, só quando você clica em Enviar resposta, depois de ver o texto exato):** `agent send --id orca_session_id:<chat do bot> --text=<sua resposta> --json`. É o único comando que altera algo no Orca. O chat de destino é lido de novo no Orca na hora do envio, a resposta vai como um único argumento (nunca por um shell) e o texto da resposta nunca é gravado em logs.
- **Metadados dos bots do Orca (leitura):** `~/.orca/bots/<bot>` (`bot.json`, `avatar.png`/`.jpg`, `SOUL.md`, `AGENTS.md`) e os mascotes da própria instalação do Orca quando presentes.
- **Pastas de skills dos agentes (só na montagem da equipe, só se você mantiver a opção):** `memoria-viva` e `chamar` em `~/.agents/skills` e em `~/.kiro/skills`, `~/.claude/skills`, `~/.codex/skills` quando esses agentes estão instalados. Nunca por cima de uma skill que o Team Panel não instalou.
- **Pasta de configuração e pasta da equipe escolhida:** onde o plugin grava os próprios arquivos. Recusa links simbólicos, `..`, pastas do sistema e a pasta pessoal inteira.
- **`SOUL.md` de um bot (só na montagem da equipe, só com a sua permissão):** depois que você marca *Permito que o Team Panel escreva a SOUL de X* e aprova a prévia final exata, o plugin acrescenta um bloco marcado (`<!-- team-panel:inicio v1 -->` … `<!-- team-panel:fim -->`) ao `SOUL.md` desse bot. Nunca grava `AGENTS.md`, `CLAUDE.md`, `bot.json`, `MEMORY.md` nem `memory/`. O modo cópia, opcional, também grava `skills/<skill>/SKILL.md` na pasta do bot, nunca por cima de um arquivo existente.
- **Avisos no desktop:** opcionais (liga/desliga em Configurar).
- **Rede:** nenhuma (sem permissão de rede).

## Atualizando da 1.0.0 (permissões: sem nova aprovação)

A versão 1.1.0 não adiciona capability ao manifesto e continua sem pedir acesso à rede: as capabilities seguem `notifications:show`, `storage:own`, `workspace:read` e `workspace:write`. O código do plugin muda, mas como as capabilities são as mesmas, o Orca mantém a aprovação que você já deu ao rodar `orca plugin update <plugin-key>`: não há nada novo para aprovar. Como `trusted-worker`, o plugin já rodava com o acesso da sua conta de usuário; o comportamento novo é uma chamada a mais ao CLI do Orca, `agent send`, executada só depois do seu clique.

## Problemas comuns

- **"Não consegui falar com o Orca":** verifique se o Orca está aberto e o CLI (`orca` / `orca-ide` ou `ORCA_CLI_COMMAND`) está acessível, e clique em **Atualizar**.
- **As perguntas dos bots não aparecem:** elas vêm de itens em **Precisa de você** (`orca bot item list`). Clique em **Atualizar**; se o Orca estiver fechado ou antigo demais para ter `bot item`, o painel mostra um aviso até uma leitura dar certo.
- **Bot em "Sem lado":** abra **Configurar → Bots** e escolha o lado dele (o seletor existe para todo bot, mesmo com um lado só), ou clique com o botão direito no bot → **Editar → Lado**. As duas formas só mudam este painel, nunca as configurações do bot no Orca.
- **"A pasta da equipe não responde":** a pasta foi movida ou o disco/nuvem está indisponível. O painel segue mostrando os bots do Orca até ela voltar.
- **Foto grande de bot demora um pouco:** a ponte do Orca limita cada mensagem a cerca de 60 KB; fotos maiores chegam em pedaços e são reduzidas no painel.

## Desenvolvimento

Veja [AGENTS.md](AGENTS.md) para o mapa do código, formato bilíngue do diário, esquema de configuração e convenções.

```text
orca plugin types .
orca plugin validate . --json
orca plugin test .
orca plugin check .
orca plugin inspect . --json
```

## Licença

MIT — veja [LICENSE](LICENSE).
