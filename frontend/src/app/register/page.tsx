'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../context/AuthContext';
import { getAuthStatus } from '../../lib/api';
import { evaluatePasswordRules } from '../../lib/password-rules';
import { Lock, Mail, User, ArrowRight, AlertCircle, Check, X } from 'lucide-react';
import { APP_VERSION } from '../../lib/version';

export default function RegisterPage() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptedPrivacyPolicy, setAcceptedPrivacyPolicy] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [registrationEnabled, setRegistrationEnabled] = useState<boolean | null>(() => {
    if (
      process.env.NEXT_PUBLIC_DISABLE_REGISTRATION === 'true' ||
      process.env.NEXT_PUBLIC_DISABLE_REGISTRATION === '1'
    ) {
      return false;
    }

    return null;
  });
  const { register } = useAuth();
  const router = useRouter();

  const passwordEvaluation = evaluatePasswordRules(password, { email, name });

  useEffect(() => {
    let isMounted = true;

    try {
      const cached = sessionStorage.getItem('registrationEnabled');
      if (cached !== null && isMounted) {
        setRegistrationEnabled(cached === 'true');
      }
    } catch (_) {}

    getAuthStatus().then((status) => {
      if (isMounted) {
        setRegistrationEnabled(status.registrationEnabled);
        try {
          sessionStorage.setItem('registrationEnabled', String(status.registrationEnabled));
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

    if (!passwordEvaluation.isValid) {
      setError(passwordEvaluation.firstError || 'A senha não atende a todos os critérios de segurança');
      return;
    }

    if (password !== confirmPassword) {
      setError('As senhas não coincidem');
      return;
    }

    if (!acceptedPrivacyPolicy) {
      setError('Você deve ler e concordar com a Política de Privacidade para criar sua conta');
      return;
    }

    setLoading(true);

    try {
      await register(name, email, password, acceptedPrivacyPolicy);
      router.push('/');
    } catch (err: any) {
      setError(err.message || 'Erro ao criar conta');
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
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">Criar Nova Conta</h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1.5 max-w-xs mx-auto">Comece a controlar suas finanças pessoais e familiares</p>
        </div>

        {/* Card */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 sm:p-8 shadow-2xl backdrop-blur-xl">
          {registrationEnabled === null ? (
            <div className="text-center py-10">
              <div className="inline-block h-8 w-8 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mb-3" />
              <p className="text-xs text-slate-400">Verificando disponibilidade...</p>
            </div>
          ) : registrationEnabled === false ? (
            <div className="text-center py-4">
              <div className="inline-flex items-center justify-center p-3.5 bg-amber-500/10 border border-amber-500/20 rounded-2xl text-amber-400 mb-4">
                <AlertCircle className="h-8 w-8" />
              </div>
              <h2 className="text-lg sm:text-xl font-bold text-white mb-2">Cadastros Temporariamente Desativados</h2>
              <p className="text-xs sm:text-sm text-slate-400 max-w-sm mx-auto mb-6 leading-relaxed">
                O cadastro de novos usuários está suspenso pelo administrador do sistema. Se você já possui uma conta, acesse o sistema através da página de login.
              </p>
              <Link
                href="/login"
                className="w-full inline-flex items-center justify-center gap-2 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-slate-950 font-semibold py-2.5 sm:py-3 px-4 rounded-xl shadow-lg shadow-emerald-500/20 transition-all duration-200 text-xs sm:text-sm"
              >
                <span>Ir para a Página de Login</span>
                <ArrowRight className="h-4 w-4 shrink-0" />
              </Link>
            </div>
          ) : (
            <>
              {error && (
                <div className="mb-5 sm:mb-6 p-3.5 sm:p-4 bg-rose-500/10 border border-rose-500/20 rounded-xl flex items-center gap-3 text-rose-400 text-xs sm:text-sm">
                  <AlertCircle className="h-4 w-4 sm:h-5 sm:w-5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-3.5 sm:space-y-4">
                <div>
                  <label htmlFor="register-name" className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                    Nome Completo
                  </label>
                  <div className="relative">
                    <User className="h-4 w-4 sm:h-5 sm:w-5 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="register-name"
                      name="name"
                      type="text"
                      autoComplete="name"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Seu nome"
                      className="w-full bg-slate-800/80 border border-slate-700/80 rounded-xl pl-10 sm:pl-11 pr-4 py-2 sm:py-2.5 text-xs sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="register-email" className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                    E-mail
                  </label>
                  <div className="relative">
                    <Mail className="h-4 w-4 sm:h-5 sm:w-5 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="register-email"
                      name="email"
                      type="email"
                      autoComplete="email"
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
                  <label htmlFor="register-password" className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                    Senha
                  </label>
                  <div className="relative">
                    <Lock className="h-4 w-4 sm:h-5 sm:w-5 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="register-password"
                      name="password"
                      type="password"
                      autoComplete="new-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Mínimo 8 caracteres"
                      className="w-full bg-slate-800/80 border border-slate-700/80 rounded-xl pl-10 sm:pl-11 pr-4 py-2 sm:py-2.5 text-xs sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all"
                    />
                  </div>

                  {/* Checklist visual interativo dos requisitos de senha */}
                  {password.length > 0 && (
                    <div className="mt-2.5 p-3 bg-slate-950/70 rounded-xl border border-slate-800/90 space-y-1.5 transition-all">
                      <p className="text-[11px] font-semibold text-slate-400 mb-1">Requisitos de segurança da senha:</p>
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
                              <span className={isPassed ? 'text-emerald-300 font-medium' : 'text-slate-400'}>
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
                  <label htmlFor="register-confirm-password" className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                    Confirmar Senha
                  </label>
                  <div className="relative">
                    <Lock className="h-4 w-4 sm:h-5 sm:w-5 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="register-confirm-password"
                      name="confirmPassword"
                      type="password"
                      autoComplete="new-password"
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repita a senha"
                      className="w-full bg-slate-800/80 border border-slate-700/80 rounded-xl pl-10 sm:pl-11 pr-4 py-2 sm:py-2.5 text-xs sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all"
                    />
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

                <div className="pt-1">
                  <label className="flex items-start gap-2.5 cursor-pointer text-xs text-slate-300 leading-relaxed">
                    <input
                      type="checkbox"
                      checked={acceptedPrivacyPolicy}
                      onChange={(e) => setAcceptedPrivacyPolicy(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-700 bg-slate-800 text-emerald-500 focus:ring-emerald-500 shrink-0"
                    />
                    <span>
                      Li e concordo com a{' '}
                      <Link
                        href="/privacy"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-emerald-400 font-semibold hover:underline"
                      >
                        Política de Privacidade (LGPD)
                      </Link>
                      .
                    </span>
                  </label>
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
                      <span>Criar Conta</span>
                      <ArrowRight className="h-4 w-4 shrink-0" />
                    </>
                  )}
                </button>
              </form>

              {/* Login Link */}
              <div className="mt-5 sm:mt-6 pt-5 sm:pt-6 border-t border-slate-800/80 text-center">
                <p className="text-xs text-slate-400">
                  Já possui uma conta?{' '}
                  <Link href="/login" className="text-emerald-400 font-semibold hover:underline">
                    Faça login
                  </Link>
                </p>
              </div>
            </>
          )}

          {/* Version Footer */}
          <div className="mt-4 pt-4 border-t border-slate-800/60 flex items-center justify-center gap-1.5 text-xs text-slate-500">
            <span>Finanças Familiar</span>
            <span>•</span>
            <span className="font-mono text-slate-400">v{APP_VERSION}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
