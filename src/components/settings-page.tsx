import type { ReactNode } from "react";
import { Button } from "./ui/button";
import { Select } from "./ui/select";
import { Icon } from "./ui/icon";
import { Switch } from "./ui/switch";
import { copy } from "../content";
import { cardFieldsConfig, limits } from "../config";
import type { CardField } from "../hooks/use-card-fields";
import type { LibrarySettings, SettingsState } from "../types";
import type { Share } from "../hooks/use-shares";
import { describeView } from "../lib/view-title";

const megabytes = (bytes: number) => Math.round(bytes / 1000000);

export function SettingsPage({
  state,
  error,
  local,
  readOnly,
  importing,
  onSave,
  onImport,
  onBack,
  onKit,
  leading,
  cardFieldsHidden,
  onCardField,
  shares,
  shareCount,
  onCopyShare,
  onRemoveShare,
}: {
  shares: Share[] | null;
  shareCount: (share: Share) => number;
  onCopyShare: (share: Share) => void;
  onRemoveShare: (share: Share) => void;
  cardFieldsHidden: CardField[];
  onCardField: (field: CardField, shown: boolean) => void;
  leading?: ReactNode;
  onKit: () => void;
  state: SettingsState | null;
  error: string;
  local: boolean;
  readOnly: boolean;
  importing: boolean;
  onSave: (patch: Partial<LibrarySettings>) => void;
  onImport: () => void;
  onBack: () => void;
}) {
  // Each allowance as a bar: neutral while there is room, amber from 70%,
  // red from 90%, so the colour only says how close the limit is.
  const usage = state && [
    {
      id: "browser",
      label: copy.browserUsage,
      used: state.usage.browserSeconds,
      limit: state.limits.browserSeconds,
      text: copy.ofSeconds(
        state.usage.browserSeconds,
        state.limits.browserSeconds,
      ),
    },
    {
      id: "model",
      label: copy.modelUsage,
      used: state.usage.neurons,
      limit: state.limits.neurons,
      text: copy.ofNeurons(
        Math.round(state.usage.neurons),
        state.limits.neurons,
      ),
    },
    {
      id: "storage",
      label: copy.storageUsage,
      used: state.usage.imageBytes,
      limit: state.limits.imageBytes,
      text: copy.ofMegabytes(
        megabytes(state.usage.imageBytes),
        megabytes(state.limits.imageBytes),
      ),
    },
  ];
  return (
    <main className="main-content settings-page">
      <header className="page-header">
        <div className="page-heading">
          {leading}
          <h1>{copy.settings}</h1>
        </div>
        <Button variant="outline" onClick={onBack}>
          {copy.library}
        </Button>
      </header>
      {error && (
        <p role="alert" className="error-message">
          {error}
        </p>
      )}
      <section className="settings-section">
        <h2>{copy.cards}</h2>
        {cardFieldsConfig.fields.map((field) => (
          <div className="settings-row" key={field}>
            <label htmlFor={`card-field-${field}`}>
              {copy.cardFields[field]}
            </label>
            <Switch
              id={`card-field-${field}`}
              checked={!cardFieldsHidden.includes(field)}
              onCheckedChange={(shown) => onCardField(field, shown)}
            />
          </div>
        ))}
      </section>
      {!local && state && (
        <section className="settings-section">
          <div className="settings-row">
            <label htmlFor="setting-recapture">{copy.recapture}</label>
            <Select
              id="setting-recapture"
              value={state.settings.recapture}
              disabled={readOnly}
              onValueChange={(value) =>
                onSave({ recapture: value as LibrarySettings["recapture"] })
              }
            >
              <option value="manual">{copy.recaptureManual}</option>
              <option value="scheduled">{copy.recaptureScheduled}</option>
            </Select>
          </div>
          <div className="settings-row">
            <label htmlFor="setting-health">{copy.healthChecks}</label>
            <Select
              id="setting-health"
              value={state.settings.healthChecks}
              disabled={readOnly}
              onValueChange={(value) =>
                onSave({
                  healthChecks: value as LibrarySettings["healthChecks"],
                })
              }
            >
              <option value="quarterly">{copy.healthQuarterly}</option>
              <option value="off">{copy.healthOff}</option>
            </Select>
          </div>
        </section>
      )}
      {!local && usage && (
        <section className="settings-section">
          <h2>{copy.limitsToday}</h2>
          <div className="settings-usage">
            {usage.map((item) => (
              <div className="settings-meter" key={item.id}>
                <label htmlFor={`usage-${item.id}`}>{item.label}</label>
                <span className="settings-meter-value">{item.text}</span>
                <meter
                  id={`usage-${item.id}`}
                  min={0}
                  max={item.limit}
                  value={Math.min(item.used, item.limit)}
                  low={item.limit * limits.usageWarning}
                  high={item.limit * limits.usageDanger}
                  optimum={0}
                />
              </div>
            ))}
          </div>
        </section>
      )}
      {!local && (
        <section className="settings-section">
          <h2>
            {copy.sharedLinks}
            <span className="library-count">{shares?.length ?? 0}</span>
          </h2>
          {shares?.map((share) => {
            const title = share.title || describeView(share.view);
            return (
              <div className="settings-row share-row" key={share.token}>
                <a
                  className="share-name"
                  href={`/s/${share.token}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={copy.openLink(title)}
                >
                  <span className="share-title">{title}</span>
                  <span className="library-count">{shareCount(share)}</span>
                </a>
                <div className="settings-actions">
                  <Button variant="outline" onClick={() => onCopyShare(share)}>
                    {copy.copyLink}
                  </Button>
                  <Button
                    variant="outline"
                    disabled={readOnly}
                    onClick={() => onRemoveShare(share)}
                  >
                    {copy.removeLink}
                  </Button>
                </div>
              </div>
            );
          })}
        </section>
      )}
      <section className="settings-section">
        <h2>{copy.data}</h2>
        <div className="settings-actions">
          <Button
            variant="outline"
            disabled={importing || readOnly}
            onClick={onImport}
          >
            <Icon name="import" />
            {importing ? copy.importing : copy.import}
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              window.location.href = "/api/export";
            }}
          >
            <Icon name="export" />
            {copy.export}
          </Button>
        </div>
      </section>
      <section className="settings-section">
        <h2>{copy.kitTitle}</h2>
        <div className="settings-actions">
          <Button variant="outline" onClick={onKit}>
            {copy.kitOpen}
          </Button>
        </div>
      </section>
    </main>
  );
}
