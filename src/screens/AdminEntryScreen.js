import React, {useState} from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import {Ico} from '../theme/metal';

const PIN_CODE = '123456';
const LETTERS_CODE = 'zovix';

export default function AdminEntryScreen({navigation}) {
  const [pin, setPin] = useState('');
  const [letters, setLetters] = useState('');
  const [error, setError] = useState('');

  const handleEnter = () => {
    if (pin !== PIN_CODE || letters !== LETTERS_CODE) {
      setError('קוד שגוי');
      setPin('');
      setLetters('');
      return;
    }
    navigation.replace('AdminDashboard');
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
        <Text style={styles.backTxt}>✕</Text>
      </TouchableOpacity>

      <View style={styles.card}>
        <View style={styles.icon}><Ico name="lock" size={28} color="#C9CCD4" /></View>
        <Text style={styles.title}>ZOVEX Admin</Text>
        <Text style={styles.sub}>הכנס קודי גישה</Text>

        <Text style={styles.label}>קוד PIN</Text>
        <TextInput
          style={styles.input}
          placeholder="הכנס קוד PIN"
          placeholderTextColor="#555"
          secureTextEntry
          value={pin}
          onChangeText={v => {setPin(v); setError('');}}
          keyboardType="number-pad"
          textAlign="right"
        />

        <Text style={styles.label}>קוד אותיות</Text>
        <TextInput
          style={styles.input}
          placeholder="הכנס קוד אותיות"
          placeholderTextColor="#555"
          secureTextEntry
          value={letters}
          onChangeText={v => {setLetters(v); setError('');}}
          textAlign="right"
          onSubmitEditing={handleEnter}
        />

        {!!error && <Text style={styles.error}>{error}</Text>}

        <TouchableOpacity style={styles.btn} onPress={handleEnter}>
          <Text style={styles.btnText}>כניסה לפאנל</Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0A0A0C',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 28,
  },
  backBtn: {
    position: 'absolute',
    top: 20,
    right: 20,
    padding: 8,
    zIndex: 10,
  },
  backTxt: {color: '#A9ACB6', fontSize: 20},
  card: {
    width: '100%',
    backgroundColor: '#111216',
    borderRadius: 32,
    padding: 28,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#2C2E35',
  },
  icon: {width: 66, height: 66, borderRadius: 33, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#1E2026', marginBottom: 14},
  title: {
    color: '#fff',
    fontSize: 22,
    fontWeight: '800',
    marginBottom: 4,
  },
  sub: {color: '#A9ACB6', fontSize: 13, marginBottom: 24},
  label: {
    color: '#A9ACB6',
    fontSize: 12,
    fontWeight: '700',
    alignSelf: 'flex-end',
    marginBottom: 6,
    marginTop: 12,
  },
  input: {
    width: '100%',
    backgroundColor: '#17181C',
    borderWidth: 1.5,
    borderColor: '#2C2E35',
    borderRadius: 24,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: '#fff',
    fontSize: 15,
  },
  error: {
    color: '#FF3A3C',
    fontSize: 13,
    marginTop: 10,
    textAlign: 'center',
  },
  btn: {
    width: '100%',
    backgroundColor: '#C9CCD4',
    borderRadius: 999,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 24,
  },
  btnText: {color: '#0C0C0E', fontSize: 16, fontWeight: '800'},
});
