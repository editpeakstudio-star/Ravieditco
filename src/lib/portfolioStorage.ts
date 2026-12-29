import { PortfolioVideo } from '../types/video';
import { normalizeSafeUrl } from './videoUtils';

function normalizeOrder(list: PortfolioVideo[]): PortfolioVideo[] {
  return [...list]
    .sort((a, b) => a.order - b.order)
    .map((video, idx) => ({ ...video, order: idx }));
}

function sanitizeVideoRecord(raw: unknown, fallbackOrder: number): PortfolioVideo | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  const videoUrl = typeof obj.videoUrl === 'string' ? normalizeSafeUrl(obj.videoUrl) : '';
  if (!title || !videoUrl) return null;

  const thumbnailUrl =
    typeof obj.thumbnailUrl === 'string' ? normalizeSafeUrl(obj.thumbnailUrl) : '';
  const category =
    typeof obj.category === 'string' && obj.category.trim() ? obj.category.trim() : 'Edit';
  const description = typeof obj.description === 'string' ? obj.description.trim() : '';
  const status = obj.status === 'hidden' ? 'hidden' : 'visible';
  const order = typeof obj.order === 'number' && Number.isFinite(obj.order) ? obj.order : fallbackOrder;
  const now = new Date().toISOString();

  return {
    id:
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim()
        : `ep-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title,
    videoUrl,
    thumbnailUrl,
    category,
    description,
    status,
    order,
    createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : now,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : now,
  };
}

export function exportVideosAsJson(videos: PortfolioVideo[]): void {
  const blob = new Blob([JSON.stringify(videos, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `ravieditco-portfolio-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function parseImportedVideosJson(rawJson: string): PortfolioVideo[] {
  const parsed: unknown = JSON.parse(rawJson);
  if (!Array.isArray(parsed)) {
    throw new Error('Backup file must contain a JSON array of videos.');
  }
  const sanitized = parsed
    .map((item, idx) => sanitizeVideoRecord(item, idx))
    .filter((item): item is PortfolioVideo => item !== null);

  if (sanitized.length === 0 && parsed.length > 0) {
    throw new Error('No valid video entries were found in the JSON file.');
  }
  return normalizeOrder(sanitized);
}
