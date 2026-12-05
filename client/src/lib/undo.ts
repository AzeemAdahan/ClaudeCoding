import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import { toast } from './store';

/** Delete transactions right away and offer Undo in the toast for a few seconds. */
export function useDeleteTx(onDone?: () => void) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'session' });
  return useMutation({
    mutationFn: (ids: number[]) => ids.length === 1
      ? api.del<{ undo: string | null }>(`/transactions/${ids[0]}`)
      : api.post<{ undo: string | null; changed: number }>('/transactions/bulk', { ids, action: 'delete' }),
    onSuccess: (r, ids) => {
      refresh();
      onDone?.();
      const text = ids.length === 1 ? 'Deleted' : `Deleted ${ids.length} transactions`;
      if (!r.undo) { toast.success(text); return; }
      toast.action(text, 'Undo', async () => {
        try { await api.post('/transactions/undo-delete', { token: r.undo }); refresh(); toast.success('Brought it back'); }
        catch (e) { toast.error((e as Error).message); }
      });
    },
    onError: (e: Error) => toast.error(e.message),
  });
}
