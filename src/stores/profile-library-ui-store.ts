import { create } from "zustand";

import type { LibraryChip } from "@/lib/profile-library";

export type ProfilesSegment = "library" | "setup";

export type ChangeView = "this-save" | "going-back";

/** Ids only: the History itself is derived from the library on every render. */
export type OpenHistory = {
  changeView: ChangeView;
  recordId: string;
  selectedId: string;
};

type ProfileLibraryUiState = {
  chip: LibraryChip;
  history: OpenHistory | null;
  removedId: string | null;
  selectRemoved: (id: string | null) => void;
  segment: ProfilesSegment;
  selectedRecordId: string | null;
  /** Closes History, selecting `recordId` in the Library when given. */
  closeHistory: (recordId: string | null) => void;
  openHistory: (recordId: string, selectedId?: string) => void;
  selectHistoryEntry: (selectedId: string) => void;
  selectRecord: (recordId: string) => void;
  setChangeView: (changeView: ChangeView) => void;
  setChip: (chip: LibraryChip) => void;
  setSegment: (segment: ProfilesSegment) => void;
};

/**
 * Survives leaving the Profiles tab, but not a reload. A null selection means "follow the loaded
 * profile".
 */
export const useProfileLibraryUiStore = create<ProfileLibraryUiState>((set) => ({
  chip: "all",
  history: null,
  removedId: null,
  selectRemoved: (removedId) => set({ removedId }),
  segment: "library",
  selectedRecordId: null,
  closeHistory: (recordId) =>
    set(
      recordId ? { history: null, selectedRecordId: recordId, removedId: null } : { history: null },
    ),
  openHistory: (recordId, selectedId = recordId) =>
    set({ history: { changeView: "this-save", recordId, selectedId } }),
  selectHistoryEntry: (selectedId) =>
    set((state) => (state.history ? { history: { ...state.history, selectedId } } : {})),
  selectRecord: (selectedRecordId) => set({ selectedRecordId, removedId: null, history: null }),
  setChangeView: (changeView) =>
    set((state) => (state.history ? { history: { ...state.history, changeView } } : {})),
  setChip: (chip) => set({ chip }),
  setSegment: (segment) => set({ segment }),
}));
