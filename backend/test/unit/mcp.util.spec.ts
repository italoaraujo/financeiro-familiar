import { isMcpEnabled } from '../../src/common/utils/mcp.util';

describe('isMcpEnabled', () => {
  const originalEnv = process.env.MCP_ENABLED;

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.MCP_ENABLED;
    } else {
      process.env.MCP_ENABLED = originalEnv;
    }
  });

  it('returns true when MCP_ENABLED is undefined or empty', () => {
    delete process.env.MCP_ENABLED;
    expect(isMcpEnabled()).toBe(true);
    expect(isMcpEnabled(undefined)).toBe(true);
    expect(isMcpEnabled('')).toBe(true);
    expect(isMcpEnabled('   ')).toBe(true);
  });

  it('returns true for truthy values', () => {
    expect(isMcpEnabled('true')).toBe(true);
    expect(isMcpEnabled('TRUE')).toBe(true);
    expect(isMcpEnabled('1')).toBe(true);
    expect(isMcpEnabled('yes')).toBe(true);
    expect(isMcpEnabled('on')).toBe(true);
  });

  it('returns false for explicit falsy values regardless of case or whitespace', () => {
    expect(isMcpEnabled('false')).toBe(false);
    expect(isMcpEnabled('FALSE')).toBe(false);
    expect(isMcpEnabled('  False  ')).toBe(false);
    expect(isMcpEnabled('0')).toBe(false);
    expect(isMcpEnabled('no')).toBe(false);
    expect(isMcpEnabled('off')).toBe(false);
  });

  it('reads process.env.MCP_ENABLED when no argument is passed', () => {
    process.env.MCP_ENABLED = 'false';
    expect(isMcpEnabled()).toBe(false);

    process.env.MCP_ENABLED = 'true';
    expect(isMcpEnabled()).toBe(true);
  });
});
