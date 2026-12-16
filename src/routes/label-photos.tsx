import { Camera, Check, Images, ScanLine } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { preparePhoto, type Reading } from "@/lib/bag-label";
import { scanLabel } from "@/rest/bags";

const preference = "espresso-cockpit-label-provider";
const action = "h-11 rounded-lg px-3 font-sans text-sm tracking-normal";

function providerEnabled() {
  try {
    return localStorage.getItem(preference) === "demo-vision";
  } catch {
    return false;
  }
}

interface LabelPhotosProps {
  origin: string;
  onRead: (reading: Reading) => void;
  onBusy: (busy: boolean) => void;
}

export function LabelPhotos({ origin, onRead, onBusy }: LabelPhotosProps) {
  const [enabled, setEnabled] = useState(providerEnabled);
  const [photos, setPhotos] = useState<string[]>([]);
  const [primary, setPrimary] = useState(0);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState<AbortController | null>(null);
  useEffect(() => () => pending?.abort(), [pending]);

  function configure(next: boolean) {
    setEnabled(next);
    try {
      if (next) localStorage.setItem(preference, "demo-vision");
      else localStorage.removeItem(preference);
    } catch {
      setMessage("Browser storage unavailable. This setting applies until you close the form.");
    }
  }

  async function add(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    onBusy(true);
    setMessage("Preparing photo…");
    try {
      const image = await preparePhoto(file);
      setPhotos([...photos, image]);
      setMessage("");
    } catch {
      setMessage("Try a JPEG, PNG or WebP up to 16 MB, or enter details below.");
    }
    onBusy(false);
  }

  async function scan(index: number) {
    const controller = new AbortController();
    const side = index ? "back" : "front";
    setPending(controller);
    onBusy(true);
    setMessage("Reading label…");
    try {
      const reading = await scanLabel(origin, photos[index], side, controller.signal);
      if (controller.signal.aborted) return;
      onRead(reading);
      setMessage("Check the sample readings below.");
    } catch {
      setMessage("Couldn’t read this label. Try again or enter details below.");
    }
    setPending(null);
    onBusy(false);
  }

  return (
    <div className="mb-3 space-y-2 rounded-2xl border border-border bg-panel p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">
          {photos.length === 1 ? "Add back label or sticker" : "Label photos"}
        </h2>
        {photos.length ? (
          <button
            type="button"
            className="-my-2 min-h-11 shrink-0 text-highlight"
            onClick={() => {
              setPhotos([]);
              setPrimary(0);
              setMessage("");
            }}
          >
            Clear photos
          </button>
        ) : (
          <span className="text-muted-foreground">Optional</span>
        )}
      </div>
      {photos.length < 2 && (
        <div className="grid grid-cols-2 gap-2">
          {(["Take photo", "Choose photo"] as const).map((text, index) => (
            <Button
              key={text}
              asChild
              variant="outline"
              className={action + " cursor-pointer focus-within:ring-2 focus-within:ring-ring"}
            >
              <label>
                {index ? (
                  <Images aria-hidden className="size-4" />
                ) : (
                  <Camera aria-hidden className="size-4" />
                )}
                {text}
                <input
                  className="sr-only"
                  type="file"
                  accept="image/*"
                  capture={index ? undefined : "environment"}
                  onChange={(event) => void add(event.currentTarget)}
                />
              </label>
            </Button>
          ))}
        </div>
      )}
      {photos.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-2">
            {photos.map((image, index) => (
              <label
                key={index}
                className="cursor-pointer overflow-hidden rounded-lg border border-border bg-background has-[:checked]:border-primary focus-within:ring-2 focus-within:ring-ring"
              >
                <input
                  className="sr-only"
                  type="radio"
                  name="image"
                  value={image}
                  checked={primary === index}
                  onChange={() => setPrimary(index)}
                  aria-label={"Use photo " + (index + 1) + " as primary"}
                />
                <img
                  className="h-20 w-full object-contain"
                  src={image}
                  alt={"Photo " + (index + 1)}
                />
                <span className="flex h-8 items-center justify-center gap-1 font-medium">
                  {primary === index ? (
                    <>
                      <Check aria-hidden className="size-4 text-primary" />
                      Primary
                    </>
                  ) : (
                    "Make primary"
                  )}
                </span>
              </label>
            ))}
          </div>
          <label className="flex min-h-11 items-center gap-2 font-medium">
            <input
              className="size-5 accent-primary"
              type="checkbox"
              checked={enabled}
              onChange={(event) => configure(event.target.checked)}
            />
            Use Demo Vision in this browser
          </label>
          <p className="leading-5 text-muted-foreground">
            Scans send one photo and instructions to the local simulator. Only the primary photo is
            saved.
          </p>
          {enabled && (
            <div className="flex gap-2">
              {photos.map((_, index) => (
                <Button
                  key={index}
                  type="button"
                  className={action + " flex-1"}
                  variant={index === photos.length - 1 ? "default" : "outline"}
                  onClick={() => void scan(index)}
                >
                  <ScanLine aria-hidden className="size-4" /> Scan photo {index + 1}
                </Button>
              ))}
            </div>
          )}
        </>
      )}
      {message && (
        <p role="status" className="text-status-warning-foreground">
          {message}
        </p>
      )}
    </div>
  );
}
