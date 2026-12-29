import { ShoppingBag } from 'lucide-react'
import { isTakeout, type Dish } from '../types'

/** Small marker for takeout dishes. Home-cooked is the default and stays unmarked. */
export function TakeoutTag({ shop, className = '' }: { shop?: string; className?: string }) {
  return (
    <span className={`chip bg-violet-50 text-violet-700 max-w-full ${className}`}>
      <ShoppingBag className="w-3 h-3 shrink-0" />
      <span className="truncate">{shop ? `外卖 · ${shop}` : '外卖'}</span>
    </span>
  )
}

/** <option>s for picking a dish, grouped by source once the library has any takeout. */
export function DishOptions({ dishes, showCategory }: { dishes: Dish[]; showCategory?: boolean }) {
  const home = dishes.filter((d) => !isTakeout(d))
  const takeout = dishes.filter(isTakeout)
  const homeOptions = home.map((d) => (
    <option key={d.id} value={d.id}>
      {showCategory ? `${d.name}（${d.category}）` : d.name}
    </option>
  ))
  if (takeout.length === 0) return <>{homeOptions}</>
  return (
    <>
      {home.length > 0 && <optgroup label="自己做">{homeOptions}</optgroup>}
      <optgroup label="外卖">
        {takeout.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}（外卖{d.shop ? ` · ${d.shop}` : ''}）
          </option>
        ))}
      </optgroup>
    </>
  )
}
