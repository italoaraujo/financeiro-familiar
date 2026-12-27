'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, CheckCircle2, ShieldCheck, XCircle } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { apiRequest } from '../../../lib/api';

interface AuthorizeInfo {
  clientId: string;
  clientName: string;
  redirectUri: string;
  state: string | null;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
  resource: string | null;
  requestedScopes: string[];
  requestedScopeString: string;
  requestedPermission: 'READ' | 'READ_WRITE';
}

interface FamilyOption {
  id: string;
  name: string;
}

function OAuthAuthorizeContent() {
  const { user, isLoading: authLoading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [info, setInfo] = useState<AuthorizeInfo | null>(null);
  const [families, setFamilies] = useState<FamilyOption[]>([]);
  const [permission, setPermission] = useState<'READ' | 'READ_WRITE'>('READ');
  const [scopeMode, setScopeMode] = useState<'ALL' | 'PERSONAL' | 'FAMILY'>('ALL');
  const [selectedFamilyId, setSelectedFamilyId] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const queryObj = useMemo(() => {
    const obj: Record<string, string> = {};
    searchParams.forEach((value, key) => {
      obj[key] = value;
    });
    return obj;
  }, [searchParams]);

  useEffect(() => {
    if (authLoading) return;

    if (!user) {
      const qs = searchParams.toString();
      const target = qs ? `/oauth/authorize?${qs}` : '/oauth/authorize';
      router.replace(`/login?redirect=${encodeURIComponent(target)}`);
      return;
    }

    let active = true;
    Promise.all([
      apiRequest<AuthorizeInfo>('/oauth/authorize/info', { params: queryObj }),
      apiRequest<any[]>('/families'),
    ])
      .then(([authorizeInfo, fams]) => {
        if (!active) return;
        setInfo(authorizeInfo);
        setPermission(authorizeInfo.requestedPermission);
        const mapped = Array.isArray(fams)
          ? fams
              .filter((m) => m.family?.id && m.family?.name)
              .map((m) => ({ id: m.family.id, name: m.family.name }))
          : [];
        setFamilies(mapped);
        if (mapped.length > 0) {
          setSelectedFamilyId(mapped[0].id);
        }
        setLoading(false);
      })
      .catch((err: any) => {
        if (!active) return;
        setError(err.message || 'Solicitação de autorização OAuth inválida.');
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [authLoading, user, searchParams, router, queryObj]);

  const handleDecision = async (approve: boolean) => {
    if (!info) return;
    if (approve && scopeMode === 'FAMILY' && !selectedFamilyId) {
      setError('Selecione um grupo familiar para autorizar.');
      return;
    }

    setError('');
    setSubmitting(true);
    try {
      const res = await apiRequest<{ redirectUrl: string }>('/oauth/authorize/decision', {
        method: 'POST',
        body: JSON.stringify({
          ...queryObj,
          approve,
          permission,
          scopeMode,
          ...(scopeMode === 'FAMILY' ? { familyId: selectedFamilyId } : {}),
        }),
      });
      if (res?.redirectUrl) {
        window.location.assign(res.redirectUrl);
      } else {
        setError('Resposta inválida do servidor de autorização.');
        setSubmitting(false);
      }
    } catch (err: any) {
      setError(err.message || 'Não foi possível concluir a autorização.');
      setSubmitting(false);
    }
  };

  if (authLoading || loading) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-300 flex items-center justify-center p-6">
        <div className="text-sm">Carregando solicitação de autorização...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-lg bg-slate-900/90 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-2xl space-y-6">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30">
            <ShieldCheck className="h-6 w-6 text-emerald-400" />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-white">Autorizar Acesso MCP</h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              Um aplicativo externo está solicitando acesso via OAuth 2.1.
            </p>
          </div>
        </div>

        {error && (
          <div className="p-3.5 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs sm:text-sm text-rose-300 flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {info && (
          <div className="space-y-5">
            <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-2 text-xs sm:text-sm">
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">Aplicativo</span>
                <span className="font-semibold text-white text-right">{info.clientName}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">Conta</span>
                <span className="text-slate-200 text-right">{user?.email}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">Redirect URI</span>
                <span className="font-mono text-[11px] text-slate-300 break-all text-right">
                  {info.redirectUri}
                </span>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label
                  htmlFor="oauth-permission"
                  className="block text-xs font-semibold uppercase text-slate-400 mb-1"
                >
                  Permissão Concedida
                </label>
                <select
                  id="oauth-permission"
                  value={permission}
                  onChange={(e) => setPermission(e.target.value as 'READ' | 'READ_WRITE')}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="READ">Somente Leitura (mcp:read — 12 tools)</option>
                  {info.requestedPermission === 'READ_WRITE' && (
                    <option value="READ_WRITE">
                      Leitura e Escrita (mcp:read mcp:write — 16 tools)
                    </option>
                  )}
                </select>
                {info.requestedPermission === 'READ_WRITE' && permission === 'READ' && (
                  <p className="text-[11px] text-amber-300 mt-1">
                    Você optou por reduzir o acesso para somente leitura.
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="oauth-scope-mode"
                  className="block text-xs font-semibold uppercase text-slate-400 mb-1"
                >
                  Contexto Autorizado
                </label>
                <select
                  id="oauth-scope-mode"
                  value={scopeMode}
                  onChange={(e) => setScopeMode(e.target.value as 'ALL' | 'PERSONAL' | 'FAMILY')}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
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
                  <label
                    htmlFor="oauth-family-id"
                    className="block text-xs font-semibold uppercase text-slate-400 mb-1"
                  >
                    Grupo Familiar
                  </label>
                  <select
                    id="oauth-family-id"
                    value={selectedFamilyId}
                    onChange={(e) => setSelectedFamilyId(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    {families.map((fam) => (
                      <option key={fam.id} value={fam.id}>
                        {fam.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleDecision(false)}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 disabled:opacity-50"
              >
                <XCircle className="h-4 w-4" />
                <span>Cancelar</span>
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleDecision(true)}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-slate-950 disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>{submitting ? 'Autorizando...' : 'Autorizar Acesso'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function OAuthAuthorizePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-950 text-slate-300 flex items-center justify-center p-6">
          <div className="text-sm">Carregando...</div>
        </div>
      }
    >
      <OAuthAuthorizeContent />
    </Suspense>
  );
}
