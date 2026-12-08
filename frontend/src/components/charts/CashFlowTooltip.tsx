'use client';

import React from 'react';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { formatCurrency } from '../../lib/formatters';

interface CashFlowTooltipProps {
  active?: boolean;
  payload?: Array<{
    dataKey?: string | number;
    value?: number | string;
  }>;
  label?: string | number;
}

/**
 * Custom Recharts tooltip for monthly income/expense cash flow bar charts.
 */
export function CashFlowTooltip({ active, payload, label }: CashFlowTooltipProps) {
  if (!active || !payload?.length) return null;

  return (
    <div className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 shadow-xl text-xs space-y-1.5">
      <p className="text-slate-200 font-medium">{label}</p>
      {payload.map((entry) => {
        const isIncome = entry.dataKey === 'income';
        return (
          <div
            key={String(entry.dataKey)}
            className={`flex items-center gap-1.5 font-medium ${
              isIncome ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {isIncome ? (
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <ArrowDownRight className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{formatCurrency(entry.value ?? 0)}</span>
          </div>
        );
      })}
    </div>
  );
}
