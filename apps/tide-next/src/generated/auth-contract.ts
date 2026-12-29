// Generated from auth-contract.json by scripts/contracts.mjs. Do not edit.
// SHA-256 a2b54c4f829a356a0fdca7eb10c1442be239ffb9a3bd494bbee9261707944255

export type Provider = 'telegram' | 'github';

export interface AuthContract {
  provider: Provider;
  start: Start;
  authorization: Authorization;
  session: Session;
  error: Error;
  ok: Ok;
  link: Link;
  initData: InitData;
  unlink: Unlink;
}
export interface Start {
  provider: Provider;
  action: 'login' | 'reauth' | 'bind';
}
export interface Authorization {
  url: string;
}
export interface Session {
  account_id: string;
  /**
   * @minItems 1
   * @maxItems 2
   */
  providers: Provider[];
  member: boolean;
}
export interface Error {
  error:
    | 'cancelled'
    | 'state_mismatch'
    | 'code_expired'
    | 'provider_error'
    | 'github_already_bound'
    | 'tg_already_bound'
    | 'reauth_required'
    | 'wrong_identity'
    | 'login_required'
    | 'binding_required'
    | 'invalid_proof'
    | 'replay'
    | 'unlink_denied'
    | 'csrf'
    | 'forbidden'
    | 'invalid_flow'
    | 'invalid_body'
    | 'authentication_unavailable'
    | 'not_found'
    | 'invalid_link'
    | 'link_conflict';
}
export interface Ok {
  ok: true;
}
export interface Link {
  ticket: string;
}
export interface InitData {
  initData: string;
}
export interface Unlink {
  provider: Provider;
}
