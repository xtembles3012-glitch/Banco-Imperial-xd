import { Timestamp } from 'firebase/firestore';

export type LedgerKind = 'mint' | 'debit' | 'payment' | 'card_payment' | 'purchase' | 'redeem';
export type OrderStatus = 'pending' | 'delivered';
export type BanknoteDenomination = 1 | 5 | 10 | 20 | 50 | 100;
export type BanknoteStatus = 'active' | 'redeemed' | 'discontinued' | 'damaged';
export type ImageSourceType = 'camera' | 'upload' | 'url' | 'none';
export type ImageVerificationStatus = 'verified' | 'review' | 'rejected';
export type ChatReportReason =
  | 'acoso'
  | 'lenguaje_ofensivo'
  | 'estafa_o_dinero_real'
  | 'datos_personales'
  | 'spam'
  | 'otro';
export type ChatReportStatus = 'open' | 'reviewed' | 'resolved';
export type AppTab =
  | 'account'
  | 'store'
  | 'pay'
  | 'yappy'
  | 'movements'
  | 'admin'
  | 'security';

export interface EmpireAccount {
  id: string;
  ownerId: string;
  displayName: string;
  email: string;
  accountCode: string;
  balanceCents: number;
  lastTxId: string;
  frozen: boolean;
  fullName?: string;
  age?: number;
  gender?: string;
  privacyAccepted?: boolean;
  privacyAcceptedAt?: Timestamp | null;
  privacyVersion?: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface DirectoryEntry {
  ownerId: string;
  displayName: string;
  accountCode: string;
}

export interface StoreItem {
  id: string;
  title: string;
  description: string;
  category: string;
  priceCents: number;
  stock: number;
  available: boolean;
  lastOrderId: string;
  sellerId?: string;
  sellerName?: string;
  sellerAccountCode?: string;
  imageUrl?: string;
  imageDataUrl?: string;
  imageSource?: ImageSourceType;
  imageVerified?: boolean;
  imageVerificationStatus?: ImageVerificationStatus;
  imageVerificationNote?: string;
  imageSha256?: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface StoreOrder {
  id: string;
  buyerId: string;
  buyerName: string;
  buyerAccountCode: string;
  sellerId?: string;
  sellerName?: string;
  itemId: string;
  itemTitle: string;
  quantity: number;
  totalCents: number;
  note: string;
  status: OrderStatus;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface StoreChat {
  id: string;
  participants: string[];
  userAId: string;
  userAName: string;
  userACode: string;
  userBId: string;
  userBName: string;
  userBCode: string;
  itemId: string;
  itemTitle: string;
  lastMessagePreview: string;
  lastSenderId: string;
  lastMessageAt: Timestamp | null;
  blockedBy: string[];
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface StoreChatMessage {
  id: string;
  chatId: string;
  senderId: string;
  senderName: string;
  senderCode: string;
  text: string;
  safetyFlag: 'clean' | 'flagged';
  deletedByAdmin?: boolean;
  createdAt: Timestamp | null;
}

export interface ChatReport {
  id: string;
  reporterId: string;
  reporterName: string;
  reportedUserId: string;
  reportedUserName: string;
  chatId: string;
  messageId: string;
  messageExcerpt: string;
  reason: ChatReportReason;
  details: string;
  status: ChatReportStatus;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface EmpireLedgerEntry {
  id: string;
  kind: LedgerKind;
  fromUserId: string;
  fromLabel: string;
  toUserId: string;
  toLabel: string;
  participants: string[];
  amountCents: number;
  concept: string;
  createdAt: Timestamp | null;
}

export interface DigitalBanknote {
  id: string;
  code: string;
  denomination: BanknoteDenomination;
  denominationCents: number;
  status: BanknoteStatus;
  mintedBy: string;
  note: string;
  redeemedBy: string;
  redeemedByName: string;
  redeemedTxId: string;
  createdAt: Timestamp | null;
  redeemedAt: Timestamp | null;
  printed: boolean;
}

export interface CardConfig {
  ownerId: string;
  accountCode: string;
  cardToken: string;
  enabled: boolean;
  adminFrozen?: boolean;
  maxChargeCents: number;
  lastCopyAt?: Timestamp | null;
  copyCount?: number;
  updatedAt: Timestamp | null;
}
