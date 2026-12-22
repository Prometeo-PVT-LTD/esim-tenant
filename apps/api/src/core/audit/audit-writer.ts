import { Injectable } from "@nestjs/common";
import type { Prisma } from "../../generated/prisma/client.js";
import { PrismaService } from "../database/prisma.service.js";
import { type AuditRow, computeAuditHash } from "./audit-hash.js";

/**
 * What a caller records. There is deliberately no field for request bodies, headers, keys
 * or other secrets: an audit row says who did what to which resource, never with what data.
 */
export interface AuditEventInput {
  /** The org the action belongs to; null for system or platform actions. */
  readonly orgId: string | null;
  readonly actorUserId?: string | null;
  readonly platformUserId?: string | null;
  readonly breakGlassSessionId?: string | null;
  /** e.g. "internal.limits.update" */
  readonly action: string;
  readonly resourceType: string;
  readonly resourceId: string;
  readonly decision: "allow" | "deny";
  /** A short code or sentence, e.g. "wrong_key". Never secret values or personal data. */
  readonly reason?: string | null;
  readonly requestId?: string | null;
}

/** The stored row, with its place in the chain. */
export interface AppendedAuditRow extends AuditRow {
  readonly prev_hash: string | null;
  readonly hash: string;
}

/**
 * Key of the transaction-level advisory lock that makes audit rows be written one at a
 * time, so the hash chain never forks. ("audit_ev" in ASCII.)
 */
export const AUDIT_CHAIN_LOCK_KEY = 0x61756469745f6576n;

/** Appends rows to the hash-chained audit_event table. */
@Injectable()
export class AuditWriter {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Appends one row inside the caller's transaction, so the row is saved together with
   * the change it records, or not at all. Holds the chain lock until that transaction ends.
   */
  async append(tx: Prisma.TransactionClient, event: AuditEventInput): Promise<AppendedAuditRow> {
    // $executeRaw: the lock function returns no value, which $queryRaw cannot read.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${AUDIT_CHAIN_LOCK_KEY})`;

    const [last] = await tx.$queryRaw<{ hash: string; created_at: Date }[]>`
      SELECT hash, created_at FROM audit_event ORDER BY created_at DESC, id DESC LIMIT 1`;

    // A new id, and a time at least 1 ms after the previous row's, so ordering by
    // created_at always gives the order the rows were written in.
    const [next] = await tx.$queryRaw<{ id: string; created_at: Date }[]>`
      SELECT uuidv7()::text AS id,
             GREATEST(
               date_trunc('milliseconds', clock_timestamp()),
               ${last?.created_at ?? null}::timestamptz + interval '1 millisecond'
             ) AS created_at`;
    if (!next) throw new Error("audit: could not read a new id and time");

    const row: AuditRow = {
      id: next.id,
      org_id: event.orgId,
      actor_user_id: event.actorUserId ?? null,
      platform_user_id: event.platformUserId ?? null,
      break_glass_session_id: event.breakGlassSessionId ?? null,
      action: event.action,
      resource_type: event.resourceType,
      resource_id: event.resourceId,
      decision: event.decision,
      reason: event.reason ?? null,
      request_id: event.requestId ?? null,
      created_at: next.created_at,
    };
    const prevHash = last?.hash ?? null;
    const hash = computeAuditHash(prevHash, row);

    await tx.auditEvent.create({
      data: {
        id: row.id,
        orgId: row.org_id,
        actorUserId: row.actor_user_id,
        platformUserId: row.platform_user_id,
        breakGlassSessionId: row.break_glass_session_id,
        action: row.action,
        resourceType: row.resource_type,
        resourceId: row.resource_id,
        decision: row.decision,
        reason: row.reason,
        requestId: row.request_id,
        prevHash,
        hash,
        createdAt: row.created_at,
      },
    });
    return { ...row, prev_hash: prevHash, hash };
  }

  /** Appends one row in a transaction of its own, for actions that change nothing else. */
  async appendAlone(event: AuditEventInput): Promise<AppendedAuditRow> {
    return this.prisma.$transaction((tx) => this.append(tx, event));
  }
}
