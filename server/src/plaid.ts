import type { Config } from './config.js';

/** Thin client over Plaid's REST API. Uses fetch directly so there's no SDK to keep in sync. */
export class PlaidError extends Error {
  constructor(public status: number, public type: string, public code: string, message: string, public requestId?: string) {
    super(message);
  }
}

export interface PlaidAccount {
  account_id: string;
  persistent_account_id?: string | null;
  name: string;
  official_name?: string | null;
  mask?: string | null;
  type: string;
  subtype?: string | null;
  balances: { current: number | null; available: number | null; iso_currency_code?: string | null };
}

export interface PlaidTransaction {
  transaction_id: string;
  account_id: string;
  amount: number;
  date: string;
  authorized_date?: string | null;
  name: string;
  merchant_name?: string | null;
  pending: boolean;
  personal_finance_category?: { primary: string; detailed: string } | null;
}

export interface SyncPage {
  added: PlaidTransaction[];
  modified: PlaidTransaction[];
  removed: { transaction_id: string }[];
  next_cursor: string;
  has_more: boolean;
}

export interface PlaidClient {
  createLinkToken(args: { userId: string; accessToken?: string }): Promise<string>;
  exchangePublicToken(publicToken: string): Promise<{ access_token: string; item_id: string }>;
  getAccounts(accessToken: string): Promise<{ accounts: PlaidAccount[]; item: { item_id: string; institution_id?: string | null } }>;
  getInstitutionName(institutionId: string): Promise<string | null>;
  syncTransactions(accessToken: string, cursor?: string | null): Promise<SyncPage>;
  removeItem(accessToken: string): Promise<void>;
}

export function createPlaidClient(cfg: Config['plaid']): PlaidClient {
  async function call<T>(path: string, body: Record<string, unknown>): Promise<T> {
    if (!cfg.configured) throw new PlaidError(503, 'CONFIG', 'NOT_CONFIGURED', 'Plaid is not configured. Set PLAID_CLIENT_ID and PLAID_SECRET.');
    const res = await fetch(cfg.baseUrl + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'PLAID-CLIENT-ID': cfg.clientId, 'PLAID-SECRET': cfg.secret },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    let json: any = {};
    try { json = text ? JSON.parse(text) : {}; } catch { /* non-JSON error page */ }
    if (!res.ok) {
      throw new PlaidError(res.status, json.error_type || 'API_ERROR', json.error_code || String(res.status), json.error_message || `Plaid request failed (${res.status})`, json.request_id);
    }
    return json as T;
  }

  return {
    async createLinkToken({ userId, accessToken }) {
      const body: Record<string, unknown> = {
        client_name: 'Finance Pro',
        language: 'en',
        country_codes: cfg.countryCodes,
        user: { client_user_id: userId },
      };
      if (accessToken) {
        // Update mode: re-authenticate an existing connection (no `products`).
        body.access_token = accessToken;
      } else {
        body.products = ['transactions'];
        body.transactions = { days_requested: cfg.daysRequested };
      }
      if (cfg.redirectUri) body.redirect_uri = cfg.redirectUri;
      const r = await call<{ link_token: string }>('/link/token/create', body);
      return r.link_token;
    },
    exchangePublicToken: (publicToken) => call('/item/public_token/exchange', { public_token: publicToken }),
    getAccounts: (access_token) => call('/accounts/get', { access_token }),
    async getInstitutionName(institutionId) {
      try {
        const r = await call<{ institution: { name: string } }>('/institutions/get_by_id', { institution_id: institutionId, country_codes: cfg.countryCodes });
        return r.institution.name;
      } catch { return null; }
    },
    syncTransactions: (access_token, cursor) =>
      call('/transactions/sync', { access_token, ...(cursor ? { cursor } : {}), count: 500, options: { include_personal_finance_category: true } }),
    async removeItem(access_token) { await call('/item/remove', { access_token }); },
  };
}
