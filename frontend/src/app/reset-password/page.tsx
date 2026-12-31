'use client';

import React, { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter, useSearchParams } from 'next/navigation';
import { apiRequest, getAuthStatus } from '../../lib/api';
import { evaluatePasswordRules } from '../../lib/password-rules';
import {
  Lock,
  ArrowRight,
  ArrowLeft,
  AlertCircle,
  Check,
  X,
  Eye,
  EyeOff,
} from 'lucide-react';
import { APP_VERSION } from '../../lib/version';

type ViewState = 'loading' | 'disabled' | 'invalid' | 'ready';

function ResetPasswordContent() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const initializedRef = useRef(false);
  const tokenRef = useRef<string>('');

  const [viewState, setViewState] = useState<ViewState>('loading');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const passwordEvaluation = evaluatePasswordRules(password);
  const isTokenError = /inv[áa]lido|expirado/i.test(error);

  useEffect(() => {
    if (!initializedRef.current) {
      initializedRef.current = true;
      const urlToken = searchParams.get('token') || '';
      tokenRef.current = urlToken;

      if (typeof window !== 'undefined' && window.location.search.includes('token=')) {
        window.history.replaceState({}, '', '/reset-password');
      }
    }

    let isMounted = true;

    const runVerification = async () => {
      const status = await getAuthStatus();
      if (!isMounted) return;

      if (!status.passwordResetEnabled) {
        setViewState('disabled');
        return;
      }

      const token = tokenRef.current;
      if (!token) {
        setViewState('invalid');
        return;
      }

      try {
        const result = await apiRequest<{ valid: boolean }>('/auth/reset-password/validate', {
          method: 'POST',
          body: JSON.stringify({ token }),
        });

        if (!isMounted) return;
        setViewState(result.valid ? 'ready' : 'invalid');
      } catch {
        if (!isMounted) return;
        setViewState('invalid');
      }
    };

    void runVerification();

    return () => {
      isMounted = false;
    };
  }, [searchParams]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!passwordEvaluation.isValid) {
      setError(
        passwordEvaluation.firstError || 'A senha não atende a todos os critérios de segurança',
      );
      return;
    }

    if (password !== confirmPassword) {
      setError('As senhas não coincidem');
      return;
    }

    setLoading(true);

    try {
      await apiRequest<{ message: string }>('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          token: tokenRef.current,
          newPassword: password,
        }),
      });

      router.replace('/login?passwordReset=1');
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : 'Erro ao redefinir a senha. Solicite um novo link.';
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  if (viewState === 'loading') {
    return (
      <div className="text-center py-10">
        <div className="inline-block h-8 w-8 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mb-3" />
        <p className="text-xs text-slate-400">Validando link de recuperação...</p>
      </div>
    );
  }

  if (viewState === 'disabled') {
    return (
      <div className="text-center py-4">
        <div className="inline-flex items-center justify-center p-3.5 bg-amber-500/10 border border-amber-500/20 rounded-2xl text-amber-400 mb-4">
          <AlertCircle className="h-8 w-8" />
        </div>
        <h2 className="text-lg sm:text-xl font-bold text-white mb-2">
          Recuperação Temporariamente Indisponível
        </h2>
        <p className="text-xs sm:text-sm text-slate-400 max-w-sm mx-auto mb-6 leading-relaxed">
          A recuperação de senha por e-mail está desativada pelo administrador do sistema. Caso precise de acesso, entre em contato com o responsável pela instância.
        </p>
        <Link
          href="/login"
          className="w-full inline-flex items-center justify-center gap-2 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-slate-950 font-semibold py-2.5 sm:py-3 px-4 rounded-xl shadow-lg shadow-emerald-500/20 transition-all duration-200 text-xs sm:text-sm"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" />
          <span>Voltar para o Login</span>
        </Link>
      </div>
    );
  }

  if (viewState === 'invalid') {
    return (
      <div className="text-center py-4">
        <div className="inline-flex items-center justify-center p-3.5 bg-rose-500/10 border border-rose-500/20 rounded-2xl text-rose-400 mb-4">
          <AlertCircle className="h-8 w-8" />
        </div>
        <h2 className="text-lg sm:text-xl font-bold text-white mb-2">Link Inválido ou Expirado</h2>
        <p className="text-xs sm:text-sm text-slate-400 max-w-sm mx-auto mb-6 leading-relaxed">
          Este link de recuperação não é válido, já foi utilizado ou expirou. Solicite um novo link para redefinir sua senha.
        </p>
        <Link
          href="/forgot-password"
          className="w-full inline-flex items-center justify-center gap-2 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-slate-950 font-semibold py-2.5 sm:py-3 px-4 rounded-xl shadow-lg shadow-emerald-500/20 transition-all duration-200 text-xs sm:text-sm"
        >
          <span>Solicitar Novo Link</span>
          <ArrowRight className="h-4 w-4 shrink-0" />
        </Link>
        <div className="mt-5 pt-5 border-t border-slate-800/80 text-center">
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 text-xs text-emerald-400 font-semibold hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
            <span>Voltar para o Login</span>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <>
      {error && (
        <div className="mb-5 sm:mb-6 p-3.5 sm:p-4 bg-rose-500/10 border border-rose-500/20 rounded-xl flex items-start gap-3 text-rose-400 text-xs sm:text-sm">
          <AlertCircle className="h-4 w-4 sm:h-5 sm:w-5 shrink-0 mt-0.5" />
          <div className="space-y-1.5">
            <span>{error}</span>
            {isTokenError && (
              <div>
                <Link
                  href="/forgot-password"
                  className="text-emerald-400 font-semibold hover:underline"
                >
                  Solicitar novo link de recuperação
                </Link>
              </div>
            )}
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3.5 sm:space-y-4">
        <div>
          <label
            htmlFor="reset-password"
            className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5"
          >
            Nova Senha
          </label>
          <div className="relative">
            <Lock className="h-4 w-4 sm:h-5 sm:w-5 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              id="reset-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              required
              maxLength={128}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Mínimo 8 caracteres"
              className="w-full bg-slate-800/80 border border-slate-700/80 rounded-xl pl-10 sm:pl-11 pr-10 py-2 sm:py-2.5 text-xs sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
              className="text-slate-500 hover:text-slate-300 absolute right-3 top-1/2 -translate-y-1/2 transition-colors"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>

          {password.length > 0 && (
            <div className="mt-2.5 p-3 bg-slate-950/70 rounded-xl border border-slate-800/90 space-y-1.5 transition-all">
              <p className="text-[11px] font-semibold text-slate-400 mb-1">
                Requisitos de segurança da senha:
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {passwordEvaluation.rules.map((rule) => {
                  const isPassed = rule.passed;
                  return (
                    <div key={rule.id} className="flex items-center gap-1.5 text-[11px]">
                      {isPassed ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <X className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                      )}
                      <span
                        className={isPassed ? 'text-emerald-300 font-medium' : 'text-slate-400'}
                      >
                        {rule.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div>
          <label
            htmlFor="reset-confirm-password"
            className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5"
          >
            Confirmar Nova Senha
          </label>
          <div className="relative">
            <Lock className="h-4 w-4 sm:h-5 sm:w-5 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              id="reset-confirm-password"
              name="confirmPassword"
              type={showConfirmPassword ? 'text' : 'password'}
              autoComplete="new-password"
              required
              maxLength={128}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Repita a nova senha"
              className="w-full bg-slate-800/80 border border-slate-700/80 rounded-xl pl-10 sm:pl-11 pr-10 py-2 sm:py-2.5 text-xs sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all"
            />
            <button
              type="button"
              onClick={() => setShowConfirmPassword((prev) => !prev)}
              aria-label={showConfirmPassword ? 'Ocultar confirmação de senha' : 'Mostrar confirmação de senha'}
              className="text-slate-500 hover:text-slate-300 absolute right-3 top-1/2 -translate-y-1/2 transition-colors"
            >
              {showConfirmPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
          {confirmPassword.length > 0 && (
            <div className="mt-1 flex items-center gap-1 text-[11px]">
              {password === confirmPassword ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  <span className="text-emerald-400 font-medium">As senhas coincidem</span>
                </>
              ) : (
                <>
                  <X className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                  <span className="text-rose-400 font-medium">As senhas não coincidem</span>
                </>
              )}
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full mt-2 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-slate-950 font-semibold py-2.5 sm:py-3 px-4 rounded-xl shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2 transition-all duration-200 disabled:opacity-50 text-xs sm:text-sm"
        >
          {loading ? (
            <div className="h-5 w-5 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
          ) : (
            <>
              <span>Redefinir Senha</span>
              <ArrowRight className="h-4 w-4 shrink-0" />
            </>
          )}
        </button>
      </form>

      <div className="mt-5 sm:mt-6 pt-5 sm:pt-6 border-t border-slate-800/80 text-center">
        <Link
          href="/login"
          className="inline-flex items-center gap-1.5 text-xs text-emerald-400 font-semibold hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
          <span>Voltar para o Login</span>
        </Link>
      </div>
    </>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="min-h-screen flex items-center justify-center p-3.5 sm:p-6 bg-slate-950 py-8">
      <div className="w-full max-w-md my-auto">
        {/* Logo Header */}
        <div className="text-center mb-6 sm:mb-8">
          <div className="relative inline-flex items-center justify-center mb-4 sm:mb-5">
            <div className="absolute inset-0 bg-emerald-500/15 blur-2xl rounded-full scale-125 pointer-events-none" />
            <Image
              src="/logo.png"
              alt="Logo Finanças Familiar"
              width={140}
              height={140}
              className="relative h-24 w-24 sm:h-28 sm:w-28 md:h-32 md:w-32 object-contain drop-shadow-[0_10px_20px_rgba(16,185,129,0.2)] transition-transform duration-300 hover:scale-105"
              priority
            />
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">Redefinir Senha</h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1.5 max-w-xs mx-auto">
            Escolha uma nova senha forte para acessar sua conta
          </p>
        </div>

        {/* Card */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 sm:p-8 shadow-2xl backdrop-blur-xl">
          <Suspense
            fallback={
              <div className="text-center py-10">
                <div className="inline-block h-8 w-8 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mb-3" />
                <p className="text-xs text-slate-400">Validando link de recuperação...</p>
              </div>
            }
          >
            <ResetPasswordContent />
          </Suspense>

          {/* Version Footer */}
          <div className="mt-4 pt-4 border-t border-slate-800/60 flex items-center justify-center gap-2 text-xs text-slate-500 flex-wrap">
            <span>Finanças Familiar</span>
            <span>•</span>
            <span className="font-mono text-slate-400">v{APP_VERSION}</span>
            <span>•</span>
            <Link href="/privacy" className="text-emerald-400/90 hover:text-emerald-300 hover:underline">
              Privacidade (LGPD)
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
