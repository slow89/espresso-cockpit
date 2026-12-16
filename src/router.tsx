import {
  Link,
  Outlet,
  RouterProvider,
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  redirect,
  useRouterState,
} from "@tanstack/react-router";
import { Coffee, Settings2, SlidersHorizontal, TimerReset } from "lucide-react";
import { z } from "zod";

import { BridgeShellEffects } from "@/app/bridge-shell-effects";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { prefetchOverviewQueries, prefetchShotsQuery, prefetchWorkflowQuery } from "@/rest/queries";
import { useProfileDraftStore } from "@/stores/profile-draft-store";
import { useProfileLibraryUiStore } from "@/stores/profile-library-ui-store";

const BagsPage = lazyRouteComponent(() => import("@/routes/bags-page"), "BagsPage");
const DashboardPage = lazyRouteComponent(() => import("@/routes/dashboard-page"), "DashboardPage");
const HistoryRoutePage = lazyRouteComponent(
  () => import("@/routes/history-page"),
  "HistoryRoutePage",
);
const SettingsPage = lazyRouteComponent(() => import("@/routes/settings-page"), "SettingsPage");
const WorkflowsPage = lazyRouteComponent(() => import("@/routes/workflows-page"), "WorkflowsPage");
const ProfileEditorPage = lazyRouteComponent(
  () => import("@/routes/profile-editor-page"),
  "ProfileEditorPage",
);
const profileEditorPath = "/workflows/edit";
const historySearchSchema = z.object({
  shotId: z.string().optional(),
});

const rootRoute = createRootRoute({
  component: RootLayout,
  notFoundComponent: () => (
    <div className="panel rounded-[28px] p-8">
      <p className="text-[13px] font-semibold uppercase tracking-[0.24em] text-muted-foreground">
        Off recipe
      </p>
      <h1 className="mt-3 font-display text-3xl text-foreground">This screen does not exist.</h1>
      <Button asChild className="mt-6">
        <Link to="/">Return to brew</Link>
      </Button>
    </div>
  ),
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  validateSearch: z.object({ bags: z.boolean().optional().catch(undefined) }),
  loaderDeps: ({ search }) => ({ bags: search.bags }),
  loader: async ({ deps }) => {
    if (deps.bags) await BagsPage.preload?.();
    else await Promise.all([DashboardPage.preload?.(), prefetchOverviewQueries()]);
  },
  component: BrewEntry,
});

function BrewEntry() {
  const { bags } = indexRoute.useSearch();
  return bags ? <BagsPage /> : <DashboardPage />;
}

const workflowsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/workflows",
  loader: prefetchWorkflowQuery,
  component: WorkflowsPage,
});

/**
 * The editor names no profile: it shows the one Profile Draft, so a reload lands back on it. With
 * no draft it falls back to the Library. The Library's selection follows the draft, so leaving by
 * any route, Android back included, returns to the profile being edited.
 */
const profileEditorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: profileEditorPath,
  beforeLoad: ({ preload }) => {
    const current = useProfileDraftStore.getState().current;

    if (!current) {
      throw redirect({ replace: true, to: "/workflows" });
    }

    if (!preload && current.source) {
      useProfileLibraryUiStore.getState().selectRecord(current.source.recordId);
    }
  },
  loader: prefetchWorkflowQuery,
  component: ProfileEditorPage,
});

const historyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/history",
  loader: prefetchShotsQuery,
  validateSearch: historySearchSchema,
  component: HistoryRoutePage,
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/settings",
  component: SettingsPage,
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  workflowsRoute,
  profileEditorRoute,
  historyRoute,
  settingsRoute,
]);

const router = createRouter({
  routeTree,
  defaultPreload: "intent",
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

const navigation = [
  { to: "/", label: "Brew", icon: Coffee },
  { to: "/workflows", label: "Profiles", icon: SlidersHorizontal },
  { to: "/history", label: "Shots", icon: TimerReset },
  { to: "/settings", label: "Setup", icon: Settings2 },
] as const;

function RootLayout() {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  // The editor fills the screen over the nav.
  const isEditorRoute = pathname === profileEditorPath;
  const isImmersiveRoute =
    pathname === "/" ||
    pathname === "/workflows" ||
    pathname === "/history" ||
    pathname === "/settings";

  return (
    <div className="min-h-screen bg-canvas text-foreground">
      <BridgeShellEffects />
      <div
        className={cn(
          "flex min-h-screen flex-col",
          isImmersiveRoute ? "w-full" : "mx-auto max-w-[1400px] px-3 pb-5 pt-3 md:px-5 md:pt-5",
        )}
      >
        <main className={cn("flex-1 min-h-0 tablet-safe", isImmersiveRoute ? "py-0" : "py-4")}>
          <Outlet />
        </main>

        <nav
          className={cn(
            "fixed inset-x-0 bottom-0 z-30",
            isImmersiveRoute ? "w-full px-0" : "mx-auto w-full max-w-[1400px] px-3 pb-2 md:px-5",
            isEditorRoute && "hidden",
          )}
        >
          <div
            className={cn(
              "nav-surface grid grid-cols-4 gap-1 p-1",
              isImmersiveRoute
                ? "rounded-none border-x-0 border-b-0 px-2.5 pb-1.5 pt-1"
                : "rounded-[28px]",
            )}
          >
            {navigation.map((item) => {
              const Icon = item.icon;

              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={cn(
                    "flex min-h-[52px] flex-col items-center justify-center gap-0.5 rounded-[18px] border border-transparent bg-transparent px-2 py-1 text-[0.73rem] font-semibold uppercase tracking-[0.12em] text-muted-foreground transition hover:bg-background hover:text-foreground",
                  )}
                  activeProps={{
                    className: "border-primary/25 bg-primary/18 text-foreground shadow-soft",
                  }}
                >
                  <Icon className="size-4" />
                  {item.label}
                </Link>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
}

export function AppRouter() {
  return <RouterProvider router={router} />;
}
