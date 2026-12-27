import { and, count, eq, inArray, like, lt } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import type { Db } from '../db/client';
import { floors, leases, memberships, organizations, users } from '../db/schema';
import { AppError } from '../http/errors';
import { ensureHome } from '../world/homes';

export const GUEST_TTL_HOURS = 24;
const MAX_GUESTS = 300;
// .invalid can never be a real address, so a guest can't collide with someone who signs in properly
const GUEST_DOMAIN = '@guest.kynetra.invalid';

/** Removes guests past their day, along with any company they founded and the floor it took. */
export async function removeExpiredGuests(db: Db, now = new Date()) {
  const cutoff = new Date(now.getTime() - GUEST_TTL_HOURS * 3_600_000);
  const expired = await db
    .select({ id: users.id })
    .from(users)
    .where(and(like(users.email, `%${GUEST_DOMAIN}`), lt(users.createdAt, cutoff)));
  if (!expired.length) return 0;
  const ids = expired.map(u => u.id);
  await db.transaction(async tx => {
    const owned = await tx
      .select({ orgId: memberships.orgId })
      .from(memberships)
      .where(and(inArray(memberships.userId, ids), eq(memberships.role, 'owner')));
    const orgIds = owned.map(o => o.orgId);
    if (orgIds.length) {
      const taken = await tx.select({ id: leases.floorId }).from(leases).where(inArray(leases.orgId, orgIds));
      // the floor row holds the unique (building, level) slot, so it has to go for the floor to be free again
      if (taken.length)
        await tx.delete(floors).where(
          inArray(
            floors.id,
            taken.map(f => f.id),
          ),
        );
      await tx.delete(organizations).where(inArray(organizations.id, orgIds));
    }
    await tx.delete(users).where(inArray(users.id, ids));
  });
  return ids.length;
}

/** A throwaway account on the demo company's floor, for a public demo where nobody has an account. */
export async function createGuest(db: Db) {
  await removeExpiredGuests(db);
  const [{ n }] = await db
    .select({ n: count() })
    .from(users)
    .where(like(users.email, `%${GUEST_DOMAIN}`));
  if (n >= MAX_GUESTS) throw new AppError(503, 'demo_full', 'The demo office is full today. Please try again later.');
  const [org] = await db.select().from(organizations).where(eq(organizations.slug, 'northgate'));
  if (!org) throw new AppError(503, 'demo_missing', "The demo office isn't set up on this server.");
  const name = `Guest ${1000 + (randomBytes(2).readUInt16BE() % 9000)}`;
  return db.transaction(async tx => {
    const [user] = await tx
      .insert(users)
      .values({ email: `${randomBytes(12).toString('hex')}${GUEST_DOMAIN}`, name })
      .returning();
    await tx.insert(memberships).values({ orgId: org.id, userId: user.id, role: 'guest', title: 'Visitor' });
    await ensureHome(tx as unknown as Db, user.id, name);
    return user;
  });
}
