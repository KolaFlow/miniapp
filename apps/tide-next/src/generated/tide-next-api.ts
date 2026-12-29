// Generated from tide-next-api.json by scripts/contracts.mjs. Do not edit.
// SHA-256 58bd600c3e1a66d80005a274b7361127fa0147a54e84f5dee3b093fec99d6a4a

export interface CatalogContract {
  authRequest: AuthRequest;
  authResponse: AuthResponse;
  catalogHealthResponse: CatalogHealthResponse;
  catalogIndexResponse: CatalogIndexResponse;
  catalogSourceResponse: CatalogSourceResponse;
  catalogVersionResponse: CatalogVersionResponse;
  detailResponse: DetailResponse;
  extCopyResponse: ExtCopyResponse;
  meFeedbackResponse: MeFeedbackResponse;
  meResponse: MeResponse;
  shareMessageResponse: ShareMessageResponse;
  shareSurgeResponse: ShareSurgeResponse;
}
export interface AuthRequest {
  initData: string;
}
export interface AuthResponse {
  ok: boolean;
  [k: string]: unknown;
}
export interface CatalogHealthResponse {
  status: {
    [k: string]: unknown;
  } | null;
  [k: string]: unknown;
}
export interface CatalogIndexResponse {
  schemaVersion: number;
  snapshotVersion: string;
  generatedAt: string;
  taxonomyVersion: string;
  taxonomySha256: string;
  categories: unknown[];
  sourceTypes: unknown[];
  shards: unknown[];
  summary: {
    totalModules: number;
    totalSources: number;
    unmappedCount: number;
    excludedByReview: number;
    fallbackSources: unknown[];
    [k: string]: unknown;
  };
  [k: string]: unknown;
}
export interface CatalogSourceResponse {
  v: number;
  sourceId: string;
  fields: unknown[];
  rows: unknown[];
  [k: string]: unknown;
}
export interface CatalogVersionResponse {
  schemaVersion: number;
  snapshotVersion: string;
  generation: number;
  [k: string]: unknown;
}
export interface DetailResponse {
  name: string;
  category: string;
  desc: string;
  overview: string;
  history: unknown[];
  stats: {
    ruleCount: number;
    sections: unknown[];
    mitm: boolean;
    script: boolean;
    [k: string]: unknown;
  };
  [k: string]: unknown;
}
export interface ExtCopyResponse {
  url: string;
  [k: string]: unknown;
}
export interface MeFeedbackResponse {
  tickets: {
    id: string;
    status: string;
    createdAt: string;
    updatedAt: string;
  }[];
  [k: string]: unknown;
}
export interface MeResponse {
  uid: string;
  name: string;
  username: string;
  photo: string;
  whitelisted: boolean;
  member: {
    group: boolean;
    channel: boolean;
    bot: boolean;
    [k: string]: unknown;
  };
  role: string;
  [k: string]: unknown;
}
export interface ShareMessageResponse {
  id: string;
  expirationDate: number;
  [k: string]: unknown;
}
export interface ShareSurgeResponse {
  id: string;
  expirationDate: number;
  [k: string]: unknown;
}
