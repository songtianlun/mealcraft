import { MEAL_LABELS, type Dish, type MealLog } from '../types'

/** Dish-name candidates in a free-text title: "西葫芦炒肉、蒜泥茄子" -> two names. */
export function splitDishNames(title: string): string[] {
  const parts = title
    .split(/[、，,；;+＋\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
  return Array.from(new Set(parts))
}

/** Same as splitDishNames, minus the placeholder title given to photo-only logs. */
export function logDishNames(log: MealLog): string[] {
  const placeholders = Object.values(MEAL_LABELS).map((l) => `${l}打卡`)
  return splitDishNames(log.title).filter((n) => !placeholders.includes(n))
}

/**
 * Notes for a log once its title becomes the dish names: whatever was typed in the title that
 * isn't a dish name is kept in front of the existing notes instead of being lost.
 */
export function notesWithLeftovers(log: MealLog, dishNames: string[]): string {
  const left = logDishNames(log).filter((n) => !dishNames.includes(n) && !log.notes.includes(n))
  return [left.join('、'), log.notes].filter(Boolean).join('\n')
}

const norm = (s: string) => s.trim().toLowerCase()

/** The library dish with exactly this name, unless several share it (e.g. from different shops). */
export function exactDish(name: string, dishes: Dish[]): Dish | undefined {
  const hits = dishes.filter((d) => norm(d.name) === norm(name))
  return hits.length === 1 ? hits[0] : undefined
}

/** Library dishes whose name contains, or is contained in, what was typed. Exact matches first. */
export function similarDishes(name: string, dishes: Dish[]): Dish[] {
  const q = norm(name)
  if (q.length < 2) return []
  return dishes
    .filter((d) => {
      const n = norm(d.name)
      return n.includes(q) || (n.length >= 2 && q.includes(n))
    })
    .sort((a, b) => Number(norm(b.name) === q) - Number(norm(a.name) === q))
    .slice(0, 3)
}
