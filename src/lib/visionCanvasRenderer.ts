import type { AndroidDeviceState } from '../types/jarvis';
import { ANDROID_APPS } from './androidControlEngine';

export interface PreparedVisionImage {
  dataUrl: string;
  base64: string;
  mimeType: 'image/jpeg' | 'image/png';
  width: number;
  height: number;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

/**
 * Renders the live state of Jarvis's connected Android Control Agent display
 * onto a crisp 540x960 PNG canvas and produces matching accessibility text
 * context so Gemini Vision can read and explain what is displayed on the phone.
 */
export function renderAndroidPhoneSnapshot(device: AndroidDeviceState): {
  image: PreparedVisionImage;
  phoneContextText: string;
} {
  const width = 540;
  const height = 960;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas rendering context unavailable.');
  }

  const activeApp = device.currentAppId
    ? ANDROID_APPS.find((a) => a.id === device.currentAppId) ?? null
    : null;
  const activeScreen =
    activeApp && activeApp.screens[device.currentScreenId]
      ? activeApp.screens[device.currentScreenId]
      : activeApp
        ? activeApp.screens[activeApp.defaultScreen]
        : null;
  const unreadNotifications = device.notifications.filter((n) => !n.read);

  // Background
  ctx.fillStyle = '#090F1D';
  ctx.fillRect(0, 0, width, height);

  // Status Bar
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, width, 56);
  ctx.fillStyle = '#E2E8F0';
  ctx.font = '600 18px system-ui, -apple-system, sans-serif';
  const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  ctx.fillText(timeStr, 24, 35);

  const statusIcons: string[] = [];
  if (device.phoneSettings.airplaneMode) statusIcons.push('AIRPLANE');
  else if (device.phoneSettings.wifi) statusIcons.push('Wi-Fi');
  if (device.phoneSettings.bluetooth) statusIcons.push('BT');
  if (device.phoneSettings.doNotDisturb) statusIcons.push('DND');
  if (device.phoneSettings.flashlight) statusIcons.push('TORCH');
  statusIcons.push(`${device.batteryPct}%`);
  const rightStatus = statusIcons.join('  ·  ');
  ctx.font = '500 15px ui-monospace, SFMono-Regular, monospace';
  const statusWidth = ctx.measureText(rightStatus).width;
  ctx.fillStyle = '#CBD5E1';
  ctx.fillText(rightStatus, width - statusWidth - 24, 35);

  // Header
  let y = 78;
  ctx.fillStyle = '#111C33';
  drawRoundedRect(ctx, 20, y, width - 40, 88, 16);
  ctx.fill();
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#38BDF8';
  ctx.font = '600 13px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(
    activeApp ? `${activeApp.name} (${activeApp.packageName})` : 'Android Home Launcher',
    38,
    y + 28,
  );
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 24px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    truncateText(
      ctx,
      activeScreen ? activeScreen.title : 'Home Screen',
      width - 80,
    ),
    38,
    y + 58,
  );
  ctx.fillStyle = '#94A3B8';
  ctx.font = '400 14px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    truncateText(
      ctx,
      activeScreen
        ? activeScreen.subtitle
        : `${ANDROID_APPS.length} installed apps · ${unreadNotifications.length} unread notifications`,
      width - 80,
    ),
    38,
    y + 78,
  );

  y += 108;

  if (activeApp && activeScreen) {
    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 13px system-ui, -apple-system, sans-serif';
    ctx.fillText('VISIBLE SCREEN ELEMENTS', 24, y + 16);
    y += 28;

    activeScreen.nodes.slice(0, 7).forEach((node) => {
      const fieldKey = `${activeApp.id}:${device.currentScreenId}:${node.id}`;
      const fieldVal = device.fieldValues[fieldKey] ?? node.value ?? '';

      ctx.fillStyle = '#131F38';
      drawRoundedRect(ctx, 20, y, width - 40, fieldVal ? 76 : 62, 12);
      ctx.fill();
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#38BDF8';
      ctx.font = '600 12px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText(node.role.toUpperCase(), 38, y + 22);

      ctx.fillStyle = '#F1F5F9';
      ctx.font = '600 17px system-ui, -apple-system, sans-serif';
      ctx.fillText(truncateText(ctx, node.label, width - 110), 38, y + 46);

      if (fieldVal) {
        ctx.fillStyle = '#94A3B8';
        ctx.font = '400 14px ui-monospace, SFMono-Regular, monospace';
        ctx.fillText(truncateText(ctx, `Value: ${fieldVal}`, width - 100), 38, y + 66);
      }
      y += fieldVal ? 88 : 74;
    });
  } else {
    // Home Screen App Grid (3 columns)
    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 13px system-ui, -apple-system, sans-serif';
    ctx.fillText('INSTALLED APPS', 24, y + 16);
    y += 28;

    const cols = 3;
    const gap = 14;
    const tileW = (width - 40 - gap * (cols - 1)) / cols;
    const tileH = 74;

    ANDROID_APPS.slice(0, 9).forEach((app, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const tx = 20 + col * (tileW + gap);
      const ty = y + row * (tileH + gap);

      ctx.fillStyle = '#131F38';
      drawRoundedRect(ctx, tx, ty, tileW, tileH, 12);
      ctx.fill();
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#F8FAFC';
      ctx.font = '600 15px system-ui, -apple-system, sans-serif';
      ctx.fillText(truncateText(ctx, app.name, tileW - 22), tx + 12, ty + 32);

      ctx.fillStyle = '#64748B';
      ctx.font = '400 12px system-ui, -apple-system, sans-serif';
      ctx.fillText(truncateText(ctx, app.category, tileW - 22), tx + 12, ty + 54);
    });
    y += Math.ceil(Math.min(ANDROID_APPS.length, 9) / cols) * (tileH + gap) + 12;
  }

  // Notification Tray Summary
  const trayY = Math.max(y + 6, 650);
  if (trayY < height - 120) {
    ctx.fillStyle = '#0F172A';
    drawRoundedRect(ctx, 20, trayY, width - 40, height - trayY - 76, 14);
    ctx.fill();
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#38BDF8';
    ctx.font = '600 12px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(
      `NOTIFICATIONS (${unreadNotifications.length} UNREAD / ${device.notifications.length} TOTAL)`,
      36,
      trayY + 26,
    );

    let ny = trayY + 50;
    const shown = device.notifications.slice(0, 3);
    if (shown.length === 0) {
      ctx.fillStyle = '#64748B';
      ctx.font = '400 14px system-ui, -apple-system, sans-serif';
      ctx.fillText('No active notifications.', 36, ny);
    } else {
      shown.forEach((n) => {
        if (ny > height - 96) return;
        ctx.fillStyle = n.read ? '#94A3B8' : '#F8FAFC';
        ctx.font = '600 14px system-ui, -apple-system, sans-serif';
        ctx.fillText(
          truncateText(ctx, `${n.appName} · ${n.sender} — ${n.title}`, width - 80),
          36,
          ny,
        );
        ctx.fillStyle = '#94A3B8';
        ctx.font = '400 13px system-ui, -apple-system, sans-serif';
        ctx.fillText(truncateText(ctx, n.body, width - 80), 36, ny + 18);
        ny += 46;
      });
    }
  }

  // Bottom Android Navigation Bar
  ctx.fillStyle = '#0B1120';
  ctx.fillRect(0, height - 58, width, 58);
  ctx.strokeStyle = '#1E293B';
  ctx.beginPath();
  ctx.moveTo(0, height - 58);
  ctx.lineTo(width, height - 58);
  ctx.stroke();

  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 15px system-ui, -apple-system, sans-serif';
  ctx.fillText('◀  Back', 72, height - 24);
  ctx.fillText('●  Home', 236, height - 24);
  ctx.fillText('■  Recents', 392, height - 24);

  const dataUrl = canvas.toDataURL('image/png');
  const base64 = dataUrl.split(',')[1] ?? '';

  const nodeLines = activeScreen
    ? activeScreen.nodes
        .map((n) => {
          const val = device.fieldValues[`${activeApp?.id}:${device.currentScreenId}:${n.id}`] ?? n.value;
          return `- [${n.role}] ${n.label}${val ? ` (value: "${val}")` : ''}`;
        })
        .join('\n')
    : ANDROID_APPS.map((a) => `- App: ${a.name} (${a.category})`).join('\n');

  const notifLines = device.notifications
    .slice(0, 6)
    .map(
      (n) =>
        `- ${n.read ? '[Read]' : '[Unread]'} ${n.appName} from ${n.sender}: ${n.title} — ${n.body} (${n.timestamp})`,
    )
    .join('\n');

  const phoneContextText = [
    `Current Screen: ${activeApp ? `${activeApp.name} / ${activeScreen?.title ?? device.currentScreenId}` : 'Android Home Launcher'}`,
    `Battery: ${device.batteryPct}% | Wi-Fi: ${device.phoneSettings.wifi ? 'On' : 'Off'} | Bluetooth: ${device.phoneSettings.bluetooth ? 'On' : 'Off'} | DND: ${device.phoneSettings.doNotDisturb ? 'On' : 'Off'} | Brightness: ${device.phoneSettings.brightnessPct}% | Media Volume: ${device.phoneSettings.mediaVolumePct}%`,
    `Last Action: ${device.lastActionNote}`,
    `Visible UI Elements:\n${nodeLines}`,
    `Notifications:\n${notifLines || 'None'}`,
  ].join('\n');

  return {
    image: {
      dataUrl,
      base64,
      mimeType: 'image/png',
      width,
      height,
    },
    phoneContextText,
  };
}

export async function prepareImageFromFile(file: File, maxDim = 1440): Promise<PreparedVisionImage> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unable to decode image file.'));
      el.src = objectUrl;
    });
    return compressElementToJpeg(img, img.naturalWidth, img.naturalHeight, maxDim);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function captureFrameFromVideo(
  video: HTMLVideoElement,
  maxDim = 1440,
): PreparedVisionImage {
  const vw = video.videoWidth || 1280;
  const vh = video.videoHeight || 720;
  return compressElementToJpeg(video, vw, vh, maxDim);
}

function compressElementToJpeg(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  maxDim: number,
): PreparedVisionImage {
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH, 1));
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable.');
  ctx.drawImage(source, 0, 0, width, height);

  const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
  const base64 = dataUrl.split(',')[1] ?? '';
  return {
    dataUrl,
    base64,
    mimeType: 'image/jpeg',
    width,
    height,
  };
}

export async function createThumbnailDataUrl(dataUrl: string, maxDim = 220): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Thumbnail generation failed.'));
    el.src = dataUrl;
  });
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight, 1));
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', 0.72);
}
