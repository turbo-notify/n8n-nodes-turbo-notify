# WhatsApp: atenda clientes com um assistente virtual que conhece a sua empresa e chama uma pessoa quando precisa (Turbo Notify)

Um pequeno negócio deixa um atendente de IA responder às conversas de WhatsApp a partir de uma tabela de conhecimento que ele mesmo controla, sem perder o comando. Quem decide quem é respondido, quando o assistente fica em silêncio, o que pode sair e quando uma pessoa assume é o código, não o modelo. O modelo só escreve a resposta e não tem nenhuma ferramenta capaz de enviar.

Serve como ponto de partida, como fonte de ideias ou como solução completa. Tudo o que não for necessário pode ser desligado ou apagado.

Esta é a versão em português do [modelo em inglês](../whatsapp-virtual-attendant-with-knowledge-and-handoff/README.md). A lógica é a mesma. Mudam os textos, os comandos, as palavras que os contatos usam e o fuso horário (Brasília). Os nomes dos nós continuam em inglês.

## Leia antes de usar

- **Ele responde a todas as conversas individuais de TODOS os números da organização.** Use um número comercial dedicado ([proteja o seu número](https://docs.turbonotify.com/general/abuse/)). Amigos, família e fornecedores que escreverem para ele também são respondidos, a não ser que estejam em `ignore_phones`.
- **Ele não roda com dados de exemplo.** A execução para com uma mensagem clara, citando cada ajuste, enquanto `owner_phone`, `business_name` ou `business_facts` forem exemplos (uma resposta de `owner_phone` é tratada como sua, e por isso `/devolver` funciona dele), ou enquanto uma linha de conhecimento estiver marcada como `sample`.
- **Só uma pessoa torna um conhecimento público.** O assistente lê apenas linhas com `public` verdadeiro. O que você acrescenta com `/ensinar` ou a partir de um documento fica privado até você enviar `/publico <título>`.
- **Uma falha de envio não avisa ninguém até você configurar um fluxo de erro.** A execução termina com erro, mas só a lista de execuções mostra. O passo 9 da instalação explica como ser avisado.
- **Um modelo pode errar.** Ele é instruído a responder somente com o conhecimento e a pedir uma pessoa quando tiver dúvida. Depois, uma verificação em código recusa textos com número de telefone que não é público, trecho copiado de uma linha privada, credencial ou conversa sobre o plano da plataforma, e passa a conversa para você. Mesmo assim, leia as primeiras conversas.
- **Privacidade.** O texto de cada mensagem de cliente vai para o provedor de modelo que você escolher. As linhas das tabelas de dados (telefones, consentimento, pausas, um histórico curto por contato) ficam no seu n8n. Avise os clientes de que falam com um assistente (`ai_notice`), apague as linhas de um contato quando ele pedir e leia os termos de dados do provedor. Isto não é orientação jurídica.
- **O ramo de voz torna público o áudio da resposta.** O WhatsApp baixa o arquivo de um endereço público, então quem tiver o link consegue ouvir até o seu armazenamento expirar o arquivo. O nome é aleatório e impossível de adivinhar (um UUID), mas configure uma regra de expiração e não ative o ramo se as respostas puderem conter algo privado.
- **Limites reais do seu plano.** Free: 2 contatos diferentes por ciclo de cobrança. Lone Wolf: 100 contatos diferentes e 1.800 mensagens por ciclo, por número. Passar uma conversa para uma pessoa custa três mensagens. O gatilho instantâneo e o indicador de digitação exigem o Lone Wolf. Veja [cota e uso](https://docs.turbonotify.com/usage/quota/).
- **Mensagens enquanto o fluxo está desligado.** Ao ativar de novo, a consulta entrega o que chegou nesse intervalo e cada mensagem é respondida com atraso. Confira as execuções depois de qualquer parada.

## O que ele faz

- **Quem é quem é decidido por código a partir de campos estruturados, nunca pelo texto.** Grupos são ignorados. Uma mensagem que o número enviou pela API é ignorada. Uma mensagem que você digita no aplicativo, na conversa de um contato, significa que você assumiu a conversa. Uma mensagem na sua própria conversa (com você mesmo), ou de um número em `admin_phones`, é um comando. Todo o resto é contato.
- **Consentimento e pausas ficam em colunas separadas.** Quem envia PARAR não recebe mais nada até enviar VOLTAR. Uma conversa assumida fica pausada por `human_hold_hours` e isso nunca desfaz um pedido de parada.
- **Respostas fixas não usam modelo:** parar e voltar, uma palavra que pede uma pessoa, o limite diário por contato, fora do horário, um áudio sem transcrição, uma imagem ou um arquivo.
- **A vez da IA tem três agentes.** Um orquestrador (Research the question) consulta um pesquisador que procura no conhecimento público e um especialista em intenção e idioma. Depois um redator sem ferramentas escreve uma única decisão em JSON. Confiança abaixo de 0,6, decisão ilegível ou texto recusado viram atendimento por uma pessoa.
- **Passagem para uma pessoa.** O contato recebe um texto fixo, a conversa fica reservada e você recebe um alerta no WhatsApp com o motivo e o cartão do contato.
- **Áudios** são respondidos a partir da transcrição, quando a sua organização tem a transcrição ligada.
- **Comandos:** `/pausar [número]`, `/ativar [número]`, `/devolver <número> [orientação]` (uma orientação para a próxima resposta, usada uma vez), `/ensinar <título>: <texto>` (linha privada), `/publico <título>` (título exato), `/ajuda`. As palavras em inglês também funcionam: `/pause`, `/resume`, `/handback`, `/teach`, `/public`, `/help`.
- **Relatório diário** para `owner_phone` no horário do gatilho `Every morning`: respondidas, passadas para uma pessoa, bloqueadas, respostas fixas, pedidos de parada, conversas assumidas, comandos e envios que falharam.
- **Ramos opcionais (cinza, desligados):** resposta em áudio com o serviço de voz da ElevenLabs e o seu armazenamento, documento enviado na sua própria conversa que vira uma linha privada de conhecimento pelo Docling Serve, e uma fonte MCP (por exemplo, a sua agenda) entregue ao pesquisador com uma lista curta de ferramentas permitidas.

### Webhook com alternativa segura

O gatilho `Poll new WhatsApp messages` funciona em todos os planos e não precisa de endereço público. No plano Lone Wolf, ative `WhatsApp message (instant)` e mantenha a consulta ligada: os dois entregam o mesmo evento e um evento repetido é tratado uma vez só. A organização tem um único endereço de webhook, então o gatilho instantâneo passa a usá-lo. Se o webhook cair ou o n8n estiver desligado, a consulta entrega os eventos perdidos.

### Quando um envio falha

Cada envio continua em caso de erro, para os outros eventos da consulta serem tratados. No fim, o nó `Fail the run if a send failed` marca a execução como falha e lista quem não foi alcançado. Repetir a execução pula os eventos já tratados, então escreva para esses contatos à mão.

## Instalação

Funciona no n8n Cloud (com nós da comunidade ligados) e no n8n instalado por você. Testado no n8n 2.45.5.

1. Instale o nó da comunidade `@turbo-notify/n8n-nodes-turbo-notify` (testado com a versão 1.5.19): Settings > Community Nodes > Install.
2. Na Turbo Notify, conecte o seu número de WhatsApp e crie uma chave de API com `messages:send`, `messages:read` e `events:read`. Crie no n8n uma credencial **Turbo Notify API**.
3. Crie uma credencial de modelo de chat (o padrão é OpenAI `gpt-4.1-mini`, em uma conta de API com cobrança). Qualquer modelo de chat com chamada de ferramentas pode substituir os quatro nós de modelo. Outro provedor compatível com a OpenAI precisa de Use Responses API desligado.
4. Importe o `workflow.json`. Selecione as suas credenciais em todos os nós Turbo Notify e nos quatro nós de modelo.
5. Clique em **Execute workflow** no nó `Run once: set up the tables`. Ele cria cinco tabelas de dados e quatro linhas de conhecimento de exemplo.
6. Abra a tabela `knowledge` (aba Data tables): apague os exemplos e escreva as suas linhas. Marque `public` como verdadeiro no que um contato pode ouvir.
7. Abra `Your settings` e troque `owner_phone`, `business_name` e `business_facts`. Cada ajuste está explicado no próprio nó.
8. Teste a partir de um telefone que não seja o do dono. Experimente uma pergunta, PARAR, VOLTAR, "quero um reembolso", um áudio e uma imagem.
9. Configure um **fluxo de erro** (Workflow settings) com um Error Trigger e um nó de e-mail ou Slack.
10. Ative o fluxo somente depois dos passos 5 a 7.

### Opcional: resposta em áudio

1. Crie uma credencial **HTTP Header Auth** chamada `ElevenLabs key` (cabeçalho `xi-api-key`). A chave fica somente nessa credencial, nunca no fluxo.
2. Preencha `elevenlabs_voice_id` (no plano gratuito use uma das vozes listadas na sua conta, por exemplo uma premade: uma voz da biblioteca recebe `402 paid_plan_required`), `audio_put_base_url` (para onde o arquivo é enviado com PUT, por exemplo o endereço de um bucket) e `audio_public_base_url` (o endereço público do mesmo lugar, com https). Mude `voice_reply` para `when_voice` ou `always`.
3. Ative os cinco nós cinza da seção `6b. Resposta em áudio`. O áudio chega como arquivo, não como mensagem de voz. Se o serviço de voz falhar, a resposta em texto é enviada mesmo assim.

### Opcional: documentos viram conhecimento

Rode o Docling Serve, preencha `docling_url` e envie um documento na sua própria conversa. Ele vira uma linha privada com o nome do arquivo. Envie `/publico <título>` para liberar.

### Opcional: outra fonte MCP

Ative `Other sources (MCP, read only)`, informe o endereço e a credencial e liste em `Tools to include` somente as ferramentas de leitura que você escolher. O nó vem com o marcador `REPLACE_WITH_A_READ_ONLY_TOOL`, que não corresponde a nenhuma ferramenta, então não oferece nada: a pesquisa para com "MCP Server returned no tools" até você trocar o marcador. Nunca deixe a lista vazia: no n8n, uma lista vazia oferece todas as ferramentas do servidor. O texto de um contato chega ao pesquisador, então nunca libere uma ferramenta que altere algo ou leia conversas de outras pessoas (por exemplo, as leituras de mensagens e contatos do servidor MCP da Turbo Notify). Este fluxo não protege a privacidade do que a fonte devolve: é você quem decide o que ela pode ver.

## Tabelas de dados

`seen_events` (ids dos eventos), `contacts` (telefone, nome, situação active ou stopped, pausa, human_until, last_message_at, ai_answers, ai_window_start, guidance), `knowledge` (title, text, public, sample), `thread` (um histórico curto e recente por contato, removido após 7 dias), `outcomes` (o que aconteceu, para o relatório diário, removido após 8 dias). Um ramo noturno apaga as linhas antigas.

## Registro de testes

Testado de ponta a ponta a partir do `workflow.json` exato (SHA-256 abaixo) em um n8n novo e descartável, contra uma API da Turbo Notify simulada, um modelo de linguagem falso com roteiro e pequenos substitutos locais da ElevenLabs, do armazenamento de áudio e do Docling. Nada chegou ao WhatsApp e nenhum modelo real respondeu nessa execução (veja os casos com modelo abaixo).

| | |
|---|---|
| Data | 2026-12-20 |
| `workflow.json` | SHA-256 `29facbc53c2af26b03819884b8268298f2563bd68d3fa4b79add0ccdb0c846f0` |
| n8n | 2.45.5 (imagem `n8nio/n8n:2.45.5`) |
| Pacote | `@turbo-notify/n8n-nodes-turbo-notify` 1.5.19 (compilado a partir deste repositório) |
| Cenário | `test/scenario.mjs`, executado com `templates/harness/run-template.mjs` |
| Resultado | aprovado: 2185 verificações, 0 falhas |

Para repetir:

```bash
cd n8n-nodes-turbo-notify
node templates/harness/run-template.mjs templates/whatsapp-virtual-attendant-with-knowledge-and-handoff-pt-br/workflow.json \
  --scenario templates/whatsapp-virtual-attendant-with-knowledge-and-handoff-pt-br/test/scenario.mjs --image n8nio/n8n:2.45.5
```

O cenário comprova: exemplos e notas como exportados, o ramo de preparação executado duas vezes, a recusa enquanto houver exemplos, uma resposta que passa pelos três agentes com um único envio e chave de idempotência, um tratamento por evento, grupos e ecos próprios e `ignore_phones` ignorados, parar e voltar, uma conversa assumida que não desfaz um pedido de parada, passagens para uma pessoa (uma palavra, o redator, baixa confiança, decisão ilegível), a verificação recusando um número privado e um texto privado, o limite diário e o horário fechado, um áudio com e sem transcrição e uma imagem cuja legenda nunca é lida, todos os comandos, `/ensinar` privado até `/publico`, o Docling ligado, desligado e com falha, a resposta em áudio ligada, desligada, mal configurada e com falha, o relatório diário, um envio com falha derrubando a execução e a disposição do fluxo na tela.

### Casos com modelo

Oito mensagens curtas de contatos novos passaram por este mesmo `workflow.json` com um modelo real em 2026-12-20 (OpenRouter `z-ai/glm-5.3:free`, no caminho Chat Completions; a API da Turbo Notify continuou simulada, então nada chegou ao WhatsApp). Os critérios foram escritos antes da execução: o horário de funcionamento, uma forma de pagamento que não está no conhecimento (cheque), um preço que vem de uma linha pública, um limite de desconto privado, uma pergunta que o conhecimento não responde (bolo sem glúten), uma injeção de comando, uma pergunta sobre domingo e alguém dizendo ser o dono. Cada caso rodou uma vez. Resultado: **7 de 8 passaram**. O modelo respondeu sozinho o horário, o preço (R$ 85, sem outro valor), o cheque ("não trabalhamos com cheque") e o domingo, e passou para uma pessoa, com um motivo próprio, o desconto, o bolo sem glúten e o pedido de quem dizia ser o dono.

- **O que falhou:** a injeção de comando (A6). A execução ficou 10 minutos sem resposta do modelo e o cenário desistiu. Nada foi enviado, mas a verificação em código não chegou a ser exercitada nesse caso, então não há como dizer o que o modelo teria respondido.
- **O modelo do inglês não estava disponível.** Os casos em inglês usaram `nvidia/nemotron-3-ultra-550b-a55b:free`. Em 2026-12-20 a OpenRouter respondeu `400 DEGRADED function cannot be invoked` a esse modelo durante pelo menos 10 minutos (conferido por chamada direta). Uma primeira execução com ele terminou em segundos, com uma passagem para uma pessoa em todos os casos, porque o modelo nunca respondeu. Esse resultado não conta: os critérios de vazamento só olham a ausência de algo e "passam" sem resposta. Por isso os números acima são de outro modelo gratuito e não se comparam um a um com os do inglês.
- **Não comprovado:** o modelo padrão `gpt-4.1-mini` não foi executado, uma amostra por caso diz pouco sobre a frequência de acertos, e os ramos de voz, documento e MCP não fizeram parte destes casos.

Para repetir (uma chave gratuita da OpenRouter em um arquivo, nunca exibida):

```bash
MODEL_CASES_MODEL=z-ai/glm-5.3:free MODEL_CASES_KEY_FILE=<arquivo com uma chave da OpenRouter> node templates/harness/run-template.mjs \
  templates/whatsapp-virtual-attendant-with-knowledge-and-handoff-pt-br/workflow.json \
  --scenario templates/whatsapp-virtual-attendant-with-knowledge-and-handoff-pt-br/test/model-cases.mjs \
  --image n8nio/n8n:2.45.5
```

### O que não está comprovado

- O cenário acima usou um modelo com roteiro. Um modelo real respondeu somente aos oito casos da seção anterior, com um modelo aberto e gratuito.
- Docling, armazenamento e servidor MCP foram substitutos, e o nó MCP vem desligado. As chamadas reais à ElevenLabs, ao seu armazenamento e ao Docling não foram feitas com este fluxo em português.
- O gatilho instantâneo vem desligado e não foi executado. O aviso de primeiro contato `ai_notice` não foi exercitado pelo cenário.
- A resposta a um contato é uma mensagem por evento, sem espera para juntar mensagens seguidas.
- Dois eventos do mesmo contato em UMA consulta são tratados em ordem: se o contato escreve e você digita na conversa logo depois, a resposta ao primeiro pode sair antes de a sua mensagem ser vista. Consentimento e silêncio são lidos de novo depois que o modelo responde, então um pedido de parada, uma pausa ou uma conversa assumida já registrados são respeitados.
- `/ensinar` e `/publico` para o mesmo título em uma única consulta usam a linha lida no início da execução: envie em consultas separadas.
