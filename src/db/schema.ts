import { relations } from 'drizzle-orm';
import {
  bigint,
  boolean,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    fullName: text('full_name').notNull(),
    email: text('email').notNull().unique(),
    mobileNumber: text('mobile_number'),
    passwordHash: text('password_hash'),
    avatarUrl: text('avatar_url'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('users_email_idx').on(table.email)]
);

export const devices = pgTable(
  'devices',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    deviceName: text('device_name').notNull(),
    platform: text('platform').notNull(),
    userAgent: text('user_agent').notNull(),
    isTrusted: boolean('is_trusted').default(true).notNull(),
    lastActiveAt: timestamp('last_active_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('devices_user_id_idx').on(table.userId)]
);

export const sessions = pgTable(
  'sessions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    tokenId: text('token_id').notNull().unique(),
    deviceName: text('device_name').notNull(),
    ipAddress: text('ip_address'),
    expiresAt: timestamp('expires_at').notNull(),
    revokedAt: timestamp('revoked_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('sessions_user_id_idx').on(table.userId)]
);

export const sharingRooms = pgTable(
  'sharing_rooms',
  {
    id: serial('id').primaryKey(),
    code: varchar('code', { length: 16 }).notNull().unique(),
    senderId: integer('sender_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    receiverId: integer('receiver_id').references(() => users.id, { onDelete: 'set null' }),
    status: varchar('status', { length: 32 }).default('waiting').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('sharing_rooms_code_idx').on(table.code),
    index('sharing_rooms_sender_idx').on(table.senderId),
  ]
);

export const transfers = pgTable(
  'transfers',
  {
    id: serial('id').primaryKey(),
    transferUuid: text('transfer_uuid').notNull().unique(),
    sharingRoomId: integer('sharing_room_id').references(() => sharingRooms.id, {
      onDelete: 'set null',
    }),
    senderId: integer('sender_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    receiverId: integer('receiver_id').references(() => users.id, { onDelete: 'set null' }),
    fileName: text('file_name').notNull(),
    fileSize: bigint('file_size', { mode: 'number' }).notNull(),
    mimeType: text('mime_type').notNull(),
    checksumSha256: text('checksum_sha256').notNull(),
    chunkSize: integer('chunk_size').notNull(),
    totalChunks: integer('total_chunks').notNull(),
    receivedChunksCount: integer('received_chunks_count').default(0).notNull(),
    bytesTransferred: bigint('bytes_transferred', { mode: 'number' }).default(0).notNull(),
    status: varchar('status', { length: 32 }).default('pending').notNull(),
    transportMode: varchar('transport_mode', { length: 32 }).default('webrtc').notNull(),
    startedAt: timestamp('started_at'),
    completedAt: timestamp('completed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('transfers_sender_idx').on(table.senderId),
    index('transfers_receiver_idx').on(table.receiverId),
    index('transfers_uuid_idx').on(table.transferUuid),
  ]
);

export const transferChunks = pgTable(
  'transfer_chunks',
  {
    id: serial('id').primaryKey(),
    transferId: integer('transfer_id')
      .references(() => transfers.id, { onDelete: 'cascade' })
      .notNull(),
    chunkIndex: integer('chunk_index').notNull(),
    byteLength: integer('byte_length').notNull(),
    checksum: text('checksum'),
    status: varchar('status', { length: 24 }).default('received').notNull(),
    receivedAt: timestamp('received_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('transfer_chunks_unique_idx').on(table.transferId, table.chunkIndex),
  ]
);

export const gameRooms = pgTable(
  'game_rooms',
  {
    id: serial('id').primaryKey(),
    roomCode: varchar('room_code', { length: 16 }).notNull().unique(),
    gameType: varchar('game_type', { length: 32 }).notNull(),
    hostId: integer('host_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    guestId: integer('guest_id').references(() => users.id, { onDelete: 'set null' }),
    sharingRoomCode: varchar('sharing_room_code', { length: 16 }),
    status: varchar('status', { length: 24 }).default('waiting').notNull(),
    stateJson: text('state_json').notNull(),
    hostScore: integer('host_score').default(0).notNull(),
    guestScore: integer('guest_score').default(0).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('game_rooms_code_idx').on(table.roomCode)]
);

export const gameInvitations = pgTable(
  'game_invitations',
  {
    id: serial('id').primaryKey(),
    roomCode: varchar('room_code', { length: 16 }).notNull(),
    gameType: varchar('game_type', { length: 32 }).notNull(),
    fromUserId: integer('from_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    toUserId: integer('to_user_id').references(() => users.id, { onDelete: 'cascade' }),
    sharingRoomCode: varchar('sharing_room_code', { length: 16 }),
    status: varchar('status', { length: 24 }).default('pending').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('game_invitations_to_user_idx').on(table.toUserId)]
);

export const gameResults = pgTable(
  'game_results',
  {
    id: serial('id').primaryKey(),
    gameRoomId: integer('game_room_id')
      .references(() => gameRooms.id, { onDelete: 'cascade' })
      .notNull(),
    gameType: varchar('game_type', { length: 32 }).notNull(),
    player1Id: integer('player1_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    player2Id: integer('player2_id').references(() => users.id, { onDelete: 'set null' }),
    winnerId: integer('winner_id').references(() => users.id, { onDelete: 'set null' }),
    isDraw: boolean('is_draw').default(false).notNull(),
    player1Score: integer('player1_score').default(0).notNull(),
    player2Score: integer('player2_score').default(0).notNull(),
    playedAt: timestamp('played_at').defaultNow().notNull(),
  },
  (table) => [index('game_results_player1_idx').on(table.player1Id)]
);

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    type: varchar('type', { length: 32 }).notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    isRead: boolean('is_read').default(false).notNull(),
    metadataJson: text('metadata_json'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('notifications_user_id_idx').on(table.userId)]
);

export const userSettings = pgTable('user_settings', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  autoGameInvite: boolean('auto_game_invite').default(false).notNull(),
  gameWhileTransfer: boolean('game_while_transfer').default(true).notNull(),
  transferPriority: varchar('transfer_priority', { length: 24 }).default('balanced').notNull(),
  autoResumeTransfer: boolean('auto_resume_transfer').default(true).notNull(),
  showDualStatus: boolean('show_dual_status').default(true).notNull(),
  notifyFileReceived: boolean('notify_file_received').default(true).notNull(),
  notifyTransferCompleted: boolean('notify_transfer_completed').default(true).notNull(),
  notifyTransferInterrupted: boolean('notify_transfer_interrupted').default(true).notNull(),
  notifyGameInvitation: boolean('notify_game_invitation').default(true).notNull(),
  notifyGameResults: boolean('notify_game_results').default(true).notNull(),
  themeMode: varchar('theme_mode', { length: 16 }).default('dark').notNull(),
  accentColor: varchar('accent_color', { length: 16 }).default('blue').notNull(),
  requirePinConfirmation: boolean('require_pin_confirmation').default(false).notNull(),
  allowRelayFallback: boolean('allow_relay_fallback').default(true).notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many, one }) => ({
  devices: many(devices),
  sessions: many(sessions),
  notifications: many(notifications),
  settings: one(userSettings),
}));

export const transfersRelations = relations(transfers, ({ many, one }) => ({
  chunks: many(transferChunks),
  sender: one(users, { fields: [transfers.senderId], references: [users.id] }),
  receiver: one(users, { fields: [transfers.receiverId], references: [users.id] }),
  sharingRoom: one(sharingRooms, {
    fields: [transfers.sharingRoomId],
    references: [sharingRooms.id],
  }),
}));

export const transferChunksRelations = relations(transferChunks, ({ one }) => ({
  transfer: one(transfers, {
    fields: [transferChunks.transferId],
    references: [transfers.id],
  }),
}));
