import { renderAvatarSvg, type AvatarDefinition } from "open-bot-avatar";
import { brandAvatar, brandInk } from "../../shared/brand.js";
import { shareCard } from "../config";

// The picture a chat shows for a shared link, 1200 x 630: Tidy's face and
// name, the selection's name and count, and the first pictures in it. Drawn
// here, in the owner's browser, from the library's own screenshots.
const load = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });

// Words in lines no wider than the column; the last line ends in an ellipsis
// when the name does not fit.
function wrap(
  context: CanvasRenderingContext2D,
  text: string,
  width: number,
  maxLines: number,
) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (context.measureText(next).width <= width || !line) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1];
  while (last && context.measureText(`${last}…`).width > width)
    last = last.slice(0, -1);
  kept[maxLines - 1] = `${last.trimEnd()}…`;
  return kept;
}

// A picture cut to fill its box from the top, as covers are, with round corners.
function drawCover(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  const scale = Math.max(width / image.width, height / image.height);
  const sourceWidth = width / scale;
  const sourceHeight = height / scale;
  context.save();
  context.beginPath();
  context.roundRect(x, y, width, height, shareCard.radius);
  context.clip();
  context.drawImage(
    image,
    (image.width - sourceWidth) / 2,
    0,
    sourceWidth,
    sourceHeight,
    x,
    y,
    width,
    height,
  );
  context.restore();
}

export async function drawShareCard({
  title,
  count,
  pictures,
}: {
  title: string;
  count: string;
  pictures: string[];
}): Promise<Blob> {
  const { width, height, padding, column, gap } = shareCard;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!;
  context.fillStyle = shareCard.background;
  context.fillRect(0, 0, width, height);
  await document.fonts.load(`600 ${shareCard.titleSize}px Geist`);
  context.textBaseline = "alphabetic";
  context.fillStyle = brandInk.light;

  const face = await load(
    "data:image/svg+xml;charset=utf-8," +
      encodeURIComponent(
        renderAvatarSvg(brandAvatar as AvatarDefinition, {
          color: brandInk.light,
          eyeColor: shareCard.background,
        }),
      ),
  );
  const faceSize = shareCard.brandSize * 1.4;
  context.drawImage(face, padding - faceSize * 0.2, padding, faceSize, faceSize);
  // The name sits on the middle of the bookmark itself (it fills 12 to 89 of
  // the face's 100 units), centred on the height of its capitals.
  context.font = `600 ${shareCard.brandSize}px Geist`;
  const capital = context.measureText("T").actualBoundingBoxAscent;
  const middle = padding + faceSize * ((12 + 89) / 2 / 100);
  context.fillText("Tidy", padding + faceSize * 0.85, middle + capital / 2);

  // The name, as large as fits in three lines, and the count under it.
  let size = shareCard.titleSize;
  let lines: string[] = [];
  for (; size >= shareCard.minTitleSize; size -= 4) {
    context.font = `600 ${size}px Geist`;
    lines = wrap(context, title, column, 3);
    if (lines.every((line) => !line.endsWith("…")) || size - 4 < shareCard.minTitleSize)
      break;
  }
  const lineHeight = size * 1.05;
  const countY = height - padding;
  const titleBottom = countY - shareCard.countSize - shareCard.countGap;
  lines.forEach((line, i) =>
    context.fillText(
      line,
      padding,
      titleBottom - (lines.length - 1 - i) * lineHeight,
    ),
  );
  context.font = `400 ${shareCard.countSize}px Geist`;
  context.fillStyle = shareCard.muted;
  context.fillText(count, padding, countY);

  // Pictures in three columns of screenshot shape beside the text, running
  // off the right and bottom edges; places without a picture stay as empty
  // cards, so a small selection keeps the same layout.
  const left = padding + column + gap;
  const step = shareCard.cellWidth + shareCard.cellGap;
  const cellHeight = shareCard.cellWidth / shareCard.cellAspect;
  const rows = Math.ceil((height - padding) / (cellHeight + shareCard.cellGap));
  const places = shareCard.columns * rows;
  const images = (
    await Promise.all(
      pictures.slice(0, places).map((src) => load(src).catch(() => null)),
    )
  ).filter((image): image is HTMLImageElement => !!image);
  for (let i = 0; i < places; i++) {
    const x = left + (i % shareCard.columns) * step;
    const y = padding + Math.floor(i / shareCard.columns) * (cellHeight + shareCard.cellGap);
    if (images[i]) drawCover(context, images[i], x, y, shareCard.cellWidth, cellHeight);
    else {
      context.fillStyle = shareCard.placeholder;
      context.beginPath();
      context.roundRect(x, y, shareCard.cellWidth, cellHeight, shareCard.radius);
      context.fill();
    }
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("No picture."))),
      "image/jpeg",
      shareCard.quality,
    ),
  );
}
