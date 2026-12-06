// ── האם המסכים בכלל עולים ───────────────────────────────────────────────
//
// נולד מקריסה אמיתית: "משהו נשבר" מיד עם פתיחת האפליקציה, בבנייה שכל
// הבדיקות שלה עברו. כל הבדיקות האחרות כאן קוראות קוד כטקסט — הן לא
// מרנדרות שום דבר, ולכן הן לא יכולות לדעת שהמסך זורק ברגע שהוא נפתח.
//
// מה שנעשה כאן: מוק של react-native (כל רכיב הופך לרכיב מארח פשוט),
// ורינדור אמיתי של כל מסך ורכיב עם react-test-renderer. מה שנבדק:
//
//   1. שהרינדור לא זורק בכלל. זה מה שתופס TDZ, הוק חסר, prop שלא קיים.
//   2. שאין מחרוזת שהיא ילדה של רכיב שאינו Text — זו בדיוק ההודעה
//      "Text strings must be rendered within a <Text> component", ובמכשיר
//      היא מפילה את כל העץ.
//
// זה לא תחליף להרצה על מכשיר: המוק אינו אנדרואיד, ואין כאן לחיצות. זה
// כן תופס את מה שהכי כואב — אפליקציה שלא נפתחת.

// מרנדר מסכים אמיתיים מהפרויקט עם react-test-renderer, מול מוק של
// react-native, ובודק את מה שהמכשיר בודק: מחרוזת ילדה של רכיב שאינו Text.
const path=require('path'),fs=require('fs'),Module=require('module'),babel=require('@babel/core');
const ROOT=path.join(__dirname,'..');
const SRC=path.join(ROOT,'src');
const React=require('react'),TR=require('react-test-renderer');

// forwardRef: לרכיבים אמיתיים של react-native יש ref (ScrollView, TextInput).
// בלעדיו React מזהיר על כל אחד מהם, והאזהרה מסתירה כשל אמיתי.
const host=n=>{const C=React.forwardRef((p,ref)=>React.createElement(n,{...p,ref:undefined},p.children));
  C.displayName=n;return C;};
const RN={
  View:host('View'),Text:host('Text'),Image:host('Image'),ScrollView:host('ScrollView'),
  TextInput:host('TextInput'),Modal:host('Modal'),ActivityIndicator:host('ActivityIndicator'),
  Pressable:host('Pressable'),TouchableOpacity:host('TouchableOpacity'),
  KeyboardAvoidingView:host('KeyboardAvoidingView'),FlatList:host('FlatList'),
  SafeAreaView:host('SafeAreaView'),StatusBar:host('StatusBar'),Switch:host('Switch'),
  Button:host('Button'),RefreshControl:host('RefreshControl'),SectionList:host('SectionList'),
  VirtualizedList:host('VirtualizedList'),ImageBackground:host('ImageBackground'),
  TouchableWithoutFeedback:host('TouchableWithoutFeedback'),
  TouchableHighlight:host('TouchableHighlight'),
  useWindowDimensions:()=>({width:400,height:850,scale:2,fontScale:1}),
  useColorScheme:()=>'dark',
  PanResponder:{create:c=>({panHandlers:{}})},
  PixelRatio:{get:()=>2,getFontScale:()=>1,roundToNearestPixel:x=>x},
  Share:{share:()=>Promise.resolve()},ToastAndroid:{show(){},SHORT:0,LONG:1},
  Vibration:{vibrate(){}},UIManager:{setLayoutAnimationEnabledExperimental(){}},
  LayoutAnimation:{configureNext(){},Presets:{easeInEaseOut:{}}},
  DeviceEventEmitter:{addListener:()=>({remove(){}})},
  NativeEventEmitter:class{addListener(){return{remove(){}}}},
  PermissionsAndroid:{request:()=>Promise.resolve('granted'),PERMISSIONS:{},RESULTS:{}},
  StyleSheet:{create:o=>o,hairlineWidth:1,absoluteFill:{},flatten:o=>o},
  Platform:{OS:'android',select:o=>o.android},
  Dimensions:{get:()=>({width:400,height:850})},
  Linking:{openURL:()=>Promise.resolve()},
  Alert:{alert:()=>{}},
  I18nManager:{isRTL:false,allowRTL(){},forceRTL(){},swapLeftAndRightInRTL(){}},
  NativeModules:{},
  requireNativeComponent:n=>host(n),
  Easing:(()=>{const id=x=>x;const f=()=>id;return{out:f,in:f,inOut:f,quad:id,cubic:id,ease:id,linear:id,bezier:()=>id,sin:id,poly:f,elastic:f};})(),
  AppState:{addEventListener:()=>({remove(){}}),currentState:'active'},
  BackHandler:{addEventListener:()=>({remove(){}})},
  Keyboard:{addListener:()=>({remove(){}})},
  InteractionManager:{runAfterInteractions:f=>f()},
};
RN.Animated={
  View:host('Animated.View'),Text:host('Animated.Text'),Image:host('Animated.Image'),
  ScrollView:host('Animated.ScrollView'),
  createAnimatedComponent:C=>C,
  Value:class{constructor(v){this.v=v}interpolate(){return 0}setValue(){}},
  timing:()=>({start(){},stop(){}}),spring:()=>({start(){},stop(){}}),
  loop:()=>({start(){},stop(){}}),sequence:()=>({start(){},stop(){}}),
  parallel:()=>({start(){},stop(){}}),
};
const MOCKS={
  'react-native':RN,
  '@react-native-async-storage/async-storage':(()=>{const a={getItem:()=>Promise.resolve(null),setItem:()=>Promise.resolve(),removeItem:()=>Promise.resolve()};return{__esModule:true,default:a,...a};})(),
  'react-native-webview':{WebView:host('WebView')},
  // ‎react-native-google-cast‎ מיוצא כרכיב אמיתי, והמוק הגנרי אינו רכיב
  // תקין — בלי זה הבדיקה נכשלת על המוק ולא על הקוד.
  'react-native-google-cast':{CastButton:host('CastButton'),
    useRemoteMediaClient:()=>null,useCastState:()=>'noDevicesAvailable',
    CastContext:{getSharedInstance:()=>Promise.resolve({})}},
  '@react-native-google-signin/google-signin':{GoogleSignin:{hasPlayServices:()=>Promise.resolve(),signIn:()=>Promise.resolve(null),signOut:()=>Promise.resolve(),configure(){}}},
  '@react-navigation/native':{useIsFocused:()=>true,useNavigation:()=>({navigate(){},goBack(){}})},
  'react-native-video':{__esModule:true,default:host('Video')},
  '@react-native-firebase/messaging':{__esModule:true,default:()=>({subscribeToTopic:()=>Promise.resolve(),onMessage:()=>()=>{}})},
};
const GENERIC=new Proxy(function(){},{get:(t,k)=>{
  if(k==='__esModule')return true;
  if(k===Symbol.toPrimitive)return ()=>'mock';
  if(k==='toString')return ()=>'mock';
  if(typeof k==='symbol')return undefined;
  return GENERIC;},apply:()=>GENERIC,construct:()=>({})});
// כל חבילה חיצונית נטענת מהמוק, גם אם היא מותקנת. בלי זה הבדיקה
// מתנהגת אחרת מקומית (אין node_modules) ובשרת הבנייה (יש), ושם היא
// נופלת על קוד Flow שאינו JavaScript תקני — למשל react-native-fs.
// רק בקשות שמגיעות מקוד האפליקציה (src) ממוסכות. בלי התנאי הזה גם
// הדרישות הפנימיות של babel עצמו (gensync וחבריו) היו מקבלות מוק,
// ו-babel קורס מבפנים — זה מה שקרה בבנייה הקודמת.
const ALLOW=new Set(['react','react-test-renderer']);
const fromApp=p=>!!p&&(p.startsWith(SRC)||p===__filename);
const EXTERNAL=(r,parent)=>!/^[./]/.test(r)&&!ALLOW.has(r)&&!r.startsWith('@babel/')&&
  fromApp(parent&&parent.filename);
const origResolve=Module._resolveFilename;
Module._resolveFilename=function(req,...a){
  if(MOCKS[req])return 'MOCK:'+req;
  if(EXTERNAL(req,a[0]))return 'GENERIC:'+req;
  return origResolve.call(this,req,...a);
};
const origLoad=Module._load;
Module._load=function(req,...a){
  if(MOCKS[req]&&fromApp(a[0]&&a[0].filename))return MOCKS[req];
  if(EXTERNAL(req,a[0]))return GENERIC;
  return origLoad.call(this,req,...a);
};
const ext=Module._extensions['.js'];
Module._extensions['.js']=function(mod,file){
  if(!file.startsWith(ROOT+'/src')) return ext(mod,file);
  const code=babel.transformSync(fs.readFileSync(file,'utf8'),{
    filename:file,sourceType:'module',
    presets:[[require.resolve('@babel/preset-env'),{targets:{node:'18'},modules:'commonjs'}],
             [require.resolve('@babel/preset-react')]],
    configFile:false,babelrc:false}).code;
  mod._compile(code,file);
};
global.fetch=()=>Promise.reject(new Error('no net'));

function scan(node,parent='root',out=[]){
  if(node==null||node===false)return out;
  if(typeof node==='string'||typeof node==='number'){
    if(String(node).trim()&&!/Text/.test(parent))out.push(`מחרוזת "${String(node).slice(0,30)}" בתוך <${parent}>`);
    return out;}
  if(Array.isArray(node)){node.forEach(n=>scan(n,parent,out));return out;}
  const kids=node.children||[];
  kids.forEach(k=>scan(k,node.type||parent,out));
  return out;
}



const require_=p=>require(path.join(ROOT,p));
const nav={navigate(){},goBack(){},push(){},replace(){},setParams(){},setOptions(){},isFocused:()=>true,canGoBack:()=>true,dispatch(){},addListener:()=>()=>{},removeListener(){}};
const user={name:'דוד',email:'a@b.com',picture:'',given_name:'דוד'};
const cases=[];
const Support=require_('src/screens/SupportScreen.js').default;
for (const tab of ['reviews','write','bug'])
  for (const u of [null,user])
    cases.push([`SupportScreen tab=${tab} ${u?'מחובר':'אורח'}`,Support,{navigation:nav,route:{params:{tab,user:u}}}]);
const Admin=require_('src/screens/AdminReviewsScreen.js').default;
cases.push(['AdminReviewsScreen',Admin,{navigation:nav,route:{params:{}}}]);
const PP=require_('src/components/ProfilePanel.js').default;
cases.push(['ProfilePanel אורח',PP,{}]);
cases.push(['ProfilePanel מנהל',PP,{user,historyCount:3,isAdmin:true,onSupport(){},discordUrl:'x'}]);
const S=require_('src/components/Stars.js');
cases.push(['StarRow 4.6',S.StarRow,{value:4.6}]);
cases.push(['StarPicker',S.StarPicker,{value:3,onChange(){}}]);
cases.push(['Histogram',S.Histogram,{histogram:{1:1,2:0,3:2,4:5,5:9},count:17}]);
const Sk=require_('src/components/Skeleton.js');
cases.push(['HomeSkeleton',Sk.default,{}]);
const Home=require_('src/screens/HomeScreen.js').default;
cases.push(['HomeScreen',Home,{navigation:nav,route:{params:{}}}]);

for (const f of ['src/screens/SeriesScreen.js','src/screens/SavedUploadScreen.js',
  'src/screens/AdminScreen.js','src/screens/AdminEntryScreen.js',
  'src/screens/AdminDashboardScreen.js','src/components/CastLayer.js',
  'src/components/LiveChannelModal.js','src/components/TvRemote.js',
  'src/components/AmbientGlow.js','src/components/Skeleton.js',
  'src/components/UpdateScreen.js','src/components/UpdateDialog.js',
  'src/components/SupportModal.js','src/screens/AccountScreen.js',
  'src/screens/SettingsScreen.js','src/screens/LegalScreen.js',
  'src/components/BlockedScreen.js','src/components/ZovexIntro.js',
  'src/components/EdgeSwipe.js','src/components/CrashBoundary.js']) {
  try{
    const C=require_(f).default; if(!C) continue;
    const params={seriesName:'סדרה',movies:[
      {id:'1',series_name:'סדרה',season_number:1,episode_number:1,title:'פרק 1',
       thumbnail_url:'',year:2024,category:'דרמה'},
      {id:'2',series_name:'סדרה',season_number:1,episode_number:2,title:'פרק 2',
       thumbnail_url:'',year:2024,category:'דרמה'}],
      movie:{id:'1',title:'סרט',thumbnail_url:''},doc:'privacy'};
    cases.push([f,C,{navigation:nav,route:{params},visible:true,user,
                     info:{latest:'1.0.99',notes:'שורה אחת\nשורה שתיים',size:12345678,
                           url:'https://x/y.apk'},forced:false,
                     onClose(){},onSwipe(){},children:null}]);
  }catch(e){console.log('load '+f+': '+e.message.split('\n')[0]);}
}
let bad=0;
for(const [name,C,props] of cases){
  let tree;
  try{TR.act(()=>{tree=TR.create(React.createElement(C,props));});}
  catch(e){console.log(`✗ ${name}: ${e.message.split('\n')[0]}`);bad++;continue;}
  const p=scan(tree.toJSON());
  if(p.length){bad++;console.log(`✗ ${name}`);p.forEach(x=>console.log('   '+x));}
  else console.log(`✓ ${name}`);
}
process.exit(bad?1:0);
