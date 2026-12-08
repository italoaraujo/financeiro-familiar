'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiRequest } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { ShieldCheck, ArrowLeft, Lock, Database, Users, Clock, FileText } from 'lucide-react';
import { APP_VERSION } from '../../lib/version';

interface PrivacyInfo {
  controllerName: string;
  dpoName: string;
  dpoEmail: string | null;
  auditRetentionDays: number;
  softDeleteRetentionDays: number;
}

const DEFAULT_PRIVACY_INFO: PrivacyInfo = {
  controllerName: 'Administrador da Instância',
  dpoName: 'Responsável pela Instância',
  dpoEmail: null,
  auditRetentionDays: 180,
  softDeleteRetentionDays: 90,
};

export default function PrivacyPolicyPage() {
  const { user } = useAuth();
  const [info, setInfo] = useState<PrivacyInfo>(DEFAULT_PRIVACY_INFO);

  useEffect(() => {
    let active = true;
    apiRequest<PrivacyInfo>('/auth/privacy-info')
      .then((data) => {
        if (active && data) {
          setInfo(data);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 py-8 px-4 sm:px-6 lg:px-8 antialiased">
      <div className="max-w-3xl mx-auto space-y-6">
        {/* Top Nav */}
        <div className="flex items-center justify-between gap-4">
          <Link
            href={user ? '/account' : '/login'}
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-medium text-emerald-400 hover:text-emerald-300 transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>{user ? 'Voltar para Minha Conta' : 'Voltar para o Login'}</span>
          </Link>
          <span className="text-xs font-mono text-slate-500">v{APP_VERSION}</span>
        </div>

        {/* Header */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-2xl">
          <div className="flex items-center gap-3.5 mb-4">
            <div className="h-12 w-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
                Política de Privacidade e Proteção de Dados (LGPD)
              </h1>
              <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
                Lei Geral de Proteção de Dados Pessoais (Lei nº 13.709/2018)
              </p>
            </div>
          </div>

          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            Esta política explica de forma direta como o sistema <strong>Finanças Familiar</strong> coleta,
            utiliza, protege e permite gerenciar os seus dados pessoais. O sistema adota minimização de dados
            e não utiliza rastreadores de publicidade ou analytics de terceiros.
          </p>
        </div>

        {/* Sections */}
        <div className="space-y-4">
          <section className="bg-slate-900/70 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-2.5">
            <div className="flex items-center gap-2 text-emerald-400 font-bold text-sm sm:text-base">
              <Database className="h-4 w-4 shrink-0" />
              <h2>1. Quais dados tratamos e para qual finalidade</h2>
            </div>
            <ul className="text-xs sm:text-sm text-slate-300 space-y-1.5 list-disc pl-5 leading-relaxed">
              <li>
                <strong>Dados cadastrais:</strong> nome, e-mail, senha (armazenada exclusivamente como hash bcrypt)
                e URL opcional de avatar, utilizados para autenticação e identificação dentro dos seus grupos.
              </li>
              <li>
                <strong>Dados financeiros:</strong> contas, cartões, faturas, lançamentos, categorias, metas,
                orçamentos e tags informados por você para controle financeiro pessoal e/ou familiar.
              </li>
              <li>
                <strong>Registros de auditoria e sessão:</strong> data/hora de mutações, endereço IP e navegador
                para segurança, prevenção a fraudes e rastreabilidade contábil. E-mails e observações sensíveis
                são mascarados automaticamente nos logs.
              </li>
            </ul>
          </section>

          <section className="bg-slate-900/70 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-2.5">
            <div className="flex items-center gap-2 text-emerald-400 font-bold text-sm sm:text-base">
              <Lock className="h-4 w-4 shrink-0" />
              <h2>2. Cookies e armazenamento no navegador</h2>
            </div>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Utilizamos apenas <strong>cookies essenciais de sessão</strong> (`financial_token` e
              `financial_family_id`, com `SameSite=Strict`) e armazenamento temporário em `sessionStorage`
              para manter você autenticado enquanto o navegador estiver aberto. Ao fechar o navegador ou clicar
              em sair, a sessão é encerrada e o token é revogado no servidor.
            </p>
          </section>

          <section className="bg-slate-900/70 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-2.5">
            <div className="flex items-center gap-2 text-emerald-400 font-bold text-sm sm:text-base">
              <Users className="h-4 w-4 shrink-0" />
              <h2>3. Compartilhamento familiar e dependentes (Art. 14)</h2>
            </div>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              O ingresso de qualquer usuário em um grupo familiar exige <strong>aceite explícito de convite</strong>.
              Lançamentos marcados como privados (`isPrivate`) ocultam descrição, categoria e notas dos demais
              integrantes. Proprietários e Administradores do grupo podem consultar o registro de atividades do
              grupo para segurança e prestação de contas, sem exposição de endereços IP ou conteúdo de lançamentos
              privados de outros membros. Caso cadastre familiares ou dependentes sem login (Art. 14 da LGPD),
              informe apenas o nome ou apelido estritamente necessário para rateio de despesas.
            </p>
          </section>

          <section className="bg-slate-900/70 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-2.5">
            <div className="flex items-center gap-2 text-emerald-400 font-bold text-sm sm:text-base">
              <Clock className="h-4 w-4 shrink-0" />
              <h2>4. Prazos de retenção e descarte</h2>
            </div>
            <ul className="text-xs sm:text-sm text-slate-300 space-y-1.5 list-disc pl-5 leading-relaxed">
              <li>
                Metadados pessoais e payloads de logs de auditoria são anonimizados após{' '}
                <strong>{info.auditRetentionDays} dias</strong>.
              </li>
              <li>
                Registros financeiros excluídos (soft-delete) sem vínculos ativos são elegíveis ao expurgo
                definitivo após <strong>{info.softDeleteRetentionDays} dias</strong>.
              </li>
              <li>
                Ao encerrar sua conta, seus dados estritamente pessoais são eliminados imediatamente; em grupos
                familiares compartilhados, seu usuário é anonimizado para <em>&ldquo;Usuário excluído&rdquo;</em>{' '}
                preservando a integridade dos saldos do grupo.
              </li>
            </ul>
          </section>

          <section className="bg-slate-900/70 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-2.5">
            <div className="flex items-center gap-2 text-emerald-400 font-bold text-sm sm:text-base">
              <FileText className="h-4 w-4 shrink-0" />
              <h2>5. Seus direitos (Art. 18) e Canal do Responsável (DPO)</h2>
            </div>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Na área autenticada{' '}
              <Link href="/account" className="text-emerald-400 font-semibold hover:underline">
                Minha Conta &amp; Privacidade
              </Link>
              , você pode confirmar seus dados, corrigir nome/e-mail/senha, consultar suas atividades de auditoria,
              baixar uma cópia completa em JSON (portabilidade) e solicitar o encerramento/anonimização imediata da conta.
            </p>
            <div className="mt-3 p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 text-xs sm:text-sm text-slate-300 space-y-1">
              <p>
                <strong>Controlador da instância:</strong> {info.controllerName}
              </p>
              <p>
                <strong>Encarregado pelo tratamento (DPO):</strong> {info.dpoName}
              </p>
              {info.dpoEmail && (
                <p>
                  <strong>Contato de privacidade:</strong>{' '}
                  <a href={`mailto:${info.dpoEmail}`} className="text-emerald-400 hover:underline">
                    {info.dpoEmail}
                  </a>
                </p>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
