import { getAuthCookie, removeAuthCookie } from './cookies';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

interface RequestOptions extends RequestInit {
  params?: Record<string, string | number | boolean | undefined>;
}

export async function apiRequest<T = any>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  const { params, headers, ...customConfig } = options;

  let url = `${API_BASE_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  if (params) {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        query.append(key, String(value));
      }
    });
    const queryString = query.toString();
    if (queryString) {
      url += `?${queryString}`;
    }
  }

  const token = typeof window !== 'undefined'
    ? (getAuthCookie('financial_token') || sessionStorage.getItem('financial_token'))
    : null;

  const defaultHeaders: HeadersInit = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...headers,
  };

  const response = await fetch(url, {
    ...customConfig,
    headers: defaultHeaders,
  });

  if (response.status === 401 && typeof window !== 'undefined') {
    // Se não estiver em rota pública, redireciona e limpa sessão
    if (
      !window.location.pathname.includes('/login') &&
      !window.location.pathname.includes('/register') &&
      !window.location.pathname.includes('/forgot-password') &&
      !window.location.pathname.includes('/reset-password') &&
      !window.location.pathname.includes('/privacy')
    ) {
      removeAuthCookie('financial_token');
      sessionStorage.removeItem('financial_token');
      sessionStorage.removeItem('financial_user');
      sessionStorage.removeItem('financial_family_id');
      localStorage.removeItem('financial_token');
      localStorage.removeItem('financial_user');
      localStorage.removeItem('financial_family_id');
      window.location.href = '/login';
    }
  }

  // Tratamento de download de arquivos ou respostas de texto
  const contentType = response.headers.get('content-type');
  if (contentType && (contentType.includes('text/csv') || contentType.includes('application/octet-stream'))) {
    return (await response.blob()) as unknown as T;
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const errorMessage = Array.isArray(data.message)
      ? data.message.join(', ')
      : data.message || `Erro na requisição (${response.status})`;
    throw new Error(errorMessage);
  }

  return data as T;
}

export interface AuthStatusResponse {
  registrationEnabled: boolean;
  passwordResetEnabled: boolean;
}

export async function getAuthStatus(): Promise<AuthStatusResponse> {
  try {
    return await apiRequest<AuthStatusResponse>('/auth/status');
  } catch (error) {
    console.error('Falha ao consultar status de autenticação:', error);
    const envDisabled =
      process.env.NEXT_PUBLIC_DISABLE_REGISTRATION === 'true' ||
      process.env.NEXT_PUBLIC_DISABLE_REGISTRATION === '1';

    if (envDisabled) {
      return { registrationEnabled: false, passwordResetEnabled: false };
    }

    if (typeof window !== 'undefined') {
      const cached = sessionStorage.getItem('registrationEnabled');
      if (cached !== null) {
        return { registrationEnabled: cached === 'true', passwordResetEnabled: false };
      }
    }

    return { registrationEnabled: false, passwordResetEnabled: false };
  }
}

