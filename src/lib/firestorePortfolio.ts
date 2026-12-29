import type { User } from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { PortfolioVideo, VideoFormData } from '../types/video';
import { OperationType, db, handleFirestoreError } from './firebase';
import { isSafeHttpUrl, isSafeHttpsUrl } from './videoUtils';

export const VIDEOS_COLLECTION = 'portfolioVideos';
export const APPROVED_ADMIN_EMAILS = [
  'ravi.editco8@gmail.com',
  'editpeakstudio@gmail.com',
] as const;

// Volumetric bounds mirrored verbatim from firebase-blueprint.json and firestore.rules
export const VIDEO_CONSTRAINTS = {
  TITLE_MIN: 1,
  TITLE_MAX: 120,
  URL_MIN: 8,
  URL_MAX: 2048,
  CATEGORY_MIN: 1,
  CATEGORY_MAX: 60,
  DESC_MAX: 600,
  ORDER_MAX: 10000,
  ID_PATTERN: /^[a-zA-Z0-9_-]{1,128}$/,
  URL_PATTERN: /^https:\/\/.+/,
} as const;

export interface ImportResult {
  added: number;
  skipped: number;
}

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string' && val.trim()) {
    return val;
  }
  return new Date().toISOString();
}

function normalizeUrlForDedup(url: string): string {
  return url.trim().replace(/\/+$/, '').toLowerCase();
}

export function sanitizeDocId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);
  if (cleaned && VIDEO_CONSTRAINTS.ID_PATTERN.test(cleaned)) {
    return cleaned;
  }
  return `rv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function generateVideoDocId(): string {
  return `rv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function docToPortfolioVideo(id: string, data: Record<string, unknown>): PortfolioVideo {
  return {
    id,
    title: typeof data.title === 'string' ? data.title : 'Untitled Video',
    videoUrl: typeof data.videoUrl === 'string' ? data.videoUrl : '',
    thumbnailUrl: typeof data.thumbnailUrl === 'string' ? data.thumbnailUrl : '',
    category: typeof data.category === 'string' && data.category.trim() ? data.category : 'Edit',
    description: typeof data.description === 'string' ? data.description : '',
    status: data.status === 'hidden' ? 'hidden' : 'visible',
    order: typeof data.order === 'number' && Number.isFinite(data.order) ? data.order : 0,
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}

export function validateAndSanitizeVideoInput(input: VideoFormData): VideoFormData {
  const title = input.title.trim().slice(0, VIDEO_CONSTRAINTS.TITLE_MAX);
  const videoUrl = input.videoUrl.trim().slice(0, VIDEO_CONSTRAINTS.URL_MAX);
  const thumbnailUrl = input.thumbnailUrl.trim().slice(0, VIDEO_CONSTRAINTS.URL_MAX);
  const category = (input.category.trim() || 'Edit').slice(0, VIDEO_CONSTRAINTS.CATEGORY_MAX);
  const description = input.description.trim().slice(0, VIDEO_CONSTRAINTS.DESC_MAX);
  const status = input.status === 'hidden' ? 'hidden' : 'visible';

  if (title.length < VIDEO_CONSTRAINTS.TITLE_MIN) {
    throw new Error('Video title is required.');
  }
  if (
    videoUrl.length < VIDEO_CONSTRAINTS.URL_MIN ||
    !VIDEO_CONSTRAINTS.URL_PATTERN.test(videoUrl) ||
    !isSafeHttpsUrl(videoUrl)
  ) {
    throw new Error('Please enter a valid https:// video URL (YouTube, Vimeo, or direct MP4/WebM/MOV link).');
  }
  if (
    thumbnailUrl &&
    (!VIDEO_CONSTRAINTS.URL_PATTERN.test(thumbnailUrl) || !isSafeHttpsUrl(thumbnailUrl))
  ) {
    throw new Error('Thumbnail URL must start with https://.');
  }

  return { title, videoUrl, thumbnailUrl, category, description, status };
}

/**
 * Strictly restricts admin panel access to verified Google Sign-In sessions
 * for the two approved admin accounts (mirrored in firestore.rules).
 */
export async function checkIsAuthorizedAdmin(user: User | null): Promise<boolean> {
  if (!user || !user.emailVerified || !user.email) return false;
  const signedInWithGoogle = user.providerData.some(
    (provider) => provider.providerId === 'google.com'
  );
  if (!signedInWithGoogle) return false;
  const normalizedEmail = user.email.trim().toLowerCase();
  return APPROVED_ADMIN_EMAILS.includes(
    normalizedEmail as (typeof APPROVED_ADMIN_EMAILS)[number]
  );
}

/**
 * Subscribes to ALL portfolio videos (visible & hidden) for approved admins.
 * Client-side sorted by `order` so no composite index is required.
 */
export function subscribeAdminVideos(
  onData: (videos: PortfolioVideo[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, VIDEOS_COLLECTION), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => docToPortfolioVideo(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => a.order - b.order);
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, VIDEOS_COLLECTION);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

/**
 * Subscribes to ONLY visible portfolio videos for public visitors (no login required).
 * Enforces rule-side filter (`where('status', '==', 'visible')`) so hidden drafts never leak.
 */
export function subscribePublicVideos(
  onData: (videos: PortfolioVideo[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, VIDEOS_COLLECTION),
    where('status', '==', 'visible'),
    limit(100)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => docToPortfolioVideo(d.id, d.data() as Record<string, unknown>))
        .filter((v) => isSafeHttpUrl(v.videoUrl))
        .sort((a, b) => a.order - b.order);
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, VIDEOS_COLLECTION);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function createVideoInFirestore(
  input: VideoFormData,
  order: number,
  uid: string
): Promise<string> {
  const clean = validateAndSanitizeVideoInput(input);
  const id = generateVideoDocId();
  const safeOrder = Math.max(0, Math.min(VIDEO_CONSTRAINTS.ORDER_MAX, Math.round(order)));
  const path = `${VIDEOS_COLLECTION}/${id}`;

  try {
    await setDoc(doc(db, VIDEOS_COLLECTION, id), {
      title: clean.title,
      videoUrl: clean.videoUrl,
      thumbnailUrl: clean.thumbnailUrl,
      category: clean.category,
      description: clean.description,
      status: clean.status,
      order: safeOrder,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateVideoInFirestore(
  id: string,
  input: VideoFormData,
  uid: string
): Promise<void> {
  const clean = validateAndSanitizeVideoInput(input);
  const path = `${VIDEOS_COLLECTION}/${id}`;
  try {
    await updateDoc(doc(db, VIDEOS_COLLECTION, id), {
      title: clean.title,
      videoUrl: clean.videoUrl,
      thumbnailUrl: clean.thumbnailUrl,
      category: clean.category,
      description: clean.description,
      status: clean.status,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleVideoStatusInFirestore(
  video: PortfolioVideo,
  uid: string
): Promise<void> {
  const nextStatus = video.status === 'visible' ? 'hidden' : 'visible';
  const path = `${VIDEOS_COLLECTION}/${video.id}`;
  try {
    await updateDoc(doc(db, VIDEOS_COLLECTION, video.id), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteVideoInFirestore(id: string): Promise<void> {
  const path = `${VIDEOS_COLLECTION}/${id}`;
  try {
    await deleteDoc(doc(db, VIDEOS_COLLECTION, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function reorderVideosInFirestore(
  orderedVideos: PortfolioVideo[],
  uid: string
): Promise<void> {
  const batch = writeBatch(db);
  let changes = 0;

  orderedVideos.forEach((video, idx) => {
    const safeOrder = Math.max(0, Math.min(VIDEO_CONSTRAINTS.ORDER_MAX, idx));
    if (video.order !== safeOrder) {
      batch.update(doc(db, VIDEOS_COLLECTION, video.id), {
        order: safeOrder,
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      });
      changes += 1;
    }
  });

  if (changes === 0) return;

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, VIDEOS_COLLECTION);
  }
}

/**
 * Safely imports or seeds videos into Firestore WITHOUT overwriting or duplicating
 * any existing document (checked by both document ID and normalized videoUrl).
 */
export async function importVideosSafelyToFirestore(
  candidates: PortfolioVideo[],
  uid: string
): Promise<ImportResult> {
  if (candidates.length === 0) return { added: 0, skipped: 0 };

  let existingSnap;
  try {
    existingSnap = await getDocs(query(collection(db, VIDEOS_COLLECTION), limit(200)));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, VIDEOS_COLLECTION);
  }

  const existingIds = new Set<string>();
  const existingUrls = new Set<string>();
  let nextOrder = 0;

  existingSnap.docs.forEach((d) => {
    existingIds.add(d.id);
    const data = d.data() as Record<string, unknown>;
    if (typeof data.videoUrl === 'string' && data.videoUrl.trim()) {
      existingUrls.add(normalizeUrlForDedup(data.videoUrl));
    }
    if (typeof data.order === 'number' && Number.isFinite(data.order)) {
      nextOrder = Math.max(nextOrder, Math.round(data.order) + 1);
    }
  });

  const batch = writeBatch(db);
  let added = 0;
  let skipped = 0;

  candidates.slice(0, 100).forEach((video) => {
    const clean = validateAndSanitizeVideoInput({
      title: video.title,
      videoUrl: video.videoUrl,
      thumbnailUrl: video.thumbnailUrl || '',
      category: video.category || 'Edit',
      description: video.description || '',
      status: video.status === 'hidden' ? 'hidden' : 'visible',
    });
    const docId = sanitizeDocId(video.id || generateVideoDocId());
    const urlKey = normalizeUrlForDedup(clean.videoUrl);

    if (existingIds.has(docId) || existingUrls.has(urlKey)) {
      skipped += 1;
      return;
    }

    existingIds.add(docId);
    existingUrls.add(urlKey);

    batch.set(doc(db, VIDEOS_COLLECTION, docId), {
      title: clean.title,
      videoUrl: clean.videoUrl,
      thumbnailUrl: clean.thumbnailUrl,
      category: clean.category,
      description: clean.description,
      status: clean.status,
      order: Math.min(VIDEO_CONSTRAINTS.ORDER_MAX, nextOrder),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    nextOrder += 1;
    added += 1;
  });

  if (added === 0) return { added: 0, skipped };

  try {
    await batch.commit();
    return { added, skipped };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, VIDEOS_COLLECTION);
  }
}
