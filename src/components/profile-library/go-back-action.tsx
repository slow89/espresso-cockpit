import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";

import { openEditDraft, type ProfileDraft } from "@/lib/profile-draft";
import { formatHistoryDay, versionBlocker } from "@/lib/profile-history";
import { getCreatedAtMs, isLinkedRecord } from "@/lib/profile-library";
import { showProfileToast } from "@/lib/toast";
import { getProfileTitle } from "@/lib/workflow-utils";
import { createBridgeClient } from "@/rest/client";
import { switchVersion, type VersionChange } from "@/rest/profile-commands";
import {
  applyProfileWrite,
  getGatewayOrigin,
  profilesQueryOptions,
  workflowQueryOptions,
} from "@/rest/queries";
import type { ProfileRecord } from "@/rest/types";
import { useProfileDraftStore } from "@/stores/profile-draft-store";
import { useProfileLibraryUiStore } from "@/stores/profile-library-ui-store";

import { actionButtonClassName } from "./action-button";
import { DiscardConfirmDialog } from "./discard-confirm-dialog";
import { LibraryWriteButton } from "./library-write-button";
import type { ProfileLibraryView } from "./use-profile-library";
import { useProfileWorkflow } from "./use-profile-workflow";

interface GoBackProps {
  view: ProfileLibraryView;
  current: ProfileRecord;
  target: ProfileRecord;
  collisionDraft?: ProfileDraft;
}

function selectVersion(id: string) {
  const ui = useProfileLibraryUiStore.getState();
  ui.setChip("all");
  ui.selectRecord(id);
}

export function GoBackAction({ view, current, target, collisionDraft }: GoBackProps) {
  const navigate = useNavigate();
  const cache = useQueryClient();
  const isLoaded = isLinkedRecord(view.link, current);
  const workflow = useProfileWorkflow(view, { replaces: true });
  const { expected, confirm } = workflow;
  const { origin } = expected;
  const profiles = profilesQueryOptions(origin).queryKey;
  const mutationKey = [...profiles, "switch-version"];
  const pending = useIsMutating({ mutationKey }) > 0;
  const blocker = versionBlocker(view.library, current, target);
  const reason =
    blocker?.reason ?? (isLoaded || view.link.status === "unknown" ? workflow.blockedReason : null);

  const change = useMutation({
    mutationKey,
    networkMode: "always",
    mutationFn: async (input: VersionChange & { expected: typeof expected }) => {
      const check = () => {
        if (getGatewayOrigin() !== origin) throw new Error("The Bridge changed. Reopen History.");
        if (isLoaded) workflow.assertWritable(input.expected);
      };
      check();
      const { record, hidden } = await switchVersion(
        createBridgeClient(origin),
        input,
        isLoaded ? input.expected.loaded : undefined,
        check,
      );
      cache.setQueryData(
        profiles,
        (records) =>
          records && applyProfileWrite(records, record, hidden ? input.current.id : null),
      );
      if (isLoaded) {
        try {
          await workflow.mutation.mutateAsync({
            expected: input.expected,
            kind: "go-back",
            profile: record.profile,
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : "";
          throw new Error(
            `${hidden ? "Version changed" : "Both versions are now visible"}, but the profile wasn't loaded. ${message}`,
          );
        }
      }
      return { record, hidden };
    },
    onSettled: () => cache.invalidateQueries({ queryKey: profiles }),
    onError: (error) => showProfileToast(error.message),
    onSuccess: ({ record, hidden }, input) => {
      if (getGatewayOrigin() !== origin) return;
      selectVersion(record.id);
      if (collisionDraft && !input.undo) {
        const draft = useProfileDraftStore.getState();
        if (draft.current?.draft === collisionDraft.draft) {
          draft.openDraft(openEditDraft(null, record));
          void navigate({ to: "/workflows" });
        }
      }
      if (!hidden) {
        showProfileToast("Couldn't hide the previous version. Both versions are now visible.");
        return;
      }
      if (input.undo) return;
      const loaded = cache.getQueryData(workflowQueryOptions(origin).queryKey)?.profile;
      showProfileToast(
        `${getProfileTitle(record.profile)} is back to the version of ${formatHistoryDay(record.createdAt)}`,
        () => {
          change.mutate({
            current: record,
            target: input.current,
            expected: { origin, loaded },
            undo: true,
          });
        },
      );
    },
  });

  function goBack() {
    const proceed = () => change.mutate({ current, target, expected });
    if (isLoaded) workflow.request(proceed);
    else proceed();
  }

  function label() {
    if (isLoaded) return "Go back & use";
    if (collisionDraft) return "Go back";
    return getCreatedAtMs(target) > getCreatedAtMs(current)
      ? "Go to this version"
      : "Go back to this version";
  }

  const linked = blocker?.link;
  return (
    <>
      <LibraryWriteButton
        className={actionButtonClassName}
        disabled={pending || Boolean(reason)}
        onClick={goBack}
        size="sm"
        type="button"
      >
        {label()}
      </LibraryWriteButton>
      {reason && blocker?.kind !== "clash" ? (
        <p className="font-mono text-[0.72rem] leading-4 text-highlight">{reason}</p>
      ) : null}
      {linked ? (
        <button
          type="button"
          className="min-h-10 text-left font-mono text-[0.74rem] text-highlight underline"
          onClick={() => {
            selectVersion(linked.id);
            if (collisionDraft) void navigate({ to: "/workflows" });
          }}
        >
          {blocker.label}
        </button>
      ) : null}
      {confirm ? (
        <DiscardConfirmDialog
          {...confirm}
          message={`${getProfileTitle(current.profile)} has unsaved changes. Going back discards them.`}
          confirmLabel="Go back & use"
        />
      ) : null}
    </>
  );
}
