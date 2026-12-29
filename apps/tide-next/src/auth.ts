import type { QueryClient } from '@tanstack/react-query';
import schema from '../auth-contract.json';
import { contractValidator } from './lib/schema';
import { useAppStore } from './state/app';
import { clearRecentSearches } from './sync';
import { BROWSER_SESSION, bindTelegramSession } from './telegram/adapter';

export type Provider = 'telegram' | 'github';
export type Action = 'login' | 'reauth' | 'bind';
export interface Account {
  account_id: string;
  providers: Provider[];
  member: boolean;
}

const session = contractValidator<Account, typeof schema>(schema, 'session');
const error = contractValidator<{ error: string }, typeof schema>(schema, 'error');
const authorization = contractValidator<{ url: string }, typeof schema>(schema, 'authorization');
const ok = contractValidator<{ ok: true }, typeof schema>(schema, 'ok');
const ticket = contractValidator<{ ticket: string }, typeof schema>(schema, 'link');

export class AuthError extends Error {}

async function api(path: string, body?: object) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    ...(body && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-R1-CSRF': '1' },
      body: JSON.stringify(body),
    }),
  });
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new AuthError('provider_error');
  }
  if (!response.ok) throw new AuthError(error.parse(payload).error);
  return payload;
}

export function callbackError() {
  const url = new URL(location.href);
  const code = url.searchParams.get('auth_error');
  if (!code) return null;
  url.searchParams.delete('auth_error');
  history.replaceState(history.state, '', url);
  return error.safeParse({ error: code }).success ? code : 'provider_error';
}

export async function start(provider: Provider, action: Action) {
  const { url } = authorization.parse(await api('/v1/auth/start', { provider, action }));
  const target = new URL(url);
  const expected =
    provider === 'telegram'
      ? 'https://oauth.telegram.org/auth'
      : 'https://github.com/login/oauth/authorize';
  if (target.origin + target.pathname !== expected || target.username || target.password)
    throw new AuthError('invalid_flow');
  location.assign(target.href);
}

export async function readSession(embedded: boolean) {
  try {
    return session.parse(await api(embedded ? '/v1/tg/session' : '/v1/session'));
  } catch (e) {
    if (e instanceof AuthError && e.message === 'login_required') return null;
    throw e;
  }
}

export async function signInEmbedded(initData: string) {
  ok.parse(await api('/v1/tg/session', { initData }));
}

export async function createLink(initData: string) {
  return ticket.parse(await api('/v1/tg/link', { initData })).ticket;
}

export async function finishLink(ticket: string) {
  ok.parse(await api('/v1/account/link', { ticket }));
}

export async function unlink(provider: Provider) {
  ok.parse(await api('/v1/account/unlink', { provider }));
}

export function clearAccount(client: QueryClient) {
  client.clear();
  const nextSession = { ...BROWSER_SESSION };
  useAppStore.getState().setSession(nextSession);
  bindTelegramSession(nextSession);
  sessionStorage.removeItem('tma.js/launch-params');
  sessionStorage.removeItem('__telegram__initParams');
  clearRecentSearches();
}

export async function logout(client: QueryClient, embedded: boolean) {
  try {
    ok.parse(await api(embedded ? '/v1/tg/logout' : '/v1/logout', {}));
  } finally {
    clearAccount(client);
  }
}
