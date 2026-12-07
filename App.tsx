import React, {useEffect, useRef, useState} from "react";
import {SafeAreaView, ScrollView, StyleSheet, Text, TextInput, Pressable, Alert, PermissionsAndroid, Platform, Linking} from "react-native";
import {StatusBar} from "expo-status-bar";
import SfaSms from "sfa-sms";

const PORTAL="https://sfa-attendance-test.securefutureacademy24.workers.dev";
async function api(path:string,token?:string,method="GET",body?:unknown){
  const res=await fetch(PORTAL+path,{method,headers:{...(token?{Authorization:`Bearer ${token}`}:{ }),...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
  const data=await res.json().catch(()=>({})); if(!res.ok) throw new Error(data.error||`Portal error ${res.status}`); return data;
}

export default function App(){
  const [code,setCode]=useState(""); const [token,setToken]=useState<string|null>(null); const [smsOn,setSmsOn]=useState(false);
  const [status,setStatus]=useState("Not paired"); const [busy,setBusy]=useState(false); const active=useRef(false); const sending=useRef(false);
  useEffect(()=>{SfaSms.getToken().then(async(saved:string|null)=>{if(saved){try{await api("/portal/api/device/next",saved);setToken(saved);setStatus("Paired · connected");}catch{await SfaSms.deleteToken();setStatus("Pair again from the owner dashboard");}}});return()=>{active.current=false}},[]);
  useEffect(()=>{active.current=smsOn&&!!token;if(!active.current)return;const timer=setInterval(async()=>{
    if(sending.current||!active.current||!token)return; sending.current=true;
    try{const result=await api("/portal/api/device/next",token);if(!result.job)return;const j=result.job;setStatus("Sending one SMS…");
      try{await SfaSms.send(j.recipient,j.message);await api("/portal/api/device/result",token,"POST",{id:j.id,status:"sent"});setStatus("SMS sent · "+j.recipient);}
      catch(e){await api("/portal/api/device/result",token,"POST",{id:j.id,status:"failed",detail:String(e).slice(0,100)});setStatus("SMS failed · "+String(e).slice(0,100));}
    }catch(e){setStatus(String(e).slice(0,140));}finally{sending.current=false;}
  },15000);return()=>clearInterval(timer)},[smsOn,token]);
  const pair=async()=>{if(code.length!==8){Alert.alert("Pairing code","Enter the 8-digit code displayed on the website. This is not your phone number.");return}setBusy(true);try{const result=await api("/portal/api/device/pair",undefined,"POST",{code,label:"Owner Android phone"});await SfaSms.setToken(result.token);setToken(result.token);setCode("");setStatus("Paired · SMS paused");}catch(e){Alert.alert("Could not pair",String(e));}finally{setBusy(false)}};
  const toggleSms=async()=>{if(!token){Alert.alert("Pair this phone first");return}if(smsOn){setSmsOn(false);setStatus("Paired · SMS paused");return}
    if(Platform.OS==="android"){const permission=await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.SEND_SMS);if(permission!==PermissionsAndroid.RESULTS.GRANTED){Alert.alert("SMS permission required","Allow SMS permission to send through this phone's SIM.");return}}
    Alert.alert("Enable SIM SMS?","Queued messages will be sent individually from this phone's default SIM. Carrier charges apply.",[{text:"Cancel",style:"cancel"},{text:"Enable",onPress:()=>{setSmsOn(true);setStatus("SMS active · keep app open and phone online");}}]);};
  const unpair=async()=>{setSmsOn(false);try{await api("/portal/api/device/disconnect",token||undefined,"POST",{});}catch{}await SfaSms.deleteToken();setToken(null);setStatus("Phone disconnected · create a new pairing code");};
  const waDraft=async()=>{if(!token){Alert.alert("Pair this phone first");return}try{const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Karachi",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());const d=await api(`/portal/api/device/drafts?date=${today}&kind=absences`,token);const one=d.drafts?.find((x:any)=>x.url);if(one)await Linking.openURL(one.url);else Alert.alert("No WhatsApp drafts",d.reason||"No eligible absent students found for today.");}catch(e){Alert.alert("Could not prepare draft",String(e));}};
  return <SafeAreaView style={s.safe}><StatusBar style="light"/><ScrollView contentContainerStyle={s.page}>
    <Text style={s.brand}>SECURE FUTURE ACADEMY</Text><Text style={s.title}>Owner companion</Text><Text style={s.sub}>SIM SMS and WhatsApp drafts</Text>
    <Text style={s.status}>{status}</Text>
    <Text style={s.head}>Connect this phone</Text><Text style={s.copy}>On the website open Messages → Pair owner Android phone, then enter the 8-digit code here. Code expires in 10 minutes.</Text>
    <TextInput style={s.input} value={code} onChangeText={v=>setCode(v.replace(/\D/g,"").slice(0,8))} placeholder="8-digit pairing code" keyboardType="number-pad" maxLength={8}/>
    <Pressable style={s.button} disabled={busy} onPress={pair}><Text style={s.buttonText}>{busy?"Pairing…":"Pair phone"}</Text></Pressable>
    <Text style={s.head}>SIM SMS</Text><Text style={s.copy}>When enabled, send one queued message at a time through the phone's default SIM. Keep this app open and online. SMS charges come from your carrier plan.</Text>
    <Pressable style={[s.button,smsOn?s.pause:null,!token?s.disabled:null]} disabled={!token} onPress={toggleSms}><Text style={s.buttonText}>{smsOn?"Pause SMS":"Enable SIM SMS"}</Text></Pressable>
    <Pressable style={[s.button,s.secondary,!token?s.disabled:null]} disabled={!token} onPress={waDraft}><Text style={s.buttonText}>Open today's WhatsApp draft</Text></Pressable>
    <Text style={s.copy}>Automatic WhatsApp remains in the website's separate provider settings. This app only opens draft chats.</Text>
    {token?<Pressable onPress={unpair}><Text style={s.unlink}>Disconnect this phone</Text></Pressable>:null}
    <Text style={s.small}>SMS starts paused. Enable only after testing to your own number.</Text>
  </ScrollView></SafeAreaView>;
}
const s=StyleSheet.create({safe:{flex:1,backgroundColor:"#edf3f2"},page:{padding:22,gap:13},brand:{color:"#176456",fontWeight:"800",letterSpacing:1.2,fontSize:12},title:{fontSize:29,fontWeight:"800",color:"#182b30"},sub:{color:"#4d6469"},status:{padding:12,backgroundColor:"#e4f2ed",borderRadius:10,color:"#10483e",fontWeight:"700"},head:{fontSize:19,fontWeight:"700",color:"#182b30",marginTop:8},copy:{color:"#4d6469",lineHeight:21},input:{borderWidth:1,borderColor:"#a9bdba",borderRadius:9,padding:14,fontSize:19,letterSpacing:5,backgroundColor:"white"},button:{backgroundColor:"#176456",borderRadius:10,padding:14,alignItems:"center"},pause:{backgroundColor:"#9a3935"},secondary:{backgroundColor:"#405b60"},disabled:{opacity:.45},buttonText:{color:"white",fontWeight:"700"},unlink:{color:"#8c3431",fontWeight:"700",padding:10},small:{fontSize:12,color:"#657b7e",textAlign:"center",marginTop:10}});
