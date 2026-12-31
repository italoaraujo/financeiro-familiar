'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '../../context/AuthContext';
import { getAuthStatus } from '../../lib/api';
import { Lock, Mail, ArrowRight, AlertCircle, CheckCircle2 } from 'lucide-react';
import { APP_VERSION } from '../../lib/version';

function PasswordResetBanner() {
  const searchParams = useSearchParams();
  if (searchParams.get('passwordReset') !== '1') {
    return null;
  }

  return (
    <div className="mb-5 sm:mb-6 p-3.5 sm:p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-xl flex items-center gap-3 text-emerald-400 text-xs sm:text-sm">
      <CheckCircle2 className="h-4 w-4 sm:h-5 sm:w-5 shrink-0" />
      <span>Senha redefinida com sucesso! Faça login com sua nova senha.</span>
    </div>
  );
}

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [passwordResetEnabled, setPasswordResetEnabled] = useState(false);
  const [registrationEnabled, setRegistrationEnabled] = useState<boolean>(() => {
    if (
      process.env.NEXT_PUBLIC_DISABLE_REGISTRATION === 'true' ||
      process.env.NEXT_PUBLIC_DISABLE_REGISTRATION === '1'
    ) {
      return false;
    }

    return true;
  });
  const { login } = useAuth();
  const router = useRouter();

  useEffect(() => {
    let isMounted = true;

    try {
      const cached = sessionStorage.getItem('registrationEnabled');
      if (cached !== null && isMounted) {
        setRegistrationEnabled(cached === 'true');
      }
      const cachedReset = sessionStorage.getItem('passwordResetEnabled');
      if (cachedReset !== null && isMounted) {
        setPasswordResetEnabled(cachedReset === 'true');
      }
    } catch (_) {}

    getAuthStatus().then((status) => {
      if (isMounted) {
        setRegistrationEnabled(status.registrationEnabled);
        setPasswordResetEnabled(Boolean(status.passwordResetEnabled));
        try {
          sessionStorage.setItem('registrationEnabled', String(status.registrationEnabled));
          sessionStorage.setItem('passwordResetEnabled', String(Boolean(status.passwordResetEnabled)));
        } catch (_) {}
      }
    });
    return () => {
      isMounted = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      await login(email, password);
      router.push('/');
    } catch (err: any) {
      setError(err.message || 'Erro ao efetuar login. Verifique suas credenciais.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-3.5 sm:p-6 bg-slate-950 py-8">
      <div className="w-full max-w-md my-auto">
        {/* Logo Header */}
        <div className="text-center mb-6 sm:mb-8">
          <div className="relative inline-flex items-center justify-center mb-4 sm:mb-5">
            {/* Glow effect atrás da logo */}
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
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">Finanças Familiar</h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1.5 max-w-xs mx-auto">Acesse sua conta para gerenciar suas finanças</p>
        </div>

        {/* Card */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 sm:p-8 shadow-2xl backdrop-blur-xl">
          <Suspense fallback={null}>
            <PasswordResetBanner />
          </Suspense>

          {error && (
            <div className="mb-5 sm:mb-6 p-3.5 sm:p-4 bg-rose-500/10 border border-rose-500/20 rounded-xl flex items-center gap-3 text-rose-400 text-xs sm:text-sm">
              <AlertCircle className="h-4 w-4 sm:h-5 sm:w-5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5 sm:space-y-4">
            <div>
              <label htmlFor="login-email" className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                E-mail
              </label>
              <div className="relative">
                <Mail className="h-4 w-4 sm:h-5 sm:w-5 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  spellCheck={false}
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="exemplo@email.com"
                  className="w-full bg-slate-800/80 border border-slate-700/80 rounded-xl pl-10 sm:pl-11 pr-4 py-2 sm:py-2.5 text-xs sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label htmlFor="login-password" className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Senha
                </label>
                {passwordResetEnabled && (
                  <Link
                    href="/forgot-password"
                    className="text-xs font-medium text-emerald-400 hover:text-emerald-300 hover:underline transition-colors"
                  >
                    Esqueci minha senha
                  </Link>
                )}
              </div>
              <div className="relative">
                <Lock className="h-4 w-4 sm:h-5 sm:w-5 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="login-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full bg-slate-800/80 border border-slate-700/80 rounded-xl pl-10 sm:pl-11 pr-4 py-2 sm:py-2.5 text-xs sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-slate-950 font-semibold py-2.5 sm:py-3 px-4 rounded-xl shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2 transition-all duration-200 disabled:opacity-50 text-xs sm:text-sm"
            >
              {loading ? (
                <div className="h-5 w-5 border-2 border-slate-950 border-t-transparent rounded-full animate-spin"></div>
              ) : (
                <>
                  <span>Entrar no Sistema</span>
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </>
              )}
            </button>
          </form>

          {/* Quick Demo Credentials Help */}
          <div className="mt-5 sm:mt-6 pt-5 sm:pt-6 border-t border-slate-800/80 text-center">
            {registrationEnabled && (
              <p className="text-xs text-slate-400">
                Não possui uma conta?{' '}
                <Link href="/register" className="text-emerald-400 font-semibold hover:underline">
                  Cadastre-se gratuitamente
                </Link>
              </p>
            )}
            {((process.env.NEXT_PUBLIC_APP_ENV || 'development').toLowerCase() === 'development') && (
              <p className={`text-[11px] sm:text-xs text-slate-500 ${registrationEnabled ? 'mt-2' : ''}`}>
                Conta de demonstração: <span className="text-slate-400">admin@exemplo.com</span> / <span className="text-slate-400">123456</span>
              </p>
            )}
          </div>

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
