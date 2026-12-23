# Team Panel (`team-panel`)

> **[Read in English](README.md)**

Plugin local do Orca que mostra a sua equipe de bots e especialistas opcionais ao vivo: quem está trabalhando agora, quem espera por você, o histórico de cada membro e o fluxo de delegação separado por lado (por exemplo Pessoal e Trabalho).

- **Zero-state de fábrica:** abre imediatamente com os bots que você já tem no Orca (inclusive 0 bots, com estado vazio acolhedor). Nada é gravado em disco e nenhum especialista é criado até você escolher configurar uma pasta de equipe.
- **Multiplataforma:** funciona em **Windows**, **macOS** e **Linux** em Node.js puro (sem PowerShell, sem Python, sem dependências externas).
- **Bilíngue (EN + PT-BR):** acompanha automaticamente o idioma da IDE do Orca (`window.orca.locale`), com troca manual em **Configurar**.
- **100% local e privado:** sem permissão de rede, sem telemetria e sem imagens de terceiros no pacote.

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

- **CLI do Orca (só leitura):** `bot list --json`, `agent list --json` e `agent read` (para ler a conversa dentro do painel).
- **Metadados dos bots do Orca (só leitura):** `~/.orca/bots/<bot>` (`bot.json`, `avatar.png`/`.jpg`, `SOUL.md`, `AGENTS.md`) e os mascotes da própria instalação do Orca quando presentes.
- **Pasta de configuração e pasta da equipe escolhida:** únicos locais onde o plugin grava. Recusa links simbólicos, `..`, pastas do sistema e a pasta pessoal inteira.
- **Avisos no desktop:** opcionais (liga/desliga em Configurar).
- **Rede:** nenhuma (sem permissão de rede).

## Problemas comuns

- **"Não consegui falar com o Orca":** verifique se o Orca está aberto e o CLI (`orca` / `orca-ide` ou `ORCA_CLI_COMMAND`) está acessível, e clique em **Atualizar**.
- **Bot em "Sem lado":** abra **Configurar → Bots** e escolha o lado dele.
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
