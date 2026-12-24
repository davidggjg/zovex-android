// אייקוני הנגן הנייטיב.
//
// למה PNG ב-base64 ולא SVG: אין react-native-svg בפרויקט, והוספת תלות
// נייטיב בשביל שני אייקונים מסכנת את הבנייה. הניסיון הקודם היה תווי
// יוניקוד (↺ ↻) עם "10" ממוקם מעליהם — וזה נראה רע: הגופן של אנדרואיד
// מצייר את התו בעובי ובגודל שונה בכל מכשיר, והמספר נחת על הקו עצמו.
//
// האייקונים כאן זהים בצורתם לאלה של נגן ה-WebView ושל האתר, כדי ששלושת
// הנגנים ייראו כמו אותה אפליקציה. לבן עם אלפא, ולכן tintColor עובד.
//
// חצי הדילוג נוצרו ב-144px. ההערה הקודמת כאן אמרה "72px ... חד ב-xxhdpi",
// וזה לא היה נכון: xxhdpi הוא פי 3, ולכן תצוגה ב-42 נקודות דורשת 126
// פיקסל — 72 נמתחו ויצאו מטושטשים. 144 מכסה את זה בלי להימתח.
//
// נוצרו מאותו SVG שמצויר באתר ובנגן ה-WebView: קשת של 300° ברדיוס 16
// סביב (24,24) שמסתיימת בראש המעגל, ראש חץ שם, והמספר במרכז — כלומר
// אין שתי גאומטריות שיכולות להיפרד זו מזו.

const png = s => ({uri: 'data:image/png;base64,' + s});

export const BACK10 = png(
  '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'
);

export const FWD10 = png(
  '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' +
  'AwBqMCYK5ZnzowAAAABJRU5ErkJggg=='
);

export const FS_ENTER = png(
  'iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAACqklEQVR42u2ZO28UMRDHf7O7CSAkHjWKSHWUQRSQAipER0FD' +
  'Gr4EEuI70PEpaILo6CiokFAaCipS5YQokQApyuv2/hTnlazNnu29V8ix01jyesfzsmfmb+ioo6nIQh8lWWzNKYZmwwi/vKWM' +
  'pZnp//KAZ6krwFpLnrtmdlDnZ2aSdA14lMhHTr4d4AcwDHm3SQEkPVZ7uu3+zTx+mRvvTMDvSUjWoslSwHVJD4FNZ4lhC4uF' +
  '1g6AI29tjArgvqQVYMfM+p6MpxVwTAWsA9vefJuDl0cEutAyJF+48RnQd/wH4xTwLVU6ZQrgANhN9MD+mG8AP4G3EQ9URtx0' +
  '5+/IyXCcEvtVrG64+Bu48cuibxdJb9zeh2586uaLsWcgdFt5OUGRPKDI5ZAlhGAJrJJ4SFITlCQxTVJx/5YRy2NmpaSkfTLO' +
  'OXUKdAp0CoQTk2LX5rzTQUyGIpANzfuen4HwuZNhxZMnuZy+BPS8qUMz+7agDFyV3uvAVa/s6JvZr3oxt7wtpV/Px1rFOXmi' +
  'fj611K3lUvbE9i+F0KL3PxsP1NCDm94V9tvM9hZ5hUm6BVwMoR1NPxVu3Kp1ZO/cfL4AwStE5GsM7QiVElX6PnFjeQbRUfXk' +
  'g1A5kUXCqzW0OIcQD8rQldOdAp0C55zaAFs5kCfANcMEcCu218wVODazchb5ICGTyymqaRSoJ68HkrYJQ4tV2fGyDoNLysxs' +
  'KKnHCPVOgdd7NVnURoFV15NWpcMa6S81rxjB4E3KXgY2JgzzIkWByuqfgC3gHvAcD4+PuN4ia0vPmpZ4ybwGPgN7fog1KlC5' +
  '3Mz6QF/SCaMHhnxGF0M2AcLx0czeV4e/foYs0ExkwA3gbguLAXwYhx40oB0p9B34w7I+t6Y8dM/0YboBbYierQ6N6GiO9BeB' +
  'SdzTV22onwAAAABJRU5ErkJggg=='
);

export const FS_EXIT = png(
  'iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAACcklEQVR42u2asW4TQRCGv98+glCaSBShcwsSVSqKINFSI6DI' +
  'C/AUCaRC4gV4ChoqRAGKG1o6KqQIRcIFkpvIcnx3Q5HZ6LCEfXtrS5jsL51W9tn/7j87N7MzOthwqO0PzUySzMwGwA5QAz3g' +
  'VNI43I/k2gXuNLh+ShrFcBEhoO/jO7tE5eNz/76I4Cp8PHaOmY/HsVy9DlpKwIALH+sEu1RzXFUsQS/B9RTjguvi6m36Q5wF' +
  'ZAHXXUCIx2ohpm9mUcmvi0E9BxQ+18IQLOkyYXjWWxaDKxd7sUYB55JKzzVROzAA3ngy0YJ4bcCDxueQ1LqinlvsYzO75d6w' +
  'LEG+lTQKKfs28DRy8i0fbyYI2HYjhnU88qsN3gNXAkpgumQH5nfuMzAEvjasGWN5gA/ABNj3hZeNNfxtZ8P9WfNwtWfxOFzh' +
  'QfGow/x7NLbuO/Cs7XxugW8eMUxS1XHhYf4h8DLCAwDO+B+gRh7ox0YQSfWKXKjXIalWKy96MjIyMjIyMvJRYkN3YBd4EXmc' +
  'HgInXlOXHS3fd657wN3I4/RHSeOUguZohQXNYWpBM/PSrk1RL//fvos4kfTJzHptn4nwWzO7DzwBHnrXo4zwgDK1pAx4PVdd' +
  'ta7EzOwgYd4/duDMS7qFTScvxkPnYALcAM4TvGfqlqy9y/ED+NKyqP91JUDSCHjV0nqTRuujIK09GdxxGmpjSQcxBEVEHijc' +
  'WttrjIpbHpn6LO8U1vOtxXKJ5ZFUmlm9RgEmqfK5WnU6cns9C8gCrqkAa1zJkSeFq4uAcILc8rGfaMAmVxFL0OVlj+QXNBpc' +
  'O8CgwTWWdLqWlz3+VfwGBtyF6dInD08AAAAASUVORK5CYII='
);

// הצללה מאחורי הפקדים: שחור, 2×256, אלפא שיורדת בעקומה רכה עד 0.
// נמתחת על כל השטח, ולכן 256 מדרגות — צעד קטן מכדי שיראו פס.
export const SHADE_TOP = png(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAEACAYAAACZCaebAAABn0lEQVR42q3GVU+QARhA' +
  '4SMmFhYGFmIrBiboVAQVsGdjzcTAKXZ3F2JiYmCjYuvP8+Zs7803ppOzPdsB+K2G5pf+' +
  'd37qr+aHEua7EuabEuarYr4oYT4rpl4xnxTzUTEfRJ1i3ivmnXirmDeKeS1eKealqBUv' +
  'FPNcPBNPFVMjnojHinkkHooH4r6oVsw9cVfcEbfFLXFTVIkbiqkU18U1cVVcEZfFJXFR' +
  'XBDnxTlxVpwRp8UpcVKcEMfFMXFUHBGHxSFxUBwQ+8U+sVfsEbtFhdgldoodolxsF9vE' +
  'VrFFlInNYpPYKDaI9WKdWCvWiNVilVgpSsUKsVwsE0vFErFYLBILxQIxX8wTc8UcMVuU' +
  'iGJRJGaJmWKGKBQFYrrIF9PEVDFFTBaTRJ7IFRPFBDFejBNjFTNG5IjRYpQYKUaIbDFc' +
  'DBNDxRAxWAwSAxUzQPQXWaKfyBR9FdNH9Ba9RE+RoZgeorvoppiuIl10UUxn0UkxHUUH' +
  'xaQppr1op5i2imkjWismVTGtFNNSCdNCMc2VMM2UME2VMClqaJro36Yx+gOmNLedMsNK' +
  'TQAAAABJRU5ErkJggg==',
);

export const SHADE_BOTTOM = png(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAEACAYAAACZCaebAAABrUlEQVR42q3GVWuQARhA' +
  '4aOza7O7ps5uZ2IPG3UTCzdlBhYWFk4dNrbM7u7W2TNnx4/y5sB78zEGeuCBA/+vCirX' +
  'VFRZk6KEqaSEqayEqaKYqoqpppjqiqmhmJqilmJqK6aOSFVMmqgr6immvmigmIaikWgs' +
  'miimqWgmmosWoqViWonWoo1oK9JFO9FedBAZoqPoJDqLLqKr6Ca6ix6ip+gleos+oq/o' +
  'JzJFfzFADBSDxGAxRAwVw8RwMUKMFKPEaJElxoixYpwYLyaIiWKSmCymiKkiW+SIaWK6' +
  'mCFmillitpgjckWemCvmiXwxXywQC8UisVgsEUvFMrFcrBArxSqxWqwRa8U6sV5sEBvF' +
  'JlEgNostYqsoFNvEdrFD7BS7xG6xR+wV+8R+cUAcFIfEYXFEFImj4pg4Lk6Ik+KUOC3O' +
  'iLPinDgvLoiL4pK4LK6Iq+KauC5uiJvilrgt7oi74p64Lx6Ih+KRYh6LJ+KpKBbPFPNc' +
  'vBAvxSvFvBZvFFMi3op3inkvPijmo2I+iVLFfFbMF8V8Vcw3xXxXwvxQwvxUwvxSWfNb' +
  '5Zo/+pf5CxvzzAFAdb7KAAAAAElFTkSuQmCC',
);
