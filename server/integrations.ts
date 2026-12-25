import type { DicomStudy, WorklistItem } from '../shared/types.js';

/**
 * Pontos de integração com o ambiente hospitalar.
 *
 * O que ESTÁ implementado:
 *  - Ingestão de estudos por webhook HTTP autenticado
 *    (POST /api/integrations/studies, header x-api-key).
 *  - Importação de worklist RIS por HTTP autenticado
 *    (POST /api/integrations/worklist, header x-api-key).
 * Um serviço intermediário do hospital (ex.: Orthanc, Mirth Connect,
 * script do TI) pode traduzir DICOM/HL7 para esses endpoints.
 *
 * O que NÃO está implementado (não fingir que está):
 *  - Receptor DICOM C-STORE (SCP) nativo.
 *  - Consulta DICOM MWL (C-FIND) ao RIS.
 *  - Correção de tags DICOM e reenvio C-STORE ao PACS central.
 * Essas peças exigem biblioteca DICOM validada, AE Titles, certificados
 * e testes com o PACS/RIS reais — ver docs/INTEGRACOES.md.
 */
export interface PacsAdapter {
  readonly kind: 'webhook' | 'dicom-cstore';
  readonly configured: boolean;
}

export interface RisAdapter {
  readonly kind: 'http-import' | 'dicom-mwl' | 'hl7';
  readonly configured: boolean;
  fetchWorklist?: () => Promise<WorklistItem[]>;
}

export interface StudyIngestPayload extends Omit<DicomStudy, 'id' | 'status' | 'receivedAt'> {
  receivedAt?: string;
}
