/** Shared SQL fragments. A transaction with no category counts as spending (out) or income (in). */
export const KIND = `coalesce(c.kind, case when t.amount < 0 then 'expense' else 'income' end)`;
export const TX_FROM = `transactions t join accounts a on a.id = t.account_id left join categories c on c.id = t.category_id`;
export const TX_OK = `t.user_id = ? and t.excluded = 0 and a.is_hidden = 0`;
