# 교대온 안드로이드 앱 (갤럭시 위젯)

앱 화면은 웹 앱(레포 루트의 `index.html`)을 그대로 띄우고, 홈 화면 위젯 3종(4x1, 2x1, 1x1)만 안드로이드 코드로 그립니다.

## 구성
- `MainActivity`: WebView. `WEB_APP_URL`이 있으면 그 주소(예: Vercel)를, 없으면 앱 안에 넣은 웹 파일(빌드할 때 레포 루트에서 복사)을 엽니다.
- `ShiftBridge`: 웹 앱(`sync.js`)이 `window.ShiftBridge`로 근무표와 위젯 토큰을 넘깁니다. 서버 없이도 근무표가 넘어오므로 위젯은 서버 없이 동작합니다.
- `RefreshWorker`: 15분마다 위젯을 다시 그립니다. 서버 정보가 있으면 먼저 Supabase `widget_schedule(token)`으로 근무표를 받아 다른 기기에서 바꾼 근무도 반영합니다.
- `core/ShiftCalc`: 근무 계산. 웹 앱과 같은 규칙이며 `ShiftCalcTest`로 웹 앱 결과 18개 시각과 대조합니다.
- `widget/`: 위젯 3종(토스 스타일, 라이트·다크). 0.8(2026-11-13): Stageshow 시안(`design/examples/shiftwork-widgets`, `design/images/android/widget-v4-design.png`)대로 앱 v0.4와 같은 근무 색(일 주황·야 보라·조 파랑·휴 초록)과 아이콘(해·달·해돋이·커피, lucide)을 넣음. 위젯 하나에 색 하나(오늘 근무 색이 아이콘·이름·근무 중 칩), 4x1 내일 칸은 오른쪽 끝까지 붙은 회색 판. 0.3 때 구성:
  - 4x1: 왼쪽 "오늘 · 날짜", 근무 이름 + 상태 칩(근무 중은 파랑, 근무 전·퇴근 후·쉬는 날은 회색), 시간과 남은 시간. 오른쪽 회색 카드에 내일(내일이 조근이면 오늘 밤 야근이 이어지는 것이라 "08:30 퇴근"만).
  - 2x1: 근무 이름 + 상태 칩, 퇴근·출근 시각, "내일 ○○ · 시각".
  - 1x1: 근무 이름, 그 아래 한 줄(근무 중이면 파란 퇴근 시각, 아니면 출근 시각이나 "내일 ○○").
  - 한글 글꼴은 줄 높이가 글자 크기의 약 1.5배라 1칸 높이(어림 80dp)에 글 세 줄까지만 넣는다. 폰 글꼴 크기를 키우면(10% 넘게) 덜 중요한 줄 하나를 뺀다(4x1 "오늘 · 날짜"와 "내일 · 날짜", 2x1 내일 줄).

## 빌드 (개발자 컴퓨터, 무료)
1. Android Studio를 설치하고 `android/` 폴더를 연다. (처음 열 때 Gradle·안드로이드 SDK를 내려받는다.)
2. 서버를 쓰려면 먼저 레포 루트의 `config.js`에 Supabase 주소와 anon key를 넣는다(`supabase/README.md`).
3. 기기를 USB로 연결하고 실행(▶)하거나, 설치 파일을 만든다:
   ```bash
   cd android
   ./gradlew assembleDebug
   ```
   결과: `android/app/build/outputs/apk/debug/app-debug.apk`
4. 웹 앱 주소를 쓰려면: `./gradlew assembleDebug -PwebAppUrl=https://<내 주소>`

## 정식 빌드와 서명 키 (업데이트하려면 꼭 필요)
- **0.6(2026-11-13)부터 새 키와 새 앱 ID(`app.gyodaeon`)를 쓴다.** 0.4 설치 뒤 Play 프로텍트가 "잠재적으로 유해한 앱"으로 막아, 예전 키(`app.shiftwork.on`)는 그만 쓴다. 새 키는 Supabase Vault `gyodaeon_android_signing_key_zip_b64`(zip SHA-256 `1a5ce6a4…99ef`, 인증서 SHA-256 `bae3d2d2…9641`)에 있고, 꺼내는 법은 아래 예전 키와 같다(이름만 바꿔서). 아래 예전 키 설명은 기록으로 남겨 둔다.
- 정식 APK: `./gradlew assembleRelease` → `app/build/outputs/apk/release/app-release.apk`
- 서명 키: `android/signing/shiftwork-release.jks`와 비밀번호가 든 `android/keystore.properties`. **둘 다 저장소에 넣지 않는다**(.gitignore). 2026-11-12에 만들어 사용자에게 파일로 전달했다(인증서 SHA-256 `1d9fe2ac…e377`).
- 보관: 사용자 요청으로 Supabase 프로젝트 shiftwork-on의 **Vault**에 키 zip을 base64로 넣어 두었다(이름 `shiftwork_android_signing_key_zip_b64`, zip SHA-256 `357492d8…5b97`). anon·authenticated는 읽을 수 없다.
- 새 작업 세션(컨테이너)에서는 키 파일이 없으므로, Supabase 커넥터로 `select decrypted_secret from vault.decrypted_secrets where name = 'shiftwork_android_signing_key_zip_b64'`를 읽어 `base64 -d > shiftwork-signing-key.zip` → SHA-256 확인 → `android/`에 `keystore.properties`, `android/signing/`에 `shiftwork-release.jks`를 둔다. 키가 없으면 release APK가 서명되지 않는다.
- 같은 키로 빌드해야 이미 설치된 앱 위에 덮어 설치된다. 키를 잃어버리면 앱을 지우고 다시 깔아야 하고, 폰에만 저장된 근무표는 사라진다(로그인해서 서버에 저장된 근무표는 남는다).
- 업데이트할 때는 `app/build.gradle`의 `versionCode`를 1씩 올린다.

## 다른 폰에 설치
정식 APK(`app-release.apk`)를 카카오톡·메일 등으로 보내고, 받는 폰에서 열어 설치한다. 처음에는 "출처를 알 수 없는 앱 설치"를 허용해야 한다. 홈 화면을 길게 눌러 위젯 → 교대온을 고르면 위젯이 놓인다. 위젯은 앱을 한 번 연 뒤부터 근무를 보여 준다.

## 시험
```bash
cd android
./gradlew testDebugUnitTest lintDebug assembleDebug
```
- `ShiftCalcParityTest`: 웹 앱과 같은 결과인지(18개 시각 + 진행률·순환·표기, 30개 확인).
- `WidgetRenderTest`(Robolectric): 위젯 3종을 실제 안드로이드 레이아웃으로 그려 글자 값, 가로 잘림, 세로 찌그러짐·넘침을 확인하고 그림을 `app/build/widget-shots/`에 남긴다. 칸 크기는 작게 잡은 어림값(4x1 340×80dp, 2x1 160×80dp, 1x1 75×80dp)이고, 글꼴 크기 120%도 시험한다. 그림 사본: `design/images/android/`.

## 확인한 것과 못 한 것 (2026-11-12)
- 확인(0.3): 이 컨테이너에서 Android SDK 34·AGP 8.5.2·Gradle 8.7로 정식 서명 `assembleRelease` 성공, 단위 시험 11개 통과(근무 계산 1 + 위젯 그림 10), lint 오류 0(경고 16: 작은 글자 10sp, API 31 이상 속성, 자바스크립트 사용, 새 라이브러리 버전 등).
- 그림 시험으로 찾아 고친 것: 4x1 높이 부족(시간·날짜 숫자 잘림), 2x1 오른쪽 카드 말줄임, 2x1·1x1 넷째 줄 찌그러짐. 0.3: 새 디자인의 세로 넘침(한글 줄 높이), 글꼴 120%에서 1x1 "…" 줄임과 4x1 가로 잘림.
- 못 한 것: 실기기·에뮬레이터(이 컨테이너는 가상화 KVM이 없음). 삼성 런처의 실제 칸 크기와 글꼴(One UI)은 다를 수 있다.
- debug APK는 개발용 서명이다. 오래 쓰려면 release 서명 키를 만들어 `assembleRelease`로 빌드한다(키를 잃어버리면 업데이트 설치가 안 된다).

## 근무 알람 (1.1부터)
- 설정 탭 "근무 알람"(근무표 주인에게만, 갤럭시 앱 안에서만 보임)에서 근무 종류(일·야·조·휴)마다 시각(한국 시간)과 켜기를 정한다(`sync.js` initAlarm → `ShiftBridge.setAlarms`).
- `core/AlarmPlanner`가 근무표(바꾼 근무 포함)에서 다음 알람 하나를 찾고, `alarm/AlarmScheduler`가 `AlarmManager.setAlarmClock`으로 예약한다(USE_EXACT_ALARM, 없으면 setAndAllowWhileIdle로 늦게라도).
- 울릴 때 `alarm/AlarmRinger`가 알람 용도(USAGE_ALARM, 폰의 알람 소리 크기) 채널로 끌 때까지 되풀이하는(FLAG_INSISTENT) 알림을 띄우고, 잠금 화면이면 `AlarmActivity`(끄기·5분 뒤)를 띄운다. 10분 뒤 저절로 멈춘다.
- 근무표가 바뀔 때(setSchedule, RefreshWorker), 울린 뒤, 폰을 켠 뒤·시간 바뀐 뒤(`BootReceiver`) 다시 예약한다. 공유받은 근무표면(`setAlarmOwner(false)`) 알람을 끈다.
- 시험: `AlarmPlannerTest`, `AlarmSchedulerTest`, `AlarmServiceTest`(Robolectric), e2e(주인만 보임·설정 전달).
- **1.4부터 울리는 방식**: 알림 소리(1.1~1.3, 기기에 따라 한 번만 울리거나 소리를 못 고름) 대신 `alarm/AlarmService`(전경 서비스, mediaPlayback)가 `MediaPlayer`(USAGE_ALARM, 되풀이)로 직접 울리고 진동(되풀이)도 낸다. 다른 앱 음악은 오디오 포커스로 잠시 멈춘다. 알림 채널 `shift_alarm_v2`는 소리 없이 알람 화면과 끄기·5분 뒤만 맡는다(v1 채널은 지운다).
- 설정 탭 "알람 소리"(1.4 앱에서만 보임): 알람음(폰 알람음 목록, 무음=진동만), 내 음악 파일(ACTION_OPEN_DOCUMENT, 읽기 권한 유지), 진동, 점점 크게(30초), 끄면 열 앱(`alarm/MusicApps`: 매니페스트 `<queries>`에 적은 음악 앱과 '음악' 종류 앱만, 모든 앱 목록 권한은 안 씀). 고른 파일을 못 읽으면 기본 알람음으로 울린다.
- 끄면 열 앱: 알람 화면(또는 알림의 끄기)에서 끄면 잠금을 풀도록 묻고 그 앱을 연다. 음악을 자동 재생하지는 않는다(앱마다 방법이 달라 공식적으로 할 수 없음).

## 화면 자동 업데이트 (1.0부터)
- 앱이 화면 파일(index.html, sync.js 등)을 열 때마다 `https://jaeseung1.github.io/shiftwork-on/`(main 브랜치)의 최신 파일을 먼저 받아 쓰고, 인터넷이 안 되면 앱에 든 파일을 쓴다(`MainActivity.fromWeb`, 시험 `RemoteUrlTest`). 주소(appassets)가 그대로라 로그인·근무표가 유지된다.
- 그래서 **main에 올리는 화면 변경은 1~2분 뒤 모든 갤럭시 앱에 바로 반영된다.** 올리기 전에 시험을 꼭 돌린다.
- 위젯 모양, 자바 코드 같은 앱 자체 변경만 새 APK가 필요하다. 앱이 APK를 받거나 설치하지는 않는다(다른 앱 설치 권한은 삼성 보안 기능이 피싱으로 볼 수 있어 넣지 않음).
- 1.3(2026-11-16): 위젯·알람 화면 색을 앱 2.0 파스텔에 맞춤(values/colors.xml, values-night/colors.xml). 알람 화면 "5분 뒤" 버튼은 연회색(흰 바탕에 묻히지 않게).
- 1.6(2026-12-03): 근무표 보내기 공유 창. 화면(sync.js `sendShare`)이 `ShiftBridge.share(text)`를 부르면 폰의 공유 창(Intent.ACTION_SEND, 카카오톡·문자 등)을 연다. 1.5 이하 앱은 이 기능이 없어 화면이 복사로 대신한다.
- 새 APK 올리는 순서: versionCode 올리기 → 새 키로 assembleRelease → `downloads/app-<버전>.apk`(예전 것 지우기) → `downloads/version.json` → main.

## 새 버전 알림 (2026-11-16, 사용자 요청으로 다시 넣음)
- 화면(sync.js `checkUpdate`)이 갤럭시 앱 안에서만 `downloads/version.json`을 읽어, 지금 앱보다 새 버전이면 홈 위에 "새 버전 1.x [받기] [×]" 한 줄을 띄운다. 받기는 브라우저로 받는 페이지를 연다. 앱은 받거나 설치하지 않는다(설치 권한 없음). ×를 누르면 그 버전은 3일 동안 숨김.
- 지금 앱 버전은 `ShiftBridge.appVersion()`(1.5~)으로, 그 전 앱은 기능으로 짐작한다(alarmOptions 있으면 14, setAlarms 있으면 11, 아니면 10).
- 화면 쪽 기능이라 APK에는 없다(1.4 APK 그대로). 다시 Play 프로텍트 경고가 뜨면 sync.js의 `checkUpdate()` 호출만 빼면 모든 앱에서 바로 사라진다.

## 새 버전 배포 (0.7부터, 앱 안 업데이트 기능 없음)
- 0.4에 넣은 "앱 안 새 버전 알림" 뒤로 Play 프로텍트가 계속 "잠재적으로 유해한 앱"으로 막았다(0.4·0.5·0.6, 새 키·새 앱 ID에서도). 0.5·0.6은 자바 코드만 뺐고 화면(sync.js)에 확인 기능이 남아 있었다. 0.7에서 업데이트 기능을 화면까지 모두 지우고, 아이폰 전용 코드(단축어 주소·잠금 화면 위젯 코드 만들기)도 갤럭시 앱에는 넣지 않는다(`copyWebAssets`가 `// <web-only>` 블록과 `data-web-only` 줄을 뺌). 구글이 기준을 공개하지 않아 원인은 짐작이다.
- 새 버전은 받는 곳 페이지 `https://jaeseung1.github.io/shiftwork-on/downloads/`에서 직접 받는다. 올리는 순서: versionCode 올리기 → 새 키로 assembleRelease → `downloads/app-<버전>.apk`(예전 것 지우기) → `downloads/version.json` 고치기 → main에 올리기.
