-- Tenant database: initial schema (48 tables).
-- Generated from prisma/schema.prisma, plus the hand-written parts marked "Hand-written".
-- Row-level security policies are not here yet: see prisma/rls/README.md.

-- Hand-written: case-insensitive text, used for usernames and emails.
CREATE EXTENSION IF NOT EXISTS citext;

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "org_type" AS ENUM ('reseller', 'sub_reseller', 'agent');

-- CreateEnum
CREATE TYPE "org_status" AS ENUM ('active', 'blocked', 'suspended');

-- CreateEnum
CREATE TYPE "user_status" AS ENUM ('invited', 'active', 'locked', 'disabled');

-- CreateEnum
CREATE TYPE "permission_data_class" AS ENUM ('operational', 'pii', 'commercial', 'admin');

-- CreateEnum
CREATE TYPE "audit_decision" AS ENUM ('allow', 'deny');

-- CreateEnum
CREATE TYPE "yesim_account_status" AS ENUM ('unassigned', 'active', 'archived');

-- CreateEnum
CREATE TYPE "tariff_source" AS ENUM ('api', 'excel');

-- CreateEnum
CREATE TYPE "yesim_object_status" AS ENUM ('active', 'retired');

-- CreateEnum
CREATE TYPE "catalogue_item_status" AS ENUM ('active', 'hidden');

-- CreateEnum
CREATE TYPE "yesim_account_request_kind" AS ENUM ('new_account', 'add_to_existing');

-- CreateEnum
CREATE TYPE "yesim_account_request_status" AS ENUM ('waiting_sub_reseller', 'waiting_reseller', 'in_progress', 'completed', 'rejected', 'cancelled', 'failed');

-- CreateEnum
CREATE TYPE "yesim_account_request_action" AS ENUM ('submitted', 'approved', 'rejected', 'cancelled', 'started', 'completed', 'failed', 'retried');

-- CreateEnum
CREATE TYPE "esim_status" AS ENUM ('free', 'active', 'inactive', 'suspended', 'disconnected', 'end_of_life');

-- CreateEnum
CREATE TYPE "esim_assignment_reason" AS ENUM ('sale', 'move', 'return', 'import');

-- CreateEnum
CREATE TYPE "sale_kind" AS ENUM ('new_esim', 'top_up_package');

-- CreateEnum
CREATE TYPE "sale_status" AS ENUM ('pending', 'done', 'failed');

-- CreateEnum
CREATE TYPE "esim_package_status" AS ENUM ('active', 'blocked', 'expired');

-- CreateEnum
CREATE TYPE "outbox_status" AS ENUM ('pending', 'sent', 'failed');

-- CreateEnum
CREATE TYPE "cdr_file_status" AS ENUM ('downloaded', 'parsed', 'failed');

-- CreateEnum
CREATE TYPE "cdr_record_status" AS ENUM ('pending', 'charged', 'unmatched', 'flagged', 'ignored');

-- CreateEnum
CREATE TYPE "cdr_flag_reason" AS ENUM ('no_package', 'wrong_currency', 'unknown_network');

-- CreateEnum
CREATE TYPE "webhook_event_type" AS ENUM ('es2', 'usage_threshold', 'low_credit');

-- CreateEnum
CREATE TYPE "ledger_account_kind" AS ENUM ('org_wallet', 'sales_income', 'yesim_cost', 'yesim_balance', 'overrun_loss', 'rounding', 'unattributed');

-- CreateEnum
CREATE TYPE "ledger_account_status" AS ENUM ('active', 'blocked');

-- CreateEnum
CREATE TYPE "ledger_transaction_type" AS ENUM ('top_up', 'usage_charge', 'adjustment', 'reversal', 'overrun');

-- CreateEnum
CREATE TYPE "reconciliation_status" AS ENUM ('ok', 'unattributed', 'incident');

-- CreateTable
CREATE TABLE "tenant_settings" (
    "tenant_id" UUID NOT NULL,
    "tenant_name" TEXT NOT NULL,
    "plan_code" TEXT NOT NULL,
    "max_sub_resellers" INTEGER,
    "max_esims" INTEGER,
    "max_users" INTEGER,
    "max_package_templates" INTEGER,
    "custom_branding" BOOLEAN NOT NULL DEFAULT false,
    "custom_domain" BOOLEAN NOT NULL DEFAULT false,
    "api_access" BOOLEAN NOT NULL DEFAULT false,
    "default_safety_buffer_eur" DECIMAL(18,6) NOT NULL DEFAULT 2.00,
    "yesim_balance_alert_eur" DECIMAL(18,6) NOT NULL,
    "yesim_balance_alert_emails" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "limits_synced_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tenant_settings_pkey" PRIMARY KEY ("tenant_id")
);

-- CreateTable
CREATE TABLE "org" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "parent_org_id" UUID,
    "type" "org_type" NOT NULL,
    "name" TEXT NOT NULL,
    "safety_buffer_eur" DECIMAL(18,6),
    "status" "org_status" NOT NULL,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "org_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "org_markup" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "parent_org_id" UUID NOT NULL,
    "child_org_id" UUID NOT NULL,
    "markup_percent" DECIMAL(7,4) NOT NULL,
    "valid_from" TIMESTAMPTZ(6) NOT NULL,
    "valid_to" TIMESTAMPTZ(6),
    "created_by" UUID NOT NULL,

    CONSTRAINT "org_markup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "org_entitlement" (
    "org_id" UUID NOT NULL,
    "permission_code" TEXT NOT NULL,
    "granted_by" UUID NOT NULL,

    CONSTRAINT "org_entitlement_pkey" PRIMARY KEY ("org_id","permission_code")
);

-- CreateTable
CREATE TABLE "brand_profile" (
    "org_id" UUID NOT NULL,
    "display_name" TEXT NOT NULL,
    "logo_path" TEXT,
    "logo_dark_path" TEXT,
    "favicon_path" TEXT,
    "primary_colour" TEXT,
    "accent_colour" TEXT,
    "login_background_path" TEXT,
    "support_email" TEXT,
    "support_phone" TEXT,
    "email_sender_name" TEXT NOT NULL,
    "email_sender_address" TEXT,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "brand_profile_pkey" PRIMARY KEY ("org_id")
);

-- CreateTable
CREATE TABLE "user" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "org_id" UUID NOT NULL,
    "username" CITEXT NOT NULL,
    "email" CITEXT NOT NULL,
    "password_hash" TEXT,
    "totp_secret_enc" TEXT,
    "is_org_admin" BOOLEAN NOT NULL DEFAULT false,
    "status" "user_status" NOT NULL DEFAULT 'invited',
    "failed_login_count" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(6),
    "created_by" UUID,
    "last_login_at" TIMESTAMPTZ(6),

    CONSTRAINT "user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "passkey" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "user_id" UUID NOT NULL,
    "credential_id" TEXT NOT NULL,
    "public_key" BYTEA NOT NULL,
    "sign_count" BIGINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "passkey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_token" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),

    CONSTRAINT "refresh_token_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permission" (
    "code" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "data_class" "permission_data_class" NOT NULL,

    CONSTRAINT "permission_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "role_template" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "org_id" UUID NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "role_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permission" (
    "role_template_id" UUID NOT NULL,
    "permission_code" TEXT NOT NULL,

    CONSTRAINT "role_permission_pkey" PRIMARY KEY ("role_template_id","permission_code")
);

-- CreateTable
CREATE TABLE "user_role" (
    "user_id" UUID NOT NULL,
    "role_template_id" UUID NOT NULL,
    "granted_by" UUID NOT NULL,

    CONSTRAINT "user_role_pkey" PRIMARY KEY ("user_id","role_template_id")
);

-- CreateTable
CREATE TABLE "user_permission_override" (
    "user_id" UUID NOT NULL,
    "permission_code" TEXT NOT NULL,
    "allowed" BOOLEAN NOT NULL,
    "granted_by" UUID NOT NULL,

    CONSTRAINT "user_permission_override_pkey" PRIMARY KEY ("user_id","permission_code")
);

-- CreateTable
CREATE TABLE "audit_event" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "org_id" UUID NOT NULL,
    "actor_user_id" UUID,
    "platform_user_id" UUID,
    "break_glass_session_id" UUID,
    "action" TEXT NOT NULL,
    "resource_type" TEXT NOT NULL,
    "resource_id" TEXT NOT NULL,
    "decision" "audit_decision" NOT NULL,
    "reason" TEXT,
    "request_id" TEXT,
    "prev_hash" TEXT,
    "hash" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pdf_watermark_setting" (
    "document_type" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updated_by" UUID,

    CONSTRAINT "pdf_watermark_setting_pkey" PRIMARY KEY ("document_type")
);

-- CreateTable
CREATE TABLE "yesim_account" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "org_id" UUID,
    "yesim_account_id" TEXT NOT NULL,
    "yesim_name" TEXT NOT NULL,
    "name" TEXT,
    "account_type" TEXT NOT NULL,
    "status" "yesim_account_status" NOT NULL DEFAULT 'unassigned',
    "assigned_by" UUID,
    "assigned_at" TIMESTAMPTZ(6),
    "archived_by" UUID,
    "archived_at" TIMESTAMPTZ(6),
    "last_synced_at" TIMESTAMPTZ(6) NOT NULL,
    "low_stock_threshold" INTEGER,
    "low_stock_alert_emails" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "yesim_account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "network" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tadig" TEXT NOT NULL,
    "operator_name" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "mcc_mnc" TEXT NOT NULL,

    CONSTRAINT "network_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tariff_rate" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "network_id" UUID NOT NULL,
    "sponsor_id" TEXT,
    "eur_per_mb" DECIMAL(18,8) NOT NULL,
    "valid_from" TIMESTAMPTZ(6) NOT NULL,
    "valid_to" TIMESTAMPTZ(6),
    "source" "tariff_source" NOT NULL,
    "yesim_tariff_id" TEXT,
    "synced_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tariff_rate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "yesim_zone" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "yesim_zone_id" TEXT NOT NULL,
    "code_name" TEXT NOT NULL,
    "network_set_hash" TEXT NOT NULL,
    "status" "yesim_object_status" NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "yesim_zone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "yesim_zone_network" (
    "yesim_zone_id" UUID NOT NULL,
    "network_id" UUID NOT NULL,

    CONSTRAINT "yesim_zone_network_pkey" PRIMARY KEY ("yesim_zone_id","network_id")
);

-- CreateTable
CREATE TABLE "location_zone" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "org_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "yesim_zone_id" UUID NOT NULL,
    "status" "catalogue_item_status" NOT NULL DEFAULT 'active',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "location_zone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "yesim_template" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "yesim_template_id" TEXT NOT NULL,
    "code_name" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "yesim_zone_id" UUID NOT NULL,
    "data_bytes" BIGINT NOT NULL,
    "period_days" INTEGER NOT NULL,
    "throttling" TEXT NOT NULL,
    "hotspot" BOOLEAN NOT NULL,
    "recurring" BOOLEAN NOT NULL,
    "status" "yesim_object_status" NOT NULL DEFAULT 'active',

    CONSTRAINT "yesim_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "package_template" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "org_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "location_zone_id" UUID NOT NULL,
    "yesim_template_id" UUID NOT NULL,
    "status" "catalogue_item_status" NOT NULL DEFAULT 'active',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "package_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "discount" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "org_id" UUID NOT NULL,
    "granted_by_org_id" UUID NOT NULL,
    "percent" DECIMAL(7,4) NOT NULL,
    "reason" TEXT NOT NULL,
    "valid_from" TIMESTAMPTZ(6) NOT NULL,
    "valid_to" TIMESTAMPTZ(6),
    "created_by" UUID NOT NULL,

    CONSTRAINT "discount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "yesim_account_request" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "org_id" UUID NOT NULL,
    "target_org_id" UUID NOT NULL,
    "kind" "yesim_account_request_kind" NOT NULL,
    "existing_yesim_account_id" UUID,
    "account_name" TEXT,
    "iccid_from" TEXT NOT NULL,
    "iccid_to" TEXT NOT NULL,
    "esim_count" INTEGER NOT NULL,
    "note" TEXT,
    "status" "yesim_account_request_status" NOT NULL,
    "created_yesim_account_id" UUID,
    "rejected_reason" TEXT,
    "failure_error" TEXT,
    "requested_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "yesim_account_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "yesim_account_request_event" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "request_id" UUID NOT NULL,
    "action" "yesim_account_request_action" NOT NULL,
    "from_status" "yesim_account_request_status",
    "to_status" "yesim_account_request_status" NOT NULL,
    "by_user_id" UUID,
    "by_org_id" UUID NOT NULL,
    "comment" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "yesim_account_request_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "esim" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "org_id" UUID NOT NULL,
    "yesim_account_id" UUID NOT NULL,
    "yesim_subscriber_id" TEXT NOT NULL,
    "iccid" TEXT NOT NULL,
    "imsi" TEXT NOT NULL,
    "yesim_esim_id" TEXT NOT NULL,
    "sponsor" TEXT NOT NULL,
    "status" "esim_status" NOT NULL,
    "pin_enc" TEXT,
    "puk_enc" TEXT,
    "install_status_raw" TEXT,
    "install_status_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "esim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "esim_assignment" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "esim_id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "valid_from" TIMESTAMPTZ(6) NOT NULL,
    "valid_to" TIMESTAMPTZ(6),
    "reason" "esim_assignment_reason" NOT NULL,
    "assigned_by" UUID,

    CONSTRAINT "esim_assignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tag" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "name" TEXT NOT NULL,
    "colour" TEXT NOT NULL,

    CONSTRAINT "tag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "esim_tag" (
    "esim_id" UUID NOT NULL,
    "tag_id" UUID NOT NULL,

    CONSTRAINT "esim_tag_pkey" PRIMARY KEY ("esim_id","tag_id")
);

-- CreateTable
CREATE TABLE "sale" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "org_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "package_template_id" UUID NOT NULL,
    "esim_id" UUID,
    "kind" "sale_kind" NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "status" "sale_status" NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "esim_package" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "org_id" UUID NOT NULL,
    "esim_id" UUID NOT NULL,
    "sale_id" UUID,
    "yesim_template_id" UUID NOT NULL,
    "yesim_subs_package_id" TEXT NOT NULL,
    "activated_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6),
    "status" "esim_package_status" NOT NULL DEFAULT 'active',
    "blocked_reason" TEXT,
    "is_recurring" BOOLEAN NOT NULL,
    "last_polled_at" TIMESTAMPTZ(6),

    CONSTRAINT "esim_package_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "related_type" TEXT NOT NULL,
    "related_id" UUID NOT NULL,
    "status" "outbox_status" NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "outbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usage_snapshot" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "esim_package_id" UUID NOT NULL,
    "polled_at" TIMESTAMPTZ(6) NOT NULL,
    "used_data_bytes" BIGINT NOT NULL,
    "reseller_cost" DECIMAL(18,6) NOT NULL,

    CONSTRAINT "usage_snapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cdr_file" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "file_name" TEXT NOT NULL,
    "file_time_utc" TIMESTAMPTZ(6) NOT NULL,
    "file_suffix" TEXT NOT NULL,
    "checksum" TEXT NOT NULL,
    "downloaded_at" TIMESTAMPTZ(6) NOT NULL,
    "row_count" INTEGER,
    "status" "cdr_file_status" NOT NULL DEFAULT 'downloaded',
    "error" TEXT,

    CONSTRAINT "cdr_file_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cdr_record" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "cdr_file_id" UUID NOT NULL,
    "row_number" INTEGER NOT NULL,
    "row_hash" TEXT NOT NULL,
    "iccid" TEXT,
    "imsi" TEXT,
    "yesim_subscriber_id" TEXT,
    "esim_id" UUID,
    "usage_type_id" INTEGER NOT NULL,
    "session_id" TEXT NOT NULL,
    "usage_date_utc" TIMESTAMPTZ(6) NOT NULL,
    "mcc" INTEGER NOT NULL,
    "mnc" INTEGER NOT NULL,
    "network_id" UUID,
    "total_qty" BIGINT NOT NULL,
    "custo_account_id" TEXT NOT NULL,
    "custo_charge" DECIMAL(18,6) NOT NULL,
    "subs_account_id" TEXT,
    "subs_charge" DECIMAL(18,6),
    "currency" TEXT NOT NULL,
    "raw" TEXT NOT NULL,
    "status" "cdr_record_status" NOT NULL DEFAULT 'pending',
    "flag_reason" "cdr_flag_reason",
    "ignore_reason" TEXT,

    CONSTRAINT "cdr_record_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cdr_record_package" (
    "cdr_record_id" UUID NOT NULL,
    "yesim_subs_package_id" TEXT NOT NULL,
    "esim_package_id" UUID,
    "qty" BIGINT NOT NULL,

    CONSTRAINT "cdr_record_package_pkey" PRIMARY KEY ("cdr_record_id","yesim_subs_package_id")
);

-- CreateTable
CREATE TABLE "usage_event" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "org_id" UUID NOT NULL,
    "cdr_record_id" UUID NOT NULL,
    "esim_id" UUID NOT NULL,
    "network_id" UUID NOT NULL,
    "country" TEXT NOT NULL,
    "usage_type_id" INTEGER NOT NULL,
    "bytes" BIGINT NOT NULL,
    "yesim_cost" DECIMAL(18,6) NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "usage_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_event" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "type" "webhook_event_type" NOT NULL,
    "raw_payload" JSONB NOT NULL,
    "iccid" TEXT,
    "subs_id" TEXT,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ(6),

    CONSTRAINT "webhook_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_account" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "org_id" UUID,
    "kind" "ledger_account_kind" NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'EUR',
    "status" "ledger_account_status" NOT NULL DEFAULT 'active',

    CONSTRAINT "ledger_account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_transaction" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "type" "ledger_transaction_type" NOT NULL,
    "usage_event_id" UUID,
    "top_up_id" UUID,
    "reverses_transaction_id" UUID,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_transaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_entry" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "ledger_transaction_id" UUID NOT NULL,
    "ledger_account_id" UUID NOT NULL,
    "org_id" UUID,
    "amount" DECIMAL(18,6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "top_up" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "org_id" UUID NOT NULL,
    "from_org_id" UUID NOT NULL,
    "amount" DECIMAL(18,6) NOT NULL,
    "payment_reference" TEXT NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "top_up_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credit_alert_rule" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "org_id" UUID NOT NULL,
    "threshold_eur" DECIMAL(18,6) NOT NULL,
    "emails" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "credit_alert_rule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alert_notification" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "credit_alert_rule_id" UUID NOT NULL,
    "sent_at" TIMESTAMPTZ(6) NOT NULL,
    "balance_at_send" DECIMAL(18,6) NOT NULL,

    CONSTRAINT "alert_notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "yesim_balance_snapshot" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "taken_at" TIMESTAMPTZ(6) NOT NULL,
    "balance" DECIMAL(18,6) NOT NULL,

    CONSTRAINT "yesim_balance_snapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "yesim_top_up" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "amount" DECIMAL(18,6) NOT NULL,
    "paid_on" DATE NOT NULL,
    "reference" TEXT NOT NULL,
    "entered_by" UUID NOT NULL,

    CONSTRAINT "yesim_top_up_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reconciliation_run" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "run_date" DATE NOT NULL,
    "opening_snapshot_id" UUID NOT NULL,
    "closing_snapshot_id" UUID NOT NULL,
    "yesim_top_ups_total" DECIMAL(18,6) NOT NULL,
    "yesim_charges" DECIMAL(18,6) NOT NULL,
    "attributed_total" DECIMAL(18,6) NOT NULL,
    "overrun_total" DECIMAL(18,6) NOT NULL,
    "gap" DECIMAL(18,6) NOT NULL,
    "status" "reconciliation_status" NOT NULL,

    CONSTRAINT "reconciliation_run_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "org_parent_org_id_idx" ON "org"("parent_org_id");

-- CreateIndex
CREATE INDEX "org_created_by_idx" ON "org"("created_by");

-- CreateIndex
CREATE UNIQUE INDEX "org_one_reseller_key" ON "org"("type") WHERE (type = 'reseller'::org_type);

-- CreateIndex
CREATE INDEX "org_markup_parent_org_id_idx" ON "org_markup"("parent_org_id");

-- CreateIndex
CREATE INDEX "org_markup_child_org_id_idx" ON "org_markup"("child_org_id");

-- CreateIndex
CREATE INDEX "org_markup_created_by_idx" ON "org_markup"("created_by");

-- CreateIndex
CREATE UNIQUE INDEX "org_markup_one_current_key" ON "org_markup"("child_org_id") WHERE (valid_to IS NULL);

-- CreateIndex
CREATE INDEX "org_entitlement_permission_code_idx" ON "org_entitlement"("permission_code");

-- CreateIndex
CREATE INDEX "org_entitlement_granted_by_idx" ON "org_entitlement"("granted_by");

-- CreateIndex
CREATE INDEX "brand_profile_updated_by_idx" ON "brand_profile"("updated_by");

-- CreateIndex
CREATE UNIQUE INDEX "user_username_key" ON "user"("username");

-- CreateIndex
CREATE UNIQUE INDEX "user_email_key" ON "user"("email");

-- CreateIndex
CREATE INDEX "user_org_id_idx" ON "user"("org_id");

-- CreateIndex
CREATE INDEX "user_created_by_idx" ON "user"("created_by");

-- CreateIndex
CREATE UNIQUE INDEX "passkey_credential_id_key" ON "passkey"("credential_id");

-- CreateIndex
CREATE INDEX "passkey_user_id_idx" ON "passkey"("user_id");

-- CreateIndex
CREATE INDEX "refresh_token_user_id_idx" ON "refresh_token"("user_id");

-- CreateIndex
CREATE INDEX "refresh_token_token_hash_idx" ON "refresh_token"("token_hash");

-- CreateIndex
CREATE INDEX "role_template_org_id_idx" ON "role_template"("org_id");

-- CreateIndex
CREATE INDEX "role_permission_permission_code_idx" ON "role_permission"("permission_code");

-- CreateIndex
CREATE INDEX "user_role_role_template_id_idx" ON "user_role"("role_template_id");

-- CreateIndex
CREATE INDEX "user_role_granted_by_idx" ON "user_role"("granted_by");

-- CreateIndex
CREATE INDEX "user_permission_override_permission_code_idx" ON "user_permission_override"("permission_code");

-- CreateIndex
CREATE INDEX "user_permission_override_granted_by_idx" ON "user_permission_override"("granted_by");

-- CreateIndex
CREATE INDEX "audit_event_org_id_idx" ON "audit_event"("org_id");

-- CreateIndex
CREATE INDEX "audit_event_actor_user_id_idx" ON "audit_event"("actor_user_id");

-- CreateIndex
CREATE INDEX "audit_event_created_at_idx" ON "audit_event"("created_at");

-- CreateIndex
CREATE INDEX "pdf_watermark_setting_updated_by_idx" ON "pdf_watermark_setting"("updated_by");

-- CreateIndex
CREATE UNIQUE INDEX "yesim_account_yesim_account_id_key" ON "yesim_account"("yesim_account_id");

-- CreateIndex
CREATE INDEX "yesim_account_org_id_idx" ON "yesim_account"("org_id");

-- CreateIndex
CREATE INDEX "yesim_account_assigned_by_idx" ON "yesim_account"("assigned_by");

-- CreateIndex
CREATE INDEX "yesim_account_archived_by_idx" ON "yesim_account"("archived_by");

-- CreateIndex
CREATE UNIQUE INDEX "network_tadig_key" ON "network"("tadig");

-- CreateIndex
CREATE INDEX "tariff_rate_network_id_sponsor_id_idx" ON "tariff_rate"("network_id", "sponsor_id");

-- CreateIndex
CREATE UNIQUE INDEX "yesim_zone_yesim_zone_id_key" ON "yesim_zone"("yesim_zone_id");

-- CreateIndex
CREATE UNIQUE INDEX "yesim_zone_network_set_hash_key" ON "yesim_zone"("network_set_hash");

-- CreateIndex
CREATE INDEX "yesim_zone_network_network_id_idx" ON "yesim_zone_network"("network_id");

-- CreateIndex
CREATE INDEX "location_zone_org_id_idx" ON "location_zone"("org_id");

-- CreateIndex
CREATE INDEX "location_zone_yesim_zone_id_idx" ON "location_zone"("yesim_zone_id");

-- CreateIndex
CREATE INDEX "location_zone_created_by_idx" ON "location_zone"("created_by");

-- CreateIndex
CREATE UNIQUE INDEX "yesim_template_yesim_template_id_key" ON "yesim_template"("yesim_template_id");

-- CreateIndex
CREATE UNIQUE INDEX "yesim_template_fingerprint_key" ON "yesim_template"("fingerprint");

-- CreateIndex
CREATE INDEX "yesim_template_yesim_zone_id_idx" ON "yesim_template"("yesim_zone_id");

-- CreateIndex
CREATE INDEX "package_template_org_id_idx" ON "package_template"("org_id");

-- CreateIndex
CREATE INDEX "package_template_location_zone_id_idx" ON "package_template"("location_zone_id");

-- CreateIndex
CREATE INDEX "package_template_yesim_template_id_idx" ON "package_template"("yesim_template_id");

-- CreateIndex
CREATE INDEX "package_template_created_by_idx" ON "package_template"("created_by");

-- CreateIndex
CREATE INDEX "discount_org_id_idx" ON "discount"("org_id");

-- CreateIndex
CREATE INDEX "discount_granted_by_org_id_idx" ON "discount"("granted_by_org_id");

-- CreateIndex
CREATE INDEX "discount_created_by_idx" ON "discount"("created_by");

-- CreateIndex
CREATE INDEX "yesim_account_request_org_id_idx" ON "yesim_account_request"("org_id");

-- CreateIndex
CREATE INDEX "yesim_account_request_target_org_id_idx" ON "yesim_account_request"("target_org_id");

-- CreateIndex
CREATE INDEX "yesim_account_request_existing_yesim_account_id_idx" ON "yesim_account_request"("existing_yesim_account_id");

-- CreateIndex
CREATE INDEX "yesim_account_request_created_yesim_account_id_idx" ON "yesim_account_request"("created_yesim_account_id");

-- CreateIndex
CREATE INDEX "yesim_account_request_requested_by_idx" ON "yesim_account_request"("requested_by");

-- CreateIndex
CREATE INDEX "yesim_account_request_status_idx" ON "yesim_account_request"("status");

-- CreateIndex
CREATE INDEX "yesim_account_request_event_request_id_idx" ON "yesim_account_request_event"("request_id");

-- CreateIndex
CREATE INDEX "yesim_account_request_event_by_user_id_idx" ON "yesim_account_request_event"("by_user_id");

-- CreateIndex
CREATE INDEX "yesim_account_request_event_by_org_id_idx" ON "yesim_account_request_event"("by_org_id");

-- CreateIndex
CREATE UNIQUE INDEX "esim_yesim_subscriber_id_key" ON "esim"("yesim_subscriber_id");

-- CreateIndex
CREATE UNIQUE INDEX "esim_iccid_key" ON "esim"("iccid");

-- CreateIndex
CREATE INDEX "esim_org_id_idx" ON "esim"("org_id");

-- CreateIndex
CREATE INDEX "esim_yesim_account_id_idx" ON "esim"("yesim_account_id");

-- CreateIndex
CREATE INDEX "esim_imsi_idx" ON "esim"("imsi");

-- CreateIndex
CREATE INDEX "esim_assignment_esim_id_idx" ON "esim_assignment"("esim_id");

-- CreateIndex
CREATE INDEX "esim_assignment_org_id_idx" ON "esim_assignment"("org_id");

-- CreateIndex
CREATE INDEX "esim_assignment_assigned_by_idx" ON "esim_assignment"("assigned_by");

-- CreateIndex
CREATE UNIQUE INDEX "esim_assignment_one_current_key" ON "esim_assignment"("esim_id") WHERE (valid_to IS NULL);

-- CreateIndex
CREATE UNIQUE INDEX "tag_name_key" ON "tag"("name");

-- CreateIndex
CREATE INDEX "esim_tag_tag_id_idx" ON "esim_tag"("tag_id");

-- CreateIndex
CREATE UNIQUE INDEX "sale_idempotency_key_key" ON "sale"("idempotency_key");

-- CreateIndex
CREATE INDEX "sale_org_id_idx" ON "sale"("org_id");

-- CreateIndex
CREATE INDEX "sale_user_id_idx" ON "sale"("user_id");

-- CreateIndex
CREATE INDEX "sale_package_template_id_idx" ON "sale"("package_template_id");

-- CreateIndex
CREATE INDEX "sale_esim_id_idx" ON "sale"("esim_id");

-- CreateIndex
CREATE UNIQUE INDEX "esim_package_sale_id_key" ON "esim_package"("sale_id");

-- CreateIndex
CREATE UNIQUE INDEX "esim_package_yesim_subs_package_id_key" ON "esim_package"("yesim_subs_package_id");

-- CreateIndex
CREATE INDEX "esim_package_org_id_idx" ON "esim_package"("org_id");

-- CreateIndex
CREATE INDEX "esim_package_esim_id_idx" ON "esim_package"("esim_id");

-- CreateIndex
CREATE INDEX "esim_package_yesim_template_id_idx" ON "esim_package"("yesim_template_id");

-- CreateIndex
CREATE INDEX "outbox_status_next_attempt_at_idx" ON "outbox"("status", "next_attempt_at");

-- CreateIndex
CREATE INDEX "outbox_related_type_related_id_idx" ON "outbox"("related_type", "related_id");

-- CreateIndex
CREATE INDEX "usage_snapshot_esim_package_id_polled_at_idx" ON "usage_snapshot"("esim_package_id", "polled_at");

-- CreateIndex
CREATE UNIQUE INDEX "cdr_file_file_name_key" ON "cdr_file"("file_name");

-- CreateIndex
CREATE UNIQUE INDEX "cdr_file_checksum_key" ON "cdr_file"("checksum");

-- CreateIndex
CREATE UNIQUE INDEX "cdr_record_row_hash_key" ON "cdr_record"("row_hash");

-- CreateIndex
CREATE INDEX "cdr_record_esim_id_idx" ON "cdr_record"("esim_id");

-- CreateIndex
CREATE INDEX "cdr_record_network_id_idx" ON "cdr_record"("network_id");

-- CreateIndex
CREATE INDEX "cdr_record_status_idx" ON "cdr_record"("status");

-- CreateIndex
CREATE INDEX "cdr_record_usage_date_utc_idx" ON "cdr_record"("usage_date_utc");

-- CreateIndex
CREATE UNIQUE INDEX "cdr_record_cdr_file_id_row_number_key" ON "cdr_record"("cdr_file_id", "row_number");

-- CreateIndex
CREATE INDEX "cdr_record_package_esim_package_id_idx" ON "cdr_record_package"("esim_package_id");

-- CreateIndex
CREATE INDEX "cdr_record_package_yesim_subs_package_id_idx" ON "cdr_record_package"("yesim_subs_package_id");

-- CreateIndex
CREATE UNIQUE INDEX "usage_event_cdr_record_id_key" ON "usage_event"("cdr_record_id");

-- CreateIndex
CREATE INDEX "usage_event_org_id_occurred_at_idx" ON "usage_event"("org_id", "occurred_at");

-- CreateIndex
CREATE INDEX "usage_event_esim_id_occurred_at_idx" ON "usage_event"("esim_id", "occurred_at");

-- CreateIndex
CREATE INDEX "usage_event_network_id_idx" ON "usage_event"("network_id");

-- CreateIndex
CREATE INDEX "webhook_event_processed_at_idx" ON "webhook_event"("processed_at");

-- CreateIndex
CREATE INDEX "webhook_event_iccid_idx" ON "webhook_event"("iccid");

-- CreateIndex
CREATE INDEX "ledger_account_org_id_idx" ON "ledger_account"("org_id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_account_org_kind_key" ON "ledger_account"("org_id", "kind") WHERE (org_id IS NOT NULL);

-- CreateIndex
CREATE UNIQUE INDEX "ledger_account_system_kind_key" ON "ledger_account"("kind") WHERE (org_id IS NULL);

-- CreateIndex
CREATE UNIQUE INDEX "ledger_transaction_usage_event_id_key" ON "ledger_transaction"("usage_event_id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_transaction_top_up_id_key" ON "ledger_transaction"("top_up_id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_transaction_reverses_transaction_id_key" ON "ledger_transaction"("reverses_transaction_id");

-- CreateIndex
CREATE INDEX "ledger_transaction_created_by_idx" ON "ledger_transaction"("created_by");

-- CreateIndex
CREATE INDEX "ledger_transaction_created_at_idx" ON "ledger_transaction"("created_at");

-- CreateIndex
CREATE INDEX "ledger_entry_ledger_transaction_id_idx" ON "ledger_entry"("ledger_transaction_id");

-- CreateIndex
CREATE INDEX "ledger_entry_ledger_account_id_created_at_idx" ON "ledger_entry"("ledger_account_id", "created_at");

-- CreateIndex
CREATE INDEX "ledger_entry_org_id_idx" ON "ledger_entry"("org_id");

-- CreateIndex
CREATE INDEX "top_up_org_id_idx" ON "top_up"("org_id");

-- CreateIndex
CREATE INDEX "top_up_from_org_id_idx" ON "top_up"("from_org_id");

-- CreateIndex
CREATE INDEX "top_up_created_by_idx" ON "top_up"("created_by");

-- CreateIndex
CREATE INDEX "credit_alert_rule_org_id_idx" ON "credit_alert_rule"("org_id");

-- CreateIndex
CREATE INDEX "alert_notification_credit_alert_rule_id_sent_at_idx" ON "alert_notification"("credit_alert_rule_id", "sent_at");

-- CreateIndex
CREATE INDEX "yesim_balance_snapshot_taken_at_idx" ON "yesim_balance_snapshot"("taken_at");

-- CreateIndex
CREATE INDEX "yesim_top_up_paid_on_idx" ON "yesim_top_up"("paid_on");

-- CreateIndex
CREATE INDEX "yesim_top_up_entered_by_idx" ON "yesim_top_up"("entered_by");

-- CreateIndex
CREATE UNIQUE INDEX "reconciliation_run_run_date_key" ON "reconciliation_run"("run_date");

-- CreateIndex
CREATE INDEX "reconciliation_run_opening_snapshot_id_idx" ON "reconciliation_run"("opening_snapshot_id");

-- CreateIndex
CREATE INDEX "reconciliation_run_closing_snapshot_id_idx" ON "reconciliation_run"("closing_snapshot_id");

-- AddForeignKey
ALTER TABLE "org" ADD CONSTRAINT "org_parent_org_id_fkey" FOREIGN KEY ("parent_org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "org" ADD CONSTRAINT "org_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "org_markup" ADD CONSTRAINT "org_markup_parent_org_id_fkey" FOREIGN KEY ("parent_org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "org_markup" ADD CONSTRAINT "org_markup_child_org_id_fkey" FOREIGN KEY ("child_org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "org_markup" ADD CONSTRAINT "org_markup_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "org_entitlement" ADD CONSTRAINT "org_entitlement_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "org_entitlement" ADD CONSTRAINT "org_entitlement_permission_code_fkey" FOREIGN KEY ("permission_code") REFERENCES "permission"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "org_entitlement" ADD CONSTRAINT "org_entitlement_granted_by_fkey" FOREIGN KEY ("granted_by") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brand_profile" ADD CONSTRAINT "brand_profile_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brand_profile" ADD CONSTRAINT "brand_profile_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user" ADD CONSTRAINT "user_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user" ADD CONSTRAINT "user_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "passkey" ADD CONSTRAINT "passkey_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_token" ADD CONSTRAINT "refresh_token_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_template" ADD CONSTRAINT "role_template_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permission" ADD CONSTRAINT "role_permission_role_template_id_fkey" FOREIGN KEY ("role_template_id") REFERENCES "role_template"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permission" ADD CONSTRAINT "role_permission_permission_code_fkey" FOREIGN KEY ("permission_code") REFERENCES "permission"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_role" ADD CONSTRAINT "user_role_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_role" ADD CONSTRAINT "user_role_role_template_id_fkey" FOREIGN KEY ("role_template_id") REFERENCES "role_template"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_role" ADD CONSTRAINT "user_role_granted_by_fkey" FOREIGN KEY ("granted_by") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_permission_override" ADD CONSTRAINT "user_permission_override_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_permission_override" ADD CONSTRAINT "user_permission_override_permission_code_fkey" FOREIGN KEY ("permission_code") REFERENCES "permission"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_permission_override" ADD CONSTRAINT "user_permission_override_granted_by_fkey" FOREIGN KEY ("granted_by") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_event" ADD CONSTRAINT "audit_event_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_event" ADD CONSTRAINT "audit_event_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pdf_watermark_setting" ADD CONSTRAINT "pdf_watermark_setting_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "yesim_account" ADD CONSTRAINT "yesim_account_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "yesim_account" ADD CONSTRAINT "yesim_account_assigned_by_fkey" FOREIGN KEY ("assigned_by") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "yesim_account" ADD CONSTRAINT "yesim_account_archived_by_fkey" FOREIGN KEY ("archived_by") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tariff_rate" ADD CONSTRAINT "tariff_rate_network_id_fkey" FOREIGN KEY ("network_id") REFERENCES "network"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "yesim_zone_network" ADD CONSTRAINT "yesim_zone_network_yesim_zone_id_fkey" FOREIGN KEY ("yesim_zone_id") REFERENCES "yesim_zone"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "yesim_zone_network" ADD CONSTRAINT "yesim_zone_network_network_id_fkey" FOREIGN KEY ("network_id") REFERENCES "network"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "location_zone" ADD CONSTRAINT "location_zone_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "location_zone" ADD CONSTRAINT "location_zone_yesim_zone_id_fkey" FOREIGN KEY ("yesim_zone_id") REFERENCES "yesim_zone"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "location_zone" ADD CONSTRAINT "location_zone_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "yesim_template" ADD CONSTRAINT "yesim_template_yesim_zone_id_fkey" FOREIGN KEY ("yesim_zone_id") REFERENCES "yesim_zone"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "package_template" ADD CONSTRAINT "package_template_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "package_template" ADD CONSTRAINT "package_template_location_zone_id_fkey" FOREIGN KEY ("location_zone_id") REFERENCES "location_zone"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "package_template" ADD CONSTRAINT "package_template_yesim_template_id_fkey" FOREIGN KEY ("yesim_template_id") REFERENCES "yesim_template"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "package_template" ADD CONSTRAINT "package_template_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discount" ADD CONSTRAINT "discount_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discount" ADD CONSTRAINT "discount_granted_by_org_id_fkey" FOREIGN KEY ("granted_by_org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discount" ADD CONSTRAINT "discount_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "yesim_account_request" ADD CONSTRAINT "yesim_account_request_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "yesim_account_request" ADD CONSTRAINT "yesim_account_request_target_org_id_fkey" FOREIGN KEY ("target_org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "yesim_account_request" ADD CONSTRAINT "yesim_account_request_existing_yesim_account_id_fkey" FOREIGN KEY ("existing_yesim_account_id") REFERENCES "yesim_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "yesim_account_request" ADD CONSTRAINT "yesim_account_request_created_yesim_account_id_fkey" FOREIGN KEY ("created_yesim_account_id") REFERENCES "yesim_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "yesim_account_request" ADD CONSTRAINT "yesim_account_request_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "yesim_account_request_event" ADD CONSTRAINT "yesim_account_request_event_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "yesim_account_request"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "yesim_account_request_event" ADD CONSTRAINT "yesim_account_request_event_by_user_id_fkey" FOREIGN KEY ("by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "yesim_account_request_event" ADD CONSTRAINT "yesim_account_request_event_by_org_id_fkey" FOREIGN KEY ("by_org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "esim" ADD CONSTRAINT "esim_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "esim" ADD CONSTRAINT "esim_yesim_account_id_fkey" FOREIGN KEY ("yesim_account_id") REFERENCES "yesim_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "esim_assignment" ADD CONSTRAINT "esim_assignment_esim_id_fkey" FOREIGN KEY ("esim_id") REFERENCES "esim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "esim_assignment" ADD CONSTRAINT "esim_assignment_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "esim_assignment" ADD CONSTRAINT "esim_assignment_assigned_by_fkey" FOREIGN KEY ("assigned_by") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "esim_tag" ADD CONSTRAINT "esim_tag_esim_id_fkey" FOREIGN KEY ("esim_id") REFERENCES "esim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "esim_tag" ADD CONSTRAINT "esim_tag_tag_id_fkey" FOREIGN KEY ("tag_id") REFERENCES "tag"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale" ADD CONSTRAINT "sale_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale" ADD CONSTRAINT "sale_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale" ADD CONSTRAINT "sale_package_template_id_fkey" FOREIGN KEY ("package_template_id") REFERENCES "package_template"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale" ADD CONSTRAINT "sale_esim_id_fkey" FOREIGN KEY ("esim_id") REFERENCES "esim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "esim_package" ADD CONSTRAINT "esim_package_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "esim_package" ADD CONSTRAINT "esim_package_esim_id_fkey" FOREIGN KEY ("esim_id") REFERENCES "esim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "esim_package" ADD CONSTRAINT "esim_package_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "esim_package" ADD CONSTRAINT "esim_package_yesim_template_id_fkey" FOREIGN KEY ("yesim_template_id") REFERENCES "yesim_template"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_snapshot" ADD CONSTRAINT "usage_snapshot_esim_package_id_fkey" FOREIGN KEY ("esim_package_id") REFERENCES "esim_package"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cdr_record" ADD CONSTRAINT "cdr_record_cdr_file_id_fkey" FOREIGN KEY ("cdr_file_id") REFERENCES "cdr_file"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cdr_record" ADD CONSTRAINT "cdr_record_esim_id_fkey" FOREIGN KEY ("esim_id") REFERENCES "esim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cdr_record" ADD CONSTRAINT "cdr_record_network_id_fkey" FOREIGN KEY ("network_id") REFERENCES "network"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cdr_record_package" ADD CONSTRAINT "cdr_record_package_cdr_record_id_fkey" FOREIGN KEY ("cdr_record_id") REFERENCES "cdr_record"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cdr_record_package" ADD CONSTRAINT "cdr_record_package_esim_package_id_fkey" FOREIGN KEY ("esim_package_id") REFERENCES "esim_package"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_event" ADD CONSTRAINT "usage_event_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_event" ADD CONSTRAINT "usage_event_cdr_record_id_fkey" FOREIGN KEY ("cdr_record_id") REFERENCES "cdr_record"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_event" ADD CONSTRAINT "usage_event_esim_id_fkey" FOREIGN KEY ("esim_id") REFERENCES "esim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_event" ADD CONSTRAINT "usage_event_network_id_fkey" FOREIGN KEY ("network_id") REFERENCES "network"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_account" ADD CONSTRAINT "ledger_account_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_transaction" ADD CONSTRAINT "ledger_transaction_usage_event_id_fkey" FOREIGN KEY ("usage_event_id") REFERENCES "usage_event"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_transaction" ADD CONSTRAINT "ledger_transaction_top_up_id_fkey" FOREIGN KEY ("top_up_id") REFERENCES "top_up"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_transaction" ADD CONSTRAINT "ledger_transaction_reverses_transaction_id_fkey" FOREIGN KEY ("reverses_transaction_id") REFERENCES "ledger_transaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_transaction" ADD CONSTRAINT "ledger_transaction_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entry" ADD CONSTRAINT "ledger_entry_ledger_transaction_id_fkey" FOREIGN KEY ("ledger_transaction_id") REFERENCES "ledger_transaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entry" ADD CONSTRAINT "ledger_entry_ledger_account_id_fkey" FOREIGN KEY ("ledger_account_id") REFERENCES "ledger_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entry" ADD CONSTRAINT "ledger_entry_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "top_up" ADD CONSTRAINT "top_up_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "top_up" ADD CONSTRAINT "top_up_from_org_id_fkey" FOREIGN KEY ("from_org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "top_up" ADD CONSTRAINT "top_up_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_alert_rule" ADD CONSTRAINT "credit_alert_rule_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_notification" ADD CONSTRAINT "alert_notification_credit_alert_rule_id_fkey" FOREIGN KEY ("credit_alert_rule_id") REFERENCES "credit_alert_rule"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "yesim_top_up" ADD CONSTRAINT "yesim_top_up_entered_by_fkey" FOREIGN KEY ("entered_by") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reconciliation_run" ADD CONSTRAINT "reconciliation_run_opening_snapshot_id_fkey" FOREIGN KEY ("opening_snapshot_id") REFERENCES "yesim_balance_snapshot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reconciliation_run" ADD CONSTRAINT "reconciliation_run_closing_snapshot_id_fkey" FOREIGN KEY ("closing_snapshot_id") REFERENCES "yesim_balance_snapshot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Hand-written: email lists are never null (an empty list means no emails)
-- ---------------------------------------------------------------------------

ALTER TABLE "tenant_settings" ALTER COLUMN "yesim_balance_alert_emails" SET NOT NULL;
ALTER TABLE "yesim_account" ALTER COLUMN "low_stock_alert_emails" SET NOT NULL;
ALTER TABLE "credit_alert_rule" ALTER COLUMN "emails" SET NOT NULL;

-- ---------------------------------------------------------------------------
-- Hand-written: exactly one tenant_settings row
-- ---------------------------------------------------------------------------

CREATE UNIQUE INDEX "tenant_settings_one_row_key" ON "tenant_settings" ((true));

-- ---------------------------------------------------------------------------
-- Hand-written: check constraints
-- ---------------------------------------------------------------------------

-- D. Settings, org hierarchy and branding
ALTER TABLE "tenant_settings" ADD CONSTRAINT "tenant_settings_amounts_check"
  CHECK ((max_sub_resellers IS NULL OR max_sub_resellers >= 0)
    AND (max_esims IS NULL OR max_esims >= 0)
    AND (max_users IS NULL OR max_users >= 0)
    AND (max_package_templates IS NULL OR max_package_templates >= 0)
    AND default_safety_buffer_eur >= 0 AND yesim_balance_alert_eur >= 0);
-- The reseller has no parent; every other org has one.
ALTER TABLE "org" ADD CONSTRAINT "org_parent_check"
  CHECK ((type = 'reseller') = (parent_org_id IS NULL));
ALTER TABLE "org" ADD CONSTRAINT "org_safety_buffer_check"
  CHECK (safety_buffer_eur IS NULL OR safety_buffer_eur >= 0);
ALTER TABLE "org_markup" ADD CONSTRAINT "org_markup_percent_check"
  CHECK (markup_percent >= 0 AND markup_percent <= 100);
ALTER TABLE "org_markup" ADD CONSTRAINT "org_markup_period_check"
  CHECK (valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE "org_markup" ADD CONSTRAINT "org_markup_not_self_check"
  CHECK (parent_org_id <> child_org_id);

-- E. Users and access
ALTER TABLE "user" ADD CONSTRAINT "user_failed_login_count_check"
  CHECK (failed_login_count >= 0);
ALTER TABLE "passkey" ADD CONSTRAINT "passkey_sign_count_check"
  CHECK (sign_count >= 0);

-- F. Networks, prices, zones and templates
-- An account is unassigned exactly when it has no org.
ALTER TABLE "yesim_account" ADD CONSTRAINT "yesim_account_org_check"
  CHECK ((status = 'unassigned') = (org_id IS NULL));
ALTER TABLE "yesim_account" ADD CONSTRAINT "yesim_account_low_stock_check"
  CHECK (low_stock_threshold IS NULL OR low_stock_threshold >= 0);
ALTER TABLE "tariff_rate" ADD CONSTRAINT "tariff_rate_amount_check"
  CHECK (eur_per_mb >= 0);
ALTER TABLE "tariff_rate" ADD CONSTRAINT "tariff_rate_period_check"
  CHECK (valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE "yesim_template" ADD CONSTRAINT "yesim_template_numbers_check"
  CHECK (data_bytes >= 0 AND period_days >= 0);
ALTER TABLE "discount" ADD CONSTRAINT "discount_percent_check"
  CHECK (percent >= 0 AND percent <= 100);
ALTER TABLE "discount" ADD CONSTRAINT "discount_period_check"
  CHECK (valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE "discount" ADD CONSTRAINT "discount_not_self_check"
  CHECK (org_id <> granted_by_org_id);
-- add_to_existing names an existing account and no new name; new_account the reverse.
ALTER TABLE "yesim_account_request" ADD CONSTRAINT "yesim_account_request_existing_check"
  CHECK ((kind = 'add_to_existing') = (existing_yesim_account_id IS NOT NULL));
ALTER TABLE "yesim_account_request" ADD CONSTRAINT "yesim_account_request_name_check"
  CHECK ((kind = 'new_account') = (account_name IS NOT NULL));
ALTER TABLE "yesim_account_request" ADD CONSTRAINT "yesim_account_request_count_check"
  CHECK (esim_count >= 1);

-- G. eSIMs, sales and packages
ALTER TABLE "esim_assignment" ADD CONSTRAINT "esim_assignment_period_check"
  CHECK (valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE "outbox" ADD CONSTRAINT "outbox_attempts_check"
  CHECK (attempts >= 0);

-- H. Usage
ALTER TABLE "usage_snapshot" ADD CONSTRAINT "usage_snapshot_amounts_check"
  CHECK (used_data_bytes >= 0 AND reseller_cost >= 0);
ALTER TABLE "cdr_file" ADD CONSTRAINT "cdr_file_row_count_check"
  CHECK (row_count IS NULL OR row_count >= 0);
ALTER TABLE "cdr_record" ADD CONSTRAINT "cdr_record_numbers_check"
  CHECK (row_number >= 1 AND mcc >= 0 AND mnc >= 0 AND total_qty >= 0
    AND custo_charge >= 0 AND (subs_charge IS NULL OR subs_charge >= 0));
-- An ignore reason exactly when ignored; a flag reason whenever flagged (a charged row can
-- also keep flag_reason = no_package).
ALTER TABLE "cdr_record" ADD CONSTRAINT "cdr_record_ignore_reason_check"
  CHECK ((status = 'ignored') = (ignore_reason IS NOT NULL));
ALTER TABLE "cdr_record" ADD CONSTRAINT "cdr_record_flag_reason_check"
  CHECK (status <> 'flagged' OR flag_reason IS NOT NULL);
ALTER TABLE "cdr_record_package" ADD CONSTRAINT "cdr_record_package_qty_check"
  CHECK (qty >= 0);
ALTER TABLE "usage_event" ADD CONSTRAINT "usage_event_amounts_check"
  CHECK (bytes >= 0 AND yesim_cost >= 0);

-- I. Wallets and ledger
ALTER TABLE "ledger_account" ADD CONSTRAINT "ledger_account_currency_check"
  CHECK (currency = 'EUR');
-- Wallets and sales income belong to an org; the other kinds are system accounts.
ALTER TABLE "ledger_account" ADD CONSTRAINT "ledger_account_org_check"
  CHECK ((kind IN ('org_wallet', 'sales_income')) = (org_id IS NOT NULL));
-- Each type links to exactly what it needs.
ALTER TABLE "ledger_transaction" ADD CONSTRAINT "ledger_transaction_links_check"
  CHECK (CASE type
    WHEN 'top_up' THEN top_up_id IS NOT NULL AND usage_event_id IS NULL
      AND reverses_transaction_id IS NULL
    WHEN 'usage_charge' THEN usage_event_id IS NOT NULL AND top_up_id IS NULL
      AND reverses_transaction_id IS NULL
    WHEN 'reversal' THEN reverses_transaction_id IS NOT NULL AND usage_event_id IS NULL
      AND top_up_id IS NULL
    ELSE usage_event_id IS NULL AND top_up_id IS NULL AND reverses_transaction_id IS NULL
  END);
ALTER TABLE "ledger_transaction" ADD CONSTRAINT "ledger_transaction_not_self_check"
  CHECK (reverses_transaction_id IS NULL OR reverses_transaction_id <> id);
ALTER TABLE "ledger_entry" ADD CONSTRAINT "ledger_entry_amount_check"
  CHECK (amount <> 0);
ALTER TABLE "top_up" ADD CONSTRAINT "top_up_amount_check"
  CHECK (amount > 0);
ALTER TABLE "top_up" ADD CONSTRAINT "top_up_not_self_check"
  CHECK (org_id <> from_org_id);
ALTER TABLE "credit_alert_rule" ADD CONSTRAINT "credit_alert_rule_threshold_check"
  CHECK (threshold_eur >= 0);

-- J. Reconciliation with Yesim
ALTER TABLE "yesim_top_up" ADD CONSTRAINT "yesim_top_up_amount_check"
  CHECK (amount > 0);
ALTER TABLE "reconciliation_run" ADD CONSTRAINT "reconciliation_run_amounts_check"
  CHECK (yesim_top_ups_total >= 0 AND yesim_charges >= 0 AND attributed_total >= 0
    AND overrun_total >= 0);

-- ---------------------------------------------------------------------------
-- Hand-written: rules that need other rows
-- ---------------------------------------------------------------------------

-- The parent of a sub_reseller is the reseller; the parent of an agent is a sub_reseller
-- (so an agent has no children). An org's type never changes, so its children stay valid.
CREATE FUNCTION "org_check_parent"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  parent_type "org_type";
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.type IS DISTINCT FROM OLD.type THEN
    RAISE EXCEPTION 'org: type cannot change' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.type = 'reseller' THEN
    RETURN NEW;
  END IF;
  SELECT type INTO parent_type FROM "org" WHERE id = NEW.parent_org_id;
  IF NEW.type = 'sub_reseller' AND parent_type IS DISTINCT FROM 'reseller' THEN
    RAISE EXCEPTION 'org: the parent of a sub_reseller must be the reseller'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.type = 'agent' AND parent_type IS DISTINCT FROM 'sub_reseller' THEN
    RAISE EXCEPTION 'org: the parent of an agent must be a sub_reseller'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "org_check_parent"
  BEFORE INSERT OR UPDATE OF parent_org_id, type ON "org"
  FOR EACH ROW EXECUTE FUNCTION "org_check_parent"();

-- ledger_entry.org_id is a copy of its account's org_id, for row-level security.
CREATE FUNCTION "ledger_entry_check_org"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.org_id IS DISTINCT FROM
      (SELECT org_id FROM "ledger_account" WHERE id = NEW.ledger_account_id) THEN
    RAISE EXCEPTION 'ledger_entry: org_id must equal the ledger account''s org_id'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "ledger_entry_check_org"
  BEFORE INSERT ON "ledger_entry"
  FOR EACH ROW EXECUTE FUNCTION "ledger_entry_check_org"();

-- The entries of one ledger transaction add up to 0, with at least 2 entries.
-- Checked at commit, so the transaction and its entries can be inserted in any order.
CREATE FUNCTION "ledger_transaction_check_balance"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  tx uuid;
  total numeric;
  entries integer;
BEGIN
  IF TG_TABLE_NAME = 'ledger_entry' THEN
    tx := NEW.ledger_transaction_id;
  ELSE
    tx := NEW.id;
  END IF;
  SELECT coalesce(sum(amount), 0), count(*) INTO total, entries
    FROM "ledger_entry" WHERE ledger_transaction_id = tx;
  IF entries < 2 OR total <> 0 THEN
    RAISE EXCEPTION 'ledger_transaction %: entries must add up to 0 (sum %, % entries)',
      tx, total, entries USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "ledger_transaction_check_balance"
  AFTER INSERT ON "ledger_transaction"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "ledger_transaction_check_balance"();

CREATE CONSTRAINT TRIGGER "ledger_entry_check_balance"
  AFTER INSERT ON "ledger_entry"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "ledger_transaction_check_balance"();

-- ---------------------------------------------------------------------------
-- Hand-written: protected tables (Development Reference, section 3.4)
-- ---------------------------------------------------------------------------

-- Rejects the operation outright.
CREATE FUNCTION "reject_change"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is protected: % is not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$;

-- Only the listed columns may differ between the old and the new row.
CREATE FUNCTION "assert_only_changed"(old_row jsonb, new_row jsonb, allowed text[], tbl text)
RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF (new_row - allowed) IS DISTINCT FROM (old_row - allowed) THEN
    RAISE EXCEPTION '% is protected: only % may change', tbl, array_to_string(allowed, ', ')
      USING ERRCODE = 'restrict_violation';
  END IF;
END;
$$;

-- A column that starts empty can be filled once, never changed after.
CREATE FUNCTION "assert_fill_once"(old_value text, new_value text, tbl text, col text)
RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF old_value IS NOT NULL AND new_value IS DISTINCT FROM old_value THEN
    RAISE EXCEPTION '%: % can be filled once and never changed', tbl, col
      USING ERRCODE = 'restrict_violation';
  END IF;
END;
$$;

-- A status may stay the same or make one of the listed moves ('from>to').
CREATE FUNCTION "assert_status_move"(old_status text, new_status text, moves text[], tbl text)
RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF new_status IS DISTINCT FROM old_status
      AND NOT (old_status || '>' || new_status) = ANY (moves) THEN
    RAISE EXCEPTION '%: status cannot move from % to %', tbl, old_status, new_status
      USING ERRCODE = 'restrict_violation';
  END IF;
END;
$$;

-- Fully append-only: no UPDATE, DELETE or TRUNCATE.
CREATE TRIGGER "audit_event_append_only" BEFORE UPDATE OR DELETE ON "audit_event"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
CREATE TRIGGER "audit_event_no_truncate" BEFORE TRUNCATE ON "audit_event"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();
CREATE TRIGGER "ledger_transaction_append_only" BEFORE UPDATE OR DELETE ON "ledger_transaction"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
CREATE TRIGGER "ledger_transaction_no_truncate" BEFORE TRUNCATE ON "ledger_transaction"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();
CREATE TRIGGER "ledger_entry_append_only" BEFORE UPDATE OR DELETE ON "ledger_entry"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
CREATE TRIGGER "ledger_entry_no_truncate" BEFORE TRUNCATE ON "ledger_entry"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();
CREATE TRIGGER "usage_event_append_only" BEFORE UPDATE OR DELETE ON "usage_event"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
CREATE TRIGGER "usage_event_no_truncate" BEFORE TRUNCATE ON "usage_event"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();
CREATE TRIGGER "top_up_append_only" BEFORE UPDATE OR DELETE ON "top_up"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
CREATE TRIGGER "top_up_no_truncate" BEFORE TRUNCATE ON "top_up"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();
CREATE TRIGGER "yesim_account_request_event_append_only"
  BEFORE UPDATE OR DELETE ON "yesim_account_request_event"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
CREATE TRIGGER "yesim_account_request_event_no_truncate"
  BEFORE TRUNCATE ON "yesim_account_request_event"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();

-- Never deleted or truncated; UPDATE limited to named columns (functions below).
CREATE TRIGGER "sale_no_delete" BEFORE DELETE ON "sale"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
CREATE TRIGGER "sale_no_truncate" BEFORE TRUNCATE ON "sale"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();
CREATE TRIGGER "esim_assignment_no_delete" BEFORE DELETE ON "esim_assignment"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
CREATE TRIGGER "esim_assignment_no_truncate" BEFORE TRUNCATE ON "esim_assignment"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();
CREATE TRIGGER "cdr_file_no_delete" BEFORE DELETE ON "cdr_file"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
CREATE TRIGGER "cdr_file_no_truncate" BEFORE TRUNCATE ON "cdr_file"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();
CREATE TRIGGER "cdr_record_no_delete" BEFORE DELETE ON "cdr_record"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
CREATE TRIGGER "cdr_record_no_truncate" BEFORE TRUNCATE ON "cdr_record"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();
CREATE TRIGGER "yesim_zone_no_delete" BEFORE DELETE ON "yesim_zone"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
CREATE TRIGGER "yesim_zone_no_truncate" BEFORE TRUNCATE ON "yesim_zone"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();
CREATE TRIGGER "yesim_template_no_delete" BEFORE DELETE ON "yesim_template"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
CREATE TRIGGER "yesim_template_no_truncate" BEFORE TRUNCATE ON "yesim_template"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();

-- sale: status pending -> done or failed only; esim_id filled once.
CREATE FUNCTION "sale_limit_update"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM "assert_only_changed"(to_jsonb(OLD), to_jsonb(NEW),
    ARRAY['status', 'esim_id'], TG_TABLE_NAME);
  PERFORM "assert_status_move"(OLD.status::text, NEW.status::text,
    ARRAY['pending>done', 'pending>failed'], TG_TABLE_NAME);
  PERFORM "assert_fill_once"(OLD.esim_id::text, NEW.esim_id::text, TG_TABLE_NAME, 'esim_id');
  RETURN NEW;
END;
$$;

CREATE TRIGGER "sale_limit_update" BEFORE UPDATE ON "sale"
  FOR EACH ROW EXECUTE FUNCTION "sale_limit_update"();

-- esim_assignment: only valid_to, filled once (closing an open row).
CREATE FUNCTION "esim_assignment_limit_update"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM "assert_only_changed"(to_jsonb(OLD), to_jsonb(NEW), ARRAY['valid_to'], TG_TABLE_NAME);
  PERFORM "assert_fill_once"(OLD.valid_to::text, NEW.valid_to::text, TG_TABLE_NAME, 'valid_to');
  RETURN NEW;
END;
$$;

CREATE TRIGGER "esim_assignment_limit_update" BEFORE UPDATE ON "esim_assignment"
  FOR EACH ROW EXECUTE FUNCTION "esim_assignment_limit_update"();

-- cdr_file: status, row_count and error, set after parsing. A failed file can be re-parsed;
-- a parsed file is final.
CREATE FUNCTION "cdr_file_limit_update"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'parsed' THEN
    RAISE EXCEPTION 'cdr_file: a parsed file cannot change' USING ERRCODE = 'restrict_violation';
  END IF;
  PERFORM "assert_only_changed"(to_jsonb(OLD), to_jsonb(NEW),
    ARRAY['status', 'row_count', 'error'], TG_TABLE_NAME);
  PERFORM "assert_status_move"(OLD.status::text, NEW.status::text,
    ARRAY['downloaded>parsed', 'downloaded>failed', 'failed>parsed'], TG_TABLE_NAME);
  RETURN NEW;
END;
$$;

CREATE TRIGGER "cdr_file_limit_update" BEFORE UPDATE ON "cdr_file"
  FOR EACH ROW EXECUTE FUNCTION "cdr_file_limit_update"();

-- cdr_record: status moves forward only (ignored is final); esim_id, network_id,
-- flag_reason and ignore_reason filled once.
CREATE FUNCTION "cdr_record_limit_update"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM "assert_only_changed"(to_jsonb(OLD), to_jsonb(NEW),
    ARRAY['status', 'esim_id', 'network_id', 'flag_reason', 'ignore_reason'], TG_TABLE_NAME);
  PERFORM "assert_status_move"(OLD.status::text, NEW.status::text,
    ARRAY['pending>charged', 'pending>unmatched', 'pending>flagged',
          'unmatched>charged', 'unmatched>flagged', 'unmatched>ignored',
          'flagged>charged', 'flagged>ignored'], TG_TABLE_NAME);
  PERFORM "assert_fill_once"(OLD.esim_id::text, NEW.esim_id::text, TG_TABLE_NAME, 'esim_id');
  PERFORM "assert_fill_once"(OLD.network_id::text, NEW.network_id::text, TG_TABLE_NAME,
    'network_id');
  PERFORM "assert_fill_once"(OLD.flag_reason::text, NEW.flag_reason::text, TG_TABLE_NAME,
    'flag_reason');
  PERFORM "assert_fill_once"(OLD.ignore_reason, NEW.ignore_reason, TG_TABLE_NAME,
    'ignore_reason');
  RETURN NEW;
END;
$$;

CREATE TRIGGER "cdr_record_limit_update" BEFORE UPDATE ON "cdr_record"
  FOR EACH ROW EXECUTE FUNCTION "cdr_record_limit_update"();

-- yesim_zone, yesim_template: Yesim objects are never changed, except their status.
CREATE FUNCTION "status_only_update"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM "assert_only_changed"(to_jsonb(OLD), to_jsonb(NEW), ARRAY['status'], TG_TABLE_NAME);
  RETURN NEW;
END;
$$;

CREATE TRIGGER "yesim_zone_limit_update" BEFORE UPDATE ON "yesim_zone"
  FOR EACH ROW EXECUTE FUNCTION "status_only_update"();
CREATE TRIGGER "yesim_template_limit_update" BEFORE UPDATE ON "yesim_template"
  FOR EACH ROW EXECUTE FUNCTION "status_only_update"();

-- yesim_top_up: used by daily reconciliation; never deleted; edits are audited by the app.
-- UPDATE is allowed so typos in hand-entered amounts can be fixed.
CREATE TRIGGER "yesim_top_up_no_delete" BEFORE DELETE ON "yesim_top_up"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
CREATE TRIGGER "yesim_top_up_no_truncate" BEFORE TRUNCATE ON "yesim_top_up"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();
