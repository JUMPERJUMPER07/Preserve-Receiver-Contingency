import { randomUUID } from 'node:crypto';
import type { Db } from './db.js';

/**
 * Dados FICTÍCIOS de demonstração. Só são inseridos com DEMO_MODE=true
 * e apenas quando as tabelas estão vazias. Nunca usar em produção.
 */
export function seedDemoData(db: Db): boolean {
  const counts = db.counts();
  if (counts.studies > 0 || counts.worklist > 0) return false;
  const today = new Date().toISOString().slice(0, 10);
  const people = [
    ['DEMO, Maria', 'DEMO-1001', '15/03/1975', 'CT', 'CT Torax S/C', 'DEMO-ACC-001'],
    ['DEMO, Carlos', 'DEMO-1002', '22/11/1982', 'MR', 'RM Cranio', 'DEMO-ACC-002'],
    ['DEMO, Ana', 'DEMO-1003', '10/05/1990', 'US', 'US Abdomen Total', 'DEMO-ACC-003'],
    ['DEMO, Roberto', 'DEMO-1004', '05/09/1968', 'XR', 'RX Torax PA/P', 'DEMO-ACC-004'],
  ] as const;
  people.forEach(([name, pid, birth, modality, procedure, accession], i) => {
    db.insertStudy({
      id: randomUUID(), patientName: name, patientId: pid, birthDate: birth, modality,
      studyDate: today, accessionNumber: accession, description: procedure,
      studyInstanceUID: `1.2.826.0.1.3680043.9.7433.demo.${i + 1}`,
      receivedAt: new Date().toLocaleTimeString('pt-BR'), status: 'received', source: 'demo',
    });
    db.upsertWorklist({
      id: randomUUID(), externalId: `demo-${i + 1}`, patientName: name, patientId: pid,
      birthDate: birth, modality, scheduledTime: `${today} 0${8 + i}:00`,
      accessionNumber: accession, procedure, status: 'arrived', source: 'demo',
    });
  });
  db.audit('system', 'demo.seed', 'Dados fictícios de demonstração inseridos (DEMO_MODE=true).');
  return true;
}
