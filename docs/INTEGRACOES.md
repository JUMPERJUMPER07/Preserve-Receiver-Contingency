# Integrações PACS/RIS — o que existe e o que falta

## O que existe hoje (implementado e testado)

Um serviço intermediário na rede do hospital envia dados por HTTP
autenticado. Exemplos de intermediário: Orthanc (com script Lua/Python),
Mirth Connect, ou um serviço próprio do TI que já fale DICOM/HL7.

Pré-requisito: `SERVICE_API_KEY` definida no servidor. Toda chamada de
integração usa o header `x-api-key: <chave>`.

### Registrar estudo recebido (equivale ao "chegou exame do equipamento")

```http
POST /api/integrations/studies
x-api-key: <SERVICE_API_KEY>
Content-Type: application/json

{
  "patientName": "Silva, Maria",
  "patientId": "P-10023",
  "birthDate": "15/03/1975",
  "modality": "CT",
  "studyDate": "2026-05-20",
  "accessionNumber": "ACC-2026-001",
  "description": "CT Torax S/C",
  "studyInstanceUID": "1.2.840.113619.2.55.3.4001"
}
```

Idempotente por `studyInstanceUID`: reenvio retorna `200 { duplicate: true }`.

### Importar worklist do RIS

```http
POST /api/integrations/worklist
x-api-key: <SERVICE_API_KEY>
Content-Type: application/json

{ "items": [{
  "externalId": "ris-12345",
  "patientName": "Silva, Maria",
  "patientId": "P-10023",
  "birthDate": "15/03/1975",
  "modality": "CT",
  "scheduledTime": "2026-05-20 08:00",
  "accessionNumber": "ACC-2026-001",
  "procedure": "CT Torax S/C",
  "status": "arrived"
}] }
```

Até 500 itens por chamada; upsert por `externalId` (itens já vinculados
não são sobrescritos).

### Tempo real para a interface

`GET /api/events` (SSE autenticado por cookie) emite `study.created`,
`worklist.updated` e `link.created`. A interface já consome isso.

## O que NÃO existe ainda (trabalho para o TI/engenharia)

| Peça | Estado | O que envolve |
|---|---|---|
| Receptor DICOM C-STORE (SCP) | ❌ não implementado | Biblioteca DICOM validada (ex.: dcmjs-dimse, Orthanc como gateway), AE Title/porta, TLS DICOM, testes com cada modalidade |
| Consulta MWL ao RIS (C-FIND) | ❌ não implementado | Idem + mapeamento dos campos do RIS do hospital |
| Correção de tags + reenvio ao PACS central | ❌ não implementado | Reescrever PatientID/AccessionNumber no DICOM e C-STORE de saída, com confirmação e fila de retry |
| HL7 (ORM/ORU) | ❌ não implementado | Parser HL7 ou Mirth traduzindo para o endpoint HTTP acima |
| Visualizador de imagens | ⚠️ apenas metadados | Renderização DICOM real (cornerstone3D) + WADO-RS no PACS |

A interface de adaptadores está em `server/integrations.ts` para guiar
essa evolução sem quebrar a API atual.

## Fluxo alvo com o hospital

```
Equipamento ──C-STORE──▶ Gateway DICOM (Orthanc/Mirth) ──HTTP+x-api-key──▶ Preserve
RIS ──MWL/HL7──▶ Gateway ──HTTP+x-api-key──▶ Preserve (worklist)
Operador vincula no Preserve ──▶ (futuro) gateway corrige tags e envia ao PACS central
```
