# Preserve — Receiver Contingency

Painel de contingência DICOM: quando o link com o PACS central cai, os estudos
recebidos ficam retidos numa zona de conferência, são cruzados com a worklist
do RIS e vinculados pelo operador, com auditoria completa de cada ação.

> **Estado honesto do projeto:** interface, backend, autenticação, banco,
> auditoria e endpoints de integração HTTP estão implementados e testados.
> O receptor DICOM nativo (C-STORE), a consulta MWL ao RIS e o reenvio ao
> PACS central **ainda não existem** — ver [docs/INTEGRACOES.md](docs/INTEGRACOES.md).

## Arquitetura

```
src/        Frontend React + Tailwind (build local, sem CDN)
server/     Backend Node (HTTP nativo, sem framework)
shared/     Tipos compartilhados front/back
tests/      Testes automatizados da API (node:test)
docs/       Integrações e operação
```

- **Banco:** SQLite (node:sqlite) com migrations versionadas, arquivo fora do git.
- **Auth:** senha com scrypt + salt, sessão em cookie `httpOnly` + `SameSite=Strict`,
  token CSRF nas mutações, rate limit no login, headers de segurança (CSP etc.).
- **Tempo real:** SSE autenticado (`/api/events`).
- **LGPD:** máscara de dados sensíveis ligada por padrão, auto-logout em
  5 min de inatividade, nenhum dado de paciente no navegador (sem localStorage),
  log de auditoria persistido (login, vínculo, acesso a estudo, privacidade).
- **Demo:** dados fictícios só com `DEMO_MODE=true`. Sem demo, começa vazio.

## Rodar local (desenvolvimento)

Requer Node.js 22+ (recomendado 24).

```bash
npm ci --ignore-scripts
cp .env.example .env   # ajuste; para testar com dados fictícios: DEMO_MODE=true

# terminal 1 — backend em http://127.0.0.1:3000
DEMO_MODE=true npm run dev:server

# terminal 2 — frontend em http://127.0.0.1:5000 (proxy /api → 3000)
npm run dev
```

No primeiro acesso, crie a conta do administrador (DRT + senha de 10+
caracteres). Depois disso o cadastro público fecha: novos usuários são
criados pelo administrador na tela "Sistema e Integrações".

## Rodar em produção

```bash
npm ci --ignore-scripts
npm run build
NODE_ENV=production DEMO_MODE=false \
SERVICE_API_KEY="$(openssl rand -hex 32)" \
DATABASE_PATH=/var/lib/preserve/preserve.db \
npm start
```

Ou com Docker (usuário não-root, volume para o banco, porta só em localhost):

```bash
SERVICE_API_KEY="$(openssl rand -hex 32)" docker compose up -d --build
```

**HTTPS é obrigatório em produção:** coloque um proxy reverso (nginx/Caddy)
na frente, terminando TLS e repassando para `127.0.0.1:3000`, com
`COOKIE_SECURE=true`. Não exponha a porta 3000 direto na rede do hospital.

## Testes e verificação

```bash
npm run typecheck
npm test          # auth, CSRF, rate limit, vínculo, auditoria, ingestão
npm run build
npm audit
```

## Integrações (resumo)

Com `SERVICE_API_KEY` definida, um serviço intermediário do hospital
(ex.: Orthanc, Mirth Connect) pode:

- `POST /api/integrations/studies` — registrar estudo recebido (header `x-api-key`)
- `POST /api/integrations/worklist` — importar itens da worklist RIS

Detalhes, payloads e o que falta para DICOM nativo: [docs/INTEGRACOES.md](docs/INTEGRACOES.md).
Segurança e operação: [SECURITY.md](SECURITY.md).

## Limitações conhecidas

- Sem receptor DICOM C-STORE, sem MWL C-FIND, sem correção de tags/reenvio ao PACS.
- SQLite atende um terminal/servidor local; para vários servidores, migrar para Postgres.
- Backup do arquivo do banco é responsabilidade da operação (ver SECURITY.md).
- `artifacts/mockup-sandbox/` e `attached_assets/` são material antigo de
  prototipação, fora do build; recomenda-se remover numa limpeza separada.
