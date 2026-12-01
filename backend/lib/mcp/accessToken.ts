import { sha256Hex, toBase64Url } from '../encoding.ts';
import type { McpPermission } from '../../../shared/types/mcp.ts';

// personal access tokens for Claude Code and scripts: shown once, stored only as a SHA-256 hash

const PREFIX = 'twl_';
// 32 random bytes, so guessing is hopeless and a plain hash (no salt or stretching) is enough to store it
const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^twl_[A-Za-z0-9_-]{43}$/;

export { toBase64Url };

export function generateAccessToken(): string {
    return PREFIX + toBase64Url(crypto.getRandomValues(new Uint8Array(TOKEN_BYTES)));
}

// the prefix lets the auth middleware tell a token from a Supabase JWT without a database call
export function isAccessToken(value: string): boolean {
    return TOKEN_PATTERN.test(value);
}

export const hashAccessToken = sha256Hex;

// the last characters let a person tell their tokens apart in the list without the token itself being kept
export function accessTokenHint(token: string): string {
    return token.slice(-4);
}

export function canWrite(permission: McpPermission): boolean {
    return permission === 'write';
}
