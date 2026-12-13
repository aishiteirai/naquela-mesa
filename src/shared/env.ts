import { z } from "zod";

const optionalText = z.string().min(1).optional();

const envSchema = z
  .object({
    DATABASE_URL: z.url(),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(50).optional(),
    BETTER_AUTH_SECRET: z.string().min(32, "precisa ter ao menos 32 caracteres"),
    BETTER_AUTH_URL: z.url(),
    BETTER_AUTH_TRUSTED_ORIGINS: z
      .string()
      .optional()
      .transform((value) => (value ? value.split(",").map((origin) => origin.trim()).filter(Boolean) : [])),
    APP_URL: z.url().optional(),
    E2E_DISABLE_RATE_LIMIT: z.literal("1").optional(),
    VERCEL_ENV: z.enum(["production", "preview", "development"]).optional(),
    UPSTASH_REDIS_REST_URL: z.url().optional(),
    UPSTASH_REDIS_REST_TOKEN: optionalText,
    BLOB_READ_WRITE_TOKEN: optionalText,
    BLOB_STORE_ID: optionalText,
    // Pagamento online (Mercado Pago). Desligado sem PAYMENTS_ENABLED=1; com ele, a liberação ainda é por loja.
    PAYMENTS_ENABLED: z.literal("1").optional(),
    MP_CLIENT_ID: optionalText,
    MP_CLIENT_SECRET: optionalText,
    MP_WEBHOOK_SECRET: optionalText,
    PAYMENT_TOKEN_KEY: z
      .string()
      .optional()
      .refine((value) => value === undefined || Buffer.from(value, "base64").length === 32, "precisa ter 32 bytes em base64 (openssl rand -base64 32)"),
    // Só fora de produção: aponta para o Mercado Pago falso do E2E.
    MP_API_BASE_URL: z.url().optional(),
    MP_AUTH_BASE_URL: z.url().optional(),
  })
  .transform((env) => ({ ...env, DATABASE_POOL_MAX: env.DATABASE_POOL_MAX ?? (env.VERCEL_ENV ? 3 : 10) }))
  .superRefine((env, ctx) => {
    if (Boolean(env.UPSTASH_REDIS_REST_URL) !== Boolean(env.UPSTASH_REDIS_REST_TOKEN)) {
      const missing = env.UPSTASH_REDIS_REST_URL ? "UPSTASH_REDIS_REST_TOKEN" : "UPSTASH_REDIS_REST_URL";
      ctx.addIssue({ code: "custom", path: [missing], message: "defina URL e token do Upstash juntos" });
    }
    if (env.PAYMENTS_ENABLED) {
      for (const name of ["MP_CLIENT_ID", "MP_CLIENT_SECRET", "PAYMENT_TOKEN_KEY"] as const) {
        if (!env[name]) ctx.addIssue({ code: "custom", path: [name], message: "obrigatória com PAYMENTS_ENABLED=1" });
      }
    }
    if (env.VERCEL_ENV !== "production") return;
    // Em produção serverless, limitador em memória e disco local não funcionam: falha cedo.
    if (!env.UPSTASH_REDIS_REST_URL) ctx.addIssue({ code: "custom", path: ["UPSTASH_REDIS_REST_URL"], message: "obrigatória em produção" });
    if (!env.BLOB_READ_WRITE_TOKEN && !env.BLOB_STORE_ID) {
      ctx.addIssue({ code: "custom", path: ["BLOB_READ_WRITE_TOKEN"], message: "obrigatória em produção (ou BLOB_STORE_ID, com o store conectado ao projeto)" });
    }
    if (env.E2E_DISABLE_RATE_LIMIT) ctx.addIssue({ code: "custom", path: ["E2E_DISABLE_RATE_LIMIT"], message: "proibida em produção" });
    for (const name of ["MP_API_BASE_URL", "MP_AUTH_BASE_URL"] as const) {
      if (env[name]) ctx.addIssue({ code: "custom", path: [name], message: "proibida em produção" });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function parseEnv(raw: Record<string, string | undefined>): Env {
  // A integração Upstash do Marketplace da Vercel cria KV_REST_API_*; os nomes UPSTASH_* têm prioridade.
  const result = envSchema.safeParse({
    ...raw,
    UPSTASH_REDIS_REST_URL: raw.UPSTASH_REDIS_REST_URL ?? raw.KV_REST_API_URL,
    UPSTASH_REDIS_REST_TOKEN: raw.UPSTASH_REDIS_REST_TOKEN ?? raw.KV_REST_API_TOKEN,
  });
  if (!result.success) {
    const issues = result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
    throw new Error(`Variáveis de ambiente inválidas: ${issues}`);
  }
  return result.data;
}

let cached: Env | undefined;

export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}

/** URL pública do app (links de acompanhamento e convite). */
export function appUrl(): string {
  const env = getEnv();
  return env.APP_URL ?? env.BETTER_AUTH_URL;
}
