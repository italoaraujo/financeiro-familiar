'use client';

import React, { useEffect, useMemo, useRef } from 'react';
import { Check, Equal, Percent, DollarSign, User, Users, AlertCircle } from 'lucide-react';
import { formatCurrency } from '../../lib/formatters';

export interface SplitPersonOption {
  id: string;
  name: string;
  color?: string | null;
  userId?: string | null;
}

export interface PersonSplitItemValue {
  personId: string;
  amount: string;
  percentage: string;
}

export interface PersonSplitValue {
  mode: 'SINGLE' | 'SPLIT';
  personId: string;
  splitMode: 'EQUAL' | 'FIXED' | 'PERCENTAGE';
  splits: PersonSplitItemValue[];
}

export interface PersonSplitSelectorProps {
  people: SplitPersonOption[];
  totalAmount: number;
  allowSplit: boolean;
  value: PersonSplitValue;
  onChange: (next: PersonSplitValue) => void;
  onValidationChange?: (isValid: boolean, error?: string) => void;
  amountHint?: string;
}

export const DEFAULT_PERSON_SPLIT_VALUE: PersonSplitValue = {
  mode: 'SINGLE',
  personId: '',
  splitMode: 'EQUAL',
  splits: [],
};

function toCents(amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return Math.round(amount * 100);
}

function parseDecimalInput(raw: string): { valid: boolean; value: number; decimals: number } {
  const normalized = raw.trim().replace(',', '.');
  if (!normalized || !/^\d+(\.\d+)?$/.test(normalized)) {
    return { valid: false, value: NaN, decimals: 0 };
  }
  const [, frac = ''] = normalized.split('.');
  const num = Number(normalized);
  if (!Number.isFinite(num)) {
    return { valid: false, value: NaN, decimals: frac.length };
  }
  return { valid: true, value: num, decimals: frac.length };
}

function distributeCentsHamilton(totalCents: number, pctBpsList: number[]): number[] {
  if (totalCents <= 0 || pctBpsList.length === 0) {
    return pctBpsList.map(() => 0);
  }
  const floors: number[] = [];
  const remainders: { idx: number; rem: number }[] = [];
  let floorSum = 0;

  pctBpsList.forEach((bps, idx) => {
    const num = totalCents * bps;
    const floored = Math.floor(num / 10000);
    floors.push(floored);
    floorSum += floored;
    remainders.push({ idx, rem: num % 10000 });
  });

  const remainingCents = totalCents - floorSum;
  remainders.sort((a, b) => (b.rem !== a.rem ? b.rem - a.rem : a.idx - b.idx));

  const centsByIdx = [...floors];
  for (let k = 0; k < remainingCents && k < remainders.length; k++) {
    centsByIdx[remainders[k].idx] += 1;
  }
  return centsByIdx;
}

function distributeEqualCents(totalCents: number, count: number): number[] {
  if (totalCents <= 0 || count <= 0) {
    return Array.from({ length: Math.max(0, count) }, () => 0);
  }
  const baseCents = Math.floor(totalCents / count);
  const remainderCents = totalCents - baseCents * count;
  return Array.from({ length: count }, (_, idx) => (idx < remainderCents ? baseCents + 1 : baseCents));
}

export function PersonSplitSelector({
  people,
  totalAmount,
  allowSplit,
  value,
  onChange,
  onValidationChange,
  amountHint,
}: PersonSplitSelectorProps) {
  const canSplit = allowSplit && people.length >= 2;
  const effectiveMode: 'SINGLE' | 'SPLIT' = canSplit ? value.mode : 'SINGLE';
  const totalCents = toCents(totalAmount);

  const onValidationRef = useRef(onValidationChange);
  useEffect(() => {
    onValidationRef.current = onValidationChange;
  }, [onValidationChange]);

  const computation = useMemo(() => {
    if (effectiveMode === 'SINGLE') {
      return {
        isValid: true,
        error: undefined as string | undefined,
        previewCentsByPerson: new Map<string, number>(),
        previewPctByPerson: new Map<string, number>(),
        allocatedCents: 0,
        allocatedBps: 0,
      };
    }

    const selected = value.splits;
    const previewCentsByPerson = new Map<string, number>();
    const previewPctByPerson = new Map<string, number>();

    if (selected.length < 2) {
      return {
        isValid: false,
        error: 'Selecione pelo menos 2 pessoas para dividir a despesa.',
        previewCentsByPerson,
        previewPctByPerson,
        allocatedCents: 0,
        allocatedBps: 0,
      };
    }

    if (selected.length > 50) {
      return {
        isValid: false,
        error: 'O rateio pode ter no máximo 50 participantes.',
        previewCentsByPerson,
        previewPctByPerson,
        allocatedCents: 0,
        allocatedBps: 0,
      };
    }

    if (totalCents <= 0) {
      return {
        isValid: false,
        error: 'Informe um valor total maior que R$ 0,00 para calcular a divisão.',
        previewCentsByPerson,
        previewPctByPerson,
        allocatedCents: 0,
        allocatedBps: 0,
      };
    }

    if (value.splitMode === 'EQUAL') {
      const shares = distributeEqualCents(totalCents, selected.length);
      const minShare = Math.min(...shares);
      selected.forEach((item, idx) => {
        const cents = shares[idx];
        previewCentsByPerson.set(item.personId, cents);
        previewPctByPerson.set(item.personId, Number(((cents / totalCents) * 100).toFixed(2)));
      });
      if (minShare < 1) {
        return {
          isValid: false,
          error: 'O valor por pessoa não pode ser inferior a R$ 0,01.',
          previewCentsByPerson,
          previewPctByPerson,
          allocatedCents: totalCents,
          allocatedBps: 10000,
        };
      }
      return {
        isValid: true,
        error: undefined,
        previewCentsByPerson,
        previewPctByPerson,
        allocatedCents: totalCents,
        allocatedBps: 10000,
      };
    }

    if (value.splitMode === 'FIXED') {
      let sumCents = 0;
      let itemError: string | undefined;

      selected.forEach((item) => {
        const parsed = parseDecimalInput(item.amount);
        if (!parsed.valid) {
          if (!itemError) itemError = 'Informe um valor válido para todas as pessoas selecionadas.';
          previewCentsByPerson.set(item.personId, 0);
          previewPctByPerson.set(item.personId, 0);
          return;
        }
        if (parsed.decimals > 2) {
          if (!itemError) itemError = 'Cada valor do rateio deve ter no máximo 2 casas decimais.';
        }
        const cents = Math.round(parsed.value * 100);
        if (cents < 1 && !itemError) {
          itemError = 'O valor por pessoa não pode ser inferior a R$ 0,01.';
        }
        sumCents += cents;
        previewCentsByPerson.set(item.personId, cents);
        previewPctByPerson.set(item.personId, Number(((cents / totalCents) * 100).toFixed(2)));
      });

      if (!itemError && sumCents !== totalCents) {
        itemError = `A soma dos valores (${formatCurrency(sumCents / 100)}) deve ser igual a ${formatCurrency(totalCents / 100)}.`;
      }

      return {
        isValid: !itemError,
        error: itemError,
        previewCentsByPerson,
        previewPctByPerson,
        allocatedCents: sumCents,
        allocatedBps: totalCents > 0 ? Math.round((sumCents / totalCents) * 10000) : 0,
      };
    }

    // PERCENTAGE
    let sumBps = 0;
    let pctError: string | undefined;
    const bpsList: number[] = [];

    selected.forEach((item) => {
      const parsed = parseDecimalInput(item.percentage);
      if (!parsed.valid) {
        if (!pctError) pctError = 'Informe um percentual válido para todas as pessoas selecionadas.';
        bpsList.push(0);
        return;
      }
      if (parsed.decimals > 2) {
        if (!pctError) pctError = 'Cada percentual deve ter no máximo 2 casas decimais.';
      }
      const bps = Math.round(parsed.value * 100);
      if ((bps < 1 || bps > 9999) && !pctError) {
        pctError = 'Cada percentual deve estar entre 0,01% e 99,99%.';
      }
      sumBps += bps;
      bpsList.push(bps);
    });

    if (sumBps === 10000 && !pctError) {
      const distCents = distributeCentsHamilton(totalCents, bpsList);
      selected.forEach((item, idx) => {
        previewCentsByPerson.set(item.personId, distCents[idx]);
        previewPctByPerson.set(item.personId, bpsList[idx] / 100);
        if (distCents[idx] < 1 && !pctError) {
          pctError = 'O valor por pessoa não pode ser inferior a R$ 0,01.';
        }
      });
    } else {
      selected.forEach((item, idx) => {
        const approxCents = Math.round((totalCents * bpsList[idx]) / 10000);
        previewCentsByPerson.set(item.personId, approxCents);
        previewPctByPerson.set(item.personId, bpsList[idx] / 100);
      });
      if (!pctError) {
        pctError = `A soma dos percentuais (${(sumBps / 100).toFixed(2).replace('.', ',')}%) deve ser igual a 100,00%.`;
      }
    }

    return {
      isValid: !pctError,
      error: pctError,
      previewCentsByPerson,
      previewPctByPerson,
      allocatedCents: totalCents,
      allocatedBps: sumBps,
    };
  }, [effectiveMode, totalCents, value.splitMode, value.splits]);

  useEffect(() => {
    onValidationRef.current?.(computation.isValid, computation.error);
  }, [computation.isValid, computation.error]);

  const handleModeSwitch = (nextMode: 'SINGLE' | 'SPLIT') => {
    if (nextMode === value.mode) return;
    if (nextMode === 'SINGLE') {
      onChange({ ...value, mode: 'SINGLE' });
      return;
    }

    // Initialize at least 2 participants when entering SPLIT mode
    const activeIds = new Set(people.map((p) => p.id));
    let nextSplits = value.splits.filter((s) => activeIds.has(s.personId));

    if (nextSplits.length < 2) {
      const initialPeople: SplitPersonOption[] = [];
      if (value.personId) {
        const current = people.find((p) => p.id === value.personId);
        if (current) initialPeople.push(current);
      }
      for (const p of people) {
        if (initialPeople.length >= 2) break;
        if (!initialPeople.some((ip) => ip.id === p.id)) {
          initialPeople.push(p);
        }
      }
      const equalCents = distributeEqualCents(totalCents, initialPeople.length);
      const equalBps = distributeEqualCents(10000, initialPeople.length);
      nextSplits = initialPeople.map((p, idx) => ({
        personId: p.id,
        amount: totalCents > 0 ? (equalCents[idx] / 100).toFixed(2) : '',
        percentage: (equalBps[idx] / 100).toFixed(2),
      }));
    }

    onChange({
      ...value,
      mode: 'SPLIT',
      splits: nextSplits,
    });
  };

  const handleSplitModeChange = (nextSplitMode: 'EQUAL' | 'FIXED' | 'PERCENTAGE') => {
    if (nextSplitMode === value.splitMode) return;
    onChange({
      ...value,
      splitMode: nextSplitMode,
    });
  };

  const handleTogglePerson = (personId: string) => {
    const exists = value.splits.some((s) => s.personId === personId);
    if (exists) {
      onChange({
        ...value,
        splits: value.splits.filter((s) => s.personId !== personId),
      });
      return;
    }

    if (value.splits.length >= 50) {
      return;
    }

    onChange({
      ...value,
      splits: [
        ...value.splits,
        {
          personId,
          amount: '',
          percentage: '',
        },
      ],
    });
  };

  const handleDistributeEqually = () => {
    if (value.splits.length === 0) return;
    const count = value.splits.length;
    const equalCents = distributeEqualCents(totalCents, count);
    const equalBps = distributeEqualCents(10000, count);

    onChange({
      ...value,
      splits: value.splits.map((item, idx) => ({
        ...item,
        amount:
          value.splitMode === 'FIXED' && totalCents > 0
            ? (equalCents[idx] / 100).toFixed(2)
            : item.amount,
        percentage:
          value.splitMode === 'PERCENTAGE' ? (equalBps[idx] / 100).toFixed(2) : item.percentage,
      })),
    });
  };

  const handleItemValueChange = (
    personId: string,
    field: 'amount' | 'percentage',
    nextVal: string,
  ) => {
    onChange({
      ...value,
      splits: value.splits.map((item) =>
        item.personId === personId ? { ...item, [field]: nextVal } : item,
      ),
    });
  };

  const selectedMap = new Map(value.splits.map((s) => [s.personId, s]));

  return (
    <div className="space-y-2.5 pt-1">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-xs font-semibold uppercase text-slate-400">
          {effectiveMode === 'SPLIT' ? 'Divisão entre Pessoas' : 'Quem realizou? (Pessoa da Família)'}
        </label>
      </div>

      {/* Segmented Toggle */}
      {canSplit && (
        <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-800/80 border border-slate-700/60 rounded-xl">
          <button
            type="button"
            onClick={() => handleModeSwitch('SINGLE')}
            className={`flex items-center justify-center gap-1.5 py-2 px-2.5 text-xs font-semibold rounded-lg transition-all ${
              effectiveMode === 'SINGLE'
                ? 'bg-purple-500/20 text-purple-300 border border-purple-500/40 shadow-sm'
                : 'text-slate-400 hover:text-white border border-transparent'
            }`}
          >
            <User className="h-3.5 w-3.5 shrink-0" />
            <span>Pessoa única</span>
          </button>
          <button
            type="button"
            onClick={() => handleModeSwitch('SPLIT')}
            className={`flex items-center justify-center gap-1.5 py-2 px-2.5 text-xs font-semibold rounded-lg transition-all ${
              effectiveMode === 'SPLIT'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shadow-sm'
                : 'text-slate-400 hover:text-white border border-transparent'
            }`}
          >
            <Users className="h-3.5 w-3.5 shrink-0" />
            <span>Dividir entre pessoas</span>
          </button>
        </div>
      )}

      {effectiveMode === 'SINGLE' ? (
        <div>
          <select
            value={value.personId}
            onChange={(e) => onChange({ ...value, mode: 'SINGLE', personId: e.target.value })}
            className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2 text-xs sm:text-sm text-white focus:outline-none focus:ring-2 focus:ring-purple-500 cursor-pointer"
          >
            <option value="">Nenhum / Não atribuído (Titular)</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} {p.userId ? '(Membro)' : '(Sem login)'}
              </option>
            ))}
          </select>
          <p className="text-[11px] text-slate-500 mt-1">
            Identifique quem usou o cartão emprestado ou realizou este lançamento.
          </p>
        </div>
      ) : (
        <div className="bg-slate-800/40 border border-slate-700/70 rounded-xl p-3 space-y-3">
          {amountHint && (
            <p className="text-[11px] text-slate-400 bg-slate-900/60 border border-slate-800 rounded-lg px-2.5 py-1.5">
              {amountHint}
            </p>
          )}

          {/* Split Mode Switcher */}
          <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-900/80 rounded-xl border border-slate-800">
            <button
              type="button"
              onClick={() => handleSplitModeChange('EQUAL')}
              className={`flex items-center justify-center gap-1 py-1.5 px-2 text-[11px] sm:text-xs font-semibold rounded-lg transition-all ${
                value.splitMode === 'EQUAL'
                  ? 'bg-emerald-500 text-slate-950 shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Equal className="h-3 w-3 shrink-0" />
              <span>Igualitária</span>
            </button>
            <button
              type="button"
              onClick={() => handleSplitModeChange('FIXED')}
              className={`flex items-center justify-center gap-1 py-1.5 px-2 text-[11px] sm:text-xs font-semibold rounded-lg transition-all ${
                value.splitMode === 'FIXED'
                  ? 'bg-emerald-500 text-slate-950 shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <DollarSign className="h-3 w-3 shrink-0" />
              <span className="truncate">Por Valor (R$)</span>
            </button>
            <button
              type="button"
              onClick={() => handleSplitModeChange('PERCENTAGE')}
              className={`flex items-center justify-center gap-1 py-1.5 px-2 text-[11px] sm:text-xs font-semibold rounded-lg transition-all ${
                value.splitMode === 'PERCENTAGE'
                  ? 'bg-emerald-500 text-slate-950 shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Percent className="h-3 w-3 shrink-0" />
              <span className="truncate">Por Percentual (%)</span>
            </button>
          </div>

          {/* Distribute Equally Action */}
          {(value.splitMode === 'FIXED' || value.splitMode === 'PERCENTAGE') &&
            value.splits.length >= 2 && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-400">
                  {value.splits.length} participantes selecionados
                </span>
                <button
                  type="button"
                  onClick={handleDistributeEqually}
                  className="text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 px-2.5 py-1 rounded-lg transition-colors"
                >
                  Distribuir igualmente
                </button>
              </div>
            )}

          {/* Participant List */}
          <div className="space-y-2 max-h-60 overflow-y-auto pr-0.5">
            {people.map((person) => {
              const item = selectedMap.get(person.id);
              const isSelected = Boolean(item);
              const personColor = person.color || '#8b5cf6';
              const previewCents = computation.previewCentsByPerson.get(person.id) ?? 0;
              const previewPct = computation.previewPctByPerson.get(person.id) ?? 0;

              return (
                <div
                  key={person.id}
                  className={`rounded-xl border p-2.5 transition-all ${
                    isSelected
                      ? 'bg-slate-900/90 border-slate-700'
                      : 'bg-slate-900/30 border-slate-800/70 opacity-75 hover:opacity-100'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => handleTogglePerson(person.id)}
                      className="flex items-center gap-2.5 min-w-0 text-left flex-1"
                    >
                      <span
                        className={`h-4 w-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                          isSelected
                            ? 'bg-emerald-500 border-emerald-500 text-slate-950'
                            : 'bg-slate-800 border-slate-600 text-transparent'
                        }`}
                      >
                        <Check className="h-3 w-3 stroke-[3]" />
                      </span>
                      <span
                        className="h-6 w-6 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0"
                        style={{
                          backgroundColor: `${personColor}25`,
                          color: personColor,
                        }}
                      >
                        {person.name.charAt(0).toUpperCase()}
                      </span>
                      <span className="text-xs sm:text-sm font-medium text-white truncate">
                        {person.name}
                      </span>
                    </button>

                    {isSelected && item && (
                      <div className="flex items-center justify-end gap-2 pl-6 sm:pl-0 shrink-0">
                        {value.splitMode === 'EQUAL' && (
                          <div className="text-right">
                            <span className="text-xs font-bold text-emerald-400">
                              {totalCents > 0 ? formatCurrency(previewCents / 100) : 'R$ 0,00'}
                            </span>
                            {totalCents > 0 && (
                              <span className="ml-1.5 text-[10px] text-slate-400">
                                ({previewPct.toFixed(2).replace('.', ',')}%)
                              </span>
                            )}
                          </div>
                        )}

                        {value.splitMode === 'FIXED' && (
                          <div className="flex items-center gap-2">
                            <div className="relative w-28">
                              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400 pointer-events-none">
                                R$
                              </span>
                              <input
                                type="number"
                                step="0.01"
                                min="0.01"
                                value={item.amount}
                                onChange={(e) =>
                                  handleItemValueChange(person.id, 'amount', e.target.value)
                                }
                                placeholder="0,00"
                                aria-label={`Valor para ${person.name}`}
                                className="w-full bg-slate-800 border border-slate-700 rounded-lg pl-8 pr-2 py-1 text-xs sm:text-sm text-white text-right focus:outline-none focus:ring-2 focus:ring-emerald-500"
                              />
                            </div>
                            <span className="text-[11px] text-slate-400 w-14 text-right font-mono">
                              {totalCents > 0
                                ? `${previewPct.toFixed(1).replace('.', ',')}%`
                                : '--'}
                            </span>
                          </div>
                        )}

                        {value.splitMode === 'PERCENTAGE' && (
                          <div className="flex items-center gap-2">
                            <div className="relative w-24">
                              <input
                                type="number"
                                step="0.01"
                                min="0.01"
                                max="99.99"
                                value={item.percentage}
                                onChange={(e) =>
                                  handleItemValueChange(person.id, 'percentage', e.target.value)
                                }
                                placeholder="0,00"
                                aria-label={`Percentual para ${person.name}`}
                                className="w-full bg-slate-800 border border-slate-700 rounded-lg pl-2 pr-6 py-1 text-xs sm:text-sm text-white text-right focus:outline-none focus:ring-2 focus:ring-emerald-500"
                              />
                              <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-slate-400 pointer-events-none">
                                %
                              </span>
                            </div>
                            <span className="text-xs font-semibold text-emerald-400 w-24 text-right">
                              {totalCents > 0 ? formatCurrency(previewCents / 100) : 'R$ 0,00'}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Allocation Summary */}
          <div className="pt-2 border-t border-slate-700/60 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            {value.splitMode === 'FIXED' && (
              <>
                <span className="text-slate-400">
                  Alocado:{' '}
                  <strong className="text-white">
                    {formatCurrency(computation.allocatedCents / 100)}
                  </strong>{' '}
                  / {formatCurrency(totalCents / 100)}
                </span>
                {totalCents > 0 && computation.allocatedCents !== totalCents ? (
                  <span className="font-semibold text-amber-400">
                    {computation.allocatedCents < totalCents
                      ? `Faltam ${formatCurrency((totalCents - computation.allocatedCents) / 100)}`
                      : `Excesso de ${formatCurrency((computation.allocatedCents - totalCents) / 100)}`}
                  </span>
                ) : totalCents > 0 ? (
                  <span className="font-semibold text-emerald-400">Soma exata</span>
                ) : null}
              </>
            )}

            {value.splitMode === 'PERCENTAGE' && (
              <>
                <span className="text-slate-400">
                  Alocado:{' '}
                  <strong className="text-white">
                    {(computation.allocatedBps / 100).toFixed(2).replace('.', ',')}%
                  </strong>{' '}
                  / 100,00%
                </span>
                {computation.allocatedBps !== 10000 ? (
                  <span className="font-semibold text-amber-400">
                    {computation.allocatedBps < 10000
                      ? `Faltam ${((10000 - computation.allocatedBps) / 100)
                          .toFixed(2)
                          .replace('.', ',')}%`
                      : `Excesso de ${((computation.allocatedBps - 10000) / 100)
                          .toFixed(2)
                          .replace('.', ',')}%`}
                  </span>
                ) : (
                  <span className="font-semibold text-emerald-400">100,00% alocado</span>
                )}
              </>
            )}

            {value.splitMode === 'EQUAL' && (
              <span className="text-slate-400">
                {value.splits.length} pessoa(s) selecionada(s) • soma exata de{' '}
                <strong className="text-white">{formatCurrency(totalCents / 100)}</strong>
              </span>
            )}
          </div>

          {/* Validation Feedback */}
          {computation.error && (
            <div className="flex items-start gap-1.5 text-[11px] sm:text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-2.5 py-2">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span>{computation.error}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
