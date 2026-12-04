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
import type { ProfileLibrary } from "@/lib/profile-library";

const fieldLabels: Record<ProfileTextField, string> = {
  author: "Author",
  notes: "Notes",
  title: "Profile title",
};

const sheetButtonClassName =
  "h-10 rounded-[3px] px-4 font-mono text-[0.74rem] uppercase tracking-[0.1em]";

interface TextSheetProps {
  current: ProfileDraft;
  field: ProfileTextField;
  library: ProfileLibrary | null;
  onClose: () => void;
  onDone: (value: string) => void;
}

/**
 * One sheet for every text field, anchored to the top of the screen so the soft keyboard, which
 * rises from the bottom, never covers what's being typed. The parent keys it by field.
 */
export function TextSheet({ current, field, library, onClose, onDone }: TextSheetProps) {
  // An editable draft of the text, written to the Profile Draft only on Done.
  const [text, setText] = useState(current.draft[field] ?? "");
  const titleProblem = field === "title" ? findTitleProblem(library, current, text) : null;
  const label = fieldLabels[field];

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (titleProblem?.kind !== "empty") {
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
        {field === "notes" ? (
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
            value={text}
          />
        )}
        <p
          className="mt-1.5 min-h-4 font-mono text-[0.72rem] leading-4 text-highlight"
          role={titleProblem ? "alert" : undefined}
        >
          {titleProblem ? toSentence(describeTitleProblem(titleProblem)) : null}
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
            disabled={titleProblem?.kind === "empty"}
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
