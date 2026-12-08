import React, {useEffect, useState} from "react";
import {
  Alert, AppState, Linking, PermissionsAndroid, Platform, Pressable, SafeAreaView,
  ScrollView, StyleSheet, Text, TextInput, View
} from "react-native";
import {StatusBar} from "expo-status-bar";
import SfaSms, {SimSubscription} from "sfa-sms";

const PORTAL = "https://sfa-attendance-test.securefutureacademy24.workers.dev";

function academyToday() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(new Date());
}

async function api(path: string, token?: string, method = "GET", body?: unknown) {
  const response = await fetch(PORTAL + path, {
    method,
    headers: {
      ...(token ? {Authorization: `Bearer ${token}`} : {}),
      ...(body ? {"Content-Type": "application/json"} : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Portal error ${response.status}`);
  return data;
}

export default function App() {
  const [code, setCode] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [smsOn, setSmsOn] = useState(false);
  const [status, setStatus] = useState("Not paired");
  const [busy, setBusy] = useState(false);
  const [simLoading, setSimLoading] = useState(false);
  const [sims, setSims] = useState<SimSubscription[]>([]);
  const [selectedSimId, setSelectedSimId] = useState<number | null>(null);
  const [draftDate, setDraftDate] = useState(academyToday());
  const [draftItems, setDraftItems] = useState<any[]>([]);
  const [draftStatus, setDraftStatus] = useState("Choose the attendance date, then find drafts.");
  const [draftLoading, setDraftLoading] = useState(false);

  const refreshQueueStatus = async () => {
    try {
      const queue = await SfaSms.getQueueStatus();
      const active = await SfaSms.isQueueEnabled();
      setSmsOn(active);
      if (active && !queue.batteryUnrestricted) {
        setStatus("SIM SMS is on, but Infinix background limits are still restricting it. Allow background activity and Auto-start for this app.");
        return;
      }
      if (queue.lastError) setStatus(`SIM SMS connection issue: ${queue.lastError}`);
      else if (queue.lastCheck) {
        const age = Math.max(0, Math.floor((Date.now() - queue.lastCheck) / 1000));
        setStatus(`SIM SMS connected · last check ${age < 60 ? `${age}s` : `${Math.floor(age / 60)}m`} ago`);
      }
    } catch { /* Older installed builds do not expose queue diagnostics. */ }
  };

  useEffect(() => {
    void (async () => {
      try {
        const saved = await SfaSms.getToken();
        if (!saved) return;
        setToken(saved);
        const active = await SfaSms.isQueueEnabled();
        const selected = await SfaSms.getSelectedSim();
        if (selected >= 0) setSelectedSimId(selected);
        if (active) {
          try {
            // Restore the foreground service after the owner reopens the app.
            // Never call /device/next here: that endpoint claims and removes a queued message.
            await SfaSms.startQueue();
            setSmsOn(true);
            await refreshQueueStatus();
          } catch {
            setSmsOn(false);
            setStatus("Paired · SMS service stopped. Tap Enable SIM SMS to restart it.");
          }
        } else {
          setSmsOn(false);
          setStatus("Paired · SMS paused");
        }
      } catch {
        setStatus("Could not read saved phone pairing");
      }
    })();
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", next => {
      if (next === "active") void refreshQueueStatus();
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!smsOn) return;
    void refreshQueueStatus();
    const timer = setInterval(() => { void refreshQueueStatus(); }, 15_000);
    return () => clearInterval(timer);
  }, [smsOn]);

  const pair = async () => {
    if (code.length !== 8) {
      Alert.alert("Pairing code", "Enter the 8-digit code displayed on the website. This is not your phone number.");
      return;
    }
    setBusy(true);
    try {
      const result = await api("/portal/api/device/pair", undefined, "POST", {code, label: "Owner Android phone"});
      await SfaSms.setToken(result.token);
      setToken(result.token);
      setCode("");
      setStatus("Paired · SMS paused");
    } catch (error) {
      Alert.alert("Could not pair", String(error));
    } finally {
      setBusy(false);
    }
  };

  const loadSims = async () => {
    if (Platform.OS !== "android") return;
    setSimLoading(true);
    try {
      const permission = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE,
        {
          title: "Choose an SMS SIM",
          message: "Allow access to active SIM slots so you can choose SIM 1 or SIM 2 for attendance SMS. The app does not read call logs or need your SIM phone numbers.",
          buttonPositive: "Continue",
          buttonNegative: "Cancel"
        }
      );
      if (permission !== PermissionsAndroid.RESULTS.GRANTED) {
        Alert.alert("SIM access needed", "Allow phone permission to list the active SIM slots.");
        return;
      }
      const activeSims = await SfaSms.getSimSubscriptions();
      setSims(activeSims);
      const saved = await SfaSms.getSelectedSim();
      if (activeSims.some(sim => sim.subscriptionId === saved)) {
        setSelectedSimId(saved);
      } else if (activeSims.length === 1) {
        const onlySim = activeSims[0];
        await SfaSms.selectSim(onlySim.subscriptionId);
        setSelectedSimId(onlySim.subscriptionId);
      } else {
        setSelectedSimId(null);
      }
      if (activeSims.length === 0) Alert.alert("No active SIMs", "No active SIM slot was found. Check the phone's SIM manager.");
    } catch (error) {
      Alert.alert("Could not read SIM slots", String(error));
    } finally {
      setSimLoading(false);
    }
  };

  const chooseSim = async (sim: SimSubscription) => {
    if (smsOn) {
      Alert.alert("Pause SMS first", "Pause the queue before changing its sending SIM.");
      return;
    }
    try {
      await SfaSms.selectSim(sim.subscriptionId);
      setSelectedSimId(sim.subscriptionId);
    } catch (error) {
      Alert.alert("Could not select SIM", String(error));
    }
  };

  const toggleSms = async () => {
    if (!token) {
      Alert.alert("Pair this phone first");
      return;
    }
    if (smsOn) {
      await SfaSms.stopQueue();
      setSmsOn(false);
      setStatus("Paired · SMS paused");
      return;
    }
    if (selectedSimId === null) {
      Alert.alert("Choose a SIM", "Load the SIM list and select SIM 1 or SIM 2 before enabling SMS.");
      return;
    }
    if (Platform.OS === "android") {
      const smsPermission = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.SEND_SMS);
      if (smsPermission !== PermissionsAndroid.RESULTS.GRANTED) {
        Alert.alert("SMS permission required", "Allow SMS permission to send through the selected phone SIM.");
        return;
      }
      if (Number(Platform.Version) >= 33) {
        const notificationPermission = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
        if (notificationPermission !== PermissionsAndroid.RESULTS.GRANTED) {
          Alert.alert("Notification permission required", "Allow notifications so Android can show when the background SMS service is active.");
          return;
        }
      }
    }
    Alert.alert(
      "Enable SIM SMS?",
      "Queued messages will be sent individually from the selected SIM, including while the app is in the background. Keep the phone online and the ongoing notification active. Carrier charges apply.",
      [
        {text: "Cancel", style: "cancel"},
        {text: "Enable", onPress: async () => {
          try {
            await SfaSms.startQueue();
            setSmsOn(true);
            setStatus("SIM SMS service starting · connecting to website queue…");
          } catch (error) {
            Alert.alert("Could not start SMS service", String(error));
            return;
          }
          try { await SfaSms.requestBackgroundExemption(); }
          catch { Alert.alert("Background setting unavailable", "The SMS service started, but Android did not open battery settings. Use the background-use button below while the queue is on."); }
        }}
      ]
    );
  };

  const unpair = async () => {
    await SfaSms.stopQueue();
    try { await api("/portal/api/device/disconnect", token || undefined, "POST", {}); } catch { /* Local token is still removed. */ }
    await SfaSms.deleteToken();
    setToken(null);
    setSmsOn(false);
    setStatus("Phone disconnected · create a new pairing code");
  };

  const loadDrafts = async () => {
    if (!token) {
      Alert.alert("Pair this phone first");
      return;
    }
    if (!/^20\d\d-\d\d-\d\d$/.test(draftDate) || draftDate > academyToday()) {
      setDraftStatus("Enter a valid date in YYYY-MM-DD format that is today or earlier.");
      setDraftItems([]);
      return;
    }
    setDraftLoading(true);
    try {
      const params = new URLSearchParams({date: draftDate, kind: "absences"});
      const data = await api(`/portal/api/device/drafts?${params}`, token);
      const items = Array.isArray(data.drafts) ? data.drafts : [];
      setDraftItems(items);
      const ready = items.filter((item: any) => item.url).length;
      if (!items.length) setDraftStatus(data.reason || "No absent attendance was found for this date.");
      else if (!ready) setDraftStatus(`Attendance has ${items.length} absent student${items.length === 1 ? "" : "s"}, but no chat is ready. Check the reason shown for each student below.`);
      else setDraftStatus(`Found ${items.length} absent student${items.length === 1 ? "" : "s"}; ${ready} WhatsApp draft${ready === 1 ? " is" : "s are"} ready. Open each chat, review it, then tap Send in WhatsApp.`);
    } catch (error) {
      setDraftItems([]);
      setDraftStatus(`Could not load drafts: ${String(error)}`);
    } finally {
      setDraftLoading(false);
    }
  };

  const openDraft = async (url: string) => {
    try { await Linking.openURL(url); }
    catch (error) { setDraftStatus(`Could not open this WhatsApp chat: ${String(error)}`); }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={styles.page}>
        <Text style={styles.brand}>SECURE FUTURE ACADEMY</Text>
        <Text style={styles.title}>Owner companion</Text>
        <Text style={styles.sub}>SIM SMS and WhatsApp drafts</Text>
        <Text style={styles.status}>{status}</Text>

        <Text style={styles.head}>Connect this phone</Text>
        <Text style={styles.copy}>On the website open Messages → Pair owner Android phone, then enter the 8-digit code here. Code expires in 10 minutes.</Text>
        <TextInput
          style={styles.input}
          value={code}
          onChangeText={value => setCode(value.replace(/\D/g, "").slice(0, 8))}
          placeholder="8-digit pairing code"
          keyboardType="number-pad"
          maxLength={8}
        />
        <Pressable style={styles.button} disabled={busy} onPress={pair}>
          <Text style={styles.buttonText}>{busy ? "Pairing…" : "Pair phone"}</Text>
        </Pressable>

        <Text style={styles.head}>Choose the SMS SIM</Text>
        <Text style={styles.copy}>Pick SIM 1 or SIM 2 as the sender. The choice applies to each queued SMS.</Text>
        <Pressable style={[styles.button, styles.secondary]} disabled={!token || simLoading || smsOn} onPress={loadSims}>
          <Text style={styles.buttonText}>{simLoading ? "Reading SIM slots…" : "Load / refresh SIMs"}</Text>
        </Pressable>
        {sims.map(sim => {
          const label = `SIM ${sim.slotIndex + 1}`;
          const selected = selectedSimId === sim.subscriptionId;
          return (
            <Pressable
              key={sim.subscriptionId}
              style={[styles.simChoice, selected ? styles.simChoiceSelected : null, smsOn ? styles.disabled : null]}
              disabled={smsOn}
              onPress={() => chooseSim(sim)}
              accessibilityRole="radio"
              accessibilityState={{selected, disabled: smsOn}}
            >
              <Text style={[styles.simLabel, selected ? styles.selectedText : null]}>{label}{selected ? " · Selected" : ""}</Text>
              <Text style={[styles.simHint, selected ? styles.selectedText : null]}>{sim.isDefault ? "Android default SMS SIM" : "Tap to use for outgoing SMS"}</Text>
            </Pressable>
          );
        })}
        {sims.length > 1 && selectedSimId === null ? <Text style={styles.small}>Select one SIM before enabling the queue.</Text> : null}

        <Text style={styles.head}>SIM SMS</Text>
        <Text style={styles.copy}>When enabled, the Android foreground service sends queued messages one at a time from the selected SIM. The status above shows the last successful website check. On Infinix, also allow background activity and Auto-start for this app; XOS can stop it even when Android battery optimization is unrestricted. Carrier charges apply.</Text>
        <Pressable style={[styles.button, smsOn ? styles.pause : null, !token ? styles.disabled : null]} disabled={!token} onPress={toggleSms}>
          <Text style={styles.buttonText}>{smsOn ? "Pause SMS" : "Enable SIM SMS"}</Text>
        </Pressable>
        {smsOn ? <>
          <Pressable style={[styles.button, styles.secondary]} onPress={async () => {
            try {
              await SfaSms.requestBackgroundExemption();
              Alert.alert("Android battery setting", "If Android does not show a prompt, battery optimization is already unrestricted. Infinix has a separate Auto-start and background activity setting; open app settings below.");
            } catch (error) {
              Alert.alert("Could not open battery settings", String(error));
            }
          }}>
            <Text style={styles.buttonText}>Check Android battery access</Text>
          </Pressable>
          <Pressable style={[styles.button, styles.secondary]} onPress={async () => {
            try { await SfaSms.openAppSettings(); }
            catch (error) { Alert.alert("Could not open app settings", String(error)); }
          }}>
            <Text style={styles.buttonText}>Open app settings for Infinix background access</Text>
          </Pressable>
        </> : null}

        <Text style={styles.head}>WhatsApp drafts</Text>
        <Text style={styles.copy}>Choose today or a past attendance date. Attendance must be submitted on the website. Each ready draft opens a chat with the message filled in; review it and tap Send in WhatsApp.</Text>
        <TextInput
          style={styles.input}
          value={draftDate}
          onChangeText={setDraftDate}
          placeholder="YYYY-MM-DD"
          keyboardType="numbers-and-punctuation"
          maxLength={10}
          accessibilityLabel="Attendance date for WhatsApp drafts"
        />
        <Pressable style={[styles.button, styles.secondary, !token || draftLoading ? styles.disabled : null]} disabled={!token || draftLoading} onPress={loadDrafts}>
          <Text style={styles.buttonText}>{draftLoading ? "Checking attendance…" : "Find WhatsApp drafts"}</Text>
        </Pressable>
        <Text style={styles.copy}>{draftStatus}</Text>
        {draftItems.map((item: any) => (
          <View key={item.id} style={styles.draftCard}>
            <Text style={styles.draftName}>{item.name}</Text>
            <Text style={styles.copy}>{item.text}</Text>
            {item.url ? (
              <Pressable style={styles.button} onPress={() => openDraft(item.url)}>
                <Text style={styles.buttonText}>Open {item.name}'s WhatsApp draft</Text>
              </Pressable>
            ) : (
              <Text style={styles.draftIssue}>Can't open chat: {item.issue || "Check the parent number in the website."}</Text>
            )}
          </View>
        ))}
        <Text style={styles.copy}>Automatic WhatsApp is separate. This app only opens drafts and never sends WhatsApp messages.</Text>
        {token ? <Pressable onPress={unpair}><Text style={styles.unlink}>Disconnect this phone</Text></Pressable> : null}
        <Text style={styles.small}>SMS starts paused. Enable only after testing to your own number.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {flex: 1, backgroundColor: "#edf3f2"},
  page: {padding: 22, gap: 13},
  brand: {color: "#176456", fontWeight: "800", letterSpacing: 1.2, fontSize: 12},
  title: {fontSize: 29, fontWeight: "800", color: "#182b30"},
  sub: {color: "#4d6469"},
  status: {padding: 12, backgroundColor: "#e4f2ed", borderRadius: 10, color: "#10483e", fontWeight: "700"},
  head: {fontSize: 19, fontWeight: "700", color: "#182b30", marginTop: 8},
  copy: {color: "#4d6469", lineHeight: 21},
  input: {borderWidth: 1, borderColor: "#a9bdba", borderRadius: 9, padding: 14, fontSize: 19, letterSpacing: 5, backgroundColor: "white"},
  button: {backgroundColor: "#176456", borderRadius: 10, padding: 14, alignItems: "center"},
  secondary: {backgroundColor: "#405b60"},
  pause: {backgroundColor: "#9a3935"},
  disabled: {opacity: 0.45},
  buttonText: {color: "white", fontWeight: "700"},
  simChoice: {padding: 13, borderWidth: 1, borderColor: "#a9bdba", borderRadius: 9, backgroundColor: "white", gap: 3},
  simChoiceSelected: {borderColor: "#176456", backgroundColor: "#e4f2ed"},
  draftCard: {padding: 14, gap: 9, backgroundColor: "white", borderRadius: 10, borderWidth: 1, borderColor: "#cbd9d7"},
  draftName: {fontSize: 17, fontWeight: "700", color: "#182b30"},
  draftIssue: {color: "#8c352f", fontWeight: "700"},
  simLabel: {color: "#182b30", fontSize: 16, fontWeight: "700"},
  simHint: {color: "#4d6469", fontSize: 13},
  selectedText: {color: "#10483e"},
  small: {fontSize: 12, color: "#657b7e", textAlign: "center", marginTop: 10},
  unlink: {color: "#8c3431", fontWeight: "700", padding: 10}
});
