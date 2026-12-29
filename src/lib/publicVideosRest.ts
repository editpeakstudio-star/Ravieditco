import firebaseConfig from '../../firebase-applet-config.json';
import { PortfolioVideo } from '../types/video';
import { isSafeHttpUrl } from './videoUtils';

interface FirestoreValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  timestampValue?: string;
}

interface FirestoreRunQueryRow {
  document?: {
    name?: string;
    fields?: Record<string, FirestoreValue>;
    createTime?: string;
    updateTime?: string;
  };
  error?: {
    code?: number;
    message?: string;
  };
}

function readString(fields: Record<string, FirestoreValue>, key: string, fallback = ''): string {
  const val = fields[key]?.stringValue;
  return typeof val === 'string' ? val : fallback;
}

function readNumber(fields: Record<string, FirestoreValue>, key: string, fallback = 0): number {
  const entry = fields[key];
  if (!entry) return fallback;
  if (typeof entry.doubleValue === 'number' && Number.isFinite(entry.doubleValue)) {
    return entry.doubleValue;
  }
  if (typeof entry.integerValue === 'string') {
    const parsed = Number(entry.integerValue);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function readTimestamp(
  fields: Record<string, FirestoreValue>,
  key: string,
  fallback?: string
): string {
  const val = fields[key]?.timestampValue ?? fields[key]?.stringValue;
  if (typeof val === 'string' && val.trim()) return val;
  if (typeof fallback === 'string' && fallback.trim()) return fallback;
  return new Date().toISOString();
}

/**
 * Reads published (status == 'visible') portfolio videos directly via the
 * Firestore REST API so the public portfolio renders immediately without
 * opening a persistent WebChannel/Listen stream that can stall for 10s
 * inside iframes or strict mobile proxies.
 *
 * All reads are still strictly enforced server-side by firestore.rules.
 */
export async function fetchPublicVideosRest(): Promise<PortfolioVideo[]> {
  const projectId = encodeURIComponent(firebaseConfig.projectId);
  const databaseId = encodeURIComponent(firebaseConfig.firestoreDatabaseId || '(default)');
  const apiKey = encodeURIComponent(firebaseConfig.apiKey);
  const endpoint = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents:runQuery?key=${apiKey}`;

  const response = await fetch(endpoint, {
    method: 'POST',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'portfolioVideos' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'status' },
            op: 'EQUAL',
            value: { stringValue: 'visible' },
          },
        },
        limit: 100,
      },
    }),
  });

  if (!response.ok) {
    throw new Error(`Firestore read failed (${response.status}).`);
  }

  const rows = (await response.json()) as FirestoreRunQueryRow[];
  if (!Array.isArray(rows)) return [];

  const videos: PortfolioVideo[] = [];

  for (const row of rows) {
    if (row.error?.message) {
      throw new Error(row.error.message);
    }
    const doc = row.document;
    if (!doc?.name || !doc.fields) continue;

    const id = doc.name.split('/').pop() || '';
    const fields = doc.fields;
    const videoUrl = readString(fields, 'videoUrl');
    if (!id || !isSafeHttpUrl(videoUrl)) continue;

    videos.push({
      id,
      title: readString(fields, 'title', 'Untitled Video'),
      videoUrl,
      thumbnailUrl: readString(fields, 'thumbnailUrl', ''),
      category: readString(fields, 'category', 'Edit') || 'Edit',
      description: readString(fields, 'description', ''),
      status: readString(fields, 'status') === 'hidden' ? 'hidden' : 'visible',
      order: readNumber(fields, 'order', 0),
      createdAt: readTimestamp(fields, 'createdAt', doc.createTime),
      updatedAt: readTimestamp(fields, 'updatedAt', doc.updateTime),
    });
  }

  return videos.sort((a, b) => a.order - b.order);
}
