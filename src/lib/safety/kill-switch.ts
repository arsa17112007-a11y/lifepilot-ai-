// LifePilot AI — Kill Switch
// Emergency stop mechanism for the autonomous agent engine.
// Reads/writes the SystemControl table to halt all agent activity.

import prisma from '@/lib/db';

/** Error thrown when the kill switch is active */
export class KillSwitchError extends Error {
  public readonly reason: string;
  public readonly activatedAt: Date | null;

  constructor(reason: string, activatedAt: Date | null) {
    super(`Kill switch is active: ${reason}`);
    this.name = 'KillSwitchError';
    this.reason = reason;
    this.activatedAt = activatedAt;
  }
}

/**
 * Ensures the global SystemControl record exists.
 * Uses an upsert so the first call creates it and subsequent calls are no-ops.
 */
async function ensureSystemControl() {
  await prisma.systemControl.upsert({
    where: { id: 'global' },
    create: {
      id: 'global',
      agentEnabled: true,
      killSwitchOn: false,
      killSwitchBy: '',
      reason: '',
    },
    update: {},
  });
}

/**
 * Checks whether the kill switch is currently active.
 * @returns `true` if the kill switch is on and agent actions should be blocked.
 */
export async function isKillSwitchActive(): Promise<boolean> {
  await ensureSystemControl();

  const control = await prisma.systemControl.findUnique({
    where: { id: 'global' },
  });

  return control?.killSwitchOn === true;
}

/**
 * Activates the kill switch, immediately halting all agent activity.
 * @param reason - Why the kill switch was activated
 * @param activatedBy - Identifier of who/what activated it (userId, "system", etc.)
 */
export async function activateKillSwitch(
  reason: string,
  activatedBy: string
): Promise<void> {
  await ensureSystemControl();

  await prisma.systemControl.update({
    where: { id: 'global' },
    data: {
      killSwitchOn: true,
      killSwitchAt: new Date(),
      killSwitchBy: activatedBy,
      reason,
      agentEnabled: false,
    },
  });
}

/**
 * Deactivates the kill switch, allowing agent activity to resume.
 */
export async function deactivateKillSwitch(): Promise<void> {
  await ensureSystemControl();

  await prisma.systemControl.update({
    where: { id: 'global' },
    data: {
      killSwitchOn: false,
      killSwitchAt: null,
      killSwitchBy: '',
      reason: '',
      agentEnabled: true,
    },
  });
}

/** Status snapshot of the kill switch */
export interface KillSwitchStatus {
  active: boolean;
  activatedAt?: Date;
  reason?: string;
  activatedBy?: string;
}

/**
 * Returns the current status of the kill switch with metadata.
 */
export async function getKillSwitchStatus(): Promise<KillSwitchStatus> {
  await ensureSystemControl();

  const control = await prisma.systemControl.findUnique({
    where: { id: 'global' },
  });

  if (!control) {
    return { active: false };
  }

  return {
    active: control.killSwitchOn,
    ...(control.killSwitchOn && control.killSwitchAt
      ? { activatedAt: control.killSwitchAt }
      : {}),
    ...(control.killSwitchOn && control.reason
      ? { reason: control.reason }
      : {}),
    ...(control.killSwitchOn && control.killSwitchBy
      ? { activatedBy: control.killSwitchBy }
      : {}),
  };
}

/**
 * Checks if the kill switch is active and throws a `KillSwitchError` if so.
 * Call this before every agent action to ensure immediate halting.
 * @throws {KillSwitchError} if the kill switch is active
 */
export async function checkAndThrow(): Promise<void> {
  await ensureSystemControl();

  const control = await prisma.systemControl.findUnique({
    where: { id: 'global' },
  });

  if (control?.killSwitchOn) {
    throw new KillSwitchError(
      control.reason || 'Kill switch activated',
      control.killSwitchAt
    );
  }
}
