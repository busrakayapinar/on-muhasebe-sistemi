import { z } from 'zod';
import { TENANT_FEATURES } from './features';
import { LEGAL_VERSION } from './legal';
import { CURRENCIES } from './enums';
import { taxNumberSchema } from './identifiers';
import { COMPANY_ROLES, TENANT_ROLES } from './permissions';
import { uuidSchema } from './schemas';

export const PASSWORD_MIN = 12;

const name = (max: number) => z.string().trim().min(2).max(max);
export const emailSchema = z.string().trim().toLowerCase().max(254).email();
export const newPasswordSchema = z.string().min(PASSWORD_MIN).max(128);
/** Girişte uzunluk kuralı uygulanmaz; yalnızca aşırı uzun girdi engellenir. */
const currentPasswordSchema = z.string().min(1).max(128);
const linkTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const totpCodeSchema = z.string().regex(/^\d{6}$/);
const recoveryCodeSchema = z
  .string()
  .transform((value) => value.toUpperCase().replace(/[^A-Z2-7]/g, ''))
  .pipe(z.string().length(16));

export const registerSchema = z
  .object({
    fullName: name(120),
    tenantName: name(120),
    email: emailSchema,
    password: newPasswordSchema,
    /** Kullanıcının gördüğü ve kabul ettiği metin sürümü. */
    legalVersion: z.literal(LEGAL_VERSION),
  })
  .strict();
export const loginSchema = z
  .object({ email: emailSchema, password: currentPasswordSchema })
  .strict();
export const verifyEmailSchema = z
  .object({ token: linkTokenSchema, password: currentPasswordSchema })
  .strict();
export const forgotPasswordSchema = z.object({ email: emailSchema }).strict();
export const resetPasswordSchema = z
  .object({ token: linkTokenSchema, password: newPasswordSchema })
  .strict();
export const mfaEnableSchema = z.object({ code: totpCodeSchema }).strict();
export const recoveryCodeInputSchema = z.object({ recoveryCode: recoveryCodeSchema }).strict();
export const mfaVerifySchema = z.union([mfaEnableSchema, recoveryCodeInputSchema]);
export const mfaDisableSchema = z
  .object({ password: currentPasswordSchema, code: totpCodeSchema })
  .strict();
export const activeTenantSchema = z.object({ tenantId: uuidSchema }).strict();

const companyFields = {
  legalName: name(200),
  taxOffice: name(120).nullable(),
  taxNumber: taxNumberSchema.nullable(),
};
export const createCompanySchema = z
  .object({ ...companyFields, baseCurrency: z.enum(CURRENCIES).default('TRY') })
  .strict();
export const updateCompanySchema = z
  .object({ ...companyFields, version: z.number().int().positive() })
  .strict();
export const inviteCompanyMemberSchema = z
  .object({ email: emailSchema, role: z.enum(COMPANY_ROLES) })
  .strict();
export const inviteOwnerSchema = z.object({ email: emailSchema }).strict();
export const changeCompanyRoleSchema = z.object({ role: z.enum(COMPANY_ROLES) }).strict();
export const changeMemberStatusSchema = z
  .object({ status: z.enum(['ACTIVE', 'DISABLED']) })
  .strict();
export const invitationTokenSchema = z.object({ token: linkTokenSchema }).strict();
export const acceptInvitationSchema = z
  .object({
    token: linkTokenSchema,
    password: newPasswordSchema,
    fullName: name(120).optional(),
    /** Yeni hesapta zorunludur. */
    legalVersion: z.literal(LEGAL_VERSION).optional(),
  })
  .strict();

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type MfaVerifyInput = z.infer<typeof mfaVerifySchema>;
export type MfaDisableInput = z.infer<typeof mfaDisableSchema>;
export type CreateCompanyInput = z.infer<typeof createCompanySchema>;
export type UpdateCompanyInput = z.infer<typeof updateCompanySchema>;
export type InviteCompanyMemberInput = z.infer<typeof inviteCompanyMemberSchema>;
export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;

export const MFA_STATES = [
  'NOT_REQUIRED',
  'SETUP_REQUIRED',
  'VERIFY_REQUIRED',
  'VERIFIED',
] as const;
export type MfaState = (typeof MFA_STATES)[number];
export function isMfaSatisfied(state: MfaState): boolean {
  return state === 'NOT_REQUIRED' || state === 'VERIFIED';
}

const roleSchema = z.enum(TENANT_ROLES);
const timestampSchema = z.string().datetime();

export const meSchema = z
  .object({
    user: z.object({ id: uuidSchema, email: z.string(), fullName: z.string() }).strict(),
    mfa: z.object({ state: z.enum(MFA_STATES), enabled: z.boolean() }).strict(),
    activeTenantId: uuidSchema.nullable(),
    isPlatformAdmin: z.boolean(),
    /** Süren, müşteri onaylı destek erişimi (salt okunur). */
    support: z.object({ companyId: uuidSchema, expiresAt: timestampSchema }).strict().nullable(),
    /** MFA adımı tamamlanmadan boş döner. */
    tenants: z.array(
      z
        .object({
          id: uuidSchema,
          name: z.string(),
          isOwner: z.boolean(),
          disabledFeatures: z.array(z.enum(TENANT_FEATURES)),
        })
        .strict(),
    ),
  })
  .strict();
export type Me = z.infer<typeof meSchema>;

export const sessionListSchema = z.object({
  data: z.array(
    z
      .object({
        id: uuidSchema,
        userAgent: z.string().nullable(),
        createdAt: timestampSchema,
        expiresAt: timestampSchema,
        current: z.boolean(),
      })
      .strict(),
  ),
});
export type SessionList = z.infer<typeof sessionListSchema>;

export const mfaSetupSchema = z.object({ secret: z.string(), qrDataUrl: z.string() }).strict();
export type MfaSetup = z.infer<typeof mfaSetupSchema>;
export const recoveryCodesSchema = z.object({ recoveryCodes: z.array(z.string()) }).strict();
export type RecoveryCodes = z.infer<typeof recoveryCodesSchema>;

export const companySchema = z
  .object({
    id: uuidSchema,
    legalName: z.string(),
    taxOffice: z.string().nullable(),
    taxNumber: z.string().nullable(),
    baseCurrency: z.string(),
    version: z.number().int(),
    role: roleSchema,
  })
  .strict();
export type Company = z.infer<typeof companySchema>;
export const companyListSchema = z.object({ data: z.array(companySchema) });

export const companyMemberSchema = z
  .object({ userId: uuidSchema, fullName: z.string(), email: z.string(), role: roleSchema })
  .strict();
export type CompanyMember = z.infer<typeof companyMemberSchema>;
export const companyMemberListSchema = z.object({ data: z.array(companyMemberSchema) });

export const tenantMemberListSchema = z.object({
  data: z.array(
    z
      .object({
        userId: uuidSchema,
        fullName: z.string(),
        email: z.string(),
        isOwner: z.boolean(),
        status: z.enum(['ACTIVE', 'DISABLED']),
      })
      .strict(),
  ),
});
export type TenantMemberList = z.infer<typeof tenantMemberListSchema>;

export const invitationSchema = z
  .object({ id: uuidSchema, email: z.string(), role: roleSchema, expiresAt: timestampSchema })
  .strict();
export type Invitation = z.infer<typeof invitationSchema>;
export const invitationListSchema = z.object({ data: z.array(invitationSchema) });

export const invitationPreviewSchema = z
  .object({
    tenantName: z.string(),
    companyName: z.string().nullable(),
    email: z.string(),
    role: roleSchema,
    accountExists: z.boolean(),
  })
  .strict();
export type InvitationPreview = z.infer<typeof invitationPreviewSchema>;
