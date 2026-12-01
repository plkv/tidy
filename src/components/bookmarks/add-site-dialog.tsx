import { useState } from "react";
import * as Dialog from "../ui/dialog";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { copy } from "../../content";
import { limits } from "../../config";
import type { Bookmark, Notice } from "../../types";
import { api } from "../../lib/utils";

export function AddDialog({
  open,
  onOpenChange,
  saved,
  notify,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  saved: () => Promise<void>;
  notify: (notice: Notice) => void;
}) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await api<{ bookmark: Bookmark; duplicate: boolean }>(
        "/api/bookmarks",
        { method: "POST", body: JSON.stringify({ url }) },
      );
      await saved();
      onOpenChange(false);
      setUrl("");
      notify({
        text: result.duplicate ? copy.duplicate : copy.added,
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(value) => {
        if (!busy) {
          onOpenChange(value);
          setError("");
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay />
        <Dialog.Content className="add-dialog">
          <Dialog.Title>{copy.addTitle}</Dialog.Title>
          <Dialog.Description className="sr-only">
            {copy.captureHint}
          </Dialog.Description>
          <form onSubmit={submit}>
            <label htmlFor="site-url">{copy.url}</label>
            <Input
              id="site-url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder={copy.urlPlaceholder}
              autoComplete="url"
              inputMode="url"
              required
              maxLength={limits.urlLength}
            />
            {error && (
              <p className="error-message" role="alert">
                {error}
              </p>
            )}
            <div className="dialog-footer">
              <Button
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={busy}
              >
                {copy.cancel}
              </Button>
              <Button type="submit" disabled={busy || !url.trim()}>
                {busy ? copy.adding : copy.add}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
