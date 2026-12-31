import { initializeApp } from 'firebase/app';
import { browserPopupRedirectResolver, browserSessionPersistence, getRedirectResult, GoogleAuthProvider, initializeAuth, onAuthStateChanged, signInWithPopup, signInWithRedirect, signOut } from 'firebase/auth';
import { collection, deleteDoc, doc, getDocs, getFirestore, limit, orderBy, query, startAfter, Timestamp, type QueryDocumentSnapshot } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { Item } from './items';

/** What the page needs of the store. Who may read and delete is decided by firestore.rules alone. */
export interface Backend {
  /** Calls back with the name of the account, or null, now and at every change. */
  watch(changed: (account: string | null) => void): void;
  signIn(): Promise<void>;
  /** Rejects if a sign-in by way of another page has just failed. */
  returned(): Promise<void>;
  signOut(): Promise<void>;
  /** The newest, or those after the last ones. */
  page(size: number, more: boolean): Promise<Item[]>;
  remove(id: string): Promise<void>;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export function firebaseBackend(): Backend {
  const app = initializeApp(firebaseConfig);
  // Forgotten when the tab is closed
  const auth = initializeAuth(app, { persistence: browserSessionPersistence, popupRedirectResolver: browserPopupRedirectResolver });
  const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
  const google = new GoogleAuthProvider().setCustomParameters({ prompt: 'select_account' });
  let last: QueryDocumentSnapshot | null = null;
  return {
    watch: (changed) => void onAuthStateChanged(auth, (user) => changed(user ? user.email ?? 'your account' : null)),
    async signIn() {
      try {
        await signInWithPopup(auth, google);
      } catch (err) {
        // Phones often allow no second window: then by way of Google's page and back
        const code = (err as { code?: string }).code ?? '';
        if (!/popup-blocked|operation-not-supported/.test(code) || !matchMedia('(pointer: coarse)').matches) throw err;
        await signInWithRedirect(auth, google);
      }
    },
    returned: async () => void (await getRedirectResult(auth)),
    signOut: () => signOut(auth),
    async page(size, more) {
      if (!more) last = null;
      const found = await getDocs(query(collection(db, 'feedback'), orderBy('createdAt', 'desc'), ...(last ? [startAfter(last)] : []), limit(size)));
      last = found.docs.at(-1) ?? last;
      return found.docs.map((d) => {
        const data = d.data();
        return { id: d.id, rating: Number(data.rating) || 0, category: text(data.category), message: text(data.message), cityId: text(data.cityId), vehicleId: text(data.vehicleId), at: data.createdAt instanceof Timestamp ? data.createdAt.toMillis() : 0 };
      });
    },
    remove: (id) => deleteDoc(doc(db, 'feedback', id)),
  };
}
