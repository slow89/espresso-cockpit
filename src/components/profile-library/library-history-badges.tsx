import type { HistoryBadge } from "@/lib/profile-history";

import { LibraryBadge } from "./library-badge";

const badgeTones: Record<HistoryBadge, "muted" | "success" | "warning"> = {
  Bundled: "muted",
  Current: "success",
  Removed: "warning",
  Retired: "warning",
};

interface LibraryHistoryBadgesProps {
  badges: HistoryBadge[];
}

export function LibraryHistoryBadges({ badges }: LibraryHistoryBadgesProps) {
  return badges.map((badge) => (
    <LibraryBadge key={badge} tone={badgeTones[badge]}>
      {badge}
    </LibraryBadge>
  ));
}
