-- For the /internal/v1 endpoints (ER model T1, T13 and T50).
-- Adds or loosens only; nothing is removed, so the previous code version still works.
-- tenant_settings is empty until /internal/v1/bootstrap, so its new required columns
-- (first_admin_email, limits_platform_updated_at) need no default.
-- CreateEnum
CREATE TYPE "initial_sync_status" AS ENUM ('not_requested', 'waiting', 'running', 'done', 'failed');

-- AlterTable
ALTER TABLE "audit_event" ALTER COLUMN "org_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "tenant_settings" ADD COLUMN     "bootstrapped_at" TIMESTAMPTZ(6),
ADD COLUMN     "first_admin_email" CITEXT NOT NULL,
ADD COLUMN     "first_admin_invited_at" TIMESTAMPTZ(6),
ADD COLUMN     "initial_sync_error" TEXT,
ADD COLUMN     "initial_sync_finished_at" TIMESTAMPTZ(6),
ADD COLUMN     "initial_sync_requested_at" TIMESTAMPTZ(6),
ADD COLUMN     "initial_sync_status" "initial_sync_status" NOT NULL DEFAULT 'not_requested',
ADD COLUMN     "limits_platform_updated_at" TIMESTAMPTZ(6) NOT NULL,
ADD COLUMN     "live_at" TIMESTAMPTZ(6),
ADD COLUMN     "suspended_at" TIMESTAMPTZ(6),
ALTER COLUMN "yesim_balance_alert_eur" DROP NOT NULL;

-- CreateTable
CREATE TABLE "revoked_support_session" (
    "session_id" UUID NOT NULL,
    "revoked_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "revoked_support_session_pkey" PRIMARY KEY ("session_id")
);
