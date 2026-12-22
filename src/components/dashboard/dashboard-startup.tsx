import { useEffect, useRef } from "react";

interface DashboardStartupProps {
  onDone: () => void;
  onPlaying: () => void;
  playing: boolean;
}

function focusSkip(button: HTMLButtonElement | null) {
  button?.focus({ preventScroll: true });
}

export function DashboardStartup({ onDone, onPlaying, playing }: DashboardStartupProps) {
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const player = video.current;
    const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!player || motion?.matches || document.hidden) {
      onDone();
      return;
    }

    let active = true;
    const timeout = window.setTimeout(onDone, 4500);
    document.addEventListener("visibilitychange", onDone);
    motion?.addListener?.(onDone);

    try {
      player.muted = true;
      player.src = "/gnocchi/Gnocchi-Pulls-a-Shot-DE1.mp4";
      Promise.resolve(player.play()).catch(() => {
        if (active) onDone();
      });
    } catch {
      onDone();
    }

    return () => {
      active = false;
      window.clearTimeout(timeout);
      document.removeEventListener("visibilitychange", onDone);
      motion?.removeListener?.(onDone);
      player.pause();
    };
  }, [onDone]);

  return (
    <button
      aria-label="Skip startup video"
      className="app-shell fixed inset-x-0 top-0 z-20 w-full overflow-hidden bg-black focus-visible:outline-offset-[-4px]"
      hidden={!playing}
      onClick={onDone}
      ref={playing ? focusSkip : null}
      type="button"
    >
      <video
        aria-hidden="true"
        className="block size-full object-contain"
        muted
        onEnded={onDone}
        onError={onDone}
        onPlaying={onPlaying}
        playsInline
        ref={video}
      />
      <span className="absolute right-3 top-3 rounded-full border border-white/30 bg-black/75 px-5 py-3 font-mono text-base font-semibold text-white">
        Skip
      </span>
    </button>
  );
}
