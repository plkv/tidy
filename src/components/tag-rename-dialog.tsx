import { useState } from "react";
import * as Dialog from "./ui/dialog";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { copy } from "../content";
import { isIndustry, normalizeTag, tagLength } from "../../shared/tags.js";

// Renames a tag, or with a title of its own a category, page type or industry.
export function TagRenameDialog({
  tag,
  existing,
  industries = [],
  title = copy.renameTitle,
  tagsOnly = true,
  onClose,
  onRename,
}: {
  // A tag cannot take an industry's name; other values can.
  tagsOnly?: boolean;
  tag: string;
  existing: string[];
  industries?: string[];
  title?: string;
  onClose: () => void;
  onRename: (to: string) => Promise<void>;
}) {
  const [name, setName] = useState(tag);
  const [busy, setBusy] = useState(false);
  const next = normalizeTag(name);
  const industry = tagsOnly && isIndustry(next, industries);
  const merge = next !== tag && existing.includes(next);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!next || next === tag || industry) return;
    setBusy(true);
    try {
      await onRename(next);
      onClose();
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay />
        <Dialog.Content className="add-dialog">
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Description className="sr-only">{tag}</Dialog.Description>
          <form onSubmit={submit}>
            <label htmlFor="tag-name">{copy.tagName}</label>
            <Input
              id="tag-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoComplete="off"
              maxLength={tagLength}
              required
              autoFocus
            />
            {industry && (
              <p className="error-message" role="alert">
                {copy.industryTaken}
              </p>
            )}
            <div className="dialog-footer">
              <Button variant="outline" onClick={onClose} disabled={busy}>
                {copy.cancel}
              </Button>
              <Button
                type="submit"
                disabled={busy || !next || next === tag || industry}
              >
                {merge ? copy.merge : copy.rename}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

// Asks before something is deleted; the button is red. Used for tags, for the
// other sidebar values and for sites.
export function TagDeleteDialog({
  tag,
  count,
  title = copy.deleteTitle(tag),
  text = copy.deleteCount(count),
  onClose,
  onDelete,
}: {
  tag: string;
  count: number;
  title?: string;
  text?: string;
  onClose: () => void;
  onDelete: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay />
        <Dialog.Content className="add-dialog">
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Description className="field-note">{text}</Dialog.Description>
          <div className="dialog-footer">
            <Button variant="outline" onClick={onClose} disabled={busy}>
              {copy.cancel}
            </Button>
            <Button
              variant="danger"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onDelete();
                  onClose();
                } finally {
                  setBusy(false);
                }
              }}
            >
              {copy.deleteTag}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
