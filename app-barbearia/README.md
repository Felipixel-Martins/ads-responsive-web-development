## Preview do Projeto

![Gestão Barbearia](assets/images/preview-barbearia.png)
# Coleta Seletiva Comunitária

# Sistema de Gestão para Barbearia

Aplicação web full-stack (React + TypeScript + Express + Firebase Firestore / Authentication + PWA) desenvolvida para centralizar a operação diária de uma barbearia: página pública para solicitação de agendamentos sem conta e painel administrativo privado para o barbeiro.

## Arquitetura Implementada

- **Frontend (`src/client/`)**: React 19, TypeScript, Tailwind CSS v4, Lucide Icons, PWA (`vite-plugin-pwa`).
- **Backend (`server.ts` e `src/server/`)**: Express + TypeScript com validação Zod, transações atômicas via `firebase-admin` (proteção contra conflitos simultâneos de horário e baixa atômica de estoque), tokens criptográficos com hash SHA-256 para cancelamento individual e fila persistente de notificações WhatsApp.
- **Banco de Dados e Segurança**: Cloud Firestore (com `firebase-blueprint.json` e regras Zero-Trust em `firestore.rules`) e Firebase Authentication (Google Sign-In para o administrador).
- **Fuso Horário e Moeda**: `America/Sao_Paulo` e valores financeiros armazenados integralmente em **centavos inteiros (BRL)** para evitar erros de ponto flutuante.

> **Nota sobre compatibilidade de infraestrutura**: Neste ambiente Google AI Studio, o provisionamento relacional gerenciado não estava habilitado no projeto (`NO_VALID_PROJECT`), portanto a persistência foi implementada com Firebase Firestore + backend transacional Node.js/Express mantendo integralidade transacional, isolamento de PII e controle de concorrência no servidor.

## Variáveis de Ambiente

Consulte `.env.example`:
- `ADMIN_EMAILS`: Lista separada por vírgula dos e-mails autorizados no painel administrativo (padrão inclui o e-mail do proprietário do workspace).
- `WHATSAPP_ACCESS_TOKEN` e `WHATSAPP_PHONE_NUMBER_ID`: Credenciais oficiais da WhatsApp Business Cloud API (Meta). Enquanto não configuradas, o módulo opera explicitamente em **Modo de Teste**.
- `WHATSAPP_BARBER_PHONE`: Telefone padrão do barbeiro para alertas operacionais.

## Scripts Principais

- `npm run dev`: Inicia o servidor full-stack Express + Vite na porta `3000`.
- `npm run build`: Gera o bundle de produção do frontend em `dist/`.
- `npm run start`: Inicia o servidor em produção (`node server.ts`).
- `npm run lint`: Executa verificação de tipos TypeScript (`tsc --noEmit`).
- `npm run test`: Executa os testes automatizados com Vitest.
- `npm run lint:rules`: Executa auditoria ESLint nas regras do Firestore (`firestore.rules`).

## Limitações e Configurações Pendentes

Por decisão do escopo inicial, algumas regras comerciais permanecem configuráveis no painel administrativo sem valores definitivos inventados:
1. Nome comercial definitivo, telefone público e endereço da barbearia.
2. Expediente semanal, tabela de preços e durações definitivas dos serviços (há um botão opcional *"Aplicar modelo inicial sugerido"* no painel para agilizar o início).
3. Prazo de expiração das solicitações pendentes e prazo mínimo de antecedência para cancelamento automático pelo cliente.
4. Credenciais oficiais da WhatsApp Business Cloud API (enquanto pendentes, as notificações são registradas na fila persistente em **Modo de Teste**).
