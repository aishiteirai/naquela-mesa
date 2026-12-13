import { boolean, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { stores } from "../stores/schema";

export const PAYMENT_PROVIDERS = ["mercadopago"] as const;
export const ACCOUNT_STATUSES = ["active", "needs_reconnect"] as const;

/** Conta Mercado Pago conectada pela loja (OAuth). Tokens sempre cifrados (ver crypto.ts). */
export const storePaymentAccounts = pgTable("store_payment_accounts", {
  storeId: uuid("store_id")
    .primaryKey()
    .references(() => stores.id, { onDelete: "cascade" }),
  provider: text("provider", { enum: PAYMENT_PROVIDERS }).notNull().default("mercadopago"),
  providerUserId: text("provider_user_id").notNull(),
  accountLabel: text("account_label").notNull(),
  publicKey: text("public_key").notNull(),
  accessTokenEnc: text("access_token_enc").notNull(),
  refreshTokenEnc: text("refresh_token_enc").notNull(),
  tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }).notNull(),
  status: text("status", { enum: ACCOUNT_STATUSES }).notNull().default("active"),
  pixEnabled: boolean("pix_enabled").notNull().default(false),
  cardEnabled: boolean("card_enabled").notNull().default(false),
  connectedAt: timestamp("connected_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
