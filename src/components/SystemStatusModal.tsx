import React, { useEffect, useState } from 'react';
import { X, ShieldCheck, AlertTriangle, UserPlus } from 'lucide-react';
import { api, ApiError } from '../api';
import type { SessionUser, SystemStatus } from '../../shared/types';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  currentUser: SessionUser;
  onToast: (message: string, type: 'success' | 'error' | 'info') => void;
}

export const SystemStatusModal: React.FC<Props> = ({ isOpen, onClose, currentUser, onToast }) => {
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [users, setUsers] = useState<SessionUser[]>([]);
  const [drt, setDrt] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'admin' | 'tech'>('tech');

  useEffect(() => {
    if (!isOpen) return;
    api.systemStatus().then(setStatus).catch(() => setStatus(null));
    if (currentUser.role === 'admin') {
      api.users().then((d) => setUsers(d.users)).catch(() => setUsers([]));
    }
  }, [isOpen, currentUser.role]);

  if (!isOpen) return null;

  const createUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const { user } = await api.createUser({ drt, password, role });
      setUsers((prev) => [...prev, user]);
      setDrt(''); setPassword('');
      onToast(`Usuário ${user.username} criado.`, 'success');
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Erro ao criar usuário.', 'error');
    }
  };

  const row = (label: string, value: string, ok: boolean) => (
    <div className="flex items-center justify-between py-2 border-b border-white/5">
      <span className="text-xs text-slate-400">{label}</span>
      <span className={`text-[11px] font-mono font-bold ${ok ? 'text-emerald-400' : 'text-amber-400'}`}>
        {value}
      </span>
    </div>
  );

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="w-full max-w-lg max-h-[88vh] overflow-y-auto bg-slate-900 border border-slate-700/60 rounded-2xl shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div className="flex items-center gap-2">
            <ShieldCheck size={16} className="text-cyan-400" />
            <h2 className="text-sm font-bold text-white">Sistema e Integrações</h2>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-500 hover:text-slate-300 hover:bg-slate-800">
            <X size={16} />
          </button>
        </div>

        <div className="px-5 py-4">
          {status ? (
            <>
              {row('Modo', status.demoMode ? 'DEMONSTRAÇÃO (dados fictícios)' : 'PRODUÇÃO', !status.demoMode)}
              {row('Ingestão PACS (webhook)', status.integrations.pacsWebhook === 'configured' ? 'CONFIGURADA' : 'NÃO CONFIGURADA', status.integrations.pacsWebhook === 'configured')}
              {row('Importação RIS (HTTP)', status.integrations.risImport === 'configured' ? 'CONFIGURADA' : 'NÃO CONFIGURADA', status.integrations.risImport === 'configured')}
              {row('Receptor DICOM C-STORE', 'NÃO IMPLEMENTADO', false)}
              {row('Estudos / pendentes', `${status.counts.studies} / ${status.counts.pendingStudies}`, true)}
              {row('Itens de worklist', String(status.counts.worklist), true)}
            </>
          ) : (
            <p className="text-xs text-slate-500">Carregando status…</p>
          )}

          <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 flex gap-2">
            <AlertTriangle size={14} className="text-amber-400 shrink-0 mt-0.5" />
            <p className="text-[11px] text-amber-200/80 leading-relaxed">
              A integração DICOM nativa (C-STORE/MWL) ainda não existe: um serviço do hospital
              (ex.: Orthanc/Mirth) deve enviar estudos e worklist aos endpoints autenticados.
              Ver <span className="font-mono">docs/INTEGRACOES.md</span>.
            </p>
          </div>

          {currentUser.role === 'admin' && (
            <div className="mt-6">
              <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider mb-2">Usuários</h3>
              <div className="space-y-1 mb-4">
                {users.map((u) => (
                  <div key={u.id} className="flex justify-between text-xs bg-slate-950/50 border border-white/5 rounded-lg px-3 py-2">
                    <span className="text-slate-200 font-mono">{u.username}</span>
                    <span className="text-slate-500">DRT {u.drt} · {u.role === 'admin' ? 'Administrador' : 'Técnico'}</span>
                  </div>
                ))}
              </div>
              <form onSubmit={createUser} className="space-y-2">
                <div className="flex gap-2">
                  <input value={drt} onChange={(e) => setDrt(e.target.value.toUpperCase())} required
                    placeholder="DRT (ex: 12345/SP)"
                    className="flex-1 bg-slate-950/50 border border-slate-700 text-slate-200 text-sm rounded-lg p-2.5 outline-none focus:border-cyan-500/50" />
                  <select value={role} onChange={(e) => setRole(e.target.value as 'admin' | 'tech')}
                    className="bg-slate-950/50 border border-slate-700 text-slate-200 text-sm rounded-lg p-2.5 outline-none">
                    <option value="tech">Técnico</option>
                    <option value="admin">Administrador</option>
                  </select>
                </div>
                <input value={password} onChange={(e) => setPassword(e.target.value)} required
                  type="password" placeholder="Senha inicial (mín. 10 caracteres)" autoComplete="new-password"
                  className="w-full bg-slate-950/50 border border-slate-700 text-slate-200 text-sm rounded-lg p-2.5 outline-none focus:border-cyan-500/50" />
                <button type="submit"
                  className="w-full flex items-center justify-center gap-2 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold rounded-lg text-sm px-4 py-2.5">
                  <UserPlus size={15} /> Criar usuário
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
