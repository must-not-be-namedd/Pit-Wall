import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import type { UserProfile } from '../../shared/types';
import {
  localAuthLogin,
  localAuthRegister,
  localAuthVerifySession,
} from '../lib/apiClient';
import { auth, googleProvider } from '../lib/firebase';
import { getUserProfile, saveUserProfile } from '../lib/firestoreRepo';
import {
  clearLocalAuthSession,
  getLocalAuthSession,
  isLocalhostOrigin,
  setLocalAuthSession,
  type LocalAuthSession,
} from '../lib/localAuthSession';

export interface ActiveAuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  emailVerified: boolean;
  authMode: 'firebase' | 'local_preview';
}

interface AuthContextValue {
  firebaseUser: ActiveAuthUser | null;
  profile: UserProfile | null;
  authLoading: boolean;
  profileLoading: boolean;
  authError: string | null;
  isLocalPreviewHost: boolean;
  clearAuthError: () => void;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (name: string, email: string, password: string) => Promise<void>;
  sendResetEmail: (email: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  refreshAuthUser: () => Promise<void>;
  logout: () => Promise<void>;
  saveProfile: (data: Omit<UserProfile, 'uid' | 'createdAt' | 'updatedAt'>) => Promise<UserProfile>;
  reloadProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function toActiveUserFromFirebase(user: User): ActiveAuthUser {
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    photoURL: user.photoURL,
    emailVerified: user.emailVerified,
    authMode: 'firebase',
  };
}

function toActiveUserFromLocal(session: LocalAuthSession): ActiveAuthUser {
  return {
    uid: session.user.uid,
    email: session.user.email,
    displayName: session.user.displayName,
    photoURL: null,
    emailVerified: true,
    authMode: 'local_preview',
  };
}

function friendlyFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  const msg = err instanceof Error ? err.message : String(err);

  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before completing. Try again when ready.';
    case 'auth/popup-blocked':
      return 'Browser blocked the sign-in popup. Allow popups for this site and try again.';
    case 'auth/unauthorized-domain':
      return 'Google Sign-In is restricted to authorized Firebase domains (localhost is not listed in Firebase Console for this project). Use Email & Password below to sign up or log in locally immediately!';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is currently unavailable on this Firebase project. Please try again shortly.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. Check your credentials or switch to Sign Up to create an account.';
    case 'auth/email-already-in-use':
      return 'An account already exists with this email. Switch to Log In instead.';
    case 'auth/weak-password':
      return 'Choose a stronger password (at least 6 characters).';
    case 'auth/too-many-requests':
      return 'Too many sign-in attempts. Wait a few moments before trying again.';
    default:
      return msg || 'Authentication failed. Please try again.';
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<ActiveAuthUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const isLocalPreviewHost = isLocalhostOrigin();

  const loadProfileForUser = useCallback(async (user: ActiveAuthUser | null) => {
    if (!user) {
      setProfile(null);
      setProfileLoading(false);
      return;
    }
    setProfileLoading(true);
    try {
      const existing = await getUserProfile(user.uid);
      setProfile(existing);
    } catch (err) {
      console.error('Failed to load profile:', err);
      setProfile(null);
    } finally {
      setProfileLoading(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!mounted) return;
      if (fbUser) {
        clearLocalAuthSession();
        const active = toActiveUserFromFirebase(fbUser);
        setFirebaseUser(active);
        setAuthLoading(false);
        void loadProfileForUser(active);
        return;
      }

      // Check for an existing server-verified local session when running on localhost
      const localSession = getLocalAuthSession();
      if (localSession) {
        const valid = await localAuthVerifySession(localSession.token);
        if (!mounted) return;
        if (valid) {
          const active = toActiveUserFromLocal(localSession);
          setFirebaseUser(active);
          setAuthLoading(false);
          void loadProfileForUser(active);
          return;
        }
        clearLocalAuthSession();
      }

      setFirebaseUser(null);
      setProfile(null);
      setAuthLoading(false);
    });

    return () => {
      mounted = false;
      unsub();
    };
  }, [loadProfileForUser]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      clearLocalAuthSession();
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const friendly = friendlyFirebaseAuthError(err);
      setAuthError(friendly);
      throw new Error(friendly);
    }
  }, []);

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      setAuthError(null);

      // On localhost, use Pit Wall's local server auth directly if Firebase Email/Password is disabled
      if (isLocalPreviewHost) {
        try {
          const session = await localAuthLogin({ email: email.trim(), password });
          setLocalAuthSession(session);
          const active = toActiveUserFromLocal(session);
          setFirebaseUser(active);
          await loadProfileForUser(active);
          return;
        } catch (localErr) {
          const msg = localErr instanceof Error ? localErr.message : 'Sign-in failed.';
          setAuthError(msg);
          throw new Error(msg);
        }
      }

      try {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      } catch (err) {
        const code = (err as { code?: string })?.code;
        if (code === 'auth/operation-not-allowed' && isLocalhostOrigin()) {
          const session = await localAuthLogin({ email: email.trim(), password });
          setLocalAuthSession(session);
          const active = toActiveUserFromLocal(session);
          setFirebaseUser(active);
          await loadProfileForUser(active);
          return;
        }
        const friendly = friendlyFirebaseAuthError(err);
        setAuthError(friendly);
        throw new Error(friendly);
      }
    },
    [isLocalPreviewHost, loadProfileForUser]
  );

  const registerWithEmail = useCallback(
    async (name: string, email: string, password: string) => {
      setAuthError(null);

      if (isLocalPreviewHost) {
        try {
          const session = await localAuthRegister({
            name: name.trim() || email.split('@')[0] || 'Student',
            email: email.trim(),
            password,
          });
          setLocalAuthSession(session);
          const active = toActiveUserFromLocal(session);
          setFirebaseUser(active);
          await loadProfileForUser(active);
          return;
        } catch (localErr) {
          const msg = localErr instanceof Error ? localErr.message : 'Registration failed.';
          setAuthError(msg);
          throw new Error(msg);
        }
      }

      try {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        if (name.trim()) {
          await updateProfile(cred.user, { displayName: name.trim() });
        }
        const active = toActiveUserFromFirebase(cred.user);
        setFirebaseUser(active);
        await loadProfileForUser(active);
      } catch (err) {
        const friendly = friendlyFirebaseAuthError(err);
        setAuthError(friendly);
        throw new Error(friendly);
      }
    },
    [isLocalPreviewHost, loadProfileForUser]
  );

  const sendResetEmail = useCallback(async (email: string) => {
    setAuthError(null);
    if (isLocalhostOrigin()) {
      const msg =
        'Password reset emails require Firebase Email/Password to be enabled in Firebase Console. On localhost, you can register a new local account under Sign Up.';
      setAuthError(msg);
      throw new Error(msg);
    }
    try {
      await sendPasswordResetEmail(auth, email.trim());
    } catch (err) {
      const friendly = friendlyFirebaseAuthError(err);
      setAuthError(friendly);
      throw new Error(friendly);
    }
  }, []);

  const resendVerificationEmail = useCallback(async () => {
    if (!auth.currentUser) return;
    setAuthError(null);
    try {
      await sendEmailVerification(auth.currentUser);
    } catch (err) {
      const friendly = friendlyFirebaseAuthError(err);
      setAuthError(friendly);
      throw new Error(friendly);
    }
  }, []);

  const refreshAuthUser = useCallback(async () => {
    if (!auth.currentUser) return;
    await auth.currentUser.reload();
    const active = toActiveUserFromFirebase(auth.currentUser);
    setFirebaseUser(active);
    await loadProfileForUser(active);
  }, [loadProfileForUser]);

  const logout = useCallback(async () => {
    setAuthError(null);
    clearLocalAuthSession();
    if (auth.currentUser) {
      await signOut(auth);
    }
    setFirebaseUser(null);
    setProfile(null);
  }, []);

  const saveProfile = useCallback(
    async (data: Omit<UserProfile, 'uid' | 'createdAt' | 'updatedAt'>) => {
      const uid = auth.currentUser?.uid || firebaseUser?.uid;
      if (!uid) throw new Error('Not signed in.');
      const saved = await saveUserProfile(uid, data, profile === null);
      setProfile(saved);
      return saved;
    },
    [profile, firebaseUser?.uid]
  );

  const reloadProfile = useCallback(async () => {
    await loadProfileForUser(firebaseUser);
  }, [loadProfileForUser, firebaseUser]);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        authLoading,
        profileLoading,
        authError,
        isLocalPreviewHost,
        clearAuthError: () => setAuthError(null),
        signInWithGoogle,
        signInWithEmail,
        registerWithEmail,
        sendResetEmail,
        resendVerificationEmail,
        refreshAuthUser,
        logout,
        saveProfile,
        reloadProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
