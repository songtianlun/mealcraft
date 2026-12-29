import { Coffee, Moon, Sparkles, Sun } from 'lucide-react'
import type { MealType } from '../types'

/** Visual identity of each meal slot, shared by the day view, history list and detail sheet. */
export const MEAL_META: Record<
  MealType,
  {
    icon: typeof Coffee
    hint: string
    emptyPrompt: string
    /** Soft icon badge. */
    badge: string
    /** Solid dot / accent bar. */
    dot: string
    /** Light tint for cells and chips. */
    tint: string
    text: string
  }
> = {
  breakfast: {
    icon: Coffee,
    hint: '晨间开启元气',
    emptyPrompt: '记下早餐吃了什么',
    badge: 'bg-amber-100 text-amber-700',
    dot: 'bg-amber-400',
    tint: 'bg-amber-50',
    text: 'text-amber-700',
  },
  lunch: {
    icon: Sun,
    hint: '午间能量补给',
    emptyPrompt: '记下午餐吃了什么',
    badge: 'bg-orange-100 text-orange-700',
    dot: 'bg-orange-400',
    tint: 'bg-orange-50',
    text: 'text-orange-700',
  },
  dinner: {
    icon: Moon,
    hint: '温暖晚间时光',
    emptyPrompt: '记下晚餐吃了什么',
    badge: 'bg-indigo-100 text-indigo-700',
    dot: 'bg-indigo-400',
    tint: 'bg-indigo-50',
    text: 'text-indigo-700',
  },
  snack: {
    icon: Sparkles,
    hint: '下午茶 · 零食 · 夜宵',
    emptyPrompt: '记下零食、水果或下午茶',
    badge: 'bg-pink-100 text-pink-700',
    dot: 'bg-pink-400',
    tint: 'bg-pink-50',
    text: 'text-pink-700',
  },
}

export function defaultMealByHour(): MealType {
  const h = new Date().getHours()
  if (h < 10) return 'breakfast'
  if (h < 15) return 'lunch'
  if (h < 21) return 'dinner'
  return 'snack'
}
