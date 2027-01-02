'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Plus,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { Modal } from '../ui/Modal';
import { apiRequest } from '../../lib/api';
import { formatDateTime } from '../../lib/formatters';

export interface McpFamilyOption {
  id: string;
  name: string;
}

interface McpStatusResponse {
  enabled: boolean;
  endpointPath: string;
  transport: string;
  stateless: boolean;
}

interface McpTokenItem {
  id: string;
  name: string;
  tokenPrefix: string;
  permission: 'READ' | 'READ_WRITE';
  scopeMode: 'ALL' | 'PERSONAL' | 'FAMILY';
  familyId?: string | null;
  family?: { id: string; name: string } | null;
  lastUsedAt?: string | null;
  expiresAt?: string | null;
  revokedAt?: string | null;
  createdAt: string;
}

interface CreatedMcpTokenResponse extends McpTokenItem {
  token: string;
}

interface McpTokensSectionProps {
  families: McpFamilyOption[];
}

export function McpTokensSection({ families }: McpTokensSectionProps) {
  const apiBaseUrl = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001').replace(/\/$/, '');

  const [status, setStatus] = useState<McpStatusResponse | null>(null);
  const [tokens, setTokens] = useState<McpTokenItem[]>([]);
  const [nowMs, setNowMs] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Modal de criação
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [tokenName, setTokenName] = useState('');
  const [permission, setPermission] = useState<'READ' | 'READ_WRITE'>('READ');
  const [scopeMode, setScopeMode] = useState<'ALL' | 'PERSONAL' | 'FAMILY'>('ALL');
  const [selectedFamilyId, setSelectedFamilyId] = useState('');
  const [expiresInDays, setExpiresInDays] = useState('90');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  // Modal de exibição única do segredo
  const [createdToken, setCreatedToken] = useState<CreatedMcpTokenResponse | null>(null);
  const [copiedField, setCopiedField] = useState<'url' | 'token' | 'json' | null>(null);

  // Modal de revogação
  const [revokeTarget, setRevokeTarget] = useState<McpTokenItem | null>(null);
  const [revoking, setRevoking] = useState(false);

  const endpointUrl = `${apiBaseUrl}${status?.endpointPath || '/mcp'}`;

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [statusData, tokensData] = await Promise.all([
        apiRequest<McpStatusResponse>('/mcp/status'),
        apiRequest<McpTokenItem[]>('/mcp/tokens'),
      ]);
      setStatus(statusData);
      setTokens(Array.isArray(tokensData) ? tokensData : []);
      setNowMs(Date.now());
    } catch (err: any) {
      setError(err.message || 'Erro ao carregar tokens MCP.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest<McpStatusResponse>('/mcp/status'),
      apiRequest<McpTokenItem[]>('/mcp/tokens'),
    ])
      .then(([statusData, tokensData]) => {
        if (!active) return;
        setStatus(statusData);
        setTokens(Array.isArray(tokensData) ? tokensData : []);
        setNowMs(Date.now());
        setLoading(false);
      })
      .catch((err: any) => {
        if (!active) return;
        setError(err.message || 'Erro ao carregar tokens MCP.');
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleCopy = async (text: string, field: 'url' | 'token' | 'json') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => {
        setCopiedField((prev) => (prev === field ? null : prev));
      }, 2000);
    } catch {
      // Fallback silencioso caso o navegador bloqueie clipboard
    }
  };

  const openCreateModal = () => {
    setTokenName('');
    setPermission('READ');
    setScopeMode('ALL');
    setSelectedFamilyId(families[0]?.id || '');
    setExpiresInDays('90');
    setCreateError('');
    setIsCreateOpen(true);
  };

  const handleCreateToken = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError('');

    const trimmedName = tokenName.trim();
    if (!trimmedName) {
      setCreateError('Informe um nome para identificar o token.');
      return;
    }

    if (scopeMode === 'FAMILY' && !selectedFamilyId) {
      setCreateError('Selecione o grupo familiar para o escopo restrito.');
      return;
    }

    setCreating(true);
    try {
      const payload: Record<string, any> = {
        name: trimmedName,
        permission,
        scopeMode,
      };
      if (scopeMode === 'FAMILY') {
        payload.familyId = selectedFamilyId;
      }
      if (expiresInDays !== '') {
        payload.expiresInDays = Number(expiresInDays);
      }

      const created = await apiRequest<CreatedMcpTokenResponse>('/mcp/tokens', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      setIsCreateOpen(false);
      setCreatedToken(created);
      await loadData();
    } catch (err: any) {
      setCreateError(err.message || 'Não foi possível criar o token MCP.');
    } finally {
      setCreating(false);
    }
  };

  const handleConfirmRevoke = async () => {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      await apiRequest(`/mcp/tokens/${revokeTarget.id}`, {
        method: 'DELETE',
      });
      setRevokeTarget(null);
      await loadData();
    } catch (err: any) {
      setError(err.message || 'Erro ao revogar token MCP.');
    } finally {
      setRevoking(false);
    }
  };

  const getTokenStatus = (token: McpTokenItem): { label: string; className: string; isActive: boolean } => {
    if (token.revokedAt) {
      return {
        label: 'Revogado',
        className: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
        isActive: false,
      };
    }
    if (token.expiresAt && nowMs > 0 && new Date(token.expiresAt).getTime() <= nowMs) {
      return {
        label: 'Expirado',
        className: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
        isActive: false,
      };
    }
    return {
      label: 'Ativo',
      className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
      isActive: true,
    };
  };

  const getScopeLabel = (token: McpTokenItem) => {
    if (token.scopeMode === 'PERSONAL') return 'Somente Pessoal';
    if (token.scopeMode === 'FAMILY') {
      return token.family?.name ? `Família: ${token.family.name}` : 'Família Específica';
    }
    return 'Todos os Contextos';
  };

  const snippetJson = createdToken
    ? JSON.stringify(
        {
          mcpServers: {
            'financeiro-familiar': {
              type: 'http',
              url: endpointUrl,
              headers: {
                Authorization: `Bearer ${createdToken.token}`,
              },
            },
          },
        },
        null,
        2,
      )
    : '';

  return (
    <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <KeyRound className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-white">MCP Remoto (Tokens de Acesso)</h2>
              {status && (
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                    status.enabled
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                  }`}
                >
                  {status.enabled ? 'Ativo' : 'Desativado'}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Conecte clientes MCP (Antigravity, Claude Code, Cursor, VS Code) via Streamable HTTP stateless.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-2 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-slate-950 font-bold px-4 py-2 rounded-xl text-xs sm:text-sm shadow-lg shadow-emerald-500/20 shrink-0 transition-all"
        >
          <Plus className="h-4 w-4" />
          <span>Novo Token</span>
        </button>
      </div>

      {/* Endpoint URL */}
      <div className="bg-slate-950/60 border border-slate-800 rounded-xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="min-w-0">
          <span className="block text-[10px] uppercase tracking-wider font-semibold text-slate-500">
            Endpoint Streamable HTTP (Stateless)
          </span>
          <code className="text-xs text-emerald-300 font-mono break-all">{endpointUrl}</code>
        </div>
        <button
          type="button"
          onClick={() => handleCopy(endpointUrl, 'url')}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 shrink-0 transition-colors"
        >
          {copiedField === 'url' ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-400" />
              <span>Copiado</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>Copiar URL</span>
            </>
          )}
        </button>
      </div>

      {error && (
        <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Lista de Tokens */}
      {loading ? (
        <div className="py-6 text-center text-xs text-slate-500">Carregando tokens MCP...</div>
      ) : tokens.length === 0 ? (
        <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-xl">
          Nenhum token MCP cadastrado. Crie um token para conectar seu assistente de IA.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400 uppercase tracking-wider text-[11px]">
                <th className="py-2.5 pr-4">Nome / Prefixo</th>
                <th className="py-2.5 pr-4">Permissão</th>
                <th className="py-2.5 pr-4">Escopo</th>
                <th className="py-2.5 pr-4">Último Uso</th>
                <th className="py-2.5 pr-4">Expira em</th>
                <th className="py-2.5 pr-4">Status</th>
                <th className="py-2.5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {tokens.map((tok) => {
                const tokenStatus = getTokenStatus(tok);
                return (
                  <tr key={tok.id} className="text-slate-300">
                    <td className="py-3 pr-4">
                      <div className="font-semibold text-white">{tok.name}</div>
                      <div className="font-mono text-[11px] text-slate-400">{tok.tokenPrefix}...</div>
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                          tok.permission === 'READ_WRITE'
                            ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                            : 'bg-sky-500/10 text-sky-300 border-sky-500/30'
                        }`}
                      >
                        {tok.permission === 'READ_WRITE' ? 'Leitura e Escrita' : 'Somente Leitura'}
                      </span>
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap text-slate-300">
                      {getScopeLabel(tok)}
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap text-slate-400">
                      {tok.lastUsedAt ? formatDateTime(tok.lastUsedAt) : 'Nunca'}
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap text-slate-400">
                      {tok.expiresAt ? formatDateTime(tok.expiresAt) : 'Sem expiração'}
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${tokenStatus.className}`}
                      >
                        {tokenStatus.label}
                      </span>
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      {tokenStatus.isActive ? (
                        <button
                          type="button"
                          onClick={() => setRevokeTarget(tok)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 text-[11px] font-semibold transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Revogar</span>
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

      {/* Modal de Criação */}
      <Modal isOpen={isCreateOpen} onClose={() => setIsCreateOpen(false)}>
        <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md p-5 sm:p-6 shadow-2xl relative my-auto">
          <button
            type="button"
            onClick={() => setIsCreateOpen(false)}
            className="absolute right-3.5 top-3.5 text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors"
            aria-label="Fechar"
          >
            <X className="h-5 w-5" />
          </button>

          <h3 className="text-lg font-bold text-white mb-1 pr-6">Novo Token MCP</h3>
          <p className="text-xs text-slate-400 mb-4">
            Aplique o princípio do menor privilégio: conceda apenas o acesso necessário.
          </p>

          {createError && (
            <div className="mb-3 p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs text-rose-300">
              {createError}
            </div>
          )}

          <form onSubmit={handleCreateToken} className="space-y-3.5">
            <div>
              <label htmlFor="mcp-token-name" className="block text-xs font-semibold uppercase text-slate-400 mb-1">
                Nome do Token *
              </label>
              <input
                id="mcp-token-name"
                type="text"
                required
                maxLength={100}
                value={tokenName}
                onChange={(e) => setTokenName(e.target.value)}
                placeholder="Ex: Cursor Notebook"
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2 text-xs sm:text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label htmlFor="mcp-token-permission" className="block text-xs font-semibold uppercase text-slate-400 mb-1">
                Permissão
              </label>
              <select
                id="mcp-token-permission"
                value={permission}
                onChange={(e) => setPermission(e.target.value as 'READ' | 'READ_WRITE')}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2 text-xs sm:text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="READ">Somente Leitura (12 tools de consulta)</option>
                <option value="READ_WRITE">Leitura e Escrita (16 tools — inclui lançamentos)</option>
              </select>
            </div>

            <div>
              <label htmlFor="mcp-token-scope" className="block text-xs font-semibold uppercase text-slate-400 mb-1">
                Escopo de Contexto
              </label>
              <select
                id="mcp-token-scope"
                value={scopeMode}
                onChange={(e) => setScopeMode(e.target.value as 'ALL' | 'PERSONAL' | 'FAMILY')}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2 text-xs sm:text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="ALL">Todos os contextos (Pessoal e Famílias)</option>
                <option value="PERSONAL">Somente Pessoal</option>
                <option value="FAMILY" disabled={families.length === 0}>
                  Família Específica
                </option>
              </select>
            </div>

            {scopeMode === 'FAMILY' && (
              <div>
                <label htmlFor="mcp-token-family" className="block text-xs font-semibold uppercase text-slate-400 mb-1">
                  Grupo Familiar *
                </label>
                <select
                  id="mcp-token-family"
                  required
                  value={selectedFamilyId}
                  onChange={(e) => setSelectedFamilyId(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2 text-xs sm:text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  {families.map((fam) => (
                    <option key={fam.id} value={fam.id}>
                      {fam.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label htmlFor="mcp-token-expiry" className="block text-xs font-semibold uppercase text-slate-400 mb-1">
                Expiração
              </label>
              <select
                id="mcp-token-expiry"
                value={expiresInDays}
                onChange={(e) => setExpiresInDays(e.target.value)}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2 text-xs sm:text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="30">30 dias</option>
                <option value="90">90 dias (recomendado)</option>
                <option value="365">1 ano (365 dias)</option>
                <option value="">Sem expiração</option>
              </select>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-slate-300 hover:bg-slate-800"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={creating}
                className="px-4 py-2 rounded-xl text-xs sm:text-sm font-bold bg-emerald-500 hover:bg-emerald-600 text-slate-950 disabled:opacity-50"
              >
                {creating ? 'Gerando...' : 'Gerar Token'}
              </button>
            </div>
          </form>
        </div>
      </Modal>

      {/* Modal de Exibição Única do Segredo */}
      <Modal isOpen={Boolean(createdToken)} onClose={() => setCreatedToken(null)}>
        {createdToken && (
          <div className="bg-slate-900 border border-emerald-500/40 rounded-2xl w-full max-w-lg p-5 sm:p-6 shadow-2xl relative my-auto space-y-4">
            <button
              type="button"
              onClick={() => setCreatedToken(null)}
              className="absolute right-3.5 top-3.5 text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors"
              aria-label="Fechar"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="space-y-1 pr-6">
              <h3 className="text-lg font-bold text-emerald-400">Token Criado com Sucesso</h3>
              <p className="text-xs text-slate-300 leading-relaxed flex items-start gap-2">
                <ShieldAlert className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  Copie e armazene este segredo agora. Por segurança, ele será exibido{' '}
                  <strong>uma única vez</strong>.
                </span>
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold uppercase text-slate-400">
                Personal Access Token
              </label>
              <div className="flex items-center gap-2 bg-slate-950 border border-slate-800 rounded-xl p-2.5">
                <code className="text-xs text-emerald-300 font-mono break-all flex-1">
                  {createdToken.token}
                </code>
                <button
                  type="button"
                  onClick={() => handleCopy(createdToken.token, 'token')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white shrink-0"
                >
                  {copiedField === 'token' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      <span>Copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copiar</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-[11px] font-semibold uppercase text-slate-400">
                  Snippet JSON para Cliente MCP
                </label>
                <button
                  type="button"
                  onClick={() => handleCopy(snippetJson, 'json')}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400 hover:text-emerald-300"
                >
                  {copiedField === 'json' ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      <span>JSON Copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copiar JSON</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="bg-slate-950 border border-slate-800 rounded-xl p-3 text-[11px] text-slate-200 font-mono overflow-x-auto leading-relaxed">
                {snippetJson}
              </pre>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setCreatedToken(null)}
                className="px-4 py-2 rounded-xl text-xs sm:text-sm font-bold bg-emerald-500 hover:bg-emerald-600 text-slate-950"
              >
                Já copiei, fechar
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal de Confirmação de Revogação */}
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
              <h3 className="text-lg font-bold text-rose-400">Revogar Token MCP</h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                Deseja revogar o token <strong className="text-white">{revokeTarget.name}</strong> (
                <code className="font-mono text-slate-200">{revokeTarget.tokenPrefix}...</code>)?
                Clientes usando este token perderão acesso imediatamente.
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
                {revoking ? 'Revogando...' : 'Confirmar Revogação'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
}
