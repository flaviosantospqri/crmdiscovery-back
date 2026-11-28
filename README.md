# Discovery Service Backend

API para receber leads da landing page, persistir em PostgreSQL e disparar notificacoes para um grupo interno de WhatsApp e por e-mail.

## Stack

- Node.js + TypeScript
- Express
- PostgreSQL
- Baileys para alertas internos no WhatsApp
- Zoho SMTP para notificacoes por e-mail

## Endpoints

- `GET /health`
- `POST /api/leads`

## Acessos de usuários do CRM

O primeiro acesso administrativo é criado a partir de `ADMIN_USERNAME` e `ADMIN_PASSWORD` no ambiente, com `ADMIN_TOKEN_SECRET` configurado. Depois do primeiro login, administradores podem cadastrar usuários comerciais e outros administradores pelo módulo **Usuários** do CRM. As senhas são armazenadas com hash scrypt; contas podem ser desativadas ou removidas pela administração. O sistema protege o último administrador ativo.

No Render, configure também `CORS_ORIGIN=https://discovery.fllatech.com.br`. A aplicação executa as migrations ao iniciar, incluindo a tabela de usuários.

## Rodando localmente

1. Copie `.env.example` para `.env`
2. Ajuste `DATABASE_URL`
3. Instale dependencias:

```bash
npm install
```

4. Rode as migracoes:

```bash
npm run db:migrate
```

5. Suba a API:

```bash
npm run dev
```

## Conexao com o formulario

No frontend, a landing page ja envia o formulario para:

```env
VITE_API_BASE_URL=http://localhost:8080
```

Com isso, ao enviar `/solicitar-proposta`, o lead entra no banco e o backend tenta disparar a notificacao no grupo.

## E-mail via Zoho SMTP

Configuracao minima:

```env
EMAIL_NOTIFICATIONS_ENABLED=true
EMAIL_FROM=contato@seudominio.com
EMAIL_FROM_NAME=Discovery By Fllatech
EMAIL_INTERNAL_TO=voce@seudominio.com,socia@seudominio.com
ZOHO_SMTP_HOST=smtp.zoho.com
ZOHO_SMTP_PORT=587
ZOHO_SMTP_SECURE=false
ZOHO_SMTP_USER=contato@seudominio.com
ZOHO_SMTP_PASS=sua_senha_ou_app_password
```

Opcional:

```env
EMAIL_REPLY_TO=comercial@seudominio.com
EMAIL_SUBJECT_PREFIX=Novo lead Discovery
EMAIL_AUTO_REPLY_ENABLED=true
```

Observacoes:

- se a conta Zoho usar 2FA, normalmente voce vai precisar usar `Application-specific Password`
- o backend envia um e-mail interno quando entra lead
- opcionalmente, tambem envia um e-mail automatico de confirmacao para o lead
- o endpoint `GET /health` passa a mostrar se o canal de e-mail esta habilitado e configurado
- para disparos de prospeccao em lote com nomes de empresas que tenham acentos, prefira o script por arquivo UTF-8 em vez de passar a organizacao direto por argumento de terminal

### Disparo de prospeccao em lote

Crie um arquivo JSON em UTF-8 com esta estrutura:

```json
[
  {
    "email": "contato@empresa.com.br",
    "recipientOrganization": "Colégio Exemplo"
  }
]
```

Depois rode:

```bash
npm run send:outreach:batch -- instituicoes_cold ./outreach/arquivo.json
```

## Payload esperado

```json
{
  "fullName": "Maria Silva",
  "companyName": "Empresa XPTO",
  "email": "maria@empresa.com",
  "phone": "(11) 99999-9999",
  "projectName": "Portal do Cliente",
  "serviceType": "Discovery",
  "projectStage": "Ideia inicial",
  "budgetRange": "De R$ 8 mil a R$ 15 mil",
  "desiredTimeline": "Ainda este mes",
  "priorities": ["Clareza de escopo"],
  "projectGoal": "Estruturar um portal de autosservico",
  "challengeDescription": "Falta clareza de fluxos e integracoes",
  "estimatedUsers": "200",
  "integrations": "ERP e CRM",
  "currentSystemDetails": "",
  "mvpPriorities": ""
}
```

## WhatsApp interno via Baileys

Configuracao minima:

```env
WHATSAPP_NOTIFICATIONS_ENABLED=true
WHATSAPP_BAILEYS_AUTH_DIR=.baileys_auth
WHATSAPP_BAILEYS_GROUP_SUBJECT=Nome do Grupo
WHATSAPP_MESSAGE_PREFIX=Novo lead de Discovery
```

Voce pode configurar o destino de dois jeitos:

- `WHATSAPP_BAILEYS_GROUP_JID`: usa o identificador tecnico do grupo, por exemplo `1203...@g.us`
- `WHATSAPP_BAILEYS_GROUP_SUBJECT`: resolve o grupo pelo nome exibido no WhatsApp

Autenticacao:

- QR code: deixe `WHATSAPP_BAILEYS_USE_PAIRING_CODE=false` e escaneie o QR que aparece no terminal
- Pairing code: use `WHATSAPP_BAILEYS_USE_PAIRING_CODE=true` e informe `WHATSAPP_BAILEYS_PAIRING_PHONE_NUMBER` apenas com numeros e DDI

Observacoes importantes:

- a sessao do WhatsApp fica salva em `.baileys_auth`
- se o WhatsApp ainda nao estiver autenticado, o lead continua sendo salvo no banco e a notificacao fica registrada como `skipped`
- se o e-mail ainda nao estiver configurado, o lead continua sendo salvo no banco e a notificacao por e-mail fica registrada como `skipped`
- o endpoint `GET /health` mostra o estado atual da conexao do WhatsApp e do canal de e-mail
- Baileys e uma integracao nao oficial; use somente para alertas internos nesse MVP

## Pesquisa inteligente de prospeccao com Gemini

Configure `TAVILY_API_KEY` e `GEMINI_API_KEY` somente no ambiente do backend (por exemplo, nos secrets do Render). A busca pública municipal existente continua encontrando empresas; a ação de pesquisa de decisor consulta a web via Tavily e envia trechos e fontes para o Gemini qualificar. O CRM mostra as fontes junto com possíveis nomes e cargos; ao adicionar um decisor, a timeline preserva a evidência e os links. A equipe deve confirmar o vínculo atual e o canal antes do contato. Telefones encontrados são tratados como canais públicos da empresa, não como números pessoais do decisor.

O Gemini deve sugerir nomes e cargos apenas quando encontrar fontes que sustentem a associação com a empresa. As sugestões precisam ser conferidas antes do contato. O Google Search Grounding do Gemini não é usado para formar registros do CRM: seus termos limitam guardar/analisar os resultados ou coletar links para formar uma base. A Tavily documenta que registros derivados de resultados podem ser exportados para CRM, respeitando os direitos e termos dos sites de origem.

A assinatura Gemini Pro de consumidor não inclui automaticamente a chave/cota da Gemini API; chamadas da API seguem os limites e a cobrança próprios do projeto Google AI. Use a modalidade paga da API para produção e não coloque chaves no frontend.

## GCP recomendado para esse MVP

Arquitetura recomendada:

- 1 VM `Compute Engine` sempre ligada para manter a sessao do Baileys viva
- PostgreSQL no proprio servidor para custo mais baixo no inicio, ou Cloud SQL quando quiser mais gestao e resiliencia
- Secrets e variaveis sensiveis fora do codigo

Para esse caso especifico, Cloud Run nao e a melhor opcao para o processo que segura a conexao do WhatsApp, porque o Baileys depende de uma sessao persistente e de um processo ativo. O caminho mais simples e barato agora e:

- backend + Baileys em uma VM GCP
- Postgres na mesma VM no inicio
- depois, quando o mini CRM crescer, migrar o Postgres para Cloud SQL sem mudar a API
