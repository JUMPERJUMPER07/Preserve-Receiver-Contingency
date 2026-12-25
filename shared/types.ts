export interface DicomStudy {
  id: string;
  patientName: string;
  patientId: string;
  birthDate: string;
  modality: string;
  studyDate: string;
  accessionNumber: string;
  description: string;
  studyInstanceUID: string;
  receivedAt: string;
  status: 'received' | 'processing' | 'archived';
  linkedWorklistId?: string | null;
  source?: string;
}

export interface WorklistItem {
  id: string;
  patientName: string;
  patientId: string;
  birthDate: string;
  modality: string;
  scheduledTime: string;
  accessionNumber: string;
  procedure: string;
  status: 'scheduled' | 'arrived' | 'in-progress' | 'completed';
  studyInstanceUID?: string | null;
  source?: string;
}

export enum ConnectionStatus {
  DISCONNECTED = 'disconnected',
  CONNECTING = 'connecting',
  CONNECTED = 'connected',
  ERROR = 'error',
}

export type NetworkState = 'online' | 'offline' | 'degraded';
export type UserRole = 'admin' | 'tech';

export interface SessionUser {
  id: string;
  username: string;
  drt: string;
  role: UserRole;
}

export interface AuditEntry {
  id: string;
  createdAt: string;
  actor: string;
  action: string;
  details: string;
}

export interface SystemStatus {
  demoMode: boolean;
  integrations: {
    pacsWebhook: 'configured' | 'not_configured';
    risImport: 'configured' | 'not_configured';
    dicomCStore: 'not_implemented';
  };
  counts: { studies: number; worklist: number; pendingStudies: number };
}
