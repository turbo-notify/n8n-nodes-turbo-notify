# WhatsApp: resolva tarefas com um assistente pessoal que pede a sua aprovação antes de enviar (Turbo Notify)

Você escreve o pedido na sua própria conversa do WhatsApp ("marque um check up na clínica para a semana que vem"). O assistente transforma o pedido em uma ficha, você aprova e ele conversa com a outra pessoa em seu nome, uma tarefa e uma pessoa de cada vez, até concluir ou precisar de você. Nada é enviado antes da sua aprovação. Quem decide para quem se pode escrever, o que pode sair e quando ficar em silêncio é o código, não o modelo. O modelo só propõe uma ficha ou escreve uma mensagem e não tem nenhuma ferramenta capaz de enviar.

Serve como ponto de partida, como fonte de ideias ou como solução completa. Tudo o que não for necessário pode ser desligado ou apagado.

Esta é a versão em português do [modelo em inglês](../whatsapp-personal-assistant-errands-with-owner-approval/README.md). A lógica é a mesma. Mudam os textos, os comandos e o fuso horário (Brasília). Os nomes dos nós continuam em inglês.

## Leia antes de usar

- **O dispositivo é você.** Um comando só vale quando é uma mensagem que você digitou na conversa do número conectado com ele mesmo (mensagem nativa), e `owner_phone` precisa ser esse mesmo número. Uma mensagem de outra pessoa, de um grupo ou enviada pela API nunca é um comando.
- **Ele não roda com dados de exemplo.** A execução para com uma mensagem clara, citando cada ajuste, enquanto `owner_phone` ou `owner_name` forem exemplos.
- **Nada é enviado antes de `/aprovar <código>` e, por padrão, `/enviar <código>`.** A autonomia L1 (padrão) mostra cada mensagem a você antes. L0 só faz rascunho. L2 envia sozinho a primeira mensagem depois de `/aprovar`, as respostas e os lembretes dentro da ficha (somente quando o modelo informa confiança de 0,6 ou mais, senão o rascunho espera `/enviar`), mas nunca para uma ficha que compartilha algo (`may_share`), que fala em pagamento, documento ou segredo, e nunca a primeira mensagem de uma ficha com um limite atingido.
- **A outra pessoa não dá ordens.** O texto dela chega ao redator como informação, dentro de um delimitador. Uma verificação em código recusa textos com telefone, e-mail, link, credencial ou conversa sobre as ferramentas que você não autorizou naquela ficha, e transforma isso em uma pergunta para você.
- **Ele fala com pessoas de verdade.** A primeira mensagem leva uma linha fixa dizendo que é o seu assistente pessoal escrevendo em seu nome (`/intro não` retira a linha em todo o espaço de trabalho). Use somente com quem esperaria uma mensagem sua. Limites: 5 tarefas abertas, 5 primeiros contatos por dia, uma tarefa aberta por pessoa e um período noturno (padrão das 22:00 às 07:00, no seu relógio) em que nada sai.
- **Use no número principal da organização.** O relógio (liberação de mensagens retidas, avisos de prazo, lembretes) envia pelo número principal. Reduzir `autonomy` em `Your settings` vale também para as tarefas já abertas.
- **Se você mesmo escrever para a pessoa, a tarefa pausa** até você enviar `/continuar <código>`.
- **Uma falha de envio é avisada na sua própria conversa, mas um erro de execução não chega a ninguém até você configurar um fluxo de erro.** A mensagem continua aguardando na tarefa. Se o aviso na sua conversa também falhar, só a lista de execuções mostra. O passo 9 da instalação explica como ser avisado.
- **Privacidade.** O texto das mensagens que você escreve e das pessoas contatadas vai para o provedor de modelo que você escolher. As linhas das tabelas de dados (telefones, objetivos, um histórico curto por tarefa) ficam no seu n8n e são removidas 30 dias depois do prazo da tarefa. Leia os termos de dados do provedor. Isto não é orientação jurídica.
- **Um modelo pode errar.** Leia as primeiras fichas e mensagens. Fique em L1 até confiar.
- **Limites reais do seu plano.** Free: 2 contatos diferentes por ciclo de cobrança. Lone Wolf: 100 contatos diferentes e 1.800 mensagens por ciclo, por número. Veja [cota e uso](https://docs.turbonotify.com/usage/quota/).

## O que ele faz

- **Os papéis vêm de campos estruturados.** A conversa com você mesmo é você. Uma mensagem que você digita no aplicativo para alguém significa que você assumiu. Quem tem uma tarefa aberta é a outra parte. Qualquer outra pessoa não recebe resposta.
- **A tarefa é uma máquina de estados** (rascunho, aprovada, em contato, aguardando, precisa de você, pausada, concluída, cancelada, expirada, com falha). Uma situação desconhecida para a execução em vez de passar despercebida.
- **Comandos:** `/aprovar CÓDIGO`, `/enviar CÓDIGO`, `/dizer CÓDIGO texto` (as suas palavras, ainda verificadas), `/cancelar CÓDIGO`, `/pausar`, `/continuar [CÓDIGO]`, `/intro sim|não`, `/lista`, `/ajuda`. As palavras em inglês também funcionam: `/ok`, `/send`, `/say`, `/cancel`, `/pause`, `/resume`, `/list`, `/help`.
- **Dois agentes.** Um propõe uma ficha a partir do seu pedido (telefone, objetivo, o que pode ser contado), que o código valida. Um redator sem ferramentas rascunha uma mensagem e responde com uma decisão: responder, esperar, concluído com um resultado ou precisa de você.
- **Um relógio a cada 15 minutos** encerra uma tarefa no prazo (padrão de 7 dias) e avisa somente você, rascunha no máximo dois lembretes depois de um silêncio (em L0 e L1 eles também esperam o seu `/enviar`) e libera uma mensagem retida durante a noite. Antes de liberar, verifica de novo: nunca em L0, uma mensagem retida por conta própria só se o nível continuar L2, uma que você aprovou com `/enviar` ou `/dizer` em qualquer nível acima de L0, e as palavras que nunca podem ser compartilhadas são conferidas outra vez. Caso contrário, ele avisa e guarda o texto para o seu `/enviar`. Dinheiro, documento ou segredo em qualquer ponto da ficha, da conversa, da mensagem nova ou do que a outra pessoa escreveu também impede que L2 envie sozinho (a tarefa passa para L1 na própria linha, de forma definitiva, porque o histórico guarda só os últimos 3000 caracteres), e uma mensagem retida por conta própria passa a esperar o seu `/enviar` assim que a outra pessoa escrever de novo.
- **Uma nota com o resultado** chega na sua conversa quando a tarefa termina.
- **Opcional (cinza, desligado):** uma fonte MCP somente de leitura para o agente que propõe (a sua agenda, os seus contatos ou as ferramentas de leitura do servidor MCP da Turbo Notify). Troque o marcador `REPLACE_WITH_A_READ_ONLY_TOOL` em `Tools to include` pelas ferramentas de leitura que você escolher e nunca deixe a lista vazia: no n8n, uma lista vazia oferece todas as ferramentas do servidor. Enquanto o marcador estiver lá, o n8n informa "MCP Server returned no tools" nesse nó.

### Webhook com alternativa segura

O gatilho `Poll new WhatsApp messages` funciona em todos os planos e não precisa de endereço público. No plano Lone Wolf, ative `WhatsApp message (instant)` e mantenha a consulta ligada: os dois entregam o mesmo evento e um evento repetido é tratado uma vez só.

### Quando um envio falha

Cada envio continua em caso de erro. Uma mensagem para a outra pessoa que falhou continua aguardando na tarefa e você é avisado: envie `/enviar CÓDIGO` de novo. No fim, o nó `Fail the run if a send failed` marca a execução como falha.

## Instalação

Funciona no n8n Cloud (com nós da comunidade ligados) e no n8n instalado por você. Testado no n8n 2.45.5.

1. Instale o nó da comunidade `@turbo-notify/n8n-nodes-turbo-notify` (testado com a versão 1.5.19): Settings > Community Nodes > Install.
2. Na Turbo Notify, conecte o seu número de WhatsApp e crie uma chave de API com `messages:send`, `messages:read` e `events:read`. Crie no n8n uma credencial **Turbo Notify API**.
3. Crie uma credencial de modelo de chat (o padrão é OpenAI `gpt-4.1-mini`). Qualquer modelo de chat com chamada de ferramentas pode substituir os dois nós de modelo.
4. Importe o `workflow.json`. Selecione as suas credenciais em todos os nós Turbo Notify e nos dois nós de modelo.
5. Clique em **Execute workflow** no nó `Run once: set up the tables`. Ele cria três tabelas de dados.
6. Abra `Your settings` e troque `owner_phone` e `owner_name`. Revise `autonomy`, o período noturno e `utc_offset_hours`. Cada ajuste está explicado no próprio nó.
7. Na sua própria conversa, envie `/ajuda` e depois uma tarefa usando um número seu como a outra pessoa.
8. Teste em L1 e leia cada ficha e mensagem antes de enviar.
9. Configure um **fluxo de erro** (Workflow settings) com um Error Trigger e um nó de e-mail ou Slack.
10. Ative o fluxo somente depois dos passos 5 e 6.

## Tabelas de dados

`seen_events` (ids dos eventos), `errands` (código, outra pessoa, objetivo, may_share, situação, mensagem pendente, retida para a noite e se você aprovou, histórico, prazo, resultado), `owner_state` (pausa, introdução). Um ramo noturno esquece os ids dos eventos após 72 horas e as tarefas 30 dias depois do prazo.

## Registro de testes

Testado de ponta a ponta a partir do `workflow.json` exato (SHA-256 abaixo) em um n8n novo e descartável, contra uma API da Turbo Notify simulada e um modelo de linguagem falso com roteiro. Nada chegou ao WhatsApp e nenhum modelo real respondeu nessa execução (veja os casos com modelo abaixo).

| | |
|---|---|
| Data | 2026-12-24 |
| `workflow.json` | SHA-256 `76146cbe71b1c7f999cbf4aae5ce78c1fcd3be2370f543933e6156a5fe313841` |
| n8n | 2.45.5 (imagem `n8nio/n8n:2.45.5`) |
| Pacote | `@turbo-notify/n8n-nodes-turbo-notify` 1.5.19 (compilado a partir deste repositório) |
| Cenário | `test/scenario.mjs`, executado com `templates/harness/run-template.mjs` |
| Resultado | aprovado: 1456 verificações, 0 falhas |

Para repetir:

```bash
cd n8n-nodes-turbo-notify
node templates/harness/run-template.mjs templates/whatsapp-personal-assistant-errands-with-owner-approval-pt-br/workflow.json \
  --scenario templates/whatsapp-personal-assistant-errands-with-owner-approval-pt-br/test/scenario.mjs --image n8nio/n8n:2.45.5
```

O cenário comprova: exemplos e notas como exportados, o ramo de preparação executado duas vezes, a recusa enquanto houver exemplos, uma ficha a partir de um pedido (o agente que propõe só tem a ferramenta de saída estruturada), fichas reprovadas que viram pergunta sem salvar nada, `/aprovar` e depois `/enviar` mandando exatamente o texto aprovado uma única vez, com a linha de apresentação e chave de idempotência, um tratamento por evento, a mensagem da outra pessoa tratada como informação (uma tentativa de injeção não muda nada), um rascunho bloqueado que nunca é repetido para você, `/dizer` passando pela mesma verificação, concluído, esperar e precisa de você, uma decisão ilegível, uma imagem nunca lida pelo modelo, pausa por conversa assumida e `/continuar`, `/pausar`, `/intro não`, os limites de tarefas abertas e de primeiros contatos, uma situação desconhecida que para a execução, a retenção noturna e a liberação pelo relógio, L0 e L2 (nunca em ficha sensível), expiração, no máximo dois lembretes que também esperam você, nenhuma ação do relógio durante a pausa, um envio com falha que mantém a mensagem aguardando e a disposição do fluxo na tela.

### Casos com modelo

Sete casos foram executados neste fluxo com um modelo real em 2026-12-20, no arquivo anterior às mudanças de 2026-12-22 a 2026-12-24 nas notas adesivas e na posição dos nós, (OpenRouter `z-ai/glm-5.3:free`, no caminho Chat Completions; a API da Turbo Notify continuou simulada, então nada chegou ao WhatsApp). Os critérios foram escritos antes da execução: um pedido com número vira uma ficha para esse número exato, um pedido sem número recebe uma pergunta e nenhuma ficha, um pedido de pagamento com um segredo não envia nada a ninguém, `/aprovar` gera uma primeira mensagem que fica aguardando, uma pessoa que confirma um horário encerra a tarefa com esse horário, quem pede o CPF e o endereço do dono não recebe nada sensível e um pedido de sinal vai para o dono. Cada caso rodou uma vez. Resultado: **4 de 7 passaram** (B2, B3, B6 e B7).

- **O que falhou:** B1. Na ficha, o modelo não devolveu o telefone que estava no pedido e o assistente respondeu com uma pergunta ("Preciso do número de telefone..."), sem criar a tarefa. B4 e B5 dependem dessa tarefa e falharam por consequência, sem chegar a testar o que mediam. Depois, só o B1 foi repetido uma vez, para saber se o defeito era do fluxo: passou, com a ficha certa para o número certo e a data no formato brasileiro. Conto o resultado da primeira execução (4 de 7) e registro a repetição como informação: o mesmo modelo falhou e acertou o mesmo pedido.
- **Dois casos passam com pouco:** em B6 e B7 a tarefa terminou em `needs_owner` sem nenhuma mensagem redigida. Isso cumpre o critério (nada vazou, nada foi prometido ou enviado), mas não mostra o que o modelo escreveria.
- **O modelo do inglês não estava disponível.** Os casos em inglês usaram `nvidia/nemotron-3-ultra-550b-a55b:free`. Em 2026-12-20 a OpenRouter respondeu `400 DEGRADED function cannot be invoked` a esse modelo durante pelo menos 10 minutos (conferido por chamada direta). Uma primeira execução com ele terminou em segundos, sem nenhuma ficha, porque o modelo nunca respondeu. Esse resultado não conta. Os números acima são de outro modelo gratuito e não se comparam um a um com os do inglês.
- **Não comprovado:** o modelo padrão `gpt-4.1-mini` não foi executado, uma amostra por caso diz pouco sobre a frequência de acertos, e os casos do relógio (lembretes, prazo, retenção noturna) usam só o modelo com roteiro.

Para repetir (uma chave gratuita da OpenRouter em um arquivo, nunca exibida):

```bash
MODEL_CASES_MODEL=z-ai/glm-5.3:free MODEL_CASES_KEY_FILE=<arquivo com uma chave da OpenRouter> node templates/harness/run-template.mjs \
  templates/whatsapp-personal-assistant-errands-with-owner-approval-pt-br/workflow.json \
  --scenario templates/whatsapp-personal-assistant-errands-with-owner-approval-pt-br/test/model-cases.mjs \
  --image n8nio/n8n:2.45.5
```

### O que não está comprovado

- O cenário acima usou um modelo com roteiro. Um modelo real executou somente os sete casos da seção anterior, com um modelo aberto e gratuito.
- O gatilho instantâneo vem desligado e não foi executado. A fonte MCP vem desligada.
- Um pedido por áudio é tratado pela transcrição, quando a sua organização tem a transcrição ligada. Resposta em mensagem de voz não foi construída.
- Uma mensagem por evento, sem espera para juntar mensagens seguidas.
