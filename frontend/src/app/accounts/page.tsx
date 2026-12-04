'use client';

import React, { useEffect, useState } from 'react';
import AppShell from '../../components/layout/AppShell';
import { useAuth } from '../../context/AuthContext';
import { apiRequest } from '../../lib/api';
import { formatCurrency } from '../../lib/formatters';
import { Plus, Wallet, Archive, ArchiveRestore, Trash2, X, Star } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';

export default function AccountsPage() {
  const { user, selectedFamilyId, isViewer } = useAuth();
  const [loading, setLoading] = useState(true);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<'active' | 'archived'>('active');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [togglingFavoriteId, setTogglingFavoriteId] = useState<string | null>(null);

  // Form State
  const [name, setName] = useState('');
  const [type, setType] = useState('CHECKING');
  const [initialBalance, setInitialBalance] = useState('');
  const [color, setColor] = useState('#10b981');
  const [submitting, setSubmitting] = useState(false);

  const loadAccounts = async () => {
    setLoading(true);
    try {
      const params: any = {
        includeArchived: 'true',
        ...(selectedFamilyId ? { familyId: selectedFamilyId } : {}),
      };
      const data = await apiRequest('/accounts', { params });
      setAccounts(data || []);
    } catch (err) {
      console.error('Error loading accounts:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user) {
      loadAccounts();
    }
  }, [user, selectedFamilyId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);

    try {
      await apiRequest('/accounts', {
        method: 'POST',
        body: JSON.stringify({
          name,
          type,
          initialBalance: parseFloat(initialBalance) || 0,
          color,
          familyId: selectedFamilyId || undefined,
        }),
      });

      setIsModalOpen(false);
      setName('');
      setInitialBalance('');
      loadAccounts();
    } catch (err: any) {
      alert(err.message || 'Erro ao criar conta');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleFavorite = async (acc: any) => {
    setTogglingFavoriteId(acc.id);
    try {
      await apiRequest(`/accounts/${acc.id}/${acc.isFavorite ? 'unfavorite' : 'favorite'}`, {
        method: 'PATCH',
      });
      await loadAccounts();
    } catch (err: any) {
      alert(err.message || 'Erro ao atualizar favorito da conta');
    } finally {
      setTogglingFavoriteId(null);
    }
  };

  const handleArchive = async (id: string) => {
    if (!confirm('Deseja arquivar esta conta? Ela não aparecerá no painel ativo, mas o histórico será preservado.')) {
      return;
    }
    try {
      await apiRequest(`/accounts/${id}/archive`, { method: 'PATCH' });
      loadAccounts();
    } catch (err: any) {
      alert(err.message || 'Erro ao arquivar conta');
    }
  };

  const handleUnarchive = async (id: string) => {
    if (!confirm('Deseja desarquivar esta conta? Ela voltará a aparecer no painel ativo e no saldo consolidado.')) {
      return;
    }
    try {
      await apiRequest(`/accounts/${id}/unarchive`, { method: 'PATCH' });
      loadAccounts();
    } catch (err: any) {
      alert(err.message || 'Erro ao desarquivar conta');
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Deseja excluir permanentemente esta conta? (Apenas permitido se não houver transações)')) {
      return;
    }
    try {
      await apiRequest(`/accounts/${id}`, { method: 'DELETE' });
      loadAccounts();
    } catch (err: any) {
      alert(err.message || 'Erro ao excluir conta');
    }
  };

  const getTypeName = (t: string) => {
    switch (t) {
      case 'CHECKING':
        return 'Conta Corrente';
      case 'SAVINGS':
        return 'Poupança';
      case 'INVESTMENT':
        return 'Investimentos';
      case 'CASH':
        return 'Dinheiro Físico / Carteira';
      default:
        return 'Outro';
    }
  };

  const activeAccounts = accounts.filter((a) => !a.isArchived);
  const archivedAccounts = accounts.filter((a) => a.isArchived);
  const displayedAccounts = activeTab === 'active' ? activeAccounts : archivedAccounts;
  const totalBalance = activeAccounts.reduce((acc, a) => acc + Number(a.currentBalance || 0), 0);

  return (
    <AppShell>
      <div className="space-y-6 sm:space-y-8">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">Contas Bancárias & Carteiras</h1>
            <p className="text-xs sm:text-sm text-slate-400">
              Gerencie suas contas correntes, investimentos e saldos disponíveis
            </p>
          </div>

          {!isViewer && (
            <button
              onClick={() => setIsModalOpen(true)}
              className="inline-flex items-center justify-center gap-2 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-slate-950 font-semibold px-4 py-2.5 rounded-xl text-xs sm:text-sm shadow-lg shadow-emerald-500/20 transition-all w-full sm:w-auto"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>Nova Conta</span>
            </button>
          )}
        </div>

        {/* Total Summary Banner */}
        <div className="bg-gradient-to-r from-slate-900 to-slate-900/80 border border-slate-800 rounded-2xl p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl">
          <div className="flex items-center gap-3.5 sm:gap-4">
            <div className="h-10 w-10 sm:h-12 sm:w-12 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center shrink-0">
              <Wallet className="h-5 w-5 sm:h-6 sm:w-6" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Saldo Total Consolidado</p>
              <h2 className="text-xl sm:text-2xl md:text-3xl font-bold text-white mt-0.5 truncate">
                {loading ? '...' : formatCurrency(totalBalance)}
              </h2>
            </div>
          </div>
          <span className="text-xs text-slate-400 font-medium">
            {activeAccounts.length} {activeAccounts.length === 1 ? 'conta ativa' : 'contas ativas'}
          </span>
        </div>

        {/* Tabs Ativas / Arquivadas */}
        <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
          <button
            type="button"
            onClick={() => setActiveTab('active')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all ${
              activeTab === 'active'
                ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                : 'text-slate-400 hover:text-white hover:bg-slate-900 border border-transparent'
            }`}
          >
            <span>Ativas</span>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                activeTab === 'active' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'
              }`}
            >
              {activeAccounts.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('archived')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all ${
              activeTab === 'archived'
                ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                : 'text-slate-400 hover:text-white hover:bg-slate-900 border border-transparent'
            }`}
          >
            <span>Arquivadas</span>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                activeTab === 'archived' ? 'bg-amber-500/20 text-amber-300' : 'bg-slate-800 text-slate-400'
              }`}
            >
              {archivedAccounts.length}
            </span>
          </button>
        </div>

        {/* Accounts Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
          {loading ? (
            <div className="col-span-full py-12 text-center text-slate-500 text-xs sm:text-sm">Carregando contas...</div>
          ) : displayedAccounts.length === 0 ? (
            <div className="col-span-full py-12 text-center text-slate-500 bg-slate-900/40 border border-slate-800/80 rounded-2xl text-xs sm:text-sm">
              {activeTab === 'active'
                ? 'Nenhuma conta ativa cadastrada no momento.'
                : 'Nenhuma conta arquivada no momento.'}
            </div>
          ) : (
            displayedAccounts.map((acc) => (
              <div
                key={acc.id}
                className={`bg-slate-900/80 border rounded-2xl p-4 sm:p-6 relative group hover:border-slate-700 transition-all flex flex-col justify-between ${
                  acc.isArchived ? 'border-amber-500/20 opacity-90' : 'border-slate-800'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                      <span
                        className="h-3.5 w-3.5 sm:h-4 sm:w-4 rounded-full shrink-0 shadow"
                        style={{ backgroundColor: acc.color || '#10b981' }}
                      ></span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h3 className="font-bold text-white text-base sm:text-lg leading-tight truncate">{acc.name}</h3>
                          {acc.isArchived && (
                            <span className="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide bg-amber-500/15 text-amber-400 border border-amber-500/30">
                              Arquivada
                            </span>
                          )}
                        </div>
                        <span className="text-xs text-slate-400">{getTypeName(acc.type)}</span>
                      </div>
                    </div>

                    {!isViewer && (
                      <div className="flex items-center gap-1 shrink-0">
                        {!acc.isArchived && (
                          <button
                            type="button"
                            disabled={togglingFavoriteId === acc.id}
                            onClick={() => handleToggleFavorite(acc)}
                            title={acc.isFavorite ? 'Remover dos favoritos' : 'Favoritar conta'}
                            aria-label={acc.isFavorite ? 'Remover dos favoritos' : 'Favoritar conta'}
                            className={`p-1.5 rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-50 ${
                              acc.isFavorite ? 'text-amber-400' : 'text-slate-400 hover:text-amber-400'
                            }`}
                          >
                            <Star className={`h-4 w-4 ${acc.isFavorite ? 'fill-amber-400' : ''}`} />
                          </button>
                        )}
                        {acc.isArchived ? (
                          <button
                            onClick={() => handleUnarchive(acc.id)}
                            title="Desarquivar conta"
                            className="p-1.5 text-slate-400 hover:text-emerald-400 hover:bg-slate-800 rounded-lg transition-colors"
                          >
                            <ArchiveRestore className="h-4 w-4" />
                          </button>
                        ) : (
                          <button
                            onClick={() => handleArchive(acc.id)}
                            title="Arquivar conta"
                            className="p-1.5 text-slate-400 hover:text-amber-400 hover:bg-slate-800 rounded-lg transition-colors"
                          >
                            <Archive className="h-4 w-4" />
                          </button>
                        )}
                        <button
                          onClick={() => handleDelete(acc.id)}
                          title="Excluir conta"
                          className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded-lg transition-colors"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="mt-4 sm:mt-6 pt-3 sm:pt-4 border-t border-slate-800/80">
                    <span className="text-xs text-slate-400 font-medium">Saldo Atual</span>
                    <p
                      className={`text-xl sm:text-2xl font-extrabold mt-1 truncate ${
                        Number(acc.currentBalance) >= 0 ? 'text-white' : 'text-rose-400'
                      }`}
                    >
                      {formatCurrency(acc.currentBalance)}
                    </p>
                  </div>
                </div>

                <div className="mt-4 pt-3 text-[11px] sm:text-xs text-slate-500 flex justify-between items-center border-t border-slate-800/40">
                  <span>Moeda: {acc.currency || 'BRL'}</span>
                  <span className="truncate">Inicial: {formatCurrency(acc.initialBalance)}</span>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Create Modal */}
        <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)}>
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-md max-h-[90vh] overflow-y-auto p-4 sm:p-6 shadow-2xl relative my-auto">
            <button
              onClick={() => setIsModalOpen(false)}
              className="absolute right-3.5 top-3.5 text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors"
              aria-label="Fechar"
            >
              <X className="h-5 w-5" />
            </button>

            <h2 className="text-lg sm:text-xl font-bold text-white mb-4 pr-6">Nova Conta Bancária / Carteira</h2>

            <form onSubmit={handleCreate} className="space-y-3.5 sm:space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-400 mb-1">Nome da Conta *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Nubank, Itaú, Carteira física..."
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2 sm:py-2.5 text-xs sm:text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-slate-400 mb-1">Tipo de Conta *</label>
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-xs sm:text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
                >
                  <option value="CHECKING">Conta Corrente</option>
                  <option value="SAVINGS">Poupança</option>
                  <option value="INVESTMENT">Investimento</option>
                  <option value="CASH">Dinheiro / Carteira</option>
                  <option value="OTHER">Outro</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-slate-400 mb-1">Saldo Inicial (R$) *</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={initialBalance}
                  onChange={(e) => setInitialBalance(e.target.value)}
                  placeholder="0,00"
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2 text-xs sm:text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-slate-400 mb-1">Cor do Card</label>
                <div className="flex items-center gap-3">
                  <input
                    type="color"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    className="h-9 w-14 sm:h-10 sm:w-16 bg-slate-800 border border-slate-700 rounded-lg cursor-pointer"
                  />
                  <span className="text-xs text-slate-400">{color}</span>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full mt-4 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-slate-950 font-bold py-2.5 sm:py-3 px-4 rounded-xl shadow-lg shadow-emerald-500/20 transition-all disabled:opacity-50 text-xs sm:text-sm"
              >
                {submitting ? 'Criando conta...' : 'Cadastrar Conta'}
              </button>
            </form>
          </div>
        </Modal>
      </div>
    </AppShell>
  );
}
