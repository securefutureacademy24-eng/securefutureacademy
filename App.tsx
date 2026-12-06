import React, {useState} from "react";
import {SafeAreaView, ScrollView, StyleSheet, Text, TextInput, Pressable, View, Alert} from "react-native";
import {StatusBar} from "expo-status-bar";

const PORTAL = "https://sfa-attendance-test.securefutureacademy24.workers.dev";

export default function App() {
  const [pairingCode,setPairingCode]=useState("");
  const [paired,setPaired]=useState(false);
  const [smsOn,setSmsOn]=useState(false);
  const [whatsappDrafts,setWhatsappDrafts]=useState(true);
  const [status,setStatus]=useState("Not paired");
  const pair=async()=>{
    setStatus("Pairing API is not deployed yet");
    Alert.alert("Portal connection pending","The portal needs the device pairing and SMS queue API before this app can pair. No SMS has been sent.");
  };
  return <SafeAreaView style={s.safe}><StatusBar style="light"/><ScrollView contentContainerStyle={s.page}>
    <View style={s.hero}><Text style={s.kicker}>SECURE FUTURE ACADEMY</Text><Text style={s.title}>Owner companion</Text><Text style={s.sub}>SIM SMS and WhatsApp drafts</Text></View>
    <View style={s.card}><Text style={s.heading}>Connect to attendance portal</Text><Text style={s.body}>Create a pairing code in the owner dashboard, then enter it here.</Text>
      <TextInput style={s.input} value={pairingCode} onChangeText={setPairingCode} placeholder="Pairing code" keyboardType="number-pad" maxLength={8}/>
      <Pressable style={s.button} onPress={pair}><Text style={s.buttonText}>Pair phone</Text></Pressable><Text style={s.muted}>{status} · {PORTAL}</Text></View>
    <View style={s.card}><Text style={s.heading}>SIM SMS</Text><Text style={s.body}>Send queued notices one at a time through this phone's selected SIM. Carrier charges and limits apply.</Text>
      <Pressable disabled={!paired} style={[s.button,smsOn&&s.off,!paired&&s.disabled]} onPress={()=>setSmsOn(!smsOn)}><Text style={s.buttonText}>{smsOn?"Pause SMS":"Enable SMS"}</Text></Pressable>
      <Text style={s.muted}>Sending stays unavailable until phone pairing and portal SMS queue are implemented.</Text></View>
    <View style={s.card}><Text style={s.heading}>WhatsApp drafts</Text><Text style={s.body}>Prepare a chat and message for manual review. You press Send in WhatsApp.</Text>
      <Pressable style={[s.button,whatsappDrafts&&s.off]} onPress={()=>setWhatsappDrafts(!whatsappDrafts)}><Text style={s.buttonText}>{whatsappDrafts?"Drafts on":"Drafts off"}</Text></Pressable>
      <Text style={s.muted}>Automatic WhatsApp stays managed separately in the portal provider settings.</Text></View>
    <Text style={s.footer}>Private owner tool · No messages are sent by this setup screen.</Text>
  </ScrollView></SafeAreaView>;
}

const s=StyleSheet.create({safe:{flex:1,backgroundColor:"#edf3f2"},page:{padding:18,gap:14},hero:{backgroundColor:"#122d30",borderRadius:18,padding:22,gap:5},kicker:{color:"#b7ebcd",fontSize:12,fontWeight:"700",letterSpacing:1.2},title:{color:"white",fontSize:27,fontWeight:"800"},sub:{color:"#d8e8e6"},card:{backgroundColor:"white",borderRadius:16,padding:18,gap:11,borderWidth:1,borderColor:"#cfdcda"},heading:{fontSize:18,fontWeight:"750",color:"#182b30"},body:{color:"#4d6469",lineHeight:21},input:{borderWidth:1,borderColor:"#a9bdba",borderRadius:9,padding:13,fontSize:17},button:{backgroundColor:"#176456",borderRadius:10,padding:13,alignItems:"center"},buttonText:{color:"white",fontWeight:"700"},off:{backgroundColor:"#526b6a"},disabled:{opacity:.5},muted:{fontSize:12,color:"#657b7e"},footer:{textAlign:"center",color:"#657b7e",fontSize:12,padding:8}});
