import { Prisma } from "@prisma/client";
import { prisma } from "../db/prisma";

export async function logAudit(
  params: {
    userId?: string;
    action: string;
    entityType: string;
    entityId?: string;
    details?: Prisma.InputJsonValue;
    ipAddress?: string;
  },
  tx?: Prisma.TransactionClient
) {
  const client = tx ?? prisma;
  await client.auditLog.create({
    data: {
      userId: params.userId,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      details: params.details,
      ipAddress: params.ipAddress,
    },
  });
}
