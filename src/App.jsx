import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@supabase/supabase-js'
import { MapContainer, TileLayer, Marker, Circle, useMapEvents } from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY)
const APP_ORIGIN = 'https://attendance-app-fazal21.vercel.app'
const isLocalDev = ['localhost','127.0.0.1'].includes(window.location.hostname)
const DEFAULT_CENTER = [27.705, 68.857]
const markerIcon = new L.Icon({ iconUrl:'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png', iconRetinaUrl:'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png', shadowUrl:'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png', iconSize:[25,41], iconAnchor:[12,41] })
const dayKey = () => new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Karachi',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
const dateLabel = value => value ? new Intl.DateTimeFormat('en-PK',{dateStyle:'medium',timeZone:'Asia/Karachi'}).format(new Date(value+'T12:00:00')) : '—'
const timeLabel = value => value ? new Intl.DateTimeFormat('en-PK',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Karachi'}).format(new Date(value)) : '—'
const friendlyError = error => {
  const message = error?.message || 'Something went wrong. Please try again.'
  if (/invalid login credentials/i.test(message)) return 'Email or password is incorrect. Check both and try again.'
  if (/email not confirmed/i.test(message)) return 'Your email is not verified yet. Check Inbox and Spam, or resend the confirmation email.'
  if (/user already registered|already been registered/i.test(message)) return 'This email already has an account. Switch to Sign in instead.'
  if (/password.*(length|characters|weak)/i.test(message)) return 'Choose a stronger password with at least 8 characters.'
  if (/rate limit|too many requests/i.test(message)) return 'Too many attempts. Wait a little and try again.'
  if (/failed to fetch|network request failed/i.test(message)) return 'Could not connect to the attendance server. Check your internet connection and try again.'
  if (/outside|radius|distance/i.test(message)) return 'You are outside the allowed workplace area. Attendance cannot be marked from this location.'
  if (/already|duplicate|unique/i.test(message)) return 'Your attendance has already been recorded for today.'
  if (/site.*(disabled|not configured)|not configured/i.test(message)) return 'The admin has not configured the workplace location yet.'
  if (/provider.*(not enabled|disabled)/i.test(message)) return 'Google sign-in is not enabled in Supabase yet.'
  return message
}
function MapClick({onPick}) { useMapEvents({click(e){onPick([e.latlng.lat,e.latlng.lng])}}); return null }

export default function App(){
  const [session,setSession]=useState(null), [profile,setProfile]=useState(null), [loading,setLoading]=useState(true)
  const [authMode,setAuthMode]=useState('login'), [email,setEmail]=useState(''), [password,setPassword]=useState(''), [fullName,setFullName]=useState('')
  const [busy,setBusy]=useState(false), [notice,setNotice]=useState(null), [tab,setTab]=useState('overview'), [pendingEmail,setPendingEmail]=useState('')
  const [site,setSite]=useState(null), [today,setToday]=useState(null), [history,setHistory]=useState([])
  const [employees,setEmployees]=useState([]), [records,setRecords]=useState([]), [reportDate,setReportDate]=useState(dayKey())
  const [siteName,setSiteName]=useState('Main Workplace'), [siteLat,setSiteLat]=useState(DEFAULT_CENTER[0]), [siteLng,setSiteLng]=useState(DEFAULT_CENTER[1]), [radius,setRadius]=useState(150), [siteEnabled,setSiteEnabled]=useState(false)
  const [geoBusy,setGeoBusy]=useState(false)
  const isAdminRoute = window.location.pathname.replace(/\/+$/, '') === '/admin'
  const isAdmin = session?.user?.app_metadata?.role === 'admin'
  const blockedRoute = Boolean(session && isAdminRoute && !isAdmin)

  useEffect(()=>{
    if(loading || !session) return
    if(isAdminRoute && !isAdmin){
      setNotice({type:'error',text:'This account does not have administrator access. Use the employee portal instead.'})
      supabase.auth.signOut().then(()=>setSession(null))
    } else if(!isAdminRoute && isAdmin){
      window.location.replace('/admin')
    }
  },[loading,session?.user?.id,isAdmin,isAdminRoute])

  useEffect(()=>{
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''))
    const oauthError = params.get('error_description') || params.get('error')
    if(oauthError){
      setNotice({type:'error',text:oauthError})
      window.history.replaceState(null,'',window.location.pathname + window.location.search)
    }
    let active=true
    supabase.auth.getSession().then(({data,error})=>{
      if(!active)return
      if(error)setNotice({type:'error',text:friendlyError(error)})
      setSession(data.session);setLoading(false)
    }).catch(error=>{
      if(active){setNotice({type:'error',text:friendlyError(error)});setLoading(false)}
    })
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,next)=>{setSession(next);setLoading(false)})
    return ()=>{active=false;subscription.unsubscribe()}
  },[])
  useEffect(()=>{ if(session?.user) loadWorkspace(); else {setProfile(null);setSite(null)} },[session?.user?.id])
  useEffect(()=>{ if(isAdmin) loadAdminData() },[isAdmin,reportDate])

  async function loadWorkspace(){
    setLoading(true)
    try {
      const [{data:p,error:pe},{data:s,error:se}] = await Promise.all([
        supabase.from('profiles').select('id,full_name,email,role,created_at').eq('id',session.user.id).maybeSingle(),
        supabase.from('attendance_sites').select('*').eq('id',true).maybeSingle()
      ])
      if(pe || se) setNotice({type:'error',text:friendlyError(pe || se)})
      setProfile(p || {id:session.user.id,email:session.user.email,full_name:session.user.user_metadata?.full_name || session.user.user_metadata?.name || 'Employee',role:'employee'})
      if(s){setSite(s);setSiteName(s.name || 'Main Workplace');setSiteLat(Number(s.latitude ?? DEFAULT_CENTER[0]));setSiteLng(Number(s.longitude ?? DEFAULT_CENTER[1]));setRadius(Number(s.radius_meters || 150));setSiteEnabled(Boolean(s.enabled))}
      await loadEmployeeData()
    } catch(error){setNotice({type:'error',text:friendlyError(error)})}
    finally{setLoading(false)}
  }
  async function loadEmployeeData(){
    try {
      const [{data:todayRows,error:todayError},{data:historyRows,error:historyError}] = await Promise.all([
        supabase.from('attendance').select('*').eq('user_id',session.user.id).eq('attendance_date',dayKey()).limit(1),
        supabase.from('attendance').select('*').eq('user_id',session.user.id).order('attendance_date',{ascending:false}).limit(12)
      ])
      if(todayError || historyError) setNotice({type:'error',text:friendlyError(todayError || historyError)})
      setToday(todayRows?.[0] || null);setHistory(historyRows || [])
    } catch(error){setNotice({type:'error',text:friendlyError(error)})}
  }
  async function loadAdminData(){
    try {
      const [{data:people,error:peopleError},{data:rows,error:rowsError}] = await Promise.all([
        supabase.from('profiles').select('id,full_name,email,role,created_at').order('created_at',{ascending:false}),
        supabase.from('attendance').select('user_id,attendance_date,checked_in_at,status,distance_meters').eq('attendance_date',reportDate)
      ])
      if(peopleError || rowsError) setNotice({type:'error',text:friendlyError(peopleError || rowsError)})
      setEmployees(people || []);setRecords(rows || [])
    } catch(error){setNotice({type:'error',text:friendlyError(error)})}
  }
  async function signIn(e){
    e.preventDefault();setBusy(true);setNotice(null)
    try {
      const {data,error}=await supabase.auth.signInWithPassword({email:email.trim().toLowerCase(),password})
      if(error){
        if(/not confirmed/i.test(error.message||'')){
          setPendingEmail(email.trim().toLowerCase())
          setNotice({type:'error',text:'Your email is not verified yet. Check Inbox and Spam, or use the resend button below.'})
        } else {
          setPendingEmail('')
          setNotice({type:'error',text:friendlyError(error)})
        }
      } else if(isAdminRoute && data.user?.app_metadata?.role !== 'admin'){
        await supabase.auth.signOut()
        setNotice({type:'error',text:'This account is not an administrator. Please sign in through the Employee portal.'})
      } else if(data.user?.app_metadata?.role === 'admin' && !isAdminRoute){
        window.location.assign('/admin')
      }
    } catch(error){setNotice({type:'error',text:friendlyError(error)})}
    finally{setBusy(false)}
  }
  async function signUp(e){
    e.preventDefault();setBusy(true);setNotice(null);setPendingEmail('')
    try {
      const {data,error}=await supabase.auth.signUp({email:email.trim().toLowerCase(),password,options:{data:{full_name:fullName.trim()},emailRedirectTo:APP_ORIGIN}})
      if(error){setNotice({type:'error',text:friendlyError(error)})}
      else if(data.session){setNotice({type:'success',text:'Your employee account is ready. You are now signed in.'})}
      else {setPendingEmail(email.trim().toLowerCase());setNotice({type:'success',text:'Account request received. Supabase is waiting for email verification before it opens the dashboard. Check Inbox and Spam, then tap the resend button if needed.'})}
    } catch(error){setNotice({type:'error',text:friendlyError(error)})}
    finally{setBusy(false)}
  }
  async function resendConfirmation(){
    if(!pendingEmail)return
    setBusy(true)
    const {error}=await supabase.auth.resend({type:'signup',email:pendingEmail,options:{emailRedirectTo:APP_ORIGIN}})
    setNotice(error?{type:'error',text:friendlyError(error)}:{type:'success',text:'A new confirmation email has been requested. Check Inbox and Spam.'})
    setBusy(false)
  }
  async function googleLogin(){
    setBusy(true);setNotice(null)
    try {
      const {error}=await supabase.auth.signInWithOAuth({
        provider:'google',
        options:{redirectTo:APP_ORIGIN}
      })
      if(error)setNotice({type:'error',text:friendlyError(error)})
    } catch(error){
      setNotice({type:'error',text:friendlyError(error)})
    } finally {
      setBusy(false)
    }
  }
  async function signOut(){await supabase.auth.signOut();setSession(null);setProfile(null)}
  async function markAttendance(){
    setGeoBusy(true);setNotice(null)
    if(!navigator.geolocation){setNotice({type:'error',text:'Location is not available in this browser.'});setGeoBusy(false);return}
    navigator.geolocation.getCurrentPosition(async pos=>{
      const {error}=await supabase.rpc('check_in',{p_latitude:pos.coords.latitude,p_longitude:pos.coords.longitude})
      if(error)setNotice({type:'error',text:friendlyError(error)})
      else {setNotice({type:'success',text:'Attendance marked successfully. Have a productive day!'});await loadEmployeeData()}
      setGeoBusy(false)
    },err=>{setNotice({type:'error',text:err.code===1?'Please allow location access to mark attendance.':'Unable to get your location. Turn on GPS and try again.'});setGeoBusy(false)},{enableHighAccuracy:true,timeout:15000,maximumAge:0})
  }
  async function saveSite(e){
    e.preventDefault();setBusy(true);setNotice(null)
    const {error}=await supabase.from('attendance_sites').update({name:siteName,latitude:Number(siteLat),longitude:Number(siteLng),radius_meters:Number(radius),enabled:siteEnabled,updated_at:new Date().toISOString()}).eq('id',true)
    if(error)setNotice({type:'error',text:friendlyError(error)})
    else {setNotice({type:'success',text:'Workplace location settings saved.'});await loadWorkspace()}
    setBusy(false)
  }
  const stats=useMemo(()=>{
    const present=records.filter(x=>x.status==='present').length,late=records.filter(x=>x.status==='late').length
    const staff=employees.filter(x=>x.id!==session?.user?.id && x.role!=='admin')
    return {present,late,absent:Math.max(0,staff.length-present-late),total:staff.length}
  },[records,employees])
  if(loading || blockedRoute)return <div className="screen-center"><div className="loader"/><p>Loading your workspace…</p></div>
  if(!session)return <main className="auth-layout"><section className="auth-visual"><div className="brand"><div className="brand-icon">O</div><div><b>Orbit<span>Attend</span></b><small>WORKFORCE MANAGEMENT</small></div></div><div className="hero-copy"><span className="eyebrow">SMART WORKPLACE CHECK-IN</span><h1>Attendance that<br/><em>moves with you.</em></h1><p>A simple, secure way to manage your team's time, location and daily attendance.</p><div className="hero-points"><span>✓ Location-aware check-in</span><span>✓ Live attendance overview</span><span>✓ Clear daily reports</span></div></div><div className="visual-footer">Built for teams that value time and trust.</div></section><section className="auth-panel"><div className="auth-card">{isLocalDev&&<div className="notice error local-dev-warning">You are using the local development site. Use the live attendance website: <a href={APP_ORIGIN}>Open OrbitAttend</a></div>}<div className="mobile-brand brand"><div className="brand-icon">O</div><b>Orbit<span>Attend</span></b></div><span className="eyebrow">{isAdminRoute?'ADMINISTRATOR ACCESS':authMode==='login'?'EMPLOYEE ACCESS':'EMPLOYEE REGISTRATION'}</span><h2>{isAdminRoute?'Admin sign in':authMode==='login'?'Employee sign in':'Create employee account'}</h2><p className="muted">{isAdminRoute?'Restricted portal for workplace administrators.':'Sign in to check attendance, or register as an employee.'}</p>
    <button className="google-btn" onClick={googleLogin} disabled={busy}><span className="google-g">G</span> Continue with Google</button><div className="or"><span>or continue with email</span></div>
    <form onSubmit={isAdminRoute||authMode==='login'?signIn:signUp} className="form-stack">{authMode==='signup'&&!isAdminRoute&&<label>Full name<input value={fullName} onChange={e=>setFullName(e.target.value)} placeholder="Your full name" required/></label>}<label>Email address<input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@company.com" required/></label><label>Password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 8 characters" minLength="8" required/></label><button className="primary-btn" disabled={busy}>{busy?'Please wait…':authMode==='login'?'Sign in':'Create account'} <span>→</span></button></form>
    <p className="switch-auth">{!isAdminRoute&&(authMode==='login'?"Don't have an account?":'Already registered?')} {!isAdminRoute&&<button onClick={()=>{setAuthMode(authMode==='login'?'signup':'login');setPendingEmail('');setNotice(null)}}>{authMode==='login'?'Create account':'Sign in'}</button>}</p>{notice&&<div className={'notice '+notice.type}>{notice.text}</div>}{pendingEmail&&<button className="text-btn resend-btn" onClick={resendConfirmation} disabled={busy}>{busy?'Sending…':'Resend confirmation email'}</button>}<div className="portal-links">{isAdminRoute?<a href="/employee">Employee portal →</a>:<a href="/admin">Administrator sign in →</a>}</div><small className="secure-note">Protected by Supabase authentication</small></div></section></main>

  return <div className="app-shell"><aside className="sidebar"><div className="brand side-brand"><div className="brand-icon">O</div><div><b>Orbit<span>Attend</span></b><small>WORKSPACE</small></div></div><div className="workspace-label">WORKSPACE</div><nav>{(isAdmin?[['overview','▦','Overview'],['team','♙','Team members'],['reports','▤','Attendance reports'],['location','⌖','Workplace location']]:[['overview','▦','My attendance'],['history','◷','Attendance history']]).map(([key,ico,label])=><button key={key} className={tab===key?'nav-item active':'nav-item'} onClick={()=>setTab(key)}><span>{ico}</span>{label}</button>)}</nav><div className="sidebar-bottom"><div className="profile-mini"><div className="avatar">{(profile?.full_name||'U').slice(0,1).toUpperCase()}</div><div className="profile-info"><b>{profile?.full_name||'User'}</b><small>{isAdmin?'Administrator':'Employee'}</small></div></div><button className="logout-btn" onClick={signOut}>↪ <span>Sign out</span></button></div></aside>
  <main className="main-area"><header className="topbar"><div><span className="eyebrow">YOUR WORKSPACE</span><h1>{tab==='overview'?(isAdmin?'Overview':'My attendance'):tab==='team'?'Team members':tab==='reports'?'Attendance reports':tab==='location'?'Workplace location':'Attendance history'}</h1></div><div className="topbar-right"><span className="date-chip">◷ {dateLabel(dayKey())}</span><div className="avatar">{(profile?.full_name||'U').slice(0,1).toUpperCase()}</div></div></header>
  {notice&&<div className={'notice global-notice '+notice.type}>{notice.text}<button onClick={()=>setNotice(null)}>×</button></div>}
  {isAdmin&&tab==='overview'&&<><section className="welcome-row"><div><h2>Good day, {profile?.full_name?.split(' ')[0]||'Admin'} 👋</h2><p>Here's what's happening with your team today.</p></div><button className="outline-btn" onClick={()=>{setTab('reports');setReportDate(dayKey())}}>View daily report ↗</button></section><section className="stats-grid"><Stat label="Total employees" value={stats.total} icon="♙" tone="blue"/><Stat label="Present today" value={stats.present} icon="✓" tone="green"/><Stat label="Late arrivals" value={stats.late} icon="◷" tone="amber"/><Stat label="Not checked in" value={stats.absent} icon="—" tone="rose"/></section><section className="content-grid"><div className="panel"><div className="panel-head"><div><h3>Today's attendance</h3><p>Latest check-ins from your team</p></div><button className="text-btn" onClick={()=>setTab('reports')}>Full report →</button></div><AttendanceTable employees={employees.filter(x=>x.id!==session?.user?.id && x.role!=='admin')} records={records}/></div><div className="panel site-summary"><div className="panel-head"><div><h3>Workplace location</h3><p>Attendance check-in boundary</p></div><button className="icon-btn" onClick={()=>setTab('location')}>↗</button></div><div className="map-preview"><MapContainer center={site?.latitude?[Number(site.latitude),Number(site.longitude)]:DEFAULT_CENTER} zoom={14} scrollWheelZoom={false} dragging={false} zoomControl={false}><TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution="&copy; OpenStreetMap"/>{site?.latitude&&<><Marker position={[Number(site.latitude),Number(site.longitude)]} icon={markerIcon}/><Circle center={[Number(site.latitude),Number(site.longitude)]} radius={Number(site.radius_meters)} pathOptions={{color:'#3978ed',fillOpacity:.12}}/></>}</MapContainer></div><div className="site-meta"><span className={'status-dot '+(site?.enabled?'on':'off')}></span><div><b>{site?.name||'Location not configured'}</b><small>{site?.enabled?'Geofence active · '+site.radius_meters+'m radius':'Set a workplace location to enable check-in'}</small></div></div><button className="outline-btn full-btn" onClick={()=>setTab('location')}>Manage location</button></div></section></>}
  {isAdmin&&tab==='team'&&<section className="panel"><div className="panel-head"><div><h3>Team directory</h3><p>People registered in your attendance workspace</p></div><span className="count-pill">{employees.length} members</span></div><TeamTable employees={employees.filter(x=>x.id!==session?.user?.id && x.role!=='admin')}/></section>}
  {isAdmin&&tab==='reports'&&<section className="panel"><div className="panel-head report-head"><div><h3>Daily attendance report</h3><p>Present, late and absent status for selected date</p></div><input className="date-input" type="date" value={reportDate} onChange={e=>setReportDate(e.target.value)}/></div><div className="stats-grid compact"><Stat label="Present" value={stats.present} tone="green"/><Stat label="Late" value={stats.late} tone="amber"/><Stat label="Absent" value={stats.absent} tone="rose"/><Stat label="Team size" value={stats.total} tone="blue"/></div><ReportTable employees={employees.filter(x=>x.id!==session?.user?.id && x.role!=='admin')} records={records}/></section>}
  {isAdmin&&tab==='location'&&<section className="location-layout"><div className="panel"><div className="panel-head"><div><h3>Workplace geofence</h3><p>Choose the point employees must be near to check in.</p></div></div><form onSubmit={saveSite} className="form-stack"><label>Workplace name<input value={siteName} onChange={e=>setSiteName(e.target.value)} required/></label><div className="two-fields"><label>Latitude<input type="number" step="any" value={siteLat} onChange={e=>setSiteLat(e.target.value)} required/></label><label>Longitude<input type="number" step="any" value={siteLng} onChange={e=>setSiteLng(e.target.value)} required/></label></div><label>Allowed radius <b className="range-value">{radius} metres</b><input type="range" min="50" max="1000" step="10" value={radius} onChange={e=>setRadius(e.target.value)}/><div className="range-ends"><span>50m</span><span>1,000m</span></div></label><label className="toggle-row"><span><b>Enable attendance check-in</b><small>Employees can check in when inside this boundary.</small></span><input type="checkbox" checked={siteEnabled} onChange={e=>setSiteEnabled(e.target.checked)}/></label><button className="primary-btn" disabled={busy}>{busy?'Saving…':'Save workplace settings'} <span>→</span></button></form></div><div className="panel map-editor-panel"><div className="panel-head"><div><h3>Pin workplace on map</h3><p>Tap anywhere on the map to move the pin.</p></div></div><div className="editor-map"><MapContainer center={[Number(siteLat)||DEFAULT_CENTER[0],Number(siteLng)||DEFAULT_CENTER[1]]} zoom={14} scrollWheelZoom><TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution="&copy; OpenStreetMap"/><MapClick onPick={p=>{setSiteLat(p[0].toFixed(6));setSiteLng(p[1].toFixed(6))}}/><Marker position={[Number(siteLat)||DEFAULT_CENTER[0],Number(siteLng)||DEFAULT_CENTER[1]]} icon={markerIcon}/><Circle center={[Number(siteLat)||DEFAULT_CENTER[0],Number(siteLng)||DEFAULT_CENTER[1]]} radius={Number(radius)} pathOptions={{color:'#3978ed',fillOpacity:.13}}/></MapContainer></div><button className="outline-btn full-btn" onClick={()=>navigator.geolocation?.getCurrentPosition(p=>{setSiteLat(p.coords.latitude.toFixed(6));setSiteLng(p.coords.longitude.toFixed(6))},()=>setNotice({type:'error',text:'Could not read your current location.'}))}>◎ Use my current location</button></div></section>}
  {!isAdmin&&tab==='overview'&&<><section className="welcome-row"><div><h2>Welcome, {profile?.full_name?.split(' ')[0]||'there'} 👋</h2><p>Ready to start your workday? Your attendance is one tap away.</p></div><span className="date-chip">{dateLabel(dayKey())}</span></section><section className="employee-check-card"><div className="check-copy"><span className="eyebrow">TODAY'S CHECK-IN</span><h2>{today?"You are checked in!":"Good work starts here."}</h2><p>{today?'Your attendance has been recorded for today.':site?.enabled?'Make sure you are at the workplace before checking in.':'Workplace check-in is not enabled yet. Contact your administrator.'}</p><div className="check-details">{today?<><span>✓ {today.status==='late'?'Late arrival':'Present'}</span><span>◷ {timeLabel(today.checked_in_at)}</span></>:<span>◉ Location permission required</span>}</div></div><div className="check-action"><div className={'check-orb '+(today?'done':'')}><span>{today?'✓':'⌖'}</span></div><button className="primary-btn" onClick={markAttendance} disabled={geoBusy||Boolean(today)||!site?.enabled}>{geoBusy?'Getting location…':today?'Attendance marked':'Check in now'} {!today&&<span>→</span>}</button><small>Location is checked securely when you check in.</small></div></section><section className="panel"><div className="panel-head"><div><h3>Recent attendance</h3><p>Your latest attendance records</p></div><button className="text-btn" onClick={()=>setTab('history')}>View history →</button></div><EmployeeHistory rows={history}/></section></>}
  {!isAdmin&&tab==='history'&&<section className="panel"><div className="panel-head"><div><h3>Attendance history</h3><p>Your recent check-in records</p></div></div><EmployeeHistory rows={history}/></section>}
  <footer className="app-footer">OrbitAttend · Location-aware workforce attendance <span>Times shown in Pakistan Standard Time</span></footer></main></div>
}
function Stat({label,value,icon,tone}){return <div className="stat-card"><div><span>{label}</span><strong>{value}</strong></div><div className={'stat-icon '+(tone||'blue')}>{icon||'•'}</div></div>}
function AttendanceTable({employees,records}){const rows=employees.filter(x=>x.role!=='admin').map(p=>({p,r:records.find(x=>x.user_id===p.id)})).filter(x=>x.r).slice(0,7);return <div className="table-wrap"><table><thead><tr><th>Employee</th><th>Check-in</th><th>Status</th></tr></thead><tbody>{rows.length?rows.map(({p,r})=><tr key={p.id}><td><Person p={p}/></td><td>{timeLabel(r.checked_in_at)}</td><td><Status value={r.status}/></td></tr>):<tr><td colSpan="3"><Empty text="No check-ins recorded yet today."/></td></tr>}</tbody></table></div>}
function TeamTable({employees}){return <div className="table-wrap"><table><thead><tr><th>Team member</th><th>Email</th><th>Role</th><th>Joined</th></tr></thead><tbody>{employees.length?employees.map(p=><tr key={p.id}><td><Person p={p}/></td><td>{p.email||'—'}</td><td><span className="role-pill">{p.role||'employee'}</span></td><td>{p.created_at?dateLabel(p.created_at.slice(0,10)):'—'}</td></tr>):<tr><td colSpan="4"><Empty text="No team members found."/></td></tr>}</tbody></table></div>}
function ReportTable({employees,records}){return <div className="table-wrap"><table><thead><tr><th>Employee</th><th>Check-in</th><th>Distance</th><th>Status</th></tr></thead><tbody>{employees.length?employees.map(p=>{const r=records.find(x=>x.user_id===p.id);return <tr key={p.id}><td><Person p={p}/></td><td>{r?timeLabel(r.checked_in_at):'—'}</td><td>{r?.distance_meters!=null?Math.round(r.distance_meters)+' m':'—'}</td><td><Status value={r?.status||'absent'}/></td></tr>}):<tr><td colSpan="4"><Empty text="No employees registered."/></td></tr>}</tbody></table></div>}
function EmployeeHistory({rows}){return <div className="table-wrap"><table><thead><tr><th>Date</th><th>Check-in time</th><th>Distance</th><th>Status</th></tr></thead><tbody>{rows.length?rows.map(r=><tr key={r.attendance_date}><td>{dateLabel(r.attendance_date)}</td><td>{timeLabel(r.checked_in_at)}</td><td>{r.distance_meters!=null?Math.round(r.distance_meters)+' m':'—'}</td><td><Status value={r.status}/></td></tr>):<tr><td colSpan="4"><Empty text="Your attendance history will appear here."/></td></tr>}</tbody></table></div>}
function Person({p}){return <div className="person-cell"><div className="avatar small">{(p.full_name||p.email||'?').slice(0,1).toUpperCase()}</div><b>{p.full_name||'Unnamed user'}</b></div>}
function Status({value}){const v=value==='present'?'Present':value==='late'?'Late':'Absent';return <span className={'status-pill '+value}>{v}</span>}
function Empty({text}){return <div className="empty-state">{text}</div>}