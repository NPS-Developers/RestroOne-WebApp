import {
  getApp,
  getApps,
  initializeApp,
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import {
  RecaptchaVerifier,
  createUserWithEmailAndPassword,
  getAuth,
  linkWithPhoneNumber,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInAnonymously,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signOut,
  updateProfile,
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocFromCache,
  getDocs,
  getFirestore,
  increment,
  initializeFirestore,
  limit,
  onSnapshot,
  orderBy,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

export const firebaseConfig = {
  apiKey: "AIzaSyDzYnq-0S7mp0i4i_VG0lDUYYnxP4xTmFQ",
  authDomain: "masterdashboard-836dd.firebaseapp.com",
  projectId: "masterdashboard-836dd",
  storageBucket: "masterdashboard-836dd.firebasestorage.app",
  messagingSenderId: "252505058012",
  appId: "1:252505058012:web:579f8116c30f0305372219",
  measurementId: "G-FLQFD6VSWV",
};

export const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);

let dbInstance;
try {
  dbInstance = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });
} catch {
  dbInstance = getFirestore(app);
}
export const db = dbInstance;

export const authSDK = {
  RecaptchaVerifier,
  createUserWithEmailAndPassword,
  getAuth,
  linkWithPhoneNumber,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInAnonymously,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signOut,
  updateProfile,
};

export const firestoreSDK = {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocFromCache,
  getDocs,
  getFirestore,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
};

export async function callFunction(name, payload = {}) {
  const { getFunctions, httpsCallable } = await import(
    "https://www.gstatic.com/firebasejs/10.8.0/firebase-functions.js"
  );
  const fn = httpsCallable(getFunctions(app), name);
  const result = await fn(payload);
  return result?.data;
}

export const FirebaseFlags = {
  enabled: true,
  cloudWritesEnabled: true,
};
