import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  sendPasswordResetEmail,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();

// In-memory staff session token (for admin-created email/password accounts; never stored in localStorage)
let staffBearerToken: string | null = null;

export function setStaffBearerToken(token: string | null) {
  staffBearerToken = token;
}

export function getStaffBearerToken(): string | null {
  return staffBearerToken;
}

export const signInWithGoogle = () => signInWithPopup(auth, googleAuthProvider);

export const sendFirebasePasswordReset = (email: string) => sendPasswordResetEmail(auth, email);

export const logOut = async () => {
  staffBearerToken = null;
  await signOut(auth);
};

export async function getActiveBearerToken(): Promise<string | null> {
  if (staffBearerToken) {
    return staffBearerToken;
  }
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) return null;
  return user.getIdToken();
}

export async function readJsonSafe<T = any>(res: Response): Promise<T> {
  const text = await res.text();
  if (!text) {
    return {} as T;
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    if (res.status >= 500 || res.status === 502 || res.status === 503 || res.status === 504) {
      throw new Error('Le serveur redémarre ou est temporairement indisponible. Veuillez réessayer.');
    }
    if (res.status === 404) {
      throw new Error('Service API introuvable (404). Rechargez la page et réessayez.');
    }
    throw new Error('Réponse invalide reçue du serveur. Veuillez actualiser la page.');
  }
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = await getActiveBearerToken();
  if (!token) {
    throw new Error('Utilisateur non authentifié.');
  }
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}
