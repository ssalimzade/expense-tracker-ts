import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  fetchRepayments,
  saveRepayment,
  deleteRepayment,
  restoreRepayment,
  fetchSyntheticRepayments,
  syncSyntheticRepayments,
  previewSyntheticRepayments,
  deleteSyntheticRepayments,
  fetchRepaymentCategories,
  addRepaymentCategory,
  fetchRepaymentTicks,
  saveRepaymentTicks,
  type RepaymentTicks,
} from "../api/repayments";
import type { RepaymentUpdate } from "../types/repayment";

const TICKS_KEY = ["repayment-ticks"];

export function useRepaymentTicks() {
  return useQuery({ queryKey: TICKS_KEY, queryFn: fetchRepaymentTicks });
}

/**
 * Tick or untick one split on a due date. Applied to the cached blob first so
 * quick taps all land; saves run one at a time, each sending the latest blob.
 */
export function useToggleRepaymentTick() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (_v: { date: string; key: string }) => {
      const latest = qc.getQueryData<RepaymentTicks>(TICKS_KEY);
      if (!latest) throw new Error("Ticks not loaded");
      return saveRepaymentTicks(latest);
    },
    mutationKey: TICKS_KEY,
    scope: { id: "repayment-ticks" },
    onMutate: async ({ date, key }) => {
      await qc.cancelQueries({ queryKey: TICKS_KEY });
      const prev = qc.getQueryData<RepaymentTicks>(TICKS_KEY);
      // Never write on top of ticks that haven't loaded — it would wipe them.
      if (!prev) return;
      const on = prev[date] ?? [];
      const nextForDate = on.includes(key) ? on.filter((k) => k !== key) : [...on, key];
      const next = { ...prev };
      if (nextForDate.length) next[date] = nextForDate;
      else delete next[date];
      qc.setQueryData(TICKS_KEY, next);
    },
    meta: { error: "Couldn't save tick" },
    // Refetch only after the last queued save: refetching between saves would
    // overwrite later taps' optimistic ticks before their own save sends them.
    onSettled: () => {
      if (qc.isMutating({ mutationKey: TICKS_KEY }) <= 1) return qc.invalidateQueries({ queryKey: TICKS_KEY });
    },
  });
}

export function useRepayments() {
  return useQuery({
    queryKey: ["repayments"],
    queryFn: fetchRepayments,
  });
}

export function useSyntheticRepayments() {
  return useQuery({
    queryKey: ["repayments", "synthetic"],
    queryFn: fetchSyntheticRepayments,
  });
}

/** What syncing `month` would push now — fetched only while a confirm is open. */
export function useSyntheticPreview(month: string | null) {
  return useQuery({
    queryKey: ["repayments", "synthetic", "preview", month],
    queryFn: () => previewSyntheticRepayments(month as string),
    enabled: month !== null,
    staleTime: 0,
    gcTime: 0,
  });
}

/** The server's reason for a refusal ("… is locked"), else the fallback. */
const refusal = (e: unknown, fallback: string): Error => {
  const m = e instanceof Error ? /^409 [^:]*: (.*)$/s.exec(e.message) : null;
  if (m) {
    try {
      const detail = JSON.parse(m[1])?.detail;
      if (typeof detail === "string") return new Error(detail);
    } catch {
      /* not JSON: fall through */
    }
  }
  return new Error(fallback);
};

export function useSyncSyntheticRepayments() {
  const qc = useQueryClient();
  return useMutation({
    // `expect` = the totals the user confirmed; given only when replacing.
    mutationFn: ({ month, expect }: { month: string; expect?: Record<string, number> }) =>
      syncSyntheticRepayments(month, expect ? { expect } : undefined).catch((e) => {
        throw refusal(e, "Couldn't sync repayments");
      }),
    meta: { success: "Synced to Monzo" },
    onSettled: () => qc.invalidateQueries({ queryKey: ["repayments", "synthetic"] }),
  });
}

export function useDeleteSyntheticRepayments() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (month: string) =>
      deleteSyntheticRepayments(month).catch((e) => {
        throw refusal(e, "Couldn't remove entries");
      }),
    meta: { success: "Removed from Monzo" },
    onSettled: () => qc.invalidateQueries({ queryKey: ["repayments", "synthetic"] }),
  });
}

export function useRepaymentCategories() {
  return useQuery({
    queryKey: ["repayment-categories"],
    queryFn: fetchRepaymentCategories,
  });
}

export function useAddRepaymentCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => addRepaymentCategory(name),
    meta: { success: "Category added", error: "Couldn't add category" },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["repayment-categories"] }),
  });
}

export function useSaveRepayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (update: RepaymentUpdate) => saveRepayment(update),
    meta: { success: "Repayment saved", error: "Couldn't save repayment" },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["repayments"] }),
  });
}

export function useDeleteRepayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteRepayment(id),
    meta: { success: "Repayment deleted", error: "Couldn't delete repayment" },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["repayments"] }),
  });
}

export function useRestoreRepayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => restoreRepayment(id),
    meta: { success: "Repayment restored", error: "Couldn't restore repayment" },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["repayments"] }),
  });
}
