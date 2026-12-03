// 교대온 서버 연결(Supabase)과 안드로이드 위젯 전달.
// - config.js가 비어 있으면 서버 없이 지금처럼 이 기기에만 저장한다.
// - 근무표 주인은 메일 코드로 로그인해 근무표를 서버에 저장한다.
// - 공유받는 사람은 메일 없이 초대 코드만 넣는다(익명 로그인 후 참여, 읽기만). Supabase 기본 메일은 팀원 주소로만 가기 때문.
// - 안드로이드 앱(WebView) 안이면 근무표와 위젯 토큰을 ShiftBridge로 넘겨 홈 화면 위젯이 쓰게 한다.
const cfg = window.SHIFTWORK_CONFIG || {}
const app = window.shiftApp
const $ = (s) => document.querySelector(s)
const SUPABASE_MODULE = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.118.0/+esm'
const CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/
// 갤럭시 앱 새 버전 알림(checkUpdate). init()보다 위에 둔다(아래에 두면 초기화 전에 읽혀 오류)
const UPDATE_BASE = cfg.updateBase || 'https://jaeseung1.github.io/shiftwork-on/downloads/'

const st = { client: null, user: null, schedule: null, role: null, synced: null, applying: false, timer: null, loading: null, widgetTemplate: null, live: null, liveId: null, pushing: false }

if (app) init()

async function init() {
  app.onChange = () => {
    sendToWidget()
    schedulePush()
  }
  sendToWidget()
  bindUI()
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
    renderAccount()
    return
  }
  let createClient
  try {
    ;({ createClient } = await import(cfg.supabaseModule || SUPABASE_MODULE))
  } catch (e) {
    console.warn('[교대온] Supabase를 불러오지 못함', e)
    $('#acctState').textContent = '서버에 연결하지 못했어요. 이 기기에 저장된 근무표를 보여 줘요.'
    $('#acctLogin').hidden = true
    return
  }
  st.client = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  })
  st.client.auth.onAuthStateChange((_event, session) => {
    // 콜백 안에서 바로 다른 Supabase 호출을 기다리지 않도록 다음 틱으로 넘긴다
    setTimeout(() => onSession(session), 0)
  })
  const { data } = await st.client.auth.getSession()
  await onSession(data.session)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh()
  })
  // 실시간 알림이 끊겼을 때를 위해 화면이 켜져 있으면 1분마다도 확인한다
  setInterval(() => {
    if (document.visibilityState === 'visible') refresh()
  }, 60 * 1000)
}

async function onSession(session) {
  const user = session?.user || null
  if ((user?.id || null) === (st.user?.id || null) && (st.schedule || !user)) {
    renderAccount()
    if (!user) renderFamily()
    return
  }
  st.user = user
  if (!user) {
    unsubscribeLive()
    st.schedule = null
    st.role = null
    st.synced = null
    setReadOnly(false)
    renderAccount()
    renderFamily()
    sendToWidget()
    return
  }
  await load()
}

function refresh() {
  if (st.user && st.client) load()
}

// ---- 실시간 반영 ----
// 근무표(schedules) 줄이 바뀌면(바꾼 근무가 생기거나 지워지면 트리거가 updated_at을 올림) 다시 불러온다.
// 주인이 이 기기에서 고치는 중(올리기 전·올리는 중)에는 기다린다.
function subscribeLive(id) {
  if (!st.client || typeof st.client.channel !== 'function' || st.liveId === id) return
  unsubscribeLive()
  try {
    let t = null
    st.live = st.client
      .channel('schedule-' + id)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'schedules', filter: `id=eq.${id}` }, () => {
        clearTimeout(t)
        t = setTimeout(() => {
          if (st.role === 'owner' && (st.timer || st.pushing)) return
          refresh()
        }, 300)
      })
      .subscribe()
    st.liveId = id
  } catch (e) {
    console.warn('[교대온] 실시간 연결 실패, 1분마다 확인으로 대신함', e)
  }
}

function unsubscribeLive() {
  if (st.live && st.client && typeof st.client.removeChannel === 'function') {
    try { st.client.removeChannel(st.live) } catch (e) {}
  }
  st.live = null
  st.liveId = null
}

// 서버에서 근무표를 고른다: 초대 코드로 참여한 근무표가 있으면 그것(읽기 전용), 없으면 내 근무표(없으면 지금 기기 데이터로 만든다)
function load() {
  if (st.loading) return st.loading
  st.loading = (async () => {
    const c = st.client
    const uid = st.user.id
    let sched = null
    let role = 'owner'
    const mem = await c.from('members').select('schedule_id,display_name').eq('user_id', uid)
    if (mem.error) return fail(mem.error, '근무표를 불러오지 못했어요')
    if (mem.data.length) {
      const r = await c.from('schedules').select('*').eq('id', mem.data[0].schedule_id).maybeSingle()
      if (r.error) return fail(r.error, '근무표를 불러오지 못했어요')
      if (r.data) {
        sched = r.data
        role = 'viewer'
        st.myName = mem.data[0].display_name || ''
      }
    }
    if (!sched && st.user.is_anonymous) {
      // 코드로 들어온 사람인데 참여한 근무표가 없으면(나갔거나 근무표가 지워짐) 기기 근무표를 그대로 둔다
      unsubscribeLive()
      st.schedule = null
      st.role = null
      setReadOnly(false)
      renderAccount()
      renderFamily()
      sendToWidget()
      return
    }
    if (!sched) {
      const r = await c.from('schedules').select('*').eq('owner_id', uid).maybeSingle()
      if (r.error) return fail(r.error, '근무표를 불러오지 못했어요')
      sched = r.data
      if (!sched) {
        const ins = await c
          .from('schedules')
          .insert({ anchor_date: app.data.anchor, anchor_shift: app.data.anchorShift })
          .select()
          .single()
        if (ins.error) return fail(ins.error, '근무표를 만들지 못했어요')
        sched = ins.data
        const rows = Object.entries(app.data.overrides || {}).map(([day, shift]) => ({ schedule_id: sched.id, day, shift }))
        if (rows.length) {
          const up = await c.from('overrides').upsert(rows)
          if (up.error) return fail(up.error, '바꾼 근무를 올리지 못했어요')
        }
      }
    }
    const ov = await c.from('overrides').select('day,shift').eq('schedule_id', sched.id)
    if (ov.error) return fail(ov.error, '근무표를 불러오지 못했어요')
    st.schedule = sched
    st.role = role
    apply(sched, ov.data)
    subscribeLive(sched.id)
    renderAccount()
    renderFamily()
    sendToWidget()
  })().finally(() => {
    st.loading = null
  })
  return st.loading
}

function apply(sched, rows) {
  st.applying = true
  app.data.anchor = sched.anchor_date
  app.data.anchorShift = sched.anchor_shift
  app.data.overrides = Object.fromEntries(rows.map((r) => [r.day, r.shift]))
  app.cache()
  app.render()
  st.synced = snapshot()
  setReadOnly(st.role === 'viewer')
  st.applying = false
}

function snapshot() {
  return { anchor: app.data.anchor, anchorShift: app.data.anchorShift, overrides: { ...(app.data.overrides || {}) } }
}

function setReadOnly(on) {
  app.readOnly = on
  document.documentElement.toggleAttribute('data-readonly', on)
}

function schedulePush() {
  if (st.applying || !st.schedule || st.role !== 'owner') return
  clearTimeout(st.timer)
  st.timer = setTimeout(() => {
    st.timer = null
    st.pushing = true
    push().finally(() => { st.pushing = false })
  }, 400)
}

// 바뀐 것만 올린다
async function push() {
  const c = st.client
  const sid = st.schedule.id
  const cur = snapshot()
  const prev = st.synced
  if (cur.anchor !== prev.anchor || cur.anchorShift !== prev.anchorShift) {
    const r = await c.from('schedules').update({ anchor_date: cur.anchor, anchor_shift: cur.anchorShift }).eq('id', sid)
    if (r.error) return fail(r.error, '서버에 저장하지 못했어요')
  }
  const up = []
  const del = []
  for (const [day, shift] of Object.entries(cur.overrides)) if (prev.overrides[day] !== shift) up.push({ schedule_id: sid, day, shift })
  for (const day of Object.keys(prev.overrides)) if (!(day in cur.overrides)) del.push(day)
  if (up.length) {
    const r = await c.from('overrides').upsert(up)
    if (r.error) return fail(r.error, '서버에 저장하지 못했어요')
  }
  if (del.length) {
    const r = await c.from('overrides').delete().eq('schedule_id', sid).in('day', del)
    if (r.error) return fail(r.error, '서버에 저장하지 못했어요')
  }
  st.synced = cur
}

function fail(error, message) {
  console.warn('[교대온]', message, error)
  app.toast(message)
}

// ---- 화면 ----

function bindUI() {
  // 근무표 주인은 이메일 + 비밀번호. (Supabase 무료 요금제는 SMTP 없이 메일 양식을 못 고쳐 메일 코드를 쓸 수 없고,
  // 메일 링크는 앱·홈 화면 웹 앱 밖의 브라우저로 열리기 때문.) 가입 확인 링크는 처음 한 번만 어느 브라우저에서든 누르면 된다.
  const creds = () => {
    const email = $('#acctEmail').value.trim()
    const password = $('#acctPass').value
    if (!st.client) return app.toast('서버가 아직 설정되지 않았어요')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return app.toast('이메일 주소를 확인해 주세요')
    if (password.length < 6) return app.toast('비밀번호는 6자 이상이에요')
    return { email, password }
  }
  // 처리하는 동안 버튼을 잠가 두 번 눌리지 않게 한다(두 번 누르면 메일 발송 횟수 제한에 걸림)
  const busy = (on) => ['#acctSend', '#acctSignup'].forEach((id) => { $(id).disabled = on })
  $('#acctSend').onclick = async () => {
    const c = creds()
    if (!c) return
    busy(true)
    const { error } = await st.client.auth.signInWithPassword(c).finally(() => busy(false))
    if (error) {
      if (/not confirmed/i.test(error.message || '')) return fail(error, '메일의 가입 확인 링크를 먼저 한 번 눌러 주세요')
      return fail(error, '이메일이나 비밀번호가 맞지 않아요. 처음이면 "처음이면 가입하기"를 눌러 주세요')
    }
    $('#acctPass').value = ''
    app.toast('로그인했어요')
  }
  $('#acctSignup').onclick = async () => {
    const c = creds()
    if (!c) return
    busy(true)
    const { data, error } = await st.client.auth.signUp({ ...c, options: { emailRedirectTo: location.origin + location.pathname } }).finally(() => busy(false))
    if (error) return fail(error, /not authorized/i.test(error.message || '') ? '이 주소로는 가입 메일을 보낼 수 없어요(Supabase 팀원 주소만 가능)' : error.status === 429 ? '방금 보냈어요. 1분쯤 뒤에 다시 해 주세요' : '가입하지 못했어요')
    if (data.session) {
      $('#acctPass').value = ''
      return app.toast('가입하고 로그인했어요')
    }
    // 확인 메일이 켜져 있으면 세션 없이 돌아온다. 이미 있는 주소면 identities가 비어 있다
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) return app.toast('이미 가입된 주소예요. 로그인을 눌러 주세요')
    $('#acctState').textContent = `${c.email}로 가입 확인 메일을 보냈어요. 메일의 링크를 한 번 누른 뒤 여기서 로그인해 주세요.`
    app.toast('가입 확인 메일을 보냈어요')
  }
  $('#acctOut').onclick = async () => {
    if (!st.client) return
    await st.client.auth.signOut()
    await onSession(null)
    app.toast('로그아웃했어요')
  }
  initAlarm()
  checkUpdate()
  // <web-only> 아이폰 전용(갤럭시 앱 빌드에서는 빠진다: android/app/build.gradle copyWebAssets)
  $('#iosCopy').onclick = copyShortcut
  $('#lockCopy').onclick = copyWidget
  // </web-only>
  $('#joinBtn').onclick = async () => {
    const code = $('#joinCode').value.trim().toUpperCase()
    const name = $('#joinName').value.trim()
    if (!st.client) return app.toast('서버가 아직 설정되지 않았어요')
    if (!name) return app.toast('근무표 주인에게 보일 이름을 넣어 주세요')
    if (!CODE_RE.test(code)) return app.toast('코드 6자리를 확인해 주세요')
    try { localStorage.setItem('shiftwork-join-name', name) } catch (e) {}
    if (!st.client) return app.toast('서버가 아직 설정되지 않았어요')
    if (!st.user) {
      // 공유받는 사람은 메일 없이 익명으로 들어온다
      const { data, error } = await st.client.auth.signInAnonymously()
      if (error) return fail(error, /anonymous/i.test(error.message || '') ? '공유 참여 기능이 서버에서 아직 꺼져 있어요(Supabase 익명 로그인)' : '참여하지 못했어요. 잠시 뒤 다시 해 주세요')
      st.user = data.user
    }
    const { error } = await st.client.rpc('join_with_code', { p_code: code, p_name: name })
    if (error) return fail(error, '코드가 맞지 않거나 기간이 지났어요')
    $('#joinCode').value = ''
    await load()
    app.toast('공유받은 근무표를 불러왔어요')
    app.setScreen('home')
  }
  try { $('#joinName').value = localStorage.getItem('shiftwork-join-name') || '' } catch (e) {}
  $('#viewerRename').onclick = () => {
    const row = $('#renameRow')
    row.hidden = !row.hidden
    if (!row.hidden) { $('#renameInput').value = st.myName || ''; $('#renameInput').focus() }
  }
  $('#renameSave').onclick = async () => {
    const name = $('#renameInput').value.trim()
    if (!name) return app.toast('이름을 넣어 주세요')
    if (!st.user || st.role !== 'viewer') return
    const r = await st.client.from('members').update({ display_name: name }).eq('schedule_id', st.schedule.id).eq('user_id', st.user.id)
    if (r.error) return fail(r.error, '이름을 바꾸지 못했어요')
    st.myName = name
    try { localStorage.setItem('shiftwork-join-name', name) } catch (e) {}
    $('#renameRow').hidden = true
    renderFamily()
    app.toast('주인에게 보이는 이름을 바꿨어요')
  }
  $('#leaveBtn').onclick = async () => {
    if (!st.user || st.role !== 'viewer') return
    const { error } = await st.client.from('members').delete().eq('schedule_id', st.schedule.id).eq('user_id', st.user.id)
    if (error) return fail(error, '연결을 끊지 못했어요')
    unsubscribeLive()
    st.schedule = null
    // 코드만으로 들어온 사람은 익명 로그인도 끝내 처음 상태로 돌아간다
    if (st.user.is_anonymous) {
      await st.client.auth.signOut()
      await onSession(null)
    } else await load()
    app.toast('공유받은 근무표 연결을 끊었어요')
  }
  // 서버에 연결된 주인은 진짜 초대 코드를 쓴다(아니면 앱의 시연용 코드)
  const demoNew = $('#newInvite').onclick
  const demoCopy = $('#copyCode').onclick
  const needLogin = () => { app.toast('계정에서 로그인하면 초대 코드를 만들 수 있어요'); app.openSub ? app.openSub('account') : app.setScreen('settings') }
  $('#newInvite').onclick = (e) => (isOwnerOnline() ? createInvite() : st.client ? needLogin() : demoNew?.(e))
  $('#copyCode').onclick = async (e) => {
    if (!isOwnerOnline()) return st.client ? needLogin() : demoCopy?.(e)
    if (!st.inviteReady) await createInvite()
    if (!st.inviteReady) return
    openShareSheet()
  }
}

// ---- 공유 고르기: 초대 코드 / 보기 전용 링크(1시간) / 앱 받는 링크 ----
// 웹 앱 주소. 갤럭시 앱(WebView)이나 로컬에서 열었으면 공개 주소를 쓴다.
function webBase() {
  if (cfg.webBase) return cfg.webBase
  if (location.protocol === 'https:' && !window.ShiftBridge && !/^(localhost|127\.|appassets)/.test(location.host)) return new URL('.', location.href).href
  return 'https://jaeseung1.github.io/shiftwork-on/'
}
function kTime(d) { return d.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' }) }
function kDate(d) { return `${d.getMonth() + 1}월 ${d.getDate()}일` }

// 보기 전용 링크는 창을 열 때 미리 만든다(아이폰 Safari는 누른 순간에만 공유·복사를 허락해서 누른 뒤 기다릴 수 없다)
async function ensureViewLink() {
  // 다른 계정으로 바뀌었으면 예전 링크는 버린다
  if (st.viewLink && st.viewLink.sid !== st.schedule?.id) st.viewLink = null
  // 남은 시간이 50분 넘게 있으면 그대로 쓴다
  if (st.viewLink && new Date(st.viewLink.expires_at) - Date.now() > 50 * 60e3) return renderShareOpts()
  if (st.viewLinkBusy) return st.viewLinkBusy
  st.viewLink = null
  st.viewLinkFailed = false
  renderShareOpts()
  st.viewLinkBusy = st.client.rpc('create_view_link').then(({ data, error }) => {
    st.viewLinkBusy = null
    if (error || !data?.token) {
      st.viewLinkFailed = true
      console.warn('[교대온] 보기 링크', error)
    } else st.viewLink = { ...data, sid: st.schedule?.id }
    renderShareOpts()
  })
  return st.viewLinkBusy
}

function renderShareOpts() {
  $('#shareCodeSub').textContent = `앱에서 계속 봐요 · ${app.data.invite}`
  const v = $('#shareView')
  if (st.viewLink) { v.disabled = false; $('#shareViewSub').textContent = `앱 없이 바로 봐요 · ${kTime(new Date(st.viewLink.expires_at))}까지` }
  else if (st.viewLinkFailed) { v.disabled = false; $('#shareViewSub').textContent = '못 만들었어요 · 눌러서 다시' }
  else { v.disabled = true; $('#shareViewSub').textContent = '링크 만드는 중…' }
}

function shareText(kind) {
  const base = webBase(), code = app.data.invite, until = st.inviteExpires ? ` (${kDate(st.inviteExpires)}까지)` : ''
  if (kind === 'view') return `교대온 근무표예요. 눌러서 바로 볼 수 있어요 (${kTime(new Date(st.viewLink.expires_at))}까지)\n${base}view.html?t=${st.viewLink.token}`
  if (kind === 'code') return `교대온 초대 코드: ${code}\n앱의 설정 > 초대 코드로 보기에서 넣어 주세요${until}`
  return `교대온으로 제 근무표를 같이 봐요.\n\n1) 앱 받기\n갤럭시: ${base}downloads/\n아이폰: ${base} 를 Safari로 열고 공유 → 홈 화면에 추가\n\n2) 앱의 설정 > 초대 코드로 보기에서 코드 ${code} 넣기${until}`
}

// 휴대폰 공유 창(카카오톡·문자 고르기)이 있으면 그걸로, 없으면(갤럭시 앱 1.5 이하·PC) 복사. 갤럭시 앱은 1.6부터 ShiftBridge.share
const bridgeShare = () => typeof window.ShiftBridge?.share === 'function'
const canShare = () => bridgeShare() || (typeof navigator.share === 'function' && !window.ShiftBridge)
function sendShare(kind) {
  if (kind === 'view' && !st.viewLink) return st.viewLinkFailed ? ensureViewLink() : undefined
  const text = shareText(kind)
  const close = () => $('#modal').classList.remove('open')
  const copied = () => { close(); app.toast('복사했어요. 카카오톡이나 문자에 붙여 넣어 주세요') }
  const copy = () => (navigator.clipboard?.writeText ? navigator.clipboard.writeText(text).then(copied, () => fallbackCopy(text, copied)) : fallbackCopy(text, copied))
  if (bridgeShare()) { try { window.ShiftBridge.share(text); return close() } catch (e) { console.warn('[교대온] 공유', e) } }
  if (canShare() && !window.ShiftBridge) return navigator.share({ text }).then(close, (e) => { if (e?.name !== 'AbortError') copy() })
  copy()
}

function openShareSheet() {
  $('#sheetTitle').textContent = '누구에게 보낼까요?'
  $('#modalText').textContent = canShare() ? '고르면 카카오톡·문자로 바로 보낼 수 있어요' : '고르면 복사돼요. 카카오톡이나 문자에 붙여 넣어 주세요'
  $('#shareOpts').hidden = false
  $('#copyAgain').hidden = true
  $('#modal .demo').hidden = true // "시제품이라 동작하지 않아요" 안내는 서버 없는 모드에서만
  $('#shareView').onclick = () => sendShare('view')
  $('#shareCode').onclick = () => sendShare('code')
  $('#shareNew').onclick = () => sendShare('new')
  renderShareOpts()
  ensureViewLink()
  $('#modal').classList.add('open')
}

// 복사 권한이 없을 때(오래된 WebView 등) 숨은 칸을 골라 복사한다
function fallbackCopy(text, done) {
  const t = document.createElement('textarea')
  t.value = text
  t.setAttribute('readonly', '')
  t.style.cssText = 'position:fixed;opacity:0;top:0;left:0'
  document.body.append(t)
  t.select()
  let ok = false
  try { ok = document.execCommand('copy') } catch (e) {}
  t.remove()
  ok ? done() : app.toast('복사하지 못했어요. 길게 눌러 직접 복사해 주세요')
}

// ---- 근무 알람(갤럭시 앱 1.1~) ----
// 근무 종류마다 시각과 켜기. 근무표 주인(공유받은 근무표가 아닌 사람)에게만 보이고, 앱(ShiftBridge)이 실제로 예약·울린다.
const ALARM_TIMES = 'shiftwork-alarm-times'
function alarmBridge() {
  const b = window.ShiftBridge
  return b && typeof b.setAlarms === 'function' ? b : null
}

function initAlarm() {
  const b = alarmBridge()
  if (!b) return
  let saved = {}
  try { saved = JSON.parse(b.alarmRules() || '{}') } catch (e) {}
  let times = {}
  try { times = JSON.parse(localStorage.getItem(ALARM_TIMES) || '{}') } catch (e) {}
  document.querySelectorAll('#alarmPanel .alarm-time').forEach((t) => {
    const s = t.dataset.s
    if (saved[s]) t.value = saved[s]
    else if (times[s]) t.value = times[s]
  })
  document.querySelectorAll('#alarmPanel input[type=checkbox]').forEach((c) => { c.checked = !!saved[c.dataset.s] })
  const save = () => {
    const rules = {}
    const all = {}
    document.querySelectorAll('#alarmPanel .alarm-time').forEach((t) => {
      all[t.dataset.s] = t.value
      const on = document.querySelector(`#alarmPanel input[type=checkbox][data-s="${t.dataset.s}"]`).checked
      t.disabled = !on
      if (on && t.value) rules[t.dataset.s] = t.value
    })
    try { localStorage.setItem(ALARM_TIMES, JSON.stringify(all)) } catch (e) {}
    b.setAlarms(JSON.stringify(rules))
    renderAlarm()
  }
  document.querySelectorAll('#alarmPanel input').forEach((i) => i.addEventListener('change', save))
  document.querySelectorAll('#alarmPanel .alarm-time').forEach((t) => {
    t.disabled = !document.querySelector(`#alarmPanel input[type=checkbox][data-s="${t.dataset.s}"]`).checked
  })
  $('#alarmTest').onclick = () => {
    const on = document.querySelector('#alarmPanel input[type=checkbox]:checked')
    b.testAlarm(on ? on.dataset.s : '일')
    app.toast('5초 뒤에 울려요. 화면을 꺼 두고 확인해 보세요')
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') renderAlarm() })
  initAlarmSound(b)
  renderAlarm()
}

// ---- 갤럭시 앱 새 버전 알림 ----
// 앱(ShiftBridge)이 있을 때만 설정에 '앱 버전' 칸을 보이고, 받는 곳의 version.json이 지금 앱보다 새로우면 알린다.
// '받기'는 브라우저로 받는 페이지를 연다. 앱이 직접 받거나 설치하지 않는다(설치 권한 없음).
function appVersionCode(b) {
  if (typeof b.appVersion === 'function') return Number(b.appVersion()) || 0
  if (typeof b.alarmOptions === 'function') return 14 // 1.4: 알람 소리
  if (typeof b.setAlarms === 'function') return 11 // 1.1~1.3: 근무 알람
  return 10
}
function versionName(code) {
  return code === 11 ? '1.1~1.3' : `${Math.floor(code / 10)}.${code % 10}`
}
async function checkUpdate() {
  const b = window.ShiftBridge
  const panel = $('#appPanel')
  if (!b || !panel || typeof b.setSchedule !== 'function') return
  const cur = appVersionCode(b)
  $('#appVer').textContent = versionName(cur)
  $('#verLabel').textContent = `교대온 ${versionName(cur)}`
  $('#appGet').href = UPDATE_BASE
  let j
  try {
    const r = await fetch(`${UPDATE_BASE}version.json?t=${Math.floor(Date.now() / 6e4)}`, { cache: 'no-store' })
    j = await r.json()
  } catch (e) {
    return // 확인이 안 되면 아무것도 띄우지 않는다
  }
  // 새 버전이 있을 때만 설정 맨 위에 한 줄을 띄우고 아래 탭 '설정'에 점을 찍는다(홈에는 띄우지 않음)
  const newer = Number(j.versionCode) > cur
  $('#appUpd').textContent = `${j.versionName} 업데이트`
  $('#appGet').textContent = '받기'
  panel.toggleAttribute('data-new', newer)
  panel.hidden = !newer
  $('.nav button[data-screen="settings"]')?.toggleAttribute('data-dot', newer)
}

// 알람 소리(갤럭시 앱 1.4~): 알람음·내 음악 파일, 진동, 점점 크게, 끄면 열 앱. 1.3 이하 앱에는 이 칸이 안 보인다.
function initAlarmSound(b) {
  const panel = $('#alarmSoundPanel')
  if (!panel || typeof b.alarmOptions !== 'function') return
  const sel = $('#optApp')
  try { for (const a of JSON.parse(b.musicApps() || '[]')) sel.add(new Option(a.name, a.pkg)) } catch (e) {}
  const render = () => {
    let o = {}
    try { o = JSON.parse(b.alarmOptions() || '{}') } catch (e) {}
    $('#soundName').textContent = o.sound === 'none' ? '소리 없음(진동만)' : o.soundName || '기본 알람음'
    app.menu?.('sound', o.sound === 'none' ? '진동만' : o.soundName || '기본 알람음')
    $('#optVibrate').checked = o.vibrate !== false
    $('#optRamp').checked = !!o.ramp
    sel.value = [...sel.options].some((x) => x.value === o.app) ? o.app : ''
  }
  window.shiftAlarmOptionsChanged = () => { render(); app.toast('알람 소리를 바꿨어요') }
  $('#soundPick').onclick = () => b.pickAlarmSound('ringtone')
  $('#soundFile').onclick = () => b.pickAlarmSound('file')
  $('#optVibrate').onchange = (e) => b.setAlarmOption('vibrate', String(e.target.checked))
  $('#optRamp').onchange = (e) => b.setAlarmOption('ramp', String(e.target.checked))
  sel.onchange = () => {
    b.setAlarmOption('app', sel.value)
    app.toast(sel.value ? `알람을 끄면 ${sel.selectedOptions[0].text} 앱을 열어요` : '알람을 꺼도 다른 앱은 열지 않아요')
  }
  render()
}

function renderAlarm() {
  const b = alarmBridge()
  const panel = $('#alarmPanel')
  if (!b || !panel) return
  panel.hidden = !!app.readOnly
  const sp = $('#alarmSoundPanel')
  const hasSound = !!sp && typeof b.alarmOptions === 'function'
  if (hasSound) sp.hidden = !!app.readOnly
  // 설정 첫 화면 '알람' 묶음: 근무표 주인 + 갤럭시 앱에서만
  $('#grpAlarm').hidden = !!app.readOnly
  $('#rowSound').hidden = !hasSound || !!app.readOnly
  if (app.readOnly) return
  let on = {}
  try { on = JSON.parse(b.alarmRules() || '{}') } catch (e) {}
  const keys = Object.keys(on)
  const NAME = { 일: '일근', 야: '야근', 조: '조근', 휴: '휴무' }
  app.menu?.('alarm', keys.length === 0 ? '꺼짐' : keys.length === 1 ? `${NAME[keys[0]] || keys[0]} ${on[keys[0]]}` : `${keys.length}개 켬`)
  let st2 = {}
  try { st2 = JSON.parse(b.alarmStatus() || '{}') } catch (e) {}
  // "11/17(화) 15:30 야근" → 큰 글자는 날짜·시각, 아래는 근무, 카드 색·아이콘은 그 근무
  const m = (st2.next || '').match(/^(\S+) (\d{1,2}:\d{2}) ?(\S*)$/)
  const CODE = { 일근: '일', 야근: '야', 조근: '조', 휴무: '휴' }
  const card = $('#alarmNextCard')
  if (m) {
    $('#alarmNext').textContent = `${m[1]} ${m[2]}`
    $('#alarmNextSub').textContent = m[3] ? `${m[3]} 알람` : ''
    if (CODE[m[3]]) card.dataset.shift = CODE[m[3]]
    else delete card.dataset.shift
  } else {
    $('#alarmNext').textContent = '켜 둔 알람이 없어요'
    $('#alarmNextSub').textContent = '아래에서 근무마다 켜 주세요'
    delete card.dataset.shift
  }
  const warn = $('#alarmWarn')
  const fix = $('#alarmFix')
  if (st2.notify === false) {
    warn.hidden = false
    $('#alarmWarnText').textContent = '알림이 꺼져 있어 알람이 울리지 않아요'
    fix.onclick = () => b.openAlarmSettings('notify')
  } else if (st2.exact === false) {
    warn.hidden = false
    $('#alarmWarnText').textContent = '정확한 알람이 꺼져 있어 몇 분 늦게 울릴 수 있어요'
    fix.onclick = () => b.openAlarmSettings('exact')
  } else warn.hidden = true
}

function isOwnerOnline() {
  return !!(st.client && st.user && st.schedule && st.role === 'owner')
}

async function createInvite() {
  const { data, error } = await st.client.rpc('create_invite')
  if (error) return fail(error, '초대 코드를 만들지 못했어요')
  app.data.invite = data
  st.inviteExpires = new Date(Date.now() + 7 * 864e5)
  app.cache()
  st.inviteReady = true
  $('#inviteCode').textContent = data
  $('#inviteInfo').textContent = '7일 동안 쓸 수 있어요. 받은 사람은 설정 > 초대 코드로 보기에서 넣으면 돼요'
  app.toast('초대 코드를 만들었어요')
}

// <web-only> 아이폰 전용(갤럭시 앱 빌드에서는 빠진다)
// ---- 아이폰 단축어(제어 센터) ----
// 단축어가 로그인 없이 부를 주소. 토큰은 근무표를 읽기만 하는 열쇠(widget_schedule과 같은 토큰).
function shortcutUrl() {
  if (!st.schedule?.widget_token || !cfg.supabaseUrl || !cfg.supabaseAnonKey) return ''
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Seoul'
  const q = new URLSearchParams({ p_token: st.schedule.widget_token, p_tz: tz, apikey: cfg.supabaseAnonKey })
  return `${cfg.supabaseUrl}/rest/v1/rpc/share_summary_json?${q}`
}

// 잠금 화면 위젯(Scriptable) 코드: ios/widget.js의 CONFIG 줄에 서버 주소·키·토큰을 넣어 준다.
// 아이폰 Safari는 누른 순간에만 복사를 허락하므로 코드 틀은 미리 받아 둔다.
function prefetchWidget() {
  if (st.widgetTemplate || window.ShiftBridge) return
  fetch('ios/widget.js', { cache: 'no-cache' })
    .then((r) => (r.ok ? r.text() : null))
    .then((t) => { if (t && t.includes('const CONFIG = ')) st.widgetTemplate = t })
    .catch(() => {})
}

function widgetCode() {
  if (!st.widgetTemplate || !st.schedule?.widget_token || !cfg.supabaseUrl || !cfg.supabaseAnonKey) return ''
  const conf = { url: cfg.supabaseUrl, key: cfg.supabaseAnonKey, token: st.schedule.widget_token, app: location.origin + location.pathname }
  return st.widgetTemplate.replace(/^const CONFIG = .*$/m, () => 'const CONFIG = ' + JSON.stringify(conf))
}

async function copyWidget() {
  const code = widgetCode()
  if (!code) return app.toast(st.widgetTemplate ? '먼저 로그인하거나 초대 코드로 참여해 주세요' : '위젯 코드를 불러오는 중이에요. 잠시 뒤 다시 눌러 주세요')
  const box = $('#lockCode')
  try {
    await navigator.clipboard.writeText(code)
    box.hidden = true
    app.toast('위젯 코드를 복사했어요. Scriptable에 붙여 넣어 주세요')
  } catch (e) {
    box.value = code
    box.hidden = false
    box.focus()
    box.select()
    app.toast('코드를 모두 선택해 복사해 주세요')
  }
}

function renderIos() {
  const panel = $('#iosPanel')
  if (!panel) return
  // 안드로이드 앱 안에서는 홈 화면 위젯이 있으니 숨긴다
  panel.hidden = !!window.ShiftBridge
  $('#lockPanel').hidden = !!window.ShiftBridge
  const grp = $('#grpIos')
  if (grp) grp.hidden = !!window.ShiftBridge
  prefetchWidget()
  const ready = !!shortcutUrl()
  $('#lockCopy').disabled = !ready
  $('#lockState').textContent = ready
    ? '잠금 화면에 오늘 근무가 늘 보여요. 무료 앱 Scriptable을 써요.'
    : '로그인하거나 초대 코드로 참여하면 쓸 수 있어요(위젯이 서버에서 근무표를 읽어요).'
  if (!ready) $('#lockCode').hidden = true
  const url = shortcutUrl()
  $('#iosCopy').disabled = !url
  $('#iosState').textContent = url
    ? '단축어를 만들면 제어 센터 버튼을 눌러 오늘·내일 근무를 알림으로 볼 수 있어요.'
    : '로그인하거나 초대 코드로 참여하면 쓸 수 있어요(단축어가 서버에서 근무표를 읽어요).'
  if (!url) $('#iosUrl').hidden = true
}

async function copyShortcut() {
  const url = shortcutUrl()
  if (!url) return app.toast('먼저 로그인하거나 초대 코드로 참여해 주세요')
  const box = $('#iosUrl')
  try {
    await navigator.clipboard.writeText(url)
    box.hidden = true
    app.toast('단축어 주소를 복사했어요')
  } catch (e) {
    // 복사가 막힌 브라우저면 주소를 보여 주고 직접 복사하게 한다
    box.value = url
    box.hidden = false
    box.focus()
    box.select()
    app.toast('주소를 길게 눌러 복사해 주세요')
  }
}
// </web-only>

function renderAccount() {
  if (typeof renderIos === 'function') renderIos()
  const state = $('#acctState')
  const login = $('#acctLogin')
  const out = $('#acctOut')
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
    state.textContent = '서버가 아직 설정되지 않아 근무표가 이 기기에만 저장돼요.'
    login.hidden = true
    out.hidden = true
    app.menu?.('acct', '이 기기에만')
    return
  }
  if (!st.user) {
    state.textContent = '로그인하면 근무표가 저장되고 다른 사람과 공유할 수 있어요.'
    login.hidden = false
    out.hidden = true
    app.menu?.('acct', '로그인 안 함')
    app.menu?.('share', '')
    return
  }
  if (st.user.is_anonymous) {
    // 연결 끊기는 설정 > 공유받은 근무표 한 곳에만 둔다
    state.textContent = st.role === 'viewer' ? '초대 코드로 공유받은 근무표를 보는 중이에요(읽기 전용). 연결 끊기는 설정 > 공유받은 근무표에 있어요.' : '초대 코드는 설정 > 초대 코드로 보기에서 넣어 주세요'
    login.hidden = true
    out.hidden = st.role === 'viewer'
    out.textContent = '처음으로 돌아가기'
    app.menu?.('acct', st.role === 'viewer' ? '초대 코드로 보는 중' : '로그인 안 함')
    return
  }
  out.textContent = '로그아웃'
  const who = st.user.email || '이 계정'
  state.textContent = st.role === 'viewer' ? `${who}로 공유받은 근무표를 보는 중이에요(읽기 전용)` : `${who}로 로그인했어요. 내 근무표가 서버에 저장돼요`
  login.hidden = true
  out.hidden = false
  app.menu?.('acct', who)
}

async function renderFamily() {
  const leave = $('#leaveBtn')
  leave.hidden = st.role !== 'viewer'
  if (st.role === 'viewer') {
    $('#viewerName').textContent = st.myName || '이름 없음'
    app.menu?.('share', st.myName || '')
  }
  if (!isOwnerOnline()) {
    // 서버가 있는데 로그인 전이면 시연용 코드 대신 로그인 안내
    if (st.client && st.role !== 'viewer') $('#inviteInfo').textContent = '계정에서 로그인하면 초대 코드를 만들 수 있어요'
    return
  }
  if (!st.inviteReady) {
    // 다시 열어도 아직 쓸 수 있는 코드가 있으면 그대로 보여 준다(없으면 빈 칸과 만들기 버튼)
    const inv = await st.client.from('invites').select('code,expires_at,created_at').eq('schedule_id', st.schedule.id)
    const live = (inv.data || []).filter((x) => new Date(x.expires_at) > new Date()).sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)))[0]
    if (live) {
      const d = new Date(live.expires_at)
      app.data.invite = live.code
      st.inviteExpires = d
      st.inviteReady = true
      $('#inviteCode').textContent = live.code
      $('#inviteInfo').textContent = `${d.getMonth() + 1}월 ${d.getDate()}일까지 쓸 수 있어요. 받은 사람은 설정 > 초대 코드로 보기에서 넣으면 돼요`
    } else {
      app.data.invite = ''
      $('#inviteCode').textContent = '아직 코드가 없어요'
      $('#inviteInfo').textContent = '코드 만들기를 누르면 7일 동안 쓸 수 있는 코드가 생겨요'
    }
    app.cache()
  }
  const { data, error } = await st.client.from('members').select('user_id,display_name,joined_at').eq('schedule_id', st.schedule.id)
  if (error || !Array.isArray(data)) return
  const list = $('#members')
  $('#membersEmpty').hidden = data.length > 0
  app.menu?.('share', data.length ? `${data.length}명이 보는 중` : '아직 없음')
  list.querySelectorAll('.member-extra').forEach((e) => e.remove())
  const esc = (t) => String(t).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch])
  data.sort((x, y) => String(x.joined_at).localeCompare(String(y.joined_at)))
  for (const m of data) {
    const name = m.display_name || '이름 없음'
    const d = m.joined_at ? new Date(m.joined_at) : null
    const row = document.createElement('div')
    row.className = 'member member-extra'
    row.innerHTML = `<div class="avatar">${esc([...name][0])}</div><div class="member-main"><strong>${esc(name)}</strong><span>${d ? `${d.getMonth() + 1}월 ${d.getDate()}일부터 보는 중` : '보는 중'}</span></div><button class="text-btn kick" type="button">내보내기</button>`
    row.querySelector('.kick').onclick = async () => {
      if (!confirm(`${name}님이 더는 내 근무표를 못 보게 할까요?`)) return
      const r = await st.client.from('members').delete().eq('schedule_id', st.schedule.id).eq('user_id', m.user_id)
      if (r.error) return fail(r.error, '내보내지 못했어요')
      app.toast(`${name}님을 내보냈어요`)
      renderFamily()
    }
    list.append(row)
  }
}

// ---- 안드로이드 위젯 ----
// 앱(WebView)이 window.ShiftBridge를 넣어 주면 근무표와 서버 접속 정보를 넘긴다. 브라우저에서는 아무 일도 없다.
function sendToWidget() {
  const bridge = window.ShiftBridge
  if (!bridge) return
  try {
    const overrides = Object.entries(app.data.overrides || {}).map(([day, shift]) => ({ day, shift }))
    bridge.setSchedule(JSON.stringify({ anchor_date: app.data.anchor, anchor_shift: app.data.anchorShift, overrides }))
    // 공유받은 근무표면 알람을 울리지 않는다(앱 1.1~)
    if (typeof bridge.setAlarmOwner === 'function') bridge.setAlarmOwner(!app.readOnly)
    renderAlarm()
    if (st.schedule && cfg.supabaseUrl && cfg.supabaseAnonKey) {
      bridge.setRemote(JSON.stringify({ url: cfg.supabaseUrl, anonKey: cfg.supabaseAnonKey, token: st.schedule.widget_token }))
    } else {
      bridge.setRemote('')
    }
  } catch (e) {
    console.warn('[교대온] 위젯에 전달하지 못함', e)
  }
}
