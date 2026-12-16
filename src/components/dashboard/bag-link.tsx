import { Link } from "@tanstack/react-router";
import { Bean } from "lucide-react";
import { useBagLibrary } from "@/rest/bags";

export function BagLink() {
  const { data } = useBagLibrary();
  const active = data?.status === "ready" && data.bags.find((bag) => bag.id === data.activeId);
  return (
    <Link
      to="/"
      search={{ bags: true }}
      aria-label={`Coffee bags · ${active ? active.name : "Choose bag"}`}
      className="flex min-h-10 w-full items-center gap-2 rounded-[4px] border border-border bg-panel-strong px-2 font-mono text-[0.78rem] text-highlight"
    >
      <Bean className="size-4 shrink-0" aria-hidden />
      <span className="w-0 flex-1 truncate">{active ? active.name : "Coffee bags"}</span>
    </Link>
  );
}
