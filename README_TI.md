# Para a equipe de TI

Este documento foi substituído pela documentação atual:

- [README.md](README.md) — arquitetura, como rodar local e em produção
- [docs/INTEGRACOES.md](docs/INTEGRACOES.md) — endpoints PACS/RIS já implementados
  e o que ainda falta para DICOM nativo (C-STORE, MWL, reenvio ao PACS central)
- [SECURITY.md](SECURITY.md) — medidas implementadas e responsabilidades da operação

Resumo: o sistema agora tem backend próprio com banco SQLite, autenticação
no servidor, auditoria e endpoints HTTP autenticados de ingestão de estudos
e importação de worklist. Dados fictícios só aparecem com `DEMO_MODE=true`.
