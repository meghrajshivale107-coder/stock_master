import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { LayoutDashboard, Package, ShoppingCart, Sparkles, Megaphone, Store, Download, Trash2, Pencil, Plus, Search, X, Copy, Send, Wallet, Truck, Mic, LogOut, LockKeyhole, Cloud } from 'lucide-react'
import { isSupabaseConfigured, supabase } from './supabase'
import type { User } from '@supabase/supabase-js'
import { useLocation, useNavigate } from 'react-router-dom'
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts'

type P = { id: string; name: string; cat: string; buy: number; sell: number; stock: number; unit: string; low: number; exp?: string }
type Item = { pid: string; name: string; qty: number; sell: number; buy: number }
type S = { id: string; date: string; items: Item[]; status: 'completed' | 'cancelled' }
type U = { id: string; name: string; amount: number; paid: number; date: string; due: string; note: string }
type Buy = { id: string; date: string; pid: string; name: string; qty: number; cost: number; sup: string }
type DB = { products: P[]; sales: S[]; pn: number; sn: number; udhaar: U[]; un: number; buys: Buy[]; bn: number }
type Rec = { title: string; why: string; action: string }

const backupKey = (uid: string) => `sd_backup_${uid}`
const inr = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(n)
const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const rev = (s: S) => s.items.reduce((a, i) => a + i.sell * i.qty, 0)
const cost = (s: S) => s.items.reduce((a, i) => a + i.buy * i.qty, 0)

const pid = (n: number) => `P-${String(n).padStart(3, '0')}`
function emptyDB(): DB { return { products: [], sales: [], pn: 1, sn: 1001, udhaar: [], un: 1, buys: [], bn: 1 } }
function csv(name: string, rows: (string | number)[][]) {
  const esc = (v: string | number) => { let s = String(v); if (/^[=+\-@]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"` }
  const blob = new Blob([rows.map((r) => r.map(esc).join(',')).join('\n')], { type: 'text/csv' })
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); URL.revokeObjectURL(a.href)
}

/* ---------- rule-based advisor ---------- */
function localAdvice(db: DB): Rec[] {
  const done = db.sales.filter((s) => s.status === 'completed')
  const sold: Record<string, { q: number; g: number }> = {}
  done.forEach((s) => s.items.forEach((i) => { const x = (sold[i.pid] ||= { q: 0, g: 0 }); x.q += i.qty; x.g += (i.sell - i.buy) * i.qty }))
  const out: Rec[] = []
  const low = db.products.filter((p) => p.stock <= p.low)
  if (low.length) out.push({ title: `Restock ${low.length} product(s)`, why: `${low.map((p) => `${p.name} (${p.stock} ${p.unit}, limit ${p.low})`).join('; ')} are at or below their low-stock limit.`, action: 'Place a supplier order for these items before you run out and lose sales.' })
  const exp = db.products.filter((p) => { const n = daysTo(p.exp); return n !== null && n <= 7 && p.stock > 0 })
  if (exp.length) out.push({ title: 'Items expiring soon', why: `${exp.map((p) => `${p.name} (${(daysTo(p.exp) ?? 0) < 0 ? 'expired' : daysTo(p.exp) + ' days left'}, ${p.stock} ${p.unit})`).join('; ')}.`, action: 'Sell these first, keep them at the front, or return them to the supplier if possible. Remove expired items from shelves.' })
  const top = Object.entries(sold).sort((a, b) => b[1].g - a[1].g)[0]
  const tp = top && db.products.find((p) => p.id === top[0])
  if (tp) out.push({ title: `${tp.name} earns the most gross profit`, why: `It has generated ${inr(top[1].g)} gross profit from ${top[1].q} ${tp.unit} sold in recorded sales.`, action: 'Keep it well stocked and place it at eye level near the counter.' })
  if (done.length >= 5) {
    const slow = db.products.filter((p) => p.stock > p.low && !sold[p.id])
    if (slow.length) out.push({ title: 'Slow-moving stock', why: `${slow.map((p) => p.name).join(', ')} had no sales in your ${done.length} recorded sales but still hold stock.`, action: 'Avoid reordering. Consider a small offer you approve to clear it and reduce waste.' })
  }
  const promo = db.products.filter((p) => p.sell > 0 && p.stock > p.low * 2).sort((a, b) => (b.sell - b.buy) / b.sell - (a.sell - a.buy) / a.sell)[0]
  if (promo) out.push({ title: `Promotion opportunity: ${promo.name}`, why: `Healthy stock (${promo.stock} ${promo.unit}) and a ${(((promo.sell - promo.buy) / promo.sell) * 100).toFixed(0)}% margin leave room for an offer.`, action: 'Open Marketing and create a WhatsApp message. You choose the discount.' })
  const dairy = db.products.filter((p) => p.cat === 'Dairy' && p.stock > p.low * 2)
  if (dairy.length) out.push({ title: 'Reduce perishable waste', why: `${dairy.map((p) => p.name).join(', ')} is perishable and stock is well above the limit.`, action: 'Order smaller batches more often and check expiry dates.' })
  if (!out.length) out.push({ title: 'Not enough data yet', why: 'Add products and record some sales to unlock recommendations.', action: 'Record a few sales on the Record Sale page.' })
  return out.slice(0, 5)
}

/* ---------- app ---------- */
const NAV = [['dash', 'Dashboard', LayoutDashboard], ['inv', 'Inventory', Package], ['sale', 'Record Sale', ShoppingCart], ['ai', 'AI Advisor', Sparkles], ['mkt', 'Marketing', Megaphone], ['udh', 'Udhaar Khata', Wallet], ['buy', 'Purchases', Truck]] as const
type Tab = (typeof NAV)[number][0]

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const [db, setDb] = useState<DB>(emptyDB)
  const [loadedFor, setLoadedFor] = useState('')
  const [cloudLoaded, setCloudLoaded] = useState(false)
  const [cloudError, setCloudError] = useState('')
  const [recovery, setRecovery] = useState(false)
  const dbReady = !!user && loadedFor === user.id
  // true when the on-screen data is built on top of a real cloud copy
  const fromCloud = useRef(false)
  const nav = useNavigate()
  const tab = (useLocation().pathname.slice(1) || 'dash') as Tab
  const setTab = (k: Tab) => nav('/' + k)
  const [toast, setToast] = useState('')
  const [q, setQ] = useState('')
  const [hint, setHint] = useState(() => localStorage.getItem('sd_seen') !== '1')

  useEffect(() => {
    if (!supabase) { setAuthReady(true); return }
    supabase.auth.getSession().then(({ data }) => { setUser(data.session?.user ?? null); setAuthReady(true) })
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
      setUser(session?.user ?? null)
      if (!session) { setDb(emptyDB()); setLoadedFor(''); setRecovery(false) }
    })
    return () => listener.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!user || !supabase) return
    let active = true
    const uid = user.id
    setCloudError('')
    supabase.from('shop_data').select('data').eq('user_id', uid).maybeSingle().then(({ data, error }) => {
      if (!active) return
      let backup: { db: DB; fromCloud: boolean } | null = null
      try { backup = JSON.parse(localStorage.getItem(backupKey(uid)) || 'null') } catch { /* ignore bad backup */ }
      if (error) { console.error('Cloud load failed:', error.message); setCloudError(error.message) }
      const cloud = data?.data as DB | undefined
      // A backup holds changes that did not reach the cloud. One made without the cloud copy must never replace it.
      const useBackup = backup && (error || !cloud || backup.fromCloud)
      fromCloud.current = !error || !!backup?.fromCloud
      setDb(useBackup ? backup!.db : cloud ?? emptyDB())
      setCloudLoaded(!error)
      setLoadedFor(uid)
    })
    return () => { active = false }
  }, [user?.id])

  useEffect(() => {
    if (!user || !supabase || !dbReady) return
    const uid = user.id
    const keepLocal = () => { try { localStorage.setItem(backupKey(uid), JSON.stringify({ db, fromCloud: fromCloud.current })) } catch { /* storage full or blocked */ } }
    // If loading failed, never overwrite the cloud copy.
    if (!cloudLoaded) { keepLocal(); return }
    const timer = window.setTimeout(async () => {
      const { error } = await supabase!.from('shop_data').upsert({ user_id: uid, data: db, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
      if (error) { console.error('Cloud save failed:', error.message); setCloudError(error.message); keepLocal() }
      else { setCloudError(''); localStorage.removeItem(backupKey(uid)) }
    }, 700)
    return () => window.clearTimeout(timer)
  }, [db, loadedFor, cloudLoaded, user?.id])

  const say = (m: string) => { setToast(m); setTimeout(() => setToast(''), 2500) }
  const gq = q.trim().toLowerCase()
  const hits = gq ? db.products.filter((p) => (p.name + p.cat).toLowerCase().includes(gq)).slice(0, 5) : []

  if (!isSupabaseConfigured) return <SetupRequired />
  if (!authReady) return <FullScreenMessage title="Checking your session…" />
  if (!user) return <AuthScreen />
  if (recovery || tab === ('reset-password' as Tab)) return <ResetPassword onDone={() => { setRecovery(false); nav('/dash') }} />
  if (!dbReady) return <FullScreenMessage title="Loading your secure shop data…" />

  return (
    <div className="min-h-screen md:flex">
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-teal-900 p-4 text-white md:flex">
        <div className="mb-6 flex items-center gap-2 text-lg font-bold"><Logo />Smart Dukaan AI</div>
        {NAV.map(([k, l, Icon]) => (
          <button key={k} onClick={() => setTab(k)} className={`mb-2 flex min-h-[52px] items-center gap-3 rounded-xl px-4 py-3 text-base font-medium ${tab === k ? 'bg-emerald-500 text-white' : 'text-teal-100 hover:bg-teal-800'}`}><Icon size={22} />{l}</button>
        ))}
        <div className="mt-auto text-xs text-teal-200">Your shop data is isolated by your account.</div>
      </aside>
      <div className="min-w-0 flex-1 pb-36 md:pb-0">
        <header className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white/95 p-3 backdrop-blur">
          <div className="flex items-center gap-2 font-bold text-teal-900 md:hidden"><Store size={20} />Smart Dukaan AI</div>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-1 text-xs font-semibold text-emerald-800"><Cloud size={12}/> {cloudError ? 'Saved on this device only' : 'Cloud synced'}</span>
          <div className="relative ml-auto w-full max-w-xs">
            <Search size={14} className="absolute left-3 top-3 text-slate-400" />
            <input aria-label="Global product search" className="inp pl-8" placeholder="Search products…" value={q} onChange={(e) => setQ(e.target.value)} />
            {hits.length > 0 && <div className="absolute mt-1 w-full rounded-xl border bg-white p-1 shadow-lg">{hits.map((p) => <button key={p.id} className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50" onClick={() => { setQ(''); setTab('inv') }}>{p.name} · {p.stock} {p.unit}</button>)}</div>}
          </div>
          <span className="max-w-[160px] truncate text-xs text-slate-500">{user.email}</span>
          <button className="btn2" onClick={() => supabase?.auth.signOut()}><LogOut size={14}/>Logout</button>
        </header>
        <main key={tab} className="fade mx-auto max-w-6xl p-4">
          {hint && <div className="card mb-4 flex items-start gap-3 border-emerald-200 bg-emerald-50 text-sm"><div className="flex-1"><b>Welcome!</b> 1) Add products in Inventory. 2) Record sales. 3) Watch the Dashboard update. 4) Get tips in AI Advisor.</div><button aria-label="Dismiss" onClick={() => { localStorage.setItem('sd_seen', '1'); setHint(false) }}><X size={16}/></button></div>}
          {(tab === 'dash' || !NAV.some((n) => n[0] === tab)) && <Dash db={db}/>}
          {tab === 'inv' && <Inv db={db} setDb={setDb} say={say}/>}
          {tab === 'sale' && <Sale db={db} setDb={setDb} say={say}/>}
          {tab === 'ai' && <Advisor db={db}/>}
          {tab === 'mkt' && <Market db={db} say={say}/>}
          {tab === 'udh' && <Udhaar db={db} setDb={setDb} say={say}/>}
          {tab === 'buy' && <Purchases db={db} setDb={setDb} say={say}/>}
        </main>
      </div>
      <nav className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-4 border-t border-slate-200 bg-white md:hidden">{NAV.map(([k, l, Icon]) => <button key={k} onClick={() => setTab(k)} className={`flex min-h-[60px] min-w-0 flex-col items-center justify-center gap-1 text-xs font-medium ${tab === k ? 'bg-emerald-100 text-teal-900' : 'text-slate-600'}`}><Icon size={24}/>{l.split(' ')[0]}</button>)}</nav>
      {toast && <div role="status" className="fixed bottom-36 left-1/2 z-30 -translate-x-1/2 rounded-xl bg-slate-900 px-4 py-2 text-sm text-white shadow-lg md:bottom-6">{toast}</div>}
    </div>
  )
}

function FullScreenMessage({ title }: { title: string }) {
  return <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6"><div className="card text-center"><div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-4 border-teal-700 border-t-transparent"/><p className="text-sm text-slate-600">{title}</p></div></div>
}

function SetupRequired() {
  return <div className="flex min-h-screen items-center justify-center bg-slate-50 p-5"><div className="card w-full max-w-xl space-y-3"><div className="flex items-center gap-2 text-xl font-bold text-teal-900"><Cloud/>Connect Supabase</div><p className="text-sm text-slate-600">Authentication and cloud storage are now enabled in the code. Add your Supabase project URL and anon key to a local <code>.env</code> file and Vercel environment variables to continue.</p><pre className="overflow-x-auto rounded-xl bg-slate-900 p-4 text-xs text-emerald-200">VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co{`\n`}VITE_SUPABASE_ANON_KEY=YOUR_ANON_KEY</pre><a className="btn inline-flex" href="https://supabase.com/dashboard" target="_blank" rel="noreferrer">Open Supabase Dashboard</a></div></div>
}

function AuthScreen() {
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot'>('login')
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [shop, setShop] = useState('')
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('')
  const [error, setError] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('error_description') ?? '')
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError(''); setMessage('')
    try {
      if (!supabase) throw new Error('Supabase is not configured.')
      if (mode === 'forgot') {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/reset-password` })
        if (error) throw error
        setMessage('If this email is registered, a password reset link has been sent. Check your inbox and spam folder.')
      } else if (mode === 'signup') {
        if (!shop.trim()) throw new Error('Enter your shop name.')
        const { data, error } = await supabase.auth.signUp({ email: email.trim(), password, options: { data: { shop_name: shop.trim() } } })
        if (error) throw error
        setMessage(data.session ? 'Account created. You can now use your shop dashboard.' : 'Account created. Check your email to confirm the account, then log in.')
        if (data.session) setMessage('Account created successfully. Loading your dashboard…')
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
        if (error) throw error
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Authentication failed.') }
    finally { setBusy(false) }
  }
  return <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-teal-950 via-teal-900 to-emerald-800 p-4"><div className="grid w-full max-w-4xl overflow-hidden rounded-3xl bg-white shadow-2xl md:grid-cols-2"><div className="hidden flex-col justify-between bg-teal-900 p-10 text-white md:flex"><div><div className="mb-8 flex items-center gap-3 text-2xl font-bold"><Logo/>Smart Dukaan AI</div><h1 className="text-3xl font-bold leading-tight">Run your shop smarter.</h1><p className="mt-3 text-teal-100">Manage inventory, sales, credit and business insights from one secure workspace.</p></div><p className="text-xs text-teal-200">Secure account-based cloud storage</p></div><div className="p-7 sm:p-10"><div className="mb-6 flex items-center gap-2 font-bold text-teal-900 md:hidden"><Logo/>Smart Dukaan AI</div><h2 className="text-2xl font-bold text-slate-900">{mode === 'login' ? 'Welcome back' : mode === 'signup' ? 'Create your shop account' : 'Reset your password'}</h2><p className="mt-1 text-sm text-slate-500">{mode === 'login' ? 'Sign in to continue to your dashboard.' : mode === 'signup' ? 'Register with your shop details.' : 'Enter your email and we will send you a reset link.'}</p><form onSubmit={submit} className="mt-6 space-y-4">{mode === 'signup' && <div><label className="lbl">Shop name</label><input className="inp" required value={shop} onChange={e => setShop(e.target.value)} placeholder="e.g. Shree Ganesh Kirana"/></div>}<div><label className="lbl">Email address</label><input className="inp" type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com"/></div>{mode !== 'forgot' && <div><label className="lbl">Password</label><input className="inp" type="password" minLength={mode === 'signup' ? 6 : undefined} required value={password} onChange={e => setPassword(e.target.value)} placeholder={mode === 'signup' ? 'At least 6 characters' : 'Your password'}/></div>}{mode === 'login' && <div className="text-right"><button type="button" className="text-sm font-semibold text-teal-800 underline" onClick={() => { setMode('forgot'); setError(''); setMessage('') }}>Forgot password?</button></div>}{error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}{message && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p>}<button className="btn w-full justify-center py-3" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Login securely' : mode === 'signup' ? 'Create account' : 'Send reset link'}</button></form><p className="mt-5 text-center text-sm text-slate-600">{mode === 'login' ? 'New to Smart Dukaan AI?' : 'Already registered?'} <button className="font-semibold text-teal-800 underline" onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setError(''); setMessage('') }}>{mode === 'login' ? 'Create account' : 'Login'}</button></p><div className="mt-6 flex items-center gap-2 text-xs text-slate-400"><LockKeyhole size={14}/>Password handled by Supabase Auth.</div></div></div></div>
}

function ResetPassword({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState(''), [confirmPwd, setConfirmPwd] = useState('')
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (password.length < 6) return setError('Password must be at least 6 characters.')
    if (password !== confirmPwd) return setError('Passwords do not match.')
    setBusy(true); setError('')
    const { error } = await supabase!.auth.updateUser({ password })
    setBusy(false)
    if (error) return setError(error.message)
    alert('Password updated.')
    onDone()
  }
  return <div className="flex min-h-screen items-center justify-center bg-teal-900 p-4"><form onSubmit={submit} className="card w-full max-w-sm space-y-4"><h2 className="text-xl font-bold text-slate-900">Set a new password</h2><div><label className="lbl" htmlFor="np">New password</label><input id="np" className="inp" type="password" minLength={6} required value={password} onChange={e => setPassword(e.target.value)} /></div><div><label className="lbl" htmlFor="cp">Confirm password</label><input id="cp" className="inp" type="password" minLength={6} required value={confirmPwd} onChange={e => setConfirmPwd(e.target.value)} /></div>{error && <p role="alert" className="text-sm text-red-700">{error}</p>}<button className="btn w-full justify-center" disabled={busy}>{busy ? 'Please wait…' : 'Update password'}</button></form></div>
}

const Stat = ({ l, v, sub }: { l: string; v: string | number; sub?: string }) => (
  <div className="card"><div className="text-xs text-slate-500">{l}</div><div className="text-2xl font-bold text-teal-900">{v}</div>{sub && <div className="text-xs text-slate-400">{sub}</div>}</div>
)

function Dash({ db }: { db: DB }) {
  const done = db.sales.filter((s) => s.status === 'completed')
  const R = done.reduce((a, s) => a + rev(s), 0), C = done.reduce((a, s) => a + cost(s), 0)
  const low = db.products.filter((p) => p.stock <= p.low)
  const exps = db.products.filter((p) => { const n = daysTo(p.exp); return n !== null && n <= 7 })
  const chart = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() - (6 - i)); const k = dayKey(d)
    return { day: d.toLocaleDateString('en-IN', { weekday: 'short' }), revenue: done.filter((s) => dayKey(new Date(s.date)) === k).reduce((a, s) => a + rev(s), 0) }
  })
  const best = useMemo(() => {
    const m: Record<string, { name: string; q: number }> = {}
    done.forEach((s) => s.items.forEach((i) => { (m[i.pid] ||= { name: i.name, q: 0 }).q += i.qty }))
    return Object.values(m).sort((a, b) => b.q - a.q).slice(0, 5)
  }, [db])
  const recent = [...done].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5)
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat l="Total sales revenue" v={inr(R)} /><Stat l="Estimated gross profit" v={inr(R - C)} sub="Before shop expenses" />
        <Stat l="Completed transactions" v={done.length} /><Stat l="Low-stock products" v={low.length} /><Stat l="Udhaar pending" v={inr(db.udhaar.reduce((a, u) => a + (u.amount - u.paid), 0))} sub="Money to collect" />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="card lg:col-span-2"><h2 className="mb-2 font-semibold">Revenue – last 7 days</h2>
          <div className="h-64"><ResponsiveContainer><BarChart data={chart}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="day" /><YAxis width={50} /><Tooltip formatter={(v: number) => inr(v)} /><Bar dataKey="revenue" fill="#0f766e" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div></div>
        <div className="card"><h2 className="mb-2 font-semibold">Best sellers</h2>
          {best.length ? best.map((b) => <div key={b.name} className="flex justify-between border-b py-1 text-sm last:border-0"><span>{b.name}</span><b>{b.q}</b></div>) : <p className="text-sm text-slate-500">No sales yet.</p>}</div>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="card lg:col-span-2"><h2 className="mb-2 font-semibold">Recent transactions</h2>
          {recent.length ? <div className="overflow-x-auto"><table className="rtable w-full"><tbody>{recent.map((s) => <tr key={s.id} className="border-t"><td>{s.id}</td><td>{new Date(s.date).toLocaleDateString('en-IN')}</td><td>{s.items.map((i) => `${i.name} ×${i.qty}`).join(', ')}</td><td className="text-right font-medium">{inr(rev(s))}</td></tr>)}</tbody></table></div> : <p className="text-sm text-slate-500">No transactions yet. Record your first sale!</p>}</div>
        <div className="card"><h2 className="mb-2 font-semibold">Inventory alerts</h2>
          {low.length ? low.map((p) => <div key={p.id} className="flex justify-between py-1 text-sm"><span>{p.name}</span><Badge p={p} /></div>) : <p className="text-sm text-slate-500">All stock levels are healthy.</p>}{exps.map((p) => <div key={'e' + p.id} className="flex justify-between py-1 text-sm"><span>{p.name}</span><ExpBadge p={p} /></div>)}</div>
      </div>
      <div className="card"><h2 className="mb-2 font-semibold">Business insights <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-normal">Rule-based</span></h2>
        <ul className="list-disc space-y-1 pl-5 text-sm">{localAdvice(db).slice(0, 3).map((r) => <li key={r.title}><b>{r.title}.</b> {r.why}</li>)}</ul></div>
    </div>
  )
}

const Badge = ({ p }: { p: P }) => p.stock === 0 ? <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">Out of stock</span> : p.stock <= p.low ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Low stock</span> : <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700">In stock</span>

const blank = { name: '', cat: 'Staples', buy: '', sell: '', stock: '', unit: 'kg', low: '', exp: '' }
function Inv({ db, setDb, say }: { db: DB; setDb: (f: (d: DB) => DB) => void; say: (m: string) => void }) {
  const [f, setF] = useState(blank), [edit, setEdit] = useState<string | null>(null), [open, setOpen] = useState(false)
  const [err, setErr] = useState(''), [q, setQ] = useState(''), [cat, setCat] = useState('All'), [sort, setSort] = useState('name')
  const cats = ['All', ...Array.from(new Set(db.products.map((p) => p.cat)))]
  const rows = db.products.filter((p) => (cat === 'All' || p.cat === cat) && p.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : sort === 'stock' ? a.stock - b.stock : a.sell - b.sell)
  const save = () => {
    const n = { buy: +f.buy, sell: +f.sell, stock: +f.stock, low: +f.low }
    if (!f.name.trim() || !f.cat.trim() || !f.unit.trim()) return setErr('Name, category and unit are required.')
    if ([f.buy, f.sell, f.stock, f.low].some((v) => v === '' || isNaN(+v) || +v < 0)) return setErr('Prices, stock and threshold must be numbers of 0 or more.')
    if (n.sell < n.buy) return setErr('Selling price is lower than purchase price. Please check.')
    const base = { name: f.name.trim(), cat: f.cat.trim(), unit: f.unit.trim(), exp: f.exp || undefined, ...n }
    setDb((d) => edit ? { ...d, products: d.products.map((p) => p.id === edit ? { ...p, ...base } : p) } : { ...d, products: [...d.products, { id: pid(d.pn), ...base }], pn: d.pn + 1 })
    say(edit ? 'Product updated' : 'Product added'); setOpen(false); setEdit(null); setF(blank); setErr('')
  }
  const del = (p: P) => { if (confirm(`Delete ${p.name}? Past sales stay in history.`)) { setDb((d) => ({ ...d, products: d.products.filter((x) => x.id !== p.id) })); say('Product deleted') } }
  const fld = (k: keyof typeof blank, l: string, t = 'text') => <div><label className="lbl" htmlFor={k}>{l}</label><input id={k} type={t} min={0} className="inp" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></div>
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <input aria-label="Search inventory" className="inp max-w-xs" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Category filter" className="inp w-auto" value={cat} onChange={(e) => setCat(e.target.value)}>{cats.map((c) => <option key={c}>{c}</option>)}</select>
        <select aria-label="Sort" className="inp w-auto" value={sort} onChange={(e) => setSort(e.target.value)}><option value="name">Sort: Name</option><option value="stock">Sort: Stock</option><option value="sell">Sort: Price</option></select>
        <button className="btn2 ml-auto" onClick={() => csv('inventory.csv', [['ID', 'Name', 'Category', 'Purchase', 'Selling', 'Stock', 'Unit', 'Low threshold'], ...db.products.map((p) => [p.id, p.name, p.cat, p.buy, p.sell, p.stock, p.unit, p.low])])}><Download size={14} />CSV</button>
        <button className="btn" onClick={() => { setF(blank); setEdit(null); setErr(''); setOpen(true) }}><Plus size={14} />Add product</button>
      </div>
      {open && (
        <div className="card space-y-3"><h2 className="font-semibold">{edit ? 'Edit product' : 'New product'}</h2>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{fld('name', 'Product name')}{fld('cat', 'Category')}{fld('buy', 'Purchase price (₹)', 'number')}{fld('sell', 'Selling price (₹)', 'number')}{fld('stock', 'Available stock', 'number')}{fld('unit', 'Unit')}{fld('low', 'Low-stock threshold', 'number')}{fld('exp', 'Expiry date (optional)', 'date')}</div>
          {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
          <div className="flex gap-2"><button className="btn" onClick={save}>Save</button><button className="btn2" onClick={() => setOpen(false)}>Cancel</button></div></div>
      )}
      <div className="card overflow-x-auto p-0">
        <table className="rtable w-full md:min-w-[720px]"><thead className="bg-slate-50"><tr><th>Product</th><th>Category</th><th>Buy</th><th>Sell</th><th>Margin</th><th>Stock</th><th>Status</th><th /></tr></thead>
          <tbody>{rows.map((p) => <tr key={p.id} className="border-t"><td data-label="Product" className="font-medium">{p.name}</td><td data-label="Category">{p.cat}</td><td data-label="Buy">{inr(p.buy)}</td><td data-label="Sell">{inr(p.sell)}</td><td data-label="Margin">{inr(p.sell - p.buy)}/{p.unit} ({p.sell ? (((p.sell - p.buy) / p.sell) * 100).toFixed(0) : 0}%)</td><td data-label="Stock">{p.stock} {p.unit}</td><td data-label="Status"><Badge p={p} /> <ExpBadge p={p} /></td>
            <td className="whitespace-nowrap text-right"><button aria-label={`Edit ${p.name}`} className="p-1 text-slate-600" onClick={() => { setF({ name: p.name, cat: p.cat, buy: String(p.buy), sell: String(p.sell), stock: String(p.stock), unit: p.unit, low: String(p.low), exp: p.exp || '' }); setEdit(p.id); setErr(''); setOpen(true) }}><Pencil size={16} /></button><button aria-label={`Delete ${p.name}`} className="p-1 text-red-600" onClick={() => del(p)}><Trash2 size={16} /></button></td></tr>)}</tbody></table>
        {!rows.length && <p className="p-6 text-center text-sm text-slate-500">No products found. Add your first product.</p>}
      </div>
    </div>
  )
}

function Sale({ db, setDb, say }: { db: DB; setDb: (f: (d: DB) => DB) => void; say: (m: string) => void }) {
  const [sel, setSel] = useState(''), [qty, setQty] = useState('1'), [cart, setCart] = useState<{ pid: string; qty: number }[]>([]), [err, setErr] = useState('')
  const [from, setFrom] = useState(''), [to, setTo] = useState(''), [q, setQ] = useState('')
  const [cmd, setCmd] = useState(''), [hearing, setHearing] = useState(false), [vlang, setVlang] = useState('en-IN')
  const cartRef = useRef(cart); cartRef.current = cart
  const quick = (raw: string) => {
    const NUM: Record<string, number> = { one: 1, ek: 1, two: 2, don: 2, do: 2, three: 3, teen: 3, tin: 3, four: 4, char: 4, chaar: 4, five: 5, pach: 5, paach: 5, paanch: 5, panch: 5, six: 6, saha: 6, chhe: 6, seven: 7, saat: 7, eight: 8, aath: 8, nine: 9, nau: 9, ten: 10, dahaa: 10, das: 10 }
    const STOP = ['kg', 'pkt', 'packet', 'packets', 'of', 'chi', 'cha', 'che', 'ke', 'l', 'litre', 'unit', 'units']
    const TRIG = ['done', 'vikle', 'vikla', 'vikli', 'bike', 'bika', 'sold', 'bechle', 'bechla', 'becha', 'डन', 'विकले', 'विकलं', 'विकली', 'बिके', 'बिका', 'बिक']
    const DEV: Record<string, string> = { 'एक': 'one', 'दोन': 'two', 'दो': 'two', 'तीन': 'three', 'चार': 'four', 'पाच': 'five', 'पांच': 'five', 'पाँच': 'five', 'सहा': 'six', 'छह': 'six', 'छे': 'six', 'सात': 'seven', 'आठ': 'eight', 'नऊ': 'nine', 'नौ': 'nine', 'दहा': 'ten', 'दस': 'ten', 'अमूल': 'amul', 'अमुल': 'amul', 'साखर': 'sugar', 'चीनी': 'sugar', 'शुगर': 'sugar', 'तांदूळ': 'rice', 'चावल': 'rice', 'राईस': 'rice', 'तेल': 'oil', 'मीठ': 'salt', 'नमक': 'salt', 'सॉल्ट': 'salt', 'आटा': 'atta', 'पीठ': 'atta', 'दाल': 'dal', 'डाळ': 'dal', 'तूर': 'toor', 'चहा': 'tea', 'चाय': 'tea', 'बिस्कीट': 'biscuit', 'बिस्किट': 'biscuit', 'पारले': 'parle', 'मॅगी': 'maggi', 'मैगी': 'maggi', 'दूध': 'milk', 'दुध': 'milk', 'और': 'aur', 'आणि': 'ani' }
    const toks = raw.replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d))).replace(/,/g, ' , ').replace(/[.!?]/g, ' ').toLowerCase().split(/\s+/).filter(Boolean).map((w) => DEV[w] ?? w)
    const auto = toks.length > 1 && TRIG.includes(toks[toks.length - 1])
    if (auto) toks.pop()
    const segs = toks.join(' ').replace(/\b(sale|sell)\b/g, ' ').split(/,|\band\b|\bani\b|\baur\b|\+|&/)
    let next = auto ? [] as { pid: string; qty: number }[] : [...cartRef.current]; const done: string[] = [], bad: string[] = []
    for (const seg of segs) {
      const words = seg.match(/[a-z0-9]+/g) || []
      if (!words.length) continue
      let qn = 1, used = false; const names: string[] = []
      for (const w of words) {
        const n = /^\d+$/.test(w) ? Number(w) : NUM[w]
        if (n !== undefined && !used) { qn = n; used = true } else if (!STOP.includes(w) && n === undefined) names.push(w)
      }
      if (!names.length) { bad.push(`No product name in "${seg.trim()}".`); continue }
      const scored = db.products.map((p) => { const pt = p.name.toLowerCase().match(/[a-z0-9]+/g) || []; return { p, sc: names.filter((t) => pt.some((x) => x.startsWith(t))).length } }).filter((x) => x.sc > 0)
      const top = Math.max(0, ...scored.map((x) => x.sc)), best = scored.filter((x) => x.sc === top)
      if (best.length !== 1) { bad.push(best.length ? `"${names.join(' ')}" matches several products. Be more specific.` : `No product found for "${names.join(' ')}".`); continue }
      const p = best[0].p
      if (!Number.isInteger(qn) || qn <= 0) { bad.push('Quantity must be a whole number above 0.'); continue }
      const have = next.find((c) => c.pid === p.id)?.qty ?? 0
      if (have + qn > p.stock) { bad.push(`Only ${p.stock} ${p.unit} of ${p.name} available.`); continue }
      next = have ? next.map((c) => c.pid === p.id ? { ...c, qty: c.qty + qn } : c) : [...next, { pid: p.id, qty: qn }]
      done.push(`${qn} ${p.name}`)
    }
    if (auto) {
      if (done.length && !bad.length) { if (complete(next)) setCmd('') }
      else setErr((bad.join(' ') || 'Say a product and quantity, like "2 amul done".') + ' Nothing was sold.')
      return
    }
    setCart(next); setErr(bad.join(' '))
    if (done.length) { say(`Added to bill: ${done.join(', ')}`); setCmd('') }
  }
  const listen = () => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!SR) return setErr('Voice is not supported in this browser. Please type instead (Chrome or Edge supports voice).')
    const r = new SR(); r.lang = vlang; r.interimResults = false
    r.onresult = (e: any) => { const t = e.results[0][0].transcript; setCmd(t); quick(t) }
    r.onerror = () => setErr('Could not hear you. Check the microphone permission and try again.')
    r.onend = () => setHearing(false)
    setHearing(true); r.start()
  }
  const prod = db.products.find((p) => p.id === sel)
  const line = (c: { pid: string; qty: number }) => db.products.find((p) => p.id === c.pid)!
  const total = cart.reduce((a, c) => a + line(c).sell * c.qty, 0)
  const add = () => {
    const n = Number(qty)
    if (!prod) return setErr('Select a product.')
    if (!Number.isInteger(n) || n <= 0) return setErr('Quantity must be a whole number above 0.')
    const inCart = cart.find((c) => c.pid === prod.id)?.qty ?? 0
    if (inCart + n > prod.stock) return setErr(`Only ${prod.stock} ${prod.unit} of ${prod.name} available.`)
    setCart((c) => c.some((x) => x.pid === prod.id) ? c.map((x) => x.pid === prod.id ? { ...x, qty: x.qty + n } : x) : [...c, { pid: prod.id, qty: n }]); setErr(''); setQty('1')
  }
  const complete = (c = cart): boolean => {
    if (!c.length) return false
    const price = (id: string) => db.products.find((x) => x.id === id)
    const bad = c.find((x) => { const p = price(x.pid); return !p || p.stock < x.qty })
    if (bad) { setErr('Stock changed. Please rebuild the bill.'); return false }
    const tot = c.reduce((a, x) => a + (price(x.pid)?.sell ?? 0) * x.qty, 0)
    setDb((d) => ({
      ...d, sn: d.sn + 1,
      products: d.products.map((p) => { const x = c.find((y) => y.pid === p.id); return x ? { ...p, stock: p.stock - x.qty } : p }),
      sales: [...d.sales, { id: `S-${d.sn}`, date: new Date().toISOString(), status: 'completed', items: c.map((x) => { const p = d.products.find((y) => y.id === x.pid)!; return { pid: p.id, name: p.name, qty: x.qty, sell: p.sell, buy: p.buy } }) }],
    }))
    if (c === cart) { setCart([]); setSel('') }
    setErr(''); say(`Sale completed: ${c.map((x) => `${x.qty} ${price(x.pid)?.name}`).join(', ')} · ${inr(tot)}`)
    return true
  }
  const cancel = (s: S) => {
    if (!confirm(`Cancel ${s.id}? Stock will be returned.`)) return
    setDb((d) => ({ ...d, sales: d.sales.map((x) => x.id === s.id ? { ...x, status: 'cancelled' } : x), products: d.products.map((p) => { const i = s.items.find((x) => x.pid === p.id); return i ? { ...p, stock: p.stock + i.qty } : p }) })); say('Sale cancelled')
  }
  const hist = [...db.sales].reverse().filter((s) => { const k = dayKey(new Date(s.date)); return (!from || k >= from) && (!to || k <= to) && (s.id + s.items.map((i) => i.name).join(' ')).toLowerCase().includes(q.toLowerCase()) })
  return (
    <div className="space-y-4">
      <div className="card space-y-3"><h2 className="font-semibold">New sale</h2>
        <div className="flex flex-wrap gap-2 rounded-xl bg-emerald-50 p-3"><label className="sr-only" htmlFor="qs">Quick sale</label>
          <input id="qs" className="inp min-w-[200px] flex-1" placeholder='Say: "2 amul done" · "don amul vikle" · "do amul bike"' value={cmd} onChange={(e) => setCmd(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') quick(cmd) }} />
          <select aria-label="Voice language" className="inp w-auto" value={vlang} onChange={(e) => setVlang(e.target.value)}><option value="en-IN">English</option><option value="mr-IN">मराठी</option><option value="hi-IN">हिन्दी</option></select>
          <button className="btn2" onClick={listen} aria-label="Speak a sale"><Mic size={14} />{hearing ? 'Listening…' : 'Speak'}</button>
          <button className="btn" onClick={() => quick(cmd)}><Plus size={14} />Add to bill</button></div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[200px] flex-1"><label className="lbl" htmlFor="sp">Product</label><select id="sp" className="inp" value={sel} onChange={(e) => setSel(e.target.value)}><option value="">Select…</option>{db.products.map((p) => <option key={p.id} value={p.id} disabled={p.stock === 0}>{p.name} ({p.stock} {p.unit}) – {inr(p.sell)}</option>)}</select></div>
          <div className="w-28"><label className="lbl" htmlFor="sq">Quantity</label><input id="sq" type="number" min={1} className="inp" value={qty} onChange={(e) => setQty(e.target.value)} /></div>
          <div className="text-sm text-slate-600">{prod && Number(qty) > 0 ? `${inr(prod.sell)} × ${qty} = ${inr(prod.sell * Number(qty))}` : ''}</div>
          <button className="btn" onClick={add}><Plus size={14} />Add to bill</button>
        </div>
        {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
        {cart.length > 0 && <div className="overflow-x-auto"><table className="rtable w-full"><tbody>{cart.map((c) => <tr key={c.pid} className="border-t"><td>{line(c).name}</td><td>{c.qty} {line(c).unit}</td><td>{inr(line(c).sell * c.qty)}</td><td><button aria-label="Remove" onClick={() => setCart(cart.filter((x) => x !== c))}><X size={14} /></button></td></tr>)}</tbody></table>
          <div className="mt-2 flex items-center justify-between"><b>Total: {inr(total)}</b><button className="btn" onClick={() => complete()}>Complete sale</button></div></div>}
      </div>
      <div className="card"><div className="mb-3 flex flex-wrap items-end gap-2"><h2 className="mr-auto font-semibold">Transaction history</h2>
        <input aria-label="Search transactions" className="inp w-40" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
        <input aria-label="From date" type="date" className="inp w-auto" value={from} onChange={(e) => setFrom(e.target.value)} /><input aria-label="To date" type="date" className="inp w-auto" value={to} onChange={(e) => setTo(e.target.value)} />
        <button className="btn2" onClick={() => csv('transactions.csv', [['ID', 'Date', 'Status', 'Items', 'Revenue', 'Cost'], ...hist.map((s) => [s.id, new Date(s.date).toLocaleString('en-IN'), s.status, s.items.map((i) => `${i.name} x${i.qty}`).join('; '), rev(s), cost(s)])])}><Download size={14} />CSV</button></div>
        <div className="overflow-x-auto"><table className="rtable w-full md:min-w-[640px]"><thead><tr><th>ID</th><th>Date</th><th>Items</th><th>Revenue</th><th>Cost</th><th>Status</th><th /></tr></thead>
          <tbody>{hist.map((s) => <tr key={s.id} className="border-t"><td data-label="ID">{s.id}</td><td data-label="Date">{new Date(s.date).toLocaleDateString('en-IN')}</td><td data-label="Items">{s.items.map((i) => `${i.name} ×${i.qty}`).join(', ')}</td><td data-label="Revenue">{inr(rev(s))}</td><td data-label="Cost">{inr(cost(s))}</td><td data-label="Status" className={s.status === 'cancelled' ? 'text-red-600' : 'text-emerald-700'}>{s.status}</td><td>{s.status === 'completed' && <button className="text-xs text-red-600 underline" onClick={() => cancel(s)}>Cancel</button>}</td></tr>)}</tbody></table>
          {!hist.length && <p className="p-6 text-center text-sm text-slate-500">No transactions match.</p>}</div></div>
    </div>
  )
}

function Advisor({ db }: { db: DB }) {
  const [recs, setRecs] = useState<Rec[]>(() => localAdvice(db)), [src, setSrc] = useState<'rule' | 'ai'>('rule'), [busy, setBusy] = useState(false)
  useEffect(() => { setRecs(localAdvice(db)); setSrc('rule') }, [db])
  const askAI = async () => {
    setBusy(true)
    try {
      const done = db.sales.filter((s) => s.status === 'completed')
      const body = { products: db.products.map(({ name, cat, buy, sell, stock, unit, low }) => ({ name, cat, buy, sell, stock, unit, low })), salesCount: done.length, revenue: done.reduce((a, s) => a + rev(s), 0), grossProfit: done.reduce((a, s) => a + rev(s) - cost(s), 0), sold: done.flatMap((s) => s.items.map((i) => ({ name: i.name, qty: i.qty }))) }
      const r = await fetch('/api/advisor', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const j = await r.json()
      if (!r.ok || !Array.isArray(j.items) || !j.items.length) throw new Error('unavailable')
      setRecs(j.items.map((x: Rec) => ({ title: String(x.title), why: String(x.why), action: String(x.action) }))); setSrc('ai')
    } catch { setRecs(localAdvice(db)); setSrc('rule') }
    setBusy(false)
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-semibold">AI Business Advisor</h2>
        <span className={`rounded-full px-2 py-1 text-xs font-medium ${src === 'ai' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'}`}>{src === 'ai' ? 'Generated by Gemini AI' : 'Rule-based insights (no AI model)'}</span>
        <button className="btn ml-auto" onClick={askAI} disabled={busy}><Sparkles size={14} />{busy ? 'Analysing…' : 'Try Gemini AI'}</button></div>
      <p className="text-sm text-slate-500">If Gemini is not configured, local rules based on your inventory and sales are used. Suggestions are not forecasts.</p>
      {recs.map((r) => <div key={r.title} className="card"><h3 className="font-semibold text-teal-900">{r.title}</h3><p className="mt-1 text-sm"><b>Why:</b> {r.why}</p><p className="mt-1 text-sm"><b>Action:</b> {r.action}</p></div>)}
    </div>
  )
}

const T: Record<string, Record<string, string>> = {
  fresh: { en: '🛒 Fresh stock of {p} has arrived at our shop at ₹{price}/{u}. Visit today!', hi: '🛒 हमारी दुकान पर {p} का ताज़ा स्टॉक आ गया है, ₹{price}/{u}। आज ही आइए!', mr: '🛒 आमच्या दुकानात {p} चा ताजा साठा आला आहे, ₹{price}/{u}. आजच भेट द्या!' },
  discount: { en: '🎉 Special offer! {d}% off on {p}. Now ₹{new}/{u} (was ₹{price}). While stock lasts.', hi: '🎉 खास ऑफर! {p} पर {d}% की छूट। अब ₹{new}/{u} (पहले ₹{price})। स्टॉक रहने तक।', mr: '🎉 खास ऑफर! {p} वर {d}% सूट. आता ₹{new}/{u} (आधी ₹{price}). साठा संपेपर्यंत.' },
  limited: { en: '⏳ Limited stock of {p} left at ₹{price}/{u}. Get yours today!', hi: '⏳ {p} का सीमित स्टॉक बचा है, ₹{price}/{u}। आज ही लें!', mr: '⏳ {p} चा मर्यादित साठा शिल्लक आहे, ₹{price}/{u}. आजच घ्या!' },
}
function Market({ db, say }: { db: DB; say: (m: string) => void }) {
  const [sel, setSel] = useState(''), [type, setType] = useState('fresh'), [lang, setLang] = useState('en'), [disc, setDisc] = useState('10'), [msg, setMsg] = useState(''), [err, setErr] = useState('')
  const gen = () => {
    const p = db.products.find((x) => x.id === sel); const d = Number(disc)
    if (!p) return setErr('Select a product.')
    if (type === 'discount' && (!(d > 0 && d < 100))) return setErr('Enter a discount between 1 and 99 that you approve.')
    setErr('')
    setMsg(T[type][lang].replace('{p}', p.name).replace('{u}', p.unit).replace('{price}', String(p.sell)).replace('{d}', String(d)).replace('{new}', (p.sell * (1 - d / 100)).toFixed(2).replace(/\.00$/, '')))
  }
  const copy = async () => { try { await navigator.clipboard.writeText(msg); say('Copied to clipboard') } catch { say('Copy failed. Select the text and copy manually.') } }
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="card space-y-3"><h2 className="font-semibold">WhatsApp offer generator</h2>
        <div><label className="lbl" htmlFor="mp">Product</label><select id="mp" className="inp" value={sel} onChange={(e) => setSel(e.target.value)}><option value="">Select…</option>{db.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        <div><label className="lbl" htmlFor="mt">Offer type</label><select id="mt" className="inp" value={type} onChange={(e) => setType(e.target.value)}><option value="fresh">Fresh stock arrived</option><option value="discount">Discount (you set %)</option><option value="limited">Limited stock</option></select></div>
        {type === 'discount' && <div><label className="lbl" htmlFor="md">Discount % (your decision)</label><input id="md" type="number" className="inp" value={disc} onChange={(e) => setDisc(e.target.value)} /></div>}
        <div><label className="lbl" htmlFor="ml">Language</label><select id="ml" className="inp" value={lang} onChange={(e) => setLang(e.target.value)}><option value="en">English</option><option value="hi">हिन्दी (Hindi)</option><option value="mr">मराठी (Marathi)</option></select></div>
        {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
        <button className="btn" onClick={gen}><Megaphone size={14} />Generate message</button></div>
      <div className="card"><h2 className="mb-2 font-semibold">Preview</h2>
        {msg ? <><div className="whitespace-pre-wrap rounded-2xl rounded-tl-none bg-emerald-100 p-3 text-sm">{msg}</div>
          <div className="mt-3 flex gap-2"><button className="btn2" onClick={copy}><Copy size={14} />Copy</button><a className="btn" href={`https://wa.me/?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener noreferrer"><Send size={14} />Open WhatsApp</a></div>
          <p className="mt-2 text-xs text-slate-500">Nothing is sent automatically. You choose the contact in WhatsApp.</p></> : <p className="text-sm text-slate-500">Choose a product and generate a message to preview it here.</p>}</div>
    </div>
  )
}

const RT: Record<string, string> = {
  en: '🙏 Namaste {n}, a gentle reminder: ₹{b} is pending at our shop{d}. Please pay when convenient. Thank you!',
  hi: '🙏 नमस्ते {n}, छोटी सी याद दिलाना: हमारी दुकान पर ₹{b} बाकी है{d}। कृपया सुविधा अनुसार चुका दें। धन्यवाद!',
  mr: '🙏 नमस्कार {n}, छोटीशी आठवण: आमच्या दुकानात ₹{b} बाकी आहे{d}. कृपया सोयीनुसार द्यावे. धन्यवाद!',
}
function Udhaar({ db, setDb, say }: { db: DB; setDb: (f: (d: DB) => DB) => void; say: (m: string) => void }) {
  const [f, setF] = useState({ name: '', amount: '', due: '', note: '' }), [err, setErr] = useState('')
  const [payFor, setPayFor] = useState<string | null>(null), [payAmt, setPayAmt] = useState('')
  const [lang, setLang] = useState('mr'), [msg, setMsg] = useState('')
  const today = dayKey(new Date())
  const bal = (u: U) => u.amount - u.paid
  const pending = db.udhaar.filter((u) => bal(u) > 0)
  const overdue = pending.filter((u) => u.due && u.due < today)
  const rows = [...db.udhaar].sort((a, b) => (bal(b) > 0 ? 1 : 0) - (bal(a) > 0 ? 1 : 0))
  const add = () => {
    const n = Number(f.amount)
    if (!f.name.trim()) return setErr('Customer name is required.')
    if (f.amount === '' || isNaN(n) || n <= 0) return setErr('Amount must be more than 0.')
    setDb((d) => ({ ...d, un: d.un + 1, udhaar: [...d.udhaar, { id: `U-${String(d.un).padStart(3, '0')}`, name: f.name.trim(), amount: n, paid: 0, date: today, due: f.due, note: f.note.trim() }] }))
    setF({ name: '', amount: '', due: '', note: '' }); setErr(''); say('Udhaar entry added')
  }
  const pay = (u: U) => {
    const n = Number(payAmt)
    if (payAmt === '' || isNaN(n) || n <= 0 || n > bal(u)) return say(`Enter an amount between 1 and ${bal(u)}`)
    setDb((d) => ({ ...d, udhaar: d.udhaar.map((x) => x.id === u.id ? { ...x, paid: x.paid + n } : x) }))
    setPayFor(null); setPayAmt(''); say(`Payment of ${inr(n)} recorded`)
  }
  const del = (u: U) => { if (confirm(`Delete udhaar entry of ${u.name}?`)) { setDb((d) => ({ ...d, udhaar: d.udhaar.filter((x) => x.id !== u.id) })); say('Entry deleted') } }
  const remind = (u: U) => setMsg(RT[lang].replace('{n}', u.name).replace('{b}', String(bal(u))).replace('{d}', u.due ? ` (${u.due})` : ''))
  const copy = async () => { try { await navigator.clipboard.writeText(msg); say('Copied to clipboard') } catch { say('Copy failed. Select the text and copy manually.') } }
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat l="Total pending" v={inr(pending.reduce((a, u) => a + bal(u), 0))} /><Stat l="Customers with udhaar" v={pending.length} /><Stat l="Overdue" v={overdue.length} sub="Past due date" />
      </div>
      <div className="card space-y-3"><h2 className="font-semibold">New udhaar entry <span className="text-xs font-normal text-slate-500">(use first names only, no phone numbers)</span></h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div><label className="lbl" htmlFor="un">Customer name</label><input id="un" className="inp" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div><label className="lbl" htmlFor="ua">Amount (₹)</label><input id="ua" type="number" min={1} className="inp" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></div>
          <div><label className="lbl" htmlFor="ud">Due date (optional)</label><input id="ud" type="date" className="inp" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} /></div>
          <div><label className="lbl" htmlFor="uo">Note</label><input id="uo" className="inp" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
        </div>
        {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
        <button className="btn" onClick={add}><Plus size={14} />Add entry</button></div>
      <div className="card"><div className="mb-3 flex flex-wrap items-center gap-2"><h2 className="mr-auto font-semibold">Udhaar khata</h2>
        <label className="text-xs text-slate-600" htmlFor="ulang">Reminder language</label>
        <select id="ulang" className="inp w-auto" value={lang} onChange={(e) => setLang(e.target.value)}><option value="mr">मराठी</option><option value="hi">हिन्दी</option><option value="en">English</option></select>
        <button className="btn2" onClick={() => csv('udhaar.csv', [['ID', 'Customer', 'Date', 'Due', 'Amount', 'Paid', 'Balance', 'Note'], ...db.udhaar.map((u) => [u.id, u.name, u.date, u.due, u.amount, u.paid, bal(u), u.note])])}><Download size={14} />CSV</button></div>
        <div className="overflow-x-auto"><table className="rtable w-full md:min-w-[760px]"><thead><tr><th>Customer</th><th>Note</th><th>Due</th><th>Amount</th><th>Paid</th><th>Balance</th><th>Status</th><th /></tr></thead>
          <tbody>{rows.map((u) => <tr key={u.id} className="border-t"><td data-label="Customer" className="font-medium">{u.name}</td><td data-label="Note">{u.note}</td><td data-label="Due">{u.due || '-'}</td><td data-label="Amount">{inr(u.amount)}</td><td data-label="Paid">{inr(u.paid)}</td><td data-label="Balance" className="font-medium">{inr(bal(u))}</td>
            <td data-label="Status">{bal(u) <= 0 ? <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-700">Paid</span> : u.due && u.due < today ? <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-700">Overdue</span> : <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">Pending</span>}</td>
            <td className="whitespace-nowrap text-right">{bal(u) > 0 && (payFor === u.id
              ? <span className="inline-flex gap-1"><input aria-label="Payment amount" type="number" min={1} className="inp w-24 py-1" value={payAmt} onChange={(e) => setPayAmt(e.target.value)} /><button className="btn px-2 py-1" onClick={() => pay(u)}>Save</button><button className="btn2 px-2 py-1" onClick={() => setPayFor(null)}>×</button></span>
              : <><button className="btn2 mr-1 px-2 py-1" onClick={() => { setPayFor(u.id); setPayAmt('') }}>Record payment</button><button className="btn2 mr-1 px-2 py-1" onClick={() => remind(u)}>Remind</button></>)}
              <button aria-label={`Delete ${u.name}`} className="p-1 text-red-600" onClick={() => del(u)}><Trash2 size={16} /></button></td></tr>)}</tbody></table>
          {!rows.length && <p className="p-6 text-center text-sm text-slate-500">No udhaar entries yet. Add the first one above.</p>}</div></div>
      {msg && <div className="card"><h2 className="mb-2 font-semibold">Reminder preview</h2><div className="whitespace-pre-wrap rounded-2xl rounded-tl-none bg-emerald-100 p-3 text-sm">{msg}</div>
        <div className="mt-3 flex gap-2"><button className="btn2" onClick={copy}><Copy size={14} />Copy</button><a className="btn" href={`https://wa.me/?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener noreferrer"><Send size={14} />Open WhatsApp</a></div>
        <p className="mt-2 text-xs text-slate-500">Nothing is sent automatically. You pick the contact in WhatsApp and send it yourself.</p></div>}
    </div>
  )
}

const daysTo = (d?: string) => d ? Math.ceil((new Date(d + 'T00:00:00').getTime() - new Date().setHours(0, 0, 0, 0)) / 864e5) : null
function ExpBadge({ p }: { p: P }) {
  const n = daysTo(p.exp)
  if (n === null || n > 7) return null
  return n < 0 ? <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">Expired</span> : <span className="rounded-full bg-orange-100 px-2 py-0.5 text-xs font-medium text-orange-800">Expires in {n}d</span>
}
const Logo = () => (
  <svg width="36" height="36" viewBox="0 0 32 32" aria-label="Smart Dukaan AI logo" role="img"><rect width="32" height="32" rx="9" fill="#34d399" /><path d="M9 14h14l-1.5 10h-11z" fill="#134e4a" /><path d="M11.5 14a4.5 4.5 0 0 1 9 0" stroke="#134e4a" strokeWidth="2" fill="none" /><path d="M13 19h6M13 21.5h4" stroke="#34d399" strokeWidth="1.4" /></svg>
)
function Purchases({ db, setDb, say }: { db: DB; setDb: (f: (d: DB) => DB) => void; say: (m: string) => void }) {
  const [f, setF] = useState({ pid: '', qty: '', cost: '', sup: '' }), [err, setErr] = useState('')
  const total = db.buys.reduce((a, b) => a + b.qty * b.cost, 0)
  const add = () => {
    const p = db.products.find((x) => x.id === f.pid), q = Number(f.qty), c = Number(f.cost)
    if (!p) return setErr('Select a product.')
    if (!Number.isInteger(q) || q <= 0) return setErr('Quantity must be a whole number above 0.')
    if (f.cost === '' || isNaN(c) || c < 0) return setErr('Unit cost must be 0 or more.')
    setDb((d) => ({ ...d, bn: d.bn + 1, products: d.products.map((x) => x.id === p.id ? { ...x, stock: x.stock + q, buy: c } : x), buys: [...d.buys, { id: `B-${String(d.bn).padStart(3, '0')}`, date: new Date().toISOString(), pid: p.id, name: p.name, qty: q, cost: c, sup: f.sup.trim() }] }))
    setF({ pid: '', qty: '', cost: '', sup: '' }); setErr(''); say(`Stock added: ${q} ${p.unit} of ${p.name}`)
  }
  return (
    <div className="space-y-4">
      <Stat l="Total purchase spend" v={inr(total)} sub="Stock bought. Not a profit figure." />
      <div className="card space-y-3"><h2 className="font-semibold">Add stock (purchase)</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div><label className="lbl" htmlFor="bp">Product</label><select id="bp" className="inp" value={f.pid} onChange={(e) => { const p = db.products.find((x) => x.id === e.target.value); setF({ ...f, pid: e.target.value, cost: p ? String(p.buy) : '' }) }}><option value="">Select…</option>{db.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
          <div><label className="lbl" htmlFor="bq">Quantity</label><input id="bq" type="number" min={1} className="inp" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></div>
          <div><label className="lbl" htmlFor="bc">Unit cost (₹)</label><input id="bc" type="number" min={0} className="inp" value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} /></div>
          <div><label className="lbl" htmlFor="bs">Supplier (optional)</label><input id="bs" className="inp" value={f.sup} onChange={(e) => setF({ ...f, sup: e.target.value })} /></div>
        </div>
        {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
        <div className="flex items-center gap-3"><button className="btn" onClick={add}><Plus size={14} />Add stock</button><span className="text-xs text-slate-500">Stock increases and the product purchase price updates to this unit cost. Old sales keep their original cost.</span></div></div>
      <div className="card"><div className="mb-3 flex items-center"><h2 className="mr-auto font-semibold">Purchase history</h2>
        <button className="btn2" onClick={() => csv('purchases.csv', [['ID', 'Date', 'Product', 'Qty', 'Unit cost', 'Total', 'Supplier'], ...db.buys.map((b) => [b.id, new Date(b.date).toLocaleDateString('en-IN'), b.name, b.qty, b.cost, b.qty * b.cost, b.sup])])}><Download size={14} />CSV</button></div>
        <div className="overflow-x-auto"><table className="rtable w-full md:min-w-[560px]"><thead><tr><th>ID</th><th>Date</th><th>Product</th><th>Qty</th><th>Unit cost</th><th>Total</th><th>Supplier</th></tr></thead>
          <tbody>{[...db.buys].reverse().map((b) => <tr key={b.id} className="border-t"><td data-label="ID">{b.id}</td><td data-label="Date">{new Date(b.date).toLocaleDateString('en-IN')}</td><td data-label="Product">{b.name}</td><td data-label="Qty">{b.qty}</td><td data-label="Unit cost">{inr(b.cost)}</td><td data-label="Total">{inr(b.qty * b.cost)}</td><td data-label="Supplier">{b.sup || '-'}</td></tr>)}</tbody></table>
          {!db.buys.length && <p className="p-6 text-center text-sm text-slate-500">No purchases yet. Add stock above.</p>}</div></div>
    </div>
  )
}
