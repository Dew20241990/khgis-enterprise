# OUReS Tracking (Android)

Records a vehicle's route from the driver's phone during a collection tour, with the screen locked and without network, and sends it to the platform.

**State: built and signed as a test APK. Never run on a phone.** The queue, the API client and the synchronisation are tested on a computer against the real server. The screen, the permissions, the service and the locked screen are not tested. Do not announce background tracking as working before the [device test](../docs/MOBILE_TRACKING.md#device-test) is filled in.

| Path | Content |
|---|---|
| `app/src/main/java/.../core` | Queue, encryption, API client, synchronisation. No Android class, so it runs in tests |
| `app/src/main/java/.../TrackService.java` | Foreground location service, notification, resumption |
| `app/src/main/java/.../MainActivity.java` | The only screen |
| `app/src/main/res` | Arabic, French and English texts |
| `tests/run.sh` | Tests against a real API and database, with cut connections |
| `offline/build.sh` | Test APK without Google's SDK |

No third-party library, no Google service: it works on phones without them.

## Build

Android Studio: open this folder. It downloads the SDK and creates the Gradle wrapper. This normal build was **not** run in the development environment, where Google's servers are blocked.

Version for the employees: create the institution's key once, keep it and its password outside the repository, and never lose it, because Android refuses updates signed with another key.

```bash
keytool -genkeypair -keystore oures.jks -alias oures -keyalg RSA -keysize 4096 -validity 10000
OURES_KEYSTORE=/path/oures.jks OURES_KEY_ALIAS=oures OURES_KEYSTORE_PASSWORD=… ./gradlew assembleRelease
```
