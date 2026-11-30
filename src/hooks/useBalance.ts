import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  fetchBalance,
  saveBalance,
  fetchAccountBalances,
  fetchBalanceHistory,
  type BalanceValues,
} from "../api/balance";

export function useBalance(month: string) {
  return useQuery({
    queryKey: ["balance", month],
    queryFn: () => fetchBalance(month),
    enabled: !!month,
  });
}

/** Balances at the end of `day` (null skips the fetch). Past days never change. */
export function useBalanceHistory(day: string | null) {
  return useQuery({
    queryKey: ["account-balances", "history", day],
    queryFn: () => fetchBalanceHistory(day!),
    enabled: !!day,
    staleTime: 60 * 60_000,
  });
}

/** Live per-account balances, refreshed daily by an external job. */
export function useAccountBalances() {
  return useQuery({
    queryKey: ["account-balances"],
    queryFn: fetchAccountBalances,
  });
}

export function useSaveBalance(month: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (values: BalanceValues) => saveBalance(month, values),
    // One at a time: the server rewrites the whole balances blob, so two in
    // flight could land out of order and lose the later edit.
    scope: { id: "balance" },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["balance", month] }),
  });
}
