import React, { useState } from 'react';
import { Lock, User, ArrowRight, ShieldCheck, AlertCircle, FileBadge, Key, Check } from 'lucide-react';
import { Logo } from './Logo';
import { api, ApiError } from '../api';
import type { SessionUser } from '../../shared/types';

interface LoginProps {
  needsSetup: boolean;
  demoMode: boolean;
  onLogin: (user: SessionUser) => void;
}

export const Login: React.FC<LoginProps> = ({ needsSetup, demoMode, onLogin }) => {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [drt, setDrt] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (needsSetup) {
      if (password.length < 10) { setError('A senha deve ter no mínimo 10 caracteres.'); return; }
      if (password !== confirmPassword) { setError('As senhas não coincidem.'); return; }
    }
    setIsLoading(true);
    try {
      const user = needsSetup ? await api.register(drt, password) : await api.login(username, password);
      onLogin(user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro inesperado. Tente novamente.');
    } finally {
      setIsLoading(false);
    }
  };

  const accent = needsSetup ? 'text-emerald-400' : 'text-cyan-400';

  return (
    <div className="min-h-screen bg-[#020617] flex items-center justify-center p-4 relative overflow-hidden select-none">
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.02)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.02)_1px,transparent_1px)] bg-[size:50px_50px]" />
        <div className="absolute top-[-20%] left-[-20%] w-[60%] h-[60%] bg-cyan-900/10 rounded-full blur-[120px] animate-pulse" />
        <div className="absolute bottom-[-20%] right-[-20%] w-[60%] h-[60%] bg-blue-900/10 rounded-full blur-[120px] animate-pulse" />
      </div>

      <div className="w-full max-w-[400px] bg-slate-900/60 backdrop-blur-xl border border-slate-700/50 rounded-2xl shadow-2xl relative ring-1 ring-white/5 flex flex-col overflow-hidden">
        <div className={`h-1 w-full bg-gradient-to-r ${needsSetup ? 'from-emerald-600 via-teal-500 to-cyan-600' : 'from-cyan-600 via-blue-500 to-indigo-600'}`} />
        <div className="p-8 pb-10">
          <div className="flex flex-col items-center mb-8">
            <div className="mb-4"><Logo size={64} /></div>
            <h1 className="text-2xl font-bold text-white tracking-tight text-center">
              Preserve <span className={accent}>Receiver</span>
            </h1>
            <p className="text-slate-400 text-[10px] font-mono uppercase tracking-[0.2em] mt-1 opacity-70">
              Contingency System
            </p>
            {demoMode && (
              <p className="mt-3 text-[10px] font-mono font-bold text-violet-300 bg-violet-500/10 border border-violet-500/30 rounded-lg px-3 py-1.5 uppercase tracking-widest">
                Modo demonstração — dados fictícios
              </p>
            )}
          </div>

          <p className="text-xs text-slate-400 text-center mb-6 leading-relaxed">
            {needsSetup
              ? 'Primeiro acesso: crie a conta do administrador deste terminal. Depois, novos usuários são criados pelo administrador.'
              : 'Acesse com seu usuário e senha.'}
          </p>

          <form onSubmit={handleSubmit} className="space-y-6">
            {error && (
              <div className="bg-red-500/5 border border-red-500/20 rounded-lg p-3 flex items-start gap-3">
                <AlertCircle size={16} className="text-red-400 shrink-0 mt-0.5" />
                <p className="text-xs text-red-300 leading-relaxed font-medium">{error}</p>
              </div>
            )}

            <div className="space-y-4">
              {needsSetup ? (
                <InputGroup label="DRT / Registro" icon={<FileBadge size={16} />} value={drt}
                  onChange={(e) => setDrt(e.target.value.toUpperCase())} placeholder="Ex: 12345/SP" autoFocus />
              ) : (
                <InputGroup label="Usuário" icon={<User size={16} />} value={username}
                  onChange={(e) => setUsername(e.target.value)} placeholder="Seu usuário" autoFocus />
              )}
              <InputGroup label={needsSetup ? 'Nova Senha (mín. 10 caracteres)' : 'Senha'}
                icon={needsSetup ? <Key size={16} /> : <Lock size={16} />} type="password"
                value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
              {needsSetup && (
                <InputGroup label="Confirmar Senha" icon={<Check size={16} />} type="password"
                  value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repita a senha" />
              )}
            </div>

            <button type="submit" disabled={isLoading}
              className={`w-full flex items-center justify-center gap-2 text-white font-bold rounded-lg text-sm px-5 py-3.5 transition-all border border-white/10 ${
                needsSetup
                  ? 'bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500'
                  : 'bg-gradient-to-br from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500'
              } ${isLoading ? 'opacity-70 cursor-not-allowed' : 'active:scale-[0.98]'}`}>
              {isLoading
                ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                : <ArrowRight size={16} />}
              <span className="tracking-wide text-xs uppercase">
                {needsSetup ? 'Criar Administrador' : 'Entrar no Sistema'}
              </span>
            </button>
          </form>

          <p className="text-[10px] text-slate-500 text-center leading-relaxed mt-4 bg-slate-950/40 p-2.5 rounded-lg border border-slate-800/50">
            Este sistema processa dados pessoais sensíveis em conformidade com a{' '}
            <strong>LGPD (Lei nº 13.709/18)</strong>. O acesso é restrito, autenticado no
            servidor e sujeito a auditoria.
          </p>

          <div className="mt-6 pt-6 border-t border-slate-800/60 flex items-center justify-center gap-2 text-slate-500">
            <ShieldCheck size={12} className={accent} />
            <span className="font-mono text-[9px] uppercase tracking-wider opacity-80">
              Sessão segura · Auditoria ativa
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

interface InputGroupProps {
  label: string; icon: React.ReactNode; value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  type?: string; placeholder?: string; autoFocus?: boolean;
}

const InputGroup: React.FC<InputGroupProps> = ({ label, icon, value, onChange, type = 'text', placeholder, autoFocus }) => (
  <div className="space-y-1.5 group">
    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider ml-1">{label}</label>
    <div className="relative">
      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-500">
        {icon}
      </div>
      <input type={type} value={value} onChange={onChange} required autoFocus={autoFocus}
        autoComplete={type === 'password' ? 'current-password' : 'username'}
        className="w-full bg-slate-950/50 border border-slate-700 text-slate-200 text-sm rounded-lg block pl-10 p-3 placeholder-slate-600 shadow-inner outline-none focus:ring-2 focus:border-cyan-500/50 focus:ring-cyan-500/20 focus:bg-slate-900/80"
        placeholder={placeholder} />
    </div>
  </div>
);
