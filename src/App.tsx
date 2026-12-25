import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StudyDetails } from './components/StudyDetails';
import { SystemStatusModal } from './components/SystemStatusModal';
import { Login } from './components/Login';
import { ToastContainer, type ToastMessage } from './components/Toast';
import { StagingZoneLayout } from './components/StagingZoneLayout';
import { api, ApiError } from './api';
import {
  ConnectionStatus, type AuditEntry, type DicomStudy,
  type SessionUser, type WorklistItem,
} from '../shared/types';

const INACTIVITY_LIMIT_MS = 5 * 60 * 1000;

const App: React.FC = () => {
  const [booting, setBooting] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [sessionStart, setSessionStart] = useState(0);
  const [studies, setStudies] = useState<DicomStudy[]>([]);
  const [worklist, setWorklist] = useState<WorklistItem[]>([]);
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [connectionStatus, setConnectionStatus] = useState(ConnectionStatus.DISCONNECTED);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [selectedStudy, setSelectedStudy] = useState<DicomStudy | null>(null);
  const [selectedWorklist, setSelectedWorklist] = useState<WorklistItem | null>(null);
  const [previewStudy, setPreviewStudy] = useState<DicomStudy | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [privacyMode, setPrivacyMode] = useState(true);
  const eventsRef = useRef<EventSource | null>(null);

  const addToast = useCallback((message: string, type: 'success' | 'error' | 'info') => {
    setToasts((prev) => [...prev, { id: crypto.randomUUID(), message, type }]);
  }, []);
  const removeToast = (id: string) => setToasts((prev) => prev.filter((t) => t.id !== id));

  const loadData = useCallback(async () => {
    setDataLoading(true);
    try {
      const [s, w, a] = await Promise.all([api.studies(), api.worklist(), api.audit()]);
      setStudies(s.studies);
      setWorklist(w.worklist);
      setAuditEntries(a.entries);
      setBackendError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUser(null);
      } else {
        setBackendError(err instanceof ApiError ? err.message : 'Erro ao carregar dados do servidor.');
      }
    } finally {
      setDataLoading(false);
    }
  }, []);

  // Boot: descobre se precisa de primeiro cadastro e se já há sessão.
  useEffect(() => {
    (async () => {
      try {
        const boot = await api.bootstrap();
        setNeedsSetup(boot.needsSetup);
        setDemoMode(boot.demoMode);
        if (!boot.needsSetup) {
          try {
            const me = await api.me();
            setUser(me);
            setSessionStart(Date.now());
          } catch { /* sem sessão: mostra login */ }
        }
      } catch {
        setBackendError('Sem conexão com o servidor. Verifique se o backend está no ar.');
      } finally {
        setBooting(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (!user) return;
    void loadData();
    const events = new EventSource('/api/events');
    eventsRef.current = events;
    setConnectionStatus(ConnectionStatus.CONNECTING);
    events.addEventListener('connected', () => setConnectionStatus(ConnectionStatus.CONNECTED));
    const refresh = () => { void loadData(); };
    events.addEventListener('study.created', () => {
      addToast('Novo estudo recebido.', 'info');
      refresh();
    });
    events.addEventListener('worklist.updated', refresh);
    events.addEventListener('link.created', refresh);
    events.onerror = () => setConnectionStatus(ConnectionStatus.ERROR);
    return () => {
      events.close();
      eventsRef.current = null;
      setConnectionStatus(ConnectionStatus.DISCONNECTED);
    };
  }, [user, loadData, addToast]);

  const handleLogout = useCallback(async (reason?: string) => {
    eventsRef.current?.close();
    await api.logout().catch(() => undefined);
    setUser(null);
    setSessionStart(0);
    setStudies([]);
    setWorklist([]);
    setAuditEntries([]);
    setSelectedStudy(null);
    setSelectedWorklist(null);
    setPreviewStudy(null);
    setPrivacyMode(true);
    if (reason) addToast(reason, 'error');
  }, [addToast]);

  // Auto-logout por inatividade (LGPD).
  useEffect(() => {
    if (!user) return;
    let timeoutId: number;
    const reset = () => {
      window.clearTimeout(timeoutId);
      timeoutId = window.setTimeout(() => {
        void handleLogout('Sessão encerrada por inatividade (segurança LGPD).');
      }, INACTIVITY_LIMIT_MS);
    };
    const events = ['mousedown', 'mousemove', 'keypress', 'scroll', 'touchstart'];
    events.forEach((e) => window.addEventListener(e, reset));
    reset();
    return () => {
      window.clearTimeout(timeoutId);
      events.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [user, handleLogout]);

  const handleLogin = (loggedUser: SessionUser) => {
    setUser(loggedUser);
    setNeedsSetup(false);
    setSessionStart(Date.now());
    setPrivacyMode(true);
    addToast('Login realizado com sucesso.', 'success');
  };

  const handleConfirmLink = async (study: DicomStudy, item: WorklistItem) => {
    const mismatch =
      study.modality !== item.modality ||
      study.patientId !== item.patientId ||
      (study.birthDate !== '' && item.birthDate !== '' && study.birthDate !== item.birthDate);
    try {
      await api.link(study.id, item.id, mismatch);
      addToast('Vínculo confirmado e registrado na auditoria.', 'success');
      setSelectedStudy(null);
      setSelectedWorklist(null);
      await loadData();
    } catch (err) {
      addToast(err instanceof ApiError ? err.message : 'Erro ao vincular.', 'error');
    }
  };

  const handleOpenDetails = (study: DicomStudy) => {
    setPreviewStudy(study);
    void api.auditStudyView(study.id).catch(() => undefined);
  };

  if (booting) {
    return (
      <div className="h-screen bg-[#020617] flex items-center justify-center">
        <div className="text-center">
          <div className="w-10 h-10 border-2 border-cyan-500/30 border-t-cyan-400 rounded-full animate-spin mx-auto mb-4" />
          <p className="text-slate-400 text-sm font-mono">Conectando ao servidor…</p>
          {backendError && <p className="text-red-400 text-xs mt-2">{backendError}</p>}
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div>
        <ToastContainer toasts={toasts} removeToast={removeToast} />
        {backendError && (
          <div className="fixed top-0 inset-x-0 z-[80] bg-red-500/15 border-b border-red-500/40 px-4 py-2 text-center text-xs font-mono text-red-300">
            {backendError}
          </div>
        )}
        <Login needsSetup={needsSetup} demoMode={demoMode} onLogin={handleLogin} />
      </div>
    );
  }

  const connected = connectionStatus === ConnectionStatus.CONNECTED;

  return (
    <div className="h-screen overflow-hidden">
      <ToastContainer toasts={toasts} removeToast={removeToast} />
      <StagingZoneLayout
        studies={studies}
        worklist={worklist}
        selectedStudy={selectedStudy}
        selectedWorklist={selectedWorklist}
        onSelectStudy={(study) => {
          setSelectedStudy(study);
          if (!study) setSelectedWorklist(null);
        }}
        onSelectWorklist={setSelectedWorklist}
        onConfirmLink={(s, w) => { void handleConfirmLink(s, w); }}
        onDetails={handleOpenDetails}
        connectionStatus={connectionStatus}
        networkStatus={{
          pacs: connected ? 'online' : 'offline',
          ris: connected ? 'online' : 'offline',
        }}
        userDrt={user.drt}
        sessionStart={sessionStart}
        onOpenSettings={() => setShowSettings(true)}
        onLogout={() => { void handleLogout(); }}
        onRefresh={() => { void loadData(); addToast('Dados atualizados do servidor.', 'info'); }}
        privacyMode={privacyMode}
        onTogglePrivacy={() => {
          setPrivacyMode((prev) => {
            const next = !prev;
            void api.auditPrivacy(next).catch(() => undefined);
            return next;
          });
        }}
        demoMode={demoMode}
        dataLoading={dataLoading}
        backendError={backendError}
        auditEntries={auditEntries.map((e) => ({
          id: e.id,
          time: new Date(e.createdAt).toLocaleTimeString('pt-BR'),
          text: `${e.actor} · ${e.action}`,
        }))}
      />

      <SystemStatusModal
        isOpen={showSettings}
        onClose={() => setShowSettings(false)}
        currentUser={user}
        onToast={addToast}
      />

      {previewStudy && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-2xl h-[80vh] md:h-auto md:max-h-[85vh]">
            <StudyDetails study={previewStudy} privacyMode={privacyMode} onClose={() => setPreviewStudy(null)} />
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
