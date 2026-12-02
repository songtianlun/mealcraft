import { useEffect, useState } from 'react'
import { Check, Copy, Download, Image as ImageIcon, Mail, Send, Share2, X } from 'lucide-react'
import { api } from '../api/client'
import type { MealPlan } from '../types'
import { renderPlanPosterBlob, type PosterTheme } from '../utils/planPoster'

export type ShareMode = 'image' | 'email'

interface SharePlanModalProps {
  plan: MealPlan
  spaceName?: string
  initialMode?: ShareMode
  onClose: () => void
}

export function SharePlanModal({
  plan,
  spaceName,
  initialMode = 'image',
  onClose,
}: SharePlanModalProps) {
  const [mode, setMode] = useState<ShareMode>(initialMode)
  const [theme, setTheme] = useState<PosterTheme>('warm')
  const [includeGroceries, setIncludeGroceries] = useState(true)
  const [includeSeasonings, setIncludeSeasonings] = useState(true)
  const [blob, setBlob] = useState<Blob | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string>('')
  const [rendering, setRendering] = useState(true)
  const [copied, setCopied] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  // Email sharing state
  const [mailEnabled, setMailEnabled] = useState<boolean | null>(null)
  const [emailInput, setEmailInput] = useState('')
  const [emailNote, setEmailNote] = useState('')
  const [sendingEmail, setSendingEmail] = useState(false)

  useEffect(() => {
    let active = true
    api
      .mailStatus()
      .then((res) => {
        if (active) setMailEnabled(Boolean(res.enabled))
      })
      .catch(() => {
        if (active) setMailEnabled(false)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (mode !== 'image') return
    let cancelled = false
    let objectUrl = ''
    setRendering(true)
    setError('')
    renderPlanPosterBlob(plan, {
      spaceName,
      includeGroceries,
      includeSeasonings,
      theme,
    })
      .then((res) => {
        if (cancelled) return
        objectUrl = URL.createObjectURL(res.blob)
        setBlob(res.blob)
        setPreviewUrl(objectUrl)
      })
      .catch((err) => {
        if (cancelled) return
        setError(err instanceof Error ? err.message : '生成图片失败')
      })
      .finally(() => {
        if (!cancelled) setRendering(false)
      })

    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [mode, plan, spaceName, includeGroceries, includeSeasonings, theme])

  function flashNotice(msg: string) {
    setNotice(msg)
    setTimeout(() => setNotice(''), 3200)
  }

  function handleDownload() {
    if (!previewUrl) return
    const safeTitle = (plan.title || 'mealcraft-plan').replace(/[\\/:*?"<>|]/g, '_')
    const a = document.createElement('a')
    a.href = previewUrl
    a.download = `${safeTitle}.png`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    flashNotice('PNG 图片已开始下载')
  }

  async function handleCopyImage() {
    if (!blob) return
    setError('')
    try {
      if (
        typeof navigator !== 'undefined' &&
        navigator.clipboard &&
        typeof ClipboardItem !== 'undefined'
      ) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
        setCopied(true)
        flashNotice('已拷贝 PNG 图片到剪贴板，可直接粘贴到微信或备忘录')
        setTimeout(() => setCopied(false), 2200)
      } else {
        setError('当前浏览器不支持直接拷贝图片，请点击「下载 PNG」或长按预览图保存')
      }
    } catch {
      setError('剪贴板写入被浏览器拦截，请点击「下载 PNG」或长按预览图保存')
    }
  }

  async function handleNativeShare() {
    if (!blob) return
    const safeTitle = (plan.title || 'mealcraft-plan').replace(/[\\/:*?"<>|]/g, '_')
    const file = new File([blob], `${safeTitle}.png`, { type: 'image/png' })
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          title: plan.title,
          files: [file],
        })
      } catch {
        // User canceled share sheet
      }
    }
  }

  async function handleSendEmail(e: React.FormEvent) {
    e.preventDefault()
    if (!emailInput.trim()) {
      setError('请输入收件人邮箱地址')
      return
    }
    setError('')
    setNotice('')
    setSendingEmail(true)
    try {
      const res = await api.sharePlanEmail(plan.id, {
        email: emailInput.trim(),
        note: emailNote.trim(),
        include_groceries: includeGroceries,
        include_seasonings: includeSeasonings,
      })
      setEmailInput('')
      setEmailNote('')
      flashNotice(
        res.sent_count > 1
          ? `菜谱邮件已发送至 ${res.sent_count} 个邮箱`
          : `菜谱邮件已发送至 ${res.recipients[0] || '目标邮箱'}`
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : '发送邮件失败')
    } finally {
      setSendingEmail(false)
    }
  }

  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  const groceries = plan.groceries || []
  const visibleGroceryCount = groceries.filter(
    (g) => includeGroceries && (includeSeasonings || g.kind === 'ingredient')
  ).length

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-stone-900/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-stone-200 w-full sm:max-w-2xl max-h-[93dvh] sm:max-h-[90vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 pt-3 sm:pt-4 pb-3 border-b border-stone-100 shrink-0">
          <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto mb-2.5 sm:hidden" />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
                {mode === 'email' ? (
                  <Mail className="w-4 h-4" />
                ) : (
                  <ImageIcon className="w-4 h-4" />
                )}
              </div>
              <div>
                <h2 className="text-base font-bold text-stone-900 leading-tight">共享菜谱</h2>
                <p className="text-[11px] text-stone-500">
                  {mode === 'email'
                    ? '直接发送精美排版菜谱与采买清单到指定邮箱'
                    : '高清 PNG 海报，适合直接发给家人或保存到相册'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Mode Tabs */}
          <div className="mt-3 grid grid-cols-2 p-1 rounded-xl bg-stone-100">
            <button
              type="button"
              onClick={() => {
                setMode('image')
                setError('')
              }}
              className={`py-1.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                mode === 'image'
                  ? 'bg-white text-stone-900 shadow-2xs'
                  : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              PNG 分享图
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('email')
                setError('')
              }}
              className={`py-1.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                mode === 'email'
                  ? 'bg-white text-stone-900 shadow-2xs'
                  : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              <Mail className="w-3.5 h-3.5" />
              发送到邮箱
            </button>
          </div>

          {/* Options Bar */}
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            {mode === 'image' ? (
              <div className="inline-flex items-center gap-1 p-0.5 rounded-xl bg-stone-100">
                {(
                  [
                    { id: 'warm', label: '暖米手账' },
                    { id: 'minimal', label: '极简白纸' },
                    { id: 'dark', label: '暖夜深色' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTheme(t.id)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium transition cursor-pointer ${
                      theme === t.id
                        ? 'bg-white text-stone-900 shadow-2xs'
                        : 'text-stone-500 hover:text-stone-800'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            ) : (
              <span className="text-xs text-stone-500">选择邮件附带内容</span>
            )}

            <div className="flex items-center gap-3 text-xs text-stone-600">
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeGroceries}
                  onChange={(e) => setIncludeGroceries(e.target.checked)}
                  className="accent-amber-600 w-3.5 h-3.5 rounded"
                />
                含采买清单
              </label>
              {includeGroceries && (
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeSeasonings}
                    onChange={(e) => setIncludeSeasonings(e.target.checked)}
                    className="accent-amber-600 w-3.5 h-3.5 rounded"
                  />
                  含调料
                </label>
              )}
            </div>
          </div>
        </div>

        {/* Body */}
        {mode === 'image' ? (
          <>
            <div className="flex-1 overflow-y-auto bg-stone-100/80 p-3 sm:p-5 flex flex-col items-center">
              {notice && (
                <div className="w-full mb-3 px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 text-center">
                  {notice}
                </div>
              )}
              {error && (
                <div className="w-full mb-3 px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 text-center">
                  {error}
                </div>
              )}

              {rendering || !previewUrl ? (
                <div className="py-16 text-sm text-stone-400">正在生成高清菜谱海报...</div>
              ) : (
                <img
                  src={previewUrl}
                  alt={`${plan.title} 菜谱共享图`}
                  className="w-full max-w-[540px] rounded-2xl shadow-lg border border-stone-200/80 select-auto"
                />
              )}
            </div>

            <div className="px-4 sm:px-5 pt-3 pb-[calc(0.85rem+env(safe-area-inset-bottom))] sm:py-3.5 border-t border-stone-100 bg-white shrink-0 flex items-center gap-2">
              <button
                type="button"
                disabled={!blob || rendering}
                onClick={() => void handleCopyImage()}
                className="flex-1 h-11 sm:h-10 px-4 rounded-xl text-sm font-semibold bg-amber-600 hover:bg-amber-700 active:scale-[0.98] text-white shadow-xs disabled:opacity-40 inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copied ? '已拷贝图片' : '拷贝图片'}
              </button>

              <button
                type="button"
                disabled={!blob || rendering}
                onClick={handleDownload}
                className="flex-1 h-11 sm:h-10 px-4 rounded-xl text-sm font-semibold bg-stone-900 hover:bg-stone-800 active:scale-[0.98] text-white disabled:opacity-40 inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <Download className="w-4 h-4" />
                下载 PNG
              </button>

              {canNativeShare && (
                <button
                  type="button"
                  disabled={!blob || rendering}
                  onClick={() => void handleNativeShare()}
                  title="系统分享"
                  className="sm:hidden h-11 w-11 rounded-xl bg-stone-100 text-stone-700 active:bg-stone-200 disabled:opacity-40 inline-flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Share2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </>
        ) : (
          <form onSubmit={handleSendEmail} className="flex-1 flex flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {notice && (
                <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
                  {notice}
                </div>
              )}
              {error && (
                <div className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
                  {error}
                </div>
              )}

              {mailEnabled === false && (
                <div className="px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-xs sm:text-sm text-amber-900 leading-relaxed">
                  管理员尚未配置或启用 SMTP 邮件服务。请先前往「系统管理 → 邮件服务（SMTP）配置」填写发信信息后再使用邮件分享。
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-stone-700 mb-1">
                  收件人邮箱 *
                </label>
                <input
                  type="text"
                  required
                  disabled={mailEnabled === false || sendingEmail}
                  placeholder="输入邮箱地址，多个邮箱用逗号分隔（最多 10 个）"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-stone-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500 disabled:bg-stone-100 disabled:text-stone-400"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-stone-700 mb-1">
                  附言（可选）
                </label>
                <textarea
                  rows={2}
                  disabled={mailEnabled === false || sendingEmail}
                  placeholder="例如：这周的菜单和采买清单发你啦，周末一起去买菜~"
                  value={emailNote}
                  onChange={(e) => setEmailNote(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500 disabled:bg-stone-100 disabled:text-stone-400"
                />
              </div>

              <div className="rounded-xl border border-stone-200/80 bg-stone-50/70 p-3.5 space-y-1.5 text-xs text-stone-600">
                <div className="font-semibold text-stone-800">邮件内容预览摘要</div>
                <div>
                  菜谱名称：<span className="text-stone-900 font-medium">{plan.title}</span>
                  {spaceName ? `（${spaceName}）` : ''}
                </div>
                <div>
                  包含排菜：{plan.slots.length} 顿 · {plan.items.length} 道菜
                  {includeGroceries ? ` · 采买清单 ${visibleGroceryCount} 项` : ' · 不含采买清单'}
                </div>
                <div className="text-stone-400">
                  邮件内附完整排菜明细、采买统计表及在线查看直达链接。
                </div>
              </div>
            </div>

            <div className="px-5 pt-3 pb-[calc(0.85rem+env(safe-area-inset-bottom))] sm:py-3.5 border-t border-stone-100 bg-white shrink-0 grid grid-cols-3 sm:flex sm:justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="h-11 sm:h-10 px-4 rounded-xl text-sm font-medium text-stone-600 bg-stone-100 sm:bg-transparent hover:bg-stone-200 sm:hover:bg-stone-100 cursor-pointer"
              >
                关闭
              </button>
              <button
                type="submit"
                disabled={mailEnabled === false || sendingEmail}
                className="col-span-2 h-11 sm:h-10 px-6 rounded-xl text-sm font-semibold bg-amber-600 hover:bg-amber-700 text-white shadow-xs disabled:opacity-45 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                {sendingEmail ? '正在发送...' : '发送菜谱邮件'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
