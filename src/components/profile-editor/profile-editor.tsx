import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Toaster } from "sonner";

import { useProfileRemoval } from "@/components/profile-library/use-profile-removal";
import { useProfileLibrary } from "@/components/profile-library/use-profile-library";
import { forkDraft } from "@/lib/profile-creation";
import {
  getSelectedStepIndex,
  getTextFieldLock,
  hasUnsavedChanges,
  type ProfileDraft,
} from "@/lib/profile-draft";
import { isLinkedRecord } from "@/lib/profile-library";
import { describeCollision, getSaveDecision } from "@/lib/profile-save";
import type { ProfileFieldKey } from "@/lib/profile-settings";
import { isStepFieldShown, type StepFieldKey } from "@/lib/profile-step";
import { restoreBlocker } from "@/lib/profile-titles";
import { PROFILE_EDITOR_TOASTER_ID } from "@/lib/toast";
import { getProfileTitle } from "@/lib/workflow-utils";
import { useBridgeSettingsQuery, useSaveProfileMutation } from "@/rest/queries";
import { useProfileDraftStore } from "@/stores/profile-draft-store";
import { useProfileLibraryUiStore } from "@/stores/profile-library-ui-store";

import { EditorHeader } from "./editor-header";
import { EditorRuler } from "./editor-ruler";
import { EditorMessageStrip, type EditorMessage } from "./editor-message-strip";
import { ProfileSettingsPanel } from "./profile-settings-panel";
import { revealStep } from "./reveal-step";
import { StepChart } from "./step-chart";
import { StepList } from "./step-list";
import { StepPanel, type EditorPanel } from "./step-panel";
import { EditorTextSheet, type SheetTarget } from "./text-sheet";

interface ProfileEditorProps {
  current: ProfileDraft;
}

/** The full-screen editor over the nav. It shows the one Profile Draft and never names a profile. */
export function ProfileEditor({ current }: ProfileEditorProps) {
  const navigate = useNavigate();
  const view = useProfileLibrary();
  const openDraft = useProfileDraftStore((state) => state.openDraft);
  const completeSave = useProfileDraftStore((state) => state.completeSave);
  const discardChanges = useProfileDraftStore((state) => state.discardChanges);
  const selectStep = useProfileDraftStore((state) => state.selectStep);
  const setStepName = useProfileDraftStore((state) => state.setStepName);
  const setTextField = useProfileDraftStore((state) => state.setTextField);
  const selectRecord = useProfileLibraryUiStore((state) => state.selectRecord);
  const removal = useProfileRemoval(view.library);
  const saveMutation = useSaveProfileMutation();
  const { data: bridgeSettings } = useBridgeSettingsQuery();
  // Temporary interaction state: what the panel shows, which value the ruler is bound to on a Step
  // and in Profile settings, and what the text sheet is open on.
  const [panel, setPanel] = useState<EditorPanel>("step");
  const [boundField, setBoundField] = useState<StepFieldKey>("target");
  const [boundProfileField, setBoundProfileField] = useState<ProfileFieldKey>("tank_temperature");
  const [sheet, setSheet] = useState<SheetTarget | null>(null);
  const selectedStep = current.draft.steps?.[getSelectedStepIndex(current)];
  // A value that's been turned off, or that this Step doesn't show, hands the ruler to the target.
  const boundStepField =
    selectedStep && isStepFieldShown(selectedStep, boundField) ? boundField : "target";
  const library = view.isRead ? view.library : null;
  const source = current.kind === "edit" ? library?.recordById(current.source.recordId) : undefined;
  const isLoaded = Boolean(source && isLinkedRecord(view.link, source));
  const lockReason = getTextFieldLock(library, current);
  const save = getSaveDecision(library, current);
  const messages = [
    view.error ? { text: view.error.message, tone: "error" } : null,
    ...describeSaveResult(),
    current.kind === "edit" && library?.classOf(current.source.recordId) === "removed"
      ? { text: `${current.source.title} was removed. Save makes a new profile.`, tone: "warning" }
      : null,
    lockReason ? { text: lockReason, tone: "muted" } : null,
    saveMutation.isPending ? { text: "Save: saving…", tone: "muted" } : null,
    save.kind === "blocked" ? { text: save.reason, tone: "muted" } : null,
  ].filter((message): message is EditorMessage => message != null);

  /**
   * What the last Save found. A failure or a collision applies while the draft is still what was
   * saved, and a failed hide until the next Save, since it's about the library rather than the draft.
   */
  function describeSaveResult(): EditorMessage[] {
    const { data, error, variables } = saveMutation;
    const isSameDraft = variables?.savedFrom === current.draft;

    if (error && isSameDraft) {
      return [{ text: error.message, tone: "error" }];
    }

    if (data?.kind === "collision" && isSameDraft) {
      const { collision } = data;
      let action: EditorMessage["action"];
      if (collision.kind === "visible") {
        action = { label: "Open", onClick: () => openInLibrary(collision.record.id) };
      } else if (library?.classOf(collision.record.id) === "removed" && !removal.isPending) {
        const holder = restoreBlocker(library, collision.record);
        if (holder) {
          return [
            { action: { label: "Restore" }, text: describeCollision(collision), tone: "warning" },
            {
              action: {
                label: "Open",
                onClick: () => {
                  useProfileLibraryUiStore.getState().setChip("all");
                  openInLibrary(holder.id);
                },
              },
              text: `Another profile is titled ${getProfileTitle(holder.profile)}. Rename it first.`,
              tone: "warning",
            },
          ];
        }
        action = {
          label: "Restore",
          onClick: () =>
            removal.mutate(
              { action: "restore", record: collision.record },
              { onSuccess: () => void navigate({ to: "/workflows" }) },
            ),
        };
      }

      return [{ action, text: describeCollision(collision), tone: "warning" }];
    }

    if (data?.kind === "saved" && data.bothVisible && current.base === data.record.profile) {
      return [
        {
          text: "Saved, but the earlier version couldn't be hidden. Both versions are now visible.",
          tone: "warning",
        },
      ];
    }

    return [];
  }

  function openInLibrary(recordId: string) {
    selectRecord(recordId);
    void navigate({ to: "/workflows" });
  }

  async function handleSave() {
    if (save.kind === "blocked" || !library) {
      return;
    }

    // Awaited rather than given to `mutate` callbacks, which don't run if the operator leaves the
    // editor before the Bridge answers. A failure is shown from the mutation's `error`.
    const savedFrom = current;
    const outcome = await saveMutation
      .mutateAsync({ decision: save, library, savedFrom: savedFrom.draft })
      .catch(() => null);

    if (outcome?.kind === "saved") {
      completeSave(savedFrom, outcome.record);
      if (save.kind === "create-profile" || save.kind === "create-fork") {
        useProfileLibraryUiStore.getState().setChip("all");
      }
      selectRecord(outcome.record.id);
    }
  }

  function handleDiscard() {
    saveMutation.reset();
    discardChanges();
  }

  function handleSheetDone(text: string) {
    if (sheet?.kind === "profile") {
      setTextField(sheet.field, text);
    } else if (sheet?.kind === "step-name") {
      setStepName(sheet.stepKey, text);
    }

    setSheet(null);
  }

  function showStep(stepKey: string) {
    selectStep(stepKey);
    setPanel("step");
    revealStep(stepKey);
  }

  return (
    <div
      className="fixed inset-x-0 top-0 z-40 flex h-[var(--app-viewport-height)] flex-col bg-shell"
      data-testid="profile-editor"
    >
      <EditorHeader
        badges={{
          kind: current.kind,
          isBundled: Boolean(source?.isDefault),
          differsFromSaved: isLoaded && view.link.status === "differs",
          isLoaded,
          isUnsaved: hasUnsavedChanges(current),
        }}
        draft={current.draft}
        isSaving={saveMutation.isPending}
        isSaveDisabled={save.kind === "blocked" || saveMutation.isPending}
        isTitleLocked={Boolean(lockReason)}
        onDiscard={handleDiscard}
        onEditTitle={() => setSheet({ field: "title", kind: "profile" })}
        onSave={handleSave}
        onSaveAsNew={library ? () => openDraft(forkDraft(current, library)) : undefined}
      />
      <EditorMessageStrip messages={messages} />

      <div className="grid min-h-0 flex-1 grid-cols-[236px_minmax(0,1fr)]">
        <StepList
          current={current}
          onSelectStep={showStep}
          onShowProfileSettings={() => setPanel("profile")}
          panel={panel}
        />
        <div
          className="flex min-h-0 min-w-0 flex-col gap-1 overflow-y-auto px-2 py-1.5"
          data-testid="editor-panel"
        >
          <StepChart current={current} onSelectStep={showStep} />
          {panel === "profile" ? (
            <ProfileSettingsPanel
              boundField={boundProfileField}
              draft={current.draft}
              isLocked={Boolean(lockReason)}
              onBindField={setBoundProfileField}
              onEdit={(field) => setSheet({ field, kind: "profile" })}
            />
          ) : (
            <StepPanel
              boundField={boundStepField}
              current={current}
              isFullGatewayMode={bridgeSettings?.gatewayMode === "full"}
              onBindField={setBoundField}
              onEditName={(stepKey) => setSheet({ kind: "step-name", stepKey })}
            />
          )}
        </div>
      </div>

      <EditorRuler
        current={current}
        target={
          panel === "profile"
            ? { field: boundProfileField, kind: "profile" }
            : { field: boundStepField, kind: "step" }
        }
      />

      {/* Above the ruler and right of the Step list, so a toast covers neither one's buttons. */}
      <Toaster
        id={PROFILE_EDITOR_TOASTER_ID}
        offset={{ bottom: "7.75rem", right: "0.5rem" }}
        position="bottom-right"
        toastOptions={{ unstyled: true }}
      />

      {sheet ? (
        <EditorTextSheet
          current={current}
          key={sheet.kind === "profile" ? sheet.field : `step-${sheet.stepKey}`}
          library={library}
          onClose={() => setSheet(null)}
          onDone={handleSheetDone}
          target={sheet}
        />
      ) : null}
    </div>
  );
}
