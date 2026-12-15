import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { getUseAction, getWorkflowAction, readMachine } from "@/lib/profile-library";
import { createBridgeClient } from "@/rest/client";
import {
  bridgeQueryKeys,
  getGatewayOrigin,
  machineStateQueryOptions,
  useMachineStateQuery,
  workflowQueryOptions,
} from "@/rest/queries";
import type { ProfileRecord, WorkflowProfile } from "@/rest/types";
import { useDevicesStore } from "@/stores/devices-store";
import { useMachineStore } from "@/stores/machine-store";

import type { ProfileLibraryView } from "./use-profile-library";

type ExpectedWorkflow = { origin: string; loaded: WorkflowProfile | undefined };
type Write = {
  expected: ExpectedWorkflow;
  profile: WorkflowProfile;
  kind: "load" | "trial" | "revert" | "after-save" | "go-back";
};
const changed = "The loaded profile changed. Review it before loading another.";

export function useProfileWorkflow(
  { link, loaded }: Pick<ProfileLibraryView, "link" | "loaded">,
  target: { record: ProfileRecord } | { replaces: boolean },
) {
  const cache = useQueryClient();
  const snapshot = useMachineStateQuery();
  const devices = useDevicesStore((state) => (state.connection === "live" ? state.devices : null));
  const live = useMachineStore((state) => state.liveConnection === "live");
  const machine = readMachine({
    devices,
    state: live && snapshot.isSuccess ? snapshot.data.state.state : undefined,
  });
  const action =
    "record" in target
      ? getUseAction({ link, loaded, machine, record: target.record })
      : getWorkflowAction(link, loaded, machine, target.replaces);
  const expected = { origin: getGatewayOrigin(), loaded };
  const [question, setQuestion] = useState<{
    expected: ExpectedWorkflow;
    message: string;
    proceed: () => void;
  } | null>(null);

  function isCurrent({ origin, loaded }: ExpectedWorkflow) {
    return (
      getGatewayOrigin() === origin &&
      cache.getQueryData(workflowQueryOptions(origin).queryKey)?.profile === loaded
    );
  }

  function assertWritable(expected: ExpectedWorkflow) {
    // The Bridge can start a shot or load another copy while a Revision is being saved.
    if (!isCurrent(expected)) throw new Error(changed);
    const latest = cache.getQueryState(machineStateQueryOptions(expected.origin).queryKey);
    const deviceList = useDevicesStore.getState();
    const reading = readMachine({
      devices: deviceList.connection === "live" ? deviceList.devices : null,
      state:
        useMachineStore.getState().liveConnection === "live" && latest?.status === "success"
          ? latest.data?.state.state
          : undefined,
    });
    const gate = getWorkflowAction(link, expected.loaded, reading, false);
    if (gate.kind === "blocked") throw new Error(gate.reason);
  }

  const mutation = useMutation({
    networkMode: "always",
    mutationFn: async ({ profile, expected }: Write) => {
      assertWritable(expected);
      return createBridgeClient(expected.origin).updateWorkflow({ profile });
    },
    onSuccess: (workflow, { expected }) => {
      cache.setQueryData(bridgeQueryKeys.workflow(expected.origin), workflow);
    },
  });

  function request(proceed: () => void) {
    if (action.kind === "confirm") {
      setQuestion({ expected, message: action.message, proceed });
    } else if (action.kind === "load") {
      proceed();
    }
  }

  const blockedReason = action.kind === "blocked" ? action.reason : null;
  const confirm = question && {
    message: question.message,
    blockedReason:
      question.expected.origin !== expected.origin || question.expected.loaded !== loaded
        ? changed
        : blockedReason,
    onCancel: () => setQuestion(null),
    onConfirm: () => {
      if (!isCurrent(question.expected) || blockedReason) return;
      setQuestion(null);
      question.proceed();
    },
  };
  return { action, mutation, request, expected, confirm, blockedReason, assertWritable };
}
