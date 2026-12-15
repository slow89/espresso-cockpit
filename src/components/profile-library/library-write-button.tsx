import { Button, type ButtonProps } from "@/components/ui/button";
import { useProfileEditing } from "@/rest/queries";

export function LibraryWriteButton({ disabled, ...props }: ButtonProps) {
  const editing = useProfileEditing();
  return <Button {...props} disabled={editing.disabled || disabled} />;
}
