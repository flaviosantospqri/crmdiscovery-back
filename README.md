# Discovery Service Backend

API para receber leads da landing page, persistir em PostgreSQL e disparar notificacoes para um grupo interno de WhatsApp.

## Stack

- Node.js + TypeScript
- Express
- PostgreSQL
- Baileys para alertas internos no WhatsApp

## Endpoints

- `GET /health`
- `POST /api/leads`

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
- o endpoint `GET /health` mostra o estado atual da conexao do WhatsApp
- Baileys e uma integracao nao oficial; use somente para alertas internos nesse MVP

## GCP recomendado para esse MVP

Arquitetura recomendada:

- 1 VM `Compute Engine` sempre ligada para manter a sessao do Baileys viva
- PostgreSQL no proprio servidor para custo mais baixo no inicio, ou Cloud SQL quando quiser mais gestao e resiliencia
- Secrets e variaveis sensiveis fora do codigo

Para esse caso especifico, Cloud Run nao e a melhor opcao para o processo que segura a conexao do WhatsApp, porque o Baileys depende de uma sessao persistente e de um processo ativo. O caminho mais simples e barato agora e:

- backend + Baileys em uma VM GCP
- Postgres na mesma VM no inicio
- depois, quando o mini CRM crescer, migrar o Postgres para Cloud SQL sem mudar a API
