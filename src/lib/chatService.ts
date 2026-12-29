import {
  arrayRemove,
  arrayUnion,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import type {
  ChatReportReason,
  ChatReportStatus,
  EmpireAccount,
  StoreChat,
} from '../types';
import { db, handleFirestoreError, OperationType } from './firebase';
import { generateDocId } from './validation';
import {
  buildChatId,
  canSendChatMessage,
  CHAT_MESSAGE_MAX_LENGTH,
  checkMessageSafety,
  recordChatMessageSent,
} from './chatSafety';

export interface StartChatTarget {
  userId: string;
  displayName: string;
  accountCode: string;
  itemId?: string;
  itemTitle?: string;
}

export async function getOrCreateStoreChat(
  myAccount: EmpireAccount,
  target: StartChatTarget,
): Promise<string> {
  if (myAccount.frozen) {
    throw new Error('Tu cuenta está congelada. No puedes abrir chats.');
  }
  if (!target.userId || target.userId === 'BANKEMPIRE') {
    throw new Error('No se puede abrir un chat con esta cuenta.');
  }
  if (target.userId === myAccount.ownerId) {
    throw new Error('No puedes abrir un chat contigo mismo.');
  }

  const chatId = await buildChatId(
    myAccount.ownerId,
    target.userId,
    target.itemId ?? '',
  );
  const chatRef = doc(db, 'storeChats', chatId);

  try {
    const existingSnap = await getDoc(chatRef);
    if (existingSnap.exists()) {
      return chatId;
    }

    const sortedFirst = myAccount.ownerId.localeCompare(target.userId) <= 0;
    const userA = sortedFirst
      ? {
          id: myAccount.ownerId,
          name: myAccount.displayName.slice(0, 80),
          code: myAccount.accountCode,
        }
      : {
          id: target.userId,
          name: target.displayName.slice(0, 80),
          code: target.accountCode,
        };
    const userB = sortedFirst
      ? {
          id: target.userId,
          name: target.displayName.slice(0, 80),
          code: target.accountCode,
        }
      : {
          id: myAccount.ownerId,
          name: myAccount.displayName.slice(0, 80),
          code: myAccount.accountCode,
        };

    await setDoc(chatRef, {
      participants: [userA.id, userB.id],
      userAId: userA.id,
      userAName: userA.name,
      userACode: userA.code,
      userBId: userB.id,
      userBName: userB.name,
      userBCode: userB.code,
      itemId: (target.itemId ?? '').slice(0, 128),
      itemTitle: (target.itemTitle ?? '').slice(0, 60),
      lastMessagePreview: '',
      lastSenderId: '',
      lastMessageAt: null,
      blockedBy: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return chatId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `storeChats/${chatId}`);
  }
}

export async function sendSafeChatMessage(
  myAccount: EmpireAccount,
  chat: StoreChat,
  rawText: string,
): Promise<void> {
  if (myAccount.frozen) {
    throw new Error('Tu cuenta está congelada. No puedes enviar mensajes.');
  }
  const otherId =
    chat.userAId === myAccount.ownerId ? chat.userBId : chat.userAId;
  if (chat.blockedBy.includes(otherId)) {
    throw new Error('Este usuario bloqueó la conversación.');
  }
  if (chat.blockedBy.includes(myAccount.ownerId)) {
    throw new Error('Tienes bloqueado este chat. Desbloquéalo para escribir.');
  }

  const safety = checkMessageSafety(rawText);
  if (!safety.ok) {
    throw new Error(safety.reason ?? 'Mensaje bloqueado por seguridad.');
  }
  const rate = canSendChatMessage(chat.id, rawText);
  if (!rate.ok) {
    throw new Error(rate.reason ?? 'Espera un momento antes de volver a enviar.');
  }

  const cleanText = rawText.trim().slice(0, CHAT_MESSAGE_MAX_LENGTH);
  const msgId = generateDocId('msg');
  const chatRef = doc(db, 'storeChats', chat.id);
  const msgRef = doc(db, 'storeChats', chat.id, 'messages', msgId);

  try {
    const batch = writeBatch(db);
    batch.set(msgRef, {
      chatId: chat.id,
      senderId: myAccount.ownerId,
      senderName: myAccount.displayName.slice(0, 80),
      senderCode: myAccount.accountCode,
      text: cleanText,
      safetyFlag: 'clean',
      deletedByAdmin: false,
      createdAt: serverTimestamp(),
    });
    batch.update(chatRef, {
      lastMessagePreview: cleanText.slice(0, 120),
      lastSenderId: myAccount.ownerId,
      lastMessageAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    recordChatMessageSent(chat.id, cleanText);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `storeChats/${chat.id}/messages/${msgId}`,
    );
  }
}

export async function toggleChatBlock(
  chatId: string,
  myUid: string,
  currentlyBlockedByMe: boolean,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'storeChats', chatId), {
      blockedBy: currentlyBlockedByMe ? arrayRemove(myUid) : arrayUnion(myUid),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `storeChats/${chatId}`);
  }
}

export async function reportChatMessage(input: {
  reporterId: string;
  reporterName: string;
  reportedUserId: string;
  reportedUserName: string;
  chatId: string;
  messageId: string;
  messageExcerpt: string;
  reason: ChatReportReason;
  details: string;
}): Promise<string> {
  const reportId = generateDocId('rep');
  try {
    await setDoc(doc(db, 'chatReports', reportId), {
      reporterId: input.reporterId,
      reporterName: input.reporterName.slice(0, 80),
      reportedUserId: input.reportedUserId.slice(0, 128),
      reportedUserName: input.reportedUserName.slice(0, 80),
      chatId: input.chatId.slice(0, 128),
      messageId: input.messageId.slice(0, 128),
      messageExcerpt: input.messageExcerpt.slice(0, 400),
      reason: input.reason,
      details: input.details.trim().slice(0, 240),
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return reportId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `chatReports/${reportId}`);
  }
}

export async function adminRedactChatMessage(
  chatId: string,
  messageId: string,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'storeChats', chatId, 'messages', messageId), {
      text: '[Mensaje eliminado por seguridad]',
      deletedByAdmin: true,
      safetyFlag: 'flagged',
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `storeChats/${chatId}/messages/${messageId}`,
    );
  }
}

export async function adminUpdateReportStatus(
  reportId: string,
  status: ChatReportStatus,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'chatReports', reportId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `chatReports/${reportId}`);
  }
}
