function getApiBase(){
	// If the page is served by FastAPI (/frontend/*), use the same origin.
	// If opened directly from disk (file://), fall back to the local dev API.
	if (window.location.origin && window.location.origin !== "null"){
		return window.location.origin
	}
	return "http://127.0.0.1:8000"
}

function apiUrl(path){
	return `${getApiBase()}${path}`
}

function escapeHtml(value){
	return String(value ?? "")
		.replaceAll("&","&amp;")
		.replaceAll("<","&lt;")
		.replaceAll(">","&gt;")
		.replaceAll("\"","&quot;")
		.replaceAll("'","&#39;")
}

const BOSS_MISSION_MINUTES=50
const AT_RISK_STREAK_THRESHOLD=1
const AT_RISK_WEEKLY_MINUTES=120

const CHILD_REPORT_PERIOD_LABELS={
	today:"Today",
	"7d":"Last 7 days",
	"30d":"Last 30 days"
}

const childReportState={}
const childMonitorSettings={}
let parentSecurityState={ has_pin:false, require_pin_for_reports:true }
let parentPinCache=sessionStorage.getItem("parent_pin_cache") || null

function isBossMission(mission){
	return Number(mission?.duration_minutes) >= BOSS_MISSION_MINUTES
}

function zoneForDifficulty(rawDifficulty){
	const difficulty=String(rawDifficulty || "").toLowerCase()
	if(difficulty==="hard"){
		return "hard"
	}
	if(difficulty==="medium"){
		return "medium"
	}
	return "easy"
}

function zoneLabel(zone){
	if(zone==="hard"){
		return "Hard Zone"
	}
	if(zone==="medium"){
		return "Medium Zone"
	}
	return "Easy Zone"
}

function getChildRiskStatus(dash, monitorSettings){
	if(!dash){
		return {
			atRisk:true,
			label:"At Risk",
			reason:"No progress data available yet."
		}
	}

	const streak=Number(dash.streak || 0)
	const weeklyMinutes=Number(dash.minutes_focused_week || 0)
	const minStreak=Number(monitorSettings?.min_streak ?? AT_RISK_STREAK_THRESHOLD)
	const minWeeklyMinutes=Number(monitorSettings?.min_weekly_minutes ?? AT_RISK_WEEKLY_MINUTES)
	const reasons=[]

	if(streak <= minStreak){
		reasons.push(`streak is ${streak} (target > ${minStreak})`)
	}
	if(weeklyMinutes < minWeeklyMinutes){
		reasons.push(`weekly focus is ${weeklyMinutes} min (target >= ${minWeeklyMinutes})`)
	}

	if(reasons.length===0){
		return {
			atRisk:false,
			label:"Stable",
			reason:"Streak and weekly focus are in a healthy range."
		}
	}

	return {
		atRisk:true,
		label:"At Risk",
		reason:`Needs attention: ${reasons.join(", ")}`
	}
}

function getChildReportPeriod(childId){
	return childReportState[childId] || "7d"
}

function getChildReportFilterButtonsHtml(childId, activePeriod){
	const periods=["today","7d","30d"]
	return `
		<div class="report-filters">
			${periods.map((period)=>{
				const activeClass=activePeriod===period ? " active" : ""
				const label=CHILD_REPORT_PERIOD_LABELS[period] || period
				return `<button class="ghost small report-filter${activeClass}" onclick="setChildReportPeriod(${childId}, '${period}')">${label}</button>`
			}).join("")}
		</div>
	`
}

async function loadParentSecurity(){
	const res=await authFetch("/parent/security",{ method:"GET" })
	if(!res.ok){
		return
	}
	parentSecurityState=await res.json()
	const pinRequiredInput=document.getElementById("parentPinRequired")
	if(pinRequiredInput){
		pinRequiredInput.value=parentSecurityState.require_pin_for_reports ? "yes" : "no"
	}
}

function clearParentPinCache(){
	parentPinCache=null
	sessionStorage.removeItem("parent_pin_cache")
}

async function ensureParentPin(){
	if(!parentSecurityState.require_pin_for_reports || !parentSecurityState.has_pin){
		return null
	}
	if(parentPinCache){
		return parentPinCache
	}

	const pin=prompt("Enter parent PIN to view protected child reports:")
	if(!pin){
		throw new Error("Parent PIN required")
	}

	const verifyRes=await authFetch("/parent/security/verify",{
		method:"POST",
		headers:{ "Content-Type":"application/json" },
		body:JSON.stringify({ pin:pin })
	})
	if(!verifyRes.ok){
		const msg=await readErrorBody(verifyRes)
		throw new Error(msg || "Invalid parent PIN")
	}
	parentPinCache=pin
	sessionStorage.setItem("parent_pin_cache", pin)
	return pin
}

async function saveParentSecurity(){
	const pin=document.getElementById("parentPin")?.value?.trim()
	const pinRequiredRaw=document.getElementById("parentPinRequired")?.value?.trim()?.toLowerCase() || "yes"
	const requirePin = pinRequiredRaw !== "no" && pinRequiredRaw !== "false" && pinRequiredRaw !== "0"
	const payload={
		require_pin_for_reports:requirePin
	}
	if(pin){
		payload.pin=pin
	}

	const res=await authFetch("/parent/security",{
		method:"PATCH",
		headers:{ "Content-Type":"application/json" },
		body:JSON.stringify(payload)
	})
	if(!res.ok){
		const msg=await readErrorBody(res)
		alert(`Save parent security failed (${res.status}): ${msg}`)
		return
	}
	const data=await res.json()
	parentSecurityState=data
	clearParentPinCache()
	if(document.getElementById("parentPin")){
		document.getElementById("parentPin").value=""
	}
	alert("Parent security saved")
}

async function verifyParentPinPrompt(){
	try{
		await ensureParentPin()
		alert("PIN verified for this browser session")
	}catch(err){
		alert(`PIN verification failed: ${err.message || String(err)}`)
	}
}

async function fetchChildMonitorSettings(childId){
	const res=await authFetch(`/parent/children/${childId}/monitor-settings`,{ method:"GET" })
	if(!res.ok){
		return null
	}
	return res.json()
}

async function saveChildThresholds(childId){
	const minStreak=Number(document.getElementById(`minStreak_${childId}`)?.value)
	const minWeeklyMinutes=Number(document.getElementById(`minWeekly_${childId}`)?.value)
	const payload={}
	if(Number.isFinite(minStreak)){
		payload.min_streak=Math.max(0,Math.floor(minStreak))
	}
	if(Number.isFinite(minWeeklyMinutes)){
		payload.min_weekly_minutes=Math.max(0,Math.floor(minWeeklyMinutes))
	}

	const res=await authFetch(`/parent/children/${childId}/monitor-settings`,{
		method:"PATCH",
		headers:{ "Content-Type":"application/json" },
		body:JSON.stringify(payload)
	})
	if(!res.ok){
		const msg=await readErrorBody(res)
		alert(`Save thresholds failed (${res.status}): ${msg}`)
		return
	}
	const data=await res.json()
	childMonitorSettings[childId]=data
	await loadChildren()
}

async function readErrorBody(res){
	try{
		const text=await res.text()
		if(text){
			try{
				const json=JSON.parse(text)
				if(json && typeof json === "object" && "detail" in json){
					const detail=json.detail
					if(typeof detail === "string"){
						return detail
					}
					return JSON.stringify(detail)
				}
			}catch{
				// not json
			}
		}
		return text || res.statusText
	}catch{
		return res.statusText
	}
}

function getAccessToken(){
	return localStorage.getItem("access_token")
}

function setAccessToken(token){
	localStorage.setItem("access_token",token)
}

function clearAuth(){
	localStorage.removeItem("access_token")
	localStorage.removeItem("user")
}

function authHeaders(extraHeaders){
	const token=getAccessToken()
	const headers=Object.assign({}, extraHeaders || {})
	if(token){
		headers["Authorization"]=`Bearer ${token}`
	}
	return headers
}

async function authFetch(path, options){
	const opts=Object.assign({}, options || {})
	opts.headers=authHeaders(opts.headers)
	const res=await fetch(apiUrl(path), opts)
	if(res.status===401){
		clearAuth()
	}
	return res
}

function showAuthForm(formType){
	const chooser=document.getElementById("authChooser")
	const signupForm=document.getElementById("signupForm")
	const loginForm=document.getElementById("loginForm")
	const backBtn=document.getElementById("backToChoicesBtn")

	if(!chooser || !signupForm || !loginForm || !backBtn){
		return
	}

	chooser.classList.add("hidden")
	backBtn.classList.remove("hidden")

	if(formType==="login"){
		loginForm.classList.remove("hidden")
		signupForm.classList.add("hidden")
		return
	}

	signupForm.classList.remove("hidden")
	loginForm.classList.add("hidden")
}

function showAuthChooser(){
	const chooser=document.getElementById("authChooser")
	const signupForm=document.getElementById("signupForm")
	const loginForm=document.getElementById("loginForm")
	const backBtn=document.getElementById("backToChoicesBtn")

	if(!chooser || !signupForm || !loginForm || !backBtn){
		return
	}

	chooser.classList.remove("hidden")
	signupForm.classList.add("hidden")
	loginForm.classList.add("hidden")
	backBtn.classList.add("hidden")
}

async function register(){
	const username=document.getElementById("reg_username")?.value?.trim()
	const email=document.getElementById("reg_email")?.value?.trim()
	const password=document.getElementById("reg_password")?.value

	if(!username || !email || !password){
		alert("Please enter username, email, and password")
		return
	}

	const res=await fetch(apiUrl("/auth/register"),{
		method:"POST",
		headers:{
			"Content-Type":"application/json"
		},
		body:JSON.stringify({
			username:username,
			email:email,
			password:password
		})
	})

	if(!res.ok){
		const msg=await readErrorBody(res)
		alert(`Register failed (${res.status}): ${msg}`)
		return
	}

	const data=await res.json()
	setAccessToken(data.access_token)
	localStorage.setItem("user",JSON.stringify(data.user))
	window.location="dashboard.html"
}

// Back-compat for the old button name.
async function createUser(){
	return register()
}

async function login(){
	const email=document.getElementById("login_email")?.value?.trim()
	const password=document.getElementById("login_password")?.value

	if(!email || !password){
		alert("Please enter email and password")
		return
	}

	const res=await fetch(apiUrl("/auth/login"),{
		method:"POST",
		headers:{
			"Content-Type":"application/json"
		},
		body:JSON.stringify({
			email:email,
			password:password
		})
	})

	if(!res.ok){
		const msg=await readErrorBody(res)
		alert(`Login failed (${res.status}): ${msg}`)
		return
	}

	const data=await res.json()
	setAccessToken(data.access_token)
	localStorage.setItem("user",JSON.stringify(data.user))
	window.location="dashboard.html"
}

function goMissions(){
	window.location="missions.html"
}

function goDashboard(){
	window.location="dashboard.html"
}

function logout(){
	if(timerInterval){
		clearInterval(timerInterval)
		timerInterval=null
	}
	if(breakTimerInterval){
		clearInterval(breakTimerInterval)
		breakTimerInterval=null
	}
	if(reentryInterval){
		clearInterval(reentryInterval)
		reentryInterval=null
	}
	stopNudgeCycle()
	stopReminderCycle()
	resetActiveSessionState()
	clearParentPinCache()
	clearAuth()
	localStorage.removeItem("mission_id")
	localStorage.removeItem("focus_session_id")
	window.location="index.html"
}

async function createMission(){
	const token=getAccessToken()
	if(!token){
		alert("Please login first")
		window.location="index.html"
		return
	}

	const title=document.getElementById("title")?.value?.trim()
	const description=document.getElementById("description")?.value?.trim() || ""
	const difficulty=document.getElementById("difficulty")?.value?.trim() || "easy"
	const durationMinutes=Number(document.getElementById("duration")?.value)
	const rewardXp=Number(document.getElementById("reward")?.value)

	if(!title || !Number.isFinite(durationMinutes) || !Number.isFinite(rewardXp)){
		alert("Please enter a title, duration, and reward")
		return
	}

	const res=await authFetch("/missions",{
		method:"POST",
		headers:{
			"Content-Type":"application/json"
		},
		body:JSON.stringify({
			title:title,
			description:description,
			duration_minutes:Math.max(1,Math.floor(durationMinutes)),
			reward_xp:Math.max(0,Math.floor(rewardXp)),
			difficulty:difficulty
		})
	})

	if(!res.ok){
		const msg=await readErrorBody(res)
		alert(`Create mission failed (${res.status}): ${msg}`)
		return
	}

	await res.json()
	await loadMissions()
}

let timerInterval=null
let focusDurationSeconds=25*60
let breakTimerInterval=null
let breakDurationSeconds=5*60
let nudgeInterval=null
let reentryInterval=null
let reminderInterval=null

let activeSessionId=null
let activeRemainingSeconds=0
let activePauseCount=0
let activeRecoveryCount=0
let activeStartTimestampMs=0
let activeReminderOptIn=false

const ADHD_NUDGES=[
	"Progress beats perfection. Keep moving.",
	"One sentence or one line is enough to continue.",
	"If your mind drifted, gently return to the next tiny step.",
	"Done is better than stuck. Keep the streak alive.",
	"You only need to win this minute."
]

function formatSeconds(totalSeconds){
	const minutes=Math.floor(totalSeconds/60)
	const seconds=totalSeconds%60
	return `${String(minutes).padStart(2,"0")}:${String(seconds).padStart(2,"0")}`
}

function formatShortDateTime(value){
	if(!value){
		return "n/a"
	}
	const d=new Date(value)
	if(Number.isNaN(d.getTime())){
		return String(value)
	}
	return d.toLocaleString(undefined,{
		month:"short",
		day:"numeric",
		hour:"2-digit",
		minute:"2-digit"
	})
}

function runtimeStorageKey(){
	return "focus_runtime_state"
}

function clearRuntimeState(){
	localStorage.removeItem(runtimeStorageKey())
}

function persistRuntimeState(){
	if(!activeSessionId || activeRemainingSeconds <= 0){
		clearRuntimeState()
		return
	}
	localStorage.setItem(runtimeStorageKey(), JSON.stringify({
		session_id:activeSessionId,
		mission_id:getCurrentMissionId(),
		remaining_seconds:activeRemainingSeconds,
		pause_count:activePauseCount,
		recovery_count:activeRecoveryCount,
		started_at_ms:activeStartTimestampMs,
		reminder_opt_in:activeReminderOptIn
	}))
}

function getRuntimeState(){
	try{
		const raw=localStorage.getItem(runtimeStorageKey())
		if(!raw){
			return null
		}
		const parsed=JSON.parse(raw)
		if(!parsed || typeof parsed !== "object"){
			return null
		}
		return parsed
	}catch{
		return null
	}
}

function resetActiveSessionState(){
	activeSessionId=null
	activeRemainingSeconds=0
	activePauseCount=0
	activeRecoveryCount=0
	activeStartTimestampMs=0
	activeReminderOptIn=false
	localStorage.removeItem("focus_session_id")
	clearRuntimeState()
}

function updateTimerControls(isRunning, isPaused){
	const startBtn=document.getElementById("startFocusBtn")
	const pauseBtn=document.getElementById("pauseFocusBtn")
	const resumeBtn=document.getElementById("resumeFocusBtn")
	const reentryBtn=document.getElementById("reentryBtn")
	const reminderBtn=document.getElementById("reminderBtn")
	if(startBtn){
		startBtn.disabled=isRunning
	}
	if(pauseBtn){
		pauseBtn.classList.toggle("hidden", !isRunning || isPaused)
	}
	if(resumeBtn){
		resumeBtn.classList.toggle("hidden", !isRunning || !isPaused)
	}
	if(reentryBtn){
		reentryBtn.classList.toggle("hidden", !isPaused)
	}
	if(reminderBtn){
		reminderBtn.textContent=activeReminderOptIn ? "Reminders On" : "Enable Reminders"
	}
}

function setReentryStatus(text, visible){
	const el=document.getElementById("reentryStatus")
	if(!el){
		return
	}
	if(text){
		el.textContent=text
	}
	el.classList.toggle("hidden", !visible)
}

function stopReminderCycle(){
	if(reminderInterval){
		clearInterval(reminderInterval)
		reminderInterval=null
	}
}

function startReminderCycle(){
	stopReminderCycle()
	reminderInterval=setInterval(()=>{
		if(!activeReminderOptIn || !activeSessionId || activeRemainingSeconds <= 0){
			return
		}
		if(document.hidden){
			if("Notification" in window && Notification.permission==="granted"){
				new Notification("Focus Buddy",{
					body:"Your focus session is active. Return for your next tiny step."
				})
			}else{
				setNudgeText("You stepped away. Come back for your next tiny step.")
			}
		}
	},90000)
}

async function enableFocusReminders(){
	activeReminderOptIn=true
	if("Notification" in window && Notification.permission==="default"){
		try{
			await Notification.requestPermission()
		}catch{
			// ignore
		}
	}
	startReminderCycle()
	updateTimerControls(Boolean(activeSessionId), timerInterval===null && Boolean(activeSessionId))
}

function getCurrentMissionId(){
	return Number(localStorage.getItem("mission_id"))
}

function missionScopedKey(prefix){
	const missionId=getCurrentMissionId()
	return `${prefix}_${missionId || "none"}`
}

function saveFocusIntent(){
	const input=document.getElementById("focusIntent")
	const status=document.getElementById("intentStatus")
	if(!input || !status){
		return
	}

	const intent=input.value.trim()
	if(!intent){
		status.textContent="Add a small target first."
		return
	}

	localStorage.setItem(missionScopedKey("focus_intent"), intent)
	status.textContent=`Intent locked: ${intent}`
}

function loadFocusIntent(){
	const input=document.getElementById("focusIntent")
	const status=document.getElementById("intentStatus")
	if(!input || !status){
		return
	}

	const savedIntent=localStorage.getItem(missionScopedKey("focus_intent"))
	if(!savedIntent){
		status.textContent="No intent saved yet."
		input.value=""
		return
	}

	input.value=savedIntent
	status.textContent=`Intent locked: ${savedIntent}`
}

function getDistractionItems(){
	try{
		const raw=localStorage.getItem(missionScopedKey("focus_distractions"))
		if(!raw){
			return []
		}
		const parsed=JSON.parse(raw)
		return Array.isArray(parsed) ? parsed : []
	}catch{
		return []
	}
}

function setDistractionItems(items){
	localStorage.setItem(
		missionScopedKey("focus_distractions"),
		JSON.stringify(items.slice(-12))
	)
}

function renderDistractions(){
	const list=document.getElementById("distractionList")
	const count=document.getElementById("distractionCount")
	if(!list || !count){
		return
	}

	const items=getDistractionItems()
	count.textContent=`Captured: ${items.length}`
	if(items.length===0){
		list.textContent="No distractions captured."
		return
	}

	list.innerHTML=items
		.map(item => `<div class="history-item distraction-item">- ${escapeHtml(item.text)}</div>`)
		.join("")
}

function addDistraction(){
	const input=document.getElementById("distractionInput")
	if(!input){
		return
	}

	const text=input.value.trim()
	if(!text){
		return
	}

	const items=getDistractionItems()
	items.push({
		text:text,
		at:new Date().toISOString()
	})
	setDistractionItems(items)
	input.value=""
	renderDistractions()
}

function setNudgeText(text){
	const nudgeEl=document.getElementById("nudgeText")
	if(!nudgeEl){
		return
	}
	nudgeEl.textContent=text
}

function stopNudgeCycle(){
	if(nudgeInterval){
		clearInterval(nudgeInterval)
		nudgeInterval=null
	}
}

function startNudgeCycle(){
	stopNudgeCycle()
	let idx=0
	setNudgeText(ADHD_NUDGES[idx])
	nudgeInterval=setInterval(()=>{
		idx=(idx+1)%ADHD_NUDGES.length
		setNudgeText(ADHD_NUDGES[idx])
	},70000)
}

function showBreakPanel(){
	const panel=document.getElementById("breakPanel")
	const timer=document.getElementById("breakTimer")
	const startBtn=document.getElementById("startBreakBtn")
	if(!panel || !timer || !startBtn){
		window.location="dashboard.html"
		return
	}

	panel.classList.remove("hidden")
	timer.textContent=formatSeconds(breakDurationSeconds)
	startBtn.disabled=false
	panel.scrollIntoView({ behavior:"smooth", block:"center" })
}

function startBreakTimer(){
	const timer=document.getElementById("breakTimer")
	const startBtn=document.getElementById("startBreakBtn")
	if(!timer || !startBtn){
		return
	}
	if(breakTimerInterval){
		return
	}

	startBtn.disabled=true
	let remaining=breakDurationSeconds
	timer.textContent=formatSeconds(remaining)

	breakTimerInterval=setInterval(()=>{
		remaining-=1
		timer.textContent=formatSeconds(Math.max(0,remaining))
		if(remaining<=0){
			clearInterval(breakTimerInterval)
			breakTimerInterval=null
			alert("Break complete. Ready for your next mission.")
			window.location="dashboard.html"
		}
	},1000)
}

function skipBreak(){
	if(breakTimerInterval){
		clearInterval(breakTimerInterval)
		breakTimerInterval=null
	}
	window.location="dashboard.html"
}

async function requestRecoveryCode(){
	const email=document.getElementById("recover_email")?.value?.trim()
	if(!email){
		alert("Enter your email first")
		return
	}
	const res=await fetch(apiUrl("/auth/recover/request"),{
		method:"POST",
		headers:{ "Content-Type":"application/json" },
		body:JSON.stringify({ email:email })
	})
	if(!res.ok){
		const msg=await readErrorBody(res)
		alert(`Recovery request failed (${res.status}): ${msg}`)
		return
	}
	const data=await res.json()
	if(data.dev_recovery_code){
		alert(`Recovery code (dev): ${data.dev_recovery_code}`)
	}else{
		alert("If the email exists, a recovery code was generated.")
	}
}

async function confirmRecoveryCode(){
	const email=document.getElementById("recover_email")?.value?.trim()
	const code=document.getElementById("recover_code")?.value?.trim()
	const newPassword=document.getElementById("recover_new_password")?.value
	if(!email || !code || !newPassword){
		alert("Enter email, code, and new password")
		return
	}
	const res=await fetch(apiUrl("/auth/recover/confirm"),{
		method:"POST",
		headers:{ "Content-Type":"application/json" },
		body:JSON.stringify({
			email:email,
			code:code,
			new_password:newPassword
		})
	})
	if(!res.ok){
		const msg=await readErrorBody(res)
		alert(`Password reset failed (${res.status}): ${msg}`)
		return
	}
	alert("Password updated. You can login now.")
}

function hideSessionRecoveryPanel(){
	const panel=document.getElementById("sessionRecoveryPanel")
	if(panel){
		panel.classList.add("hidden")
	}
}

function showSessionRecoveryPanel(){
	const panel=document.getElementById("sessionRecoveryPanel")
	if(panel){
		panel.classList.remove("hidden")
	}
}

function startFocusLoop(){
	const timerEl=document.getElementById("timer")
	updateTimerControls(true, false)
	startNudgeCycle()
	startReminderCycle()

	timerInterval=setInterval(async ()=>{
		activeRemainingSeconds-=1
		persistRuntimeState()
		if(timerEl){
			timerEl.textContent=formatSeconds(Math.max(0, activeRemainingSeconds))
		}
		if(activeRemainingSeconds>0){
			return
		}

		clearInterval(timerInterval)
		timerInterval=null
		stopNudgeCycle()
		stopReminderCycle()
		updateTimerControls(false, false)

		const plannedSeconds=Math.max(0, focusDurationSeconds)
		const actualSeconds=Math.max(1, plannedSeconds - Math.max(0, activeRemainingSeconds))
		const distractionCount=getDistractionItems().length

		const completeRes=await authFetch("/focus/complete",{
			method:"POST",
			headers:{ "Content-Type":"application/json" },
			body:JSON.stringify({
				session_id:activeSessionId,
				pause_count:activePauseCount,
				distraction_count:distractionCount,
				recovery_count:activeRecoveryCount,
				planned_seconds:plannedSeconds,
				actual_seconds:actualSeconds,
				reminder_opt_in:activeReminderOptIn
			})
		})

		if(!completeRes.ok){
			const msg=await readErrorBody(completeRes)
			alert(`Complete focus failed (${completeRes.status}): ${msg}`)
			setNudgeText("Session ended, but save failed. Try again.")
			return
		}

		const completeData=await completeRes.json()
		const totalReward=Number(completeData.total_reward_xp ?? completeData.reward_xp ?? 0)
		const bonusReward=Number(completeData.bonus_xp ?? 0)
		const bossMission=Boolean(completeData.boss_mission)
		const rewardNote=bossMission
			? `Realm boss defeated! +${totalReward} XP (+${bonusReward} boss bonus)`
			: `Mission cleared! +${totalReward} XP`

		alert(rewardNote)
		resetActiveSessionState()
		showBreakPanel()
	},1000)
}

async function startTimer(){
	if(timerInterval || activeSessionId){
		return
	}

	const token=getAccessToken()
	const missionId=getCurrentMissionId()

	if(!token){
		alert("Please login first")
		window.location="index.html"
		return
	}
	if(!missionId){
		alert("Please create a mission first")
		window.location="missions.html"
		return
	}

	const res=await authFetch("/focus/start",{
		method:"POST",
		headers:{ "Content-Type":"application/json" },
		body:JSON.stringify({ mission_id:missionId })
	})
	if(!res.ok){
		const msg=await readErrorBody(res)
		alert(`Start focus failed (${res.status}): ${msg}`)
		return
	}

	const data=await res.json()
	activeSessionId=Number(data.session_id)
	if(!activeSessionId){
		alert("Start focus failed: missing session id")
		return
	}

	activeRemainingSeconds=focusDurationSeconds
	activePauseCount=0
	activeRecoveryCount=0
	activeStartTimestampMs=Date.now()
	localStorage.setItem("focus_session_id",String(activeSessionId))
	persistRuntimeState()
	hideSessionRecoveryPanel()
	const timerEl=document.getElementById("timer")
	if(timerEl){
		timerEl.textContent=formatSeconds(activeRemainingSeconds)
	}
	startFocusLoop()
}

function pauseFocusSession(){
	if(!timerInterval || !activeSessionId){
		return
	}
	clearInterval(timerInterval)
	timerInterval=null
	activePauseCount+=1
	stopReminderCycle()
	setNudgeText("Paused. Take one breath, then resume.")
	updateTimerControls(true, true)
	persistRuntimeState()
}

function resumeFocusSession(){
	if(timerInterval || !activeSessionId){
		return
	}
	setReentryStatus("", false)
	persistRuntimeState()
	startFocusLoop()
}

function startReentryReset(){
	if(timerInterval || !activeSessionId){
		return
	}
	if(reentryInterval){
		return
	}
	activeRecoveryCount+=1
	let remaining=30
	setReentryStatus(`Re-entry reset: ${formatSeconds(remaining)}`, true)
	reentryInterval=setInterval(()=>{
		remaining-=1
		setReentryStatus(`Re-entry reset: ${formatSeconds(Math.max(0, remaining))}`, true)
		if(remaining<=0){
			clearInterval(reentryInterval)
			reentryInterval=null
			setReentryStatus("", false)
			resumeFocusSession()
		}
	},1000)
}

function resumeRecoveredSession(){
	const state=getRuntimeState()
	if(!state){
		hideSessionRecoveryPanel()
		return
	}
	activeSessionId=Number(state.session_id || 0)
	activeRemainingSeconds=Math.max(1, Number(state.remaining_seconds || focusDurationSeconds))
	activePauseCount=Number(state.pause_count || 0)
	activeRecoveryCount=Number(state.recovery_count || 0)
	activeStartTimestampMs=Number(state.started_at_ms || Date.now())
	activeReminderOptIn=Boolean(state.reminder_opt_in)

	const timerEl=document.getElementById("timer")
	if(timerEl){
		timerEl.textContent=formatSeconds(activeRemainingSeconds)
	}
	hideSessionRecoveryPanel()
	updateTimerControls(true, true)
}

function discardRecoveredSession(){
	stopNudgeCycle()
	stopReminderCycle()
	resetActiveSessionState()
	hideSessionRecoveryPanel()
	updateTimerControls(false, false)
	const timerEl=document.getElementById("timer")
	if(timerEl){
		timerEl.textContent=formatSeconds(focusDurationSeconds)
	}
}

function focusMission(missionId){
	localStorage.setItem("mission_id",String(missionId))
	window.location="focus.html"
}

async function loadMissions(){
	const root=document.getElementById("missionsRoot")
	if(!root){
		return
	}

	const token=getAccessToken()
	if(!token){
		window.location="index.html"
		return
	}

	const list=document.getElementById("missionList")
	if(list){
		list.textContent="Loading..."
	}

	const res=await authFetch("/missions",{ method:"GET" })
	if(!res.ok){
		const msg=await readErrorBody(res)
		alert(`Load missions failed (${res.status}): ${msg}`)
		return
	}

	const missions=await res.json()
	if(!list){
		return
	}

	if(!Array.isArray(missions) || missions.length===0){
		list.textContent="No missions yet"
		return
	}

	list.innerHTML=missions
		.map((m, index) => {
			const title=escapeHtml(m.title || "Untitled")
			const difficulty=escapeHtml(m.difficulty || "easy")
			const zone=zoneForDifficulty(m.difficulty)
			const boss=isBossMission(m)
			const routeLabel=index % 2 === 0 ? "Eastern Trail" : "Western Trail"
			const zoneTag=boss ? "Boss Zone" : zoneLabel(zone)
			const missionClasses=boss ? "item-card mission-node boss-node" : `item-card mission-node zone-${zone}`
			return `<article class="${missionClasses}">
				<p class="node-route">${routeLabel}</p>
				<p class="item-title">${title}</p>
				<p class="item-meta">${m.duration_minutes} min • ${m.reward_xp} XP • ${difficulty}</p>
				<div class="mission-tags">
					<span class="tag">${zoneTag}</span>
					${boss ? "<span class=\"tag boss\">Boss Fight</span>" : ""}
				</div>
				<button class="small" onclick="focusMission(${m.id})">Focus</button>
			</article>`
		})
		.join("")

	const selectedId=Number(localStorage.getItem("mission_id"))
	if(selectedId){
		const selected=missions.find(m => Number(m.id)===selectedId)
		if(!selected){
			localStorage.removeItem("mission_id")
		}
	}
}

async function loadDashboard(){
	const root=document.getElementById("dashboardRoot")
	if(!root){
		return
	}

	const token=getAccessToken()
	if(!token){
		window.location="index.html"
		return
	}

	const summaryRes=await authFetch("/dashboard/summary",{ method:"GET" })
	if(summaryRes.ok){
		const s=await summaryRes.json()

		const xpEl=document.getElementById("xp")
		if(xpEl){
			xpEl.textContent=`XP: ${s.xp}`
		}
		const levelEl=document.getElementById("level")
		if(levelEl){
			levelEl.textContent=`Level: ${s.level}`
		}
		const streakEl=document.getElementById("streak")
		if(streakEl){
			streakEl.textContent=`Streak: ${s.streak}`
		}
		const sessionsEl=document.getElementById("sessions")
		if(sessionsEl){
			sessionsEl.textContent=`Sessions: ${s.sessions_completed}`
		}
		const todayEl=document.getElementById("today")
		if(todayEl){
			todayEl.textContent=`Today: ${s.minutes_focused_today} min`
		}
		const weekEl=document.getElementById("week")
		if(weekEl){
			weekEl.textContent=`This week: ${s.minutes_focused_week} min`
		}
	}else{
		const msg=await readErrorBody(summaryRes)
		alert(`Dashboard failed (${summaryRes.status}): ${msg}`)
		if(summaryRes.status===401){
			window.location="index.html"
		}
	}

	await loadSettingsIntoForm()
	await loadPrivacySettings()
	await loadParentSecurity()
	await loadHistory()
	await loadChildren()
}

async function loadSettingsIntoForm(){
	const res=await authFetch("/me/settings",{ method:"GET" })
	if(!res.ok){
		return
	}
	const s=await res.json()
	const focusMinutes=document.getElementById("focusMinutes")
	const breakMinutes=document.getElementById("breakMinutes")
	if(focusMinutes){
		focusMinutes.value=String(s.focus_minutes)
	}
	if(breakMinutes){
		breakMinutes.value=String(s.break_minutes)
	}
}

async function saveSettings(){
	const focusMinutes=Number(document.getElementById("focusMinutes")?.value)
	const breakMinutes=Number(document.getElementById("breakMinutes")?.value)

	const payload={}
	if(Number.isFinite(focusMinutes)){
		payload.focus_minutes=Math.floor(focusMinutes)
	}
	if(Number.isFinite(breakMinutes)){
		payload.break_minutes=Math.floor(breakMinutes)
	}

	const res=await authFetch("/me/settings",{
		method:"PATCH",
		headers:{
			"Content-Type":"application/json"
		},
		body:JSON.stringify(payload)
	})

	if(!res.ok){
		const msg=await readErrorBody(res)
		alert(`Save settings failed (${res.status}): ${msg}`)
		return
	}

	const s=await res.json()
	alert(`Saved. Focus ${s.focus_minutes} min, break ${s.break_minutes} min`)
}

async function loadHistory(){
	const list=document.getElementById("historyList")
	if(!list){
		return
	}
	list.textContent="Loading..."

	const res=await authFetch("/focus/history?limit=10",{ method:"GET" })
	if(!res.ok){
		list.textContent=""
		return
	}

	const items=await res.json()
	if(!Array.isArray(items) || items.length===0){
		list.textContent="No focus sessions yet"
		return
	}

	list.innerHTML=items
		.map(i => {
			const title=escapeHtml(i.mission_title || "Mission")
			const status=i.completed ? "✅" : "⏳"
			const bossClass=Number(i.duration_minutes) >= BOSS_MISSION_MINUTES ? " boss-history" : ""
			const bossTag=Number(i.duration_minutes) >= BOSS_MISSION_MINUTES ? " • Boss" : ""
			return `<div class="history-item${bossClass}">${status} ${title} • ${i.duration_minutes} min • ${i.reward_xp} XP${bossTag} • pauses ${Number(i.pause_count || 0)} • distractions ${Number(i.distraction_count || 0)}</div>`
		})
		.join("")
}

async function createChild(){
	const username=document.getElementById("child_username")?.value?.trim()
	const email=document.getElementById("child_email")?.value?.trim()
	const password=document.getElementById("child_password")?.value

	if(!username || !email || !password){
		alert("Enter child username, email, and password")
		return
	}

	const res=await authFetch("/parent/children",{
		method:"POST",
		headers:{
			"Content-Type":"application/json"
		},
		body:JSON.stringify({
			username:username,
			email:email,
			password:password
		})
	})

	if(!res.ok){
		const msg=await readErrorBody(res)
		alert(`Add child failed (${res.status}): ${msg}`)
		return
	}

	document.getElementById("child_username").value=""
	document.getElementById("child_email").value=""
	document.getElementById("child_password").value=""

	await loadChildren()
}

async function loadChildren(){
	const root=document.getElementById("dashboardRoot")
	const list=document.getElementById("childrenList")
	if(!root || !list){
		return
	}

	list.textContent="Loading..."

	const res=await authFetch("/parent/children",{ method:"GET" })
	if(!res.ok){
		list.textContent=""
		return
	}

	const children=await res.json()
	if(!Array.isArray(children) || children.length===0){
		list.textContent="No linked children"
		return
	}

	let parentPinQuery=""
	try{
		const pin=await ensureParentPin()
		if(pin){
			parentPinQuery=`?pin=${encodeURIComponent(pin)}`
		}
	}catch(err){
		list.textContent="Parent PIN is required to load child dashboards."
		return
	}

	const summaries=await Promise.all(
		children.map(async (c)=>{
			const dashRes=await authFetch(`/parent/children/${c.id}/dashboard${parentPinQuery}`,{ method:"GET" })
			if(dashRes.status===401){
				clearParentPinCache()
			}
			const dash = dashRes.ok ? await dashRes.json() : null
			const settings=await fetchChildMonitorSettings(c.id)
			return { child:c, dash:dash, settings:settings }
		})
	)

	list.innerHTML=summaries
		.map(({child, dash, settings})=>{
			if(settings){
				childMonitorSettings[child.id]=settings
			}
			const title=escapeHtml(child.username || `#${child.id}`)
			const reportButtonHtml=`<button id="childReportBtn_${child.id}" class="ghost small" onclick="toggleChildReport(${child.id})">View Report</button>`
			const reportBodyHtml=`<div id="childReport_${child.id}" class="child-report hidden"></div>`
			const monitor=settings || childMonitorSettings[child.id] || { min_streak:AT_RISK_STREAK_THRESHOLD, min_weekly_minutes:AT_RISK_WEEKLY_MINUTES }
			const risk=getChildRiskStatus(dash, monitor)
			const riskBadgeClass=risk.atRisk ? "risk-badge" : "safe-badge"
			const riskBadgeHtml=`<span class="${riskBadgeClass}" title="${escapeHtml(risk.reason)}">${risk.label}</span>`
			const childHeader=`<div class="child-header"><p class="item-title">${title}</p>${riskBadgeHtml}</div>`
			const thresholdControls=`
				<div class="form-grid two-col compact-grid">
					<input id="minStreak_${child.id}" value="${Number(monitor.min_streak || 0)}" placeholder="min streak">
					<input id="minWeekly_${child.id}" value="${Number(monitor.min_weekly_minutes || 0)}" placeholder="min weekly min">
				</div>
				<div class="form-actions">
					<button class="small ghost" onclick="saveChildThresholds(${child.id})">Save Thresholds</button>
				</div>
			`
			if(!dash){
				return `<article class="item-card">
					${childHeader}
					<p class="item-meta">No dashboard data yet</p>
					${thresholdControls}
					<div class="form-actions">${reportButtonHtml}</div>
					${reportBodyHtml}
				</article>`
			}
			return `<article class="item-card">
				${childHeader}
				<p class="item-meta">XP ${dash.xp} • Level ${dash.level} • Streak ${dash.streak}</p>
				<p class="item-meta">Today ${dash.minutes_focused_today} min • Week ${dash.minutes_focused_week} min</p>
				${thresholdControls}
				<div class="form-actions">${reportButtonHtml}</div>
				${reportBodyHtml}
			</article>`
		})
		.join("")
}

async function toggleChildReport(childId){
	const reportEl=document.getElementById(`childReport_${childId}`)
	const buttonEl=document.getElementById(`childReportBtn_${childId}`)
	if(!reportEl || !buttonEl){
		return
	}

	if(!reportEl.classList.contains("hidden")){
		reportEl.classList.add("hidden")
		buttonEl.textContent="View Report"
		return
	}

	reportEl.classList.remove("hidden")
	buttonEl.textContent="Hide Report"
	await loadChildReport(childId, getChildReportPeriod(childId))
}

async function setChildReportPeriod(childId, period){
	childReportState[childId]=period
	const reportEl=document.getElementById(`childReport_${childId}`)
	if(!reportEl || reportEl.classList.contains("hidden")){
		return
	}
	await loadChildReport(childId, period)
}

async function loadChildReport(childId, period){
	const reportEl=document.getElementById(`childReport_${childId}`)
	if(!reportEl){
		return
	}

	const periodKey=String(period || "7d").toLowerCase()
	const filterButtons=getChildReportFilterButtonsHtml(childId, periodKey)
	const periodLabel=CHILD_REPORT_PERIOD_LABELS[periodKey] || "Selected period"
	reportEl.innerHTML=`
		${filterButtons}
		<p class="report-summary">Loading report for ${periodLabel.toLowerCase()}...</p>
	`

	let pinQuery=""
	try{
		const pin=await ensureParentPin()
		if(pin){
			pinQuery=`&pin=${encodeURIComponent(pin)}`
		}
	}catch(err){
		reportEl.innerHTML=`
			${filterButtons}
			<p class="report-summary">${escapeHtml(err.message || String(err))}</p>
		`
		return
	}

	const res=await authFetch(
		`/parent/children/${childId}/focus-history?period=${encodeURIComponent(periodKey)}&limit=30${pinQuery}`,
		{ method:"GET" }
	)
	if(!res.ok){
		const msg=await readErrorBody(res)
		if(res.status===401){
			clearParentPinCache()
		}
		reportEl.innerHTML=`
			${filterButtons}
			<p class="report-summary">Could not load report: ${escapeHtml(msg)}</p>
		`
		return
	}

	const sessions=await res.json()
	if(!Array.isArray(sessions) || sessions.length===0){
		reportEl.innerHTML=`
			${filterButtons}
			<p class="report-summary">No completed sessions in ${periodLabel.toLowerCase()}.</p>
		`
		return
	}

	const totalMinutes=sessions.reduce((sum,s)=>sum + Number(s.duration_minutes || 0),0)
	const totalXp=sessions.reduce((sum,s)=>sum + Number(s.reward_xp || 0),0)

	reportEl.innerHTML=`
		${filterButtons}
		<p class="report-summary">${periodLabel} • ${sessions.length} sessions • ${totalMinutes} min • ${totalXp} XP</p>
		${sessions.map(s => `
			<div class="report-row">
				<span>${escapeHtml(s.mission_title || "Mission")}</span>
				<span>${Number(s.duration_minutes || 0)} min • ${Number(s.reward_xp || 0)} XP • pauses ${Number(s.pause_count || 0)} • distractions ${Number(s.distraction_count || 0)} • ${formatShortDateTime(s.end_time)}</span>
			</div>
		`).join("")}
	`
}

function maybeShowRuntimeRecovery(){
	const runtime=getRuntimeState()
	const missionId=getCurrentMissionId()
	if(!runtime || Number(runtime.mission_id) !== Number(missionId)){
		hideSessionRecoveryPanel()
		return
	}
	if(Number(runtime.remaining_seconds || 0) <= 0){
		clearRuntimeState()
		hideSessionRecoveryPanel()
		return
	}
	showSessionRecoveryPanel()
}

async function initFocusPage(){
	const root=document.getElementById("focusRoot")
	if(!root){
		return
	}

	const token=getAccessToken()
	if(!token){
		window.location="index.html"
		return
	}

	const missionId=Number(localStorage.getItem("mission_id"))
	if(!missionId){
		window.location="missions.html"
		return
	}

	const settingsRes=await authFetch("/me/settings",{ method:"GET" })
	if(settingsRes.ok){
		const s=await settingsRes.json()
		const focusMinutes=Number(s.focus_minutes)
		const breakMinutes=Number(s.break_minutes)
		if(Number.isFinite(focusMinutes) && focusMinutes>0){
			focusDurationSeconds=Math.floor(focusMinutes)*60
		}
		if(Number.isFinite(breakMinutes) && breakMinutes>0){
			breakDurationSeconds=Math.floor(breakMinutes)*60
		}
	}

	const timerEl=document.getElementById("timer")
	if(timerEl){
		timerEl.textContent=formatSeconds(focusDurationSeconds)
	}

	const missionLabel=document.getElementById("focusMission")
	const focusMode=document.getElementById("focusMode")
	const focusPanel=document.getElementById("focusPanel")
	const startBtn=document.getElementById("startFocusBtn")
	const breakPanel=document.getElementById("breakPanel")
	if(breakPanel){
		breakPanel.classList.add("hidden")
	}
	updateTimerControls(false, false)
	setReentryStatus("", false)
	setNudgeText("Pick one tiny action and start there.")
	loadFocusIntent()
	renderDistractions()
	maybeShowRuntimeRecovery()
	if(missionLabel){
		// Try to show the mission title.
		const missionsRes=await authFetch("/missions",{ method:"GET" })
		if(missionsRes.ok){
			const missions=await missionsRes.json()
			const m = Array.isArray(missions) ? missions.find(x => Number(x.id)===missionId) : null
			if(m && m.title){
				missionLabel.textContent=`Mission: ${m.title}`
				if(isBossMission(m)){
					if(focusMode){
						focusMode.textContent="Boss mission: stay locked in for the full run."
					}
					if(focusPanel){
						focusPanel.classList.add("boss-panel")
					}
					if(startBtn){
						startBtn.textContent="Start Boss Run"
					}
				}else{
					if(focusMode){
						focusMode.textContent="Realm mission active"
					}
					if(focusPanel){
						focusPanel.classList.remove("boss-panel")
					}
					if(startBtn){
						startBtn.textContent="Start Focus"
					}
				}
			}
		}
	}
}

async function loadPrivacySettings(){
	const input=document.getElementById("retentionDays")
	if(!input){
		return
	}
	const res=await authFetch("/me/privacy",{ method:"GET" })
	if(!res.ok){
		return
	}
	const data=await res.json()
	input.value=String(data.retention_days)
}

async function savePrivacySettings(){
	const retentionDays=Number(document.getElementById("retentionDays")?.value)
	if(!Number.isFinite(retentionDays)){
		alert("Enter valid retention days")
		return
	}
	const res=await authFetch("/me/privacy",{
		method:"PATCH",
		headers:{ "Content-Type":"application/json" },
		body:JSON.stringify({ retention_days:Math.max(7, Math.floor(retentionDays)) })
	})
	if(!res.ok){
		const msg=await readErrorBody(res)
		alert(`Save privacy failed (${res.status}): ${msg}`)
		return
	}
	const data=await res.json()
	alert(`Retention set to ${data.retention_days} days`)
}

async function purgeOldData(){
	const sure=confirm("Delete focus sessions older than your retention setting?")
	if(!sure){
		return
	}
	const res=await authFetch("/me/privacy/purge",{ method:"POST" })
	if(!res.ok){
		const msg=await readErrorBody(res)
		alert(`Purge failed (${res.status}): ${msg}`)
		return
	}
	const data=await res.json()
	alert(`Deleted ${data.deleted_sessions} sessions`)
	await loadDashboard()
}

async function initAuthPage(){
	const root=document.getElementById("authRoot")
	if(!root){
		return
	}
	showAuthChooser()
}

document.addEventListener("DOMContentLoaded", ()=>{
	// Minimal page auto-initialization based on which page root exists.
	void initAuthPage()
	void loadDashboard()
	void loadMissions()
	void initFocusPage()
})
