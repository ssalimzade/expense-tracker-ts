import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  fetchDirectDebits,
  fetchParitySettings,
  saveDirectDebits,
  saveParitySettings,
  type DirectDebit,
  type ParitySettings,
} from "../api/plan";

const PARITY_KEY = ["parity-settings"];

export function useParitySettings() {
  return useQuery({ queryKey: PARITY_KEY, queryFn: fetchParitySettings });
}

/**
 * Change the parity settings with an updater, applied to whatever the cache
 * holds when the change runs — so two quick taps (sort one row, then another)
 * both land instead of the second overwriting the first. Saves run one at a
 * time and each sends the whole, latest blob.
 */
export function useUpdateParitySettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (_update: (s: ParitySettings) => ParitySettings) => {
      const latest = qc.getQueryData<ParitySettings>(PARITY_KEY);
      if (!latest) throw new Error("Settings not loaded");
      return saveParitySettings(latest);
    },
    mutationKey: PARITY_KEY,
    scope: { id: "parity-settings" },
    onMutate: async (update) => {
      await qc.cancelQueries({ queryKey: PARITY_KEY });
      const prev = qc.getQueryData<ParitySettings>(PARITY_KEY);
      // Never write on top of settings that haven't loaded — it would wipe them.
      if (prev) qc.setQueryData(PARITY_KEY, update(prev));
    },
    meta: { error: "Couldn't save" },
    // Refetch only after the last queued save: refetching between saves would
    // overwrite later changes' optimistic state before their own save sends it.
    onSettled: () => {
      if (qc.isMutating({ mutationKey: PARITY_KEY }) <= 1) return qc.invalidateQueries({ queryKey: PARITY_KEY });
    },
  });
}

export function useDirectDebits() {
  return useQuery({ queryKey: ["direct-debits"], queryFn: fetchDirectDebits });
}

export function useSaveDirectDebits() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (list: DirectDebit[]) => saveDirectDebits(list),
    mutationKey: ["direct-debits"],
    scope: { id: "direct-debits" },
    onMutate: async (list) => {
      await qc.cancelQueries({ queryKey: ["direct-debits"] });
      qc.setQueryData(["direct-debits"], list);
    },
    meta: { error: "Couldn't save direct debits" },
    // Refetch only after the last queued save, like the parity settings: a
    // refetch between saves would undo the later change on screen.
    onSettled: () => {
      if (qc.isMutating({ mutationKey: ["direct-debits"] }) <= 1) return qc.invalidateQueries({ queryKey: ["direct-debits"] });
    },
  });
}
