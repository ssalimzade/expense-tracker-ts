import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  fetchDirectDebits,
  fetchParitySettings,
  saveDirectDebits,
  saveParitySettings,
  type DirectDebit,
  type ParitySettings,
} from "../api/plan";

export function useParitySettings() {
  return useQuery({ queryKey: ["parity-settings"], queryFn: fetchParitySettings });
}

export function useSaveParitySettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (s: ParitySettings) => saveParitySettings(s),
    // Optimistic: the tick should land the moment it's pressed.
    onMutate: (s) => qc.setQueryData(["parity-settings"], s),
    meta: { error: "Couldn't save" },
    onSettled: () => qc.invalidateQueries({ queryKey: ["parity-settings"] }),
  });
}

export function useDirectDebits() {
  return useQuery({ queryKey: ["direct-debits"], queryFn: fetchDirectDebits });
}

export function useSaveDirectDebits() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (list: DirectDebit[]) => saveDirectDebits(list),
    onMutate: (list) => qc.setQueryData(["direct-debits"], list),
    meta: { error: "Couldn't save direct debits" },
    onSettled: () => qc.invalidateQueries({ queryKey: ["direct-debits"] }),
  });
}
