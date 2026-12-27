import React, {useState} from 'react';
import TvFocusable from '../components/TvFocusable';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Linking, StatusBar,
} from 'react-native';
import {rtl} from '../utils/rtl';
import {tvStyles} from '../theme/tvScale';
import {MetalFill} from '../theme/metal';
import {AuroraBackdrop} from '../theme/components';
import {getLegalDocs, getUpdated} from '../config/legal';
import {TELEGRAM_URL, DISCORD_URL} from '../config/links';

// מסך מידע ותנאים. הטקסט מקומי ולא נמשך מהרשת, כדי שהוא ייפתח גם בלי
// חיבור — וגם כדי שחנות האפליקציות תראה מדיניות פרטיות זמינה תמיד.
export default function LegalScreen({route, navigation}) {
  // נקרא בכל ציור ולא בזמן ייבוא, כדי ששינוי שפה ישתקף כאן מיד.
  const LEGAL_DOCS = getLegalDocs();
  const UPDATED = getUpdated();
  const initial = route?.params?.doc;
  const startIndex = Math.max(0, LEGAL_DOCS.findIndex(d => d.key === initial));
  const [index, setIndex] = useState(startIndex);
  const doc = LEGAL_DOCS[index];

  const open = url => Linking.openURL(url).catch(() => {});

  return (
    <View style={styles.container}>
      <AuroraBackdrop height={320} />
      <StatusBar barStyle="light-content" backgroundColor="#0A0A0C" />
      <View style={styles.topBar}>
        <TvFocusable onPress={() => navigation.goBack()} style={[styles.backBtn, styles.backBtnOn]}>
          <Text style={styles.backTxt}>✕</Text>
        </TvFocusable>
        <Text style={styles.topTitle}>מידע ותנאים</Text>
        <View style={styles.backBtn} />
      </View>

      {/* ── למה ה-style הזה חובה ────────────────────────────────────────
          ScrollView **אופקי** בתוך מיכל אנכי לא יודע מה הגובה שלו: הוא
          נמתח על השטח הפנוי במקום לתפוס את גובה השורה שלו, והתוכן
          שמתחתיו נדרס עליו. בסרטון מהשטח רואים את הטקסט של "אודות
          ZOVEX" יושב על גבי הצ'יפים.
          ‎flexGrow:0‎ + ‎flexShrink:0‎ מצמידים אותו לגובה התוכן. */}
      <ScrollView
        horizontal
        style={styles.tabsWrap}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabs}>
        {LEGAL_DOCS.map((d, i) => (
          <TvFocusable
            key={d.key}
            onPress={() => setIndex(i)}
            style={[styles.tab, i === index && styles.tabOn]}
            activeOpacity={0.8}>
            {i === index && <MetalFill />}
            <Text style={[styles.tabTxt, i === index && styles.tabTxtOn]}>{d.tab}</Text>
          </TvFocusable>
        ))}
      </ScrollView>

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Text style={styles.h1}>{doc.title}</Text>
        <Text style={styles.updated}>עודכן: {UPDATED}</Text>

        {doc.sections.map(([heading, paras]) => (
          <View key={heading} style={styles.section}>
            <Text style={styles.h2}>{heading}</Text>
            {paras.map((p, i) => (
              <Text key={i} style={styles.p}>{rtl(p)}</Text>
            ))}
          </View>
        ))}

        <View style={styles.footer}>
          <TvFocusable onPress={() => open(DISCORD_URL)}>
            <Text style={[styles.link, {color: '#A9ACB6'}]}>דיסקורד</Text>
          </TvFocusable>
          <TvFocusable onPress={() => open(TELEGRAM_URL)}>
            <Text style={[styles.link, {color: '#A9ACB6'}]}>טלגרם</Text>
          </TvFocusable>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create(tvStyles({
  container: {flex: 1, backgroundColor: '#0A0A0C'},
  topBar: {
    // ✕ בשמאל, כמו בנגן ובהגדרות. היה כאן row-reverse, ולכן הוא נחת
    // בימין — שני מסכים מלאים שנפתחים מאותו תפריט, והכפתור לסגור
    // בצדדים הפוכים. המשתמש לומד איפה סוגרים ואז זה זז.
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 12, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: '#2C2E35',
  },
  backBtnOn: {backgroundColor: '#17181C', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)'},
  backBtn: {width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center'},
  backTxt: {color: '#F0F1F4', fontSize: 15, fontWeight: '700'},
  topTitle: {color: '#F0F1F4', fontSize: 19, fontWeight: '900'},

  tabsWrap: {flexGrow: 0, flexShrink: 0},
  tabs: {flexDirection: 'row-reverse', paddingHorizontal: 12, paddingVertical: 12, gap: 8},
  tab: {
    paddingHorizontal: 18, paddingVertical: 10, borderRadius: 999, overflow: 'hidden', marginLeft: 8,
    backgroundColor: '#17181C', borderWidth: 1, borderColor: '#2C2E35',
  },
  tabOn: {backgroundColor: '#C9CCD4', borderColor: '#C9CCD4'},
  tabTxt: {color: '#A9ACB6', fontSize: 13, fontWeight: '700'},
  tabTxtOn: {color: '#0C0C0E'},

  body: {paddingHorizontal: 18, paddingBottom: 50},
  h1: {color: '#F0F1F4', fontSize: 26, fontWeight: '900', textAlign: 'right', marginTop: 6},
  updated: {color: '#858893', fontSize: 12, textAlign: 'right', marginTop: 4, marginBottom: 20},
  section: {marginBottom: 20},
  h2: {color: '#F0F1F4', fontSize: 15, fontWeight: '800', textAlign: 'right', marginBottom: 6},
  p: {color: '#C9CCD4', fontSize: 14, lineHeight: 22, textAlign: 'right', marginBottom: 7},

  footer: {
    flexDirection: 'row-reverse', gap: 16, borderTopWidth: 1, borderTopColor: '#2C2E35',
    paddingTop: 16, marginTop: 10,
  },
  link: {fontSize: 14, fontWeight: '700', marginLeft: 16},
}));
