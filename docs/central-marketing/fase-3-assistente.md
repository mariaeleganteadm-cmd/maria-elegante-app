# Central de Marketing — Fase 3, passo 1: assistente de texto

Estado: **pronto na branch `marketing-fase3-assistente`, ainda não publicado**. Nada vai ao ar até a branch ser
mesclada na `main`, o que depende de autorização do Jonatas. Antes de usar de verdade, falta colocar a chave da
OpenAI no Netlify (ver "Como colocar no ar").

## O que entrega
- Aba **Assistente** no módulo de Marketing (só gestor). O card "em breve" do Painel virou um atalho para ela.
- Conversa com a IA para criar **roteiros de reels, sequências de stories, legendas e planos de campanha**.
- Escolha do tipo de trabalho (agente) e, se quiser, de um projeto: o título, o objetivo, as datas e as lojas do
  projeto entram como contexto. Também entram o nome, o slogan e as diretrizes da marca (Configurações).
- Histórico de conversas (abrir, continuar, arquivar) e botão de copiar em cada resposta.
- Mostra o gasto de IA do mês contra o limite e avisa quando passa do percentual de alerta.
- **Só escreve texto.** Não gera imagem, não publica no Instagram e não cria nem altera projetos, tarefas ou datas.

## Agentes iniciais
Cadastrados automaticamente na primeira abertura, em `mkt_agents` (só se a empresa ainda não tiver nenhum):

| Código | Nome | Para quê |
|---|---|---|
| `legendas` | Legendas | 3 opções de legenda com chamada para ação e hashtags |
| `reels` | Roteiro de Reels | gancho, cenas, falas, texto na tela e legenda |
| `stories` | Sequência de Stories | 3 a 6 telas com texto curto, enquete e chamada final |
| `campanhas` | Planejador de campanhas | objetivo, público, mensagem, formatos e calendário sugerido |

As instruções de cada agente ficam no banco e podem ser ajustadas depois, sem mexer no código. Os 7 agentes da
especificação original **ainda não foram criados**: este passo cobre só os de texto.

## Arquivos
| Arquivo | Para quê |
|---|---|
| `netlify/functions/marketing-assistente.js` | única função que fala com a OpenAI e grava conversas, execuções e custos |
| `marketing/marketing.js`, `marketing/marketing.css` | aba Assistente (chat, histórico, copiar) |
| `index.html` | só a versão dos arquivos do módulo (`?v=2`) |
| `netlify/functions/__tests__/marketing-assistente.test.js` | 71 verificações com `fetch` simulado: `node netlify/functions/__tests__/marketing-assistente.test.js` |

Nenhuma tabela nova e nenhuma migration: tudo usa as tabelas `mkt_*` da Fase 1.

## Variáveis do Netlify
| Variável | Obrigatória | Para quê |
|---|---|---|
| `OPENAI_API_KEY` | sim | chave da API da OpenAI. Sem ela o assistente responde "IA não conectada" e nada é gasto |
| `OPENAI_MODEL_TEXT` | não | modelo de texto. Padrão `gpt-4.1-mini`. Só aceita `gpt-4.1-mini`, `gpt-4.1` e `gpt-4o-mini` |
| `USD_BRL` | não | câmbio usado só para estimar o custo em reais. Padrão 6,00 (alto de propósito, para não subestimar) |

`SUPABASE_URL` e `SUPABASE_SERVICE_KEY` já existem e são as mesmas do resto do app. A chave da OpenAI **nunca**
vai para o banco, para o navegador ou para o repositório.

## Segurança e controle de custo
- Exige JWT válido e `perfil = gestor`. `empresa_id` vem sempre da identidade; o do corpo é ignorado.
- Conversa e projeto só são aceitos se forem da empresa de quem chama.
- **Orçamento interno:** antes de cada chamada soma o gasto do mês em `mkt_ai_usage`. Se passou do limite de
  `mkt_settings` (padrão R$ 100) e o bloqueio estiver ligado, não chama a IA. Esse controle é estimado e **não
  substitui o limite de gastos configurado na própria OpenAI** (feito com "hard limit").
- Máximo de 40 pedidos por hora; mensagem de até 4.000 caracteres; resposta de no máximo 600 a 700 tokens.
- Duplo toque ou reenvio: a chave de envio (`idempotency_key`) devolve a resposta anterior em vez de gastar de novo.
- O gasto é gravado logo depois da resposta da IA, antes de salvar a conversa: se salvar falhar, a resposta ainda
  é mostrada (com aviso para copiar) e o custo fica registrado.
- Erros da OpenAI nunca são repassados ao navegador; só mensagens resumidas ("sem crédito", "demorou", etc.).
- O texto da IA é mostrado como texto puro (escapado), nunca como HTML.
- Alterações e envios gravam em `mkt_activity_logs` (sem segredos).

## Testes realizados
- Função: 71 verificações passando (permissões, validações, isolamento por empresa, orçamento, limite por hora,
  custo estimado, falhas da IA, idempotência, falha ao salvar, cadastro dos agentes). A Fase 2 continua com 29.
- Tela: Chromium em 390 px, com API simulada: envio, "Escrevendo...", erro com devolução do texto, falha de rede,
  copiar, abrir e arquivar conversa, projeto travado em conversa existente, sem rolagem horizontal, sem erro de
  JavaScript e sem injeção de HTML.
- **Não testado com a OpenAI real nem com o Supabase de produção a partir daqui** (as chaves só existem no Netlify).
  Conferir logo após colocar no ar.

## Limitações conhecidas
- **Tempo limite do Netlify:** funções síncronas têm por padrão cerca de 10 segundos. A espera pela IA é limitada
  a cerca de 9 segundos no total e as respostas são curtas por isso. Se aparecer "A IA demorou demais" com
  frequência, o caminho é pedir ao Netlify o aumento para 26 segundos (plano Pro) ou passar para resposta em
  partes (streaming) ou para a fila `mkt_jobs`.
- Preços dos modelos e câmbio ficam no código/variável; o custo registrado é uma **estimativa**, não a fatura.
- O limite de pedidos por hora e a soma do mês olham só os registros da própria empresa (hoje há uma).
- A soma do mês lê até 5.000 registros de uso; passando disso o gasto mostrado ficaria subestimado.
- Respostas longas (acima de ~350 palavras) são cortadas pelo limite de saída.
- O assistente não lembra de conversas antigas além das últimas 10 mensagens da conversa aberta.
- Conversas ainda não se ligam a tarefas e datas do calendário: isso é um passo futuro.

## Como colocar no ar (depois da autorização)
1. No Netlify: Site configuration → Environment variables → criar `OPENAI_API_KEY` (e, se quiser, as outras).
2. Na OpenAI (platform.openai.com): conferir o crédito e o limite mensal com "hard limit".
3. Mesclar a branch na `main` e esperar o deploy.
4. Abrir Marketing → Assistente, pedir uma legenda curta e conferir: resposta, gasto no Painel e na lista de conversas.

## Próximos passos sugeridos
Importar as conversas do ChatGPT por campanha · transformar sugestões em tarefas e datas do calendário (com a sua
confirmação) · imagens (Fase 7).
