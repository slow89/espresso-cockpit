import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";

const artwork = [
  "/corgi-drinking-espresso.png",
  "/gnocchi/Shot-Inspector.png",
  "/gnocchi/Grounds-Control.png",
];
const rotationMs = 10 * 60 * 1000;

function useSleepArtwork() {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    let timer: number | undefined;
    let started = 0;
    let remaining = rotationMs;

    function schedule() {
      started = performance.now();
      timer = window.setTimeout(() => {
        setIndex((value) => (value + 1) % artwork.length);
        remaining = rotationMs;
        schedule();
      }, remaining);
    }

    function syncVisibility() {
      if (document.hidden) {
        window.clearTimeout(timer);
        remaining = Math.max(0, remaining - (performance.now() - started));
      } else {
        schedule();
      }
    }

    if (!document.hidden) schedule();
    document.addEventListener("visibilitychange", syncVisibility);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", syncVisibility);
    };
  }, []);

  return artwork[index];
}

interface DashboardSleepScreenProps {
  disabled: boolean;
  hasError: boolean;
  isPending: boolean;
  onWake: () => void;
}

export function DashboardSleepScreen({
  disabled,
  hasError,
  isPending,
  onWake,
}: DashboardSleepScreenProps) {
  const image = useSleepArtwork();
  const original = image === artwork[0];

  return (
    <button
      aria-label={isPending ? "Turning on machine" : "Turn on machine"}
      className={cn(
        "fixed inset-x-0 top-0 z-10 flex w-full appearance-none flex-col overflow-hidden border-0 bg-[#120f0d] bg-center bg-no-repeat p-0 text-center transition",
        original ? "bg-cover" : "bg-contain",
        disabled ? "cursor-wait" : "cursor-pointer hover:brightness-[1.03]",
      )}
      data-testid="dashboard-sleep-screen"
      disabled={disabled}
      onClick={onWake}
      style={{
        backgroundImage: `url('${image}')`,
        height: "calc(100vh - var(--app-footer-height) - env(safe-area-inset-bottom, 0px))",
      }}
      type="button"
    >
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(15,12,10,0.2)_0%,rgba(15,12,10,0.08)_32%,rgba(15,12,10,0.35)_68%,rgba(15,12,10,0.82)_100%)]" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-[radial-gradient(circle_at_top,_rgba(245,226,192,0.18),_transparent_62%)]" />

      <div className="pointer-events-none relative flex w-full flex-1 flex-col justify-end px-6 pb-12 pt-[calc(env(safe-area-inset-top,0px)+2rem)]">
        {original && (
          <div className="mx-auto w-full max-w-[760px] text-center">
            <div className="mx-auto max-w-[520px] rounded-[24px] bg-[linear-gradient(180deg,rgba(15,12,10,0.1)_0%,rgba(15,12,10,0.42)_100%)] px-5 py-6 backdrop-blur-[2px]">
              <p className="text-[0.79rem] font-semibold uppercase tracking-[0.24em] text-[rgb(217,152,38)]">
                Coffee break
              </p>
              <h1 className="mt-3 font-mono text-[1.8rem] font-semibold tracking-[0.04em] text-[rgb(241,242,244)] md:text-[2.4rem]">
                Your corgi barista is napping.
              </h1>
            </div>
          </div>
        )}
      </div>

      <div className="pointer-events-none relative w-full px-6 pb-4 text-center">
        <p className="font-mono text-[0.82rem] uppercase tracking-[0.18em] text-[rgb(143,151,163)] md:text-[0.85rem]">
          {isPending ? "Turning on..." : "Tap anywhere to turn on machine"}
        </p>
        {hasError && !isPending ? (
          <p className="mt-2 font-mono text-[0.77rem] uppercase tracking-[0.12em] text-[rgb(240,179,122)]">
            Reconnecting to bridge. Wake retry stays available.
          </p>
        ) : null}
      </div>
    </button>
  );
}
