// src/server/escalation.ts
import { and, eq, inArray, lt } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  complaints,
  complaintStatusHistory,
  escalationRecords,
  escalationRules,
  notifications,
  officers,
  users,
} from '../db/schema.ts';

export async function runEscalationSweep(actorUserId?: number): Promise<{
  checked: number;
  escalatedCount: number;
}> {
  const now = new Date();
  const activeStatuses = ['submitted', 'under_review', 'assigned', 'in_progress', 'reopened'];

  const overdueRows = await db
    .select()
    .from(complaints)
    .where(and(inArray(complaints.status, activeStatuses), lt(complaints.slaDeadlineAt, now)));

  const rules = await db.select().from(escalationRules);
  const ruleByPriority = new Map(rules.map((r) => [r.priority, r]));
  const adminUsers = await db.select({ id: users.id }).from(users).where(eq(users.role, 'admin'));

  let escalatedCount = 0;

  for (const c of overdueRows) {
    // Check if an active escalation already exists for this complaint
    const existing = await db
      .select({ id: escalationRecords.id })
      .from(escalationRecords)
      .where(and(eq(escalationRecords.complaintId, c.id), eq(escalationRecords.status, 'active')))
      .limit(1);

    if (!c.isOverdue || existing.length === 0) {
      await db
        .update(complaints)
        .set({
          isOverdue: true,
          status: c.status === 'escalated' ? c.status : 'escalated',
          updatedAt: now,
        })
        .where(eq(complaints.id, c.id));
    }

    if (existing.length > 0) continue;

    const rule = ruleByPriority.get(c.priority);
    const reason = `Complaint exceeded configured ${rule?.slaHours ?? 72}-hour SLA deadline for ${c.priority} priority.`;

    await db.insert(escalationRecords).values({
      complaintId: c.id,
      ruleId: rule?.id ?? null,
      fromOfficerId: c.assignedOfficerId,
      toDepartmentId: c.assignedDepartmentId,
      reason,
      escalationLevel: 1,
      status: 'active',
      escalatedAt: now,
    });

    await db.insert(complaintStatusHistory).values({
      complaintId: c.id,
      previousStatus: c.status,
      newStatus: 'escalated',
      previousDepartmentId: c.assignedDepartmentId,
      newDepartmentId: c.assignedDepartmentId,
      changedByUserId: actorUserId ?? null,
      note: reason,
    });

    // Notify senior officers in department and admins
    if (c.assignedDepartmentId) {
      const seniorOfficers = await db
        .select({ userId: officers.userId })
        .from(officers)
        .where(eq(officers.departmentId, c.assignedDepartmentId));

      for (const so of seniorOfficers) {
        await db.insert(notifications).values({
          userId: so.userId,
          complaintId: c.id,
          title: `Overdue complaint escalated: ${c.referenceNumber}`,
          message: reason,
          notificationType: 'escalation',
        });
      }
    }

    for (const adm of adminUsers) {
      await db.insert(notifications).values({
        userId: adm.id,
        complaintId: c.id,
        title: `SLA Breach: ${c.referenceNumber}`,
        message: reason,
        notificationType: 'escalation',
      });
    }

    await db.insert(auditLogs).values({
      actorUserId: actorUserId ?? null,
      actorRole: actorUserId ? 'admin' : 'system',
      action: 'COMPLAINT_ESCALATED',
      entityType: 'complaint',
      entityId: c.referenceNumber,
      details: { reason, previousStatus: c.status },
    });

    escalatedCount++;
  }

  return { checked: overdueRows.length, escalatedCount };
}
