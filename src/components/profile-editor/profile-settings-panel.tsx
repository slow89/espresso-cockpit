import { Lock, Pencil } from "lucide-react";

import type { ProfileTextField } from "@/lib/profile-draft";
import { flagFieldValue, listProfileFlags } from "@/lib/profile-flags";
import {
  BEVERAGE_TYPES,
  profileFieldSpec,
  readBeverageType,
  readProfileValue,
  type ProfileFieldKey,
} from "@/lib/profile-settings";
import { cn } from "@/lib/utils";
import type { WorkflowProfile } from "@/rest/types";
import { useProfileDraftStore } from "@/stores/profile-draft-store";

import { ChoiceToggle } from "./choice-toggle";
import { flagTextClassName, ValueTile } from "./value-tile";

interface ProfileSettingsPanelProps {
  boundField: ProfileFieldKey;
  draft: WorkflowProfile;
  isLocked: boolean;
  onBindField: (field: ProfileFieldKey) => void;
  onEdit: (field: ProfileTextField) => void;
}

/**
 * The profile's own fields, shown in the panel when Profile settings is selected. `target_weight`
 * and `version` aren't shown, and are saved exactly as stored.
 */
export function ProfileSettingsPanel({
  boundField,
  draft,
  isLocked,
  onBindField,
  onEdit,
}: ProfileSettingsPanelProps) {
  const setBeverageType = useProfileDraftStore((state) => state.setBeverageType);
  // Tank preheat and Stop at volume show their flags on their tiles.
  const profileNotes = listProfileFlags(draft).filter(
    ({ key }) => key === "steps" || key === "boundary",
  );

  const tile = (field: ProfileFieldKey) => {
    const spec = profileFieldSpec(field);
    const value = readProfileValue(draft, field);

    return (
      <ValueTile
        flag={flagFieldValue(spec, value)}
        isBound={boundField === field}
        label={spec.label}
        onBind={() => onBindField(field)}
        spec={spec}
        value={value}
      />
    );
  };

  return (
    <section aria-label="Profile settings" className="flex min-w-0 max-w-[560px] flex-col gap-2">
      {profileNotes.map(({ flag, key }) => (
        <p className={cn("text-[0.72rem] leading-5", flagTextClassName(flag.level))} key={key}>
          {flag.note}
        </p>
      ))}
      <div className="flex min-w-0 flex-col gap-1">
        <p className={groupLabelClassName}>Beverage type</p>
        <ChoiceToggle
          label="Beverage type"
          onChange={setBeverageType}
          options={BEVERAGE_TYPES}
          value={readBeverageType(draft)}
        />
      </div>
      <div className="grid grid-cols-2 items-start gap-2">
        {tile("tank_temperature")}
        <div className="flex min-w-0 flex-col gap-1">
          {tile("target_volume")}
          <p className="px-1 text-[0.66rem] leading-4 text-muted-foreground">
            Used only without a scale
          </p>
        </div>
      </div>
      <SettingsTextRow
        isLocked={isLocked}
        label="Author"
        onEdit={() => onEdit("author")}
        placeholder="No author"
        value={draft.author?.trim() || null}
      />
      <SettingsTextRow
        isLocked={isLocked}
        label="Notes"
        onEdit={() => onEdit("notes")}
        placeholder="No notes"
        value={draft.notes?.trim() || null}
      />
    </section>
  );
}

const groupLabelClassName =
  "font-mono text-[0.66rem] font-semibold uppercase tracking-[0.12em] text-muted-foreground";

interface SettingsTextRowProps {
  isLocked: boolean;
  label: string;
  onEdit: () => void;
  placeholder: string;
  value: string | null;
}

function SettingsTextRow({ isLocked, label, onEdit, placeholder, value }: SettingsTextRowProps) {
  const Icon = isLocked ? Lock : Pencil;

  return (
    <button
      aria-label={`Edit ${label.toLowerCase()}`}
      className="flex min-h-11 w-full items-start gap-3 rounded-[4px] border border-border/50 bg-panel/60 px-3 py-2 text-left transition enabled:active:bg-panel-strong/40 disabled:cursor-not-allowed"
      disabled={isLocked}
      onClick={onEdit}
      type="button"
    >
      <span className="w-16 shrink-0 pt-[1px] font-mono text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
        {label}
      </span>
      <span
        className={cn(
          "min-w-0 flex-1 font-mono text-[0.8rem] leading-5",
          value ? "line-clamp-3 whitespace-pre-line text-foreground" : "text-muted-foreground",
        )}
      >
        {value ?? placeholder}
      </span>
      <Icon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
    </button>
  );
}
