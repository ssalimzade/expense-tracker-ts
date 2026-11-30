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

/** Live per-account balances, refreshed daily by an external job. */
/** Balances at the end of `day` (null skips the fetch). Past days never change. */
export function useBalanceHistory(day: string | null) {
  return useQuery({
    queryKey: ["account-balances", "history", day],
    queryFn: () => fetchBalanceHistory(day!),
    enabled: !!day,
    staleTime: 60 * 60_000,
  });
}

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
    onSuccess: () => qc.invalidateQueries({ queryKey: ["balance", month] }),
  });
}
