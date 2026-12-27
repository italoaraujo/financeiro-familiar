'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import AppShell from '../../components/layout/AppShell';
import { McpFamilyOption, McpTokensSection } from '../../components/account/McpTokensSection';
import { OAuthConnectionsSection } from '../../components/account/OAuthConnectionsSection';
import { Modal } from '../../components/ui/Modal';
import { useAuth } from '../../context/AuthContext';
import { apiRequest } from '../../lib/api';
import { evaluatePasswordRules } from '../../lib/password-rules';
import { formatDateTime, getLocalDateInputValue } from '../../lib/formatters';
import {
  ShieldCheck,
  User,
  Lock,
  Download,
  History,
  Trash2,
  AlertTriangle,
  Check,
  X,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';

interface AuditLogItem {
  id: string;
  action: string;
  method: string;
  endpoint: string;
  entityName?: string | null;
  statusCode?: number | null;
  ipAddress?: string | null;
  createdAt: string;
}

export default function AccountPrivacyPage() {
  const { user, updateUserProfile, logout } = useAuth();

  // Perfil
  const [name, setName] = useState(user?.name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [emailPassword, setEmailPassword] = useState('');
  const [privacyAcceptedAt, setPrivacyAcceptedAt] = useState<string | null>(
    user?.privacyAcceptedAt || null,
  );
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Senha
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Portabilidade & Auditoria
  const [exporting, setExporting] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [auditPage, setAuditPage] = useState(1);
  const [auditTotalPages, setAuditTotalPages] = useState(1);
  const [auditLoading, setAuditLoading] = useState(false);

  // Encerramento de conta
  const [userFamilies, setUserFamilies] = useState<McpFamilyOption[]>([]);
  const [blockingFamilies, setBlockingFamilies] = useState<Array<{ id: string; name: string }>>([]);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const isEmailChanged =
    Boolean(user?.email) && email.trim().toLowerCase() !== (user?.email || '').trim().toLowerCase();

  const passwordEvaluation = evaluatePasswordRules(newPassword, {
    email: user?.email,
    name: user?.name,
  });

  const loadAuditLogs = useCallback(async (page: number) => {
    setAuditLoading(true);
    try {
      const res = await apiRequest<{ data: AuditLogItem[]; meta: { totalPages: number } }>(
        '/audit-logs',
        { params: { page, limit: 10 } },
      );
      setAuditLogs(res?.data || []);
      setAuditTotalPages(res?.meta?.totalPages || 1);
    } catch (_) {
      setAuditLogs([]);
    } finally {
      setAuditLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;

    apiRequest<any>('/users/me')
      .then((profile) => {
        if (!active || !profile) return;
        setName(profile.name || '');
        setEmail(profile.email || '');
        setPrivacyAcceptedAt(profile.privacyAcceptedAt || null);
      })
      .catch(() => {});

    apiRequest<any[]>('/families')
      .then((fams) => {
        if (!active || !Array.isArray(fams)) return;
        const mappedFamilies = fams
          .filter((m) => m.family?.id && m.family?.name)
          .map((m) => ({ id: m.family.id, name: m.family.name }));
        setUserFamilies(mappedFamilies);
        const blockers = fams
          .filter(
            (m) =>
              m.role === 'OWNER' &&
              Array.isArray(m.family?.members) &&
              m.family.members.length > 1,
          )
          .map((m) => ({ id: m.family.id, name: m.family.name }));
        setBlockingFamilies(blockers);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    loadAuditLogs(auditPage);
  }, [auditPage, loadAuditLogs]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileFeedback(null);
    setProfileSaving(true);

    try {
      const payload: Record<string, any> = {
        name: name.trim(),
      };
      if (isEmailChanged) {
        payload.email = email.trim();
        payload.currentPassword = emailPassword;
      }

      const updated = await apiRequest<any>('/users/me', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });

      updateUserProfile({
        name: updated.name,
        email: updated.email,
        avatarUrl: updated.avatarUrl,
      });
      setEmailPassword('');
      setProfileFeedback({ type: 'ok', text: 'Dados cadastrais atualizados com sucesso.' });
    } catch (err: any) {
      setProfileFeedback({ type: 'err', text: err.message || 'Erro ao atualizar perfil.' });
    } finally {
      setProfileSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordFeedback(null);

    if (!passwordEvaluation.isValid) {
      setPasswordFeedback({
        type: 'err',
        text: passwordEvaluation.firstError || 'A nova senha não atende aos critérios de segurança.',
      });
      return;
    }

    if (newPassword !== confirmNewPassword) {
      setPasswordFeedback({ type: 'err', text: 'As novas senhas não coincidem.' });
      return;
    }

    setPasswordSaving(true);
    try {
      await apiRequest('/users/me/password', {
        method: 'PATCH',
        body: JSON.stringify({ currentPassword, newPassword }),
      });

      setPasswordFeedback({
        type: 'ok',
        text: 'Senha alterada com sucesso. Você será desconectado para fazer login novamente.',
      });
      setTimeout(() => {
        logout();
      }, 1200);
    } catch (err: any) {
      setPasswordFeedback({ type: 'err', text: err.message || 'Erro ao alterar senha.' });
      setPasswordSaving(false);
    }
  };

  const handleExportData = async () => {
    setExporting(true);
    try {
      const data = await apiRequest<any>('/users/me/export');
      const jsonStr = JSON.stringify(data, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const dateTag = getLocalDateInputValue();
      link.href = url;
      link.download = `meus-dados-lgpd-${dateTag}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      alert(err.message || 'Erro ao exportar dados.');
    } finally {
      setExporting(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleteError('');
    setDeleting(true);

    try {
      await apiRequest('/users/me', {
        method: 'DELETE',
        body: JSON.stringify({
          password: deletePassword,
          confirmationText: deleteConfirmText.trim(),
        }),
      });
      await logout();
    } catch (err: any) {
      setDeleteError(err.message || 'Não foi possível encerrar a conta.');
      setDeleting(false);
    }
  };

  return (
    <AppShell>
      <div className="space-y-6 sm:space-y-8 max-w-5xl mx-auto">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight flex items-center gap-2.5">
              <ShieldCheck className="h-6 w-6 text-emerald-400 shrink-0" />
              <span>Minha Conta &amp; Privacidade (LGPD)</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              Gerencie seus dados cadastrais, senha, portabilidade, atividades e encerramento de conta
            </p>
          </div>

          <Link
            href="/privacy"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold px-4 py-2 rounded-xl text-xs sm:text-sm border border-slate-700 transition-colors shrink-0"
          >
            <span>Política de Privacidade</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        </div>

        {/* Grid: Dados Cadastrais & Senha */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Dados Cadastrais */}
          <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl space-y-4">
            <div className="flex items-center gap-2.5">
              <User className="h-5 w-5 text-emerald-400 shrink-0" />
              <div>
                <h2 className="text-base font-bold text-white">Meus Dados Cadastrais</h2>
                <p className="text-xs text-slate-400">Retificação de nome e e-mail (Art. 18, III)</p>
              </div>
            </div>

            {profileFeedback && (
              <div
                className={`p-3 rounded-xl text-xs border ${
                  profileFeedback.type === 'ok'
                    ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/20 text-rose-300'
                }`}
              >
                {profileFeedback.text}
              </div>
            )}

            <form onSubmit={handleSaveProfile} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  Nome Completo
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2 text-xs sm:text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  E-mail
                </label>
                <input
                  type="email"
                  required
                  maxLength={150}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2 text-xs sm:text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {isEmailChanged && (
                <div>
                  <label htmlFor="account-email-password" className="block text-xs font-semibold uppercase tracking-wider text-amber-400 mb-1">
                    Senha Atual (obrigatória para trocar o e-mail)
                  </label>
                  <input
                    id="account-email-password"
                    name="emailPassword"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={emailPassword}
                    onChange={(e) => setEmailPassword(e.target.value)}
                    placeholder="Confirme sua senha atual"
                    className="w-full bg-slate-800 border border-amber-500/40 rounded-xl px-3.5 py-2 text-xs sm:text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              )}

              <div className="pt-1">
                <button
                  type="submit"
                  disabled={profileSaving}
                  className="w-full sm:w-auto bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-slate-950 font-bold px-5 py-2.5 rounded-xl text-xs sm:text-sm shadow-lg shadow-emerald-500/20 disabled:opacity-50 transition-all"
                >
                  {profileSaving ? 'Salvando...' : 'Salvar Alterações'}
                </button>
              </div>
            </form>
          </section>

          {/* Alterar Senha */}
          <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl space-y-4">
            <div className="flex items-center gap-2.5">
              <Lock className="h-5 w-5 text-emerald-400 shrink-0" />
              <div>
                <h2 className="text-base font-bold text-white">Segurança e Alteração de Senha</h2>
                <p className="text-xs text-slate-400">Revoga a sessão atual após confirmar</p>
              </div>
            </div>

            {passwordFeedback && (
              <div
                className={`p-3 rounded-xl text-xs border ${
                  passwordFeedback.type === 'ok'
                    ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/20 text-rose-300'
                }`}
              >
                {passwordFeedback.text}
              </div>
            )}

            <form onSubmit={handleChangePassword} className="space-y-3.5">
              <div>
                <label htmlFor="account-current-password" className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  Senha Atual
                </label>
                <input
                  id="account-current-password"
                  name="currentPassword"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2 text-xs sm:text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label htmlFor="account-new-password" className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  Nova Senha
                </label>
                <input
                  id="account-new-password"
                  name="newPassword"
                  type="password"
                  autoComplete="new-password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2 text-xs sm:text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />

                {newPassword.length > 0 && (
                  <div className="mt-2 p-2.5 bg-slate-950/70 rounded-xl border border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-1">
                    {passwordEvaluation.rules.map((rule) => (
                      <div key={rule.id} className="flex items-center gap-1.5 text-[11px]">
                        {rule.passed ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        ) : (
                          <X className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                        )}
                        <span className={rule.passed ? 'text-emerald-300' : 'text-slate-400'}>
                          {rule.label}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="account-confirm-new-password" className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  Confirmar Nova Senha
                </label>
                <input
                  id="account-confirm-new-password"
                  name="confirmNewPassword"
                  type="password"
                  autoComplete="new-password"
                  required
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2 text-xs sm:text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="pt-1">
                <button
                  type="submit"
                  disabled={passwordSaving}
                  className="w-full sm:w-auto bg-slate-800 hover:bg-slate-700 text-white font-bold px-5 py-2.5 rounded-xl text-xs sm:text-sm border border-slate-700 disabled:opacity-50 transition-all"
                >
                  {passwordSaving ? 'Alterando...' : 'Alterar Senha'}
                </button>
              </div>
            </form>
          </section>
        </div>

        {/* Privacidade & Portabilidade */}
        <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-white">Portabilidade e Ciência de Privacidade</h2>
            <p className="text-xs sm:text-sm text-slate-400">
              Aceite registrado em:{' '}
              <span className="text-slate-200 font-medium">
                {privacyAcceptedAt ? formatDateTime(privacyAcceptedAt) : 'Conta anterior à política (registro implícito)'}
              </span>
            </p>
            <p className="text-xs text-slate-500">
              Baixe um arquivo JSON estruturado com seu perfil, contas, cartões, transações, metas e registros (Art. 18, V).
            </p>
          </div>

          <button
            onClick={handleExportData}
            disabled={exporting}
            className="inline-flex items-center justify-center gap-2 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-slate-950 font-bold px-5 py-2.5 rounded-xl text-xs sm:text-sm shadow-lg shadow-emerald-500/20 disabled:opacity-50 shrink-0 transition-all"
          >
            <Download className="h-4 w-4" />
            <span>{exporting ? 'Gerando JSON...' : 'Baixar meus dados (JSON)'}</span>
          </button>
        </section>

        {/* MCP Remoto (Tokens de Acesso) */}
        <McpTokensSection families={userFamilies} />

        {/* Aplicativos OAuth Conectados */}
        <OAuthConnectionsSection />

        {/* Atividades de Auditoria Próprias */}
        <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <History className="h-5 w-5 text-emerald-400 shrink-0" />
              <div>
                <h2 className="text-base font-bold text-white">Minhas Atividades Recentes</h2>
                <p className="text-xs text-slate-400">Histórico das suas ações registradas pelo sistema</p>
              </div>
            </div>
          </div>

          {auditLoading ? (
            <div className="py-8 text-center text-xs text-slate-500">Carregando atividades...</div>
          ) : auditLogs.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">Nenhuma atividade registrada até o momento.</div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400 uppercase tracking-wider text-[11px]">
                      <th className="py-2.5 pr-4">Data</th>
                      <th className="py-2.5 pr-4">Ação</th>
                      <th className="py-2.5 pr-4">Recurso</th>
                      <th className="py-2.5 pr-4">Status</th>
                      <th className="py-2.5">IP</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {auditLogs.map((log) => (
                      <tr key={log.id} className="text-slate-300">
                        <td className="py-2.5 pr-4 whitespace-nowrap">{formatDateTime(log.createdAt)}</td>
                        <td className="py-2.5 pr-4 font-mono text-emerald-400">{log.action}</td>
                        <td className="py-2.5 pr-4 font-mono truncate max-w-[220px]">
                          {log.method} {log.endpoint}
                        </td>
                        <td className="py-2.5 pr-4">{log.statusCode ?? '-'}</td>
                        <td className="py-2.5 font-mono text-slate-400">{log.ipAddress || 'Anonimizado'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between pt-2 text-xs text-slate-400">
                <span>
                  Página {auditPage} de {auditTotalPages}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={auditPage <= 1}
                    onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40"
                    aria-label="Página anterior"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={auditPage >= auditTotalPages}
                    onClick={() => setAuditPage((p) => Math.min(auditTotalPages, p + 1))}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40"
                    aria-label="Próxima página"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </>
          )}
        </section>

        {/* Zona de Perigo: Encerramento de Conta */}
        <section className="bg-rose-950/20 border border-rose-500/30 rounded-2xl p-5 sm:p-6 shadow-xl space-y-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" />
            <div className="space-y-1.5">
              <h2 className="text-base font-bold text-rose-300">Encerrar Conta (Eliminação e Anonimização — Art. 18, VI)</h2>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Esta ação é <strong>irreversível</strong>. Todos os seus dados estritamente pessoais (contas,
                cartões, lançamentos individuais, metas e logs) serão eliminados permanentemente. Em grupos
                familiares compartilhados com outros integrantes, seus lançamentos privados terão descrição e
                notas ocultadas e seu perfil será anonimizado para <em>&ldquo;Usuário excluído&rdquo;</em>{' '}
                preservando os saldos do grupo.
              </p>
            </div>
          </div>

          {blockingFamilies.length > 0 ? (
            <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs sm:text-sm text-amber-200 space-y-2">
              <p className="font-semibold">
                Você é proprietário (OWNER) de grupo(s) familiar(es) com outros membros ativos:{' '}
                {blockingFamilies.map((f) => f.name).join(', ')}.
              </p>
              <p>
                Para encerrar sua conta, acesse{' '}
                <Link href="/family" className="text-emerald-400 font-semibold hover:underline">
                  Grupo Familiar
                </Link>{' '}
                e transfira a titularidade para outro integrante ou remova os membros antes de prosseguir.
              </p>
            </div>
          ) : (
            <div>
              <button
                type="button"
                onClick={() => {
                  setDeleteError('');
                  setDeletePassword('');
                  setDeleteConfirmText('');
                  setIsDeleteModalOpen(true);
                }}
                className="inline-flex items-center gap-2 bg-rose-600 hover:bg-rose-700 text-white font-bold px-5 py-2.5 rounded-xl text-xs sm:text-sm transition-colors"
              >
                <Trash2 className="h-4 w-4" />
                <span>Encerrar Minha Conta</span>
              </button>
            </div>
          )}
        </section>

        {/* Modal de Confirmação de Exclusão */}
        <Modal isOpen={isDeleteModalOpen} onClose={() => setIsDeleteModalOpen(false)}>
          <div className="bg-slate-900 border border-rose-500/40 rounded-2xl w-full max-w-md p-5 sm:p-6 shadow-2xl relative my-auto">
            <button
              onClick={() => setIsDeleteModalOpen(false)}
              className="absolute right-3.5 top-3.5 text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors"
              aria-label="Fechar"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-lg font-bold text-rose-400 mb-2 pr-6">Confirmar Encerramento de Conta</h3>
            <p className="text-xs text-slate-300 mb-4 leading-relaxed">
              Informe sua senha atual e digite <strong className="text-white">EXCLUIR</strong> em letras
              maiúsculas para confirmar a eliminação e anonimização irreversível da sua conta.
            </p>

            {deleteError && (
              <div className="mb-3 p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs text-rose-300">
                {deleteError}
              </div>
            )}

            <form onSubmit={handleDeleteAccount} className="space-y-3.5">
              <div>
                <label htmlFor="account-delete-password" className="block text-xs font-semibold uppercase text-slate-400 mb-1">
                  Senha Atual *
                </label>
                <input
                  id="account-delete-password"
                  name="deletePassword"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2 text-xs sm:text-sm text-white focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-slate-400 mb-1">
                  Digite EXCLUIR para confirmar *
                </label>
                <input
                  type="text"
                  required
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder="EXCLUIR"
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2 text-xs sm:text-sm text-white focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsDeleteModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-slate-300 hover:bg-slate-800"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={deleting || deleteConfirmText.trim() !== 'EXCLUIR'}
                  className="px-4 py-2 rounded-xl text-xs sm:text-sm font-bold bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50"
                >
                  {deleting ? 'Encerrando...' : 'Confirmar Exclusão'}
                </button>
              </div>
            </form>
          </div>
        </Modal>
      </div>
    </AppShell>
  );
}
