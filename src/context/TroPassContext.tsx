import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { collection, doc, limit, onSnapshot, query, where } from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../lib/firebase';
import { troPassApi } from '../services/api/tropassClient';
import type {
  NotificationItem,
  Transaction,
  UserProfile,
  Vehicle,
  VehicleSpendingLimit,
  VirtualCredential,
} from '../types/tropass';

interface TroPassContextValue {
  user: User | null;
  authReady: boolean;
  dataLoading: boolean;
  profile: UserProfile | null;
  vehicles: Vehicle[];
  vehicleLimits: VehicleSpendingLimit[];
  getLimitByVehicleId: (vehicleId: string) => VehicleSpendingLimit | undefined;
  credentials: VirtualCredential[];
  getCredentialByVehicleId: (vehicleId: string) => VirtualCredential | undefined;
  transactions: Transaction[];
  notifications: NotificationItem[];
  unreadCount: number;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
}

const TroPassContext = createContext<TroPassContextValue | null>(null);

export function TroPassProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [dataLoading, setDataLoading] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [vehicleLimits, setVehicleLimits] = useState<VehicleSpendingLimit[]>([]);
  const [credentials, setCredentials] = useState<VirtualCredential[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        setDataLoading(true);
        try {
          await troPassApi.ensureUserProfile({
            uid: firebaseUser.uid,
            displayName: firebaseUser.displayName,
            email: firebaseUser.email,
          });
        } catch (err) {
          console.error('Error initializing TroPass profile:', err);
        }
      } else {
        setProfile(null);
        setVehicles([]);
        setVehicleLimits([]);
        setCredentials([]);
        setTransactions([]);
        setNotifications([]);
        setDataLoading(false);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const uid = user?.uid;

  useEffect(() => {
    if (!authReady || !uid) return;

    const userPath = `users/${uid}`;
    const unsubProfile = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) {
          setProfile(snap.data() as UserProfile);
        }
        setDataLoading(false);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, userPath);
      }
    );

    const vehiclesPath = `users/${uid}/vehicles`;
    const vehiclesQuery = query(
      collection(db, 'users', uid, 'vehicles'),
      where('userId', '==', uid),
      limit(30)
    );
    const unsubVehicles = onSnapshot(
      vehiclesQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as Vehicle)
          .sort((a, b) => (b.createdAt?.toMillis() ?? Date.now()) - (a.createdAt?.toMillis() ?? Date.now()));
        setVehicles(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, vehiclesPath);
      }
    );

    const credentialsPath = `users/${uid}/credentials`;
    const credentialsQuery = query(
      collection(db, 'users', uid, 'credentials'),
      where('ownerId', '==', uid),
      limit(30)
    );
    const unsubCredentials = onSnapshot(
      credentialsQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as VirtualCredential)
          .sort((a, b) => (b.createdAt?.toMillis() ?? Date.now()) - (a.createdAt?.toMillis() ?? Date.now()));
        setCredentials(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, credentialsPath);
      }
    );

    const txPath = `users/${uid}/transactions`;
    const txQuery = query(
      collection(db, 'users', uid, 'transactions'),
      where('userId', '==', uid),
      limit(60)
    );
    const unsubTx = onSnapshot(
      txQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as Transaction)
          .sort((a, b) => (b.createdAt?.toMillis() ?? Date.now()) - (a.createdAt?.toMillis() ?? Date.now()));
        setTransactions(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, txPath);
      }
    );

    const notifPath = `users/${uid}/notifications`;
    const notifQuery = query(
      collection(db, 'users', uid, 'notifications'),
      where('userId', '==', uid),
      limit(40)
    );
    const unsubNotif = onSnapshot(
      notifQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as NotificationItem)
          .sort((a, b) => (b.createdAt?.toMillis() ?? Date.now()) - (a.createdAt?.toMillis() ?? Date.now()));
        setNotifications(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, notifPath);
      }
    );

    const limitsPath = `users/${uid}/vehicleLimits`;
    const limitsQuery = query(
      collection(db, 'users', uid, 'vehicleLimits'),
      where('userId', '==', uid),
      limit(30)
    );
    const unsubLimits = onSnapshot(
      limitsQuery,
      (snap) => {
        setVehicleLimits(snap.docs.map((d) => d.data() as VehicleSpendingLimit));
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, limitsPath);
      }
    );

    return () => {
      unsubProfile();
      unsubVehicles();
      unsubLimits();
      unsubCredentials();
      unsubTx();
      unsubNotif();
    };
  }, [authReady, uid]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/popup-closed-by-user') {
        setAuthError('Inicio de sesión cancelado. Intenta nuevamente.');
      } else {
        setAuthError('No se pudo iniciar sesión con Google. Verifica que las ventanas emergentes estén permitidas.');
      }
    }
  }, []);

  const logout = useCallback(async () => {
    await signOut(auth);
  }, []);

  const getCredentialByVehicleId = useCallback(
    (vehicleId: string) => credentials.find((c) => c.vehicleId === vehicleId),
    [credentials]
  );

  const getLimitByVehicleId = useCallback(
    (vehicleId: string) => vehicleLimits.find((l) => l.vehicleId === vehicleId),
    [vehicleLimits]
  );

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <TroPassContext.Provider
      value={{
        user,
        authReady,
        dataLoading,
        profile,
        vehicles,
        vehicleLimits,
        getLimitByVehicleId,
        credentials,
        getCredentialByVehicleId,
        transactions,
        notifications,
        unreadCount,
        authError,
        signInWithGoogle,
        logout,
      }}
    >
      {children}
    </TroPassContext.Provider>
  );
}

export function useTroPass(): TroPassContextValue {
  const ctx = useContext(TroPassContext);
  if (!ctx) throw new Error('useTroPass debe usarse dentro de TroPassProvider');
  return ctx;
}
