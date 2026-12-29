import type { User } from 'firebase/auth';
import {
  deleteDoc,
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import type {
  DirectoryEntry,
  EmpireAccount,
  ImageSourceType,
  ImageVerificationStatus,
  OrderStatus,
} from '../types';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  CODE_PATTERN,
  formatEmpire,
  generateDocId,
  generateEmpireCode,
  LIMITS,
} from './validation';
import {
  assertActionAllowed,
  assertTransferVolumeAllowed,
  recordTransferVolume,
  withInFlightLock,
} from './antiAbuseGuard';

import { PRIVACY_POLICY_VERSION } from './privacyPolicy';

export interface OnboardingProfileInput {
  fullName: string;
  age: number;
  gender: string;
  privacyAccepted: boolean;
  privacyVersion?: string;
}

export async function openEmpireAccount(
  user: User,
  profile: OnboardingProfileInput,
): Promise<string> {
  const cleanName = profile.fullName.trim().slice(0, LIMITS.DISPLAY_NAME_MAX);
  if (cleanName.length < 2) {
    throw new Error('Ingresa tu nombre completo (mínimo 2 caracteres).');
  }
  const age = Math.trunc(profile.age);
  if (!Number.isInteger(age) || age < 1 || age > 120) {
    throw new Error('Ingresa una edad válida entre 1 y 120 años.');
  }
  const cleanGender = profile.gender.trim().slice(0, 40);
  if (!cleanGender) {
    throw new Error('Selecciona tu género.');
  }
  if (!profile.privacyAccepted) {
    throw new Error('Debes leer y aceptar las Políticas de Privacidad para usar tu cuenta.');
  }

  assertActionAllowed('account_open');
  return withInFlightLock(`open:${user.uid}`, async () => {
    const uid = user.uid;
    const safeEmail = (user.email?.trim() || '').slice(0, LIMITS.EMAIL_MAX);
    if (!safeEmail) {
      throw new Error('Tu cuenta de Google debe tener un correo electrónico verificado.');
    }

    // Pick a unique BE-XXXXXX code
    let accountCode = generateEmpireCode();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const dirSnap = await getDoc(doc(db, 'directory', accountCode));
      if (!dirSnap.exists()) break;
      accountCode = generateEmpireCode();
    }

    const accRef = doc(db, 'empireAccounts', uid);
    const dirRef = doc(db, 'directory', accountCode);
    const policyVersion = (profile.privacyVersion || PRIVACY_POLICY_VERSION).slice(0, 40);

    try {
      const batch = writeBatch(db);
      batch.set(accRef, {
        ownerId: uid,
        displayName: cleanName,
        fullName: cleanName,
        age,
        gender: cleanGender,
        privacyAccepted: true,
        privacyAcceptedAt: serverTimestamp(),
        privacyVersion: policyVersion,
        email: safeEmail,
        accountCode,
        balanceCents: 0,
        lastTxId: '',
        frozen: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(dirRef, {
        ownerId: uid,
        displayName: cleanName,
        accountCode,
      });
      await batch.commit();
      return accountCode;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `empireAccounts/${uid}`);
    }
  });
}

export async function completeOnboardingProfile(
  account: EmpireAccount,
  profile: OnboardingProfileInput,
): Promise<void> {
  const cleanName = profile.fullName.trim().slice(0, LIMITS.DISPLAY_NAME_MAX);
  if (cleanName.length < 2) {
    throw new Error('Ingresa tu nombre completo (mínimo 2 caracteres).');
  }
  const age = Math.trunc(profile.age);
  if (!Number.isInteger(age) || age < 1 || age > 120) {
    throw new Error('Ingresa una edad válida entre 1 y 120 años.');
  }
  const cleanGender = profile.gender.trim().slice(0, 40);
  if (!cleanGender) {
    throw new Error('Selecciona tu género.');
  }
  if (!profile.privacyAccepted) {
    throw new Error('Debes leer y aceptar las Políticas de Privacidad para usar tu cuenta.');
  }

  assertActionAllowed('profile');
  return withInFlightLock(`onboard:${account.ownerId}`, async () => {
    const policyVersion = (profile.privacyVersion || PRIVACY_POLICY_VERSION).slice(0, 40);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'empireAccounts', account.ownerId), {
        displayName: cleanName,
        fullName: cleanName,
        age,
        gender: cleanGender,
        privacyAccepted: true,
        privacyAcceptedAt: serverTimestamp(),
        privacyVersion: policyVersion,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'directory', account.accountCode), {
        displayName: cleanName,
      });
      await batch.commit();
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `empireAccounts/${account.ownerId}`,
      );
    }
  });
}

export async function updateMyDisplayName(
  userId: string,
  accountCode: string,
  newName: string,
): Promise<void> {
  const cleanName = newName.trim().slice(0, LIMITS.DISPLAY_NAME_MAX);
  if (!cleanName) {
    throw new Error('Ingresa un nombre válido.');
  }
  assertActionAllowed('profile');
  return withInFlightLock(`profile:${userId}`, async () => {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'empireAccounts', userId), {
      displayName: cleanName,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'directory', accountCode), {
      displayName: cleanName,
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `empireAccounts/${userId}`);
  }
  });
}

export async function lookupDirectoryByCode(
  rawCode: string,
): Promise<DirectoryEntry | null> {
  const code = rawCode.trim().toUpperCase();
  if (!CODE_PATTERN.test(code)) {
    throw new Error('Formato de código inválido. Usa el formato BE-XXXXXX.');
  }
  assertActionAllowed('lookup');
  const path = `directory/${code}`;
  try {
    const snap = await getDoc(doc(db, 'directory', code));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      ownerId: String(data.ownerId ?? ''),
      displayName: String(data.displayName ?? ''),
      accountCode: String(data.accountCode ?? code),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function payStudentByCode(
  senderUid: string,
  recipient: DirectoryEntry,
  amountCents: number,
  concept: string,
): Promise<string> {
  if (recipient.ownerId === senderUid) {
    throw new Error('No puedes transferir saldo a tu propia cuenta.');
  }
  if (
    !Number.isSafeInteger(amountCents) ||
    amountCents < LIMITS.AMOUNT_CENTS_MIN ||
    amountCents > LIMITS.BALANCE_CENTS_MAX
  ) {
    throw new Error('Ingresa un monto válido mayor a 0.00 I$.');
  }
  assertTransferVolumeAllowed(amountCents);
  assertActionAllowed('transfer');
  return withInFlightLock(`pay:${senderUid}`, async () => {
  const cleanConcept = concept.trim().slice(0, LIMITS.CONCEPT_MAX);

  const txId = generateDocId('tx');
  const fromRef = doc(db, 'empireAccounts', senderUid);
  const toRef = doc(db, 'empireAccounts', recipient.ownerId);
  const txRef = doc(db, 'empireLedger', txId);

  try {
    await runTransaction(db, async (tx) => {
      const fromSnap = await tx.get(fromRef);
      const toSnap = await tx.get(toRef);
      if (!fromSnap.exists()) {
        throw new Error('Primero abre tu cuenta Empire.');
      }
      if (!toSnap.exists()) {
        throw new Error('La cuenta destino ya no existe.');
      }
      const fromData = fromSnap.data();
      const toData = toSnap.data();

      if (fromData.frozen === true) {
        throw new Error('Tu cuenta está congelada. Contacta al administrador.');
      }
      if (toData.frozen === true) {
        throw new Error('La cuenta del destinatario está congelada.');
      }
      if (fromData.balanceCents < amountCents) {
        throw new Error('Saldo insuficiente para realizar este pago.');
      }
      if (toData.balanceCents + amountCents > LIMITS.BALANCE_CENTS_MAX) {
        throw new Error('El destinatario alcanzó el límite máximo de saldo.');
      }

      const fromLabel = `${String(fromData.displayName)} (${String(fromData.accountCode)})`.slice(0, 80);
      const toLabel = `${String(toData.displayName)} (${String(toData.accountCode)})`.slice(0, 80);

      tx.update(fromRef, {
        balanceCents: fromData.balanceCents - amountCents,
        lastTxId: txId,
        updatedAt: serverTimestamp(),
      });
      tx.update(toRef, {
        balanceCents: toData.balanceCents + amountCents,
        lastTxId: txId,
        updatedAt: serverTimestamp(),
      });
      tx.set(txRef, {
        kind: 'payment',
        fromUserId: senderUid,
        fromLabel,
        toUserId: recipient.ownerId,
        toLabel,
        participants: [senderUid, recipient.ownerId],
        amountCents,
        concept: cleanConcept,
        createdAt: serverTimestamp(),
      });
    });
    recordTransferVolume(amountCents);
    return txId;
  } catch (error) {
    if (error instanceof Error && !error.message.includes('Missing or insufficient permissions')) {
      const known = [
        'Primero abre',
        'La cuenta',
        'Tu cuenta está congelada',
        'Saldo insuficiente',
        'El destinatario',
      ];
      if (known.some((k) => error.message.startsWith(k))) throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `empireLedger/${txId}`);
  }
  });
}

export async function purchaseStoreItem(
  buyerUid: string,
  itemId: string,
  quantity: number,
  note: string,
): Promise<string> {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > LIMITS.QTY_MAX) {
    throw new Error('La cantidad debe ser un entero entre 1 y 99.');
  }
  assertActionAllowed('purchase');
  return withInFlightLock(`purchase:${buyerUid}`, async () => {
  const cleanNote = note.trim().slice(0, LIMITS.NOTE_MAX);
  const orderId = generateDocId('ord');
  const txId = generateDocId('tx');

  const buyerRef = doc(db, 'empireAccounts', buyerUid);
  const itemRef = doc(db, 'storeItems', itemId);
  const orderRef = doc(db, 'orders', orderId);
  const txRef = doc(db, 'empireLedger', txId);

  try {
    await runTransaction(db, async (tx) => {
      const buyerSnap = await tx.get(buyerRef);
      const itemSnap = await tx.get(itemRef);
      if (!buyerSnap.exists()) {
        throw new Error('Primero abre tu cuenta Imperial.');
      }
      if (!itemSnap.exists()) {
        throw new Error('Este artículo ya no está disponible.');
      }

      const buyer = buyerSnap.data();
      const item = itemSnap.data();

      if (buyer.frozen === true) {
        throw new Error('Tu cuenta está congelada. No puedes realizar compras.');
      }
      if (item.available !== true) {
        throw new Error('Este artículo está pausado temporalmente.');
      }
      if (item.stock < quantity) {
        throw new Error('Stock insuficiente para la cantidad seleccionada.');
      }

      const rawSellerId = typeof item.sellerId === 'string' ? item.sellerId : '';
      const isPeerSale =
        rawSellerId.length > 0 &&
        rawSellerId !== 'BANKEMPIRE';

      if (isPeerSale && rawSellerId === buyerUid) {
        throw new Error('No puedes comprar tu propio producto.');
      }

      const totalCents = Number(item.priceCents) * quantity;
      const maxAllowed = isPeerSale
        ? LIMITS.STUDENT_PAYMENT_MAX_CENTS
        : LIMITS.STUDENT_PURCHASE_MAX_CENTS;
      if (totalCents > maxAllowed) {
        throw new Error(
          `Por seguridad, el máximo por pedido es ${formatEmpire(maxAllowed)}.`,
        );
      }
      if (buyer.balanceCents < totalCents) {
        throw new Error('Saldo I$ insuficiente para completar esta compra.');
      }

      const fromLabel = `${String(buyer.displayName)} (${String(buyer.accountCode)})`.slice(0, 80);
      const concept = `${quantity}× ${String(item.title)}`.slice(0, LIMITS.CONCEPT_MAX);

      if (isPeerSale) {
        const sellerRef = doc(db, 'empireAccounts', rawSellerId);
        const sellerSnap = await tx.get(sellerRef);
        if (!sellerSnap.exists()) {
          throw new Error('La cuenta del vendedor ya no existe.');
        }
        const seller = sellerSnap.data();
        if (seller.frozen === true) {
          throw new Error('La cuenta del vendedor está congelada temporalmente.');
        }
        if (seller.balanceCents + totalCents > LIMITS.BALANCE_CENTS_MAX) {
          throw new Error('La cuenta del vendedor alcanzó el límite máximo de saldo.');
        }
        const sellerLabel = `${String(seller.displayName)} (${String(seller.accountCode)})`.slice(0, 80);

        tx.update(buyerRef, {
          balanceCents: buyer.balanceCents - totalCents,
          lastTxId: txId,
          updatedAt: serverTimestamp(),
        });
        tx.update(sellerRef, {
          balanceCents: seller.balanceCents + totalCents,
          lastTxId: txId,
          updatedAt: serverTimestamp(),
        });
        tx.update(itemRef, {
          stock: item.stock - quantity,
          lastOrderId: orderId,
          updatedAt: serverTimestamp(),
        });
        tx.set(orderRef, {
          buyerId: buyerUid,
          buyerName: String(buyer.displayName).slice(0, LIMITS.DISPLAY_NAME_MAX),
          buyerAccountCode: String(buyer.accountCode),
          sellerId: rawSellerId,
          sellerName: String(seller.displayName).slice(0, LIMITS.DISPLAY_NAME_MAX),
          itemId,
          itemTitle: String(item.title).slice(0, LIMITS.ITEM_TITLE_MAX),
          quantity,
          totalCents,
          note: cleanNote,
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        tx.set(txRef, {
          kind: 'payment',
          fromUserId: buyerUid,
          fromLabel,
          toUserId: rawSellerId,
          toLabel: sellerLabel,
          participants: [buyerUid, rawSellerId],
          amountCents: totalCents,
          concept,
          createdAt: serverTimestamp(),
        });
      } else {
        tx.update(buyerRef, {
          balanceCents: buyer.balanceCents - totalCents,
          lastTxId: txId,
          updatedAt: serverTimestamp(),
        });
        tx.update(itemRef, {
          stock: item.stock - quantity,
          lastOrderId: orderId,
          updatedAt: serverTimestamp(),
        });
        tx.set(orderRef, {
          buyerId: buyerUid,
          buyerName: String(buyer.displayName).slice(0, LIMITS.DISPLAY_NAME_MAX),
          buyerAccountCode: String(buyer.accountCode),
          sellerId: 'BANKEMPIRE',
          sellerName: 'Tienda Imperial Bank',
          itemId,
          itemTitle: String(item.title).slice(0, LIMITS.ITEM_TITLE_MAX),
          quantity,
          totalCents,
          note: cleanNote,
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        tx.set(txRef, {
          kind: 'purchase',
          fromUserId: buyerUid,
          fromLabel,
          toUserId: 'BANKEMPIRE',
          toLabel: 'Tienda Imperial Bank',
          participants: [buyerUid, 'BANKEMPIRE'],
          amountCents: totalCents,
          concept,
          createdAt: serverTimestamp(),
        });
      }
    });
    return orderId;
  } catch (error) {
    if (error instanceof Error && !error.message.includes('Missing or insufficient permissions')) {
      const known = [
        'Primero abre',
        'Este artículo',
        'Tu cuenta está congelada',
        'Stock insuficiente',
        'No puedes comprar',
        'Por seguridad,',
        'Saldo I$ insuficiente',
        'La cuenta del vendedor',
      ];
      if (known.some((k) => error.message.startsWith(k))) throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `orders/${orderId}`);
  }
  });
}

// --- Admin / Director Operations ---

export async function adminAdjustFunds(
  studentUid: string,
  kind: 'mint' | 'debit',
  amountCents: number,
  concept: string,
): Promise<string> {
  if (
    !Number.isSafeInteger(amountCents) ||
    amountCents < LIMITS.AMOUNT_CENTS_MIN ||
    amountCents > LIMITS.BALANCE_CENTS_MAX
  ) {
    throw new Error('Ingresa un monto válido mayor a 0.00 I$.');
  }
  assertActionAllowed('admin_write');
  const cleanConcept = concept.trim().slice(0, LIMITS.CONCEPT_MAX);
  const txId = generateDocId('tx');
  const accRef = doc(db, 'empireAccounts', studentUid);
  const txRef = doc(db, 'empireLedger', txId);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(accRef);
      if (!snap.exists()) {
        throw new Error('La cuenta del estudiante no existe.');
      }
      const acc = snap.data();
      const nextBalance =
        kind === 'mint'
          ? acc.balanceCents + amountCents
          : acc.balanceCents - amountCents;

      if (nextBalance < 0) {
        throw new Error('El descuento supera el balance actual del estudiante.');
      }
      if (nextBalance > LIMITS.BALANCE_CENTS_MAX) {
        throw new Error('El monto supera el límite máximo permitido.');
      }

      const studentLabel = `${String(acc.displayName)} (${String(acc.accountCode)})`.slice(0, 80);

      tx.update(accRef, {
        balanceCents: nextBalance,
        lastTxId: txId,
        updatedAt: serverTimestamp(),
      });
      tx.set(txRef, {
        kind,
        fromUserId: kind === 'mint' ? 'BANKEMPIRE' : studentUid,
        fromLabel: kind === 'mint' ? 'Banco Central Empire' : studentLabel,
        toUserId: kind === 'mint' ? studentUid : 'BANKEMPIRE',
        toLabel: kind === 'mint' ? studentLabel : 'Banco Central Empire',
        participants:
          kind === 'mint' ? ['BANKEMPIRE', studentUid] : [studentUid, 'BANKEMPIRE'],
        amountCents,
        concept: cleanConcept,
        createdAt: serverTimestamp(),
      });
    });
    return txId;
  } catch (error) {
    if (error instanceof Error && !error.message.includes('Missing or insufficient permissions')) {
      const known = ['La cuenta', 'El descuento', 'El monto'];
      if (known.some((k) => error.message.startsWith(k))) throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `empireLedger/${txId}`);
  }
}

export async function adminSetStudentFrozen(
  studentUid: string,
  frozen: boolean,
): Promise<void> {
  assertActionAllowed('admin_write');
  try {
    await updateDoc(doc(db, 'empireAccounts', studentUid), {
      frozen,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `empireAccounts/${studentUid}`);
  }
}

export async function adminDeleteStudentAccount(
  student: EmpireAccount,
): Promise<void> {
  assertActionAllowed('admin_write');
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'empireAccounts', student.ownerId));
    batch.delete(doc(db, 'directory', student.accountCode));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `empireAccounts/${student.ownerId}`);
  }
}

export interface StoreItemInput {
  title: string;
  description: string;
  category: string;
  priceCents: number;
  stock: number;
  available: boolean;
  imageUrl?: string;
  imageDataUrl?: string;
  imageSource?: ImageSourceType;
  imageVerified?: boolean;
  imageVerificationStatus?: ImageVerificationStatus;
  imageVerificationNote?: string;
  imageSha256?: string;
}

function validateStoreItemInput(input: StoreItemInput, maxPriceCents: number) {
  const title = input.title.trim();
  const category = input.category.trim() || 'General';
  if (title.length < LIMITS.ITEM_TITLE_MIN || title.length > LIMITS.ITEM_TITLE_MAX) {
    throw new Error('El título debe tener entre 2 y 60 caracteres.');
  }
  if (!Number.isSafeInteger(input.priceCents) || input.priceCents < 1) {
    throw new Error('El precio debe ser mayor a 0.00 I$.');
  }
  if (input.priceCents > maxPriceCents) {
    throw new Error(`El precio máximo permitido es ${formatEmpire(maxPriceCents)}.`);
  }
  if (
    !Number.isInteger(input.stock) ||
    input.stock < 0 ||
    input.stock > LIMITS.STOCK_MAX
  ) {
    throw new Error('La cantidad de copias debe estar entre 0 y 100,000.');
  }
  return { title, category: category.slice(0, LIMITS.ITEM_CATEGORY_MAX) };
}

function buildImagePayload(input: StoreItemInput) {
  const imageUrl = (input.imageUrl ?? '').trim().slice(0, 500);
  const imageDataUrl = (input.imageDataUrl ?? '').trim();
  const imageSource: ImageSourceType = input.imageSource ?? 'none';
  const imageVerificationStatus: ImageVerificationStatus =
    input.imageVerificationStatus ?? 'review';
  const imageVerified = input.imageVerified === true;
  const imageVerificationNote = (input.imageVerificationNote ?? '').trim().slice(0, 180);
  const imageSha256 = (input.imageSha256 ?? '').trim().slice(0, 64);

  if (imageDataUrl.length > 138000) {
    throw new Error('La imagen comprimida supera el tamaño permitido.');
  }
  return {
    imageUrl,
    imageDataUrl,
    imageSource,
    imageVerified,
    imageVerificationStatus,
    imageVerificationNote,
    imageSha256,
  };
}

export async function publishStudentStoreItem(
  account: EmpireAccount,
  input: StoreItemInput,
): Promise<string> {
  if (account.frozen) {
    throw new Error('Tu cuenta está congelada. No puedes publicar productos.');
  }
  const { title, category } = validateStoreItemInput(
    input,
    LIMITS.STUDENT_PAYMENT_MAX_CENTS,
  );
  const imagePayload = buildImagePayload(input);
  if (!imagePayload.imageDataUrl && !imagePayload.imageUrl) {
    throw new Error('Debes adjuntar una fotografía real verificada de tu producto.');
  }

  assertActionAllowed('profile');
  const itemId = generateDocId('item');
  try {
    await setDoc(doc(db, 'storeItems', itemId), {
      title,
      description: input.description.trim().slice(0, LIMITS.ITEM_DESC_MAX),
      category,
      priceCents: input.priceCents,
      stock: input.stock,
      available: input.available,
      lastOrderId: '',
      sellerId: account.ownerId,
      sellerName: account.displayName.slice(0, LIMITS.DISPLAY_NAME_MAX),
      sellerAccountCode: account.accountCode,
      ...imagePayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return itemId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `storeItems/${itemId}`);
  }
}

export async function updateStudentStoreItem(
  itemId: string,
  input: StoreItemInput,
): Promise<void> {
  const { title, category } = validateStoreItemInput(
    input,
    LIMITS.STUDENT_PAYMENT_MAX_CENTS,
  );
  const imagePayload = buildImagePayload(input);
  if (!imagePayload.imageDataUrl && !imagePayload.imageUrl) {
    throw new Error('Debes mantener una fotografía real verificada de tu producto.');
  }

  assertActionAllowed('profile');
  try {
    await updateDoc(doc(db, 'storeItems', itemId), {
      title,
      description: input.description.trim().slice(0, LIMITS.ITEM_DESC_MAX),
      category,
      priceCents: input.priceCents,
      stock: input.stock,
      available: input.available,
      ...imagePayload,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `storeItems/${itemId}`);
  }
}

export async function deleteStudentStoreItem(itemId: string): Promise<void> {
  assertActionAllowed('profile');
  try {
    await deleteDoc(doc(db, 'storeItems', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `storeItems/${itemId}`);
  }
}

export async function sellerSetOrderDelivered(
  orderId: string,
  status: OrderStatus,
): Promise<void> {
  assertActionAllowed('profile');
  try {
    await updateDoc(doc(db, 'orders', orderId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${orderId}`);
  }
}

export async function adminCreateStoreItem(input: StoreItemInput): Promise<string> {
  const { title, category } = validateStoreItemInput(
    input,
    LIMITS.BALANCE_CENTS_MAX,
  );
  const imagePayload = buildImagePayload(input);

  assertActionAllowed('admin_write');
  const itemId = generateDocId('item');
  try {
    await setDoc(doc(db, 'storeItems', itemId), {
      title,
      description: input.description.trim().slice(0, LIMITS.ITEM_DESC_MAX),
      category,
      priceCents: input.priceCents,
      stock: input.stock,
      available: input.available,
      lastOrderId: '',
      sellerId: 'BANKEMPIRE',
      sellerName: 'Imperial Bank Oficial',
      sellerAccountCode: 'BE-BANK00',
      ...imagePayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return itemId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `storeItems/${itemId}`);
  }
}

export async function adminUpdateStoreItem(
  itemId: string,
  input: StoreItemInput,
): Promise<void> {
  const { title, category } = validateStoreItemInput(
    input,
    LIMITS.BALANCE_CENTS_MAX,
  );
  const imagePayload = buildImagePayload(input);

  assertActionAllowed('admin_write');
  try {
    const payload: Record<string, unknown> = {
      title,
      description: input.description.trim().slice(0, LIMITS.ITEM_DESC_MAX),
      category,
      priceCents: input.priceCents,
      stock: input.stock,
      available: input.available,
      updatedAt: serverTimestamp(),
    };
    if (input.imageSource !== undefined) {
      Object.assign(payload, imagePayload);
    }
    await updateDoc(doc(db, 'storeItems', itemId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `storeItems/${itemId}`);
  }
}

export async function adminReviewItemImage(
  itemId: string,
  status: ImageVerificationStatus,
  note: string,
): Promise<void> {
  assertActionAllowed('admin_write');
  try {
    await updateDoc(doc(db, 'storeItems', itemId), {
      imageVerified: status === 'verified',
      imageVerificationStatus: status,
      imageVerificationNote: note.trim().slice(0, 180),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `storeItems/${itemId}`);
  }
}

export async function adminDeleteStoreItem(itemId: string): Promise<void> {
  assertActionAllowed('admin_write');
  try {
    await deleteDoc(doc(db, 'storeItems', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `storeItems/${itemId}`);
  }
}

export async function adminSetOrderStatus(
  orderId: string,
  status: OrderStatus,
): Promise<void> {
  assertActionAllowed('admin_write');
  try {
    await updateDoc(doc(db, 'orders', orderId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${orderId}`);
  }
}
