import { api } from "./client";
import type { Repayment, RepaymentUpdate, SyntheticRepayment } from "../types/repayment";

export const fetchRepayments = () => api.get<Repayment[]>("/repayments");

export const fetchSyntheticRepayments = () =>
  api.get<SyntheticRepayment[]>("/repayments/synthetic");

export const syncSyntheticRepayments = (month: string) =>
  api.post<SyntheticRepayment[]>("/repayments/synthetic/sync", { month });

export const deleteSyntheticRepayments = (month: string) =>
  api.del(`/repayments/synthetic/${month}`);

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
