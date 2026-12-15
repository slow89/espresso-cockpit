import { seedDraft, type ProfileDraft } from "@/lib/profile-draft";
import { normalizeTitle, type ProfileLibrary } from "@/lib/profile-library";
import type { WorkflowProfile } from "@/rest/types";

function availableTitle(library: ProfileLibrary, stem: string) {
  const taken = new Set(library.visible.map((record) => normalizeTitle(record.profile.title)));
  let title = stem;

  for (let suffix = 2; taken.has(normalizeTitle(title)); suffix++) {
    title = `${stem} ${suffix}`;
  }

  return title;
}

export function openNewDraft(library: ProfileLibrary): ProfileDraft {
  const profile: WorkflowProfile = {
    author: "",
    beverage_type: "espresso",
    steps: [
      {
        exit: null,
        limiter: null,
        name: "Step 1",
        pressure: 9,
        pump: "pressure",
        seconds: 30,
        sensor: "coffee",
        temperature: 93,
        transition: "fast",
        volume: 0,
        weight: null,
      },
    ],
    tank_temperature: 0,
    target_volume: 0,
    target_volume_count_start: 0,
    target_weight: 0,
    title: availableTitle(library, "New profile"),
    version: "2",
  };

  return seedDraft(profile, { kind: "new", source: null });
}

export function forkDraft(current: ProfileDraft, library: ProfileLibrary): ProfileDraft {
  if (current.kind !== "edit") {
    return current;
  }

  const title = availableTitle(library, `${current.source.title} copy`);

  return {
    ...current,
    base: { ...current.base, title },
    draft: { ...current.draft, title },
    kind: "fork",
    workflowOnly: false,
  };
}
