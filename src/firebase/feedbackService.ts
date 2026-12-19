import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export type FeedbackCategory = 'bug' | 'suggestion' | 'general';

export const FEEDBACK_CONSTRAINTS = {
  categories: ['bug', 'suggestion', 'general'] as const,
  ratingMin: 1,
  ratingMax: 5,
  messageMinLength: 5,
  messageMaxLength: 1000,
  idMaxLength: 64,
  idPattern: /^[a-zA-Z0-9_-]+$/,
} as const;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;
export function testConnection(): void {
  if (connectionTested) return;
  connectionTested = true;
  void (async () => {
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
    } catch (error) {
      if (error instanceof Error && error.message.includes('the client is offline')) {
        console.error('Please check your Firebase configuration.');
      }
    }
  })();
}

testConnection();

function sanitizeSlug(raw: string, fallback: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, FEEDBACK_CONSTRAINTS.idMaxLength);
  return cleaned.length > 0 && FEEDBACK_CONSTRAINTS.idPattern.test(cleaned) ? cleaned : fallback;
}

function generateFeedbackId(): string {
  const ts = Date.now().toString(36);
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/[^a-zA-Z0-9]/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 12);
  return `fb_${ts}_${rand}`;
}

export interface SubmitFeedbackInput {
  rating: number;
  category: FeedbackCategory;
  message: string;
  cityId: string;
  vehicleId: string;
}

export async function submitFeedback(input: SubmitFeedbackInput): Promise<string> {
  const rating = Math.round(input.rating);
  if (
    !Number.isInteger(rating) ||
    rating < FEEDBACK_CONSTRAINTS.ratingMin ||
    rating > FEEDBACK_CONSTRAINTS.ratingMax
  ) {
    throw new Error('Please choose a rating between 1 and 5.');
  }

  const category = FEEDBACK_CONSTRAINTS.categories.includes(input.category)
    ? input.category
    : 'general';

  const message = input.message.trim().slice(0, FEEDBACK_CONSTRAINTS.messageMaxLength);
  if (message.length < FEEDBACK_CONSTRAINTS.messageMinLength) {
    throw new Error('Please write at least 5 characters of feedback.');
  }

  const cityId = sanitizeSlug(input.cityId, 'unknown_city');
  const vehicleId = sanitizeSlug(input.vehicleId, 'unknown_vehicle');
  const feedbackId = generateFeedbackId();
  const path = `feedback/${feedbackId}`;

  try {
    await setDoc(doc(db, 'feedback', feedbackId), {
      rating,
      category,
      message,
      cityId,
      vehicleId,
      createdAt: serverTimestamp(),
    });
    return feedbackId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
