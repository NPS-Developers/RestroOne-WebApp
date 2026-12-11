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
  getDocs,
  getFirestore,
  increment,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import {
  getFunctions,
  httpsCallable,
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-functions.js";
import {
  getStorage,
  ref,
  uploadBytes,
  getDownloadURL,
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-storage.js";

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
export const db = getFirestore(app);
export const functions = getFunctions(app);
export const storage = getStorage(app);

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
  getDocs,
  getFirestore,
  increment,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
};

export const functionsSDK = {
  getFunctions,
  httpsCallable,
};

export const storageSDK = {
  getStorage,
  ref,
  uploadBytes,
  getDownloadURL,
};

export async function callFunction(name, payload = {}) {
  const fn = httpsCallable(functions, name);
  const result = await fn(payload);
  return result?.data;
}

export const FirebaseFlags = {
  enabled: true,
  cloudWritesEnabled: true,
};
