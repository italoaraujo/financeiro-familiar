'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Link2, Trash2, X } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { apiRequest } from '../../lib/api';
import { formatDateTime } from '../../lib/formatters';

interface OAuthConnectionItem {
  id: string;
  clientId: string;
  permission: 'READ' | 'READ_WRITE';
  scopeMode: 'ALL' | 'PERSONAL' | 'FAMILY';
  scope: string;
  lastUsedAt?: string | null;
  revokedAt?: string | null;
  createdAt: string;
  client?: {
    clientId: string;
    clientName: string;
  } | null;
  family?: {
    id: string;
    name: string;
  } | null;
}

export function OAuthConnectionsSection() {
  const [connections, setConnections] = useState<OAuthConnectionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revokeTarget, setRevokeTarget] = useState<OAuthConnectionItem | null>(null);
  const [revoking, setRevoking] = useState(false);

  const loadConnections = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest<OAuthConnectionItem[]>('/oauth/connections');
      setConnections(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setError(err.message || 'Erro ao carregar aplicativos OAuth conectados.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    apiRequest<OAuthConnectionItem[]>('/oauth/connections')
      .then((data) => {
        if (!active) return;
        setConnections(Array.isArray(data) ? data : []);
        setLoading(false);
      })
      .catch((err: any) => {
        if (!active) return;
        setError(err.message || 'Erro ao carregar aplicativos OAuth conectados.');
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleConfirmRevoke = async () => {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      await apiRequest(`/oauth/connections/${revokeTarget.id}`, {
        method: 'DELETE',
      });
      setRevokeTarget(null);
      await loadConnections();
    } catch (err: any) {
      setError(err.message || 'Erro ao desconectar aplicativo OAuth.');
    } finally {
      setRevoking(false);
    }
  };

  const getScopeLabel = (conn: OAuthConnectionItem) => {
    if (conn.scopeMode === 'PERSONAL') return 'Somente Pessoal';
    if (conn.scopeMode === 'FAMILY') {
      return conn.family?.name ? `Família: ${conn.family.name}` : 'Família Específica';
    }
    return 'Todos os Contextos';
  };

  return (
    <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl space-y-4">
      <div className="flex items-start gap-3">
        <Link2 className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
        <div>
          <h2 className="text-base font-bold text-white">Aplicativos OAuth Conectados</h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Gerencie aplicativos autorizados via OAuth 2.1 (Claude.ai, ChatGPT, IDEs). Desconectar invalida imediatamente os tokens ativos e de renovação.
          </p>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs text-rose-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-6 text-center text-xs text-slate-500">Carregando conexões OAuth...</div>
      ) : connections.length === 0 ? (
        <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-xl">
          Nenhum aplicativo conectado via OAuth 2.1 até o momento.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400 uppercase tracking-wider text-[11px]">
                <th className="py-2.5 pr-4">Aplicativo</th>
                <th className="py-2.5 pr-4">Permissão</th>
                <th className="py-2.5 pr-4">Escopo</th>
                <th className="py-2.5 pr-4">Último Uso</th>
                <th className="py-2.5 pr-4">Status</th>
                <th className="py-2.5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {connections.map((conn) => {
                const isActive = !conn.revokedAt;
                return (
                  <tr key={conn.id} className="text-slate-300">
                    <td className="py-3 pr-4">
                      <div className="font-semibold text-white">
                        {conn.client?.clientName || 'Cliente MCP'}
                      </div>
                      <div className="font-mono text-[11px] text-slate-400">{conn.clientId}</div>
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                          conn.permission === 'READ_WRITE'
                            ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                            : 'bg-sky-500/10 text-sky-300 border-sky-500/30'
                        }`}
                      >
                        {conn.permission === 'READ_WRITE' ? 'Leitura e Escrita' : 'Somente Leitura'}
                      </span>
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap">{getScopeLabel(conn)}</td>
                    <td className="py-3 pr-4 whitespace-nowrap text-slate-400">
                      {conn.lastUsedAt ? formatDateTime(conn.lastUsedAt) : 'Nunca'}
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                          isActive
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                        }`}
                      >
                        {isActive ? 'Conectado' : 'Revogado'}
                      </span>
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      {isActive ? (
                        <button
                          type="button"
                          onClick={() => setRevokeTarget(conn)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 text-[11px] font-semibold transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Desconectar</span>
                        </button>
                      ) : (
                        <span className="text-slate-600">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Modal isOpen={Boolean(revokeTarget)} onClose={() => setRevokeTarget(null)}>
        {revokeTarget && (
          <div className="bg-slate-900 border border-rose-500/40 rounded-2xl w-full max-w-md p-5 sm:p-6 shadow-2xl relative my-auto space-y-4">
            <button
              type="button"
              onClick={() => setRevokeTarget(null)}
              className="absolute right-3.5 top-3.5 text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors"
              aria-label="Fechar"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="space-y-2 pr-6">
              <h3 className="text-lg font-bold text-rose-400">Desconectar Aplicativo</h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                Deseja revogar o acesso de{' '}
                <strong className="text-white">
                  {revokeTarget.client?.clientName || revokeTarget.clientId}
                </strong>
                ? O aplicativo perderá acesso imediato aos seus dados.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRevokeTarget(null)}
                className="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-slate-300 hover:bg-slate-800"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={revoking}
                onClick={handleConfirmRevoke}
                className="px-4 py-2 rounded-xl text-xs sm:text-sm font-bold bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50"
              >
                {revoking ? 'Desconectando...' : 'Confirmar Desconexão'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
}
