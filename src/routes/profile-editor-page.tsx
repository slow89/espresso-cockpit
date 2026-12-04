import { Navigate } from "@tanstack/react-router";

import { ProfileEditor } from "@/components/profile-editor/profile-editor";
import { useProfileDraftStore } from "@/stores/profile-draft-store";

export function ProfileEditorPage() {
  const current = useProfileDraftStore((state) => state.current);

  // The route already sends a visit with no draft to the Library before it renders.
  if (!current) {
    return <Navigate replace to="/workflows" />;
  }

  return <ProfileEditor current={current} />;
}
