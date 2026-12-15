import React, {useEffect, useMemo, useRef, useState} from "react";
import {
  Alert, Animated, BackHandler, Image, Linking, Pressable, SafeAreaView, ScrollView,
  StyleSheet, Text, TextInput, View
} from "react-native";
import type {TextInputProps} from "react-native";
import {StatusBar} from "expo-status-bar";
import DateTimePicker, {DateTimePickerEvent} from "@react-native-community/datetimepicker";
import SfaVault from "sfa-secure-store";

const PORTAL = "https://sfa-attendance-test.securefutureacademy24.workers.dev";
const C = {navy:"#122E56",blue:"#2459A6",teal:"#087F83",gold:"#D5B54A",ink:"#172B48",muted:"#667892",line:"#D8E2EF",bg:"#F2F6FB",white:"#FFFFFF",green:"#DDF3E8",red:"#FCE8E6"};
const today = () => new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Karachi",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const money = (minor:any) => "PKR "+(Number(minor||0)/100).toLocaleString("en-PK",{minimumFractionDigits:2,maximumFractionDigits:2});
const dateText = (value:any) => { if(!value)return "—"; const d=new Date(value+"T12:00:00"); return new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",year:"numeric"}).format(d); };

async function api(path:string,token:string|null,method="GET",body?:any){
  const response=await fetch(PORTAL+path,{method,headers:{...(token?{Authorization:"Bearer "+token}:{}),...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
  const data=await response.json().catch(()=>({}));
  if(!response.ok){
    if(response.status===404&&data.error==="Device endpoint unavailable.")throw new Error("This app endpoint is not available on the connected portal yet. Update the academy Worker, then reopen the app. If it continues, disconnect and pair the app again.");
    throw new Error(data.error||("Portal request failed ("+response.status+")"));
  }
  return data;
}
function Label({children}:{children:React.ReactNode}){return <Text style={styles.label}>{children}</Text>}
function Field({label,value,onChangeText,placeholder,keyboardType="default",...props}:{label:string;value:string;onChangeText:(value:string)=>void;placeholder?:string;keyboardType?:TextInputProps["keyboardType"]}&TextInputProps){
  return <View style={styles.field}><Label>{label}</Label><TextInput value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor="#8A99AD" keyboardType={keyboardType} style={styles.input} {...props}/></View>;
}
function DateField({label,value,onChange,mode="date"}:{label:string;value:string;onChange:(value:string)=>void;mode?:"date"|"month"}){
  const [open,setOpen]=useState(false);
  const parts=value.split("-").map(Number);
  const pickerDate=parts.length>=2&&parts[0]&&parts[1]?new Date(parts[0],parts[1]-1,parts[2]||1,12):new Date();
  const shown=value?(mode==="month"?new Intl.DateTimeFormat("en-GB",{month:"long",year:"numeric"}).format(pickerDate):dateText(value)):"Select date";
  const onChangePicker=(event:DateTimePickerEvent,date?:Date)=>{
    setOpen(false);
    if(event.type!=="set"||!date)return;
    const year=date.getFullYear(),month=String(date.getMonth()+1).padStart(2,"0"),day=String(date.getDate()).padStart(2,"0");
    onChange(mode==="month"?`${year}-${month}`:`${year}-${month}-${day}`);
  };
  return <View style={styles.field}><Label>{label}</Label><Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${shown}`} onPress={()=>setOpen(true)} style={styles.dateInput}><Text style={[styles.dateValue,!value&&styles.datePlaceholder]}>{shown}</Text><Text style={styles.dateIcon}>▦</Text></Pressable>{open&&<DateTimePicker value={pickerDate} mode="date" display="calendar" onChange={onChangePicker} maximumDate={new Date(2100,11,31)} minimumDate={new Date(2000,0,1)}/>}</View>;
}
function Action({title,onPress,kind="primary",disabled=false}:{title:string;onPress:()=>void;kind?:"primary"|"secondary"|"quiet"|"danger";disabled?:boolean}){
  return <Pressable disabled={disabled} onPress={onPress} style={[styles.button,kind==="secondary"&&styles.secondary,kind==="quiet"&&styles.quiet,kind==="danger"&&styles.danger,disabled&&styles.disabled]}><Text style={[styles.buttonText,kind==="secondary"&&styles.secondaryText,kind==="quiet"&&styles.quietText]}>{title}</Text></Pressable>;
}
function Card({children}:{children:React.ReactNode}){return <View style={styles.card}>{children}</View>}
function Status({children,error}:{children:React.ReactNode;error?:boolean}){return children?<Text style={[styles.status,error&&styles.error]}>{children}</Text>:null}

export default function App(){
  const [ready,setReady]=useState(false),[token,setToken]=useState<string|null>(null),[code,setCode]=useState(""),[screen,setScreen]=useState("home"),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const [roster,setRoster]=useState<any>({teachers:[],students:[],classes:[],testClasses:[]}),[rosterLoaded,setRosterLoaded]=useState(false);
  const [attDate,setAttDate]=useState(today()),[teacherId,setTeacherId]=useState(""),[attendance,setAttendance]=useState<any[]>([]),[attMarks,setAttMarks]=useState<any>({}),[attSubmitted,setAttSubmitted]=useState(false);
  const [testDate,setTestDate]=useState(""),[testClass,setTestClass]=useState(""),[testSubject,setTestSubject]=useState(""),[testInfo,setTestInfo]=useState<any>(null),[testValues,setTestValues]=useState<any>({}),[testTotal,setTestTotal]=useState(""),[review,setReview]=useState<any>(null);
  const [feeMonth,setFeeMonth]=useState(today().slice(0,7)),[fees,setFees]=useState<any>(null),[feeFilter,setFeeFilter]=useState("");
  const [feeStudent,setFeeStudent]=useState<any>(null),[feeAmount,setFeeAmount]=useState(""),[feeStart,setFeeStart]=useState(today());
  const [staffInfo,setStaffInfo]=useState<any>(null),[staffTeacher,setStaffTeacher]=useState(""),[staffKind,setStaffKind]=useState("absence"),[staffDay,setStaffDay]=useState(today()),[staffTime,setStaffTime]=useState(""),[staffNote,setStaffNote]=useState("");
  const [draftDate,setDraftDate]=useState(today()),[draftKind,setDraftKind]=useState("absences"),[drafts,setDrafts]=useState<any[]>([]);
  const [pairCode,setPairCode]=useState("");
  const fade=useRef(new Animated.Value(0)).current,scale=useRef(new Animated.Value(.94)).current;

  useEffect(()=>{
    let mounted=true;
    Animated.parallel([Animated.timing(fade,{toValue:1,duration:1200,useNativeDriver:true}),Animated.timing(scale,{toValue:1,duration:1200,useNativeDriver:true})]).start();
    (async()=>{try{const saved=await SfaVault.getToken();if(mounted&&saved)setToken(saved);}catch{}finally{setTimeout(()=>{if(mounted)setReady(true);},1200);}})();
    return()=>{mounted=false;};
  },[]);
  useEffect(()=>{if(token)void loadRoster();},[token]);
  useEffect(()=>{if(screen==="fees"&&token)void loadFees();if(screen==="staff"&&token)void loadStaff();},[screen,feeMonth,staffTeacher,token]);
  useEffect(()=>{if(screen==="attendance"&&token&&rosterLoaded&&teacherId)void loadAttendance();},[screen,token,rosterLoaded,teacherId,attDate]);
  useEffect(()=>{
    const subscription=BackHandler.addEventListener("hardwareBackPress",()=>{
      if(!ready||!token||screen==="home")return false;
      setMessage("");setScreen(screen==="feeEdit"?"fees":"home");return true;
    });
    return()=>subscription.remove();
  },[ready,token,screen]);
  const activeTeachers=useMemo<any[]>(()=>roster.teachers.filter((t:any)=>t.active!==0),[roster.teachers]);
  const show=(name:string)=>{setMessage("");setScreen(name);};
  async function loadRoster(){
    try{const data=await api("/portal/api/device/owner/roster",token);setRoster(data);if(!teacherId&&data.teachers?.[0])setTeacherId(data.teachers[0].id);if(!staffTeacher&&data.teachers?.[0])setStaffTeacher(data.teachers[0].id);}
    catch(e){setMessage(String(e));}finally{setRosterLoaded(true);}
  }
  async function pair(){
    if(!/^\\d{8}$/.test(code)){setMessage("Enter the 8-digit pairing code from the website.");return;}
    setBusy(true);setMessage("");
    try{const data=await api("/portal/api/device/pair",null,"POST",{code,label:"SFA Owner Companion"});await SfaVault.setToken(data.token);setToken(data.token);setCode("");setMessage("Phone paired with the owner portal.");}
    catch(e){setMessage(String(e));}finally{setBusy(false);}
  }
  async function unpair(){
    try{await api("/portal/api/device/disconnect",token,"POST",{});}catch{}
    try{await SfaVault.deleteToken();}catch{}
    setToken(null);setRoster({teachers:[],students:[],classes:[],testClasses:[]});setScreen("home");setMessage("This phone has been disconnected.");
  }
  async function loadAttendance(){
    if(!attDate||!teacherId){setMessage("Choose an attendance date and teacher.");return;}
    setBusy(true);setMessage("");
    try{
      const data=await api("/portal/api/device/owner/attendance?"+new URLSearchParams({date:attDate,teacherId}),token);
      const listed=data.students?.length?data.students:roster.students.filter((s:any)=>s.teacher_id===teacherId&&s.active!==0);
      const selected=Object.fromEntries(data.marks||[]);
      for(const student of listed)if(!selected[student.id])selected[student.id]="";
      setAttendance(listed);setAttMarks(selected);setAttSubmitted(Boolean(data.submitted));setMessage(data.submitted?"Saved attendance loaded.":"Mark each student, then submit the complete list.");
    }catch(e){setMessage(String(e));}finally{setBusy(false);}
  }
  async function saveAttendance(){
    if(attendance.some(s=>!attMarks[s.id])){setMessage("Mark every student Present, Absent or Leave before submitting.");return;}
    setBusy(true);try{await api("/portal/api/device/owner/attendance",token,"POST",{date:attDate,teacherId,marks:attendance.map(s=>[s.id,attMarks[s.id]])});setAttSubmitted(true);setMessage("Attendance saved.");}
    catch(e){setMessage(String(e));}finally{setBusy(false);}
  }
  async function loadTest(){
    if(!testDate||!testClass||!testSubject){setMessage("Select a date, class and subject.");return;}
    setBusy(true);try{
      const data=await api("/portal/api/device/owner/tests?"+new URLSearchParams({date:testDate,className:testClass,subjectId:testSubject}),token);
      setTestInfo(data);setTestTotal(String(data.test?.totalMarks||""));
      setTestValues(Object.fromEntries((data.students||[]).map((student:any)=>[student.id,data.marks?.[student.id]??""])));
      setMessage((data.students||[]).length+" enrolled students loaded. Empty marks stay blank.");}
    catch(e){setMessage(String(e));}finally{setBusy(false);}
  }
  async function loadTestOptions(){
    setBusy(true);
    try{const query=new URLSearchParams();if(testDate)query.set("date",testDate);if(testClass)query.set("className",testClass);const data=await api("/portal/api/device/owner/tests?"+query,token);setTestInfo(data);setTestSubject("");setMessage("Select a subject, enter total marks, then load students.");}
    catch(e){setMessage(String(e));}finally{setBusy(false);}
  }
  async function saveTest(){
    if(!testInfo?.students?.length||!testDate||!testClass||!testSubject||!testTotal){setMessage("Load a test list and enter its total marks.");return;}
    setBusy(true);try{
      const marks=testInfo.students.map((student:any)=>[student.id,testInfo.absences?.[student.id]?0:(testValues[student.id]??""),Boolean(testInfo.absences?.[student.id])]);
      await api("/portal/api/device/owner/tests",token,"PUT",{date:testDate,className:testClass,subjectId:testSubject,totalMarks:Number(testTotal),marks});
      setMessage("Test marks saved.");await loadTest();}
    catch(e){setMessage(String(e));}finally{setBusy(false);}
  }
  async function loadReview(){
    if(!testDate){setMessage("Choose the test date to review.");return;}
    setBusy(true);try{const query=new URLSearchParams({date:testDate});if(testClass)query.set("className",testClass);const data=await api("/portal/api/device/owner/tests/review?"+query,token);setReview(data);setMessage("Test marks review loaded.");}
    catch(e){setMessage(String(e));}finally{setBusy(false);}
  }
  async function loadFees(){
    try{setFees(await api("/portal/api/device/owner/finance?month="+encodeURIComponent(feeMonth),token));}
    catch(e){setMessage(String(e));}
  }
  async function saveFeeSchedule(student:any,amount:string,start:string){
    setBusy(true);try{await api("/portal/api/device/owner/finance",token,"PUT",{action:"schedule",studentId:student.id,monthlyAmount:amount,cycleStart:start});setMessage("Monthly fee plan saved.");await loadFees();setScreen("fees");}
    catch(e){setMessage(String(e));}finally{setBusy(false);}
  }
  async function markFee(student:any,period:any,paid:boolean){
    setBusy(true);try{await api("/portal/api/device/owner/finance",token,"PUT",{action:paid?"mark-paid":"mark-unpaid",studentId:student.id,periodStart:period.start,periodEnd:period.end,paidAt:today()});setMessage(paid?"Full fee period marked paid.":"Period marked unpaid.");await loadFees();}
    catch(e){setMessage(String(e));}finally{setBusy(false);}
  }
  async function loadStaff(){
    try{setStaffInfo(await api("/portal/api/device/owner/teacher-attendance"+(staffTeacher?"?teacherId="+encodeURIComponent(staffTeacher):""),token));}
    catch(e){setMessage(String(e));}
  }
  async function saveStaffRecord(){
    if(!staffTeacher||!staffDay){setMessage("Choose a teacher and date.");return;}
    setBusy(true);try{await api("/portal/api/device/owner/teacher-attendance",token,"PUT",{action:"save",teacherId:staffTeacher,kind:staffKind,day:staffDay,time:staffKind==="late"?staffTime:"",note:staffNote});setMessage("Teacher record saved.");setStaffNote("");await loadStaff();}
    catch(e){setMessage(String(e));}finally{setBusy(false);}
  }
  async function loadDrafts(){
    setBusy(true);try{const result=await api("/portal/api/device/drafts?"+new URLSearchParams({date:draftDate,kind:draftKind}),token);setDrafts(result.drafts||[]);setMessage(result.reason||((result.drafts||[]).length+" drafts ready. Review each message before sending in WhatsApp."));}
    catch(e){setMessage(String(e));setDrafts([]);}finally{setBusy(false);}
  }
  function openDraft(url:string){if(url)Linking.openURL(url).catch(e=>setMessage(String(e)));}
  function errorStatus(){return <Status error>{message}</Status>;}
  function fieldSelect(label:string,value:string,setter:(value:string)=>void,items:any[],placeholder?:string){
    return <View style={styles.field}><Label>{label}</Label><View style={styles.chips}>{placeholder&&<Action title={placeholder} kind={value?"quiet":"primary"} onPress={()=>setter("")}/ >}{items.map(item=><Action key={item.value} title={item.label} kind={value===item.value?"primary":"quiet"} onPress={()=>setter(item.value)}/>)}</View></View>;
  }
  function screenTitle(title:string,sub:string){return <View style={styles.screenTitle}><Text style={styles.h1}>{title}</Text><Text style={styles.sub}>{sub}</Text></View>}
  function goHome(){setMessage("");setScreen("home");}

  if(!ready)return <SafeAreaView style={styles.splash}><StatusBar style="light"/><Animated.View style={{opacity:fade,transform:[{scale}]}}><Image source={require("./assets/academy-logo.jpg")} style={styles.splashLogo}/></Animated.View><Text style={styles.splashName}>Secure Future Academy</Text><Text style={styles.splashCaption}>Academy Portal</Text><View style={styles.loadingTrack}><Animated.View style={[styles.loadingLine,{opacity:fade}]}/></View></SafeAreaView>;

  const header=<View style={styles.header}><Image source={require("./assets/academy-logo.jpg")} style={styles.logo}/><View style={{flex:1}}><Text style={styles.brand}>Secure Future Academy</Text><Text style={styles.tagline}>Owner companion</Text></View>{token?<Pressable onPress={unpair} style={styles.signOut}><Text style={styles.signOutText}>Disconnect</Text></Pressable>:null}</View>;
  const home=<><View style={styles.welcome}><Text style={styles.h1}>Owner dashboard</Text><Text style={styles.sub}>Quick academy actions, in one place.</Text></View><View style={styles.grid}>
    {[
      ["✓","Quick attendance","Mark or correct a class list","attendance"],
      ["▤","Test marks entry","Enter or update a subject list","testEntry"],
      ["◉","Test marks review","See marks, absent and blank rows","testReview"],
      ["₨","Fee check & payment","Check monthly collection and periods","fees"],
      ["◷","Teacher absence & late","Record and review staff attendance","staff"],
      ["✉","WhatsApp drafts","Absent, leave, missing-attendance and fee drafts","drafts"]
    ].map(([icon,title,desc,id])=><Pressable key={id} onPress={()=>{show(id);if(id==="testEntry")setTestInfo(null);if(id==="testReview")setReview(null);if(id==="drafts")void loadDrafts();}} style={styles.quickCard}><Text style={styles.quickIcon}>{icon}</Text><Text style={styles.quickTitle}>{title}</Text><Text style={styles.quickDesc}>{desc}</Text><Text style={styles.cardArrow}>Open  ›</Text></Pressable>)}</View></>;

  let body=null;
  if(!token){
    body=<View style={styles.pairWrap}><Text style={styles.h1}>Connect your owner phone</Text><Text style={styles.sub}>In the website open Messages → Pair owner Android phone. Enter the temporary 8-digit code here.</Text><Field label="Pairing code" value={code} onChangeText={v=>setCode(v.replace(/\D/g,"").slice(0,8))} placeholder="8 digits" keyboardType="number-pad" maxLength={8}/><Action title={busy?"Pairing…":"Pair phone"} onPress={pair} disabled={busy}/><Status error>{message}</Status></View>;
  }else if(screen==="home"){body=home;}
  else if(screen==="attendance"){
    body=<>{screenTitle("Quick attendance","Select a date and teacher, then mark every student.")}<View style={styles.row}><DateField label="Date" value={attDate} onChange={setAttDate}/><Action title="Load list" onPress={loadAttendance} disabled={busy}/></View>{fieldSelect("Teacher",teacherId,setTeacherId,activeTeachers.map(t=>({value:t.id,label:t.name})))}{errorStatus()}{attendance.map(student=><Card key={student.id}><View style={styles.studentLine}><Text style={styles.studentName}>{student.name}</Text><Text style={styles.studentClass}>{student.class_name}</Text></View><View style={styles.chips}>{[["P","Present"],["A","Absent"],["L","Leave"]].map(([key,label])=><Action key={key} title={label} kind={attMarks[student.id]===key?"primary":"quiet"} onPress={()=>setAttMarks({...attMarks,[student.id]:key})}/>)}</View></Card>)}{attendance.length>0&&<Action title={busy?"Saving…":attSubmitted?"Save correction":"Submit attendance"} onPress={saveAttendance} disabled={busy}/>}<Action title="Back to dashboard" kind="quiet" onPress={goHome}/></>;
  }else if(screen==="testEntry"){
    const classes=(testInfo?.classes||roster.testClasses||[]);
    const subjects=testInfo?.subjects||[];
    body=<>{screenTitle("Quick test marks entry","Set the date, class, subject and total. Blank rows remain unsubmitted.")}<DateField label="Test date" value={testDate} onChange={(v:string)=>{setTestDate(v);setTestInfo(null);}}/>{fieldSelect("Class or section",testClass,setTestClass,(classes||[]).map((v:string)=>({value:v,label:v})),"Choose class")}<Action title="Load subjects" kind="secondary" onPress={loadTestOptions} disabled={busy}/>{fieldSelect("Subject",testSubject,setTestSubject,subjects.map((s:any)=>({value:s.id,label:s.name})),"Choose subject")}<View style={styles.row}><Field label="Total marks" value={testTotal} onChangeText={setTestTotal} placeholder="e.g. 50" keyboardType="decimal-pad"/><Action title="Load students" onPress={loadTest} disabled={busy}/></View>{errorStatus()}{testInfo?.students?.map((student:any)=><Card key={student.id}><View style={styles.studentLine}><View style={{flex:1}}><Text style={styles.studentName}>{student.name}</Text><Text style={styles.studentClass}>{student.className||student.class_name}</Text></View><Action title={testInfo.absences?.[student.id]?"Absent ✓":"Mark absent"} kind={testInfo.absences?.[student.id]?"danger":"quiet"} onPress={()=>setTestInfo({...testInfo,absences:{...testInfo.absences,[student.id]:!testInfo.absences?.[student.id]}})}/></View><Field label="Obtained marks" value={String(testValues[student.id]??"")} onChangeText={(v:string)=>setTestValues({...testValues,[student.id]:v})} placeholder={"0 to "+testTotal} keyboardType="decimal-pad" editable={!testInfo.absences?.[student.id]}/></Card>)}{testInfo?.students?.length>0&&<Action title={busy?"Saving…":"Save test list"} onPress={saveTest} disabled={busy}/>}<Action title="Back to dashboard" kind="quiet" onPress={goHome}/></>;
  }else if(screen==="testReview"){
    body=<>{screenTitle("Quick test marks review","Inspect one date, including absent and blank students.")}<DateField label="Test date" value={testDate} onChange={setTestDate}/>{fieldSelect("Class or section (optional)",testClass,setTestClass,(roster.testClasses||[]).map((v:string)=>({value:v,label:v})),"All test classes")}<Action title="Load review" onPress={loadReview} disabled={busy}/>{errorStatus()}{review?.availableLists?.map((item:any)=><Card key={item.className+item.subjectId}><Text style={styles.studentName}>{item.className} · {item.subjectName}</Text><Text style={styles.studentClass}>{item.studentCount} students · {item.hasSavedTest?"List submitted":"No list submitted"}</Text></Card>)}{review?.records?.map((item:any)=><Card key={item.studentId+item.subjectId}><View style={styles.studentLine}><Text style={styles.studentName}>{item.studentName}</Text><Text style={styles.studentClass}>{item.className} · {item.subjectName}</Text></View><Text style={styles.detail}>{item.status==="absent"?"Absent":item.status==="blank"?"Blank":String(item.obtained)+" / "+item.totalMarks}</Text><Text style={styles.studentClass}>Entered by {item.enteredByName||"—"} · {item.enteredAt||"—"}</Text></Card>)}<Action title="Back to dashboard" kind="quiet" onPress={goHome}/></>;
  }else if(screen==="fees"){
    const students=(fees?.students||[]).filter((s:any)=>(!feeFilter||s.className===feeFilter));
    body=<>{screenTitle("Fees","Monthly collection, individual cycles and due payments.")}<DateField label="Collection month" value={feeMonth} onChange={setFeeMonth} mode="month"/><View style={styles.kpis}><Card><Text style={styles.metric}>{money(fees?.summary?.collectionMinor)}</Text><Text style={styles.studentClass}>Collected this month</Text></Card><Card><Text style={styles.metric}>{fees?.summary?.dueStudents||0}</Text><Text style={styles.studentClass}>Students with past-due fees</Text></Card></View>{fieldSelect("Class filter",feeFilter,setFeeFilter,(fees?.students||[]).map((s:any)=>s.className).filter((v:string,i:number,a:string[])=>a.indexOf(v)===i).map((v:string)=>({value:v,label:v})),"All classes")}{errorStatus()}{students.map((student:any)=><Card key={student.id}><View style={styles.studentLine}><View style={{flex:1}}><Text style={styles.studentName}>{student.name}</Text><Text style={styles.studentClass}>{student.className} · {student.feeEnabled?money(student.amountMinor)+"/month":"Fee plan not set"}</Text></View><Action title={student.feeEnabled?"Edit plan":"Set plan"} kind="quiet" onPress={()=>{setFeeStudent(student);setFeeAmount(student.feeEnabled?(student.amountMinor/100).toFixed(2):"");setFeeStart(student.cycleStart||today());show("feeEdit");}}/></View>{student.feeEnabled&&student.periods.map((period:any)=><View key={period.start} style={styles.period}><View style={{flex:1}}><Text style={styles.detail}>{dateText(period.start)} to {dateText(period.end)}</Text><Text style={styles.studentClass}>{money(period.amountMinor)} · {period.paid?"Paid "+dateText(period.paidAt):"Unpaid"}</Text></View><Action title={period.paid?"Undo":"Mark paid"} kind={period.paid?"danger":"secondary"} onPress={()=>markFee(student,period,!period.paid)}/></View>)}</Card>)}<Action title="Back to dashboard" kind="quiet" onPress={goHome}/></>;
  }else if(screen==="feeEdit"){
    body=<>{screenTitle(feeStudent?.feeEnabled?"Edit fee plan":"Set monthly fee","Each cycle runs from its start date to the same date in the next month.")}<Card><Text style={styles.studentName}>{feeStudent?.name} · {feeStudent?.className}</Text><Field label="Monthly fee (PKR)" value={feeAmount} onChangeText={setFeeAmount} placeholder="e.g. 3000" keyboardType="decimal-pad"/><DateField label="First period start date" value={feeStart} onChange={setFeeStart}/><Text style={styles.studentClass}>Short months end on their last calendar day. Payments cover a complete period.</Text><Action title={busy?"Saving…":"Save fee plan"} onPress={()=>feeStudent&&saveFeeSchedule(feeStudent,feeAmount,feeStart)} disabled={busy}/></Card><Action title="Cancel" kind="quiet" onPress={()=>show("fees")}/></>;
  }else if(screen==="staff"){
    const counts=staffInfo?.counts?.[staffTeacher]||{absence:0,late:0};
    body=<>{screenTitle("Teacher attendance","Record staff absences or late arrivals and review counts.")}{fieldSelect("Teacher",staffTeacher,setStaffTeacher,activeTeachers.map((t:any)=>({value:t.id,label:t.name})))}<View style={styles.kpis}><Card><Text style={styles.metric}>{counts.absence}</Text><Text style={styles.studentClass}>Absences this reset period</Text></Card><Card><Text style={styles.metric}>{counts.late}</Text><Text style={styles.studentClass}>Late arrivals this reset period</Text></Card></View><View style={styles.chips}>{[["absence","Absent"],["late","Late arrival"]].map(([v,l])=><Action key={v} title={l} kind={staffKind===v?"primary":"quiet"} onPress={()=>setStaffKind(v)}/>)}</View><DateField label="Date" value={staffDay} onChange={setStaffDay}/>{staffKind==="late"&&<Field label="Arrival time (24-hour)" value={staffTime} onChangeText={setStaffTime} placeholder="08:15"/>}<Field label="Note (optional)" value={staffNote} onChangeText={setStaffNote} placeholder="Add a short note"/><Action title="Save staff record" onPress={saveStaffRecord} disabled={busy}/>{errorStatus()}{(staffInfo?.records||[]).map((row:any)=><Card key={row.id}><Text style={styles.studentName}>{row.teacherName} · {row.kind==="late"?"Late arrival":"Absent"}</Text><Text style={styles.studentClass}>{dateText(row.day)}{row.time?" · "+row.time:""}{row.note?" · "+row.note:""}</Text></Card>)}<Action title="Back to dashboard" kind="quiet" onPress={goHome}/></>;
  }else if(screen==="drafts"){
    body=<>{screenTitle("WhatsApp drafts","Open one prepared chat at a time. Review and send manually in WhatsApp.")}<DateField label="Date" value={draftDate} onChange={setDraftDate}/>{fieldSelect("Draft type",draftKind,setDraftKind,[{value:"absences",label:"Absent / leave students"},{value:"reminders",label:"Teachers missing attendance"},{value:"fees",label:"Fees past deadline"}])}<Action title={busy?"Preparing…":"Prepare drafts"} onPress={loadDrafts} disabled={busy}/>{errorStatus()}{drafts.map(item=><Card key={item.id}><View style={styles.studentLine}><Text style={styles.studentName}>{item.name}</Text><Text style={styles.studentClass}>{item.phone||"No WhatsApp number"}</Text></View><Text style={styles.detail}>{item.text}</Text>{item.issue?<Text style={styles.error}>{item.issue}</Text>:<Action title="Open WhatsApp draft" kind="secondary" onPress={()=>openDraft(item.url)}/>}</Card>)}<Action title="Back to dashboard" kind="quiet" onPress={goHome}/></>;
  }

  return <SafeAreaView style={styles.safe}><StatusBar style="light"/>{header}<ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
    {token&&screen!=="home"&&<Action title="‹  Dashboard" kind="quiet" onPress={goHome}/>}
    {body}
    {token&&<View style={styles.footer}><Text style={styles.footerText}>Secure Future Academy · Hadi Town, Defence Road, Sialkot</Text><Text style={styles.footerText}>03095219898 · Academy Portal</Text></View>}
  </ScrollView></SafeAreaView>;
}

const styles=StyleSheet.create({
  safe:{flex:1,backgroundColor:C.bg},splash:{flex:1,backgroundColor:C.navy,alignItems:"center",justifyContent:"center"},
  splashLogo:{width:124,height:124,borderRadius:62,borderWidth:4,borderColor:C.gold,marginBottom:22},splashName:{fontSize:22,fontWeight:"800",color:C.white},splashCaption:{fontSize:14,color:"#D7E4F5",marginTop:6},
  loadingTrack:{height:4,width:120,borderRadius:6,backgroundColor:"#355477",marginTop:28,overflow:"hidden"},loadingLine:{height:4,width:80,backgroundColor:C.gold,borderRadius:6},
  header:{backgroundColor:C.navy,minHeight:78,paddingHorizontal:16,paddingVertical:12,flexDirection:"row",alignItems:"center",gap:12,borderBottomWidth:3,borderBottomColor:C.teal},
  logo:{width:50,height:50,borderRadius:25,borderWidth:2,borderColor:C.gold},brand:{color:C.white,fontSize:17,fontWeight:"800"},tagline:{color:"#D4E1F3",fontSize:12,marginTop:3},signOut:{borderWidth:1,borderColor:"#9CB4D2",borderRadius:12,paddingHorizontal:12,paddingVertical:9},signOutText:{color:C.white,fontWeight:"700",fontSize:12},
  page:{padding:16,gap:14,paddingBottom:34},welcome:{paddingVertical:8},h1:{fontSize:25,fontWeight:"800",color:C.ink},sub:{fontSize:14,color:C.muted,lineHeight:21,marginTop:5},screenTitle:{marginVertical:4},
  grid:{flexDirection:"row",flexWrap:"wrap",gap:10},quickCard:{backgroundColor:C.white,borderWidth:1,borderColor:C.line,borderRadius:18,padding:15,width:"48%",minHeight:150,flexGrow:1,shadowColor:"#344968",shadowOpacity:.06,shadowRadius:10,elevation:2},quickIcon:{fontSize:25,color:C.teal,fontWeight:"800"},quickTitle:{fontSize:15,fontWeight:"800",color:C.ink,marginTop:9},quickDesc:{fontSize:12,color:C.muted,marginTop:4,lineHeight:17},cardArrow:{fontSize:12,color:C.blue,fontWeight:"700",marginTop:11},
  card:{backgroundColor:C.white,borderColor:C.line,borderWidth:1,borderRadius:16,padding:14,gap:10},studentLine:{flexDirection:"row",justifyContent:"space-between",alignItems:"center",gap:8},studentName:{fontSize:15,fontWeight:"800",color:C.ink,flexShrink:1},studentClass:{fontSize:12,color:C.muted,marginTop:3},detail:{fontSize:14,color:C.ink,lineHeight:20},
  field:{flex:1,gap:6,marginVertical:3},label:{fontSize:13,fontWeight:"700",color:"#2D5261"},input:{height:46,borderWidth:1,borderColor:"#C8D5E5",borderRadius:12,paddingHorizontal:12,color:C.ink,backgroundColor:C.white,fontSize:15},dateInput:{height:46,borderWidth:1,borderColor:"#C8D5E5",borderRadius:12,paddingHorizontal:12,backgroundColor:C.white,flexDirection:"row",alignItems:"center",justifyContent:"space-between"},dateValue:{fontSize:15,color:C.ink},datePlaceholder:{color:"#8A99AD"},dateIcon:{fontSize:18,color:C.teal,fontWeight:"700"},
  row:{flexDirection:"row",alignItems:"flex-end",gap:10},chips:{flexDirection:"row",flexWrap:"wrap",gap:7,marginTop:4},button:{backgroundColor:C.blue,borderRadius:12,paddingHorizontal:13,paddingVertical:11,alignItems:"center",justifyContent:"center",minHeight:42},buttonText:{fontSize:13,fontWeight:"800",color:C.white},secondary:{backgroundColor:"#E7F2F4",borderColor:"#BED9DB",borderWidth:1},secondaryText:{color:"#17636B"},quiet:{backgroundColor:C.white,borderColor:C.line,borderWidth:1},quietText:{color:C.ink},danger:{backgroundColor:C.red,borderColor:"#E8B2AC",borderWidth:1},disabled:{opacity:.5},
  status:{padding:12,backgroundColor:"#E7F2F4",borderRadius:12,color:"#20575C",fontSize:13,lineHeight:19},error:{padding:10,backgroundColor:C.red,color:"#8C2C27",borderRadius:10,fontSize:13},kpis:{flexDirection:"row",gap:10},metric:{fontSize:20,fontWeight:"800",color:C.teal},period:{borderTopWidth:1,borderTopColor:C.line,paddingTop:10,flexDirection:"row",alignItems:"center",gap:8},pairWrap:{paddingTop:28,gap:14},footer:{marginTop:20,paddingTop:16,borderTopWidth:1,borderTopColor:C.line,gap:4},footerText:{fontSize:11,color:C.muted}
});
