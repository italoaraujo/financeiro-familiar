import { apiRequest } from './api';

export type AutofillTransactionType = 'EXPENSE' | 'INCOME' | 'TRANSFER';
export type AutofillPaymentMode = 'ACCOUNT' | 'CARD';

export interface LastTransactionSuggestionResponse {
  found: boolean;
  description?: string;
  type?: AutofillTransactionType;
  categoryId: string | null;
  paymentMode: AutofillPaymentMode | null;
  accountId: string | null;
  destinationAccountId: string | null;
  creditCardId: string | null;
  tags: string[];
}

export interface ManualDirtyFields {
  categoryId: boolean;
  paymentMethod: boolean;
  accountId: boolean;
  destinationAccountId: boolean;
  tags: boolean;
}

export interface AutofillCurrentState {
  categoryId: string;
  paymentMode: AutofillPaymentMode | '';
  accountId: string;
  destinationAccountId: string;
  creditCardId: string;
  tags: string[];
}

export interface AutofillActiveOptions {
  categories: Array<{ id: string; type?: string | null }>;
  accounts: Array<{ id: string }>;
  cards: Array<{ id: string }>;
}

export interface AutofillResolutionResult {
  next: {
    categoryId?: string;
    paymentMode?: AutofillPaymentMode;
    accountId?: string;
    destinationAccountId?: string;
    creditCardId?: string;
    tags?: string[];
  };
  filledLabels: string[];
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const lastTransactionCache = new Map<
  string,
  { data: LastTransactionSuggestionResponse; timestamp: number }
>();

const EMPTY_SUGGESTION: LastTransactionSuggestionResponse = {
  found: false,
  categoryId: null,
  paymentMode: null,
  accountId: null,
  destinationAccountId: null,
  creditCardId: null,
  tags: [],
};

export function createInitialDirtyFields(): ManualDirtyFields {
  return {
    categoryId: false,
    paymentMethod: false,
    accountId: false,
    destinationAccountId: false,
    tags: false,
  };
}

export function clearLastTransactionCache(): void {
  lastTransactionCache.clear();
}

function getCacheKey(
  type: AutofillTransactionType,
  description: string,
  familyId?: string | null,
): string {
  const scope = familyId || 'personal';
  return `${scope}:${type}:${description}`;
}

export async function fetchLastTransactionByDescription(params: {
  type: AutofillTransactionType;
  description: string;
  familyId?: string | null;
}): Promise<LastTransactionSuggestionResponse> {
  const { type, description, familyId } = params;
  if (!description || !description.trim()) {
    return EMPTY_SUGGESTION;
  }

  const cacheKey = getCacheKey(type, description, familyId);
  const cached = lastTransactionCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached.data;
  }

  const queryParams: Record<string, string | undefined> = {
    type,
    description,
    ...(familyId ? { familyId } : {}),
  };

  const data = await apiRequest<LastTransactionSuggestionResponse>(
    '/transactions/last-by-description',
    { params: queryParams },
  );

  const normalized: LastTransactionSuggestionResponse =
    data && typeof data.found === 'boolean'
      ? {
          found: data.found,
          description: data.description,
          type: data.type,
          categoryId: data.categoryId ?? null,
          paymentMode: data.paymentMode ?? null,
          accountId: data.accountId ?? null,
          destinationAccountId: data.destinationAccountId ?? null,
          creditCardId: data.creditCardId ?? null,
          tags: Array.isArray(data.tags) ? data.tags : [],
        }
      : EMPTY_SUGGESTION;

  lastTransactionCache.set(cacheKey, {
    data: normalized,
    timestamp: Date.now(),
  });

  return normalized;
}

export function resolveTransactionAutofill(params: {
  modalType: AutofillTransactionType;
  suggestion: LastTransactionSuggestionResponse;
  dirty: ManualDirtyFields;
  current: AutofillCurrentState;
  options: AutofillActiveOptions;
}): AutofillResolutionResult {
  const { modalType, suggestion, dirty, current, options } = params;
  const next: AutofillResolutionResult['next'] = {};
  const filledLabels: string[] = [];

  if (!suggestion || !suggestion.found) {
    return { next, filledLabels };
  }

  const hasAccount = (id: string | null): id is string =>
    Boolean(id && options.accounts.some((acc) => acc.id === id));

  const hasCard = (id: string | null): id is string =>
    Boolean(id && options.cards.some((card) => card.id === id));

  const hasCategoryForType = (id: string | null, type: 'EXPENSE' | 'INCOME'): id is string =>
    Boolean(
      id &&
        options.categories.some(
          (cat) => cat.id === id && (!cat.type || cat.type === type),
        ),
    );

  if (modalType === 'TRANSFER') {
    const candidateSource =
      !dirty.accountId && hasAccount(suggestion.accountId) ? suggestion.accountId : null;
    const candidateDest =
      !dirty.destinationAccountId && hasAccount(suggestion.destinationAccountId)
        ? suggestion.destinationAccountId
        : null;

    let effectiveSource = current.accountId;
    let effectiveDest = current.destinationAccountId;

    if (candidateSource && candidateDest && candidateSource !== candidateDest) {
      next.accountId = candidateSource;
      next.destinationAccountId = candidateDest;
      filledLabels.push('Conta origem', 'Conta destino');
      return { next, filledLabels };
    }

    if (candidateSource && candidateSource !== effectiveDest) {
      next.accountId = candidateSource;
      effectiveSource = candidateSource;
      filledLabels.push('Conta origem');
    }

    if (candidateDest && candidateDest !== effectiveSource) {
      next.destinationAccountId = candidateDest;
      effectiveDest = candidateDest;
      filledLabels.push('Conta destino');
    }

    return { next, filledLabels };
  }

  if (!dirty.categoryId && hasCategoryForType(suggestion.categoryId, modalType)) {
    next.categoryId = suggestion.categoryId;
    filledLabels.push('Categoria');
  }

  if (modalType === 'EXPENSE') {
    if (!dirty.paymentMethod) {
      if (suggestion.paymentMode === 'CARD' && hasCard(suggestion.creditCardId)) {
        next.paymentMode = 'CARD';
        next.creditCardId = suggestion.creditCardId;
        filledLabels.push('Forma de pagamento', 'Cartão');
      } else if (suggestion.paymentMode === 'ACCOUNT' && hasAccount(suggestion.accountId)) {
        next.paymentMode = 'ACCOUNT';
        next.accountId = suggestion.accountId;
        filledLabels.push('Forma de pagamento', 'Conta');
      }
    }
  } else if (modalType === 'INCOME') {
    if (!dirty.accountId && hasAccount(suggestion.accountId)) {
      next.accountId = suggestion.accountId;
      filledLabels.push('Conta');
    }
  }

  if (!dirty.tags) {
    const nextTags = Array.isArray(suggestion.tags) ? suggestion.tags : [];
    if (nextTags.length > 0) {
      next.tags = nextTags;
      filledLabels.push('Tags');
    } else if (current.tags.length > 0) {
      next.tags = [];
    }
  }

  return { next, filledLabels };
}
