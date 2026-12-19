import { useEffect, useRef, useState } from "react";

interface DashboardStartupProps {
  onDone: () => void;
}

export function DashboardStartup({ onDone }: DashboardStartupProps) {
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);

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
      className="relative w-full shrink-0 overflow-hidden bg-black"
      hidden={!playing}
      onClick={onDone}
      type="button"
    >
      <video
        aria-hidden="true"
        className="block h-[30vh] max-h-[320px] w-full object-contain"
        muted
        onEnded={onDone}
        onError={onDone}
        onPlaying={() => setPlaying(true)}
        playsInline
        ref={video}
      />
      <span className="absolute right-3 top-3 rounded-full border border-white/30 bg-black/75 px-4 py-2 font-mono text-sm text-white">
        Skip
      </span>
    </button>
  );
}
