import type { MealLog, SpaceMember } from '../types'

/** A space member as shown in the "who ate" picker. */
export interface DinerMember {
  id: number
  name: string
}

export function toDinerMembers(members: SpaceMember[]): DinerMember[] {
  return members.map((m) => ({ id: m.user_id, name: m.display_name || m.username }))
}

/** True when every current member (and more than one) ate this meal. */
export function isFamilyMeal(dinerIds: number[], members: DinerMember[]): boolean {
  if (members.length < 2) return false
  const set = new Set(dinerIds)
  return members.every((m) => set.has(m.id))
}

/** Whether `userId` ate this log; legacy logs without diners fall back to who recorded it. */
export function logIncludesDiner(log: MealLog, userId: number): boolean {
  if (log.diner_ids && log.diner_ids.length > 0) return log.diner_ids.includes(userId)
  return log.user_id === userId
}

const prefKey = (spaceId: number) => `mealcraft:diners:${spaceId}`

/**
 * The diners to preselect for a new log: whatever this person picked last time in this space
 * ("family" adapts to the current member list), defaulting to just themselves.
 */
export function loadDinerPreference(spaceId: number, members: DinerMember[], meId: number): number[] {
  const memberIds = new Set(members.map((m) => m.id))
  const fallback = memberIds.has(meId) || members.length === 0 ? [meId] : [members[0].id]
  try {
    const raw = localStorage.getItem(prefKey(spaceId))
    if (!raw) return fallback
    if (raw === 'family') return members.length > 0 ? members.map((m) => m.id) : fallback
    const ids = (JSON.parse(raw) as unknown[]).filter(
      (id): id is number => typeof id === 'number' && memberIds.has(id)
    )
    return ids.length > 0 ? ids : fallback
  } catch {
    return fallback
  }
}

export function saveDinerPreference(spaceId: number, dinerIds: number[], members: DinerMember[]) {
  try {
    localStorage.setItem(
      prefKey(spaceId),
      isFamilyMeal(dinerIds, members) ? 'family' : JSON.stringify(dinerIds)
    )
  } catch {
    // Storage unavailable (private mode): the preference just won't stick.
  }
}
