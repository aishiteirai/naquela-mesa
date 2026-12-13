import { sql } from "drizzle-orm";
import { boolean, check, doublePrecision, index, integer, jsonb, pgTable, primaryKey, smallint, text, time, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { user } from "../auth/schema";
import type { StoreFeatures, StorePaymentMethods, StoreRules, StoreTheme } from "./settings";

export const stores = pgTable("stores", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  whatsappPhone: text("whatsapp_phone").notNull(),
  address: text("address"),
  lat: doublePrecision("lat"),
  lng: doublePrecision("lng"),
  logoUrl: text("logo_url"),
  bannerUrl: text("banner_url"),
  timezone: text("timezone").notNull().default("America/Sao_Paulo"),
  orderSeq: integer("order_seq").notNull().default(0),
  theme: jsonb("theme").$type<StoreTheme>().notNull(),
  features: jsonb("features").$type<StoreFeatures>().notNull(),
  rules: jsonb("rules").$type<StoreRules>().notNull(),
  paymentMethods: jsonb("payment_methods").$type<StorePaymentMethods>().notNull(),
  manualStatus: text("manual_status", { enum: ["auto", "force_open", "force_closed"] }).notNull().default("auto"),
  // Só o super admin altera: libera o pagamento online (Mercado Pago) para esta loja.
  onlinePaymentsAllowed: boolean("online_payments_allowed").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const storeHours = pgTable(
  "store_hours",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    weekday: smallint("weekday").notNull(),
    opensAt: time("opens_at").notNull(),
    closesAt: time("closes_at").notNull(),
  },
  (t) => [
    index("store_hours_store_id_idx").on(t.storeId),
    check("store_hours_weekday_check", sql`${t.weekday} between 0 and 6`),
  ],
);

export const storeMembers = pgTable(
  "store_members",
  {
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role", { enum: ["owner"] }).notNull().default("owner"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.userId] }), uniqueIndex("store_members_user_id_unique").on(t.userId)],
);

export const deliveryZones = pgTable(
  "delivery_zones",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    neighborhood: text("neighborhood").notNull(),
    feeCents: integer("fee_cents").notNull(),
    position: integer("position").notNull().default(0),
  },
  (t) => [
    index("delivery_zones_store_id_idx").on(t.storeId),
    uniqueIndex("delivery_zones_store_neighborhood_idx").on(t.storeId, sql`lower(${t.neighborhood})`),
    check("delivery_zones_fee_cents_check", sql`${t.feeCents} >= 0`),
  ],
);

export const storeInvites = pgTable(
  "store_invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("store_invites_store_id_idx").on(t.storeId)],
);
