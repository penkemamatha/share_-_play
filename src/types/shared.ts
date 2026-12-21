export type GameType = 'tic_tac_toe' | 'rock_paper_scissors' | 'connect_four' | 'quiz';

export type TransferStatus =
  | 'pending'
  | 'awaiting_acceptance'
  | 'transferring'
  | 'paused'
  | 'interrupted'
  | 'completed'
  | 'rejected'
  | 'cancelled';

export type TransportMode = 'webrtc' | 'relay_fallback';

export type TransferPriority = 'balanced' | 'transfer_first' | 'gaming_first';

export interface AppUser {
  id: number;
  uid: string;
  fullName: string;
  email: string;
  mobileNumber: string | null;
  avatarUrl: string | null;
  createdAt: string;
}

export interface UserSettingsData {
  autoGameInvite: boolean;
  gameWhileTransfer: boolean;
  transferPriority: TransferPriority;
  autoResumeTransfer: boolean;
  showDualStatus: boolean;
  notifyFileReceived: boolean;
  notifyTransferCompleted: boolean;
  notifyTransferInterrupted: boolean;
  notifyGameInvitation: boolean;
  notifyGameResults: boolean;
  themeMode: 'light' | 'dark' | 'system';
  accentColor: 'blue' | 'purple' | 'cyan';
  requirePinConfirmation: boolean;
  allowRelayFallback: boolean;
}

export interface DeviceRecord {
  id: number;
  deviceName: string;
  platform: string;
  userAgent: string;
  isTrusted: boolean;
  lastActiveAt: string;
  createdAt: string;
}

export interface SessionRecord {
  id: number;
  tokenId: string;
  deviceName: string;
  ipAddress: string | null;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}

export interface NotificationRecord {
  id: number;
  type:
    | 'file_received'
    | 'transfer_completed'
    | 'transfer_interrupted'
    | 'game_invitation'
    | 'game_result';
  title: string;
  message: string;
  isRead: boolean;
  metadataJson: string | null;
  createdAt: string;
}

export interface TransferSummary {
  id?: number;
  transferUuid: string;
  sharingCode: string;
  senderId: number;
  senderName: string;
  receiverId: number | null;
  receiverName: string | null;
  direction: 'send' | 'receive';
  fileName: string;
  fileSize: number;
  mimeType: string;
  checksumSha256: string;
  chunkSize: number;
  totalChunks: number;
  receivedChunksCount: number;
  bytesTransferred: number;
  status: TransferStatus;
  transportMode: TransportMode;
  speedBytesPerSec: number;
  etaSeconds: number | null;
  connectionState: 'idle' | 'signaling' | 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'relay';
  errorMessage?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TicTacToeState {
  board: Array<'X' | 'O' | null>;
  currentTurn: 'host' | 'guest';
  winner: 'host' | 'guest' | 'draw' | null;
  winningLine: number[] | null;
}

export type RpsChoice = 'rock' | 'paper' | 'scissors';

export interface RockPaperScissorsState {
  round: number;
  maxRounds: number;
  hostChoice: RpsChoice | null;
  guestChoice: RpsChoice | null;
  hostCommitted: boolean;
  guestCommitted: boolean;
  lastRoundWinner: 'host' | 'guest' | 'draw' | null;
  winner: 'host' | 'guest' | 'draw' | null;
  history: Array<{
    round: number;
    hostChoice: RpsChoice;
    guestChoice: RpsChoice;
    winner: 'host' | 'guest' | 'draw';
  }>;
}

export interface ConnectFourState {
  board: Array<Array<'R' | 'Y' | null>>; // 6 rows x 7 cols
  currentTurn: 'host' | 'guest';
  winner: 'host' | 'guest' | 'draw' | null;
  winningCells: Array<[number, number]> | null;
}

export interface QuizQuestion {
  id: number;
  question: string;
  options: string[];
  correctIndex?: number; // stripped while active, revealed after round
  category: string;
}

export interface MultiplayerQuizState {
  currentQuestionIndex: number;
  totalQuestions: number;
  question: QuizQuestion;
  hostAnswer: number | null;
  guestAnswer: number | null;
  hostPoints: number;
  guestPoints: number;
  revealedCorrectIndex: number | null;
  winner: 'host' | 'guest' | 'draw' | null;
  finished: boolean;
}

export interface GameRoomView {
  roomCode: string;
  gameType: GameType;
  hostId: number;
  hostName: string;
  guestId: number | null;
  guestName: string | null;
  sharingRoomCode: string | null;
  status: 'waiting' | 'playing' | 'finished';
  hostScore: number;
  guestScore: number;
  state: TicTacToeState | RockPaperScissorsState | ConnectFourState | MultiplayerQuizState;
}

export interface GameInvitationView {
  id: number;
  roomCode: string;
  gameType: GameType;
  fromUserId: number;
  fromUserName: string;
  toUserId: number | null;
  sharingRoomCode: string | null;
  status: 'pending' | 'accepted' | 'rejected' | 'expired';
  createdAt: string;
}
