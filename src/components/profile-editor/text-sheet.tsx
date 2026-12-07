import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ModalDialog } from "@/components/ui/modal-dialog";
import {
  describeTitleProblem,
  findTitleProblem,
  type ProfileDraft,
  type ProfileTextField,
} from "@/lib/profile-draft";
import { getStepName } from "@/lib/profile-fields";
import type { ProfileLibrary } from "@/lib/profile-library";

/** What the text sheet is open on: a profile field, or a Step's name. */
export type SheetTarget =
  | { kind: "profile"; field: ProfileTextField }
  | { kind: "step-name"; stepKey: string };

type TextProblem = { blocksDone: boolean; message: string };

const profileFieldLabels: Record<ProfileTextField, string> = {
  author: "Author",
  notes: "Notes",
  title: "Profile title",
};

const sheetButtonClassName =
  "h-10 rounded-[3px] px-4 font-mono text-[0.74rem] uppercase tracking-[0.1em]";

interface EditorTextSheetProps {
  current: ProfileDraft;
  library: ProfileLibrary | null;
  onClose: () => void;
  onDone: (text: string) => void;
  target: SheetTarget;
}

/** The text sheet for whatever the editor opened it on. The parent keys it by target. */
export function EditorTextSheet({
  current,
  library,
  onClose,
  onDone,
  target,
}: EditorTextSheetProps) {
  if (target.kind === "step-name") {
    const index = current.stepKeys.indexOf(target.stepKey);
    const name = current.draft.steps?.[index]?.name;

    return (
      <TextSheet
        initialText={typeof name === "string" ? name : ""}
        label="Step name"
        onClose={onClose}
        onDone={onDone}
        placeholder={getStepName(undefined, index)}
      />
    );
  }

  const { field } = target;

  return (
    <TextSheet
      getProblem={
        field === "title"
          ? (text) => {
              const problem = findTitleProblem(library, current, text);

              return problem
                ? {
                    blocksDone: problem.kind === "empty",
                    message: toSentence(describeTitleProblem(problem)),
                  }
                : null;
            }
          : undefined
      }
      initialText={current.draft[field] ?? ""}
      isMultiline={field === "notes"}
      label={profileFieldLabels[field]}
      onClose={onClose}
      onDone={onDone}
    />
  );
}

interface TextSheetProps {
  /** The inline problem with the text, and whether it keeps Done disabled. */
  getProblem?: (text: string) => TextProblem | null;
  initialText: string;
  isMultiline?: boolean;
  label: string;
  onClose: () => void;
  onDone: (text: string) => void;
  placeholder?: string;
}

/**
 * One sheet for every text field, anchored to the top of the screen so the soft keyboard, which
 * rises from the bottom, never covers what's being typed.
 */
function TextSheet({
  getProblem,
  initialText,
  isMultiline = false,
  label,
  onClose,
  onDone,
  placeholder,
}: TextSheetProps) {
  // An editable draft of the text, written to the Profile Draft only on Done.
  const [text, setText] = useState(initialText);
  const problem = getProblem?.(text) ?? null;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!problem?.blocksDone) {
      onDone(text);
    }
  }

  return (
    <ModalDialog className="mt-2 w-[640px]" label={`Edit ${label.toLowerCase()}`} onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <label
          className="font-mono text-[0.72rem] font-semibold uppercase tracking-[0.08em] text-muted-foreground"
          htmlFor="profile-text-sheet-input"
        >
          {label}
        </label>
        {isMultiline ? (
          <textarea
            className="mt-2 h-28 w-full resize-none rounded-[3px] border border-border bg-background p-2 font-mono text-[0.84rem] leading-5 text-foreground outline-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/40"
            id="profile-text-sheet-input"
            onChange={(event) => setText(event.target.value)}
            value={text}
          />
        ) : (
          <Input
            className="mt-2 h-11 text-[0.9rem] tracking-normal"
            id="profile-text-sheet-input"
            onChange={(event) => setText(event.target.value)}
            placeholder={placeholder}
            value={text}
          />
        )}
        <p
          className="mt-1.5 min-h-4 font-mono text-[0.72rem] leading-4 text-highlight"
          role={problem ? "alert" : undefined}
        >
          {problem?.message}
        </p>
        <div className="mt-2 flex justify-end gap-2">
          <Button
            className={sheetButtonClassName}
            onClick={onClose}
            size="sm"
            type="button"
            variant="outline"
          >
            Cancel
          </Button>
          <Button
            className={sheetButtonClassName}
            disabled={problem?.blocksDone}
            size="sm"
            type="submit"
          >
            Done
          </Button>
        </div>
      </form>
    </ModalDialog>
  );
}

function toSentence(fragment: string) {
  return `${fragment.charAt(0).toUpperCase()}${fragment.slice(1)}.`;
}
