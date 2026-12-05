import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { api, qs } from './api';
import { toast, useShowIncome } from './store';
import type { AccountsResponse, BudgetsResponse, Category, Dashboard, ForecastData, Goal, Insight, PlanData, Recurring, Rule, SessionData, Upcoming } from './types';

export const useSession = () => useQuery({ queryKey: ['session'], queryFn: () => api.get<SessionData>('/session'), staleTime: 60_000 });
export const useAccounts = () => useQuery({ queryKey: ['accounts'], queryFn: () => api.get<AccountsResponse>('/accounts') });
export const useCategories = () => {
  const show = useShowIncome();
  return useQuery({ queryKey: ['categories'], queryFn: () => api.get<Category[]>('/categories'), staleTime: 60_000, select: (d) => (show ? d : d.filter((c) => c.kind !== 'income')) });
};
export const useRules = () => useQuery({ queryKey: ['rules'], queryFn: () => api.get<Rule[]>('/rules') });
export const useBudgets = (month?: string) => useQuery({ queryKey: ['budgets', month], queryFn: () => api.get<BudgetsResponse>('/budgets' + qs({ month })) });
export const useGoals = () => useQuery({ queryKey: ['goals'], queryFn: () => api.get<Goal[]>('/goals') });
export const useRecurring = () => useQuery({ queryKey: ['recurring'], queryFn: () => api.get<{ items: Recurring[]; totals: { bills: number; subscriptions: number; income: number } }>('/recurring') });
export const useUpcoming = (days: number) => {
  const show = useShowIncome();
  return useQuery({ queryKey: ['upcoming', days], queryFn: () => api.get<Upcoming[]>(`/recurring/upcoming?days=${days}`), select: (d) => (show ? d : d.filter((u) => u.kind !== 'income')) });
};
export const useDashboards = () => useQuery({ queryKey: ['dashboards'], queryFn: () => api.get<{ dashboards: Dashboard[]; templates: { key: string; name: string; widgets: number }[] }>('/dashboards') });

/** GET helper with params baked into the key. */
export function useApi<T>(path: string, params: Record<string, any> = {}, enabled = true) {
  const url = path + qs(params);
  return useQuery({ queryKey: [path, params], queryFn: () => api.get<T>(url), enabled, placeholderData: keepPreviousData });
}

/** Mutation that reports errors as toasts and refreshes the data it touches. */
export function useAction<TVars = void, TData = unknown>(fn: (v: TVars) => Promise<TData>, o: { invalidate?: QueryKey[]; success?: string; onSuccess?: (d: TData, v: TVars) => void } = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (d, v) => {
      // Financial data is interdependent (a recategorised transaction moves budgets, charts, stats), so refresh broadly by default.
      if (o.invalidate) o.invalidate.forEach((k) => qc.invalidateQueries({ queryKey: k }));
      else qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'session' });
      if (o.success) toast.success(o.success);
      o.onSuccess?.(d, v);
    },
    onError: (e: Error) => toast.error(e.message),
  });
}

export const usePlan = (date?: string) => useQuery({ queryKey: ['plan', date], queryFn: () => api.get<PlanData>('/plan' + qs({ date })), placeholderData: keepPreviousData });
export const useInsights = () => useQuery({ queryKey: ['insights'], queryFn: () => api.get<Insight[]>('/analytics/insights'), staleTime: 30_000 });
export const useForecast = (days = 60) => useQuery({ queryKey: ['forecast', days], queryFn: () => api.get<ForecastData>(`/analytics/forecast?days=${days}`) });
