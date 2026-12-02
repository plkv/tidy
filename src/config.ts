// Tidy's id lives in shared/extension.js, which the server checks too.
export { extensionId } from "../shared/extension.js";

export const limits = {
  urlLength: 2048,
  titleLength: 250,
  importedTags: 12,
  topicInputLength: 82,
  topics: 12,
  fonts: 20,
  labels: 30,
  importSize: 1000,
  importBatch: 3,
  tagLabelLength: 40,
  visibleTopics: 3,
  importErrors: 3,
  gridPageSize: 60,
  loadingCards: 6,
  loadingRows: 12,
  // Share of a free allowance where its bar turns amber, then red.
  usageWarning: 0.7,
  usageDanger: 0.9,
} as const;
export const timing = {
  libraryPoll: 120000,
  clientVersionPoll: 25000,
  statusPoll: 120000,
  noticeDuration: 6000,
  // Pause after the last filter or search change before the address follows.
  addressWrite: 300,
  undoNoticeDuration: 10000,
  refreshFollow: 4000,
  refreshFollowSteps: 20,
  // After Open in Tidy: how often and how long the library looks for the
  // picture taken in the owner's browser (5 s for 5 minutes).
  tidyFollow: 5000,
  tidyFollowSteps: 60,
  // A waiting cover recounts its time every minute; under 2 minutes it says
  // soon, and longer waits are rounded up to 5 minutes.
  etaTick: 60000,
  etaSoonMinutes: 2,
  etaRoundMinutes: 5,
} as const;
export const componentDefaults = {
  menuOffset: 8,
  collisionPadding: 12,
  tooltipOffset: 6,
  tooltipDelay: 400,
} as const;
export const gridSizeConfig = {
  minimum: 1,
  maximum: 5,
  defaultValue: 3,
  storageKey: "bookmark-library.grid-size",
} as const;
// What a card shows under its title; each can be turned off in Settings.
export const cardFieldsConfig = {
  fields: ["address", "tags", "colors", "date"],
  storageKey: "bookmark-library.card-fields",
} as const;

// The picture a chat shows for a shared link (src/lib/share-card.ts): the
// usual 1200 x 630, light, with the library's type sizes scaled for it.
export const shareCard = {
  width: 1200,
  height: 630,
  padding: 40,
  column: 380,
  gap: 40,
  columns: 3,
  cellWidth: 300,
  // Screenshots are taken at 1440 x 900.
  cellAspect: 16 / 10,
  cellGap: 16,
  radius: 16,
  brandSize: 40,
  titleSize: 64,
  minTitleSize: 44,
  countSize: 32,
  countGap: 24,
  background: "#ffffff",
  // The muted colour and the empty card of the light theme: ink at 62% and 3.5%.
  muted: "rgb(13 13 13 / 0.62)",
  placeholder: "rgb(13 13 13 / 0.035)",
  quality: 0.86,
};
