export type CardStats = { title: string; solved: boolean; rows: [label: string, value: string][]; closedAt: string };

const W = 1080;
const H = 1350;
const INK = "#23305e";
const BROWN = "#3a2c20";
const RED = "#a8322a";

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/**
 * Draws the case card as a shareable PNG and downloads it. It leaves out the culprit and the timeline, so sharing a
 * result never spoils the case for a friend. Fonts come from the page's own variables, as next/font names them.
 */
export async function saveCardImage(stats: CardStats, from: HTMLElement) {
  const font = (name: string) => getComputedStyle(from).getPropertyValue(name).trim() || "serif";
  const pen = font("--font-pen");
  const print = font("--font-print");
  await document.fonts.ready;

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.fillStyle = "#e9dcc0";
  ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = 0.9;
  ctx.drawImage(await loadImage("/game-art/paper-ledger.webp"), 0, 0, W, H);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = "#8b7a5e";
  ctx.lineWidth = 2;
  ctx.strokeRect(48, 48, W - 96, H - 96);

  ctx.fillStyle = BROWN;
  ctx.font = `600 30px ${print}`;
  ctx.letterSpacing = "6px";
  ctx.fillText("HOLLOW CREEK CONSTABULARY · CASE FILE", 100, 140);
  ctx.letterSpacing = "0px";

  ctx.fillStyle = INK;
  ctx.font = `104px ${pen}`;
  ctx.fillText(stats.title, 100, 270);

  ctx.save();
  ctx.translate(760, 380);
  ctx.rotate(-0.12);
  ctx.strokeStyle = RED;
  ctx.fillStyle = RED;
  ctx.lineWidth = 6;
  ctx.font = `700 64px ${print}`;
  const word = stats.solved ? "SOLVED" : "UNSOLVED";
  const width = ctx.measureText(word).width + 56;
  ctx.strokeRect(-width / 2, -52, width, 92);
  ctx.textAlign = "center";
  ctx.fillText(word, 0, 18);
  ctx.restore();

  stats.rows.forEach(([label, value], i) => {
    const y = 560 + i * 150;
    ctx.fillStyle = "#6b5d4a";
    ctx.font = `600 28px ${print}`;
    ctx.letterSpacing = "4px";
    ctx.fillText(label.toUpperCase(), 100, y);
    ctx.letterSpacing = "0px";
    ctx.fillStyle = INK;
    ctx.font = `84px ${pen}`;
    ctx.fillText(value, 100, y + 78);
    ctx.fillStyle = "#b3a17f";
    ctx.fillRect(100, y + 100, W - 200, 2);
  });

  ctx.fillStyle = "#6b5d4a";
  ctx.font = `500 30px ${print}`;
  ctx.fillText(`Case closed at ${stats.closedAt} on the town clock`, 100, H - 110);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return;
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "hollow-creek-case.png";
  link.click();
  // Firefox starts the download after click() returns, so revoking the URL straight away would cancel it.
  setTimeout(() => URL.revokeObjectURL(link.href));
}
