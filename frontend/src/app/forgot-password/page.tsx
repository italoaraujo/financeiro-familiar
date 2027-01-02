'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { apiRequest, getAuthStatus } from '../../lib/api';
import { Mail, ArrowRight, ArrowLeft, AlertCircle, CheckCircle2, RefreshCw } from 'lucide-react';
import { APP_VERSION } from '../../lib/version';

const RESEND_COOLDOWN_SECONDS = 60;

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [submittedMessage, setSubmittedMessage] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [passwordResetEnabled, setPasswordResetEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    let isMounted = true;

    getAuthStatus().then((status) => {
      if (isMounted) {
        setPasswordResetEnabled(Boolean(status.passwordResetEnabled));
      }
    });

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (cooldown <= 0) {
      return;
    }

    const timer = window.setTimeout(() => {
      setCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);

    return () => {
      window.clearTimeout(timer);
    };
  }, [cooldown]);

  const sendResetRequest = async () => {
    setError('');
    setLoading(true);

    try {
      const response = await apiRequest<{ message: string }>('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });

      setSubmittedMessage(
        response.message ||
          'Se o e-mail informado estiver cadastrado, você receberá um link para redefinir sua senha em instantes.',
      );
      setCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : 'Erro ao solicitar recuperação de senha. Tente novamente.';
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cooldown > 0 || loading) {
      return;
    }
    await sendResetRequest();
  };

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
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">Recuperar Senha</h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1.5 max-w-xs mx-auto">
            Informe seu e-mail para receber um link seguro de redefinição
          </p>
        </div>

        {/* Card */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 sm:p-8 shadow-2xl backdrop-blur-xl">
          {passwordResetEnabled === null ? (
            <div className="text-center py-10">
              <div className="inline-block h-8 w-8 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mb-3" />
              <p className="text-xs text-slate-400">Verificando disponibilidade...</p>
            </div>
          ) : passwordResetEnabled === false ? (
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
          ) : submittedMessage ? (
            <div className="space-y-5">
              <div className="p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-xl flex items-start gap-3 text-emerald-400 text-xs sm:text-sm leading-relaxed">
                <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" />
                <span>{submittedMessage}</span>
              </div>

              {error && (
                <div className="p-3.5 sm:p-4 bg-rose-500/10 border border-rose-500/20 rounded-xl flex items-center gap-3 text-rose-400 text-xs sm:text-sm">
                  <AlertCircle className="h-4 w-4 sm:h-5 sm:w-5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <p className="text-xs text-slate-400 text-center leading-relaxed">
                Verifique sua caixa de entrada e também a pasta de spam ou lixo eletrônico.
              </p>

              <button
                type="button"
                disabled={cooldown > 0 || loading}
                onClick={sendResetRequest}
                className="w-full bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold py-2.5 sm:py-3 px-4 rounded-xl flex items-center justify-center gap-2 transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed text-xs sm:text-sm"
              >
                {loading ? (
                  <div className="h-4 w-4 border-2 border-slate-200 border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <RefreshCw className="h-4 w-4 shrink-0" />
                    <span>
                      {cooldown > 0
                        ? `Reenviar link em ${cooldown}s`
                        : 'Reenviar link de recuperação'}
                    </span>
                  </>
                )}
              </button>

              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setSubmittedMessage('');
                    setError('');
                  }}
                  className="text-xs text-slate-400 hover:text-emerald-400 transition-colors"
                >
                  Usar outro e-mail
                </button>
              </div>

              <div className="pt-4 border-t border-slate-800/80 text-center">
                <Link
                  href="/login"
                  className="inline-flex items-center gap-1.5 text-xs text-emerald-400 font-semibold hover:underline"
                >
                  <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                  <span>Voltar para o Login</span>
                </Link>
              </div>
            </div>
          ) : (
            <>
              {error && (
                <div className="mb-5 sm:mb-6 p-3.5 sm:p-4 bg-rose-500/10 border border-rose-500/20 rounded-xl flex items-center gap-3 text-rose-400 text-xs sm:text-sm">
                  <AlertCircle className="h-4 w-4 sm:h-5 sm:w-5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="forgot-email"
                    className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5"
                  >
                    E-mail
                  </label>
                  <div className="relative">
                    <Mail className="h-4 w-4 sm:h-5 sm:w-5 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="forgot-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      spellCheck={false}
                      required
                      maxLength={150}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="exemplo@email.com"
                      className="w-full bg-slate-800/80 border border-slate-700/80 rounded-xl pl-10 sm:pl-11 pr-4 py-2 sm:py-2.5 text-xs sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading || cooldown > 0}
                  className="w-full mt-2 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-slate-950 font-semibold py-2.5 sm:py-3 px-4 rounded-xl shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2 transition-all duration-200 disabled:opacity-50 text-xs sm:text-sm"
                >
                  {loading ? (
                    <div className="h-5 w-5 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <>
                      <span>
                        {cooldown > 0
                          ? `Aguarde ${cooldown}s para reenviar`
                          : 'Enviar Link de Recuperação'}
                      </span>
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
          )}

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
