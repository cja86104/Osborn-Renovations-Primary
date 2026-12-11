import { useRef, useState } from "react";
import { useRevalidator } from "react-router";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";

/**
 * Lead photos (spec §8): picked on the phone, shrunk and sent straight to storage, then shown as thumbnails. Owner and
 * office only, before and after Win. The upload code loads only in the browser, when a photo is picked.
 */
export function LeadPhotos({ leadId, photos }: { leadId: string; photos: { id: string; url: string | null }[] }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const revalidator = useRevalidator();

  async function upload(files: FileList) {
    setBusy(true);
    setError(null);
    const picked = Array.from(files);
    try {
      const { photoUploadSummary, uploadLeadPhoto } = await import("~/lib/files/direct-upload.client");
      // Each photo on its own: one that fails never stops the rest, and every failure is named (deep review).
      const failed: { name: string; message: string }[] = [];
      for (const file of picked) {
        try {
          await uploadLeadPhoto(leadId, file);
        } catch (failure) {
          failed.push({ name: file.name, message: failure instanceof Error ? failure.message : "The photo couldn't be added. Please try again." });
        }
      }
      setError(photoUploadSummary(picked.length, failed));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The photo couldn't be added. Please try again.");
    } finally {
      setBusy(false);
      if (input.current !== null) input.current.value = "";
      void revalidator.revalidate();
    }
  }

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between">
        <h2 className="hud m-0 text-[11px] text-accent">Photos</h2>
        <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? "Adding…" : "+ Add photos"}
        </Button>
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          className="sr-only"
          aria-label="Add photos"
          onChange={(e) => {
            if (e.target.files !== null && e.target.files.length > 0) void upload(e.target.files);
          }}
        />
      </div>
      {error !== null && <FormMessage tone="error">{error}</FormMessage>}
      {photos.length === 0 ? (
        <p className="m-0 text-[14px] text-ink-muted">No photos yet. Add some from the site visit.</p>
      ) : (
        <ul className="m-0 grid list-none grid-cols-4 gap-2 p-0">
          {photos.map((photo, index) => (
            <li key={photo.id} className="aspect-square overflow-hidden border border-line bg-(--cc-raised)">
              {photo.url !== null && <img src={photo.url} alt={`Lead photo ${String(index + 1)}`} className="size-full object-cover" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
