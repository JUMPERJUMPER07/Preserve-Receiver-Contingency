# Segurança — Preserve Receiver Contingency

Este sistema trata dados pessoais sensíveis de saúde (LGPD, Lei 13.709/18).
As medidas abaixo estão implementadas; as pendências são responsabilidade
compartilhada com o TI do hospital antes de qualquer uso real.

## Implementado

- Senhas com **scrypt + salt** individual; nenhuma senha padrão ou no código.
- Sessão em cookie `httpOnly`, `SameSite=Strict`, `Secure` em produção,
  expiração configurável, token de sessão guardado só como hash no banco.
- **CSRF**: token por sessão exigido em toda mutação + checagem de Origin.
- **Rate limit** no login (5 tentativas/15 min por IP+usuário) e na ingestão.
- Headers: CSP restritiva, `X-Content-Type-Options`, `frame-ancestors 'none'`,
  `Referrer-Policy: no-referrer`, `Permissions-Policy`, COOP/CORP.
- Validação de entrada em todas as rotas, limite de corpo (256 KB),
  erros genéricos sem vazar detalhes internos, queries parametrizadas.
- Cadastro público só para o primeiro administrador; depois, só admin cria usuários.
- Integrações protegidas por `SERVICE_API_KEY` (comparação em tempo constante).
  Sem a chave, os endpoints de integração respondem 503.
- Nenhum dado de paciente em `localStorage`; máscara LGPD ligada por padrão;
  auto-logout por inatividade; auditoria persistida de login, vínculo,
  acesso a estudo, troca de privacidade, ingestão e importação.
- Frontend sem CDN: Tailwind e fontes locais/sistema, nada carregado de terceiros.
- Docker como usuário não-root, filesystem somente leitura, sem capabilities.

## Responsabilidade da operação (hospital/TI)

1. **HTTPS**: proxy reverso com certificado válido na frente; nunca HTTP puro
   na rede. `COOKIE_SECURE=true`.
2. **Rede**: servidor em VLAN restrita, firewall liberando só o necessário;
   a porta da aplicação só em localhost atrás do proxy.
3. **Segredos**: `SERVICE_API_KEY` longa e aleatória, guardada em cofre de
   segredos; rotação periódica e ao trocar o serviço intermediário.
4. **Backup**: cópia periódica e testada do arquivo SQLite (volume `/data`
   no Docker), com retenção conforme política do hospital.
5. **Contas**: senhas individuais por operador (nunca compartilhadas),
   desligamento imediato de quem sai da equipe, revisão do log de auditoria.
6. **Atualizações**: aplicar updates de dependência (Dependabot/CI) e do SO.
7. **LGPD**: base legal, registro de tratamento, DPO e plano de resposta a
   incidentes são do controlador (hospital). Este software não substitui isso.

## Reportar vulnerabilidade

Não abra issue pública com detalhes exploráveis. Contate o mantenedor do
repositório de forma privada, descrevendo impacto e passos de reprodução
sem dados reais de pacientes.
