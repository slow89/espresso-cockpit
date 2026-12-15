import { useEffect } from "react";

import type { ProfileLibraryView } from "@/components/profile-library/use-profile-library";
import { useProfileWorkflow } from "@/components/profile-library/use-profile-workflow";
import {
  isLoadedDraft,
  openEditDraft,
  rebaseAfterTrial,
  trialProfile,
  type ProfileDraft,
} from "@/lib/profile-draft";
import { findBlockingProblem } from "@/lib/profile-flags";
import { hasWorkingChanges, removedLoadedRecord } from "@/lib/profile-library";
import { reconcileDraft } from "@/lib/profile-reconciliation";
import { getSaveDecision } from "@/lib/profile-save";
import { useSaveProfileMutation } from "@/rest/queries";
import { useProfileDraftStore } from "@/stores/profile-draft-store";
import { useProfileLibraryUiStore } from "@/stores/profile-library-ui-store";

type Intent = "trial" | "save" | "save-and-use";

export function useDialIn(current: ProfileDraft, view: ProfileLibraryView) {
  const { link, loaded } = view;
  const library = view.isRead ? view.library : null;
  const source = current.kind === "edit" ? library?.recordById(current.source.recordId) : undefined;
  const isLoaded = isLoadedDraft(
    current,
    link,
    loaded,
    removedLoadedRecord(view.library, link, loaded),
  );
  const revertWrites = hasWorkingChanges(link, loaded);
  const {
    mutation: workflow,
    request,
    expected,
    confirm,
    blockedReason,
  } = useProfileWorkflow(view, { replaces: !isLoaded });
  const saveMutation = useSaveProfileMutation();
  const save = getSaveDecision(library, current);
  const locked = view.editing.disabled || workflow.isPending || saveMutation.isPending;
  // Our own Save and trial update the query caches before they rebase the draft.
  const change = locked ? null : reconcileDraft(current, view);
  const pending = locked || change !== null;
  const wasMerged = useProfileDraftStore((state) => state.mergedBase === current.base);

  // Only automatic updates cross from the query cache to the persisted draft. A newer edit wins.
  useEffect(() => {
    if (
      !change ||
      change.kind === "conflict" ||
      useProfileDraftStore.getState().current !== current
    )
      return;
    useProfileDraftStore.setState({
      current: change.next,
      mergedBase: change.kind === "merged" ? change.next.base : undefined,
    });
  }, [change, current]);

  async function run(intent: Intent) {
    const shouldLoad = isLoaded || intent !== "save";
    if (pending || !library || (shouldLoad && blockedReason)) return;
    if (useProfileDraftStore.getState().current !== current) return;

    workflow.reset();
    if (intent === "trial") {
      if (findBlockingProblem(current.draft)) return;

      const profile = trialProfile(current, source);
      const written = await workflow
        .mutateAsync({ expected, kind: "trial", profile })
        .catch(() => null);
      const store = useProfileDraftStore.getState();
      if (written && store.current) {
        store.openDraft(rebaseAfterTrial(store.current, current, written.profile ?? profile));
      }
      return;
    }

    if (save.kind === "blocked") return;
    const outcome = await saveMutation
      .mutateAsync({ decision: save, library, savedFrom: current.draft })
      .catch(() => null);
    if (outcome?.kind !== "saved") return;

    useProfileDraftStore.getState().completeSave(current, outcome.record);
    const ui = useProfileLibraryUiStore.getState();
    if (save.kind === "create-profile" || save.kind === "create-fork") {
      ui.setChip("all");
    }
    ui.selectRecord(outcome.record.id);
    if (shouldLoad) {
      workflow.mutate({ expected, kind: "after-save", profile: outcome.record.profile });
    }
  }

  async function revert() {
    if (!isLoaded || !link.record || pending) return;

    workflow.reset();
    saveMutation.reset();
    if (revertWrites) {
      if (blockedReason) return;
      const written = await workflow
        .mutateAsync({ expected, kind: "revert", profile: link.record.profile })
        .catch(() => null);
      if (!written) return;
    }

    const store = useProfileDraftStore.getState();
    if (store.current?.draft === current.draft) {
      store.openDraft(openEditDraft(null, link.record));
    }
  }

  return {
    source,
    isLoaded,
    save,
    saveMutation,
    conflict: change?.kind === "conflict" ? change : null,
    wasMerged,
    blockedReason,
    error:
      workflow.error &&
      (workflow.variables?.kind === "after-save"
        ? "Saved, but the profile wasn't loaded. " + workflow.error.message
        : workflow.error.message),
    confirm:
      confirm && change?.kind === "conflict"
        ? { ...confirm, blockedReason: "Resolve the changes in the editor first." }
        : confirm,
    isReverting: workflow.isPending && workflow.variables.kind === "revert",
    actions: {
      isSaving: pending,
      isSaveDisabled:
        save.kind === "blocked" ||
        pending ||
        link.status === "unknown" ||
        (isLoaded && Boolean(blockedReason)),
      isTrialDisabled: pending || Boolean(blockedReason || findBlockingProblem(current.draft)),
      isSaveAndUseDisabled: pending || Boolean(blockedReason) || save.kind === "blocked",
      isRevertDisabled: pending || (revertWrites && Boolean(blockedReason)),
      onRevert: isLoaded && link.record ? revert : undefined,
      onSave: () => void run("save"),
      onSaveAndUse: () => request(() => void run("save-and-use")),
      onTrial: () => request(() => void run("trial")),
      onDiscard: () => {
        workflow.reset();
        saveMutation.reset();
        useProfileDraftStore.getState().discardChanges();
      },
    },
  };
}
