import { HttpException, HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export interface McpToolResult {
  [key: string]: unknown;
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
}

function serializeValue(value: unknown): unknown {
  if (value instanceof Prisma.Decimal) {
    return value.toString();
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => serializeValue(item));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      out[key] = serializeValue(entry);
    }
    return out;
  }
  return value;
}

export function formatMcpSuccess(data: unknown): McpToolResult {
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(serializeValue(data)),
      },
    ],
  };
}

export function extractErrorMessage(error: unknown): {
  statusCode: number;
  message: string;
} {
  if (error instanceof HttpException) {
    const response = error.getResponse();
    let message: string;
    if (typeof response === 'string') {
      message = response;
    } else if (response && typeof response === 'object' && 'message' in response) {
      const rawMsg = (response as any).message;
      message = Array.isArray(rawMsg) ? rawMsg.join(', ') : String(rawMsg);
    } else {
      message = error.message;
    }
    return { statusCode: error.getStatus(), message };
  }

  return {
    statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
    message: error instanceof Error ? error.message : 'Erro interno ao executar ferramenta MCP',
  };
}

export function formatMcpError(error: unknown): McpToolResult {
  const { message } = extractErrorMessage(error);
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: message,
      },
    ],
  };
}
