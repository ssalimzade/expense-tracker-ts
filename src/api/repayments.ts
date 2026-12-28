import { api } from "./client";
import type { Repayment, RepaymentUpdate, SyntheticRepayment } from "../types/repayment";

export const fetchRepayments = () => api.get<Repayment[]>("/repayments");

export const fetchSyntheticRepayments = () =>
  api.get<SyntheticRepayment[]>("/repayments/synthetic");

/**
 * Push a month. Overwriting one already pushed needs `replace` plus `expect`,
 * the totals the user confirmed; the server refuses if they no longer match.
 */
export const syncSyntheticRepayments = (
  month: string,
  replace?: { expect: Record<string, number> },
) =>
  api.post<SyntheticRepayment[]>("/repayments/synthetic/sync", {
    month,
    replace: !!replace,
    expect: replace?.expect,
  });

/** What syncing `month` would push now, per category — read-only. */
export const previewSyntheticRepayments = (month: string) =>
  api.get<{ month: string; totals: Record<string, number> }>(
    `/repayments/synthetic/preview/${month}`,
  );

export const deleteSyntheticRepayments = (month: string) =>
  api.del(`/repayments/synthetic/${month}?confirm=1`);

export const fetchRepaymentCategories = () =>
  api.get<string[]>("/repayment-categories");

export const addRepaymentCategory = (name: string) =>
  api.post<string[]>("/repayment-categories", { name });

export const saveRepayment = (update: RepaymentUpdate) =>
  api.post<Repayment>("/repayments", update);

export const deleteRepayment = (id: string) =>
  api.del(`/repayments/${id}`);

/** Due-date popup ticks: due date → `<repayment id>:<split>` keys. Mirrors `lib/repaymentTicks.ts`. */
export type RepaymentTicks = Record<string, string[]>;

export const fetchRepaymentTicks = () => api.get<RepaymentTicks>("/repayment-ticks");

export const saveRepaymentTicks = (t: RepaymentTicks) => api.put<RepaymentTicks>("/repayment-ticks", t);

export const restoreRepayment = (id: string) =>
  api.post(`/repayments/${id}/restore`, {});
