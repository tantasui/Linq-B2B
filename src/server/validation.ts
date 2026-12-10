import { AGENT_CODE_MAX_LENGTH, agentCodeFromInput, normalizeAgentCode } from "@/lib/agent-code";
import { normalizeNigerianPhone } from "@/lib/phone";
import { z } from "zod";

const text = (max = 120) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .transform((value) => value.replace(/\s+/g, " "));

export const idSchema = z.string().trim().min(2).max(80).regex(/^[a-zA-Z0-9_-]+$/);
export const uuidOrSlugSchema = z.string().trim().min(2).max(120).regex(/^[a-zA-Z0-9_-]+$/);
export const emailSchema = z.string().trim().toLowerCase().email().max(254);
export const tokenSchema = z.enum(["USDSUI", "USDC", "USDT", "AUSD"]);
export const networkSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9-]+$/)
  .max(40);
export const walletAddressSchema = z.string().trim().min(26).max(128);
export const institutionCodeSchema = z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,24}$/);
export const accountIdentifierSchema = z.string().trim().regex(/^[0-9A-Za-z-]{5,34}$/);
export const amountNgnSchema = z.coerce
  .number()
  .positive()
  .max(100_000_000)
  .transform((value) => Number(value.toFixed(2)));

export const walletSyncSchema = z.object({
  walletId: z.string().trim().max(120).optional(),
  chain: z.string().trim().toLowerCase().max(40).default("sui"),
  network: networkSchema,
  address: walletAddressSchema,
  walletType: z.enum(["EMBEDDED", "EXTERNAL"]).default("EMBEDDED"),
  tokenSupport: z.array(tokenSchema).default(["USDSUI", "USDC"]),
});

export const merchantOnboardingSchema = z.object({
  // Proof from the sign-in code flow that the caller controls the address this
  // account is created under. The address itself is read out of the token, not
  // out of the request — see the onboarding route.
  emailProof: text(600),
  userName: text(120).optional(),
  businessName: text(140),
  merchantName: text(120),
  businessEmail: emailSchema,
  location: z.string().trim().max(180).optional(),
  // Optional, and never refused: an agent code must not stop a signup. It is
  // saved as typed, only tidied, and Linq reports codes it doesn't recognise.
  // A pasted agent link keeps just its code; anything too long to be a code
  // is dropped. Blank means none.
  agentCode: z
    .string()
    .transform((value) => {
      const code = normalizeAgentCode(agentCodeFromInput(value));
      return code && code.length <= AGENT_CODE_MAX_LENGTH ? code : undefined;
    })
    .optional(),
  // A Nigerian mobile number, stored as +2348031234567 so Linq can match the
  // merchant to a field agent's lead by phone. Required with an agent code
  // (below), optional without one.
  phone: z
    .string()
    .max(40)
    .optional()
    .refine((value) => !value?.trim() || normalizeNigerianPhone(value) !== null, {
      message: "Enter a Nigerian phone number, like 0803 123 4567",
    })
    .transform((value) => (value?.trim() ? (normalizeNigerianPhone(value) ?? undefined) : undefined)),
  bank: z.object({
    institutionCode: institutionCodeSchema,
    institutionName: z.string().trim().max(120).optional(),
    accountIdentifier: accountIdentifierSchema,
    accountName: text(120).optional(),
  }),
  wallets: z.array(walletSyncSchema).max(20).default([]),
}).superRefine((input, ctx) => {
  if (input.agentCode && !input.phone) {
    ctx.addIssue({ code: "custom", path: ["phone"], message: "Add the business phone number, so your signup links to your agent" });
  }
});

export const bankVerifySchema = z.object({
  institutionCode: institutionCodeSchema,
  accountIdentifier: accountIdentifierSchema,
});

export const merchantWalletSyncSchema = z.object({
  businessId: uuidOrSlugSchema,
  wallets: z.array(walletSyncSchema).min(1).max(20),
});

export const paymentLinkSchema = z.object({
  businessId: uuidOrSlugSchema.optional(),
  mode: z.enum(["open", "fixed", "static"]),
  amountNgn: amountNgnSchema.optional(),
  description: z.string().trim().max(220).optional(),
}).refine((value) => value.mode !== "fixed" || value.amountNgn, {
  message: "Fixed payment links require amountNgn.",
  path: ["amountNgn"],
});

export const orderCreateSchema = z.object({
  paymentLinkId: uuidOrSlugSchema,
  payerName: text(120),
  payerEmail: emailSchema,
  amountNgn: amountNgnSchema.optional(),
  token: tokenSchema,
  network: networkSchema,
  // Demo only. Honoured solely when NEXT_PUBLIC_ENABLE_FAILURE_DEMO is on;
  // accepted-and-ignored otherwise, so a stray flag cannot misdirect a real
  // payout.
  simulateFailure: z.boolean().optional(),
});

export const retryTransferSchema = z.object({
  reason: z.string().trim().max(180).optional(),
});

// Kept in step with ReceiptKind in types.ts by hand: this is the boundary a
// query string crosses, so it lists what a caller may ask for rather than
// deriving it. A kind missing here is a 400 on a receipt someone can see in
// their dashboard.
export const receiptKindSchema = z.enum([
  "payer_payment_received",
  "payer_transaction_success",
  "payer_payment_failed",
  "payer_refund_started",
  "payer_refund_completed",
  "payer_order_expired",
  "payer_partial_received",
  "payer_topup_reminder_1",
  "payer_topup_reminder_2",
  "payer_complete_payment",
  "payer_complete_payment_reminder",
  "payer_unpaid_refund_started",
  "payer_unpaid_refund_completed",
  "merchant_payment_incoming",
  "merchant_fiat_received",
  "merchant_payout_failed",
  "merchant_refund_completed",
  "merchant_order_expired",
  "merchant_payment_incomplete",
  "merchant_unpaid_refunded",
  "merchant_linq_refund",
  "merchant_wallet_incoming",
]);

export const sendReceiptSchema = z.object({
  kind: receiptKindSchema,
  audience: z.enum(["payer", "merchant"]).optional(),
  recipientEmail: emailSchema.optional(),
});

export const dynamicWalletIncomingSchema = z.object({
  businessId: uuidOrSlugSchema,
  walletAddress: walletAddressSchema,
  network: networkSchema,
  token: tokenSchema,
  amountToken: z.coerce.number().positive().max(1_000_000),
  reason: z.enum(["merchant_direct_receive", "linq_refund", "unknown"]).default("merchant_direct_receive"),
  transactionHash: z.string().trim().max(140).optional(),
  rawPayload: z.unknown().optional(),
});

export const sanitizeQueryAmount = z.object({
  amountNgn: amountNgnSchema.optional(),
  token: tokenSchema.default("USDSUI"),
  network: networkSchema.default("sui"),
});

export function parseJson<T>(schema: z.Schema<T>, value: unknown): T {
  return schema.parse(value);
}
