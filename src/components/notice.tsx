import { Button } from "./ui/button";
import { Icon } from "./ui/icon";
import { copy } from "../content";
import type { Notice as NoticeType } from "../types";
export function Notice({ notice }: { notice: NonNullable<NoticeType> }) {
  return (
    <div className="toast" role="status">
      <span>{notice.text}</span>
      {notice.undo && (
        <Button
          variant="outline"
          size="icon"
          tip={copy.undo}
          onClick={notice.undo}
        >
          <Icon name="undo" />
        </Button>
      )}
    </div>
  );
}
